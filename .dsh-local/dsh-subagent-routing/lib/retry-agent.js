import { createHash } from 'node:crypto';
import { classifySubagentError } from './lifecycle.js';

function snapshotTurnEnd(session) {
  let events;
  try { events = session?.snapshotEvents?.() ?? []; } catch { events = []; }
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index]?.type === 'turn/end') return { end: events[index], index, events };
  }
  return undefined;
}

/** Último `turn/end`. Con `eventAt` no copia el log; el prefijo solo se arma si hay que mirar una marca. */
function lastTurnEnd(session) {
  if (typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq)) {
    for (let seq = session.seq - 1; seq >= 0; seq -= 1) {
      const event = session.eventAt(seq);
      if (!event) return snapshotTurnEnd(session);
      if (event.type === 'turn/end') return { end: event, index: seq, events: undefined };
    }
    return undefined;
  }
  return snapshotTurnEnd(session);
}

function eventsUntil(session, index) {
  const events = [];
  for (let seq = 0; seq <= index; seq += 1) {
    const event = session.eventAt(seq);
    if (!event) return undefined;
    events.push(event);
  }
  return events;
}

export function latestSubagentFailure(session) {
  const end = lastTurnEnd(session)?.end;
  if (end?.data?.reason?.kind !== 'error') return undefined;
  const error = end.data.reason.error;
  return error && typeof error === 'object' ? { code: error.code, message: error.message } : undefined;
}

// Tras reiniciar el host el resultado en memoria se pierde; el historial del hijo conserva su último
// turn/end. Solo cuenta si ese ÚLTIMO fin de turno es un error, clasificado con la misma taxonomía.
//
// Inactividad (E07) tras reinicio. El vigía de lifecycle.js corta con `agent.cancel({ kind: 'parent' })`
// (y luego `subagents.interrupt(..., { kind: 'user' })`). En 0.2.1 dsh-agent-loop escribe entonces
// `turn/end { reason: { kind: 'aborted', reason: { kind: 'parent' | 'user' } } }` (abortedCancelCause
// copia solo `kind`): ni código ni mensaje de inactividad. Ese mismo registro lo dejan la persona al
// detener el chat padre (`workspace/session-stop` → parent), al parar la llamada del padre
// (dsh-subagent stop → parent) o al cancelar el subagente (→ user). Por eso `aborted`/`interrupted`
// solos nunca habilitan un reintento durable. La única excepción es una marca propia del vigía
// (inactivity-marks.js, fuera del log) que coincide con el hijo, se escribió ANTES del corte y cuyo
// primer fin de turno posterior es justamente el último y es `aborted/parent`. `aborted/user`,
// `interrupted` y un `aborted/parent` sin marca (o con un turno intermedio) siguen rechazándose.

/** @param {any[]} events @param {number} index @param {any} mark */
function markExplainsAbort(events, index, mark) {
  const end = events[index];
  if (end?.data?.reason?.kind !== 'aborted' || end.data.reason.reason?.kind !== 'parent') return false;
  if (!mark || mark.reason !== 'INACTIVITY_TIMEOUT') return false;
  // Con seq de la sesión en los dos lados se compara contra el seq del corte; si no, hora del evento
  // contra la hora de la marca. Sin orden comparable no se habilita nada.
  const timeOf = (/** @type {any} */ event) => event?.time ?? event?.ts;
  const bySeq = Number.isFinite(mark.seq) && Number.isFinite(end.seq);
  if (!bySeq && !(Number.isFinite(timeOf(end)) && Number.isFinite(mark.at))) return false;
  const after = (/** @type {any} */ event) => (bySeq
    ? Number.isFinite(event?.seq) && event.seq > mark.seq
    : Number.isFinite(timeOf(event)) && timeOf(event) >= mark.at);
  if (!after(end)) return false;
  // El primer turn/end posterior a la marca debe ser este mismo (el último).
  for (let i = 0; i < index; i++) if (events[i]?.type === 'turn/end' && after(events[i])) return false;
  return true;
}

