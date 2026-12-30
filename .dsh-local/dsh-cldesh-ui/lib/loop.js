// /loop: parseo de intervalos y del prompt, registro de loops por agente y textos de estado.
import { createUserMessage, pluginSource } from './messages.js';

export const LOOP_MIN_MS = 30_000;
export const LOOP_MAX_MS = 24 * 60 * 60_000;
export const LOOP_SELF_PACED_GAP_MS = 60_000;
export const LOOP_MAX_ITERATIONS = 200;
export const LOOP_DONE = 'LOOP_DONE';
/**
 * Tipo del registro de sesión que deja cada transición del loop. Es un *plugin record* del host
 * (`appendPluginRecord`): un evento marcado `ignorable` que el modelo no ve, que un lector que no lo
 * conoce conserva y saltea, y que sobrevive a recargar, bifurcar y retomar. Por eso la línea de estado
 * puede mostrar el loop después de recargar la página, cuando la fila del comando ya no se ve.
 */
export const LOOP_RECORD_TYPE = 'plugin:claude-ui/loop';
/** Tope del prompt que viaja en el registro y en el `title` del segmento: es una pista, no el prompt entero. */
export const LOOP_PROMPT_SHORT_MAX = 80;
const LOOP_DONE_RE = /\bLOOP_DONE\b/u;
export const LOOP_USAGE = 'Uso: /loop <intervalo> <prompt> · /loop <prompt> · /loop pause · /loop resume · /loop stop · /loop\nUn comando al inicio del prompt (/loop /goal <objetivo>) se ejecuta una sola vez; el loop repite el resto.\nEjemplos: /loop 5m revisa si el CI terminó · /loop cada 2 horas resume lo nuevo · /loop pause';
// Mismo patrón que el host (`dsh-commands` parseCommand): `/` + [a-z][a-z0-9_-]* y después fin,
// espacio o salto de línea. El host solo reconoce un comando en la POSICIÓN 0 de la línea, así que
// `[loop #1] /goal …` le llegaba al modelo como texto y el comando nunca se ejecutaba.
const LEADING_COMMAND_RE = /^\/([a-z][a-z0-9_-]*)(?=$|[\t\n\r ])/u;
const LOOP_NOTE_MAX = 160;
// Palabras de control de /loop (inglés y español). Una sola palabra: «/loop seguí con los tests» es un prompt.
const LOOP_CONTROLS = new Map([
  ...['stop', 'off', 'cancel', 'cancelar', 'detener', 'parar', 'basta'].map((word) => [word, 'stop']),
  ...['pause', 'pausa', 'pausar'].map((word) => [word, 'pause']),
  ...['resume', 'continue', 'reanudar', 'seguir', 'continuar'].map((word) => [word, 'resume']),
  ...['status', 'estado', 'ver'].map((word) => [word, 'status']),
]);

// Pure helpers

const UNIT_MS = { s: 1_000, m: 60_000, h: 3_600_000 };

/**
 * Parse an interval token like `30s`, `5m`, `1h`.
 * @param {string} token
 * @returns {null | {ms:number} | {error:string}} null when the token is not interval-shaped.
 */
export function parseInterval(token) {
  const match = /^(\d+)\s*(s|m|h)$/iu.exec(String(token ?? '').trim());
  if (!match) return null;
  const ms = Number(match[1]) * UNIT_MS[match[2].toLowerCase()];
  if (!Number.isSafeInteger(ms) || ms < LOOP_MIN_MS || ms > LOOP_MAX_MS) {
    return { error: `Intervalo fuera de rango: ${token} (mínimo 30s, máximo 24h).` };
  }
  return { ms };
}

/**
 * Parse `/loop` arguments.
 * @param {string} rawInput
 * @returns {{kind:'status'} | {kind:'stop'} | {kind:'fixed', intervalMs:number, prompt:string}
 *   | {kind:'self', prompt:string} | {kind:'error', text:string}}
 */
