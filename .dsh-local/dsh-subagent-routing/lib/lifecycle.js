import { randomUUID } from 'node:crypto';
import { jobCaller } from './jobs-compat.js';
import { isShellJob } from './delegation-gate.js';
import {
  DEFAULT_MAX_INLINE_CHARS,
  DELETE_STATUS_TOKENS,
  DeleteFilterError,
  buildUnifiedSubagentResult,
  classifySubagentError,
  cleanupSpillFiles,
  inspectUntrustedSubagentOutput,
  normalizeDeleteStatusToken,
  sanitizeDiagnostic,
  spillLargeSubagentOutput,
  spillPathFor,
} from './diagnostics.js';

// Reexportados para mantener compatibilidad con pruebas y módulos vecinos.
export { buildSubagentReport, classifyTestRun, extractPendingLines, isTestCommand, renderSubagentReport, REPORT_LIMIT } from './subagent-report.js';
import { classifyTestRun } from './subagent-report.js';
export { createDelegationGate, DEFAULT_QUEUE_WAIT_MS, delegationLimitsFromEnv, isShellJob, SHELL_JOB_KINDS } from './delegation-gate.js';
export {
  DEFAULT_MAX_INLINE_CHARS,
  DELETE_STATUS_TOKENS,
  DeleteFilterError,
  buildUnifiedSubagentResult,
  classifySubagentError,
  cleanupSpillFiles,
  inspectUntrustedSubagentOutput,
  normalizeDeleteStatusToken,
  sanitizeDiagnostic,
  spillLargeSubagentOutput,
  spillPathFor,
};

export const DEFAULT_INACTIVITY_TIMEOUT_MS = 180_000;
export const DEFAULT_MAX_CONCURRENT = 8;
/**
 * Tope de resultados terminados que se conservan en memoria.
 *
 * `/retry-agent` lee el resultado del hijo para decidir si el fallo es retomable y `wait_agent`
 * responde consultas recientes, así que no se borra nada al terminar: se conserva una ventana
 * acotada. Los activos nunca se descartan.
 */
export const RESULTS_MAX = 500;
/** Tope de ids borrados que se recuerdan para ignorar un `subagent/end` tardío. */
export const DELETED_TOMBSTONE_LIMIT = 512;
/** Pasos de la línea de tiempo que se conservan por hijo (la tarjeta muestra los últimos). */
export const TIMELINE_LIMIT = 12;
/** Comandos de shell que se recuerdan por hijo para el informe de pruebas. */
export const COMMANDS_LIMIT = 40;
/**
 * Lifecycle manager for F2:
 * - Unified state & result registry
 * - Inactivity watchdog (E07)
 * - Cascading cancellation on parent abort/cancel (E09)
 * - Visible concurrency queue (E22)
 * - Verification evidence tracking (E01, E37)
 *
 * El aviso de fin al padre (E11, E12, E13, E32) NO es de este módulo: lo entrega el host
 * (`dsh-tool-jobs` para los jobs de subagente, `subagent-settled` para los continuables). Acá
 * hubo una cola propia que nunca se conectó y que, conectada, duplicaba cada aviso.
 */