/** @param {any} session @param {{ mark?: any }} [options] */
export function durableSubagentFailure(session, { mark } = {}) {
  const found = lastTurnEnd(session);
  if (!found) return undefined;
  let { end, index, events } = found;
  if (mark && !events) {
    events = eventsUntil(session, index);
    if (!events) {
      const snap = snapshotTurnEnd(session);
      if (!snap) return undefined;
      ({ end, index, events } = snap);
    } else index = events.length - 1;
  }
  const endedAt = end.seq ?? end.ts ?? index;
  if (events && markExplainsAbort(events, index, mark)) {
    const error = classifySubagentError({ code: 'INACTIVITY_TIMEOUT', message: 'Sin salida durante el tiempo límite: watchdog de inactividad canceló el subagente (E07, marca durable).' });
    return { status: 'failed', error, startedAt: undefined, endedAt, route: undefined, durable: true, mark: true };
  }
  if (end?.data?.reason?.kind !== 'error') return undefined;
  const raw = end.data.reason.error;
  if (!raw || typeof raw !== 'object') return undefined;
  const error = classifySubagentError({ code: raw.code, message: raw.message });
  return { status: 'failed', error, startedAt: undefined, endedAt, route: undefined, durable: true };
}

/** @param {any} a @param {any} b */
function sameEvidence(a, b) {
  if (a === b) return true;
  return Boolean(a?.durable && b?.durable && a.status === b.status && a.error?.class === b.error?.class && a.endedAt === b.endedAt);
}

/**
 * Fallos que se retoman en el MISMO hijo y la misma ruta. `overloaded` (503) es transitorio del
 * proveedor; `quota` (429) no: reintentar en la misma cuenta no cambia nada (E04).
 */
export const RETRYABLE_CLASSES = Object.freeze(['timeout', 'inactivity', 'overloaded']);

// Retry stays in the original child: its durable prompt, route, tools and permissions remain authoritative.
/** Tope de reintentos recordados (en vuelo y ya aceptados): sin tope el mapa crecía para siempre. */
export const RETRY_ATTEMPTS_MAX = 200;

/**
 * Registro de reintentos por clave.
 *
 * - Dos clics simultáneos comparten un solo pedido (`inFlight`).
 * - Un recibo ya aceptado se devuelve tal cual si el host lo perdió y la persona vuelve a pulsar
 *   (`receipts`): mandar otra vez el pedido duplicaría trabajo en el mismo hijo.
 * - El pedido en vuelo se suelta al **resolverse o fallar** (`finally`): antes sólo se borraba al
 *   fallar, así que cada reintento aceptado dejaba su promesa en el mapa de por vida.
 * - Las dos tablas están acotadas por antigüedad.
 * @param {number} [max]
 */
export function createAttemptTracker(max = RETRY_ATTEMPTS_MAX) {
  const inFlight = new Map();
  const receipts = new Map();
  const cap = (map) => {
    while (map.size > max) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  };
  return {
    /** Arranca el pedido `key`, o devuelve el recibo/pedido que ya existe para esa evidencia. */
    run(key, factory) {
      if (receipts.has(key)) return receipts.get(key);
      if (inFlight.has(key)) return inFlight.get(key);
      const task = Promise.resolve().then(factory).then((receipt) => {
        receipts.set(key, receipt);
        cap(receipts);
        return receipt;
      }).finally(() => { inFlight.delete(key); });
      inFlight.set(key, task);
      cap(inFlight);
      return task;
    },
    /** Ocupación de las tablas: diagnóstico y pruebas de poda. */
    size: () => ({ inFlight: inFlight.size, receipts: receipts.size }),
  };
}