const WORD_UNITS = new Map([
  ['s', 's'], ['seg', 's'], ['segs', 's'], ['segundo', 's'], ['segundos', 's'], ['sec', 's'], ['secs', 's'], ['second', 's'], ['seconds', 's'],
  ['min', 'm'], ['mins', 'm'], ['minuto', 'm'], ['minutos', 'm'], ['minute', 'm'], ['minutes', 'm'],
  ['h', 'h'], ['hora', 'h'], ['horas', 'h'], ['hour', 'h'], ['hours', 'h'], ['hr', 'h'], ['hrs', 'h']
]);

/**
 * Intervalos escritos con palabras → forma compacta al inicio:
 * "5 minutos revisa X", "cada 5m revisa X", "revisa X cada 2 horas", "check X every 10 minutes" → "5m revisa X" ...
 * Sin prompt queda solo el intervalo compacto ("cada 5 minutos" → "5m"), para que `parseLoopArgs`
 * le dé el mismo error que a `5m` en vez de tomarlo como prompt a ritmo propio.
 * Devuelve el texto sin cambios si no reconoce un intervalo.
 */
export function normalizeWordedInterval(input) {
  const text = String(input ?? '').trim();
  const unit = (word) => WORD_UNITS.get(String(word).toLowerCase());
  let m = /^(?:cada|every)\s+(\d+)\s*([a-záéíóú]+)(?:\s+([\s\S]+))?$/iu.exec(text) || /^(\d+)\s+([a-záéíóú]+)(?:\s+([\s\S]+))?$/iu.exec(text);
  if (m && unit(m[2])) return m[3] ? `${m[1]}${unit(m[2])} ${m[3].trim()}` : `${m[1]}${unit(m[2])}`;
  m = /^(?:cada|every)\s+(\d+[smh])(?:\s+([\s\S]+))?$/iu.exec(text);
  if (m) return m[2] ? `${m[1].toLowerCase()} ${m[2].trim()}` : m[1].toLowerCase();
  // `\S` antes del espacio: sin él, una tanda larga de espacios se releía desde cada posición.
  m = /^([\s\S]*?\S)\s+(?:cada|every)\s+(\d+)\s*([a-záéíóú]+)$/iu.exec(text);
  if (m && unit(m[3])) return `${m[2]}${unit(m[3])} ${m[1].trim()}`;
  return text;
}

export function parseLoopArgs(rawInput) {
  const input = String(rawInput ?? '').trim();
  if (input.length === 0) return { kind: 'status' };
  const lowered = input.toLowerCase();
  const control = LOOP_CONTROLS.get(lowered);
  if (control !== undefined) return { kind: control };
  const worded = normalizeWordedInterval(input);
  if (worded !== input) return parseLoopArgs(worded);
  const [first] = input.split(/\s+/u, 1);
  const interval = parseInterval(first);
  if (interval === null) return { kind: 'self', prompt: input };
  if ('error' in interval) return { kind: 'error', text: `${interval.error}\n${LOOP_USAGE}` };
  const prompt = input.slice(first.length).trim();
  if (prompt.length === 0) return { kind: 'error', text: `Falta el prompt tras el intervalo.\n${LOOP_USAGE}` };
  return { kind: 'fixed', intervalMs: interval.ms, prompt };
}

/** 1h 30m en lugar de «90m»: la unidad mayor primero y el resto en su unidad natural. */
const mixedInterval = (value, bigMs, big, smallMs, small) => {
  const whole = Math.floor(value / bigMs);
  const rest = Math.round((value - whole * bigMs) / smallMs);
  return rest === 0 ? `${whole}${big}` : `${whole}${big} ${rest}${small}`;
};

