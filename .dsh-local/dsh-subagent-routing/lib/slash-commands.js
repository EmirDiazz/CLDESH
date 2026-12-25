// Comandos de barra del perfil (/status, /usage, /cost, /context, /agents, /archive, /mcp, /plugins,
// /skills, /diff, /fork, /effort…) y el freno de presupuesto por turno (E28) en `tools/pre-execute`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scopeOf } from '@deepseek-ai/dsh-scope';
import { createCheckpoints } from '../../dsh-checkpoints/lib/index.js';
import { mcpInventory } from '../../dsh-extra-tools/lib/mcp-status.js';
import { readCustomPrices } from './custom-prices.js';
import { discoverSkillsInDirectories, expandHomePath } from './skills-discovery.js';
import { noArgs } from './command-args.js';
import { readSessionContextMetrics } from './context-metrics.js';
import { forkSessionFromAgent } from './session-fork.js';
import {
  formatCompactTokens,
  readSessionTokenUsage,
  resolveCurrentAgentConfig,
  sessionCostByModel,
} from './usage-accounting.js';

function skillCatalogEntries(event) {
  return event?.type === 'user/message' && event.data?.source?.kind === 'skill-catalog' && Array.isArray(event.data.source.entries)
    ? event.data.source.entries
    : undefined;
}

function skillCatalogFromSnapshot(session) {
  let events;
  try { events = session?.snapshotEvents?.() ?? []; } catch { return undefined; }
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const entries = skillCatalogEntries(events[i]);
    if (entries) return entries;
  }
  return undefined;
}

/** Último catálogo de skills inyectado en la sesión. Con `eventAt` no copia el log. */
export function latestSkillCatalogEntries(session) {
  if (typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq)) {
    for (let seq = session.seq - 1; seq >= 0; seq -= 1) {
      const event = session.eventAt(seq);
      if (!event) return skillCatalogFromSnapshot(session);
      const entries = skillCatalogEntries(event);
      if (entries) return entries;
    }
    return undefined;
  }
  return skillCatalogFromSnapshot(session);
}

