// Relay de OpenCode para el subagente ACP: reenvía el protocolo tal cual y, apenas el cliente crea
// la sesión, fija el modelo indicado con `session/set_config_option`. Existe porque el CLI no acepta
// el modelo por variable de entorno ni por bandera, y el plugin ACP del host no envía esa opción.
// Verificado a mano: con `opencode/big-pickle` la sesión responde por ACP; con el modelo que el
// equipo tiene por defecto (`zenmux/qwen/qwen3.8-max`) el proveedor devuelve `provider.quota`.
//
// Uso: node opencode-free-proxy.js --model opencode/big-pickle [--command <ruta opencode.exe>]
// No lee ni escribe credenciales: la autenticación es la del propio CLI.
import { spawn as nodeSpawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readNdjson } from './pinned-proxy.js';
import { resolveOpencodeCommand } from './sources.js';
import { killTree, redactText, startFailureMessage } from './child-io.js';

const MAX_LINE = 2 * 1024 * 1024;
const MAX_REASON = 300;
/** Plazo para que el CLI confirme el modelo fijado; pasado eso, el prompt retenido se rechaza. */
const HOLD_TIMEOUT_MS = 120_000;
const ENV_ALLOW = ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH', 'OPENCODE_CONFIG', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME'];

export function relayEnv(base = process.env) {
  const env = { NO_COLOR: '1' };
  for (const key of ENV_ALLOW) if (typeof base[key] === 'string') env[key] = base[key];
  return env;
}

/**
 * Sin `--command`, el CLI se busca igual que en el catálogo de orígenes (DSH_OPENCODE_BIN, npm
 * global, PATH). Antes había una ruta fija de este equipo y el paquete exportado no la tenía.
 * El plugin ACP puede pasar un entorno corto: si falta APPDATA, se deduce de la carpeta personal.
 */
export function defaultOpencodeCommand({ env = process.env, resolve = resolveOpencodeCommand } = {}) {
  const appData = env.APPDATA || (process.platform === 'win32' ? join(homedir(), 'AppData', 'Roaming') : undefined);
  return resolve({ env: { ...env, ...(appData ? { APPDATA: appData } : {}) } });
}

const oneLine = (value) => redactText(value).replace(/[\x00-\x1f\x7f]+/gu, ' ').replace(/ {2,}/gu, ' ').trim().slice(0, MAX_REASON);

function parseArgs(argv) {
  const out = { command: '', model: '' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--model') { out.model = String(argv[i + 1] ?? ''); i += 1; }
    else if (argv[i] === '--command') { out.command = String(argv[i + 1] ?? ''); i += 1; }
  }
  return out;
}

/**
 * Estado del relay: el modelo se fija antes de cualquier prompt y un prompt se retiene hasta que el
 * CLI confirma la opción. Si la confirmación falla, el prompt no viaja y el padre recibe el motivo.
 */
export function createRelay({ model }) {
  let sessionId;
  let configRequest;
  let ready = false;
  let failure;
  const held = [];
  const pending = new Map();
  // Un prompt retenido espera una respuesta: si la sesión o el modelo fallan, se le contesta con el
  // motivo en vez de dejar al plugin ACP esperando para siempre.
  const fail = (reason, reply) => {
    failure = reason;
    for (const prompt of held.splice(0)) if (prompt?.id !== undefined) reply(refusal(prompt.id, reason));
  };
  return {
    /**
     * Declara el relay en fallo desde afuera (el CLI murió, o el modelo no se fijó a tiempo) y contesta
     * los prompts retenidos: sin esto el `session/prompt` del host nunca recibe respuesta ni `close` y el
     * subagente queda colgado hasta que la persona lo cancela.
     */
    abort(reason, reply = () => {}) {
      fail(reason, reply);
    },
    /** Mensajes del plugin ACP hacia el CLI. */
    parent(message) {
      if (message?.method === 'session/prompt') {
        if (failure) return { toParent: refusal(message.id, failure) };
        if (!ready) { held.push(message); return {}; }
        return { toChild: message };
      }
      if (message?.id !== undefined && typeof message?.method === 'string') pending.set(message.id, message.method);
      return { toChild: message };
    },
    /**
     * Mensajes del CLI hacia el plugin ACP. `reply` devuelve al padre las respuestas que el relay
     * produce por su cuenta (los prompts retenidos cuando la configuración falla).
     */
    child(message, send, reply = () => {}) {
      const isResponse = message?.id !== undefined && typeof message?.method !== 'string';
      const method = isResponse ? pending.get(message.id) : undefined;
      if (isResponse && method) pending.delete(message.id);
      if (method === 'session/new') {
        if (message.error) {
          const enriched = enrichError(message);
          fail(`OpenCode no pudo crear la sesión: ${oneLine(enriched.error?.message ?? 'error')}`, reply);
          return { toParent: enriched };
        }
        const id = message?.result?.sessionId;
        if (typeof id !== 'string' || id.length === 0) {
          // El motivo tiene que llegar al padre: devolver el mensaje de éxito lo dejaba fallando con su
          // error genérico de protocolo.
          const reason = 'La sesión de OpenCode no trajo identificador.';
          fail(reason, reply);
          return { toParent: refusal(message.id, reason) };
        }
        sessionId = id;
        configRequest = `relay-config-${Date.now()}`;
        send({ jsonrpc: '2.0', id: configRequest, method: 'session/set_config_option', params: { sessionId, configId: 'model', value: model } });
        return { toParent: message };
      }
      if (configRequest !== undefined && message?.id === configRequest) {
        if (message.error) fail(`OpenCode rechazó el modelo ${model}: ${oneLine(enrichError(message).error?.message ?? 'error')}`, reply);
        else {
          ready = true;
          for (const prompt of held.splice(0)) send(prompt);
        }
        return {};
      }
      if (message?.error) return { toParent: enrichError(message) };
      return { toParent: message };
    },
    state: () => ({ sessionId, ready, failure, held: held.length }),
  };
}