export function formatInterval(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return '0s';
  // La unidad se elige por la MAGNITUD: 90s no se dice «90s» ni 90min se dice «90m».
  if (value % 86_400_000 === 0) return `${value / 86_400_000}d`;
  if (value % 3_600_000 === 0) return `${value / 3_600_000}h`;
  // Se redondea a la unidad menor ANTES de repartir: si el redondeo cruza a la unidad siguiente
  // (1h 59m 59s) el resto no queda en «60m» ni «1h 60m», queda en la unidad que corresponde.
  if (value >= 3_600_000) {
    const rounded = Math.round(value / 60_000) * 60_000;
    if (rounded % 86_400_000 === 0) return `${rounded / 86_400_000}d`;
    if (rounded % 3_600_000 === 0) return `${rounded / 3_600_000}h`;
    return mixedInterval(rounded, 3_600_000, 'h', 60_000, 'm');
  }
  if (value >= 60_000) {
    const rounded = Math.round(value / 1000) * 1000;
    if (rounded >= 3_600_000) return formatInterval(rounded);
    return mixedInterval(rounded, 60_000, 'm', 1000, 's');
  }
  const seconds = Math.round(value / 1000);
  return seconds >= 60 ? '1m' : `${seconds}s`;
}

/**
 * Separa un comando que empieza el texto de un prompt.
 *
 * Existe porque el host solo interpreta un comando cuando está en la posición 0 de la línea
 * (`dsh-commands`, `parseCommand`). Un prompt de loop viaja como `[loop #N] <prompt>`, así que
 * `/loop /goal <objetivo>` mandaba el `/goal` como texto plano y el goal nunca se creaba.
 *
 * @param {string} text texto del prompt (ya recortado por `parseLoopArgs`).
 * @param {(commandName:string)=>boolean} [isKnown] dice si el nombre está registrado; sin ella
 *   cualquier `/nombre` con forma válida se considera comando.
 * @returns {{kind:'none'} | {kind:'unknown', name:string, line:string}
 *   | {kind:'command', name:string, line:string, rest:string}}
 */
export function splitLeadingCommand(text, isKnown) {
  const line = String(text ?? '');
  const match = LEADING_COMMAND_RE.exec(line);
  if (match === null) return { kind: 'none' };
  const commandName = match[1];
  if (typeof isKnown === 'function' && isKnown(commandName) !== true) return { kind: 'unknown', name: commandName, line };
  return { kind: 'command', name: commandName, line, rest: line.slice(match[0].length).trim() };
}

