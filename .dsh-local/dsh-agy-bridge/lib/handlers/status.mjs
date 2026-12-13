// Identidad, estado y control: dsh_identity, dsh_context_health, dsh_connection_status, dsh_model y
// dsh_goal. Las consultas de estado devuelven un texto breve para el modelo y el detalle en
// structuredContent; antes el mismo JSON viajaba dos veces.
import { resolveDshBase } from '../base-url.mjs';
import { normalizeAgentIdentity } from '../agent-identity.mjs';
import { readContextHealth, DEFAULT_CONTEXT_HEALTH_TIMEOUT_MS, MAX_CONTEXT_HEALTH_TIMEOUT_MS } from '../context-health.mjs';
import { readConnectionHealth } from '../connection-health.mjs';
import { selectAndVerifyModel, inspectModelDrift } from '../session-controls.mjs';
import { runGoal } from '../goal-control.mjs';
import { createCodexAccountController } from '../codex-accounts.mjs';
import { fail, ok } from '../mcp-result.mjs';

const PRESSURE = { high: 'alta', normal: 'normal', unknown: 'desconocida' };
const COMPACTION = { running: 'en curso', completed: 'completada', failed: 'falló', none: 'ninguna registrada', unknown: 'desconocida' };
const OVERALL = { ok: 'bien', warning: 'atención', unknown: 'desconocido' };

/** Resumen de una lectura de contexto: lo que el modelo necesita para decidir, en pocas líneas. */
export function describeContextHealth(status) {
  const p = status.pressure ?? {};
  const used = p.usedTokens !== undefined && p.contextWindow !== undefined ? ` (${p.usedTokens} de ${p.contextWindow} tokens, ${p.percent}%)` : '';
  const route = status.effectiveRequest?.provider || status.effectiveRequest?.model ? ` · modelo ${[status.effectiveRequest.provider, status.effectiveRequest.model].filter(Boolean).join('/')}` : '';
  return [
    `Contexto de ${status.sessionId}: ${OVERALL[status.status] ?? status.status}. Presión ${PRESSURE[p.status] ?? p.status}${used}${p.reason ? ` [${p.reason}]` : ''}; compactación ${COMPACTION[status.compaction?.status] ?? status.compaction?.status}${route}.`,
    ...(status.warnings ?? []).map((warning) => `- ${warning}`),
    'Solo lectura: no compacta ni estima con el uso acumulado. Detalle en structuredContent.',
  ].join('\n');
}

/**
 * Detalle de dsh_connection_status sin repeticiones: las filas no repiten la carpeta del proyecto
 * (ya está en project.cwd) y se omiten los campos vacíos.
 */
export function compactConnection(status) {
  const cwd = status.project?.cwd;
  const slim = (row) => Object.fromEntries(Object.entries(row).filter(([key, value]) => value !== undefined && !(key === 'cwd' && typeof value === 'string' && value.replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase() === cwd)));
  return { ...status, sessions: { ...status.sessions, roots: (status.sessions?.roots ?? []).map(slim), children: (status.sessions?.children ?? []).map(slim) } };
}

const WATCHER = { running: 'activo', unverified: 'sin verificar', stopped: 'detenido', unknown: 'desconocido' };

export function describeConnection(status) {
  const s = status.sessions ?? {};
  const c = s.counts ?? {};
  const affinity = status.affinity?.status === 'present'
    ? `raíz fijada ${status.affinity.sessionId}${status.affinity.activeRoot === true ? ' (trabajando)' : status.affinity.activeRoot === false ? ' (en reposo)' : ''}`
    : status.affinity?.status === 'missing' ? 'sin raíz fijada' : 'afinidad desconocida';
  const d = status.deliveries ?? {};
  const deliveries = d.status === 'available'
    ? ('consumer' in d && d.consumer ? `tu consumidor: ${d.consumer.deliveries} entregas, ${d.consumer.unacknowledged} sin acusar` : `${d.consumerCount} consumidores, ${d.notices} avisos`)
    : d.status === 'missing' ? 'sin registro de avisos' : 'avisos desconocidos';
  return [
    `Proyecto ${status.project?.cwd}: ${s.status === 'available' ? `${c.roots} raíces (${c.runningRoots} trabajando), ${c.children} hijas (${c.runningChildren} trabajando)` : `sesiones desconocidas${s.reason ? ` (${s.reason})` : ''}`}; ${affinity}; vigía ${WATCHER[status.watcher?.status] ?? status.watcher?.status}; ${deliveries}.`,
    ...(status.guidance ?? []).map((line) => `- ${line}`),
    'Solo lectura. Filas por sesión en structuredContent.',
  ].join('\n');
}