/** @param {{ lifecycle: any, sessions: any, subagents: any, agents: any, loadDurableSession?: (id: string) => Promise<any>, inactivityMarks?: { find: (childId: string, parentId?: string) => any, consume: (childId: string) => boolean } }} deps */
export function createAgentRetry({ lifecycle, sessions, subagents, agents, loadDurableSession, inactivityMarks }) {
  const tracker = createAttemptTracker();
  return async function retry(agent, id, signal = AbortSignal.timeout(30000)) {
    if (!agent?.id || agents?.get?.(agent.id) !== agent) throw new Error('El chat padre debe estar activo.');
    if (typeof id !== 'string' || !id.trim() || /\s/.test(id) || id.length > 200) throw new Error('Uso: /retry-agent <id>');
    // Tras un reinicio el hijo no está cargado: se lee su historial durable en solo lectura.
    const child = sessions.get(id) ?? await loadDurableSession?.(id).catch(() => undefined);
    if (!child || child.header?.parentSession !== agent.id) throw new Error('Este subagente no pertenece directamente al chat actual.');
    const readMark = () => { try { return inactivityMarks?.find(id, agent.id); } catch { return undefined; } };
    const current = () => {
      const memory = lifecycle.getResult(id);
      // El host puede desechar al hijo antes de emitir subagent/end. En ese caso queda solo
      // el stopReason «error» en memoria; el último fin de turno conserva el diagnóstico real.
      if (memory && !(memory.status === 'failed' && memory.error?.class === 'process_error' && memory.error.message === 'error')) return memory;
      return durableSubagentFailure(child, { mark: readMark() }) ?? memory;
    };
    const result = current();
    if (!result || result.status !== 'failed' || !RETRYABLE_CLASSES.includes(result.error?.class)) {
      throw new Error('Solo se reintentan fallos por tiempo límite, inactividad o saturación del proveedor (503) comprobados en esta sesión o en su historial. No se lanzó nada.');
    }
    if (lifecycle.listActive().some(entry => entry.id === id) || agents.get(id)?.status === 'running') throw new Error('El subagente todavía está activo.');
    const key = createHash('sha256').update(JSON.stringify([agent.id, id, result.startedAt, result.endedAt, result.route])).digest('hex');
    // Stable request identity also lets the Host deduplicate a retry whose receipt was lost.
    return tracker.run(key, () => {
      signal.throwIfAborted();
      if (!sameEvidence(current(), result) || child.header.parentSession !== agent.id) throw new Error('El estado cambió antes del reintento; vuelve a comprobarlo.');
      return subagents.prompt({
        requestId: `retry-${key}`, parentSessionId: agent.id, childSessionId: id,
        mode: 'continuable', delivery: 'queue',
        content: [{ type: 'text', text: 'Retoma la tarea de este mismo chat tras el fallo por tiempo límite, inactividad o saturación del proveedor. Revisa el historial y los efectos ya realizados antes de continuar; no repitas acciones completadas. Conserva la ruta, el alcance y los permisos originales.' }],
      }, signal).then((receipt) => {
        // Reintento aceptado: la marca del vigía ya cumplió su función y no habilita otro.
        try { inactivityMarks?.consume(id); } catch { /* la marca es opcional */ }
        return receipt;
      });
    });
  };
}

/**
 * Lee el historial durable de una sesión no cargada (solo lectura) y lo expone con la forma mínima
 * que usa el reintento: `header` y `snapshotEvents()`. Sin persistencia visible devuelve undefined.
 * @param {any} ctx @param {string} id
 */
export async function readDurableSession(ctx, id) {
  let persistence;
  try { persistence = ctx.get?.('sessionPersistence'); } catch { persistence = undefined; }
  if (typeof persistence?.open !== 'function') {
    try { persistence = ctx.root?.get?.('sessionPersistence'); } catch { persistence = undefined; }
  }
  if (typeof persistence?.open !== 'function') return undefined;
  const handle = await persistence.open(id, 'read');
  try {
    const { events } = await handle.read(0, undefined);
    const snapshot = Array.isArray(events) ? [...events] : [];
    return { header: handle.header, snapshotEvents: () => snapshot, durable: true };
  } finally {
    await handle.close?.();
  }
}