/**
 * El CLI explica sus fallos en `error.data.details` (por ejemplo «cline requires re-authentication»).
 * El plugin ACP del host se queda con la categoría y pierde ese texto, así que el relay lo pega al
 * mensaje para que el motivo llegue a la persona. Solo texto, recortado, y nunca credenciales.
 */
export function enrichError(message, max = 300) {
  const error = message?.error;
  if (!error || typeof error !== 'object') return message;
  const details = error.data?.details ?? error.data?.detail ?? error.data?.message;
  if (typeof details !== 'string' || details.trim() === '') return message;
  const clean = redactText(details).replace(/[\x00-\x1f\x7f]+/gu, ' ').trim().slice(0, max);
  const base = String(error.message ?? 'error');
  // El detalle original también viaja en `data`: se reemplaza por la versión filtrada.
  const key = error.data?.details !== undefined ? 'details' : error.data?.detail !== undefined ? 'detail' : 'message';
  const data = { ...error.data, [key]: clean };
  if (base.includes(clean)) return { ...message, error: { ...error, data } };
  return { ...message, error: { ...error, message: `${base}: ${clean}`, data } };
}

function refusal(id, reason) {
  return { jsonrpc: '2.0', id: typeof id === 'number' || typeof id === 'string' ? id : 0, error: { code: -32002, message: reason } };
}