/** @param {import('./deps.mjs').BridgeDeps} deps */
export function statusHandlers({ client, env, log, pickCwd, requireConsumer, monitor, consumerIdentities, initializeClientInfo }) {
  const codexAccounts = createCodexAccountController({ client, env, log });
  return {
    dsh_identity(args) {
      const consumer = typeof args.consumer_id === 'string' ? args.consumer_id.trim() : '';
      if (!consumer || consumer.length > 256 || /\p{C}/u.test(consumer)) return fail('consumer_id debe tener entre 1 y 256 caracteres imprimibles.');
      const declared = initializeClientInfo();
      const identity = normalizeAgentIdentity({
        ...declared,
        client: args.client ?? declared.client,
        app: args.app,
        agent: args.agent,
        provider: args.provider,
        model: args.model,
      });
      consumerIdentities.set(consumer, identity);
      return ok('Identidad declarada guardada para este consumidor en esta conexión MCP. Los datos no autentican al agente ni verifican el modelo.', { consumerId: consumer, identity, verified: false });
    },
    async dsh_context_health(args) {
      const id = typeof args.session_id === 'string' ? args.session_id.trim() : '';
      if (!id) return fail('Falta "session_id".');
      if (Object.hasOwn(args, 'timeout_ms') && (!Number.isSafeInteger(args.timeout_ms) || args.timeout_ms < 1 || args.timeout_ms > MAX_CONTEXT_HEALTH_TIMEOUT_MS)) {
        return fail(`timeout_ms debe ser un entero entre 1 y ${MAX_CONTEXT_HEALTH_TIMEOUT_MS}.`);
      }
      const status = await readContextHealth({ client, sessionId: id, timeoutMs: args.timeout_ms ?? DEFAULT_CONTEXT_HEALTH_TIMEOUT_MS });
      return ok(describeContextHealth(status), status);
    },
    async dsh_connection_status(args) {
      const project = pickCwd(args);
      if (Object.hasOwn(args, 'timeout_ms') && (!Number.isSafeInteger(args.timeout_ms) || args.timeout_ms < 1 || args.timeout_ms > 30_000)) {
        return fail('timeout_ms debe ser un entero entre 1 y 30000.');
      }
      const status = compactConnection(await readConnectionHealth({
        client,
        cwd: project,
        base: resolveDshBase({ env }),
        stateDir: env.DSH_BRIDGE_STATE_DIR,
        consumerId: typeof args.consumer_id === 'string' ? args.consumer_id : undefined,
        timeoutMs: args.timeout_ms,
      }));
      return ok(describeConnection(status), status);
    },
    async dsh_subagent_routes() {
      const catalog = await client.subagentRoutes();
      if (!Array.isArray(catalog?.routes)) return fail('CLDESH no devolvió un catálogo de subagentes válido.', { errorCode: 'bad-response' });
      const selected = catalog.routes.filter((route) => route?.selected === true);
      return ok(`CLDESH: ${catalog.routes.length} rutas de subagentes, ${selected.length} seleccionadas. Catálogo y estado de cada ruta en structuredContent.`, catalog);
    },
    async dsh_model(args) {
      let value;
      switch (args.action) {
        case 'catalog': value = await client.modelCatalog(); break;
        case 'select':
          value = await selectAndVerifyModel({ client, sessionId: args.session_id, provider: args.provider, modelQuery: args.model, reasoningEffort: args.reasoning_effort });
          monitor(pickCwd(args))?.setExpectedModel?.(args.session_id, value);
          break;
        case 'inspect':
          value = await inspectModelDrift({ client, sessionId: args.session_id, expectedProvider: args.provider, expectedModel: args.model });
          break;
        default:
          return fail('Acción de modelo inválida.');
      }
      return ok(JSON.stringify(value), value);
    },
    async dsh_goal(args) {
      const id = typeof args.session_id === 'string' ? args.session_id.trim() : '';
      if (!id) return fail('Falta "session_id".');
      const result = await runGoal({ client, sessionId: id, action: args.action, objective: args.objective, rounds: args.rounds });
      const structured = { sessionId: id, action: args.action, applied: result.ok, ...(result.commandId ? { commandId: result.commandId } : {}) };
      return result.ok ? ok(result.text, structured) : fail(result.text, structured);
    },
    async dsh_codex_accounts(args) {
      if (args.action === 'status') {
        const result = await codexAccounts.readStatus({ forceRefresh: args.force_refresh === true });
        return ok(result.text, result.structured);
      }
      const consumerId = requireConsumer(args);
      if (args.action === 'select') {
        const accountId = typeof args.account_id === 'string' ? args.account_id.trim() : '';
        if (!accountId) return fail('dsh_codex_accounts: falta account_id para select. Consulta action "status" para ver los id válidos.', { errorCode: 'invalid-argument' });
        const result = await codexAccounts.selectAccount({
          accountId,
          consumerId,
          allowWhileRunning: args.allow_while_running === true,
        });
        return ok(result.text, result.structured);
      }
      if (args.action === 'rotate') {
        const result = await codexAccounts.rotateAccount({
          consumerId,
          minRemainingPercent: args.min_remaining_percent,
          onlyIfBelowPercent: args.only_if_below_percent,
          forceRefresh: args.force_refresh ?? true,
          allowWhileRunning: args.allow_while_running === true,
        });
        return ok(result.text, result.structured);
      }
      return fail('Acción de cuentas Codex inválida.');
    },
  };
}
