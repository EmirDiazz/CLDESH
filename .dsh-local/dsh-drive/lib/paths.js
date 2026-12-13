// Confinamiento de rutas a las raíces de Google Drive (o a la carpeta del chat, para drive_copy).
// Reglas: ruta absoluta, sin `..`, sin flujos alternativos de NTFS (`a:b`), sin nombres de dispositivo,
// sin prefijos `\\?\` ni `\\.\`, y el destino REAL (siguiendo enlaces y junctions de la parte que existe)
// tiene que quedar dentro de la raíz real. Lo que falta del camino se agrega como nombres planos.
import nodeFs from 'node:fs';
import path from 'node:path';

const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/iu;
/** Carpetas del sistema que nunca se listan ni se leen. */
export const BLOCKED_NAMES = new Set(['$recycle.bin', 'system volume information']);

export class DrivePathError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DrivePathError';
  }
}

/** Forma comparable: en Windows sin distinguir mayúsculas y sin barra final (salvo la raíz). */
export function comparable(value) {
  let normalized = path.normalize(value);
  const root = path.parse(normalized).root;
  while (normalized.length > root.length && /[\\/]$/u.test(normalized)) normalized = normalized.slice(0, -1);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export function isInside(child, parent) {
  const rel = path.relative(comparable(parent), comparable(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Revisa el texto de la ruta sin tocar el disco.
 * @returns {string} ruta absoluta normalizada
 */
export function checkSyntax(requested) {
  if (typeof requested !== 'string' || !requested.trim()) throw new DrivePathError('path is empty');
  const raw = requested.trim();
  if (raw.includes('\0')) throw new DrivePathError(`invalid path: ${JSON.stringify(raw)}`);
  if (/^[\\/]{2}[?.][\\/]/u.test(raw)) throw new DrivePathError(`device and \\\\?\\ paths are not allowed: ${raw}`);
  // `G:` a secas es «el directorio actual de G», no la raíz: se pide `G:\`.
  const withRoot = /^[a-z]:$/iu.test(raw) ? `${raw}\\` : raw;
  if (!path.isAbsolute(withRoot) || (process.platform === 'win32' && !/^([a-z]:[\\/]|[\\/]{2}[^\\/])/iu.test(withRoot))) {
    throw new DrivePathError(`use an absolute path inside a Drive root (for example G:\\Mi unidad\\...): ${raw}`);
  }
  const segments = withRoot.split(/[\\/]+/u);
  if (segments.some((part) => part === '..')) throw new DrivePathError(`".." is not allowed: ${raw}`);
  const absolute = path.resolve(withRoot);
  const rest = absolute.slice(path.parse(absolute).root.length);
  if (process.platform === 'win32' && rest.includes(':')) {
    throw new DrivePathError(`":" is not allowed in a name (NTFS alternate data stream): ${raw}`);
  }
  for (const part of rest ? rest.split(/[\\/]+/u) : []) {
    // Windows ignora puntos y espacios al final del nombre: `NUL.`, `NUL ` y `NUL...` son el mismo
    // dispositivo, y `$RECYCLE.BIN.` la misma carpeta. Se comparan ya sin esa cola, y un tramo que sólo
    // tenía puntos o espacios queda vacío: se rechaza en vez de pasar como nombre normal.
    const name = part.replace(/[. ]+$/u, '');
    if (name === '') throw new DrivePathError(`a name cannot be only dots or spaces: ${raw}`);
    if (DEVICE.test(name)) throw new DrivePathError(`device names are not files: ${raw}`);
    if (BLOCKED_NAMES.has(name.toLowerCase())) throw new DrivePathError(`system folder not allowed: ${name}`);
  }
  return absolute;
}

/**
 * Resuelve `requested` dentro de alguna de `roots` ({ path }).
 * @returns {{ root: object, absolute: string, real: string, exists: boolean }}
 */
export function confine(roots, requested, { fs = nodeFs } = {}) {
  const absolute = checkSyntax(requested);
  const candidates = (roots ?? []).filter((root) => isInside(absolute, root.path));
  if (!candidates.length) {
    const list = (roots ?? []).map((root) => root.path).join(', ') || 'none detected';
    throw new DrivePathError(`path is outside the Google Drive roots (${list}): ${absolute}`);
  }
  // La raíz más específica primero (una raíz configurada dentro de una unidad).
  candidates.sort((a, b) => comparable(b.path).length - comparable(a.path).length);
  let existing = absolute;
  const missing = [];
  while (true) {
    let lst;
    try { lst = typeof fs.lstatSync === 'function' ? fs.lstatSync(existing) : undefined; } catch { lst = undefined; }
    if (lst) {
      if (lst.isSymbolicLink() && !fs.existsSync(existing)) {
        throw new DrivePathError(`path uses a dangling link or junction: ${absolute}`);
      }
      break;
    }
    if (typeof fs.lstatSync !== 'function' && fs.existsSync(existing)) break;
    const parent = path.dirname(existing);
    if (parent === existing) break;
    missing.unshift(path.basename(existing));
    existing = parent;
  }
  let realExisting;
  try { realExisting = fs.realpathSync.native(existing); } catch (error) { throw new DrivePathError(`cannot resolve ${absolute}: ${error.message}`); }
  const real = missing.length ? path.join(realExisting, ...missing) : realExisting;
  for (const root of candidates) {
    let realRoot;
    try { realRoot = fs.realpathSync.native(root.path); } catch { continue; }
    if (isInside(real, realRoot)) return { root, absolute, real, exists: missing.length === 0 };
  }
  throw new DrivePathError(`path leaves the Drive root through a link or junction: ${absolute}`);
}
