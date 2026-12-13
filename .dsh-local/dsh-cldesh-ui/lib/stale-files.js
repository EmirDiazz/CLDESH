// Archivos que cambiaron en disco desde que el agente los leyó o escribió. La política de observación del host
// (dsh-fs-observation-policy) recién lo nota al editar: el `edit` falla y el agente ya razonó sobre un contenido
// viejo. Con varios agentes y subagentes en el mismo árbol pasa seguido. Cada lectura o escritura de un agente
// emite `fs/observed` con la ruta real (targetKey); al empezar su paso siguiente se le avisa qué cambió otro
// (otro agente, la persona, un proceso o un /undo) desde entonces.
import fs from 'node:fs';
import path from 'node:path';

export const STALE_FILES_PLUGIN = 'archivos-cambiados';
/** Archivos recordados por sesión (los más recientes). */
export const STALE_FILES_TRACKED = 300;
/** Rutas nombradas en un aviso. */
export const STALE_FILES_LISTED = 8;

/**
 * Ruta relativa al espacio de trabajo cuando el archivo está adentro. En vivo el host daba la ruta absoluta
 * («C:\Users\…\resumencito\prueba.txt»): más larga y más tokens en cada aviso.
 */
function shorten(display, cwd) {
  if (typeof cwd !== 'string' || cwd === '' || !path.isAbsolute(display)) return display;
  const relative = path.relative(cwd, display);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : display;
}

/** Huella barata del archivo (tamaño y fecha); null si no existe o no es un archivo. */
function fingerprint(file, statSync) {
  try {
    const info = statSync(file);
    return info.isFile() ? `${info.size}:${info.mtimeMs}` : null;
  } catch {
    return null;
  }
}

/**
 * @param {{ statSync?: (file: string) => { isFile(): boolean, size: number, mtimeMs: number } }} [options]
 */
export function createStaleFileTracker({ statSync = fs.statSync } = {}) {
  /** @type {WeakMap<object, Map<string, { display: string, print: string | null }>>} */
  const bySession = new WeakMap();
  return {
    /** Oyente de `fs/observed`: síncrono y barato (un stat), como pide el host. */
    observe(target, observation, actor) {
      const session = actor?.agent?.session;
      const file = target?.targetKey;
      if (!session || typeof file !== 'string' || file === '') return;
      let files = bySession.get(session);
      if (!files) bySession.set(session, files = new Map());
      files.delete(file);
      files.set(file, { display: String(target.displayPath || file), print: observation?.kind === 'absent' ? null : fingerprint(file, statSync) });
      if (files.size > STALE_FILES_TRACKED) files.delete(files.keys().next().value);
    },
    /** Rutas que cambiaron desde la última observación (relativas a `cwd` si están adentro); una vez por cambio. */
    changed(session, cwd) {
      const files = session ? bySession.get(session) : undefined;
      if (!files) return [];
      const out = [];
      for (const [file, entry] of files) {
        const now = fingerprint(file, statSync);
        if (now === entry.print) continue;
        out.push(shorten(entry.display, cwd) + (now === null ? ' (deleted)' : entry.print === null ? ' (created)' : ''));
        entry.print = now;
      }
      return out;
    },
  };
}

/** Aviso para el agente, o undefined si no cambió nada. */
export function staleFilesNote(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return undefined;
  const shown = paths.slice(0, STALE_FILES_LISTED).join(', ') + (paths.length > STALE_FILES_LISTED ? ` and ${paths.length - STALE_FILES_LISTED} more` : '');
  return `Files changed on disk since you last read or wrote them (another agent, the user or a process changed them): ${shown}. `
    + 'Read them again before editing them or relying on what you read; an edit based on the old content is rejected.';
}
