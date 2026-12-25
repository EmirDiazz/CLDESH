// Liquidación de consumo: tokens por sesión (con caché), costo por tarifa y por modelo, uso de la raíz
// y presupuesto por turno (E28). Lo usan `subagent/end`, /usage, /cost y la barra de estado.
import { priceFor } from '../../dsh-cldesh-ui/lib/prices.js';
import { readCustomPrices } from './custom-prices.js';
import { readSessionUsageByModel, priceSegments } from './usage-by-model.js';

const COMPACT_UNITS = [
  { limit: 1e12, div: 1e9, suffix: 'G' },
  { limit: 1e9, div: 1e6, suffix: 'M' },
  { limit: 1e6, div: 1e3, suffix: 'k' },
];

export function formatCompactTokens(n) {
  const val = Number(n);
  // No finito (Infinity, NaN) o negativo: no es un conteo de tokens. Se dice «0» en vez de «InfinityM».
  if (!Number.isFinite(val) || val <= 0) return '0 tok';
  // Hasta 999 tokens se muestra el número exacto: 999.6 redondea a 1000, que ya no cabe aquí.
  const exact = Math.round(val);
  if (exact < 1000) return `${exact} tok`;
  const base = Math.max(exact, 1000);
  const shown = Math.round((base / 1000) * 10) / 10;
  if (shown < 1000) return `${shown}k tok`;
  const millions = Math.round((base / 1e6) * 10) / 10;
  if (millions < 1000) return `${millions}M tok`;
  return `${Math.round((base / 1e9) * 10) / 10}G tok`;
}

/**
 * USD cost of a token split at a model price (USD per million tokens).
 * Returns null when there is no price, so callers can say "sin precio" instead of "$0".
 */
export function costUsdForUsage(usage, price) {
  const validRate = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (!price || !validRate(price.input) || !validRate(price.output)) return null;
  const count = (value) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0;
  const cacheRead = count(usage?.cacheReadTokens);
  const cacheWrite = count(usage?.cacheWriteTokens);
  const input = usage?.uncachedInputTokens === undefined
    ? Math.max(0, count(usage?.input) - cacheRead - cacheWrite)
    : count(usage.uncachedInputTokens);
  const readRate = validRate(price.cacheRead) ? price.cacheRead : price.input;
  const writeRate = validRate(price.cacheWrite) ? price.cacheWrite : price.input;
  const usd = (input * price.input + cacheRead * readRate + cacheWrite * writeRate + count(usage?.output) * price.output) / 1e6;
  return Number.isFinite(usd) ? usd : null;
}

export function resolveCurrentAgentConfig(agent) {
  const reqConfig = agent?.session?.requestHeader?.()?.config;
  const provider = reqConfig?.provider ?? agent?.options?.provider ?? 'default';
  const model = reqConfig?.model ?? agent?.options?.model ?? 'default';
  const reasoningEffort = reqConfig?.reasoningEffort ?? agent?.options?.reasoningEffort;
  return {
    provider,
    model,
    reasoningEffort,
    label: `${provider}/${model}${reasoningEffort ? ` (${reasoningEffort})` : ''}`,
  };
}

export function extractEventUsage(event) {
  if (!event || (event.type !== 'assistant/message' && event.type !== 'assistant/attempt')) return undefined;
  if (event.data?.usage && typeof event.data.usage === 'object') return event.data.usage;
  const stream = event.data?.stream;
  if (Array.isArray(stream)) {
    for (let i = stream.length - 1; i >= 0; i--) {
      const chunk = stream[i]?.type === 'chunk' ? stream[i].chunk : stream[i];
      if (chunk?.type === 'usage' && chunk.usage) return chunk.usage;
    }
  }
  return undefined;
}

const tokenCache = new WeakMap();

