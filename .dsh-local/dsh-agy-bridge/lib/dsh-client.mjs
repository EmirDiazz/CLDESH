// Cliente HTTP mínimo para un `dsh web` local (127.0.0.1).
//
// Autenticación: el token de arranque que imprime DSH ("dsh web: http://127.0.0.1:3080/?token=...")
// se canjea una vez por la cookie de sesión (GET /?token=). La cookie queda solo en memoria.
// Fuente del token: DSH_WEB_TOKEN, o el registro que escribe scripts/launch-dsh.ps1.
// RPC: POST /api/<ns>/<método> con {type:"client-request", rpcId, method, payload:{args}}.

import { randomUUID } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { createAccessDescriptorStore } from './access-descriptor.mjs';
import { readHistoryCursor } from './history-cursor.mjs';
import { DEFAULT_BASE, resolveDshBase } from './base-url.mjs';

// La base la resuelve : explícita, o el puerto del DSH que está vivo.
export { DEFAULT_BASE };
const nativeFetch = globalThis.fetch;
// Historial reads are bounded even when a caller omits options. This is a
// transport budget, not a request to compact or truncate the native history.
export const DEFAULT_HISTORY_READ_TIMEOUT_MS = 30_000;
export const DEFAULT_HISTORY_MAX_PAGES = 64;

/** @typedef {{ tokens: (origin: string) => string[], discoverOrigin?: Function, directory?: string }} AccessDescriptorStore */
/** @typedef {{ base?: string, env?: Record<string, string | undefined>, token?: string, logFiles?: string[], fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, descriptorStore?: AccessDescriptorStore, retryDelays?: readonly number[] }} DshClientOptions */
/** @typedef {{ logsOnly?: boolean }} LoginOptions */
/** @typedef {{ refresh?: boolean, expectedCookie?: string }} AuthenticationOptions */
/** @typedef {{ retry?: boolean, signal?: AbortSignal, rawPayload?: boolean, timeoutMs?: number, resend?: boolean }} CallOptions `resend: false`: no repetir en otro origen un pedido que DSH pudo recibir */
/** @typedef {{ kind: 'session', sessionId: string } | { kind: 'subagent', parentSessionId: string, childSessionId: string, mode: string }} NativeAddress */
/** @typedef {{ maxMessages?: number, requestId?: string, address?: NativeAddress, signal?: AbortSignal, timeoutMs?: number, maxPages?: number }} EventsOptions */
/** @typedef {{ workspaceId?: string, sessionId?: string }} CreateSessionOptions */
/** @typedef {{ assistantSteps?: number }} TurnOutcomeOptions */

export function defaultLogFiles(env = process.env) {
  if (!env.LOCALAPPDATA) return [];
  return ['dsh-web-next', 'dsh-web'].flatMap((dir) =>
    ['dsh.log', 'dsh.err.log'].map((file) => path.join(env.LOCALAPPDATA, dir, file)));
}

/** Tope de lectura de cada registro al buscar el token: el más reciente está al final. */
export const LOG_TAIL_BYTES = 1_048_576;

/** Último tramo del registro (archivo entero si es chico). Nunca carga el registro completo. */
function readLogTail(file, size) {
  if (size <= LOG_TAIL_BYTES) return readFileSync(file, 'utf8');
  const fd = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(LOG_TAIL_BYTES);
    const bytesRead = readSync(fd, buffer, 0, LOG_TAIL_BYTES, size - LOG_TAIL_BYTES);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally { closeSync(fd); }
}

/** Último token impreso por DSH para ese puerto, o undefined. */
function tokenCandidatesFromLogs(files, port) {
  const wantedPort = String(port);
  const found = [];
  for (const file of files) {
    let text;
    let mtime = 0;
    try {
      const stat = statSync(file);
      mtime = stat.mtimeMs;
      text = readLogTail(file, stat.size);
    } catch { continue; }
    const re = /https?:\/\/[^\s"'<>]+/gu;
    for (const m of text.matchAll(re)) {
      try {
        const candidate = new URL(m[0].replace(/[),.;]+$/u, ''));
        const actualPort = candidate.port || (candidate.protocol === 'https:' ? '443' : '80');
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(candidate.hostname) || actualPort !== wantedPort || candidate.pathname !== '/') continue;
        const token = candidate.searchParams.get('token');
        if (token && /^[A-Za-z0-9_-]+$/u.test(token)) found.push({ token, mtime, index: m.index });
      } catch { /* registros parciales o URLs malformadas no son credenciales */ }
    }
  }
  found.sort((a, b) => b.mtime - a.mtime || b.index - a.index);
  return [...new Set(found.map((entry) => entry.token))];
}

