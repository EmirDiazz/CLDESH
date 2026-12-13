// Vistas de solo lectura de una sesión: /insights, /todos, /schedule, /prices y las proyecciones propias.
import { normalizeTurnSummary, TURN_SUMMARY_TOOL } from '../../dsh-session-tools/lib/turn-summary.js';
import { normalizeChapter, CHAPTER_TOOL } from '../../dsh-session-tools/lib/chapter.js';
import { PRICES, priceFor } from './prices.js';
import { LOOP_RECORD_TYPE } from './loop.js';

/** 1234 -> "1.2k" · 1250000 -> "1.3M" */
export function formatCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)}M`;
}

export function projectionState(ctx, session, keys) {
  const projections = typeof ctx?.get === 'function' ? ctx.get('sessionProjections') : ctx?.sessionProjections;
  if (!projections || !session) return undefined;
  try {
    const snapshot = projections.snapshot?.(session, keys)?.values;
    if (snapshot) return snapshot;
  } catch { /* fall through to stateOf */ }
  try {
    const single = keys.length === 1 ? keys[0] : undefined;
    return single === undefined ? undefined : { [single]: projections.stateOf?.(session, single) };
  } catch { /* no projections */ }
  return undefined;
}

/** Recorre el log de a un evento. `undefined` si hay que copiarlo (no hay `eventAt`, o falta uno). */
function walkEvents(session, visit) {
  if (typeof session?.eventAt !== 'function' || !Number.isSafeInteger(session.seq)) return undefined;
  for (let seq = 0; seq < session.seq; seq += 1) {
    const event = session.eventAt(seq);
    if (!event) return undefined;
    visit(event);
  }
  return session.seq;
}

function copiedEvents(session) {
  try { return session?.snapshotEvents?.() ?? []; } catch { return []; }
}

/** Compact session report for /insights. Pure: reads projections and session events only. */
export function readInsights(ctx, agent) {
  const session = agent?.session;
  if (!session) return 'No hay sesión activa.';
  const perTool = new Map();
  let toolCalls = 0;
  let toolErrors = 0;
  let logTurns = 0;
  let logSteps = 0;
  const tally = (event) => {
    if (event?.type === 'turn/start') logTurns += 1;
    else if (event?.type === 'step/start') logSteps += 1;
    if (event?.type === 'tool/call') {
      toolCalls += 1;
      perTool.set(String(event.data?.name ?? 'desconocida'), (perTool.get(String(event.data?.name ?? 'desconocida')) ?? 0) + 1);
    } else if (event?.type === 'tool/result' && event.data?.error) toolErrors += 1;
  };
  let eventCount = walkEvents(session, tally);
  if (eventCount === undefined) {
    const events = copiedEvents(session);
    eventCount = events.length;
    logTurns = 0;
    logSteps = 0;
    toolCalls = 0;
    toolErrors = 0;
    perTool.clear();
    for (const event of events) tally(event);
  }

  let usage = projectionState(ctx, session, ['tokenUsage'])?.tokenUsage;
  if (!usage && session.tokenUsage && typeof session.tokenUsage === 'object') usage = session.tokenUsage;
  let stats = projectionState(ctx, session, ['sessionStats'])?.sessionStats;
  if (!stats && session.sessionStats && typeof session.sessionStats === 'object') stats = session.sessionStats;

  const config = session.requestHeader?.()?.config;
  const provider = config?.provider ?? agent?.options?.provider;
  const model = config?.model ?? agent?.options?.model;
  const effort = config?.reasoningEffort ?? agent?.options?.reasoningEffort;
  const modelLabel = model ? `${provider ?? 'default'}/${model}${effort ? ` (${effort})` : ''}` : 'n/d';

  const num = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
  const inputTokens = num(usage?.uncachedInputTokens) + num(usage?.cacheReadTokens) + num(usage?.cacheWriteTokens);
  const outputTokens = num(usage?.outputTokens);
  const cacheTokens = num(usage?.cacheReadTokens) + num(usage?.cacheWriteTokens);

  const lines = [];
  const turns = num(stats?.turns) || logTurns || undefined;
  const steps = num(stats?.steps) || logSteps || undefined;
  // Concordancia: «1 turno», no «1 turnos»; sin dato se dice «n/d turnos».
  const counted = (count, one, many) => (count === undefined ? `n/d ${many}` : `${count} ${count === 1 ? one : many}`);
  lines.push(`Sesión: ${counted(turns, 'turno', 'turnos')} · ${counted(steps, 'paso', 'pasos')} · ${counted(eventCount, 'evento', 'eventos')}`);
  lines.push(inputTokens + outputTokens > 0
    ? `Tokens: entrada ${formatCount(inputTokens)}${cacheTokens ? ` (caché ${formatCount(cacheTokens)})` : ''} · salida ${formatCount(outputTokens)} · total ${formatCount(inputTokens + outputTokens)}`
    : 'Tokens: n/d');
  lines.push(`Modelo: ${modelLabel}`);
  const topTools = [...perTool.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  lines.push(`Herramientas: ${counted(toolCalls, 'llamada', 'llamadas')}${toolErrors ? ` (${toolErrors} con error)` : ''}${topTools.length ? ` · ${topTools.map(([toolName, count]) => `${toolName} ${count}`).join(' · ')}` : ''}`);
  return lines.join('\n');
}

/**
 * Modelos que usó el chat, en orden de aparición: los `request/header` del log y, si el log no
 * trae ninguno, el modelo del encabezado vigente.
 * @returns {string[]}
 */
export function sessionModels(agent) {
  const seen = new Set();
  const add = (model) => {
    const id = typeof model === 'string' ? model.trim() : '';
    if (id !== '') seen.add(id);
  };
  const session = agent?.session;
  const walked = walkEvents(session, (event) => {
    if (event?.type === 'request/header') add(event.data?.header?.config?.model);
  });
  if (walked === undefined) {
    seen.clear();
    for (const event of copiedEvents(session)) {
      if (event?.type === 'request/header') add(event.data?.header?.config?.model);
    }
  }
  if (seen.size === 0) {
    try { add(agent?.session?.requestHeader?.()?.config?.model); } catch { /* sin encabezado */ }
  }
  return [...seen];
}

/** Líneas de los modelos usados que no tienen tarifa, con el comando exacto para cargarla. */
export function unpricedModelLines(scope, models) {
  const custom = scope?.get?.()?.prices ?? {};
  const missing = (models ?? []).filter((model) => priceFor(model, custom) === undefined);
  if (missing.length === 0) return [];
  return [
    missing.length === 1 ? 'Sin tarifa en este chat (1 modelo):' : `Sin tarifa en este chat (${missing.length} modelos):`,
    ...missing.map((model) => `- ${model}: /prices ${model.trim().toLowerCase()} <entrada> <salida>`),
  ];
}

/** Effective price table (built-in defaults overlaid by the user's `prices` setting). */
export function describePrices(scope, models = []) {
  const table = describePriceTable(scope);
  const missing = unpricedModelLines(scope, models);
  return missing.length === 0 ? table : `${table}\n\n${missing.join('\n')}`;
}

function describePriceTable(scope) {
  const custom = scope?.get?.()?.prices ?? {};
  // El id se muestra normalizado (sin espacios ni mayúsculas) porque es el que la búsqueda usa; si
  // no, una clave escrita a mano con espacios se listaría como si funcionara.
  const own = new Set();
  const rows = new Map();
  for (const [model, price] of Object.entries(PRICES)) rows.set(model.trim().toLowerCase(), price);
  for (const [model, price] of Object.entries(custom)) {
    const id = model.trim().toLowerCase();
    if (id === '') continue;
    rows.set(id, price);
    own.add(id);
  }
  if (rows.size === 0) {
    return 'No hay precios configurados, así que /cost muestra solo tokens. Carga uno con /prices <modelo> <entrada> <salida> (USD por millón de tokens).';
  }
  const lines = [...rows.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([model, price]) => {
      const cacheRate = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? String(value) : `${price.input} (entrada)`;
      return `- ${model}: entrada ${price.input} · salida ${price.output}${own.has(model) ? ' (propio)' : ''} · caché lectura ${cacheRate(price.cacheRead)} · caché escritura ${cacheRate(price.cacheWrite)}`;
    });
  return `Precios (USD por millón de tokens):\n${lines.join('\n')}`;
}

const priceOf = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Persist `<model> = { input, output[, cacheRead, cacheWrite] }` in the `claude-ui` settings namespace. */
export async function setPrice(scope, model, input, output, cacheRead, cacheWrite) {
  const id = String(model ?? '').trim().toLowerCase();
  if (id === '') throw new Error('Uso: /prices <modelo> <entrada> <salida> [caché lectura] [caché escritura]');
  if (id === '__proto__') throw new Error('El identificador de modelo está reservado: __proto__.');
  const inputPrice = priceOf(input);
  const outputPrice = priceOf(output);
  if (inputPrice === undefined || outputPrice === undefined) {
    throw new Error('Uso: /prices <modelo> <entrada> <salida> [caché lectura] [caché escritura] (números ≥ 0, USD por millón de tokens)');
  }
  // Las tarifas de caché son opcionales: sin ellas, la caché se cobra a precio de entrada.
  const readPrice = cacheRead === undefined ? undefined : priceOf(cacheRead);
  const writePrice = cacheWrite === undefined ? undefined : priceOf(cacheWrite);
  if (cacheRead !== undefined && readPrice === undefined) throw new Error('La tarifa de caché (lectura) debe ser un número ≥ 0.');
  if (cacheWrite !== undefined && writePrice === undefined) throw new Error('La tarifa de caché (escritura) debe ser un número ≥ 0.');
  if (!scope || typeof scope.mutate !== 'function') throw new Error('Los ajustes no están disponibles o no admiten edición atómica de tarifas.');
  const price = {
    input: inputPrice,
    output: outputPrice,
    ...(readPrice === undefined ? {} : { cacheRead: readPrice }),
    ...(writePrice === undefined ? {} : { cacheWrite: writePrice }),
  };
  await scope.mutate([{ op: 'set', path: ['prices', id], value: price }]);
  return id;
}

/** Drop one model from the user's price overlay. */
export async function removePrice(scope, model) {
  const id = String(model ?? '').trim().toLowerCase();
  if (id === '') throw new Error('Uso: /prices remove <modelo>');
  if (!scope || typeof scope.mutate !== 'function') throw new Error('Los ajustes no están disponibles o no admiten edición atómica de tarifas.');
  if (!Object.hasOwn(scope.get?.()?.prices ?? {}, id)) throw new Error(`No hay un precio propio para ${id}.`);
  await scope.mutate([{ op: 'unset', path: ['prices', id] }]);
  return id;
}

// La proyección `todos` del host vuelve a null en cada `turn/start`: la lista desaparecía del panel en
// cuanto llegaba el resultado de un subagente, una ronda de /goal o de /loop, aunque el trabajo siguiera.
// `taskList` guarda la última lista escrita y en qué turno se escribió, para mostrarla marcada como
// anterior en vez de perderla. Solo lee eventos de la sesión; no cambia lo que ve el modelo.
export const TASK_PROJECTION = 'taskList';
const TASK_STATUSES = new Set(['pending', 'in_progress', 'completed']);

function isTaskItem(item) {
  return item !== null && typeof item === 'object' && typeof item.content === 'string' && TASK_STATUSES.has(item.status);
}

/** Valida el estado y la vista de `taskList` (contrato `{ parse }` de las proyecciones del host). */
export const taskListSchema = Object.freeze({
  parse(value) {
    if (value === null || typeof value !== 'object') throw new Error('taskList: estado inválido');
    const { todos, turn, writtenTurn } = value;
    if (todos !== null && !(Array.isArray(todos) && todos.every(isTaskItem))) throw new Error('taskList: lista inválida');
    if (!Number.isSafeInteger(turn) || turn < 0 || !Number.isSafeInteger(writtenTurn) || writtenTurn < 0) throw new Error('taskList: turno inválido');
    return { todos: todos === null ? null : todos.map(({ content, status }) => ({ content, status })), turn, writtenTurn };
  },
});

/** Transición pura de `taskList` para un evento de la sesión. */
export function applyTaskEvent(state, event) {
  if (event?.type === 'turn/start') return { ...state, turn: state.turn + 1 };
  if (event?.type === 'todo/write' && Array.isArray(event.data?.todos)) {
    const todos = event.data.todos.filter(isTaskItem).map(({ content, status }) => ({ content, status }));
    return { ...state, todos, writtenTurn: state.turn };
  }
  return state;
}

export function registerTaskProjection(projections) {
  if (!projections || typeof projections.register !== 'function') return undefined;
  return projections.register({
    key: TASK_PROJECTION,
    stateSchema: taskListSchema,
    init: () => ({ todos: null, turn: 0, writtenTurn: 0 }),
    apply: applyTaskEvent,
    wire: { viewSchema: taskListSchema, view: (state) => state },
    stateVersion: 1,
  });
}

// Resumen de fin de turno: se reconstruye desde el `tool/call` de turn_summary (dsh-session-tools), así no
// hace falta un tipo de evento propio. Una llamada que terminó con error (permiso denegado, argumentos
// inválidos) no deja tarjeta. `writtenTurn === turn` dice si pertenece al último turno.
export const SUMMARY_PROJECTION = 'turnSummary';

function isSummary(value) {
  return value === null || (typeof value === 'object' && normalizeTurnSummary(value).value !== undefined);
}

export const turnSummarySchema = Object.freeze({
  parse(value) {
    if (value === null || typeof value !== 'object') throw new Error('turnSummary: estado inválido');
    const { summary, turn, writtenTurn, callId } = value;
    if (!isSummary(summary)) throw new Error('turnSummary: resumen inválido');
    if (!Number.isSafeInteger(turn) || turn < 0 || !Number.isSafeInteger(writtenTurn) || writtenTurn < 0) throw new Error('turnSummary: turno inválido');
    if (callId !== null && typeof callId !== 'string') throw new Error('turnSummary: llamada inválida');
    return { summary: summary === null ? null : normalizeTurnSummary(summary).value, turn, writtenTurn, callId };
  },
});

export function applySummaryEvent(state, event) {
  if (event?.type === 'turn/start') return { ...state, turn: state.turn + 1 };
  if (event?.type === 'tool/call' && event.data?.name === TURN_SUMMARY_TOOL) {
    const { value } = normalizeTurnSummary(event.data.arguments);
    if (value === undefined) return state;
    return { ...state, summary: value, writtenTurn: state.turn, callId: typeof event.data.callId === 'string' ? event.data.callId : null };
  }
  if (event?.type === 'tool/result' && event.data?.error && state.callId !== null && event.data?.message?.callId === state.callId) {
    return { ...state, summary: null, callId: null };
  }
  return state;
}

export function registerSummaryProjection(projections) {
  if (!projections || typeof projections.register !== 'function') return undefined;
  return projections.register({
    key: SUMMARY_PROJECTION,
    stateSchema: turnSummarySchema,
    init: () => ({ summary: null, turn: 0, writtenTurn: 0, callId: null }),
    apply: applySummaryEvent,
    wire: { viewSchema: turnSummarySchema, view: (state) => state },
    stateVersion: 1,
  });
}

// Capítulos (herramienta mark_chapter de dsh-session-tools): índice de la conversación. Igual que el
// resumen de fin de turno, se arma desde el `tool/call`; una llamada que terminó con error se quita.
// El turno sale de `turn/start` (`data.turn`, la misma numeración que el riel de turnos del host),
// así la interfaz puede saltar con el riel aunque esa parte del historial no esté cargada.
export const CHAPTER_PROJECTION = 'chapters';
export const MAX_CHAPTERS = 50;

function isChapterEntry(entry) {
  return entry !== null && typeof entry === 'object' && Number.isSafeInteger(entry.turn) && entry.turn >= 0
    && (entry.callId === null || typeof entry.callId === 'string') && normalizeChapter(entry).value !== undefined;
}

export const chaptersSchema = Object.freeze({
  parse(value) {
    if (value === null || typeof value !== 'object') throw new Error('chapters: estado inválido');
    const { chapters, turn } = value;
    if (!Array.isArray(chapters) || chapters.length > MAX_CHAPTERS || !chapters.every(isChapterEntry)) throw new Error('chapters: lista inválida');
    if (!Number.isSafeInteger(turn) || turn < 0) throw new Error('chapters: turno inválido');
    return {
      chapters: chapters.map((entry) => ({ ...normalizeChapter(entry).value, turn: entry.turn, callId: entry.callId })),
      turn,
    };
  },
});

export function applyChapterEvent(state, event) {
  if (event?.type === 'turn/start') {
    const turn = Number.isSafeInteger(event.data?.turn) && event.data.turn >= 0 ? event.data.turn : state.turn + 1;
    return { ...state, turn };
  }
  if (event?.type === 'tool/call' && event.data?.name === CHAPTER_TOOL) {
    const { value } = normalizeChapter(event.data.arguments);
    if (value === undefined) return state;
    const entry = { ...value, turn: state.turn, callId: typeof event.data.callId === 'string' ? event.data.callId : null };
    // Repetir el último título en el mismo turno lo actualiza en vez de duplicarlo.
    const last = state.chapters.at(-1);
    const kept = last && last.turn === entry.turn && last.title === entry.title ? state.chapters.slice(0, -1) : state.chapters;
    return { ...state, chapters: [...kept, entry].slice(-MAX_CHAPTERS) };
  }
  if (event?.type === 'tool/result' && event.data?.error && typeof event.data?.message?.callId === 'string') {
    const callId = event.data.message.callId;
    if (!state.chapters.some((entry) => entry.callId === callId)) return state;
    return { ...state, chapters: state.chapters.filter((entry) => entry.callId !== callId) };
  }
  return state;
}

export function registerChapterProjection(projections) {
  if (!projections || typeof projections.register !== 'function') return undefined;
  return projections.register({
    key: CHAPTER_PROJECTION,
    stateSchema: chaptersSchema,
    init: () => ({ chapters: [], turn: 0 }),
    apply: applyChapterEvent,
    wire: { viewSchema: chaptersSchema, view: (state) => state },
    stateVersion: 1,
  });
}

// Estado del loop (registro `plugin:claude-ui/loop`, ver lib/loop-record.js): lo que la línea de estado
// muestra aunque la fila del comando se haya plegado o esté fuera de la vista. El registro lleva el
// estado completo y no un delta, así que el plegado es "el último gana" y no hay que reconstruir nada.
// Una sesión anterior a este registro no tiene eventos: `init` es neutro y entonces el segmento no se
// pinta (la interfaz se ve exactamente como antes).
export const LOOP_PROJECTION = 'loop';
export const LOOP_NEUTRAL = Object.freeze({
  phase: '',
  active: false,
  paused: false,
  mode: '',
  intervalMs: 0,
  iterations: 0,
  skipped: 0,
  nextAt: null,
  promptShort: '',
  at: 0,
  reason: '',
});

const LOOP_PHASES = new Set(['start', 'tick', 'next', 'pause', 'stop']);
const finiteOr = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const countOr = (value, fallback) => (Number.isSafeInteger(value) && value >= 0 ? value : fallback);
const textOr = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

/**
 * Estado de la proyección a partir del payload de un registro. `undefined` cuando el payload no es de
 * esta versión o no tiene forma de transición: el plegado lo ignora en vez de romper la sesión.
 * @param {unknown} data
 * @returns {object|undefined}
 */
export function normalizeLoopRecord(data) {
  if (data === null || typeof data !== 'object') return undefined;
  const phase = typeof data.phase === 'string' && LOOP_PHASES.has(data.phase) ? data.phase : undefined;
  if (phase === undefined) return undefined;
  const mode = data.mode === 'self' ? 'self' : data.mode === 'fixed' ? 'fixed' : '';
  const nextAt = typeof data.nextAt === 'number' && Number.isFinite(data.nextAt) && data.nextAt > 0 ? data.nextAt : null;
  const base = {
    phase,
    mode,
    intervalMs: mode === 'fixed' ? Math.max(0, finiteOr(data.intervalMs, 0)) : 0,
    iterations: countOr(data.iterations, 0),
    skipped: countOr(data.skipped, 0),
    promptShort: textOr(data.promptShort, 160),
    at: Math.max(0, finiteOr(data.at, 0)),
    reason: textOr(data.reason, 200),
  };
  if (phase === 'stop') return { ...base, active: false, paused: false, nextAt: null };
  // En pausa el loop sigue existiendo (se reanuda con /loop resume): `active` queda en true para que
  // el segmento diga «en pausa» en vez de desaparecer como si se hubiera detenido.
  if (phase === 'pause') return { ...base, active: true, paused: true, nextAt: null };
  return { ...base, active: true, paused: false, nextAt };
}

const LOOP_MODES = new Set(['', 'fixed', 'self']);

export const loopSchema = Object.freeze({
  parse(value) {
    if (value === null || typeof value !== 'object') throw new Error('loop: estado inválido');
    const { phase, active, paused, mode, intervalMs, iterations, skipped, nextAt, promptShort, at, reason } = value;
    if (typeof phase !== 'string' || (phase !== '' && !LOOP_PHASES.has(phase))) throw new Error('loop: fase inválida');
    if (typeof active !== 'boolean' || typeof paused !== 'boolean') throw new Error('loop: banderas inválidas');
    if (typeof mode !== 'string' || !LOOP_MODES.has(mode)) throw new Error('loop: modo inválido');
    if (typeof intervalMs !== 'number' || !Number.isFinite(intervalMs) || intervalMs < 0) throw new Error('loop: intervalo inválido');
    if (!Number.isSafeInteger(iterations) || iterations < 0) throw new Error('loop: iteraciones inválidas');
    if (skipped !== undefined && (!Number.isSafeInteger(skipped) || skipped < 0)) throw new Error('loop: rondas saltadas inválidas');
    if (nextAt !== null && (typeof nextAt !== 'number' || !Number.isFinite(nextAt) || nextAt <= 0)) throw new Error('loop: próxima ronda inválida');
    if (typeof promptShort !== 'string' || typeof reason !== 'string') throw new Error('loop: textos inválidos');
    if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) throw new Error('loop: instante inválido');
    return { phase, active, paused, mode, intervalMs, iterations, skipped: skipped ?? 0, nextAt, promptShort, at, reason };
  },
});

export function applyLoopEvent(state, event) {
  if (event?.type !== LOOP_RECORD_TYPE) return state;
  return normalizeLoopRecord(event.data) ?? state;
}

export function registerLoopProjection(projections) {
  if (!projections || typeof projections.register !== 'function') return undefined;
  return projections.register({
    key: LOOP_PROJECTION,
    stateSchema: loopSchema,
    init: () => ({ ...LOOP_NEUTRAL }),
    apply: applyLoopEvent,
    wire: { viewSchema: loopSchema, view: (state) => state },
    stateVersion: 1,
  });
}

/** Task list rows for /todos (session "todos" projection), or an explanatory line. */
export function describeTodos(ctx, agent) {
  const values = projectionState(ctx, agent?.session, ['todos', TASK_PROJECTION]) ?? {};
  const kept = values[TASK_PROJECTION];
  let list = values.todos;
  let note = '';
  if (!Array.isArray(list) && Array.isArray(kept?.todos)) {
    list = kept.todos;
    if (kept.writtenTurn < kept.turn) note = '(lista escrita en un turno anterior; el agente todavía no la actualizó en este)';
  }
  if (list === null || (list === undefined && kept !== undefined)) return 'Esta sesión todavía no tiene lista de tareas.';
  if (!Array.isArray(list)) return 'No puedo leer la lista de tareas de esta sesión.';
  if (list.length === 0) return 'No hay tareas en la lista de esta sesión.';
  const counts = { completed: 0, in_progress: 0, pending: 0 };
  for (const item of list) {
    if (item && counts[item.status] !== undefined) counts[item.status] += 1;
  }
  const icon = (status) => (status === 'completed' ? '[x]' : status === 'in_progress' ? '[~]' : '[ ]');
  const concerns = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  const header = `Lista de tareas (${list.length}): ${concerns(counts.completed, 'hecha', 'hechas')} · ${concerns(counts.in_progress, 'en curso', 'en curso')} · ${concerns(counts.pending, 'pendiente', 'pendientes')}`;
  const rows = list.map((item) => `${icon(item?.status)} ${String(item?.content ?? '').slice(0, 160)}`);
  return [header, ...(note ? [note] : []), ...rows].join('\n');
}

/** Reminder rows for /schedule (session "schedule" projection), or an explanatory line. */
export function describeSchedules(ctx, agent, now = Date.now()) {
  const session = agent?.session;
  const active = projectionState(ctx, session, ['schedule'])?.schedule?.active;
  if (!Array.isArray(active)) {
    return 'No puedo leer los recordatorios de esta sesión. Pide uno con /schedule <cuándo> <texto> (por ejemplo: /schedule en 10 minutos revisar los tests).';
  }
  if (active.length === 0) return 'No hay recordatorios activos en esta sesión. Pide uno con /schedule <cuándo> <texto>.';
  const rows = active.map((record) => {
    const at = Date.parse(record?.scheduledAt);
    const when = Number.isFinite(at)
      ? (at <= now ? `vencido desde ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')}` : `para ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')}`)
      : 'sin fecha';
    const cadence = record?.kind === 'every' ? ` · cada ${formatCount(record.everySeconds)}s` : '';
    return `- ${record?.id ?? '?'} · ${when}${cadence} · ${String(record?.prompt ?? '').slice(0, 120)}`;
  });
  return `Recordatorios activos (${active.length}):\n${rows.join('\n')}`;
}
