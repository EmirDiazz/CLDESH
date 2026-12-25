// Registro de sesión `plugin:claude-ui/loop`: única fuente de la proyección `loop`, sobrevive a recargar y bifurcar.
//
// `appendPluginRecord` y no `session.append` (rechaza el tipo): queda `ignorable`, el modelo no lo ve y otros
// lectores o migraciones pueden saltearlo.
//
// `import()` dinámico: un perfil viejo puede no tener el paquete, y devuelve la MISMA instancia que cargó el host
// (su tabla de adjuntos es privada del módulo, requisito para escribir sobre una sesión viva).
//
// Host 0.3: `appendPluginRecord` y `Session` viven en `dsh-session-store`; en 0.2, en `dsh-session`. Se prueban los dos.
import { LOOP_RECORD_TYPE } from './loop.js';

/** Paquetes del host que pueden exportar `appendPluginRecord`: primero el de 0.3, después el de 0.2. */
const HOST_API_MODULES = ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session'];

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

async function importHostApi() {
  for (const id of HOST_API_MODULES) {
    try {
      const module = await import(id);
      if (typeof module.appendPluginRecord === 'function') return module;
    } catch {
      // Este host no tiene el paquete: se prueba el siguiente.
    }
  }
  return undefined;
}

function load() {
  if (loader === undefined) {
    loader = importHostApi().then(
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