/** Texto de una línea, cortado, para incrustar un resultado de comando en un mensaje. */
export function oneLine(text, max = LOOP_NOTE_MAX) {
  const flat = String(text ?? '').replace(/\s+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Prompt de una ronda de loop: `[loop #N] <prompt>` y, a ritmo propio, la instrucción de LOOP_DONE. */
export function buildLoopPrompt(input = '', options = {}) {
  const extra = String(input ?? '').trim();
  const n = options.iteration ?? 1;
  const lines = [`[loop #${n}] ${extra}`];
  if (options.selfPaced) {
    lines.push('', `(This prompt repeats automatically. When the task is fully done and no further rounds are needed, include the word ${LOOP_DONE} in your final reply.)`);
  }
  return lines.join('\n');
}

/** True when any assistant/message text in `events` contains LOOP_DONE. */
export function eventsContainLoopDone(events) {
  for (const event of events ?? []) {
    if (event?.type !== 'assistant/message') continue;
    for (const block of event.data?.message?.content ?? []) {
      if (block?.type === 'text' && typeof block.text === 'string' && LOOP_DONE_RE.test(block.text)) return true;
    }
  }
  return false;
}

// Loop runtime

function agentKey(agent) {
  return agent?.id ?? agent?.session?.id ?? agent;
}

/**
 * Loop registry. One loop per agent. Each loop's timers/listeners live inside
 * `agent.ctx.effect` (when available) so agent disposal unwinds them; plugin
 * disposal calls `stopAll()`.
 */
export function createLoopManager(ctx, { now = () => Date.now(), onTransition } = {}) {
  const loops = new Map();
  const lastEnded = new Map();
  // Loops pausados: guardan forma e iteraciones para reanudarlos con /loop resume.
  const paused = new Map();
  const maxSnapshots = 256;
  const snapshotTtlMs = 24 * 60 * 60 * 1000;
  function prune(cache) {
    const cutoff = now() - snapshotTtlMs;
    for (const [key, entry] of cache) if (entry.at <= cutoff) cache.delete(key);
    while (cache.size > maxSnapshots) cache.delete(cache.keys().next().value);
  }
  function remember(cache, key, value) {
    cache.delete(key);
    cache.set(key, { at: now(), value });
    prune(cache);
  }
  function recall(cache, key) {
    prune(cache);
    return cache.get(key)?.value;
  }

  /**
   * Avisa una transición a quien quiera registrarla (la proyección `loop` de la línea de estado).
   * Un fallo acá no puede cortar el loop: se traga el error y se sigue.
   * @param {'start'|'tick'|'next'|'pause'|'stop'} phase
   */
  function notify(phase, state, extra = {}) {
    if (typeof onTransition !== 'function' || !state) return;
    try {
      onTransition(loopTransitionPayload(phase, state, { ...extra, at: now() }), state.agent);
    } catch { /* la interfaz nunca rompe el loop */ }
  }

  function end(state, reason, phase = 'stop') {
    if (state.ended) return;
    state.ended = true;
    if (state.timer !== undefined) clearTimeout(state.timer);
    if (state.interval !== undefined) clearInterval(state.interval);
    state.timer = undefined;
    state.interval = undefined;
    try { state.stopStatus?.(); } catch { /* ignore */ }
    state.stopStatus = undefined;
    try { state.stopError?.(); } catch { /* ignore */ }
    state.stopError = undefined;
    if (loops.get(state.key) === state) loops.delete(state.key);
    if (phase !== null) remember(lastEnded, state.key, { reason, iterations: state.iterations, prompt: state.prompt });
    // `phase` en `null` silencia el aviso (descarga del plugin): ahí no hay nada que la persona mire.
    if (phase !== null) notify(phase, state, { reason });
    // Release the agent-scoped effect (no-op if it is already unwinding).
    const release = state.release;
    state.release = undefined;
    if (release) { try { release(); } catch { /* ignore */ } }
  }

  function isIdle(agent) {
    return agent.status === undefined || agent.status === 'idle';
  }

  function queueRound(state) {
    if (state.ended) return false;
    if (state.iterations >= LOOP_MAX_ITERATIONS) {
      end(state, `límite de ${LOOP_MAX_ITERATIONS} iteraciones`);
      return false;
    }
    state.iterations += 1;
    state.lastRunAt = now();
    state.roundSeq = typeof state.agent.session?.seq === 'number' ? state.agent.session.seq : undefined;
    state.awaitingRound = true;
    const text = buildLoopPrompt(state.prompt, { iteration: state.iterations, selfPaced: state.mode === 'self' });
    try {
      state.agent.followup(createUserMessage(text, pluginSource('loop')));
    } catch (error) {
      end(state, `error al encolar: ${error?.message ?? String(error)}`);
      return false;
    }
    notify('tick', state);
    if (state.mode === 'fixed' && state.iterations >= LOOP_MAX_ITERATIONS) {
      end(state, `límite de ${LOOP_MAX_ITERATIONS} iteraciones`);
    }
    return true;
  }

  function onFixedTick(state) {
    if (state.ended) return;
    if (!isIdle(state.agent)) {
      state.skipped += 1;
      notify('next', state);
      return;
    }
    queueRound(state);
  }

  function roundOutcome(state) {
    const session = state.agent.session;
    if (!session || typeof session.snapshotEvents !== 'function') return {};
    try {
      const events = state.roundSeq === undefined ? session.snapshotEvents() : session.snapshotEvents(state.roundSeq);
      const terminalReasons = events
        .filter((event) => event?.type === 'turn/end')
        .map((event) => event?.data?.reason?.kind);
      const terminal = terminalReasons.includes('aborted')
        ? 'aborted'
        : terminalReasons.includes('max-tokens') ? 'max-tokens' : undefined;
      return {
        terminal,
        done: eventsContainLoopDone(events),
      };
    } catch {
      return {};
    }
  }

  function armSelfPaced(state) {
    if (state.timer !== undefined) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = undefined;
      if (state.ended) return;
      if (!isIdle(state.agent)) { state.deferred = true; return; }
      queueRound(state);
    }, LOOP_SELF_PACED_GAP_MS);
    state.nextAt = now() + LOOP_SELF_PACED_GAP_MS;
    notify('next', state);
  }

  function onStatus(state, status) {
    if (state.ended || status !== 'idle') return;
    if (state.awaitingRound) {
      state.awaitingRound = false;
      const outcome = roundOutcome(state);
      if (outcome.terminal === 'aborted') { end(state, 'ronda cancelada'); return; }
      if (outcome.terminal === 'max-tokens') { end(state, 'la respuesta alcanzó el límite de tokens de salida'); return; }
      if (state.mode !== 'self') return;
      if (outcome.done) { end(state, `el modelo respondió ${LOOP_DONE}`); return; }
      if (state.iterations >= LOOP_MAX_ITERATIONS) { end(state, `límite de ${LOOP_MAX_ITERATIONS} iteraciones`); return; }
      armSelfPaced(state);
    } else if (state.mode === 'self' && state.deferred && state.timer === undefined) {
      state.deferred = false;
      armSelfPaced(state);
    }
  }

  function setup(state) {
    const agent = state.agent;
    const listen = (fn) => {
      if (typeof agent.ctx?.on === 'function') return agent.ctx.on('agent/status', (p) => { if (p?.agent === agent) fn(p?.status); });
      if (typeof ctx.on === 'function') return ctx.on('agent/status', (p) => { if (p?.agent === agent) fn(p?.status); });
      return undefined;
    };
    state.stopStatus = listen((status) => onStatus(state, status));
    const listenError = (fn) => {
      if (typeof agent.ctx?.on === 'function') return agent.ctx.on('agent/error', (p) => fn(p));
      if (typeof ctx.on === 'function') return ctx.on('agent/error', (p) => { if (p?.agent === agent) fn(p); });
      return undefined;
    };
    state.stopError = listenError((payload) => {
      if (state.ended || !state.awaitingRound || payload?.agent !== agent) return;
      const error = payload?.error;
      end(state, `error del agente: ${error?.message ?? String(error ?? 'fallo del turno')}`);
    });
    if (state.currentTurn) {
      // El turno en curso ya es la primera ronda (/loop escrito dentro del mensaje): se cuenta sin
      // encolar otra, y la siguiente sale como siempre, por intervalo o al quedar libre el agente.
      state.iterations = 1;
      state.lastRunAt = now();
      state.roundSeq = typeof agent.session?.seq === 'number' ? agent.session.seq : undefined;
      state.awaitingRound = true;
    }
    if (state.mode === 'fixed') {
      state.tickBase = now();
      state.interval = setInterval(() => onFixedTick(state), state.intervalMs);
      // First round right away when the agent is free; otherwise the first tick picks it up.
      if (!state.currentTurn && isIdle(agent)) queueRound(state);
    } else if (!state.currentTurn) {
      queueRound(state);
    }
    return () => {
      state.release = undefined;
      if (!state.ended) discard(agent);
    };
  }

  function start(agent, spec) {
    const key = agentKey(agent);
    const previous = loops.get(key);
    if (previous) end(previous, 'reemplazado');
    // Starting a new loop supersedes any loop that was paused earlier.
    paused.delete(key);
    const state = {
      key, agent, mode: spec.kind, prompt: spec.prompt, intervalMs: spec.intervalMs,
      iterations: Number.isInteger(spec.iterations) && spec.iterations > 0 ? spec.iterations : 0,
      skipped: 0, startedAt: now(), ended: false, awaitingRound: false, deferred: false,
      currentTurn: spec.currentTurn === true,
    };
    loops.set(key, state);
    if (typeof agent.ctx?.effect === 'function') {
      // Agent-scoped effect: unwinds (clearing timers/listeners) when the agent is disposed.
      const release = agent.ctx.effect(() => setup(state), 'claude-ui.loop()');
      if (state.ended) { try { release?.(); } catch { /* ignore */ } } else state.release = release;
    } else {
      const teardown = setup(state);
      state.release = () => teardown();
    }
    // Después de `setup`: el estado ya tiene `tickBase`/`nextAt` y las iteraciones de la primera ronda.
    if (!state.ended) notify('start', state);
    return state;
  }

  function stop(agent, reason = 'detenido') {
    const key = agentKey(agent);
    const state = loops.get(key);
    if (state) {
      end(state, reason);
      return state;
    }
    // `/loop stop` must also be terminal when the loop was already paused.
    const snapshot = recall(paused, key);
    if (snapshot) {
      paused.delete(key);
      remember(lastEnded, key, { reason, iterations: snapshot.iterations, prompt: snapshot.prompt });
      notify('stop', { ...snapshot, mode: snapshot.kind, agent }, { reason });
      return snapshot;
    }
    return undefined;
  }

  /**
   * Pausa el loop conservando su forma (modo, prompt, intervalo e iteraciones) para
   * poder reanudarlo sin volver a escribirlo. A diferencia de `stop`, sobrevive a la
   * pausa hasta que el agente se cierra o se reemplaza.
   */
  function pause(agent, reason = 'pausado con /loop pause') {
    const key = agentKey(agent);
    const state = loops.get(key);
    if (!state) return undefined;
    const snapshot = {
      kind: state.mode,
      prompt: state.prompt,
      intervalMs: state.intervalMs,
      iterations: state.iterations,
    };
    remember(paused, key, snapshot);
    end(state, reason, 'pause');
    return snapshot;
  }

  /** Reanuda el último loop pausado de ese agente (una sola vez). */
  function resume(agent) {
    const key = agentKey(agent);
    const snapshot = recall(paused, key);
    if (!snapshot) return undefined;
    paused.delete(key);
    return start(agent, snapshot);
  }

  function discard(agent) {
    const key = agentKey(agent);
    stop(agent, 'agente cerrado');
    paused.delete(key);
    lastEnded.delete(key);
  }

  function stopAll(reason = 'plugin descargado') {
    // Sin aviso: el plugin se está descargando y no queda interfaz que leer el estado.
    for (const state of [...loops.values()]) end(state, reason, null);
    paused.clear();
    lastEnded.clear();
  }

  function get(agent) { return loops.get(agentKey(agent)); }
  function pausedFor(agent) { return recall(paused, agentKey(agent)); }
  function lastEndedFor(agent) { return recall(lastEnded, agentKey(agent)); }

  function list() { return [...loops.values()]; }

  return { start, stop, discard, pause, resume, stopAll, get, list, pausedFor, lastEndedFor, size: () => loops.size, now, _onStatus: onStatus };
}

