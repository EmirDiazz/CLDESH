// «file changed since it was read» sin que el contenido cambie: el primer comando sandboxeado de un espacio
// de trabajo le pone su permiso (ACL) y NTFS cambia la fecha de cambio de metadatos (ctime) de todos sus
// archivos, que es parte de la versión del host (`dev:ino:size:mtimeNs:ctimeNs`). Si solo cambió esa fecha
// y los bytes son los mismos que se observaron, la guarda de edit/write/apply_patch usa la versión actual.
// Cualquier cambio de contenido, tamaño, mtime o archivo se sigue rechazando.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Más grande que esto no se resume: queda como antes (hay que releer). */
export const MAX_HASHED_BYTES = 4 * 1024 * 1024;
const INTENTS = ['fs/edit-intent', 'fs/write-intent', 'fs/delete-intent'];

const fields = (version) => (typeof version === 'string' ? version.split(':') : []);

/** ¿Las dos versiones del `fs` local difieren solo en la fecha de cambio de metadatos? */
export function onlyChangeTimeDiffers(a, b) {
  const x = fields(a);
  const y = fields(b);
  return x.length === 5 && y.length === 5 && x[4] !== y[4] && x.slice(0, 4).every((value, i) => value === y[i]);
}

/** Resumen de los bytes del archivo, o undefined si no se puede o es demasiado grande. */
export function contentDigest(file, version) {
  const size = Number(fields(version)[2]);
  if (!Number.isSafeInteger(size) || size > MAX_HASHED_BYTES || !path.isAbsolute(file)) return undefined;
  try {
    return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return undefined;
  }
}

/**
 * Recuerda, por chat y archivo, el contenido de cada observación y lo usa cuando la versión cambió solo
 * en los metadatos. Escucha los mismos eventos que la política de observación del host, por delante.
 * @param {any} ctx contexto con `fs` y los eventos `fs/*`.
 */
export function trackObservedContent(ctx, { digest = contentDigest } = {}) {
  /** @type {WeakMap<object, Map<string, { version: string, digest: string }>>} */
  const sessions = new WeakMap();

  ctx.on('fs/observed', (target, observation, actor) => {
    const session = actor?.agent?.session;
    // Un host de ejecución remoto tiene sus propios archivos: nada que resumir acá.
    if (!session || actor.host !== undefined) return;
    let records = sessions.get(session);
    const hash = observation?.kind === 'present' ? digest(String(target.targetKey), observation.version) : undefined;
    if (hash === undefined) {
      records?.delete(target.targetKey);
      return;
    }
    if (!records) sessions.set(session, records = new Map());
    records.set(target.targetKey, { version: observation.version, digest: hash });
  });

  async function refreshed(target, actor, version) {
    const session = actor?.agent?.session;
    const record = session ? sessions.get(session)?.get(target.targetKey) : undefined;
    if (!record || record.version !== version || actor.host !== undefined) return version;
    const info = await ctx.fs.stat(target, actor.signal);
    if (info === undefined || !onlyChangeTimeDiffers(version, info.version)) return version;
    return digest(String(target.targetKey), info.version) === record.digest ? info.version : version;
  }

  async function guard(target, actor, next) {
    const intent = await next();
    if (intent?.version === undefined) return intent;
    try {
      const version = await refreshed(target, actor, intent.version);
      return version === intent.version ? intent : { ...intent, version };
    } catch {
      return intent;
    }
  }
  for (const event of INTENTS) ctx.on(event, guard, { prepend: true });
}