export async function runOpencodeFreeProxy({ argv = process.argv.slice(2), input = process.stdin, output = process.stdout, spawn = nodeSpawn, env = process.env } = {}) {
  const parsed = parseArgs(argv);
  const { model } = parsed;
  if (!model) throw new Error('el relay necesita --model con el identificador exacto');
  const command = parsed.command || defaultOpencodeCommand({ env });
  if (!command) throw new Error('no encontré el CLI de OpenCode: instálalo, define DSH_OPENCODE_BIN o pasa --command <ruta de opencode.exe>');
  const relay = createRelay({ model });
  let child;
  try {
    child = spawn(command, ['acp'], { cwd: process.cwd(), env: relayEnv(env), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (error) {
    throw new Error(startFailureMessage('el CLI de OpenCode', error));
  }
  let closed = false;
  let bad = false;
  let stopping = false;
  let killTimer;
  let teardownTimer;
  let holdTimer;
  const { promise: done, resolve: resolveDone } = Promise.withResolvers();
  const send = (value) => { if (!stopping) { try { child.stdin.write(`${JSON.stringify(value)}\n`); } catch { stop(true); } } };
  const write = (value) => { if (value && !stopping) { try { output.write(`${JSON.stringify(value)}\n`); } catch { /* el padre cerró */ } } };
  const stop = (failed) => {
    bad ||= failed;
    // Con el hijo ya cerrado no queda nada que terminar: programar el cierre mataría después un pid
    // que puede pertenecer a otro proceso.
    if (stopping || closed) return;
    stopping = true;
    try { child.stdin.end(); } catch { /* sigue */ }
    // El temporizador se guarda para cancelarlo cuando el hijo cierre solo: si no, 800 ms después se
    // mataba un árbol ya cerrado (y el pid, reciclado, podía ser de otro proceso).
    killTimer = setTimeout(() => { killTimer = undefined; killTree(child).catch(() => { /* ya cerró */ }); }, 800);
    // Un CLI que ignora EOF y un `taskkill` bloqueado (EPERM está documentado en `killTree`) dejaban el
    // relay vivo para siempre; el host mataba solo el relay y el hijo quedaba huérfano.
    teardownTimer = setTimeout(() => { bad = true; resolveDone(); }, 4000);
  };
  /**
   * Suelta los plazos que ya no tienen a quién servir. El del prompt retenido dura 120 s y sobrevivía
   * al cierre del hijo: mantenía vivo el proceso y podía disparar sobre un relay ya entregado.
   */
  const clearHoldTimer = () => {
    if (holdTimer !== undefined) { clearTimeout(holdTimer); holdTimer = undefined; }
  };
  const clearTimers = () => {
    clearHoldTimer();
    if (teardownTimer) { clearTimeout(teardownTimer); teardownTimer = undefined; }
    if (closed && killTimer) { clearTimeout(killTimer); killTimer = undefined; }
  };
  let startError;
  child.on('error', (error) => {
    closed = true;
    bad = true;
    clearTimers();
    startError = startFailureMessage('el CLI de OpenCode', error);
    resolveDone();
  });
  child.once('close', (code) => {
    closed = true;
    clearTimers();
    // Un CLI que muere sin completar el handshake deja al host esperando para siempre: su
    // `session/prompt` no recibe respuesta ni `close` y el subagente queda colgado hasta que la persona
    // lo cancela. Solo es fallo si quedaba un prompt retenido (o el hijo salió con error): cerrar sin
    // nada en cola es un final normal.
    const state = relay.state();
    const exitedBadly = typeof code === 'number' && code !== 0;
    if (exitedBadly || (!state.ready && state.held > 0)) {
      bad = true;
      relay.abort(state.failure ?? `el CLI de OpenCode terminó antes de estar listo (código ${code ?? 'desconocido'})`, write);
      try { input.pause?.(); } catch { /* sin stdin */ }
    }
    resolveDone();
  });
  child.stderr.on('data', () => { /* el error del CLI viaja por JSON-RPC, no por stderr */ });
  child.stderr.on('error', () => { /* ignora */ });
  child.stdin.on('error', () => stop(true));
  // EPIPE asíncrono del padre: sin oyente es una excepción no capturada y el relay moría sin `stop()`.
  const onOutputError = () => stop(true);
  output.on?.('error', onOutputError);
  readNdjson(input, (message) => {
    const decision = relay.parent(message);
    if (decision.toParent) write(decision.toParent);
    if (decision.toChild) send(decision.toChild);
    // Prompt retenido esperando que el modelo quede fijado: si el CLI no contesta nunca, el prompt no
    // viaja, no hay rechazo y el relay no sale. El plazo convierte ese cuelgue en un error con motivo.
    if (holdTimer === undefined && relay.state().held > 0) {
      holdTimer = setTimeout(() => {
        holdTimer = undefined;
        const reason = 'OpenCode no confirmó el modelo fijado a tiempo: no se envió el prompt.';
        relay.abort(reason, write);
        stop(true);
      }, HOLD_TIMEOUT_MS);
    } else if (relay.state().held === 0) clearHoldTimer();
  }, () => stop(false));
  readNdjson(child.stdout, (message) => {
    const decision = relay.child(message, send, write);
    if (relay.state().held === 0) clearHoldTimer();
    if (decision.toParent) write(decision.toParent);
  }, () => stop(true));
  input.once('end', () => stop(false));
  // Sin guardarlos no se pueden soltar: once() solo se quita cuando la señal llega, así que cada
  // ejecución dejaba dos oyentes en `process` y a la undécima avisaba de fuga de memoria.
  const onSignal = () => stop(false);
  process.once('SIGTERM', onSignal);
  process.once('SIGINT', onSignal);
  try {
    await done;
    if (!closed && !stopping) stop(false);
    if (bad) throw new Error(startError ?? 'el relay de OpenCode falló');
    return relay.state();
  } finally {
    process.removeListener('SIGTERM', onSignal);
    process.removeListener('SIGINT', onSignal);
    output.removeListener?.('error', onOutputError);
    // `done` ya se resolvió: el plazo de desarme no tiene a quién avisar. `killTimer` sí sigue en pie
    // mientras el hijo no haya cerrado, porque es el que termina su árbol.
    clearTimers();
  }
}

// pathToFileURL codifica espacios y acentos igual que import.meta.url; armar la URL a mano no.
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  runOpencodeFreeProxy().catch((error) => {
    process.stderr.write(`${redactText(error?.message ?? error)}\n`);
    process.exitCode = 1;
  });
}

export { MAX_LINE };
