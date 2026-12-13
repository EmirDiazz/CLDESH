// Escritura del registro de sesión `plugin:claude-ui/loop`: cada transición de /loop deja un evento
// que sobrevive a recargar, bifurcar y retomar. Es la única fuente de la proyección `loop` (la línea de
// estado), porque el estado del loop vive en memoria del host y la fila del comando se pliega o se va
// con el scroll.
//
// Se usa `appendPluginRecord` del host, no `session.append`: el registro queda marcado `ignorable`, el
// modelo no lo ve, un lector que no conoce el tipo lo conserva y lo saltea, y una migración de formato
// puede perderlo sin cambiar cómo se lee el resto del log. Con `append` el tipo no existe y el host lo
// rechaza.
//
// El módulo se carga con `import()` dinámico para no atar el arranque del plugin a un paquete del host
// que el perfil viejo puede no tener; además `import()` devuelve la MISMA instancia de módulo que cargó
// el host, que es lo que hace válido escribir sobre una sesión viva (su tabla de adjuntos es privada del
// módulo).
import { LOOP_RECORD_TYPE } from './loop.js';

/** Tope de transiciones esperando la carga del módulo: un loop no genera más que unas pocas por turno. */
const QUEUE_MAX = 64;

let loader;
let api;
let ready = false;
const pending = [];

function emit(entry) {
  const append = api?.appendPluginRecord;
  if (typeof append !== 'function') return false;
  try {
    append(entry.session, LOOP_RECORD_TYPE, entry.payload);
    return true;
  } catch {
    // Sesión cerrada, log de solo lectura o reentrada durante otra publicación: se pierde el registro,
    // nunca la interfaz.
    return false;
  }
}

/** Vacía la cola en orden: dos transiciones seguidas no pueden llegar invertidas al log. */
function flush() {
  while (pending.length > 0) {
    const entry = pending.shift();
    if (entry?.session) emit(entry);
  }
}

function load() {
  if (loader === undefined) {
    loader = import('@deepseek-ai/dsh-session').then(
      (module) => { api = module; ready = true; flush(); return module; },
      () => { ready = true; pending.length = 0; return undefined; },
    );
  }
  return loader;
}

/**
 * Precalienta el módulo del host: tras esto, la primera transición suele escribir sin esperar.
 * @returns {Promise<unknown>}
 */
export function warmLoopRecordApi() {
  return load();
}

/**
 * Escribe una transición del loop en el log de la sesión. No lanza nunca: se puede llamar desde el
 * temporizador del loop y desde un comando.
 * @param {object|undefined} session sesión del agente del loop.
 * @param {object} payload resultado de `loopTransitionPayload`.
 * @returns {boolean} true si el registro entró en el log en este mismo tick.
 */
export function appendLoopRecord(session, payload) {
  if (!session || payload === undefined || payload === null) return false;
  if (ready) return emit({ session, payload });
  if (pending.length >= QUEUE_MAX) pending.shift();
  pending.push({ session, payload });
  void load();
  return false;
}

/** Solo para pruebas: vuelve al estado inicial (sin módulo cargado y sin cola). */
export function resetLoopRecordApi() {
  loader = undefined;
  api = undefined;
  ready = false;
  pending.length = 0;
}
