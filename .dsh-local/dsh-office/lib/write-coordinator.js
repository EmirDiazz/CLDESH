// Serialize cooperating DSH writers. This is process-local; external programs and shell commands
// do not acquire these leases. A nested edit within multi_edit inherits its existing file lease.
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

const tails = new Map();
const held = new AsyncLocalStorage();
const cancelled = (signal) => signal?.reason instanceof Error ? signal.reason : Object.assign(new Error('write cancelled'), { name: 'AbortError' });

/** Espera máxima por un archivo que otro escritor tiene tomado. */
export const WRITE_WAIT_MS = 60_000;

/** @param {string[]} files @param {() => any} work @param {{signal?: AbortSignal, waitMs?: number}} [options] */
export async function withFileWrites(files, work, { signal, waitMs = WRITE_WAIT_MS } = {}) {
  if (signal?.aborted) throw cancelled(signal);
  const inherited = held.getStore() ?? new Set();
  const keys = [...new Set(files.map(file => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('write coordination requires absolute paths');
    const key = path.normalize(file);
    return process.platform === 'win32' ? key.toLowerCase() : key;
  }))].sort();
  const needed = keys.filter(key => !inherited.has(key));
  if (!needed.length) return work();
  if (inherited.size) throw new Error('nested writes must use the files already reserved by their parent');
  const before = Promise.all(needed.map(key => tails.get(key))).then(() => undefined);
  let release = () => {};
  /** @type {Promise<void>} */
  const gate = new Promise(resolve => { release = resolve; });
  const tail = before.then(() => gate);
  for (const key of needed) tails.set(key, tail);
  let onAbort;
  const abort = signal && new Promise((_resolve, reject) => {
    onAbort = () => reject(cancelled(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  let waitTimer;
  const run = async () => {
    try {
      const timeout = new Promise((_resolve, reject) => {
        waitTimer = setTimeout(() => reject(new Error(`another writer still holds ${needed.join(', ')} after ${Math.round(waitMs / 1000)} s; read the file again and retry`)), waitMs);
      });
      await Promise.race(abort ? [before, timeout, abort] : [before, timeout]);
      clearTimeout(waitTimer);
      if (signal?.aborted) throw cancelled(signal);
      return await held.run(new Set(keys), work);
    } finally {
      clearTimeout(waitTimer);
      if (onAbort) signal.removeEventListener('abort', onAbort);
      release();
      // Si se canceló en la cola, el turno anterior todavía puede estar escribiendo.
      void tail.then(() => { for (const key of needed) if (tails.get(key) === tail) tails.delete(key); });
    }
  };
  const completion = run();
  // El llamador puede salir antes; sólo `run` libera el cerrojo después de la escritura.
  return abort ? Promise.race([completion, abort]) : completion;
}

/** Mutate a host definition in place, retaining the identity its hooks compare. */
export function coordinateFileTool(def, resolvePath) {
  const original = def.execute;
  def.execute = async function(args, exec) {
    if (typeof args?.file_path !== 'string' || !args.file_path) return original.call(this, args, exec);
    return withFileWrites([resolvePath(args.file_path, exec)], () => original.call(this, args, exec), { signal: exec?.signal });
  };
  return def;
}
