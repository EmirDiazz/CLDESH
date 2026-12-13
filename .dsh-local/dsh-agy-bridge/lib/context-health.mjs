/** Read-only, bounded view of native context pressure and compaction state. */
import { readHistoryCursor } from './history-cursor.mjs';

export const DEFAULT_CONTEXT_HEALTH_TIMEOUT_MS = 5_000;
export const MAX_CONTEXT_HEALTH_TIMEOUT_MS = 30_000;
const DEFAULT_PAGE_MESSAGES = 100;
const MAX_PAGE_MESSAGES = 200;
const HIGH_PRESSURE_RATIO = 0.8;

/** @typedef {{ client: { listSessions: (options?: { signal?: AbortSignal }) => Promise<{ items?: unknown[] }>, call: (method: string, args?: object, options?: { signal?: AbortSignal }) => Promise<unknown> }, sessionId: string, signal?: AbortSignal, timeoutMs?: number, maxMessages?: number }} ReadContextHealthOptions */

function finitePositive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function waitForSignal(promise, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', abort);
    const abort = () => { cleanup(); reject(signal.reason); };
    Promise.resolve(promise).then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

function safeRoute(config, requestContext) {
  const provider = requestContext?.provider ?? config?.provider;
  const model = requestContext?.model ?? config?.model;
  const maxTokens = finitePositive(config?.maxTokens);
  return {
    ...(typeof provider === 'string' ? { provider } : {}),
    ...(typeof model === 'string' ? { model } : {}),
    ...(maxTokens ? { maxTokens } : {}),
    ...(finitePositive(requestContext?.contextWindow) ? { contextWindow: requestContext.contextWindow } : {}),
  };
}

function readCompaction(events, hasMore) {
  let latest;
  for (const event of events) {
    if (event?.type === 'compaction/start') latest = { status: 'running', seq: event.seq };
    if (event?.type === 'compaction/end') {
      latest = event.data?.error === undefined
        ? { status: 'completed', seq: event.seq }
        : { status: 'failed', seq: event.seq };
    }
  }
  if (latest) return latest;
  return { status: hasMore ? 'unknown' : 'none' };
}

function summarize({ sessionId, session, page, pressure, now }) {
  const records = Array.isArray(page?.records) ? page.records : [];
  const events = records.filter((record) => record?.type === 'event').map((record) => record.event).filter(Boolean);
  const bySeq = events.toSorted((a, b) => a.seq - b.seq);
  const latestHeader = bySeq.findLast((event) => event.type === 'request/header')?.data?.header;
  const latestRequestContext = bySeq.findLast((event) => event.type === 'request/context')?.data;
  const route = safeRoute(latestHeader?.config, latestRequestContext);
  const projectedTokens = finitePositive(pressure?.projectedTokens);
  const pressureTokens = finitePositive(pressure?.pressureTokens);
  const usedTokens = projectedTokens ?? pressureTokens;
  const contextWindow = finitePositive(pressure?.contextWindow) ?? finitePositive(latestRequestContext?.contextWindow);
  const ratio = usedTokens !== undefined && contextWindow !== undefined ? usedTokens / contextWindow : undefined;
  const pressureStatus = ratio === undefined ? 'unknown' : ratio >= HIGH_PRESSURE_RATIO ? 'high' : 'normal';
  const compaction = readCompaction(bySeq, page?.hasMore === true);
  const warnings = [];
  if (pressureStatus === 'high') warnings.push('La proyección nativa de contexto alcanzó o superó el 80% de la ventana observada.');
  if (compaction.status === 'failed') warnings.push('La última compactación observada terminó con error.');
  if (pressureStatus === 'unknown') warnings.push('La presión de contexto es desconocida: faltan muestras nativas o una ventana efectiva.');
  if (compaction.status === 'unknown') warnings.push('El estado de compactación es desconocido: la página reciente no cubre el historial anterior.');
  const overall = warnings.some((warning) => warning.startsWith('La proyección') || warning.startsWith('La última compactación'))
    ? 'warning'
    : pressureStatus === 'unknown' || compaction.status === 'unknown' ? 'unknown' : 'ok';
  const projectionSeq = Number.isSafeInteger(session?.projections?.asOfSeq) ? session.projections.asOfSeq : undefined;
  const pressureSource = projectedTokens !== undefined ? 'contextPressure.projectedTokens' : pressureTokens !== undefined ? 'contextPressure.pressureTokens' : undefined;
  const result = {
    sessionId,
    status: overall,
    observedAt: now().toISOString(),
    pressure: {
      status: pressureStatus,
      ...(usedTokens !== undefined ? { usedTokens } : {}),
      ...(pressureTokens !== undefined ? { pressureTokens } : {}),
      ...(projectedTokens !== undefined ? { projectedTokens } : {}),
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(ratio !== undefined ? { ratio, percent: Math.round(ratio * 100) } : {}),
      ...(pressureSource ? { source: pressureSource } : {}),
      ...(Number.isSafeInteger(projectionSeq) ? { asOfSeq: projectionSeq } : {}),
      ...(!pressure ? { reason: 'native-projection-unavailable' } : {}),
      ...(!session ? { reason: 'session-not-in-native-list' } : {}),
    },
    effectiveRequest: route,
    compaction,
    inspected: {
      pageMessages: DEFAULT_PAGE_MESSAGES,
      hasMore: page?.hasMore === true,
      latestEventSeq: bySeq.at(-1)?.seq,
    },
    warnings,
  };
  return result;
}

/**
 * Reads the exact session's native projection and one bounded history page.
 * It never requests compaction and never uses cumulative tokenUsage as context size.
 * @param {ReadContextHealthOptions} options
 */
export async function readContextHealth({ client, sessionId, signal, timeoutMs = DEFAULT_CONTEXT_HEALTH_TIMEOUT_MS, maxMessages = DEFAULT_PAGE_MESSAGES }) {
  if (typeof sessionId !== 'string' || !sessionId.trim()) throw new TypeError('sessionId debe ser texto no vacío.');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_CONTEXT_HEALTH_TIMEOUT_MS) throw new RangeError(`timeoutMs debe ser un entero entre 1 y ${MAX_CONTEXT_HEALTH_TIMEOUT_MS}.`);
  if (!Number.isSafeInteger(maxMessages) || maxMessages < 1 || maxMessages > MAX_PAGE_MESSAGES) throw new RangeError(`maxMessages debe ser un entero entre 1 y ${MAX_PAGE_MESSAGES}.`);
  const budget = AbortSignal.timeout(timeoutMs);
  const readSignal = signal ? AbortSignal.any([signal, budget]) : budget;
  const throwIfExpired = () => {
    if (!readSignal.aborted) return;
    if (signal?.aborted) throw signal.reason;
    /** @type {Error & { code?: string }} */
    const error = new Error('Se agotó el plazo para leer el estado nativo del contexto.');
    error.name = 'TimeoutError';
    error.code = 'context-health-timeout';
    throw error;
  };
  const startedAt = Date.now();
  const remaining = () => Math.max(0, timeoutMs - (Date.now() - startedAt));
  let sessions;
  let page;
  try {
    throwIfExpired();
    sessions = await waitForSignal(client.listSessions({ signal: readSignal }), readSignal);
    throwIfExpired();
    const session = (sessions?.items ?? []).find((item) => item?.sessionId === sessionId);
    if (!session) {
      return {
        sessionId,
        status: 'unknown',
        observedAt: new Date().toISOString(),
        pressure: { status: 'unknown', reason: 'session-not-in-native-list' },
        effectiveRequest: {},
        compaction: { status: 'unknown' },
        inspected: { pageMessages: 0, hasMore: true },
        warnings: ['La sesión no apareció en la lista nativa; no se puede atribuir contexto a otra sesión.'],
      };
    }
    const address = { kind: 'session', sessionId };
    let throughSeq;
    try {
      throughSeq = await readHistoryCursor((method, args) => waitForSignal(client.call(method, args, { signal: readSignal }), readSignal), address, { openEnd: 'accept' });
    } catch (error) {
      throwIfExpired();
      throw error;
    }
    throwIfExpired();
    page = await waitForSignal(client.call('session/page', { request: { address, throughSeq, maxMessages } }, { signal: readSignal }), readSignal);
    throwIfExpired();
    const pressure = session.projections?.values?.contextPressure;
    const result = summarize({ sessionId, session, page, pressure, now: () => new Date() });
    result.inspected.pageMessages = maxMessages;
    if (remaining() <= 0) throwIfExpired();
    return result;
  } catch (error) {
    if (signal?.aborted && signal.reason?.name !== 'TimeoutError') throw signal.reason;
    const reason = error?.code === 'context-health-timeout' || readSignal.aborted ? 'timeout'
      : typeof error?.code === 'string' ? error.code : error?.name === 'TimeoutError' ? 'timeout' : 'read-failed';
    const warnings = [reason === 'timeout'
      ? 'No se completó la lectura del contexto dentro del plazo; el estado es desconocido.'
      : 'No se pudo leer la proyección nativa del contexto; el estado es desconocido.'];
    return {
      sessionId,
      status: 'unknown',
      observedAt: new Date().toISOString(),
      pressure: { status: 'unknown', reason },
      effectiveRequest: {},
      compaction: { status: 'unknown' },
      inspected: { pageMessages: 0, hasMore: true },
      warnings,
    };
  }
}
