// Costo histórico multimodelo: atribuye el uso de cada paso al modelo del `request/header`
// vigente en ese momento del log (0.2.x guarda `data.header.config.{provider,model}`).
// Un tramo sin tarifa queda «sin precio»: nunca se cobra con la tarifa de otro modelo.

function bucketsOf(sample) {
  return {
    uncachedInputTokens: Number(sample.uncachedInputTokens ?? sample.inputTokens ?? 0) || 0,
    outputTokens: Number(sample.outputTokens ?? 0) || 0,
    cacheReadTokens: Number(sample.cacheReadTokens ?? 0) || 0,
    cacheWriteTokens: Number(sample.cacheWriteTokens ?? 0) || 0,
  };
}

function eventUsage(event) {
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

/**
 * Tramos de uso por `provider/model` leídos de los eventos de la sesión.
 * Devuelve `undefined` cuando el log no trae ningún `request/header` con modelo
 * (el llamador conserva entonces su cálculo anterior).
 * @param {any} session
 * @returns {Array<{provider: string, model: string, key: string, uncachedInputTokens: number, outputTokens: number, cacheReadTokens: number, cacheWriteTokens: number, input: number, output: number, total: number}> | undefined}
 */
export function readSessionUsageByModel(session) {
  // /cost, /usage, /agents, el freno E28 (en cada herramienta con presupuesto) y cada `subagent/end`
  // recorrían de nuevo todos los eventos de la sesión. Con el mismo `seq` el log no cambió: se reusa.
  // Si solo creció, se suman los eventos nuevos y se conserva el modelo y la muestra del paso anterior.
  const seq = session && typeof session === 'object' ? session.seq : undefined;
  if (Number.isFinite(seq)) {
    const cached = usageCache.get(session);
    if (cached && cached.seq === seq) {
      usageScanStats.reused += 1;
      return copyRows(cached.value);
    }
    if (cached?.state && cached.cursor < seq && canReadAt(session, seq)) {
      const extra = eventsBetween(session, cached.cursor, seq);
      if (extra) {
        foldUsage(extra, cached.state);
        const value = materialize(cached.state);
        usageCache.set(session, { seq, cursor: seq, state: cached.state, value });
        usageScanStats.incremental += 1;
        return copyRows(value);
      }
    }
  }
  const value = scanSessionUsageByModel(session);
  usageScanStats.scans += 1;
  if (Number.isFinite(seq)) usageCache.set(session, { seq, cursor: canReadAt(session, seq) ? seq : undefined, state: value?.state, value: value?.rows });
  return copyRows(value?.rows);
}

/** @type {WeakMap<object, {seq: number, cursor?: number, state?: ReturnType<typeof freshState>, value: ReturnType<typeof materialize>}>} */
const usageCache = new WeakMap();
/** Contadores para medir el ahorro (pruebas e informe). */
export const usageScanStats = { scans: 0, reused: 0, incremental: 0 };

const copyRows = (value) => (value === undefined ? undefined : value.map((row) => ({ ...row })));
const canReadAt = (session, seq) => typeof session?.eventAt === 'function' && Number.isSafeInteger(seq);

/** Eventos `[from, to)`. `undefined` si falta uno: ahí no se puede seguir desde la caché. */
function eventsBetween(session, from, to) {
  const events = [];
  for (let seq = from; seq < to; seq++) {
    const event = session.eventAt(seq);
    if (!event) return undefined;
    events.push(event);
  }
  return events;
}

function freshState() {
  return { byKey: new Map(), current: undefined, sawHeader: false, last: null };
}

function foldUsage(events, state) {
  let { current, last } = state;
  for (const ev of events) {
    if (ev?.type === 'request/header') {
      const config = ev.data?.header?.config;
      if (config?.provider && config?.model) {
        current = { provider: String(config.provider), model: String(config.model) };
        state.sawHeader = true;
      }
      continue;
    }
    if (ev?.type === 'llm/retry-started') {
      if (last && last.turn === ev.data?.turn && last.step === ev.data?.step) last = null;
      continue;
    }
    const sample = eventUsage(ev);
    if (!sample) continue;
    const next = bucketsOf(sample);
    const turn = ev.data?.turn;
    const step = ev.data?.step;
    // Muestras acumuladas del mismo paso: se suma el delta y se queda en el tramo de la primera.
    const sameStep = last && turn !== undefined && last.turn === turn && last.step === step;
    const prev = sameStep ? last.buckets : undefined;
    const owner = sameStep ? last.owner : (current ?? { provider: 'desconocido', model: 'desconocido' });
    const key = `${owner.provider}/${owner.model}`;
    const row = state.byKey.get(key) ?? { provider: owner.provider, model: owner.model, key, uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    row.uncachedInputTokens += next.uncachedInputTokens - (prev?.uncachedInputTokens ?? 0);
    row.outputTokens += next.outputTokens - (prev?.outputTokens ?? 0);
    row.cacheReadTokens += next.cacheReadTokens - (prev?.cacheReadTokens ?? 0);
    row.cacheWriteTokens += next.cacheWriteTokens - (prev?.cacheWriteTokens ?? 0);
    state.byKey.set(key, row);
    if (turn !== undefined) last = { turn, step, buckets: next, owner };
  }
  state.current = current;
  state.last = last;
  return state;
}

function materialize(state) {
  if (!state?.sawHeader) return undefined;
  const pos = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  return [...state.byKey.values()].map((r) => {
    const uncachedInputTokens = pos(r.uncachedInputTokens);
    const outputTokens = pos(r.outputTokens);
    const cacheReadTokens = pos(r.cacheReadTokens);
    const cacheWriteTokens = pos(r.cacheWriteTokens);
    const input = uncachedInputTokens + cacheReadTokens + cacheWriteTokens;
    return { ...r, uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, input, output: outputTokens, total: input + outputTokens };
  }).filter((r) => r.total > 0);
}

/** @param {any} session */
function scanSessionUsageByModel(session) {
  if (canReadAt(session, session.seq)) {
    const events = eventsBetween(session, 0, session.seq);
    if (events) {
      const state = foldUsage(events, freshState());
      return { rows: materialize(state), state };
    }
  }
  let events;
  try { events = session?.snapshotEvents?.() ?? []; } catch { return { rows: undefined }; }
  if (!Array.isArray(events) || events.length === 0) return { rows: undefined };
  const state = foldUsage(events, freshState());
  // Sin `eventAt` el próximo crecimiento no puede seguir desde un cursor: no se guarda el estado.
  return { rows: materialize(state) };
}

/**
 * Suma el costo por tramo. `costUsd` es la suma de los tramos con precio; los tramos sin
 * tarifa se listan en `unpriced` y vuelven `complete: false`.
 * @param {ReturnType<typeof readSessionUsageByModel>} segments
 * @param {(model: string) => any} priceOf
 * @param {(usage: any, price: any) => number|null} costOf
 */
export function priceSegments(segments, priceOf, costOf) {
  const rows = (segments ?? []).map((s) => ({ ...s, costUsd: costOf(s, priceOf(s.model)) }));
  const priced = rows.filter((r) => r.costUsd !== null);
  const costUsd = priced.length ? Number(priced.reduce((acc, r) => acc + r.costUsd, 0).toFixed(6)) : null;
  return { rows, costUsd, complete: rows.every((r) => r.costUsd !== null), unpriced: rows.filter((r) => r.costUsd === null) };
}