export function tokenFromLogs(files, port) {
  return tokenCandidatesFromLogs(files, port)[0];
}

function safeDetail(value) {
  return String(value ?? '')
    .replace(/https?:\/\/[^\s"'<>]+/giu, '[URL local]')
    .replace(/([?&]token=)[^&\s]+/giu, '$1[oculto]')
    .replace(/\b(token\s*[:=]\s*)[^\s,;]+/giu, '$1[oculto]');
}

export class DshError extends Error {
  /** `unsent`: DSH no llegó a recibir el pedido (conexión rechazada o login sin respuesta). */
  constructor(message, code, { unsent = false } = {}) {
    super(message);
    this.name = 'DshError';
    this.code = code;
    this.unsent = unsent;
  }
}

// A consumer may abandon a shared login without aborting another consumer's
// authentication. The caller checks the signal again before any RPC dispatch.
function waitForSignal(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => { cleanup(); reject(signal.reason); };
    const cleanup = () => signal.removeEventListener('abort', abort);
    Promise.resolve(promise).then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

/** Espera creciente entre reintentos de lectura cuando DSH no responde (≈3,5 s en total). */
export const DEFAULT_RETRY_DELAYS_MS = Object.freeze([250, 1000, 2250]);
/** Métodos sin efectos: repetirlos tras un corte no cambia nada en DSH. */
export const READ_ONLY_METHODS = new Set(['session/page', 'session/list', 'session/projections', 'models/catalog', 'subagents/list', 'commands/list', 'skills/list', 'dsh-subagent-routing/catalog', 'codex-subscription/status', 'codex-subscription/usage/accounts']);

function abortableDelay(ms, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(signal.reason); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseLocalUrl(raw) {
  const parsed = new URL(raw);
  if (!['http:', 'https:'].includes(parsed.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) || parsed.username || parsed.password) {
    throw new DshError('Solo se admite un DSH local.');
  }
  return parsed;
}

/** @param {DshClientOptions} [options] */
export function createDshClient({
  base,
  env = process.env,
  token = env.DSH_WEB_TOKEN,
  logFiles = defaultLogFiles(),
  fetchImpl = globalThis.fetch,
  timeoutMs = 15_000,
  descriptorStore,
  retryDelays = DEFAULT_RETRY_DELAYS_MS,
} = {}) {
  let reconnects = 0;
  const explicitBase = base !== undefined;
  // A custom transport must opt in with a trusted store; test/adaptor callbacks
  // must not receive credentials discovered implicitly from the real profile.
  /** @type {AccessDescriptorStore} */
  const accessDescriptors = descriptorStore ?? (fetchImpl === nativeFetch ? createAccessDescriptorStore() : { tokens: () => [] });
  const discoveryLogs = fetchImpl === nativeFetch ? logFiles : undefined;
  let currentUrl = parseLocalUrl(explicitBase ? base : resolveDshBase({ env, store: accessDescriptors, logFiles: discoveryLogs }));
  let origin = currentUrl.origin;
  let cookie;
  let loginPromise;
  const maxTokenAttempts = 8;

  const requestOptions = (options) => ({ ...options, signal: AbortSignal.timeout(timeoutMs) });

  /** @param {LoginOptions} [options] */
  async function login({ logsOnly = false } = {}) {
    let descriptorTokens = [];
    try { descriptorTokens = accessDescriptors.tokens(origin); } catch { /* Keep legacy credential sources available. */ }
    const activePort = currentUrl.port || (currentUrl.protocol === 'https:' ? '443' : '80');
    const loggedTokens = tokenCandidatesFromLogs(logFiles, activePort);
    const candidates = logsOnly ? [...descriptorTokens, ...loggedTokens, token] : [token, ...descriptorTokens, ...loggedTokens];
    const attempts = [...new Set(candidates.filter(Boolean))].slice(0, maxTokenAttempts);
    if (!attempts.length) {
      throw new DshError('No encuentro el token de DSH. Abre DSH con el acceso directo del escritorio (o define DSH_WEB_TOKEN).', 'no-token');
    }
    for (const t of attempts) {
      let res;
      try {
        res = await fetchImpl(`${origin}/?token=${encodeURIComponent(t)}`, requestOptions({ redirect: 'manual' }));
      } catch {
        throw new DshError(`DSH no responde en el puerto local configurado.`, 'offline', { unsent: true });
      }
      // The redirect body is never read; release the socket instead of waiting for GC.
      try { await res.body?.cancel?.(); } catch { /* nothing to release */ }
      const set = res.headers?.get?.('set-cookie');
      if (res.status === 303 && set) {
        cookie = set.split(';')[0];
        return;
      }
      // The launcher and /restart can leave more than one startup line across stdout/stderr.
      // Try a bounded set of distinct local tokens only when authentication was rejected.
      if (![401, 403].includes(res.status)) {
        // Something answered, but not with DSH's token exchange: another program on the port, or
        // an incompatible DSH. Saying "token rejected" here sends the person after the wrong cause.
        throw new DshError(`El puerto ${activePort} respondió HTTP ${Number(res.status) || 0} al canjear el token: no parece un DSH compatible. Revisa DSH_WEB_URL o abre DSH con el acceso directo.`, 'login-unexpected');
      }
    }
    throw new DshError('DSH rechazó el token (¿se reinició DSH sin el acceso directo?).', 'bad-token');
  }

  function ensureLogin(options) {
    if (!loginPromise) {
      loginPromise = login(options).finally(() => { loginPromise = undefined; });
    }
    return loginPromise;
  }

  /** @param {AuthenticationOptions} [options] */
  async function authentication({ refresh = false, expectedCookie } = {}) {
    if (refresh && (!expectedCookie || cookie === expectedCookie)) cookie = undefined;
    if (!cookie) await ensureLogin({ logsOnly: refresh });
    return { origin, headers: { cookie } };
  }

  /** Re-descubre el origen local si no se fijó `base` explícito (p. ej. tras reiniciar en otro puerto). */
  function rediscoverOrigin() {
    if (explicitBase) return false;
    let next;
    try { next = resolveDshBase({ env, store: accessDescriptors, logFiles: discoveryLogs }); } catch { return false; }
    if (typeof next !== 'string' || next === '') return false;
    let parsed;
    try { parsed = parseLocalUrl(next); } catch { return false; }
    if (parsed.origin === origin) return false;
    currentUrl = parsed;
    origin = parsed.origin;
    cookie = undefined;
    return true;
  }

  async function call(method, args = {}, options = {}) {
    const delays = READ_ONLY_METHODS.has(method) ? retryDelays : [];
    let rediscoveredInCall = false;
    for (let attempt = 0; ; attempt += 1) {
      try { return await callOnce(method, args, options); }
      catch (error) {
        const repeatable = options.resend !== false || error?.code !== 'offline' || error.unsent;
        if (repeatable && ['offline', 'no-token', 'bad-token'].includes(error?.code) && !rediscoveredInCall && rediscoverOrigin()) {
          rediscoveredInCall = true;
          continue;
        }
        if (error?.code !== 'offline' || attempt >= delays.length) throw error;
        await abortableDelay(delays[attempt], options.signal);
        reconnects += 1;
      }
    }
  }

  /** @param {string} method @param {object} [args] @param {CallOptions} [options] */
  async function callOnce(method, args = {}, { retry = true, signal, rawPayload = false, timeoutMs: ownTimeoutMs } = {}) {
    signal?.throwIfAborted();
    if (!cookie) await waitForSignal(ensureLogin(), signal);
    signal?.throwIfAborted();
    const sentCookie = cookie;
    const deadline = AbortSignal.timeout(ownTimeoutMs ?? timeoutMs);
    let res;
    try {
      res = await fetchImpl(`${origin}/api/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: sentCookie },
        body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload: rawPayload ? args : { args } }),
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (ownTimeoutMs !== undefined && deadline.aborted) throw new DshError(`${method}: DSH no terminó en ${Math.round(ownTimeoutMs / 1000)} s.`, 'timeout');
      throw new DshError(`DSH no responde en el puerto local configurado.`, 'offline', { unsent: error?.cause?.code === 'ECONNREFUSED' });
    }
    signal?.throwIfAborted();
    if (res.status === 401 && retry) {
      if (cookie === sentCookie) cookie = undefined;
      if (!cookie) await waitForSignal(ensureLogin({ logsOnly: true }), signal);
      signal?.throwIfAborted();
      return callOnce(method, args, { retry: false, signal, rawPayload, timeoutMs: ownTimeoutMs });
    }
    const text = await waitForSignal(res.text(), signal);
    signal?.throwIfAborted();
    if (res.status !== 200) throw new DshError(`${method}: HTTP ${res.status} ${safeDetail(text.trim()).slice(0, 300)}`, `http-${res.status}`);
    let body;
    try { body = JSON.parse(text); }
    catch { throw new DshError(`${method}: respuesta JSON inválida.`, 'bad-response'); }
    const result = body?.result;
    if (!result?.ok) {
      const err = result?.error ?? {};
      throw new DshError(`${method}: ${safeDetail(err.message ?? 'error desconocido')}`, err.code);
    }
    return result.value;
  }

  /** Seq actual del registro de la sesión (la API rechaza throughSeq mayores y dice cuál es). */
  /** @param {string} sessionId @param {NativeAddress} [address] @param {AbortSignal} [signal] */
  async function cursor(sessionId, address = { kind: 'session', sessionId }, signal) {
    return readHistoryCursor((method, args) => call(method, args, { signal }), address, { openEnd: 'accept' });
  }

  /** @param {string} sessionId @param {EventsOptions} [options] */
  async function events(sessionId, {
    maxMessages = 200,
    requestId,
    address = { kind: 'session', sessionId },
    signal,
    timeoutMs = DEFAULT_HISTORY_READ_TIMEOUT_MS,
    maxPages = DEFAULT_HISTORY_MAX_PAGES,
  } = {}) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
      throw new RangeError('timeoutMs debe ser un entero entre 1 y 2147483647 ms.');
    }
    if (!Number.isSafeInteger(maxPages) || maxPages < 1) throw new RangeError('maxPages debe ser un entero positivo.');
    const budgetSignal = AbortSignal.timeout(timeoutMs);
    const readSignal = signal ? AbortSignal.any([signal, budgetSignal]) : budgetSignal;
    const throwIfReadExpired = () => {
      if (!readSignal.aborted) return;
      if (signal?.aborted && signal.reason?.name !== 'TimeoutError') throw signal.reason;
      throw new DshError('Se agotó el presupuesto de lectura del historial; no se confirma que la lectura esté completa.', 'history-timeout');
    };
    // Keep one immutable log cut while reading backwards. A long turn can start
    // before the latest page; stopping there loses its prompt correlation.
    try {
      throwIfReadExpired();
      const throughSeq = await cursor(sessionId, address, readSignal);
      const found = new Map();
      let beforeSeq;
      for (let pageNumber = 0; ; pageNumber += 1) {
        throwIfReadExpired();
        if (pageNumber >= maxPages) {
          throw new DshError(`La lectura alcanzó el límite de ${maxPages} páginas; no se confirma que el historial esté completo.`, 'history-page-limit');
        }
        const page = await call('session/page', { request: {
          address, throughSeq, maxMessages,
          ...(beforeSeq === undefined ? {} : { beforeSeq }),
        } }, { signal: readSignal });
        const batch = (page.records ?? []).filter((r) => r?.type === 'event').map((r) => r.event);
        for (const event of batch) found.set(event.seq, event);
        // Keep the requestId early stop: only the turn and newer context are needed.
        if (!page.hasMore || (requestId && batch.some((e) => e.type === 'user/message' && e.data?.source?.rpcId === requestId))) break;
        const oldest = Math.min(...batch.map((e) => e.seq));
        if (!Number.isSafeInteger(oldest) || oldest < 0 || (beforeSeq !== undefined && oldest >= beforeSeq)) {
          throw new DshError('El historial no avanzó; no se puede garantizar una respuesta completa.', 'history-stalled');
        }
        beforeSeq = oldest;
      }
      return [...found.values()].sort((a, b) => a.seq - b.seq);
    } catch (error) {
      if (readSignal.aborted) throwIfReadExpired();
      throw error;
    }
  }

  return {
    call,
    events,
    authentication,
    /** Valores exactos a ocultar en cualquier texto de salida (token explícito y cookie vigente). */
    secrets: () => [token, cookie?.split('=').slice(1).join('=')].filter((value) => typeof value === 'string' && value.length >= 8),
    /** Cuántas veces se reintentó una lectura porque DSH no respondía. */
    reconnects: () => reconnects,
    createWorkspace: (projectPath) => call('workspace/create', { request: { path: projectPath } }),
    /** @param {string} [cwd] @param {string} [agentPreset] @param {CreateSessionOptions} [options] */
    createSession: (cwd, agentPreset, { workspaceId, sessionId } = {}) =>
      call('session/create', { request: { ...(workspaceId ? { workspaceId } : cwd ? { cwd } : {}), ...(sessionId === undefined ? {} : { sessionId }), ...(agentPreset ? { agentPreset } : {}) } }),
    listSessions: (options) => call('session/list', { _request: {} }, options),
    modelCatalog: () => call('models/catalog', {}),
    subagentRoutes: () => call('dsh-subagent-routing/catalog', {}, { rawPayload: true }),
    selectModel: (sessionId, provider, model, reasoningEffort) =>
      call('session/selectModel', { request: { sessionId, provider, model, ...(reasoningEffort ? { reasoningEffort } : {}) } }),
    prompt: (sessionId, text, requestId = randomUUID()) =>
      call('session/prompt', { request: { requestId, sessionId, mode: 'queue', content: [{ type: 'text', text }] } }).then(() => requestId),
    cancel: (sessionId, options) => call('session/cancel', { request: { sessionId } }, options),
    /** Solo lectura: cuentas conectadas y cuenta activa de dsh-codex-subscription. */
    codexSubscriptionStatus: (options) => call('codex-subscription/status', {}, { ...options, rawPayload: true }),
    /** Solo lectura: cuota vigente de todas las cuentas conectadas de dsh-codex-subscription. */
    codexSubscriptionUsageAccounts: ({ force = false } = {}, options) =>
      call('codex-subscription/usage/accounts', { force: force === true }, { ...options, rawPayload: true }),
    /** Escritura acotada: selecciona una cuenta ya guardada en dsh-codex-subscription (nunca borra ni cierra sesión). */
    codexSubscriptionSelectAccount: (id, options) =>
      call('codex-subscription/account/select', { id }, { ...options, rawPayload: true }),
  };
}

/** Interpret the native TurnEndReason union without treating every closer as success. */
/** @param {{ kind?: string, error?: { message?: unknown, code?: unknown }, reason?: { kind?: string, reason?: string } } | undefined} reason @param {TurnOutcomeOptions} [options] */
export function turnOutcome(reason, { assistantSteps } = {}) {
  switch (reason?.kind) {
    case 'completed':
      if (assistantSteps === 0) return { status: 'empty-response', isError: true, cause: 'El turno cerró sin pasos ni respuesta del asistente; resultado no confirmado.' };
      return { status: 'completed', isError: false, cause: 'Turno completado.' };
    case 'error': {
      const message = typeof reason.error?.message === 'string' && reason.error.message.trim() ? reason.error.message : 'Error sin mensaje registrado.';
      const code = typeof reason.error?.code === 'string' && reason.error.code ? ` [${reason.error.code}]` : '';
      return { status: 'error', isError: true, cause: `El turno falló${code}: ${message}` };
    }
    case 'aborted': {
      const cancellation = reason.reason;
      const causes = { user: 'solicitud de la persona', parent: 'cancelación del agente padre', disposed: 'cierre del agente', legacy: 'causa no registrada en el historial importado' };
      const cause = cancellation?.kind === 'hook' ? `hook: ${cancellation.reason}` : causes[cancellation?.kind] ?? 'causa no registrada';
      return { status: 'aborted', isError: true, cause: `El turno fue cancelado (${cause}).` };
    }
    case 'max-tokens': return { status: 'max-tokens', isError: true, cause: 'El turno alcanzó el límite de tokens de salida; no se confirma que la tarea se haya completado.' };
    case 'blocked': return { status: 'blocked', isError: true, cause: 'El turno terminó bloqueado.' };
    case 'interrupted': return { status: 'interrupted', isError: true, cause: 'El historial registra un turno interrumpido; no se confirma que la tarea se haya completado.' };
    default: return { status: 'unknown', isError: true, cause: `Cierre de turno no reconocido (${typeof reason?.kind === 'string' ? reason.kind : 'sin motivo registrado'}); no se confirma que la tarea se haya completado.` };
  }
}

/** Advisory only: a written question can close a model turn without finishing
 * the human task. It is answered by a new message in the same chat, never by
 * inventing a native form eventId. Rhetorical questions remain possible. */
export function questionAtEnd(text) {
  if (typeof text !== 'string' || !/[?？]\s*$/u.test(text)) return undefined;
  const paragraphs = text.trim().split(/\n\s*\n/u);
  return { kind: 'text-question', possible: true, question: paragraphs.at(-1), responseMethod: 'message-in-same-session' };
}

/** Último texto publicado y uso del turno de requestId; un cierre puede registrar un fallo. */
export function turnResult(events, requestId) {
  const start = events.find((e) => e.type === 'user/message' && e.data?.source?.rpcId === requestId);
  if (!start) return undefined;
  const after = events.filter((e) => e.seq > start.seq);
  const end = after.find((e) => e.type === 'turn/end');
  if (!end) return undefined;
  const inTurn = after.filter((e) => e.seq < end.seq);
  const assistant = inTurn.filter((e) => e.type === 'assistant/message');
  const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  for (const e of assistant) {
    for (const k of Object.keys(usage)) {
      const v = e.data?.usage?.[k];
      if (typeof v === 'number') usage[k] += v;
    }
  }
  const last = assistant[assistant.length - 1];
  const text = (last?.data?.message?.content ?? [])
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
    .trim();
  return { text, usage, reason: end.data?.reason, steps: assistant.length, ...turnOutcome(end.data?.reason, { assistantSteps: assistant.length }) };
}

/** Transcripción breve de los últimos mensajes de usuario y asistente. */
const clip = (text, max) => (text.length <= max ? text : `${text.slice(0, max)} […${text.length - max} caracteres más]`);

export function summarizeEvents(events, { maxMessages = 20, maxChars = 1500 } = {}) {
  const lines = [];
  for (const e of events) {
    if (e.type === 'user/message') {
      // DSH inyecta bloques de contexto (hora, etc.) en el mensaje; no son texto del usuario.
      const text = (e.data?.message?.content ?? e.data?.content ?? [])
        .filter?.((b) => b?.type === 'text' && !/^Time sampled while preparing/.test(b.text ?? '')).map((b) => b.text).join('') ?? '';
      if (text.trim()) lines.push(`**Usuario:** ${clip(text.trim(), maxChars)}`);
    } else if (e.type === 'assistant/message') {
      const text = (e.data?.message?.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('');
      if (text.trim()) lines.push(`**Asistente:** ${clip(text.trim(), maxChars)}`);
    }
  }
  const terminalIndex = events.findLastIndex((e) => e.type === 'turn/end');
  const terminal = terminalIndex < 0 ? undefined : events[terminalIndex];
  let priorTerminalIndex = -1;
  for (let index = terminalIndex - 1; index >= 0; index--) {
    if (events[index].type === 'turn/end') { priorTerminalIndex = index; break; }
  }
  const assistantSteps = terminal ? events.slice(priorTerminalIndex + 1, terminalIndex).filter((e) => e.type === 'assistant/message').length : undefined;
  const outcome = terminal ? turnOutcome(terminal.data?.reason, { assistantSteps }) : undefined;
  const recorded = terminal ? `**Último cierre registrado${Number.isInteger(terminal.data?.turn) ? ` (turno ${terminal.data.turn})` : ''}:** ${outcome.cause}` : '';
  return [lines.slice(-maxMessages).join('\n\n'), recorded].filter(Boolean).join('\n\n');
}