function freshTokenState() {
  return { totals: { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, last: null };
}

function foldTokenEvents(events, state) {
  let { last } = state;
  for (const ev of events) {
    if (ev?.type === 'llm/retry-started') {
      if (last && last.turn === ev.data?.turn && last.step === ev.data?.step) last = null;
      continue;
    }
    const sample = extractEventUsage(ev);
    if (!sample) continue;
    const next = {
      uncachedInputTokens: Number(sample.uncachedInputTokens ?? sample.inputTokens ?? 0) || 0,
      outputTokens: Number(sample.outputTokens ?? 0) || 0,
      cacheReadTokens: Number(sample.cacheReadTokens ?? 0) || 0,
      cacheWriteTokens: Number(sample.cacheWriteTokens ?? 0) || 0,
    };
    const turn = ev.data?.turn;
    const step = ev.data?.step;
    const prev = last && turn !== undefined && last.turn === turn && last.step === step ? last.buckets : undefined;
    state.totals.uncachedInputTokens += next.uncachedInputTokens - (prev?.uncachedInputTokens ?? 0);
    state.totals.outputTokens += next.outputTokens - (prev?.outputTokens ?? 0);
    state.totals.cacheReadTokens += next.cacheReadTokens - (prev?.cacheReadTokens ?? 0);
    state.totals.cacheWriteTokens += next.cacheWriteTokens - (prev?.cacheWriteTokens ?? 0);
    if (turn !== undefined) last = { turn, step, buckets: next };
  }
  state.last = last;
  return state;
}

function eventsFrom(session, from, to) {
  const events = [];
  for (let seq = from; seq < to; seq++) {
    const event = session.eventAt(seq);
    if (!event) return undefined;
    events.push(event);
  }
  return events;
}

function tokensFromLog(session) {
  const seq = session?.seq;
  const canRead = typeof session?.eventAt === 'function' && Number.isSafeInteger(seq);
  if (Number.isFinite(seq)) {
    const cached = tokenCache.get(session);
    if (cached && cached.seq === seq) return cached.totals;
    if (cached?.state && cached.cursor < seq && canRead) {
      const extra = eventsFrom(session, cached.cursor, seq);
      if (extra) {
        foldTokenEvents(extra, cached.state);
        tokenCache.set(session, { seq, cursor: seq, state: cached.state, totals: cached.state.totals });
        return cached.state.totals;
      }
    }
  }
  let events;
  let stateful = false;
  if (canRead) {
    events = eventsFrom(session, 0, seq);
    stateful = Array.isArray(events);
  }
  if (!events) {
    try { events = session.snapshotEvents?.() ?? []; } catch { events = []; }
  }
  const state = foldTokenEvents(events, freshTokenState());
  if (Number.isFinite(seq)) tokenCache.set(session, { seq, cursor: stateful ? seq : undefined, state: stateful ? state : undefined, totals: state.totals });
  return state.totals;
}

export function readSessionTokenUsage(ctx, session) {
  if (!session) return { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, input: 0, output: 0, total: 0 };
  const projections = typeof ctx?.get === 'function' ? ctx.get('sessionProjections') : ctx?.sessionProjections;
  let buckets;
  if (projections) {
    try {
      buckets = projections.snapshot?.(session, ['tokenUsage'])?.values?.tokenUsage
        ?? projections.stateOf?.(session, 'tokenUsage')?.totals;
    } catch { /* fallback below */ }
  }
  if (!buckets && session.tokenUsage && typeof session.tokenUsage === 'object') {
    buckets = session.tokenUsage;
  }
  if (!buckets) buckets = tokensFromLog(session);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const uncachedInputTokens = num(buckets.uncachedInputTokens);
  const outputTokens = num(buckets.outputTokens);
  const cacheReadTokens = num(buckets.cacheReadTokens);
  const cacheWriteTokens = num(buckets.cacheWriteTokens);
  const input = uncachedInputTokens + cacheReadTokens + cacheWriteTokens;
  const output = outputTokens;
  return {
    uncachedInputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    input,
    output,
    total: input + output,
  };
}

/**
 * Costo de una sesión con la tarifa de cada modelo usado (tramos por `request/header`).
 * Sin encabezados con modelo en el log, usa el modelo actual como antes.
 * @param {any} session
 * @param {{total: number}} usage
 * @param {string} currentModel
 * @param {any} customPrices
 * @returns {{costUsd: number|null, complete: boolean, rows: Array<any>}}
 */
export function sessionCostByModel(session, usage, currentModel, customPrices) {
  const segments = readSessionUsageByModel(session);
  if (!segments || segments.length === 0) {
    const costUsd = costUsdForUsage(usage, priceFor(currentModel, customPrices));
    return { costUsd, complete: costUsd !== null || usage.total === 0, rows: [] };
  }
  const result = priceSegments(segments, (model) => priceFor(model, customPrices), costUsdForUsage);
  return { costUsd: result.costUsd, complete: result.complete, rows: result.rows };
}

/**
 * Reader for the root agent's own usage, used by the E28 budget. Only the root session's events
 * are read: subagents run in their own sessions and are counted once through recordUsage.
 */
export function createRootUsageReader(ctx, knownSessions) {
  return (sessionId) => {
    const live = ctx?.get?.('agents')?.get?.(sessionId);
    const session = live?.session ?? knownSessions?.get?.(sessionId) ?? ctx?.get?.('sessions')?.get?.(sessionId);
    if (!session) return undefined;
    const usage = readSessionTokenUsage(ctx, session);
    const cfg = resolveCurrentAgentConfig({ session, options: live?.options });
    const byModel = sessionCostByModel(session, usage, cfg.model, readCustomPrices(ctx));
    // Un tramo sin precio no se cobra con otra tarifa: si falta alguno, el costo queda sin precio.
    return { tokens: usage.total, costUsd: byModel.complete ? byModel.costUsd : null };
  };
}

/**
 * Provider usage, quota, and per-turn budget tracker (F9 & E28).
 */
/** @param {{readRootUsage?: (sessionId: string) => ({tokens: number, costUsd: number|null}|undefined), readLiveSubagents?: (sessionId: string) => Array<{id: string, tokens?: number, costUsd?: number|null}>}} [options] */
export function createUsageAndBudgetTracker({ readRootUsage, readLiveSubagents } = {}) {
  const byProvider = new Map();
  const recordedSubagentIds = new Set();
  const budgetsBySession = new Map();
  const warningsBySession = new Map();
  // Un hijo continuable conserva `id` y publica su consumo ACUMULADO de sesión en cada
  // reactivación (`subagent/end` con un `runId` nuevo). Guardar el último acumulado por id permite
  // contabilizar sólo la diferencia; deduplicar por id para siempre dejaba fuera todo turno posterior.
  const subagentBaselines = new Map();
  /** Hijos cuyo acumulado bajó entre liquidaciones: su costo puede estar sobrecontado a propósito. */
  const subagentResets = new Set();

  // Budget usage = subagents recorded through recordUsage + the root agent's own usage since the
  // budget was set. Subagent tokens live in their own sessions, so the root reading never includes them.
  function budgetUsage(sessionId, budget) {
    const root = typeof readRootUsage === 'function' ? readRootUsage(sessionId) : undefined;
    const rootTokens = root ? Math.max(0, (Number(root.tokens) || 0) - budget.rootBaselineTokens) : 0;
    const rootCost = root && typeof root.costUsd === 'number' && typeof budget.rootBaselineCostUsd === 'number'
      ? Math.max(0, root.costUsd - budget.rootBaselineCostUsd)
      : 0;
    let liveTokens = 0;
    let liveCost = 0;
    if (typeof readLiveSubagents === 'function') {
      let rows = [];
      try { rows = readLiveSubagents(sessionId) ?? []; } catch { /* el presupuesto no se rompe por una lectura */ }
      for (const row of Array.isArray(rows) ? rows : []) {
        if (typeof row?.id !== 'string' || !row.id) continue;
        const previous = subagentBaselines.get(row.id);
        const tokens = Math.max(0, Number(row.tokens) || 0);
        liveTokens += previous ? Math.max(0, tokens - previous.tokens) : tokens;
        const cost = typeof row.costUsd === 'number' && Number.isFinite(row.costUsd) && row.costUsd >= 0 ? row.costUsd : null;
        if (cost !== null && !previous) liveCost += cost;
        else if (cost !== null && previous?.priced) liveCost += Math.max(0, cost - previous.costUsd);
      }
    }
    return {
      tokens: budget.usedTokens + rootTokens + liveTokens,
      costUsd: Number((budget.usedCostUsd + rootCost + liveCost).toFixed(6)),
      rootTokens,
    };
  }

  /** @param {{sessionId?: string, provider?: string, model?: string, tokens?: number, costUsd?: number|null, estimated?: boolean, subagentId?: string}} [usage] */
  function recordUsage({
    sessionId = 'default',
    provider = 'dsh',
    model = 'unknown',
    tokens = 0,
    costUsd = null,
    estimated = false,
    subagentId,
  } = {}) {
    const cumulativeTokens = Math.max(0, Number(tokens) || 0);
    // null/undefined means the model has no known price: it is counted as unpriced, never as $0.
    const priced = costUsd !== null && costUsd !== undefined && Number.isFinite(Number(costUsd));
    const cumulativeCost = priced ? Math.max(0, Number(costUsd)) : 0;

    let safeTokens = cumulativeTokens;
    let safeCost = cumulativeCost;
    let deltaPriced = priced;
    if (subagentId) {
      const previous = subagentBaselines.get(subagentId);
      if (previous !== undefined) {
        // Un acumulado menor no es un contador monotónico: otra base de medición (estimación
        // corregida) u otra sesión con el mismo id. Se reancla y se cuenta completo: para un techo de
        // gasto conviene sobrecontar antes que ocultar consumo, y se registra como anomalía.
        const monotonic = cumulativeTokens >= previous.tokens;
        if (!monotonic) subagentResets.add(subagentId);
        safeTokens = monotonic ? cumulativeTokens - previous.tokens : cumulativeTokens;
        // Opción B: la diferencia de importes sólo es conocida si AMBOS extremos tienen tarifa.
        deltaPriced = previous.priced && priced;
        safeCost = deltaPriced ? Math.max(0, cumulativeCost - previous.costUsd) : 0;
      }
      // Si el acumulado baja, el contador arrancó una época nueva: el baseline también se reancla.
      // Conservar el máximo viejo hacía sumar completos todos los valores siguientes por debajo de él.
      const rebased = previous !== undefined && cumulativeTokens < previous.tokens;
      subagentBaselines.set(subagentId, {
        tokens: rebased ? cumulativeTokens : Math.max(cumulativeTokens, previous?.tokens ?? 0),
        costUsd: priced
          ? (rebased ? cumulativeCost : Math.max(cumulativeCost, previous?.costUsd ?? 0))
          : (previous?.costUsd ?? 0),
        priced,
      });
      if (safeTokens > 0) recordedSubagentIds.add(subagentId);
      // Nada nuevo desde la última liquidación: no suma solicitud, presupuesto ni aviso.
      if (previous !== undefined && safeTokens === 0 && safeCost === 0) {
        return { allowed: true, warning: null, exceeded: false };
      }
    }

    const prev = byProvider.get(provider) ?? {
      provider,
      tokens: 0,
      costUsd: 0,
      requests: 0,
      pricedRequests: 0,
      estimatedRequests: 0,
      models: new Set(),
    };
    prev.tokens += safeTokens;
    prev.costUsd = Number((prev.costUsd + safeCost).toFixed(6));
    prev.requests += 1;
    if (deltaPriced) prev.pricedRequests += 1;
    if (estimated) prev.estimatedRequests += 1;
    if (model) prev.models.add(model);
    byProvider.set(provider, prev);

    const budget = budgetsBySession.get(sessionId);
    if (!budget) return { allowed: true, warning: null, exceeded: false };

    budget.usedTokens += safeTokens;
    budget.usedCostUsd = Number((budget.usedCostUsd + safeCost).toFixed(6));
    const used = budgetUsage(sessionId, budget);

    const tokenRatio = budget.maxTokens > 0 ? used.tokens / budget.maxTokens : 0;
    const costRatio = budget.maxCostUsd > 0 ? used.costUsd / budget.maxCostUsd : 0;
    const ratio = Math.max(tokenRatio, costRatio);

    let warning = null;
    if (ratio >= 0.8 && ratio < 1 && !warningsBySession.get(sessionId)) {
      warning = `Aviso de presupuesto (F9): se alcanzó el ${Math.round(ratio * 100)}% del límite del turno (${used.tokens}/${budget.maxTokens || '∞'} tokens, $${used.costUsd}/$${budget.maxCostUsd || '∞'}).`;
      warningsBySession.set(sessionId, warning);
    }

    const exceeded = (budget.maxTokens > 0 && used.tokens >= budget.maxTokens)
      || (budget.maxCostUsd > 0 && used.costUsd >= budget.maxCostUsd);

    return {
      allowed: !exceeded,
      exceeded,
      warning,
      reason: exceeded
        ? `Presupuesto de uso alcanzado a mitad (E28): ${used.tokens}/${budget.maxTokens || '∞'} tokens, $${used.costUsd}/$${budget.maxCostUsd || '∞'}. Deteniendo ejecución y avisando al usuario.`
        : null,
    };
  }

  function setTurnBudget(sessionId, { maxTokens = 0, maxCostUsd = 0 } = {}) {
    // The root's usage is counted from this point on, so earlier root work does not consume the budget.
    const root = typeof readRootUsage === 'function' ? readRootUsage(sessionId) : undefined;
    budgetsBySession.set(sessionId, {
      maxTokens: Math.max(0, Number(maxTokens) || 0),
      maxCostUsd: Math.max(0, Number(maxCostUsd) || 0),
      usedTokens: 0,
      usedCostUsd: 0,
      rootBaselineTokens: Number(root?.tokens) || 0,
      rootBaselineCostUsd: typeof root?.costUsd === 'number' ? root.costUsd : null,
    });
    warningsBySession.delete(sessionId);
    return budgetsBySession.get(sessionId);
  }

  function checkBudgetGate(sessionId) {
    const budget = budgetsBySession.get(sessionId);
    if (!budget) return { exceeded: false };
    const used = budgetUsage(sessionId, budget);
    const exceeded = (budget.maxTokens > 0 && used.tokens >= budget.maxTokens)
      || (budget.maxCostUsd > 0 && used.costUsd >= budget.maxCostUsd);
    return {
      exceeded,
      budget: {
        maxTokens: budget.maxTokens,
        maxCostUsd: budget.maxCostUsd,
        usedTokens: used.tokens,
        usedCostUsd: used.costUsd,
        rootTokens: used.rootTokens,
      },
      warning: warningsBySession.get(sessionId) ?? null,
      reason: exceeded
        ? `Presupuesto de uso alcanzado a mitad (E28): ${used.tokens}/${budget.maxTokens || '∞'} tokens, $${used.costUsd}/$${budget.maxCostUsd || '∞'}. Se detuvo la ejecución.`
        : null,
    };
  }

  function summary() {
    const providers = [...byProvider.values()].map((p) => ({
      provider: p.provider,
      tokens: p.tokens,
      costUsd: p.costUsd,
      requests: p.requests,
      pricedRequests: p.pricedRequests,
      unpricedRequests: p.requests - p.pricedRequests,
      estimatedRequests: p.estimatedRequests,
      models: [...p.models],
    }));
    const totalTokens = providers.reduce((acc, p) => acc + p.tokens, 0);
    const totalCostUsd = Number(providers.reduce((acc, p) => acc + p.costUsd, 0).toFixed(6));
    return { providers, totalTokens, totalCostUsd };
  }

  return {
    recordUsage,
    hasSubagent: (id) => recordedSubagentIds.has(id),
    /** Hijos cuyo acumulado bajó: su importe puede estar sobrecontado y se avisa. */
    resetSubagents: () => [...subagentResets],
    setTurnBudget,
    checkBudgetGate,
    summary,
  };
}