/** «1 iteración», «4 iteraciones». */
export function iterations(count) {
  return `${count} ${count === 1 ? 'iteración' : 'iteraciones'}`;
}

/** Cuándo sale la próxima ronda de un loop activo, en palabras. */
export function nextRoundText(state, now = Date.now()) {
  if (state.mode === 'fixed') {
    if (!Number.isFinite(state.tickBase) || !(state.intervalMs > 0)) return '';
    const elapsed = Math.max(0, now - state.tickBase);
    const wait = state.intervalMs - (elapsed % state.intervalMs);
    return `próxima ronda en ${formatInterval(Math.max(1000, Math.ceil(wait / 1000) * 1000))} si el agente está libre`;
  }
  if (state.awaitingRound) return 'ronda en curso; la próxima sale al menos 60s después de que termine';
  if (state.timer !== undefined && Number.isFinite(state.nextAt)) return `próxima ronda en ${formatInterval(Math.max(1000, Math.ceil((state.nextAt - now) / 1000) * 1000))}`;
  if (state.deferred) return 'próxima ronda cuando el agente quede libre';
  return '';
}

export function loopMode(spec) {
  const kind = spec.mode ?? spec.kind;
  return kind === 'fixed' ? `cada ${formatInterval(spec.intervalMs)}` : 'a ritmo propio';
}

