// Carpeta temporal del paquete. Las CLI la reciben como TEMP/TMP (`craftEnv` en install.js): en este
// equipo el motor recibe «Acceso denegado (os error 5)» al crear archivos dentro de `%TEMP%` aunque el
// proceso de Node sí pueda.
import nodeFs from 'node:fs';
import path from 'node:path';

/** `<perfil>/.dsh-local/tmp-office`: raíz de los temporales del paquete y TEMP de los motores. */
export const FALLBACK_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '.dsh-local', 'tmp-office');
/** Prefijo de lo nuestro. El motor usa esta misma raíz como TEMP y sus archivos no se tocan. */
export const TEMP_PREFIX = 'dsh-office-';
/** Antigüedad desde la que una carpeta propia es resto de una corrida interrumpida: ninguna dura un día. */
export const STALE_TEMP_MS = 24 * 60 * 60 * 1000;
// En Windows el motor puede tener el archivo tomado un momento más: `rm` reintenta EPERM/EBUSY/ENOTEMPTY.
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 4, retryDelay: 50 };
const sweptRoots = new Set();

/**
 * Quita un temporal (una carpeta de `officeTempDir` o el archivo de staging de un guardado) y devuelve
 * el motivo si no pudo. Nunca lanza: corre en un `finally`, y un fallo de limpieza no debe reemplazar el
 * error original de la operación ni convertir una lectura correcta en un fallo. Lo que quede se barre
 * en la próxima corrida con `pruneStaleTempDirs`.
 * @param {string} target
 * @param {{ fs?: typeof nodeFs }} [options]
 * @returns {Promise<Error|undefined>}
 */
export async function removeTemp(target, { fs = nodeFs } = {}) {
  try {
    await fs.promises.rm(target, RM_OPTIONS);
    return undefined;
  } catch (error) {
    return error;
  }
}

/**
 * Borra las carpetas propias que dejó una corrida interrumpida y devuelve sus rutas. Solo mira el
 * prefijo propio: la raíz es también el TEMP de los motores y sus archivos no son nuestros.
 * @param {{ root?: string, olderThanMs?: number, now?: () => number }} [options]
 * @returns {string[]}
 */
export function pruneStaleTempDirs({ root = FALLBACK_ROOT, olderThanMs = STALE_TEMP_MS, now = Date.now } = {}) {
  let names;
  try { names = nodeFs.readdirSync(root); } catch { return []; }
  const limit = now() - olderThanMs;
  const removed = [];
  for (const name of names) {
    if (!name.startsWith(TEMP_PREFIX)) continue;
    const dir = path.join(root, name);
    try {
      const info = nodeFs.lstatSync(dir);
      if (!info.isDirectory() || info.mtimeMs >= limit) continue;
      nodeFs.rmSync(dir, RM_OPTIONS);
      removed.push(dir);
    } catch { /* en uso o sin permiso: se reintenta en la próxima corrida */ }
  }
  return removed;
}

/** Crea una carpeta temporal única del paquete y devuelve su ruta real. */
export async function officeTempDir(prefix = TEMP_PREFIX, { root = FALLBACK_ROOT } = {}) {
  nodeFs.mkdirSync(root, { recursive: true });
  // Una vez por raíz y proceso: el primer uso después de un cierre brusco barre lo que dejó aquel.
  if (!sweptRoots.has(root)) { sweptRoots.add(root); pruneStaleTempDirs({ root }); }
  return nodeFs.promises.mkdtemp(path.join(root, prefix));
}

/** Raíz de respaldo, creada y devuelta de forma síncrona (para variables de entorno de un hijo). */
export function fallbackRootSync() {
  nodeFs.mkdirSync(FALLBACK_ROOT, { recursive: true });
  return FALLBACK_ROOT;
}
