// Detección de las unidades de Google Drive para escritorio. Nunca se fijan letras: se recorre C..Z y una
// unidad cuenta como Drive si su etiqueta de volumen coincide (Drive pone «<cuenta> - Google Drive», a veces
// recortada como «<cuenta> - Goo...») o si en su raíz hay `Mi unidad` / `My Drive`. Las raíces de los
// ajustes (`roots`) se suman a las detectadas. Solo se miran nombres de la raíz, nunca contenidos.
import { execFile as nodeExecFile } from 'node:child_process';
import nodeFs from 'node:fs';
import path from 'node:path';

export const MARKERS = Object.freeze(['Mi unidad', 'My Drive']);
export const SHARED_MARKERS = Object.freeze(['Unidades compartidas', 'Shared drives']);
export const DEFAULT_LABEL_PATTERN = 'Google Drive|\\s-\\s*Goo';
const CACHE_MS = 60_000;

/** Salida de `vol X:` → etiqueta, en español o en inglés; `undefined` si no tiene. */
export function parseVolLabel(output) {
  const first = String(output ?? '').split(/\r?\n/u).map((line) => line.trim()).find(Boolean) ?? '';
  const match = /(?:\bes|\bis)\s+(.+)$/u.exec(first);
  if (!match || /no tiene etiqueta|has no label/iu.test(first)) return undefined;
  return match[1].trim();
}

/** «persona@ejemplo.com - Google Drive» → «persona@ejemplo.com». */
export function accountOfLabel(label) {
  const match = /^(.+?)\s+-\s+Goo/u.exec(String(label ?? ''));
  return match ? match[1].trim() : undefined;
}

/** Etiqueta del volumen con `vol` de cmd (sin PowerShell: es rápido y no carga perfiles). */
export function readVolumeLabel(letter, { execFile = nodeExecFile, timeoutMs = 3000 } = {}) {
  return new Promise((resolve) => {
    try {
      execFile(process.env.ComSpec || 'cmd.exe', ['/d', '/c', `vol ${letter}:`], { windowsHide: true, timeout: timeoutMs, encoding: 'latin1' }, (error, stdout) => {
        resolve(error && !stdout ? undefined : parseVolLabel(stdout));
      });
    } catch {
      // Con sandbox, crear el proceso puede fallar (spawn EPERM): se sigue solo con las carpetas.
      resolve(undefined);
    }
  });
}

/**
 * @param {{ autoDetect?: boolean, roots?: string[], labelPattern?: string, letters?: string[],
 *   fs?: typeof nodeFs, labelOf?: (letter: string) => Promise<string | undefined>, platform?: string }} options
 * @returns {Promise<Array<{ id: string, path: string, source: 'detected' | 'configured', label?: string,
 *   account?: string, markers: string[], shared: string[] }>>}
 */
export async function detectRoots({
  autoDetect = true,
  roots = [],
  labelPattern = DEFAULT_LABEL_PATTERN,
  letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  fs = nodeFs,
  labelOf = (letter) => readVolumeLabel(letter),
  platform = process.platform,
} = {}) {
  const found = [];
  const seen = new Set();
  let pattern;
  try { pattern = new RegExp(labelPattern || DEFAULT_LABEL_PATTERN, 'iu'); } catch { pattern = new RegExp(DEFAULT_LABEL_PATTERN, 'iu'); }
  const describe = (dir) => ({
    markers: MARKERS.filter((name) => safeIsDir(fs, path.join(dir, name))),
    shared: SHARED_MARKERS.filter((name) => safeIsDir(fs, path.join(dir, name))),
  });
  if (autoDetect && platform === 'win32') {
    // Primero se miran las raíces (barato y local), después todas las etiquetas a la vez: `vol` arranca un
    // cmd por unidad y en serie el sondeo esperaba 26 procesos aunque ninguna fuera Drive. Cada consulta
    // conserva su timeout de 3 s; el orden de resultados es el de `present`, así que el arranque no cambia.
    const present = [...new Set((Array.isArray(letters) ? letters : []).map((letter) => String(letter).toUpperCase()))]
      .filter((letter) => safeIsDir(fs, `${letter}:\\`));
    const labels = await Promise.all(present.map((letter) => Promise.resolve().then(() => labelOf(letter)).catch(() => undefined)));
    for (const [index, letter] of present.entries()) {
      const dir = `${letter}:\\`;
      const { markers, shared } = describe(dir);
      // `vol` en todas las unidades presentes: una unidad de Drive todavía sin `Mi unidad` (sincronizando)
      // se reconoce igual por su etiqueta.
      const label = labels[index];
      const byLabel = typeof label === 'string' && pattern.test(label);
      if (!byLabel && !markers.length) continue;
      seen.add(dir.toLowerCase());
      found.push({ id: letter.toUpperCase(), path: dir, source: 'detected', ...(label ? { label } : {}), ...(accountOfLabel(label) ? { account: accountOfLabel(label) } : {}), markers, shared });
    }
  }
  let n = 0;
  for (const value of Array.isArray(roots) ? roots : []) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const dir = path.resolve(value.trim());
    if (!path.isAbsolute(value.trim()) || seen.has(dir.toLowerCase())) continue;
    if (!safeIsDir(fs, dir)) continue;
    seen.add(dir.toLowerCase());
    n += 1;
    found.push({ id: `root${n}`, path: dir, source: 'configured', ...describe(dir) });
  }
  return found;
}

function safeIsDir(fs, dir) {
  try { return fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true; } catch { return false; }
}

/** Caché corta: `vol` y los `stat` de la raíz no se repiten en cada llamada de herramienta. */
export function createRootCache(options = {}, { now = Date.now, ttlMs = CACHE_MS } = {}) {
  let value;
  let at = -Infinity;
  let pending;
  return {
    async get({ refresh = false } = {}) {
      if (!refresh && value && now() - at < ttlMs) return value;
      pending ??= detectRoots(options).then((roots) => { value = roots; at = now(); return roots; }).finally(() => { pending = undefined; });
      return pending;
    },
    invalidate() { value = undefined; },
  };
}