/**
 * Instante de la próxima ronda, o `null` si no se puede saber. En modo fijo sale de `tickBase` (el
 * temporizador no se reinicia en cada tick); a ritmo propio, del temporizador que se armó al terminar
 * la ronda anterior. `awaitingRound` (ronda en curso) no tiene instante: la próxima depende del modelo.
 * @param {object} state
 * @param {number} [now]
 * @returns {number|null} epoch ms
 */
export function loopNextAt(state, now = Date.now()) {
  if (!state || typeof state !== 'object') return null;
  const mode = state.mode ?? state.kind;
  if (mode === 'fixed') {
    if (!Number.isFinite(state.tickBase) || !(state.intervalMs > 0)) return null;
    const elapsed = Math.max(0, now - state.tickBase);
    return state.tickBase + (Math.floor(elapsed / state.intervalMs) + 1) * state.intervalMs;
  }
  return Number.isFinite(state.nextAt) && state.timer !== undefined ? state.nextAt : null;
}

/**
 * Payload del registro de sesión para una transición del loop. Puro: la misma forma se escribe en el
 * log y se pliega en la proyección `loop`, así el estado que se ve después de recargar es el mismo.
 * @param {'start'|'tick'|'next'|'pause'|'stop'} phase
 * @param {object} state estado del manager (o el snapshot de un loop en pausa)
 * @param {{at?:number, reason?:string}} [extra]
 * @returns {{phase:string, mode:string, intervalMs:number, iterations:number, paused:boolean, nextAt:number|null, promptShort:string, at:number, reason:string}}
 */
