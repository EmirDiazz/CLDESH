// Piezas que comparten `/jobs` (lib/jobs.js) y el panel «Shells y trabajos» (lib/jobs-panel.js).

/** Caracteres de salida que muestra `/jobs salida <id>` (el final, que es donde suelen estar los errores). */
export const OUTPUT_TAIL_CHARS = 4000;
export const KILL_REASON = 'detenido por la persona con /jobs';

// Alias cortos por chat (`1`, `2`, …) para los ids largos de los trabajos (`pwsh-18284008827f4529`).
// Se asignan la primera vez que `/jobs` o el panel ven un trabajo, en orden de inicio, y no se reusan
// aunque el registro olvide trabajos viejos: el `3` sigue siendo el mismo mientras CLDESH esté abierto.
const MAX_ALIAS_OWNERS = 200;
const ALIASES = new Map();

/**
 * @param {unknown} owner id del agente dueño del chat.
 * @param {Array<{ id: string, startedAt?: number }>} jobs
 * @returns {Map<string, number>} id largo → alias numérico.
 */
export function jobAliases(owner, jobs) {
  const key = String(owner ?? '');
  let entry = ALIASES.get(key);
  if (!entry) {
    entry = { next: 1, byId: new Map() };
    ALIASES.set(key, entry);
    while (ALIASES.size > MAX_ALIAS_OWNERS) ALIASES.delete(ALIASES.keys().next().value);
  }
  const unseen = jobs.filter((job) => !entry.byId.has(String(job.id)))
    .sort((a, b) => ((a.startedAt ?? 0) - (b.startedAt ?? 0)) || String(a.id).localeCompare(String(b.id)));
  for (const job of unseen) entry.byId.set(String(job.id), entry.next++);
  const out = new Map();
  for (const job of jobs) out.set(String(job.id), entry.byId.get(String(job.id)));
  return out;
}

/** `3` o `#3` → 3; cualquier otra cosa → undefined. */
export function parseAlias(query) {
  const match = /^#?(\d{1,6})$/u.exec(String(query ?? '').trim());
  return match ? Number(match[1]) : undefined;
}

/** Solo para pruebas: olvida los alias. */
export function resetJobAliases() { ALIASES.clear(); }

/** Final de la salida retenida, sin tocar el cursor del modelo. */
export function readTail(registry, job, caller, maxChars = OUTPUT_TAIL_CHARS) {
  const total = job.output?.total ?? 0;
  const earliest = job.output?.earliest ?? 0;
  // Bytes ≥ caracteres en UTF-8: pedir maxChars*4 bytes alcanza para maxChars caracteres.
  const from = Math.max(earliest, total - maxChars * 4);
  const read = registry.readAt(job.id, from, caller);
  const text = read.chunks.filter((chunk) => chunk.channel !== 'log').map((chunk) => chunk.text).join('');
  const clipped = text.length > maxChars;
  return { text: clipped ? text.slice(-maxChars) : text, clipped: clipped || from > 0 || read.lossy };
}
