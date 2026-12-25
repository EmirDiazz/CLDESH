// Confinamiento de rutas al workspace del chat. GridCraft 0.11.1 no trae --automation-*-root, así que
// esto es su única frontera; para WordCraft y DeckCraft es una segunda capa sobre la suya.
import nodeFs from 'node:fs';
import path from 'node:path';

const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Forma comparable: en Windows sin distinguir mayúsculas. */
function comparable(value) {
  const normalized = path.normalize(value);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * Resuelve `requested` contra `root` y exige que el destino real (siguiendo enlaces y junctions de
 * la parte que ya existe) quede dentro de `root`.
 * @returns {string} ruta absoluta normalizada
 */
export function confine(root, requested, { fs = nodeFs } = {}) {
  if (typeof requested !== 'string' || !requested.trim()) throw new Error('empty path');
  if (requested.includes('\0')) throw new Error(`invalid path: ${JSON.stringify(requested)}`);
  if (!path.isAbsolute(root)) throw new Error('workspace root must be absolute');
  const absolute = path.resolve(root, requested);
  for (const part of absolute.split(/[\\/]+/)) {
    // Win32 descarta los puntos y espacios finales: `CON ` abre la consola aunque no coincida tal cual.
    if (DEVICE.test(part) || DEVICE.test(part.replace(/[. ]+$/u, ''))) throw new Error(`device names are not files: ${requested}`);
  }
  // `informe.docx:oculto` es un flujo alternativo de NTFS: el motor escribe datos que ningún listado muestra.
  if (process.platform === 'win32' && absolute.slice(path.parse(absolute).root.length).includes(':')) {
    throw new Error(`":" is not allowed in a file name (NTFS alternate data stream): ${requested}`);
  }
  const realRoot = fs.realpathSync.native(root);
  // El tramo que ya existe se resuelve con sus enlaces; lo que falta se agrega como nombres planos.
  let existing = absolute;
  const missing = [];
  for (;;) {
    let info;
    try {
      info = fs.lstatSync(existing);
    } catch (error) {
      const parent = path.dirname(existing);
      if ((error?.code === 'ENOENT' || error?.code === 'ENOTDIR') && parent !== existing) {
        missing.unshift(path.basename(existing));
        existing = parent;
        continue;
      }
      throw new Error(`cannot resolve ${requested}: ${error.message}`, { cause: error });
    }
    // lstat ve el enlace aunque su destino no exista; existsSync devolvía false y lo trataba como
    // nombre nuevo. Un enlace colgante se rechaza en vez de dejar que el motor cree el destino afuera.
    if (info.isSymbolicLink()) {
      try { fs.statSync(existing); } catch (error) { throw new Error(`path uses a dangling link or junction: ${requested}`, { cause: error }); }
    }
    break;
  }
  let real;
  try { real = fs.realpathSync.native(existing); } catch (error) { throw new Error(`cannot resolve ${requested}: ${error.message}`, { cause: error }); }
  const final = path.join(real, ...missing);
  if (!inside(comparable(final), comparable(realRoot))) {
    throw new Error(`path outside the workspace (${root}): ${requested}`);
  }
  return absolute;
}
