import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Marca durable del vigía de inactividad (E07), FUERA del log de la sesión: un tipo de evento
// desconocido en la sesión impide reabrirla. En 0.2.1 el corte del vigía deja en el historial del hijo
// solo `turn/end aborted/parent`, igual que cuando la persona detiene el chat padre; esta marca es la
// única evidencia que los distingue tras reiniciar el host. Es opcional: si el disco falla, el corte
// sigue igual y solo se pierde la posibilidad de reintentar después de un reinicio.

export const INACTIVITY_MARK_REASON = 'INACTIVITY_TIMEOUT';
export const DEFAULT_MAX_MARKS = 200;
export const DEFAULT_MARK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** @param {string} [home] */
export function defaultInactivityMarksFile(home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')) {
  return path.join(home, 'subagent-routing', 'inactivity-marks.json');
}

/** @param {any} value @returns {value is {childId: string, parentId: string, rootId: string, at: number, seq?: number, reason: string}} */
function validMark(value) {
  return Boolean(value && typeof value === 'object'
    && typeof value.childId === 'string' && value.childId
    && typeof value.parentId === 'string' && value.parentId
    && typeof value.rootId === 'string' && value.rootId
    && Number.isFinite(value.at)
    && (value.seq === undefined || Number.isFinite(value.seq))
    && value.reason === INACTIVITY_MARK_REASON);
}

/**
 * @param {{ file?: string, maxEntries?: number, ttlMs?: number, now?: () => number, warn?: (message: string) => void, fsImpl?: typeof fs }} [options]
 */
export function createInactivityMarkStore({
  file = defaultInactivityMarksFile(),
  maxEntries = DEFAULT_MAX_MARKS,
  ttlMs = DEFAULT_MARK_TTL_MS,
  now = Date.now,
  warn = message => console.warn(message),
  fsImpl = fs,
} = {}) {
  /** Datos ausentes, dañados o vencidos se ignoran sin romper. */
  function load() {
    let raw;
    try { raw = fsImpl.readFileSync(file, 'utf8'); } catch { return []; }
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return []; }
    const list = Array.isArray(parsed?.marks) ? parsed.marks : [];
    const limit = now() - ttlMs;
    return list.filter(validMark).filter(mark => mark.at >= limit);
  }

  /** @param {any[]} marks */
  function save(marks) {
    const kept = marks.toSorted((a, b) => a.at - b.at).slice(-maxEntries);
    fsImpl.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      fsImpl.writeFileSync(tmp, JSON.stringify({ version: 1, marks: kept }), 'utf8');
      fsImpl.renameSync(tmp, file);
    } catch (error) {
      try { fsImpl.rmSync(tmp, { force: true }); } catch { /* ignore */ }
      throw error;
    }
  }

  return {
    file,
    /**
     * Registra el corte. Nunca lanza: devuelve false y avisa si no pudo escribir.
     * @param {{ childId: string, parentId: string, rootId?: string, seq?: number, at?: number }} input
     */
    record({ childId, parentId, rootId, seq, at = now() }) {
      const mark = { childId, parentId, rootId: rootId || parentId, at, ...(Number.isFinite(seq) ? { seq } : {}), reason: INACTIVITY_MARK_REASON };
      if (!validMark(mark)) return false;
      try {
        save([...load().filter(entry => entry.childId !== childId), mark]);
        return true;
      } catch (error) {
        try { warn(`[dsh-subagent-routing] no se pudo guardar la marca de inactividad de ${childId}: ${/** @type {any} */ (error)?.message ?? error}`); } catch { /* ignore */ }
        return false;
      }
    },
    /** @param {string} childId @param {string} [parentId] */
    find(childId, parentId) {
      return load().find(mark => mark.childId === childId && (parentId === undefined || mark.parentId === parentId));
    },
    /** @param {string} childId @returns {boolean} */
    consume(childId) {
      try {
        const marks = load();
        const rest = marks.filter(mark => mark.childId !== childId);
        if (rest.length === marks.length) return false;
        save(rest);
        return true;
      } catch (error) {
        try { warn(`[dsh-subagent-routing] no se pudo consumir la marca de inactividad de ${childId}: ${/** @type {any} */ (error)?.message ?? error}`); } catch { /* ignore */ }
        return false;
      }
    },
    list: load,
  };
}