/** @param {any} ctx @param {{inactivityTimeoutMs?: number, maxConcurrent?: number, maxInlineChars?: number, home?: string, inactivityMarks?: {record: (mark: {childId: string, parentId: string, rootId?: string, seq?: number}) => boolean}}} [options] */
export function createSubagentLifecycleManager(ctx, {
  inactivityTimeoutMs = DEFAULT_INACTIVITY_TIMEOUT_MS,
  maxConcurrent = DEFAULT_MAX_CONCURRENT,
  maxInlineChars = DEFAULT_MAX_INLINE_CHARS,
  home,
  inactivityMarks,
} = {}) {
  const resultsById = new Map();
  const activeById = new Map();
  const watchdogs = new Map();
  const concurrencyQueuesByParent = new Map();
  /** Ids borrados (orden de inserción = antigüedad); un reinicio del mismo id con recordStart lo quita. */
  const deletedTombstones = new Set();
  const rememberDeleted = (id) => {
    deletedTombstones.delete(id);
    deletedTombstones.add(id);
    while (deletedTombstones.size > DELETED_TOMBSTONE_LIMIT) {
      deletedTombstones.delete(deletedTombstones.values().next().value);
    }
  };
  /** Subsesiones hijas ya podadas (completed/failed borrados): para no reabrirlas ni recontarlas. */
  const prunedIds = new Set();
  const rememberPruned = (id) => {
    prunedIds.delete(id);
    prunedIds.add(id);
    while (prunedIds.size > DELETED_TOMBSTONE_LIMIT) {
      prunedIds.delete(prunedIds.values().next().value);
    }
  };

  /** @param {{id: string, runId?: string, provider?: string, parentId?: string, label?: string, agent?: any}} start */
  function recordStart({ id, runId, provider = 'spawn', parentId, label, agent }) {
    deletedTombstones.delete(id);
    prunedIds.delete(id);
    const startedAt = Date.now();
    const resolvedLabel = typeof label === 'string' && label.trim() ? label.trim() : undefined;
    const entry = {
      id,
      runId: runId || id,
      route: provider,
      parentId,
      ...(resolvedLabel ? { label: resolvedLabel } : {}),
      agent,
      startedAt,
      filesChanged: new Set(),
      lastSeq: agent?.session?.seq ?? 0,
      lastActivityAt: startedAt,
      inactivityTimedOut: false,
      // Progreso visible en la tarjeta: herramienta en curso, cuántas llamó y una línea de tiempo corta.
      currentTool: null,
      toolCount: 0,
      timeline: [],
      commands: [],
    };
    activeById.set(id, entry);
    resultsById.set(id, {
      ...buildUnifiedSubagentResult({
        id,
        route: provider,
        rawStatus: 'running',
        stopReason: 'running',
        startedAt,
        endedAt: startedAt,
      }, { home, maxInlineChars }),
      ...(parentId ? { parentId } : {}),
      ...(resolvedLabel ? { label: resolvedLabel } : {}),
    });
    return entry;
  }

  /** Raíz del árbol: sube por los padres activos y por los encabezados de sesión (tope de saltos). @param {string} parentId */
  function resolveRootId(parentId) {
    let rootId = parentId;
    for (let hops = 0; hops < 32; hops++) {
      let next;
      try { next = activeById.get(rootId)?.parentId ?? ctx?.get?.('sessions')?.get?.(rootId)?.header?.parentSession; } catch { next = undefined; }
      if (typeof next !== 'string' || !next || next === rootId) break;
      rootId = next;
    }
    return rootId;
  }

  /** La marca durable es opcional: si falla, el corte sigue igual (record ya avisa). @param {string} id @param {any} entry @param {any} seq */
  function markInactivity(id, entry, seq) {
    if (!inactivityMarks || typeof entry?.parentId !== 'string' || !entry.parentId) return;
    try {
      inactivityMarks.record({ childId: id, parentId: entry.parentId, rootId: resolveRootId(entry.parentId), ...(Number.isFinite(seq) ? { seq } : {}) });
    } catch { /* ignore */ }
  }

  function startInactivityWatchdog(id, timeoutMs = inactivityTimeoutMs, onTimeout) {
    stopInactivityWatchdog(id);
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return;
    const entry = activeById.get(id);
    if (!entry) return;

    const intervalMs = Math.max(10, Math.min(250, Math.floor(timeoutMs / 2)));
    const timer = setInterval(() => {
      const current = activeById.get(id);
      if (!current) {
        stopInactivityWatchdog(id);
        return;
      }
      const live = current.agent ?? ctx?.get?.('agents')?.get?.(id);
      const seq = live?.session?.seq ?? current.lastSeq;
      if (seq !== current.lastSeq) {
        current.lastSeq = seq;
        current.lastActivityAt = Date.now();
        return;
      }
      if (Date.now() - current.lastActivityAt >= timeoutMs) {
        current.inactivityTimedOut = true;
        stopInactivityWatchdog(id);
        // Antes del corte: el turn/end aborted/parent que deja el host debe quedar DESPUÉS de la marca.
        markInactivity(id, current, seq);
        try {
          live?.cancel?.({ kind: 'parent' });
        } catch { /* ignore */ }
        try {
          ctx?.subagents?.interrupt?.(id, { kind: 'user', parentSessionId: current.parentId });
        } catch { /* ignore */ }
        recordEnd({
          id,
          route: current.route,
          stopReason: 'error',
          errorInput: {
            code: 'INACTIVITY_TIMEOUT',
            message: `Sin salida durante ${timeoutMs}ms: watchdog de inactividad canceló el subagente ${id} (E07).`,
          },
        });
        onTimeout?.(id);
      }
    }, intervalMs);
    if (typeof onTimeout !== 'function') timer.unref?.();
    watchdogs.set(id, timer);
  }

  function stopInactivityWatchdog(id) {
    const timer = watchdogs.get(id);
    if (timer !== undefined) {
      clearInterval(timer);
      watchdogs.delete(id);
    }
  }

  function recordFileMutation(agentId, filePath) {
    const entry = activeById.get(agentId);
    if (entry && filePath) entry.filesChanged.add(filePath);
  }

  /**
   * Actividad de herramientas de un hijo activo (lo llama `tools/pre-execute` y `tools/result`).
   * `phase: 'start'` marca la herramienta en curso y suma a la línea de tiempo; `'end'` la cierra con
   * su resultado. Solo nombres de herramienta y, para shells, el comando recortado: nunca argumentos
   * completos ni salidas (la tarjeta no debe filtrar datos del hijo).
   * @param {string} agentId @param {{tool: string, phase?: 'start'|'end', ok?: boolean, command?: string, at?: number, callId?: string, background?: boolean, output?: string}} activity
   */
  function recordToolActivity(agentId, { tool, phase = 'start', ok, command, callId, background, output, at = Date.now() } = /** @type {any} */ ({})) {
    const entry = activeById.get(agentId);
    if (!entry || typeof tool !== 'string' || !tool) return;
    entry.lastActivityAt = at;
    if (phase === 'end') {
      if (entry.currentTool === tool) entry.currentTool = null;
      const open = entry.timeline.findLast((item) => item.tool === tool && item.endedAt === undefined);
      if (open) { open.endedAt = at; if (typeof ok === 'boolean') open.ok = ok; }
      // Por id de llamada: con shells en paralelo, el nombre no alcanza para emparejar.
      const run = entry.commands.find((item) => item.full !== undefined && item.tool === tool && item.callId === callId);
      if (run) {
        Object.assign(run, classifyTestRun({ command: run.full, isError: ok === false, output, background: run.background }));
        delete run.full;
      }
      return;
    }
    entry.currentTool = tool;
    entry.toolCount += 1;
    entry.timeline.push({ tool, at });
    if (entry.timeline.length > TIMELINE_LIMIT) entry.timeline.splice(0, entry.timeline.length - TIMELINE_LIMIT);
    if (typeof command === 'string' && command.trim()) {
      entry.commands.push({ command: command.trim().slice(0, 300), full: command, tool, callId, background });
      if (entry.commands.length > COMMANDS_LIMIT) entry.commands.splice(0, entry.commands.length - COMMANDS_LIMIT);
    }
  }

  /**
   * Vista de progreso de un hijo para la tarjeta (activo o ya terminado), o null si no se conoce.
   * Con `withResult` agrega `resultText` (la respuesta recortada, o su resumen si se guardó en disco),
   * solo para hijos terminados: la usa «Copiar resultado».
   * @param {string} id @param {{now?: number, withResult?: boolean}} [options]
   */
  function progressOf(id, { now = Date.now(), withResult = false } = {}) {
    const entry = activeById.get(id);
    const result = resultsById.get(id);
    if (!entry && !result) return null;
    const startedAt = entry?.startedAt ?? result?.startedAt ?? now;
    const endedAt = entry ? undefined : result?.endedAt;
    const timeline = (entry?.timeline ?? result?.timeline ?? []).map((item) => ({ ...item }));
    return {
      id,
      running: Boolean(entry),
      status: entry ? 'running' : result?.status ?? 'unknown',
      route: entry?.route ?? result?.route ?? null,
      label: entry?.label ?? result?.label ?? null,
      currentTool: entry?.currentTool ?? null,
      toolCount: entry?.toolCount ?? result?.toolCount ?? timeline.length,
      elapsedMs: Math.max(0, (endedAt ?? now) - startedAt),
      tokens: Number.isFinite(result?.usage?.tokens) ? result.usage.tokens : null,
      costUsd: typeof result?.usage?.costEstimate === 'number' ? result.usage.costEstimate : null,
      timeline,
      ...(result?.report ? { report: result.report } : {}),
      ...(withResult && !entry && typeof result?.summary === 'string' ? { resultText: result.summary, ...(result.outputPath ? { outputPath: result.outputPath } : {}) } : {}),
      ...(result?.error ? { error: { class: result.error.class, message: String(result.error.message ?? '').slice(0, 300) } } : {}),
    };
  }

  /** @param {{id: string, runId?: string, route?: string, parentId?: string, label?: string, stopReason?: string, outputText?: string, diagnostic?: string, errorInput?: {code?: string, message?: string}, usage?: any, expectedFormat?: string}} end */
  function recordEnd({
    id,
    runId,
    route,
    parentId,
    label,
    stopReason = 'completed',
    outputText = '',
    diagnostic,
    errorInput,
    usage,
    expectedFormat,
  }) {
    stopInactivityWatchdog(id);
    const active = activeById.get(id);
    // El host crea un `runId` por activación y permite reutilizar el id: un fin tardío de la
    // activación anterior no debe cerrar la nueva ni devolver su resultado.
    if (active?.runId && runId && active.runId !== runId) return null;
    // If watchdog already marked this subagent as timed out due to inactivity, preserve that error
    if (active?.inactivityTimedOut && !errorInput?.code) {
      errorInput = {
        code: 'INACTIVITY_TIMEOUT',
        message: `Sin salida durante el tiempo límite: watchdog de inactividad canceló el subagente ${id} (E07).`,
      };
      stopReason = 'error';
    }
    // Un `subagent/end` que llega DESPUÉS de borrar el subagente (el host termina de cancelarlo) no lo
    // devuelve a la lista: antes reaparecía como «cancelado» en el panel tras pulsar «Borrar».
    if (deletedTombstones.has(id) && !active) return null;
    const existing = resultsById.get(id);
    if (existing?.error?.class === 'inactivity' && !errorInput) {
      activeById.delete(id);
      // El corte del vigía se conserva, pero el consumo real llega con el fin tardío del host: sin esto
      // el resultado quedaba en 0 tokens y «sin precio» aunque el hijo hubiera gastado.
      if (usage && Number.isFinite(usage.tokens) && usage.tokens > 0) {
        const merged = {
          ...existing,
          usage: {
            tokens: usage.tokens,
            costEstimate: Number.isFinite(usage.costEstimate) ? usage.costEstimate : null,
            ...(usage.estimated === true ? { estimated: true } : {}),
          },
        };
        resultsById.set(id, merged);
        return merged;
      }
      return existing;
    }

    /** @type {ReturnType<typeof buildUnifiedSubagentResult> & {parentId?: string, label?: string, toolCount?: number, timeline?: Array<{tool: string, at: number, endedAt?: number, ok?: boolean}>}} */
    const result = buildUnifiedSubagentResult({
      id,
      route: route ?? active?.route ?? existing?.route ?? 'spawn',
      stopReason,
      outputText,
      filesChanged: active ? [...active.filesChanged] : (existing?.filesChanged ?? []),
      usage,
      diagnostic,
      errorInput,
      startedAt: active?.startedAt ?? existing?.startedAt ?? Date.now(),
      endedAt: Date.now(),
      expectedFormat,
      // Informe estructurado solo cuando hubo seguimiento del hijo (con su lista de comandos).
      commands: active ? [...active.commands] : undefined,
    }, { home, maxInlineChars });
    if (active) {
      result.toolCount = active.toolCount;
      result.timeline = active.timeline.map((item) => ({ ...item }));
    } else if (existing?.timeline) {
      result.toolCount = existing.toolCount;
      result.timeline = existing.timeline;
    }

    const resolvedParentId = parentId ?? active?.parentId ?? existing?.parentId ?? null;
    const resolvedLabel = label ?? active?.label ?? existing?.label ?? '';
    if (resolvedParentId) result.parentId = resolvedParentId;
    if (resolvedLabel) result.label = resolvedLabel;

    resultsById.set(id, result);
    activeById.delete(id);
    if (active?.parentId) {
      pumpConcurrencyQueue(active.parentId);
    }
    pruneResults();
    return result;
  }

  /**
   * Descarta los resultados terminados más viejos por encima de `RESULTS_MAX` y su volcado a disco.
   * El historial durable de la sesión sigue estando: `/retry-agent` cae a él cuando ya no hay resultado
   * en memoria. Nunca descarta un hijo activo ni uno todavía en curso.
   */
  function pruneResults() {
    if (resultsById.size <= RESULTS_MAX) return;
    const stale = [];
    for (const [id, result] of resultsById) {
      if (resultsById.size - stale.length <= RESULTS_MAX) break;
      if (activeById.has(id) || result?.status === 'running') continue;
      stale.push(id);
    }
    for (const id of stale) {
      resultsById.delete(id);
      try { cleanupSpillFiles([id], home); } catch { /* el recorte de memoria ya ocurrió */ }
    }
  }

  /**
   * Resumen claro del historial de subagentes (sin mutar nada): cuántos hay activos, terminados,
   * fallidos, verificados o pendientes de verificar, cuántos spills quedan guardados en disco y
   * cuántos caracteres ocupan sus resúmenes en memoria. Es la base de `dry_run` y del panel.
   */
  function historySummary() {
    let completed = 0;
    let failed = 0;
    let verifiedCompleted = 0;
    let unverifiedCompleted = 0;
    let spillFiles = 0;
    let estimatedOutputChars = 0;
    for (const result of resultsById.values()) {
      if (result.status === 'done') {
        completed += 1;
        if (result.verified === true) verifiedCompleted += 1;
        else unverifiedCompleted += 1;
      } else if (result.status === 'failed' || result.status === 'cancelled' || result.status === 'interrupted') {
        failed += 1;
      }
      if (result.outputPath) spillFiles += 1;
      if (typeof result.summary === 'string') estimatedOutputChars += result.summary.length;
    }
    return {
      active: activeById.size,
      completed,
      failed,
      verifiedCompleted,
      unverifiedCompleted,
      spillFiles,
      estimatedOutputChars,
    };
  }

  function markVerified(id, evidence = true) {
    const current = resultsById.get(id);
    if (!current || current.status !== 'done' || !evidence) return current;
    const updated = { ...current, verified: true };
    resultsById.set(id, updated);
    return updated;
  }

  /**
   * Cancel all active children and descendants of `parentId` in cascade (E09).
   */
  function cancelCascade(parentId) {
    const cancelledIds = [];
    const childrenByParent = new Map();
    for (const [id, entry] of activeById.entries()) {
      if (typeof entry.parentId !== 'string') continue;
      const list = childrenByParent.get(entry.parentId);
      if (list) list.push(id);
      else childrenByParent.set(entry.parentId, [id]);
    }
    const queue = [parentId];
    let head = 0;
    const visited = new Set([parentId]);

    while (head < queue.length) {
      const currentParent = queue[head];
      head += 1;
      for (const id of childrenByParent.get(currentParent) ?? []) {
        if (visited.has(id)) continue;
        const entry = activeById.get(id);
        if (!entry) continue;
        visited.add(id);
        queue.push(id);
        cancelledIds.push(id);
        stopInactivityWatchdog(id);
        const live = entry.agent ?? ctx?.get?.('agents')?.get?.(id);
        try { live?.cancel?.({ kind: 'user' }); } catch { /* ignore */ }
        try { ctx?.subagents?.interrupt?.(id, { kind: 'user', parentSessionId: currentParent }); } catch { /* ignore */ }
        recordEnd({
          id,
          route: entry.route,
          stopReason: 'aborted',
          errorInput: { code: 'CANCELLED', message: `Cancelación en cascada desde ${parentId} (E09).` },
        });
      }
      // Also cancel any running background jobs owned by currentParent
      const parentAgent = ctx?.get?.('agents')?.get?.(currentParent);
      const jobs = ctx?.get?.('jobs');
      if (parentAgent && jobs?.list) {
        for (const job of jobs.list(jobCaller(parentAgent))) {
          if (job.status === 'running' || job.status === 'stopping') {
            try { jobs.kill(job.id, jobCaller(parentAgent), 'cascade cancel'); } catch { /* ignore */ }
          }
        }
      }
    }
    return cancelledIds;
  }

  /**
   * Visible concurrency queue per parent (E22).
   */
  function scheduleWithConcurrency(parentId, label, taskFn) {
    let state = concurrencyQueuesByParent.get(parentId);
    if (!state) {
      state = { running: 0, queue: [] };
      concurrencyQueuesByParent.set(parentId, state);
    }

    const runItem = async (item) => {
      state.running += 1;
      item.status = 'running';
      try {
        const value = await item.taskFn();
        item.status = 'done';
        item.deferred.resolve(value);
      } catch (err) {
        item.status = 'failed';
        item.deferred.reject(err);
      } finally {
        state.running -= 1;
        pumpConcurrencyQueue(parentId);
      }
    };

    const item = {
      id: `q-${randomUUID().slice(0, 8)}`,
      label,
      status: state.running < maxConcurrent ? 'running' : 'queued',
      enqueuedAt: Date.now(),
      taskFn,
      // Diferido armado a mano en vez de `Promise.withResolvers()`: esa función pide `lib` es2024+ y el
      // evaluador tipa este paquete con otro TypeScript que no la tiene, así que fallaba el criterio.
      deferred: (() => {
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
        return { promise, resolve, reject };
      })(),
    };

    if (state.running < maxConcurrent) {
      runItem(item);
    } else {
      state.queue.push({ item, run: () => runItem(item) });
    }

    return {
      queueId: item.id,
      queued: item.status === 'queued',
      position: state.queue.length,
      promise: item.deferred.promise,
    };
  }

  function pumpConcurrencyQueue(parentId) {
    const state = concurrencyQueuesByParent.get(parentId);
    if (!state) return;
    while (state.running < maxConcurrent && state.queue.length > 0) {
      const next = state.queue.shift();
      next.run();
    }
  }

  function getQueueStatus(parentId) {
    const state = concurrencyQueuesByParent.get(parentId);
    if (!state) return { running: 0, queued: 0, items: [] };
    return {
      running: state.running,
      queued: state.queue.length,
      maxConcurrent,
      items: state.queue.map((q, idx) => ({
        queueId: q.item.id,
        label: q.item.label,
        status: q.item.status,
        position: idx + 1,
      })),
    };
  }

  const deleteListeners = new Set();

  function onDelete(listener) {
    if (typeof listener !== 'function') return () => {};
    deleteListeners.add(listener);
    return () => deleteListeners.delete(listener);
  }

  const normalizeStatusToken = normalizeDeleteStatusToken;
  // Los campos de ids PRESENTES pero vacíos o mal tipados no pueden ampliar la selección a «todos los
  // del estado» (el caso `agent_ids: []` que llegaba por la herramienta `delete_subagents`, que no pasa
  // por la validación del endpoint HTTP): se lanza `DeleteFilterError` antes de mutar.

  /** Campos de ids: `undefined` es AUSENTE (no restringe); presente debe ser una lista usable. */
  function collectIdField(value, label, into) {
    if (value === undefined) return;
    if (!Array.isArray(value)) throw new DeleteFilterError(`${label} debe ser una lista de ids`);
    if (value.length === 0) throw new DeleteFilterError(`${label} está presente pero vacío; para borrar por estado hay que omitirlo y usar status "all"`);
    for (const item of value) {
      if (typeof item !== 'string' || !item.trim()) throw new DeleteFilterError(`${label} sólo admite ids de texto no vacíos`);
      into.push(item.trim());
    }
  }

  /** Id individual: `undefined` es AUSENTE; presente debe ser texto no vacío. */
  function collectSingleIdField(value, label, into) {
    if (value === undefined) return;
    if (typeof value !== 'string' || !value.trim()) throw new DeleteFilterError(`${label} debe ser un id de texto no vacío`);
    into.push(value.trim());
  }

  /** Status: `undefined` es AUSENTE; texto o lista de textos, y cada token tiene que ser conocido. */
  function assertStatusField(value) {
    if (value === undefined) return;
    const tokens = Array.isArray(value) ? value : [value];
    if (tokens.length === 0) throw new DeleteFilterError('status no puede ser una lista vacía');
    for (const token of tokens) {
      if (typeof token !== 'string' || !token.trim()) throw new DeleteFilterError('status sólo admite textos no vacíos');
      if (normalizeStatusToken(token) === null) throw new DeleteFilterError(`status desconocido: ${JSON.stringify(token)} (usa active, failed, completed o all)`);
    }
  }

  /**
   * Delete and clean up subagents by status ('active', 'failed', 'completed', 'all') and/or specific IDs.
   * - Deleting active subagents stops/interrupts their execution and removes them from activeById & resultsById.
   * - Deleting failed subagents removes failed/cancelled/interrupted records from resultsById.
   * - Deleting completed subagents removes done records from resultsById and drains idle continuable activations.
   */
  function deleteSubagents(filter = {}) {
    // Validación de dominio ANTES de tocar nada: cualquier entrada (herramienta, comando o endpoint)
    // con un campo de ids presente y vacío/malformado falla acá en vez de ampliar la selección.
    const rawIds = [];
    collectIdField(filter?.ids, 'ids', rawIds);
    collectIdField(filter?.agent_ids, 'agent_ids', rawIds);
    collectSingleIdField(filter?.id, 'id', rawIds);
    collectSingleIdField(filter?.agent_id, 'agent_id', rawIds);
    assertStatusField(filter?.status);
    const idSet = rawIds.length > 0 ? new Set(rawIds) : null;
    const dryRun = filter?.dry_run === true;
    const onlyVerified = filter?.only_verified === true;
    // `dry_run`: resumen actual sin borrar nada (no dispara polling ni cancela nada).
    if (dryRun) {
      return { dry_run: true, deletedCount: 0, deletedIds: [], deletedByStatus: { active: [], failed: [], completed: [] }, stoppedJobs: [], prunedIds: [...prunedIds], historySummary: historySummary(), remainingActive: activeById.size, remainingResults: resultsById.size };
    }

    const rawStatuses = Array.isArray(filter.status)
      ? filter.status
      : (filter.status !== undefined && filter.status !== null && String(filter.status).trim() !== '' ? [filter.status] : []);
    const normalizedStatuses = new Set();
    for (const st of rawStatuses) {
      const norm = normalizeStatusToken(st);
      if (norm === 'all') {
        normalizedStatuses.add('active');
        normalizedStatuses.add('failed');
        normalizedStatuses.add('completed');
      } else if (norm) {
        normalizedStatuses.add(norm);
      }
    }
    // If specific IDs were given without a status filter, match those IDs across all states.
    if (normalizedStatuses.size === 0 && idSet !== null) {
      normalizedStatuses.add('active');
      normalizedStatuses.add('failed');
      normalizedStatuses.add('completed');
    }
    // `only_verified`: solo purga completados verificados y conserva los pendientes de verificar;
    // nunca borra `active` salvo `status: 'active'` explícito (ni siquiera con `all`).
    const explicitActive = rawStatuses.some((st) => normalizeStatusToken(st) === 'active');
    if (onlyVerified && !explicitActive) normalizedStatuses.delete('active');
    const spillCharsById = new Map();
    for (const [id, result] of resultsById.entries()) {
      if (typeof result.summary === 'string') spillCharsById.set(id, result.summary.length);
      if (result.outputPath) spillCharsById.set(id, Math.max(spillCharsById.get(id) ?? 0, 0));
    }

    const parentId = typeof filter.parentId === 'string' && filter.parentId.trim() ? filter.parentId.trim() : null;
    // Alcance cerrado: con un `parentId` explícito una entrada tiene que DECLARAR ese parent. Antes,
    // una entrada sin parent (o con un parent desconocido) entraba en cualquier consulta por parent, y
    // eso borraba o cancelaba trabajo ajeno.
    const matchesParent = (entryParentId) => (parentId ? entryParentId === parentId : true);
    const matchesId = (id) => !idSet || idSet.has(id);
    // Parent vivo de un agente, para no tocar nada fuera del parent pedido en el camino de respaldo.
    const parentOfAgent = (agent) => agent?.session?.header?.parentSession ?? agent?.session?.header?.parentSessionId;

    const deletedActive = [];
    const deletedFailed = [];
    const deletedCompleted = [];
    const stoppedJobs = [];

    if (normalizedStatuses.has('active')) {
      for (const [id, entry] of [...activeById.entries()]) {
        if (!matchesId(id) || !matchesParent(entry.parentId)) continue;
        stopInactivityWatchdog(id);
        const live = entry.agent ?? ctx?.get?.('agents')?.get?.(id);
        try { live?.cancel?.({ kind: 'user' }); } catch { /* ignore */ }
        try { ctx?.subagents?.interrupt?.(id, { kind: 'user', parentSessionId: entry.parentId ?? parentId ?? undefined }); } catch { /* ignore */ }
        activeById.delete(id);
        resultsById.delete(id);
        deletedActive.push(id);
        if (entry.parentId) pumpConcurrencyQueue(entry.parentId);
      }

      // Also check running background jobs if parentAgent or jobs service is available
      const jobs = ctx?.get?.('jobs');
      const agentsSvc = ctx?.get?.('agents');
      const parentAgent = parentId ? agentsSvc?.get?.(parentId) : undefined;
      // Con parent explícito no se cae a la lista global. Un barrido sin parent ni ids no mata shells
      // (`pwsh-…`, `bash-…`, `terminal-…`): cortaría las de todos los chats. Pedidas por id, sí.
      const sweepSkipsShells = parentId === null && idSet === null;
      if (jobs?.list && (parentId === null || parentAgent !== undefined)) {
        const jobList = (() => {
          try { return parentAgent ? jobs.list(jobCaller(parentAgent)) : jobs.list(); } catch { return []; }
        })();
        if (Array.isArray(jobList)) {
          for (const job of jobList) {
            if (!job?.id || !matchesId(job.id)) continue;
            if (sweepSkipsShells && isShellJob(job)) continue;
            // Y sólo cuentan los trabajos que DECLARAN ese owner: la lista trae también los globales.
            if (parentId !== null && (job.owner ?? job.ownerSession) !== parentId) continue;
            if (job.status === 'running' || job.status === 'stopping') {
              try {
                jobs.kill(job.id, jobCaller(parentAgent), 'deleted active subagent');
                stoppedJobs.push(job.id);
                if (!deletedActive.includes(job.id)) deletedActive.push(job.id);
              } catch { /* ignore */ }
            }
          }
        }
      }

      // If specific IDs were given that are not in activeById, still attempt interrupt on subagents service
      if (idSet) {
        for (const targetId of idSet) {
          if (deletedActive.includes(targetId) || resultsById.has(targetId)) continue;
          const liveAgent = agentsSvc?.get?.(targetId);
          const isRunning = liveAgent && (liveAgent.status === 'running' || liveAgent.status === 'busy');
          // Con parent explícito, el agente vivo tiene que declarar ESE parent: un id pedido nunca
          // autoriza a cancelar trabajo de otro parent.
          if (isRunning && parentId !== null && parentOfAgent(liveAgent) !== parentId) continue;
          if (isRunning) {
            try { liveAgent.cancel?.({ kind: 'user' }); } catch { /* ignore */ }
            try { ctx?.subagents?.interrupt?.(targetId, { kind: 'user', parentSessionId: parentId ?? parentOfAgent(liveAgent) ?? undefined }); } catch { /* ignore */ }
            deletedActive.push(targetId);
          }
        }
      }
    }

    // El drenaje del host es dirigido (`drainContinuableChildren(parent, childIds)` exige el parent exacto y vivo
    // e itera `childIds`): se agrupan los ids por parent y sin ids no drena nada.
    const completedIdsByParent = new Map();
    for (const [id, result] of [...resultsById.entries()]) {
      if (!matchesId(id) || !matchesParent(result.parentId)) continue;
      const isFailed = result.status === 'failed' || result.status === 'cancelled' || result.status === 'interrupted';
      const isCompleted = result.status === 'done';
      if (isFailed && normalizedStatuses.has('failed')) {
        resultsById.delete(id);
        deletedFailed.push(id);
      } else if (isCompleted && normalizedStatuses.has('completed') && (!onlyVerified || result.verified === true)) {
        resultsById.delete(id);
        deletedCompleted.push(id);
        const owner = typeof result.parentId === 'string' && result.parentId ? result.parentId : null;
        if (owner) {
          if (!completedIdsByParent.has(owner)) completedIdsByParent.set(owner, []);
          completedIdsByParent.get(owner).push(id);
        }
      }
    }

    // Se consulta por `get` como el resto de servicios del perfil: un acceso por propiedad sobre un
    // nombre fuera de `inject` lanza, y aquí la comprobación de tipo quedaría sin efecto.
    const subagents = ctx?.get?.('subagents');
    // 0.2.x renombró `drainContinuableChildren` a `drainChildren` (misma firma: parent vivo exacto e
    // ids). Con el nombre viejo solo, borrar terminados ya no liberaba las activaciones residentes.
    const drain = typeof subagents?.drainChildren === 'function'
      ? (owner, ids) => subagents.drainChildren(owner, ids)
      : typeof subagents?.drainContinuableChildren === 'function'
        ? (owner, ids) => subagents.drainContinuableChildren(owner, ids)
        : null;
    if (completedIdsByParent.size > 0 && drain) {
      for (const [ownerParentId, childIds] of completedIdsByParent) {
        if (childIds.length === 0) continue;
        const ownerAgent = ctx?.get?.('agents')?.get?.(ownerParentId);
        // El host exige el agente vivo exacto: sin él no se drena (límite declarado, no se inventa ruta).
        if (!ownerAgent) continue;
        try {
          Promise.resolve(drain(ownerAgent, [...childIds])).catch(() => {});
        } catch { /* ignore */ }
      }
    }

    const allDeletedSet = new Set([...deletedActive, ...deletedFailed, ...deletedCompleted]);
    for (const id of allDeletedSet) rememberDeleted(id);
    // Subsesiones hijas terminadas podadas: ya no vuelven a la barra lateral ni a la lista global.
    // Solo completed/failed cuentan como podados (los activos se interrumpen, no se archivan como
    // terminados). Nunca se archiva el parent pedido ni la raíz: archivar una hija no toca el chat raíz.
    const justPruned = [...new Set([...deletedFailed, ...deletedCompleted])];
    for (const id of justPruned) rememberPruned(id);
    try {
      const registry = ctx?.get?.('workspaceRegistry');
      if (typeof registry?.archiveSession === 'function') {
        for (const id of justPruned) {
          if (!id || id === parentId) continue;
          try { Promise.resolve(registry.archiveSession(id)).catch(() => {}); } catch { /* best-effort */ }
        }
      }
    } catch { /* sin servicio opcional: la poda en memoria ya ocurrió */ }
    // Liberar memoria y disco de verdad: borrar los spills asociados en `subagent-outputs`.
    let freedSpillFiles = 0;
    let freedChars = 0;
    try {
      const freed = cleanupSpillFiles([...allDeletedSet], home);
      freedSpillFiles = freed.spillFiles;
      freedChars = freed.freedChars;
    } catch { /* el borrado de memoria ya ocurrió: el spill es best-effort */ }
    for (const id of allDeletedSet) {
      // Sin spill en disco, los caracteres del resumen en memoria también se liberan.
      if (freedChars === 0 && spillCharsById.get(id)) freedChars += spillCharsById.get(id);
    }

    const summary = {
      deletedCount: allDeletedSet.size,
      deletedIds: [...allDeletedSet],
      deletedByStatus: {
        active: deletedActive,
        failed: deletedFailed,
        completed: deletedCompleted,
      },
      stoppedJobs,
      prunedIds: [...prunedIds],
      normalizedStatuses: [...normalizedStatuses],
      parentId,
      idSet: idSet ? [...idSet] : null,
      remainingActive: activeById.size,
      remainingResults: resultsById.size,
      freedSpillFiles,
      freedChars,
      historySummary: historySummary(),
    };

    for (const listener of [...deleteListeners]) {
      try {
        listener(summary);
      } catch { /* ignore */ }
    }

    return summary;
  }

  function dispose() {
    for (const id of [...watchdogs.keys()]) stopInactivityWatchdog(id);
    deleteListeners.clear();
  }

  return {
    recordStart,
    recordEnd,
    recordFileMutation,
    recordToolActivity,
    progressOf,
    markVerified,
    startInactivityWatchdog,
    stopInactivityWatchdog,
    cancelCascade,
    deleteSubagents,
    historySummary,
    summary: historySummary,
    onDelete,
    scheduleWithConcurrency,
    getQueueStatus,
    getResult: (id) => resultsById.get(id),
    /** ¿Se borró este id y no volvió a arrancar? Para ignorar avisos de fin tardíos. */
    isDeleted: (id) => deletedTombstones.has(id),
    /** Subsesiones hijas podadas (completed/failed borrados) y archivadas en modo best-effort. */
    getPrunedIds: () => [...prunedIds],
    isPruned: (id) => prunedIds.has(id),
    listResults: () => [...resultsById.values()],
    listActive: () => [...activeById.values()],
    metrics: () => ({
      activeCount: activeById.size,
      recordedCount: resultsById.size,
    }),
    dispose,
  };
}