export function loopTransitionPayload(phase, state, extra = {}) {
  const at = Number.isFinite(extra.at) ? extra.at : Date.now();
  const mode = (state?.mode ?? state?.kind) === 'self' ? 'self' : 'fixed';
  const ended = phase === 'stop';
  const paused = phase === 'pause';
  return {
    phase,
    mode,
    intervalMs: mode === 'fixed' && Number.isFinite(state?.intervalMs) && state.intervalMs > 0 ? state.intervalMs : 0,
    iterations: Number.isInteger(state?.iterations) && state.iterations > 0 ? state.iterations : 0,
    paused,
    nextAt: ended || paused ? null : loopNextAt(state, at),
    promptShort: oneLine(state?.prompt ?? '', LOOP_PROMPT_SHORT_MAX),
    skipped: Number.isInteger(state?.skipped) && state.skipped > 0 ? state.skipped : 0,
    at,
    reason: typeof extra.reason === 'string' ? oneLine(extra.reason, 120) : '',
  };
}

export function describeLoop(state, now = Date.now()) {
  const mode = state.mode === 'fixed' ? `cada ${formatInterval(state.intervalMs)}` : `a ritmo propio (≥60s entre rondas, termina con ${LOOP_DONE})`;
  const skipped = state.mode === 'fixed' && state.skipped > 0 ? ` · ${state.skipped} ${state.skipped === 1 ? 'tick omitido' : 'ticks omitidos'} (agente ocupado)` : '';
  const next = nextRoundText(state, now);
  return [
    `Loop activo ${mode} · ${state.iterations}/${LOOP_MAX_ITERATIONS} iteraciones${skipped}`,
    ...(next ? [`Estado: ${next}`] : []),
    `Prompt: ${state.prompt}`,
    '/loop pause para pausar · /loop stop para detener',
  ].join('\n');
}

/** Estado de /loop sin loop activo: uno en pausa, el último que terminó y el uso. */
export function describeIdleLoop(loopManager, agent) {
  const paused = loopManager.pausedFor?.(agent);
  if (paused) {
    return [
      `Loop en pausa (${loopMode(paused)}) tras ${iterations(paused.iterations)}.`,
      `Prompt: ${paused.prompt}`,
      '/loop resume para seguir · /loop stop para descartarlo',
    ].join('\n');
  }
  const last = loopManager.lastEndedFor?.(agent);
  const tail = last ? `\nÚltimo loop: ${iterations(last.iterations)}, terminó (${last.reason}).` : '';
  return `No hay loop activo.${tail}\n${LOOP_USAGE}`;
}