/** «850 ms», «12 s», «3 min 05 s», «1 h 02 min»: antes /agents mostraba «184233ms». @param {number} ms */
export function formatElapsed(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '0 s';
  if (value < 1000) return `${Math.round(value)} ms`;
  const seconds = Math.floor(value / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Costo en dólares o «sin precio» (null/undefined = el modelo no tiene tarifa: nunca «$0»). */
export function formatUsd(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `$${value.toFixed(4)}` : 'sin precio';
}

/** Configuración de hooks compatibles con Claude Code del perfil (`.dsh-local/dsh-hooks/hooks.json`). */
export const HOOKS_FILE = fileURLToPath(new URL('../../dsh-hooks/hooks.json', import.meta.url));

/**
 * Herramientas que ve un agente: 0.3 expone `getAll(scope)` y ya no `schemas(agent)`. Se conserva
 * `schemas` como respaldo para hosts viejos y fixtures.
 * @param {any} ctx
 * @param {any} agent
 * @returns {number}
 */
function mountedToolCount(ctx, agent) {
  try {
    const tools = ctx?.tools;
    if (typeof tools?.getAll === 'function') {
      const scope = agent?.ctx ? scopeOf(agent.ctx) : undefined;
      return tools.getAll(scope).length;
    }
    const schemas = tools?.schemas?.(agent);
    return Array.isArray(schemas) ? schemas.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Filas del Loader (id, paquete, config, activa). Devuelve `undefined` si el host
 * no expone el servicio, para que las introspecciones declaren el inventario no disponible.
 */
export function loaderEntries(ctx) {
  const loader = typeof ctx?.get === 'function' ? ctx.get('loader') : ctx?.loader;
  if (!loader || typeof loader.entries !== 'function') return undefined;
  try {
    return [...loader.entries()]
      .filter((entry) => !entry?.options?.group)
      .map((entry) => ({
        id: String(entry.options?.id ?? ''),
        name: String(entry.options?.name ?? ''),
        config: entry.options?.config,
        enabled: entry.disabled !== true,
      }));
  } catch {
    return undefined;
  }
}

/**
 * Registra los comandos de barra del perfil y el freno de presupuesto por turno (E28).
 * @param {any} ctx
 * @param {{ lifecycle?: any, controlPlane?: any, taskBoard?: any, usageTracker: any, knownSessions?: any, delegationGate?: any }} deps
 */
export function registerSlashCommands(ctx, { lifecycle, controlPlane, taskBoard, usageTracker, knownSessions, delegationGate }) {
  const sessionPrefs = new Map();
  const getPrefs = (sessionId = 'default') => {
    if (!sessionPrefs.has(sessionId)) {
      sessionPrefs.set(sessionId, {
        title: null,
        archived: false,
        effort: 'high',
        theme: 'claude-warm',
        outputStyle: 'concise',
        statusline: ['permission', 'plan', 'context', 'shortcuts'],
        vim: false,
        extraDirs: [],
        keybindings: {
          interrupt: 'Escape',
          cycleMode: 'Shift+Tab',
          newSession: 'Ctrl+L',
          help: '?',
        },
      });
    }
    return sessionPrefs.get(sessionId);
  };

  // Raíz del presupuesto: la misma que usa la liquidación de `subagent/end` (control-plane). Antes el
  // filtro usaba solo `parentSession`, así que un nieto consultaba el presupuesto de su padre (que no
  // tiene ninguno) y seguía gastando después de agotar el de la raíz.
  const budgetRootId = (agent) => controlPlane?.resolveRootSessionId?.(agent)
    ?? agent?.session?.header?.parentSession ?? agent?.id ?? 'default';

  // E28: Guard tool executions when turn budget is reached mid-turn
  ctx.on?.('tools/pre-execute', async (exec, next) => {
    const agent = exec?.agent;
    const rootId = budgetRootId(agent);
    const check = usageTracker.checkBudgetGate(rootId);
    if (check.exceeded) {
      lifecycle?.cancelCascade?.(rootId);
      return { kind: 'deny', reason: check.reason };
    }
    return next();
  }, { prepend: true });

  const commands = ctx.get?.('commands');
  if (!commands?.register) return { getPrefs };

  function collectDescendantSessionUsage(rootId, customPrices) {
    const sessionsById = new Map();
    if (knownSessions instanceof Map) {
      for (const [id, sess] of knownSessions.entries()) {
        if (sess) sessionsById.set(id, sess);
      }
    }
    const liveAgents = ctx?.get?.('agents')?.list?.() ?? [];
    for (const a of liveAgents) {
      if (a?.id && a?.session) sessionsById.set(a.id, a.session);
    }

    const belongsToRoot = (sessionId) => {
      let current = sessionsById.get(sessionId) ?? ctx?.get?.('sessions')?.get?.(sessionId);
      const seen = new Set();
      while (current?.header?.parentSession && !seen.has(current.header.parentSession)) {
        if (current.header.isSeeded === true && current.header.origin !== 'subagent' && !(Number.isSafeInteger(current.header.delegationDepth) && current.header.delegationDepth > 0)) {
          return false;
        }
        const parentId = current.header.parentSession;
        if (parentId === rootId) return true;
        seen.add(parentId);
        current = sessionsById.get(parentId) ?? ctx?.get?.('sessions')?.get?.(parentId);
      }
      return false;
    };

    const bySubId = new Map();
    for (const [id, sess] of sessionsById.entries()) {
      if (id === rootId || !belongsToRoot(id)) continue;
      const usage = readSessionTokenUsage(ctx, sess);
      if (usage.total <= 0) continue;
      const liveAgent = ctx?.get?.('agents')?.get?.(id);
      const cfg = resolveCurrentAgentConfig({ session: sess, options: liveAgent?.options });
      const route = `${cfg.provider}/${cfg.model}`;
      const byModel = sessionCostByModel(sess, usage, cfg.model, customPrices);
      const costUsd = byModel.complete ? byModel.costUsd : null;
      bySubId.set(id, { id, route, provider: cfg.provider, model: cfg.model, tokens: usage.total, costUsd });
    }
    return bySubId;
  }

  function buildCombinedUsageReport(agent) {
    const rootId = controlPlane?.resolveRootSessionId?.(agent) ?? agent?.session?.header?.parentSession ?? agent?.id ?? 'default';
    const cfg = resolveCurrentAgentConfig(agent);
    const rootUsage = readSessionTokenUsage(ctx, agent?.session);
    const customPrices = readCustomPrices(ctx);
    const rootByModel = sessionCostByModel(agent?.session, rootUsage, cfg.model, customPrices);
    const rootCostUsd = rootByModel.costUsd;
    const rootModels = rootByModel.rows;

    const s = usageTracker.summary();
    const byRoute = new Map();
    // costUsd sums priced requests only; requests without a price are counted apart ("sin precio").
    /** @param {string} routeKey @param {{tokens?: number, costUsd?: number|null, requests?: number, pricedRequests?: number, estimated?: boolean}} usage */
    const addRouteUsage = (routeKey, { tokens = 0, costUsd = null, requests = 1, pricedRequests, estimated = false }) => {
      if (tokens <= 0 && !(costUsd > 0)) return;
      const priced = pricedRequests ?? (costUsd === null ? 0 : requests);
      const prev = byRoute.get(routeKey) ?? { route: routeKey, tokens: 0, costUsd: 0, requests: 0, pricedRequests: 0, estimated: false };
      prev.tokens += tokens;
      prev.costUsd = Number((prev.costUsd + (costUsd ?? 0)).toFixed(6));
      prev.requests += requests;
      prev.pricedRequests += priced;
      prev.estimated = prev.estimated || estimated;
      byRoute.set(routeKey, prev);
    };

    for (const p of s.providers) {
      const modelSuffix = p.models?.length === 1 && !p.provider.includes('/') ? `/${p.models[0]}` : '';
      addRouteUsage(`${p.provider}${modelSuffix}`, {
        tokens: p.tokens,
        costUsd: p.costUsd,
        requests: p.requests,
        pricedRequests: p.pricedRequests,
        estimated: p.estimatedRequests > 0,
      });
    }

    const sessionSubs = collectDescendantSessionUsage(rootId, customPrices);
    for (const [subId, item] of sessionSubs.entries()) {
      if (!usageTracker.hasSubagent?.(subId)) {
        addRouteUsage(item.route, { tokens: item.tokens, costUsd: item.costUsd, requests: 1 });
      }
    }

    for (const r of lifecycle?.listResults?.() ?? []) {
      const rTok = Number(r.usage?.tokens ?? 0) || 0;
      const rCost = Number.isFinite(r.usage?.costEstimate) ? r.usage.costEstimate : null;
      if (rTok > 0 && !sessionSubs.has(r.id) && !usageTracker.hasSubagent?.(r.id) && s.totalTokens === 0) {
        addRouteUsage(r.route || 'subagent', { tokens: rTok, costUsd: rCost, requests: 1, estimated: r.usage?.estimated === true });
      }
    }

    const subRoutes = [...byRoute.values()];
    const subTokens = subRoutes.reduce((acc, r) => acc + r.tokens, 0);
    const subCostUsd = Number(subRoutes.reduce((acc, r) => acc + r.costUsd, 0).toFixed(6));
    const subUnpricedRequests = subRoutes.reduce((acc, r) => acc + (r.requests - r.pricedRequests), 0);
    const subEstimated = subRoutes.some((r) => r.estimated);
    const costEstimated = subRoutes.some((r) => r.estimated && r.pricedRequests > 0);
    const totalTokens = rootUsage.total + subTokens;
    const hasPrice = rootCostUsd !== null || subRoutes.some((r) => r.pricedRequests > 0);
    const totalCostUsd = (rootCostUsd ?? 0) + subCostUsd;
    // The total is partial when some priced source is missing a price (root or subagent requests).
    const costComplete = subUnpricedRequests === 0 && rootByModel.complete;

    return {
      cfg,
      rootUsage,
      rootCostUsd,
      rootCostComplete: rootByModel.complete,
      rootModels,
      subTokens,
      subCostUsd,
      subRoutes,
      subEstimated,
      costEstimated,
      subUnpricedRequests,
      totalTokens,
      totalCostUsd,
      hasPrice,
      costComplete,
      trackerSummary: s,
    };
  }

  // "≈" marks numbers built from character estimates (the provider reported no usage).
  const approxMark = (estimated) => (estimated ? '≈' : '');
  const estimateLegend = '(≈ = estimado: el proveedor no reportó uso)';
  /** Una fila por modelo del chat raíz; solo cuando hubo más de uno. @param {Array<any>} rows @param {string} indent */
  const modelBreakdownRows = (rows, indent) => (rows?.length > 1 ? rows.map((r) => {
    const cost = r.costUsd === null ? 'sin precio' : `$${r.costUsd.toFixed(4)}`;
    const cache = r.cacheReadTokens || r.cacheWriteTokens ? `, caché lectura: ${r.cacheReadTokens}, caché escritura: ${r.cacheWriteTokens}` : '';
    return `${indent}- ${r.key}: ${r.total} tokens (entrada: ${r.input}, salida: ${r.output}${cache} · ${cost})`;
  }) : []);
  const totalCostLabel = (report) => {
    if (!report.hasPrice) return 'sin precio configurado';
    const partial = report.costComplete ? '' : ' (parcial: faltan precios de algunas fuentes)';
    return `${approxMark(report.costEstimated)}$${report.totalCostUsd.toFixed(4)}${partial}`;
  };

  /**
   * Cómo cargar la tarifa que falta. Los modelos del chat raíz se nombran con el comando exacto;
   * los subagentes solo se nombran por ruta (proveedor/modelo), porque el id del modelo puede llevar «/».
   * @param {any} report
   */
  const pricingHint = (report) => {
    if (report.hasPrice && report.costComplete) return '';
    if (report.totalTokens <= 0) return '';
    /** @type {string[]} */
    const rootMissing = report.rootModels.length > 0
      ? report.rootModels.filter((/** @type {any} */ r) => r.costUsd === null).map((/** @type {any} */ r) => r.model)
      : (report.rootCostUsd === null && report.rootUsage.total > 0 ? [report.cfg.model] : []);
    const models = [...new Set(rootMissing.filter((m) => typeof m === 'string' && m !== '' && m !== 'default' && m !== 'desconocido'))];
    const subMissing = report.subRoutes.filter((/** @type {any} */ r) => r.requests > r.pricedRequests).map((/** @type {any} */ r) => r.route);
    const parts = ['Carga la tarifa con /prices <modelo> <entrada> <salida> (USD por millón de tokens).'];
    if (models.length > 0) parts.push(`Para este chat: ${models.map((m) => `/prices ${m.trim().toLowerCase()} <entrada> <salida>`).join(' · ')}`);
    if (subMissing.length > 0) parts.push(`Subagentes sin tarifa: ${subMissing.join(', ')}.`);
    return `\n${parts.join('\n')}`;
  };
  /** Estados reales de `Agent.status` en 0.2.1 (`dsh-agent`: 'idle' | 'running'). */
  /** @type {Record<string, string>} */
  const AGENT_STATUS_LABEL = { idle: 'en espera', running: 'trabajando' };
  /** @param {unknown} status */
  const agentStatusLabel = (status) => {
    if (status === undefined || status === null) return AGENT_STATUS_LABEL.idle;
    return AGENT_STATUS_LABEL[String(status)] ?? `desconocido (${String(status)})`;
  };

  /** Estados de un subagente (`lifecycle.js`): running, queued, done, failed, cancelled, interrupted. */
  /** @type {Record<string, string>} */
  const SUBAGENT_STATUS_LABEL = {
    running: 'trabajando', queued: 'en cola', done: 'terminado', completed: 'terminado',
    failed: 'fallido', cancelled: 'cancelado', interrupted: 'interrumpido',
  };
  /** @param {unknown} status */
  const subagentStatusLabel = (status) => SUBAGENT_STATUS_LABEL[String(status)] ?? String(status ?? 'desconocido');
  /** @type {Record<string, string>} */
  const NESTED_MODE_LABEL = { allow: 'allow (se permiten)', ask: 'ask (te pide permiso)', deny: 'deny (bloqueados)' };
  /** @param {string} mode */
  const nestedModeLabel = (mode) => NESTED_MODE_LABEL[mode] ?? mode;

  /** Comandos que no llevan argumentos: con texto de más responden con el uso. */
  const NO_ARGS_COMMANDS = new Set(['status', 'cost', 'context', 'hooks', 'mcp', 'plugins', 'memory', 'doctor']);

  const defs = [
    {
      name: 'status',
      description: 'Mostrar estado de la sesión, modelo, directorio y subagentes activos',
      handler: ({ agent }) => {
        const cwd = agent?.session?.header?.cwd ?? process.cwd();
        const preset = agent?.session?.header?.agentPreset ?? 'multi-agent';
        const cfg = resolveCurrentAgentConfig(agent);
        // Solo los hijos de este chat: el gestor lista también los de otras raíces.
        const active = lifecycle.listActive().filter((a) => !agent?.id || a.parentId === agent.id).length;
        return {
          kind: 'success',
          text: `Estado: ${agentStatusLabel(agent?.status)} · Preset: ${preset} · Modelo: ${cfg.label}\nDirectorio: ${cwd} · Subagentes activos: ${active}`,
        };
      },
    },
    {
      name: 'usage',
      description: 'Mostrar tokens y llamadas agregadas por proveedor y configurar presupuesto (/usage budget <tokens>)',
      input: { hint: '[budget <tokens> [usd]]' },
      handler: ({ agent, rawInput = '' }) => {
        const rootId = budgetRootId(agent);
        const trimmed = rawInput.trim();
        const budgetWord = /^(?:budget|presupuesto)(?:\s|$)/i.test(trimmed);
        if (trimmed && !budgetWord) {
          return { kind: 'error', text: `Argumento no reconocido: «${trimmed}». Uso: /usage (sin argumentos) o /usage budget|presupuesto <tokens> [usd].` };
        }
        if (budgetWord) {
          const budgetMatch = /^(?:budget|presupuesto)\s+(\d+)(?:\s+([0-9.]+))?$/i.exec(trimmed);
          const maxTokens = Number(budgetMatch?.[1]);
          const maxCostUsd = budgetMatch?.[2] === undefined ? 0 : Number(budgetMatch[2]);
          if (!budgetMatch || !Number.isSafeInteger(maxTokens) || maxTokens < 0 || !Number.isFinite(maxCostUsd) || maxCostUsd < 0) {
            return { kind: 'error', text: 'Uso: /usage budget <tokens> [usd] (alias: presupuesto). Tokens: entero seguro ≥ 0; USD: decimal finito ≥ 0. Cero desactiva ese límite.' };
          }
          usageTracker.setTurnBudget(rootId, { maxTokens, maxCostUsd });
          const tokenLimit = maxTokens > 0 ? `máx ${maxTokens} tokens` : 'sin límite de tokens';
          return {
            kind: 'success',
            text: maxTokens === 0 && maxCostUsd === 0
              ? 'Presupuesto de turno desactivado (sin límites de tokens ni USD).'
              : `Presupuesto de turno fijado: ${tokenLimit}${maxCostUsd ? ` / $${maxCostUsd} estimados` : ''}.`,
          };
        }
        const report = buildCombinedUsageReport(agent);
        const mark = approxMark(report.subEstimated);
        const costLabel = totalCostLabel(report);
        const rootCostLabel = report.rootCostUsd === null
          ? 'sin precio configurado'
          : `$${report.rootCostUsd.toFixed(4)}${report.rootCostComplete ? '' : ' + tramos sin precio'}`;
        const subRows = report.subRoutes.map((r) => {
          const rMark = approxMark(r.estimated);
          const unpriced = r.requests - r.pricedRequests;
          const rCost = r.pricedRequests === 0
            ? 'sin precio configurado'
            : `${rMark}$${r.costUsd.toFixed(4)}${unpriced > 0 ? ` + ${unpriced} sin precio` : ''}`;
          const estLabel = r.estimated ? ' · estimado' : '';
          return `- Subagentes (${r.route}): ${rMark}${r.tokens} tokens (${rCost}${estLabel}) en ${r.requests === 1 ? '1 llamada' : `${r.requests} llamadas`}`;
        });
        if (subRows.length === 0) {
          subRows.push(`- Subagentes: ${report.subTokens} tokens (sin precio configurado)`);
        }
        const rows = [
          `- Agente raíz (${report.cfg.label}): ${report.rootUsage.total} tokens (entrada: ${report.rootUsage.input}, salida: ${report.rootUsage.output} · ${rootCostLabel})`,
          ...modelBreakdownRows(report.rootModels, '  '),
          ...subRows,
        ].join('\n');
        const legend = report.subEstimated ? `\n${estimateLegend}` : '';
        const resets = usageTracker.resetSubagents?.() ?? [];
        const resetNote = resets.length === 0
          ? ''
          : `\nAviso: el consumo acumulado de ${resets.length} subagente(s) bajó entre reactivaciones (${resets.join(', ')}); ese caso se cuenta completo y el importe puede estar sobrecontado.`;
        return {
          kind: 'success',
          text: `Uso agregado por proveedor (total ${mark}${report.totalTokens} tokens · raíz ${report.rootUsage.total} tok, subagentes ${mark}${report.subTokens} tok · costo: ${costLabel}):\n${rows}${legend}${resetNote}${pricingHint(report)}`,
        };
      },
    },
    {
      name: 'cost',
      description: 'Mostrar costo estimado acumulado por proveedor y subagentes',
      handler: ({ agent }) => {
        const report = buildCombinedUsageReport(agent);
        const mark = approxMark(report.subEstimated);
        const routeParts = report.subRoutes.map((r) => `${r.route}: ${approxMark(r.estimated)}${r.tokens} tok`).join(', ');
        const routeSuffix = routeParts ? ` [${routeParts}]` : '';
        const legend = report.subEstimated ? ` ${estimateLegend}` : '';
        const breakdown = report.rootModels.length > 1
          ? `\nRaíz por modelo:\n${modelBreakdownRows(report.rootModels, '').join('\n')}`
          : '';
        return {
          kind: 'success',
          text: `Costo estimado total: ${totalCostLabel(report)} · ${mark}${report.totalTokens} tokens totales (raíz: ${report.rootUsage.total} tokens · subagentes: ${mark}${report.subTokens} tokens${routeSuffix}).${legend}${breakdown}${pricingHint(report)}`,
        };
      },
    },
    {
      name: 'context',
      description: 'Mostrar eventos y ocupación del contexto de la sesión actual',
      handler: ({ agent }) => {
        const metrics = readSessionContextMetrics(ctx, agent);
        return {
          kind: 'success',
          text: metrics.text,
        };
      },
    },
    {
      name: 'doctor',
      description: 'Mostrar cuántas herramientas monta el preset y cuántas decisiones de permisos hay registradas (no revisa hooks ni el perfil entero)',
      handler: ({ agent }) => {
        const toolCount = mountedToolCount(ctx, agent);
        const rulesCount = controlPlane.decisions().length;
        return {
          kind: 'success',
          text: `Diagnóstico CLDESH: herramientas montadas: ${toolCount} · decisiones de permisos registradas: ${rulesCount}. No comprueba hooks, credenciales ni la composición del perfil.`,
        };
      },
    },
    {
      name: 'hooks',
      description: 'Mostrar estado de los hooks compatibles con Claude Code',
      handler: () => {
        // Junto a este paquete, no en `process.cwd()`: DSH arranca en la carpeta del proyecto y ahí
        // el archivo no existe, así que /hooks decía siempre «0 eventos».
        const hooksFile = HOOKS_FILE;
        let count = 0;
        try {
          const parsed = JSON.parse(fs.readFileSync(hooksFile, 'utf8'));
          count = Object.keys(parsed.hooks ?? parsed).length;
        } catch { /* empty */ }
        return {
          kind: 'success',
          text: `Hooks Claude Code (${hooksFile}): ${count === 0 ? 'montado sin hooks activos (0 eventos)' : count === 1 ? '1 evento configurado' : `${count} eventos configurados`}.`,
        };
      },
    },
    {
      name: 'agents',
      description: 'Mostrar o borrar subagentes activos, fallidos o terminados (/agents [clear|delete] [active|failed|completed|all|<id>])',
      input: { hint: '[clear|delete] [active|failed|completed|all|<id>]' },
      handler: ({ agent, rawInput = '' }) => {
        const arg = String(rawInput ?? '').trim();
        const nestedMode = controlPlane.getNestedSubagentsMode?.(agent) ?? 'ask';

        const deleteVerb = /^(?:clear|clean|delete|remove|rm|borrar|limpiar|eliminar)(?:\s|$)/iu.test(arg);
        if (arg && !deleteVerb && !/^(list|lista|status|estado|tree)$/iu.test(arg)) {
          // Sin verbo explícito solo se borra un id que exista: antes `/agents cualquiera` intentaba borrar.
          const known = new Set([
            ...(lifecycle.listActive?.() ?? []).map((a) => a.id),
            ...(lifecycle.listResults?.() ?? []).map((r) => r.id),
          ].filter(Boolean).map(String));
          const bareIds = arg.split(/[\s,]+/u).filter(Boolean);
          if (!bareIds.length || !bareIds.every((id) => known.has(id))) {
            return {
              kind: 'error',
              text: 'Uso: /agents [list|status] para ver el árbol · /agents clear|delete|borrar [active|failed|completed|all|<id>] para borrar · /agents <id> solo con un id existente.',
            };
          }
        }
        if (arg && !/^(list|lista|status|estado|tree)$/iu.test(arg)) {
          if (typeof lifecycle.deleteSubagents !== 'function') {
            return { kind: 'error', text: 'El gestor de ciclo de vida no soporta borrar subagentes.' };
          }
          const cleanedArg = arg.replace(/^(?:clear|clean|delete|remove|rm|borrar|limpiar|eliminar)\b\s*/iu, '').trim();
          const targetTokens = (cleanedArg || 'all').split(/[\s,]+/u).filter(Boolean);
          const statusFilter = [];
          const idFilter = [];
          for (const tok of targetTokens) {
            if (/^(active|running|activo|activos|failed|error|cancelled|interrupted|fallido|fallidos|fallo|falló|completed|done|finished|idle|terminado|terminados|completado|completados|inactivo|inactivos|all|todos|todo|\*)$/iu.test(tok)) {
              statusFilter.push(tok);
            } else {
              idFilter.push(tok);
            }
          }
          const summary = lifecycle.deleteSubagents({
            status: statusFilter.length > 0 ? statusFilter : undefined,
            ids: idFilter.length > 0 ? idFilter : undefined,
            parentId: agent?.id,
          });
          const parts = [];
          if (summary.deletedByStatus.active.length) parts.push(`activos=${summary.deletedByStatus.active.join(', ')}`);
          if (summary.deletedByStatus.failed.length) parts.push(`fallidos=${summary.deletedByStatus.failed.join(', ')}`);
          if (summary.deletedByStatus.completed.length) parts.push(`completados=${summary.deletedByStatus.completed.join(', ')}`);
          const detail = parts.length ? ` (${parts.join(' · ')})` : '';
          return {
            kind: 'success',
            text: `Subagentes eliminados: ${summary.deletedCount}${detail}. Restantes: ${summary.remainingActive} activos, ${summary.remainingResults} en historial.`,
          };
        }

        const active = (lifecycle.listActive?.() ?? []).filter((a) => !agent?.id || !a.parentId || a.parentId === agent.id);
        const results = (lifecycle.listResults?.() ?? []).filter((r) => !agent?.id || !r.parentId || r.parentId === agent.id);
        if (!active.length && !results.length) {
          return {
            kind: 'success',
            text: `Sin subagentes registrados en esta sesión. Subagentes anidados: ${nestedModeLabel(nestedMode)}. Cámbialo con /nested-subagents allow|ask|deny.`,
          };
        }
        const customPrices = readCustomPrices(ctx);
        // Activos: herramienta en curso y consumo en vivo leído de la sesión del hijo (cada tramo con la
        // tarifa de su modelo; un tramo sin tarifa deja el costo «sin precio», nunca $0).
        const activeLines = active.map((a) => {
          const durMs = Math.max(0, Date.now() - (a.startedAt ?? Date.now()));
          const session = a.agent?.session ?? knownSessions?.get?.(a.id);
          const usage = session ? readSessionTokenUsage(ctx, session) : { total: 0 };
          let cost = null;
          if (session && usage.total > 0) {
            const cfg = resolveCurrentAgentConfig({ session, options: a.agent?.options });
            const byModel = sessionCostByModel(session, usage, cfg.model, customPrices);
            cost = byModel.complete ? byModel.costUsd : null;
          }
          const tool = a.currentTool ? ` · ahora: ${a.currentTool}` : '';
          const calls = a.toolCount ? ` · ${a.toolCount === 1 ? '1 llamada' : `${a.toolCount} llamadas`}` : '';
          return `- ${a.id} [${a.route ?? a.provider ?? 'spawn'}] estado: ${subagentStatusLabel('running')} · ${formatElapsed(durMs)}${tool}${calls} · ${formatCompactTokens(usage.total)} · ${formatUsd(cost)}${a.label ? ` · "${a.label}"` : ''}`;
        });
        const resultLines = results.map((r) => {
          const durMs = Math.max(0, (r.endedAt ?? Date.now()) - (r.startedAt ?? Date.now()));
          return `- ${r.id} [${r.route}] estado: ${subagentStatusLabel(r.status)}${r.verified ? ' (verificado)' : ''} · ${formatElapsed(durMs)} · ${formatCompactTokens(r.usage?.tokens ?? 0)} · ${formatUsd(r.usage?.costEstimate)}`;
        });
        const allLines = [...activeLines, ...resultLines];
        const queue = agent?.id ? delegationGate?.status?.(agent.id) : undefined;
        const queueLine = queue ? `\nCola: ${queue.queued} en espera · límite ${queue.maxConcurrent} simultáneos (DSH_SUBAGENT_MAX_CONCURRENT).` : '';
        return {
          kind: 'success',
          text: `Árbol de subagentes (${allLines.length} · activos: ${active.length} · anidados: ${nestedModeLabel(nestedMode)}):\n${allLines.join('\n')}${queueLine}\n(Usa /agents clear [active|failed|completed|all|<id>] para borrar subagentes)`,
        };
      },
    },
    {
      name: 'nested-subagents',
      description: 'Controlar si los subagentes pueden invocar a más subagentes (/nested-subagents allow | ask | deny | status)',
      input: { hint: '[allow|ask|deny|status]' },
      handler: ({ agent, rawInput = '' }) => {
        const arg = rawInput.trim().toLowerCase();
        const current = controlPlane.getNestedSubagentsMode?.(agent) ?? 'ask';
        if (!arg || arg === 'status') {
          return {
            kind: 'success',
            text: `Modo de subagentes anidados: ${nestedModeLabel(current)}.`,
          };
        }
        if (!['allow', 'ask', 'deny'].includes(arg)) {
          return {
            kind: 'error',
            text: 'Uso: /nested-subagents <allow|ask|deny|status>',
          };
        }
        const rootId = controlPlane.resolveRootSessionId?.(agent) ?? agent?.id ?? 'default';
        controlPlane.setNestedSubagentsMode(rootId, arg);
        const label = arg === 'allow'
          ? 'permitidos en esta sesión (hasta 3 niveles)'
          : arg === 'ask'
            ? 'te pide confirmación en cada nivel anidado'
            : 'bloqueados en esta sesión';
        return {
          kind: 'success',
          text: `Subagentes anidados actualizados a "${nestedModeLabel(arg)}": ${label}.`,
        };
      },
    },
    {
      name: 'archive',
      description: 'Archivar o restaurar una sesión (restore la devuelve a las listas)',
      input: { hint: '[<id> | list | restore <id>]' },
      handler: async ({ agent, rawInput = '' }) => {
        let registry;
        try { registry = ctx?.get?.('workspaceRegistry'); }
        catch { /* Cordis rejects direct access to an unavailable optional service. */ }
        if (typeof registry?.archiveSession !== 'function') {
          return { kind: 'error', text: 'Este host no expone el registro de workspaces; no se puede archivar.' };
        }
        const arg = String(rawInput ?? '').trim();
        if (arg === '' || /^(list|lista)$/iu.test(arg)) {
          const ids = Array.isArray(registry.archivedSessionIds) ? registry.archivedSessionIds.map(String) : [];
          if (!ids.length) return { kind: 'success', text: 'No hay sesiones archivadas.' };
          // El título sale de `sessionQuery.readTitle` (el mismo servicio que usan el overview de
          // storage y search_sessions); el canal es `ctx.get`, lazy como el registro, y si el
          // servicio no está o falla, el id se lista con "(sin título)" sin romper.
          let sessionQuery;
          try { sessionQuery = ctx?.get?.('sessionQuery'); } catch { /* sin servicio: fallback */ }
          let sessions;
          try { sessions = ctx?.get?.('sessions'); } catch { /* sin servicio: todo "archivado" */ }
          const titleText = (raw) => (typeof raw === 'string' ? raw : typeof raw?.title === 'string' ? raw.title : '');
          const rows = await Promise.all(ids.map(async (id) => {
            let title = '';
            try { title = titleText(await sessionQuery?.readTitle?.(id)).replace(/\s+/gu, ' ').trim(); } catch { title = ''; }
            let open = false;
            try { open = Boolean(sessions?.get?.(id)); } catch { open = false; }
            const estado = open ? 'abierto · archivado' : 'archivado';
            return `- ${id} · ${title || '(sin título)'} · ${estado}`;
          }));
          return {
            kind: 'success',
            text: `Sesiones archivadas (${ids.length}):\n${rows.join('\n')}\nLos datos siguen en disco. Lista de nuevo con /archive list; devuélvela con /archive restore <id>.`,
          };
        }
        // Restaurar: el registro no tiene método público, pero conserva el slot del workspace
        // ("unarchiving restores its position", dsh-workspace/lib/index.js:430-434), así que basta
        // reescribir el estado sin ese id. Se usa requireState/setState, que son métodos de la
        // clase (no campos privados) y se verifican antes de usarlos.
        const restore = /^(?:restore|unarchive|desarchivar|restaurar)\s+(\S+)$/iu.exec(arg);
        if (restore !== null) {
          const sessionId = restore[1];
          const archived = Array.isArray(registry.archivedSessionIds) ? registry.archivedSessionIds.map(String) : [];
          if (!archived.includes(sessionId)) {
            return { kind: 'error', text: `La sesión ${sessionId} no está archivada. /archive list muestra las archivadas.` };
          }
          if (typeof registry.requireState !== 'function' || typeof registry.setState !== 'function') {
            return { kind: 'error', text: 'Este host no permite restaurar sesiones: el registro no expone su estado.' };
          }
          try {
            const state = registry.requireState();
            await registry.setState({ ...state, archivedSessionIds: state.archivedSessionIds.filter((id) => id !== sessionId) });
            return { kind: 'success', text: `Sesión ${sessionId} restaurada: vuelve a las listas y conserva su lugar en el workspace.` };
          } catch (error) {
            return { kind: 'error', text: `No se pudo restaurar: ${error instanceof Error ? error.message : String(error)}` };
          }
        }
        const target = arg;
        if (target === agent?.session?.id) {
          return {
            kind: 'error',
            text: 'No archivo la sesión en la que estás: saldría de las listas y tendrías que reabrirla desde el log. Pasa el id de otra sesión (/archive list muestra las archivadas).',
          };
        }
        try {
          await registry.archiveSession(target);
          return { kind: 'success', text: `Sesión ${target} archivada. Los datos quedan en disco; /archive restore ${target} la devuelve a las listas.` };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          // La sesión trabaja y el registro la rechaza (WorkspaceActiveSessionError) hasta que
          // se detiene su actividad: nada se escribió, pero el error crudo no dice qué hacer.
          const isActive = error?.name === 'WorkspaceActiveSessionError' || /WorkspaceActiveSessionError\b/u.test(message) || /cannot archive session .*: the session is active\b/u.test(message);
          if (isActive) {
            return {
              kind: 'error',
              text: `No se pudo archivar: la sesión ${target} está trabajando y nada se archivó. En la interfaz, usa el diálogo «detener y archivar» sobre esa sesión (o detén su trabajo y vuelve a archivar); si después quieres devolverla a las listas, usa /archive restore ${target}. Detalle: ${message}`,
            };
          }
          return { kind: 'error', text: `No se pudo archivar: ${message}` };
        }
      },
    },
    {
      name: 'mcp',
      description: 'Listar los servidores MCP del perfil y su estado de conexión',
      /** @param {{agent?: any}} [exec] */
      handler: ({ agent } = {}) => {
        const lines = mcpInventory(ctx, agent?.ctx ? scopeOf(agent.ctx) : undefined);
        if (lines === undefined) return { kind: 'success', text: 'Servidores MCP: inventario no disponible (Loader ausente o no consultable).' };
        const count = lines.filter((line) => line.startsWith('- ')).length;
        if (count === 0) return { kind: 'success', text: 'No hay servidores MCP montados en este perfil.' };
        return { kind: 'success', text: `Servidores MCP montados (${count}):\n${lines.join('\n')}` };
      },
    },
    {
      name: 'plugins',
      description: 'Listar bundles y plugins activos en el perfil',
      handler: () => {
        const entries = loaderEntries(ctx);
        if (entries === undefined) {
          return {
            kind: 'success',
            text: 'Plugins: inventario no disponible (Loader ausente o no consultable); no se puede confirmar qué está activo.',
          };
        }
        const active = entries.filter((entry) => entry.enabled);
        const own = active.filter((entry) => !entry.name.startsWith('@deepseek-ai/'));
        const official = active.length - own.length;
        const rows = own.map((entry) => `- ${entry.name || entry.id}${entry.id && entry.name ? ` (${entry.id})` : ''}`);
        return {
          kind: 'success',
          text: [
            `Plugins activos: ${active.length} de ${entries.length} filas (${official} oficiales · ${own.length} propios o de terceros).`,
            ...rows,
          ].join('\n'),
        };
      },
    },
    {
      name: 'skills',
      description: 'Listar directorios de Skills activos y skills encontrados con su origen (DSH, Claude Code y Codex)',
      /** @param {{agent?: {ctx?: {get?: (key: string) => any}, session?: {header?: {cwd?: string}, snapshotEvents?: () => any[]}, homeDir?: string, skillDirs?: Array<string|{path: string, source?: string}>}, signal?: AbortSignal}} [exec] */
      handler: async ({ agent, signal } = {}) => {
        const cwd = agent?.session?.header?.cwd ?? process.cwd();
        const byName = new Map();
        const addSkill = (name, source) => {
          if (typeof name !== 'string' || !name.trim()) return;
          const cleanName = name.trim();
          if (!byName.has(cleanName)) {
            byName.set(cleanName, typeof source === 'string' && source.trim() ? source.trim() : 'catálogo');
          }
        };

        // 1. Fuente principal: catálogo real de skills de DSH (agentPresets.serviceFor(agent, 'skills') ?? ctx.get('skills'))
        try {
          const presets = ctx?.get?.('agentPresets') ?? agent?.ctx?.get?.('agentPresets');
          const skillRegistry = (agent ? presets?.serviceFor?.(agent, 'skills') : undefined)
            ?? agent?.ctx?.get?.('skills')
            ?? ctx?.get?.('skills');
          if (skillRegistry) {
            const lookup = { cwd, scope: agent, signal };
            let catalogSkills = [];
            if (typeof skillRegistry.list === 'function') {
              catalogSkills = await Promise.resolve(skillRegistry.list(lookup));
            } else if (typeof skillRegistry.snapshot === 'function') {
              const snap = await Promise.resolve(skillRegistry.snapshot(lookup));
              catalogSkills = snap?.skills ?? [];
            }
            for (const s of Array.isArray(catalogSkills) ? catalogSkills : []) {
              if (typeof s === 'string') {
                addSkill(s, 'skill-catalog');
              } else if (s && typeof s.name === 'string') {
                const origin = s.source && s.provider && s.source !== s.provider
                  ? `${s.source}/${s.provider}`
                  : (s.source || s.provider || 'skill-catalog');
                addSkill(s.name, origin);
              }
            }
          }
        } catch { /* fallback to session events and filesystem scan */ }

        // 2. Respaldo desde el evento "skill-catalog" inyectado en la sesión del agente.
        // Está al final: se lee hacia atrás y se para en el primero, sin copiar el log.
        try {
          const entries = latestSkillCatalogEntries(agent?.session);
          if (entries) {
            for (const entry of entries) {
              if (entry?.name) addSkill(entry.name, 'skill-catalog');
            }
          }
        } catch { /* ignore */ }

        // 3. Complemento: escaneo de carpetas reales que carga el perfil (en pruebas con homeDir o DSH_HOME temporal usa ese home).
        const hasTempDshHome = Boolean(process.env.DSH_HOME && process.env.DSH_HOME.trim());
        const effectiveHome = agent?.homeDir || (hasTempDshHome ? process.env.DSH_HOME.trim() : os.homedir());
        const extraDirs = Array.isArray(agent?.skillDirs) ? agent.skillDirs : [];
        const profileSkillsDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1')), '..', '..', 'skills');
        const candidateDirs = [
          ...extraDirs,
          { path: path.join(cwd, '.dsh', 'skills'), source: '.dsh/skills' },
          { path: path.join(cwd, '.agents', 'skills'), source: '.agents/skills' },
          { path: path.join(cwd, '.claude', 'skills'), source: '.claude/skills' },
          ...(fs.existsSync(profileSkillsDir) ? [{ path: profileSkillsDir, source: '.dsh-local/skills' }] : []),
          { path: path.join(effectiveHome, '.dsh', 'skills'), source: '~/.dsh/skills' },
          { path: expandHomePath('~/.agents/skills', effectiveHome), source: '~/.agents/skills' },
          ...(agent?.homeDir && fs.existsSync(path.join(effectiveHome, 'skills'))
            ? [{ path: path.join(effectiveHome, 'skills'), source: 'skills' }]
            : []),
        ];
        for (const item of discoverSkillsInDirectories(candidateDirs, { homeDir: effectiveHome, detailed: true })) {
          addSkill(item.name, item.source);
        }

        const sorted = [...byName.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        const skillsLine = sorted.length > 0
          ? `Skills encontrados (${sorted.length}): ${sorted.map(([n, src]) => `${n} (${src})`).join(', ')}.`
          : 'Skills encontrados (0): ninguno.';
        return {
          kind: 'success',
          text: `Directorios de Skills que se revisan: ${[...new Set(candidateDirs.map((dir) => (typeof dir === 'string' ? dir : dir.source)))].join(', ')}.\n${skillsLine}`,
        };
      },
    },
    {
      name: 'memory',
      description: 'Inspeccionar archivos de instrucciones y memoria del proyecto (AGENTS.md, CLAUDE.md)',
      handler: ({ agent }) => {
        const cwd = agent?.session?.header?.cwd ?? process.cwd();
        const found = ['AGENTS.md', 'CLAUDE.md'].filter((f) => fs.existsSync(path.join(cwd, f)));
        return {
          kind: 'success',
          text: found.length ? `Archivos de memoria en ${cwd}: ${found.join(', ')}` : `Sin AGENTS.md ni CLAUDE.md en ${cwd}. Usa /init para crearlos.`,
        };
      },
    },
    {
      name: 'diff',
      description: 'Mostrar diff de git por archivo y hunk en el workspace actual',
      input: { hint: '[ruta|ref]' },
      handler: async ({ agent, rawInput = '' }) => {
        const cwd = agent?.session?.header?.cwd ?? process.cwd();
        const revParse = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd, encoding: 'utf8', timeout: 5000 });
        if (revParse.error) {
          const code = /** @type {any} */ (revParse.error).code ?? revParse.error.message;
          const hint = code === 'ENOENT'
            ? 'git no está instalado o no está en el PATH.'
            : code === 'EPERM'
              ? 'el sandbox no deja lanzar procesos hijos (spawn EPERM); pide acceso para correr git.'
              : 'revisa que git funcione en esa carpeta.';
          return { kind: 'error', text: `No pude ejecutar git en ${cwd} (${code}): ${hint}` };
        }
        if (revParse.status !== 0) {
          const rootId = controlPlane?.resolveRootSessionId?.(agent) ?? agent?.session?.header?.parentSession ?? agent?.id;
          let changedPaths = [];
          if (typeof rootId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(rootId)) {
            try {
              const store = createCheckpoints({ home: process.env.DSH_HOME || path.join(os.homedir(), '.dsh') });
              const groups = await store.list(rootId);
              const rawPaths = groups.flatMap((g) => (g.records ?? []).map((r) => r.path)).filter(Boolean);
              changedPaths = [...new Set(rawPaths.map((p) => (cwd ? (path.relative(cwd, p) || path.basename(p)) : p)))];
            } catch { /* fallback to empty */ }
          }
          const detail = changedPaths.length > 0
            ? `archivos modificados en la sesión según dsh-checkpoints (${changedPaths.length}): ${changedPaths.join(', ')}`
            : 'sin archivos modificados registrados en dsh-checkpoints para esta sesión.';
          return {
            kind: 'success',
            text: `No es un repositorio git; ${detail}`,
          };
        }
        const args = rawInput.trim() ? ['diff', rawInput.trim()] : ['diff'];
        const run = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 5000 });
        if (run.status !== 0 || run.error) {
          const reason = String(run.stderr ?? '').trim().split('\n')[0].replace(/\.+$/u, '') || (run.error ? run.error.message : `código ${run.status}`);
          return { kind: 'error', text: `No se pudo obtener git diff en ${cwd}: ${reason}. Revisa la ruta o la ref (/diff sin argumentos muestra todo).` };
        }
        const out = (run.stdout ?? '').trim();
        const DIFF_LIMIT = 4000;
        const cut = out.length > DIFF_LIMIT
          ? `\n… (recortado: se muestran ${DIFF_LIMIT} de ${out.length} caracteres; /diff <ruta> muestra un archivo)`
          : '';
        return {
          kind: 'success',
          text: out ? `${out.slice(0, DIFF_LIMIT)}${cut}` : 'Sin cambios sin confirmar (el árbol de trabajo está limpio).',
        };
      },
    },
    {
      name: 'fork',
      description: 'Bifurcar la conversación actual en una sesión nueva (fork real, se abre con /resume)',
      input: { hint: '[nombre]' },
      handler: async ({ agent, rawInput = '' }) => {
        const result = await forkSessionFromAgent(ctx, { agent, label: rawInput.trim() });
        return { kind: result.kind, text: result.text };
      },
    },
    {
      name: 'effort',
      description: 'Ajustar el nivel de esfuerzo de razonamiento (off | minimal | low | medium | high | xhigh | max)',
      input: { hint: '[off|minimal|low|medium|high|xhigh|max]' },
      handler: ({ agent, rawInput = '' }) => {
        const level = rawInput.trim().toLowerCase();
        const prefs = getPrefs(agent?.id);
        const current = agent?.options?.reasoningEffort ?? prefs.effort;
        if (!level) return { kind: 'success', text: `Esfuerzo actual: ${current}` };
        if (!['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(level)) {
          return { kind: 'error', text: 'Uso: /effort <off|minimal|low|medium|high|xhigh|max>' };
        }
        prefs.effort = level;
        if (agent?.options) agent.options.reasoningEffort = level;
        return { kind: 'success', text: `Nivel de esfuerzo fijado en: ${level}` };
      },
    },
  ];

  for (const def of defs) {
    // Comandos sin argumentos: si sobra texto responden con el uso en vez de ignorarlo.
    const entry = NO_ARGS_COMMANDS.has(def.name) ? noArgs(def) : def;
    // Avoid colliding if a command is already registered in the same scope
    if (!commands.find?.(undefined, entry.name)) {
      ctx.effect(() => commands.register(entry));
    }
  }

  return { getPrefs, commandNames: defs.map((d) => d.name) };
}

/** @deprecated Nombre de la ronda F7; usa `registerSlashCommands`. */
export const registerF7Commands = registerSlashCommands;
