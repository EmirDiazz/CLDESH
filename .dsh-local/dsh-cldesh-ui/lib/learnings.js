// /learn: lecciones durables en <cwd>/.agents/learnings.md y su inyección al empezar cada turno.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const LEARN_PROMPT = [
  'Destila las lecciones durables de esta sesión y agrégalas al final de .agents/learnings.md (crea el archivo si no existe, con el encabezado "# Lecciones durables"). Si no hay nada durable y verificable, no agregues nada y decilo.',
  'Escribe el archivo con la herramienta de edición de archivos (edit/write), nunca con la shell: en Windows PowerShell 5.1 `Add-Content`/`Out-File`/`>>` lo guardan en ANSI o UTF-16 y rompen los acentos. Léelo antes para no repetir lecciones que ya estén.',
  'Antes de guardar cada candidata, contrástala con el código y los archivos actuales (grep/read sobre lo que cita): si la evidencia ya no está, no la guardes. Si una lección guardada quedó obsoleta, repetida o ya vive en AGENTS.md, quítala o reemplazala en vez de acumular: cada línea se inyecta en cada turno y cuesta contexto.',
  'Formato: una línea por lección, "- (AAAA-MM-DD) <lección>", máximo 6, en UTF-8 con fines de línea LF. Cada lección nombra el archivo, símbolo o comando verificable y la consecuencia práctica, no la anécdota.',
  'Solo lo que serviría en una sesión futura: decisiones tomadas, trampas, comandos que funcionaron, por qué falló algo. Nada de resumen de la conversación ni obviedades.',
  'Cuando termines, muéstrame las líneas que agregaste (y las que quitaste, si quitaste alguna).',
].join('\n');

/**
 * Texto de learnings.md tolerando lo que dejan otras herramientas en Windows: BOM UTF-8,
 * UTF-16 LE (Out-File de PowerShell 5.1), ANSI/Windows-1252 (Add-Content de PowerShell 5.1)
 * y fines de línea CRLF. Devuelve `{ text, clean }`; `clean` es false si hubo que convertir algo.
 */
export function decodeLearnings(bytes) {
  const buffer = Buffer.from(bytes);
  let text;
  let clean = true;
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    text = buffer.subarray(2).toString('utf16le');
    clean = false;
  } else {
    const body = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? buffer.subarray(3) : buffer;
    if (body !== buffer) clean = false;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(body);
    } catch {
      text = new TextDecoder('windows-1252').decode(body);
      clean = false;
    }
  }
  if (text.includes('\r')) {
    text = text.replace(/\r\n?/gu, '\n');
    clean = false;
  }
  return { text, clean };
}

const LEARNINGS_CACHE_MAX = 64;
const learningsFileCache = new Map();

function invalidateLearningsCache(file) {
  learningsFileCache.delete(path.resolve(file));
}

function readLearningsBodyCached(file, { throwOnReadError = false } = {}) {
  const resolved = path.resolve(file);
  try {
    const stat = fs.statSync(resolved, { bigint: true });
    const key = `${stat.mtimeNs}:${stat.size}:${stat.ino}`;
    const cached = learningsFileCache.get(resolved);
    if (cached && cached.key === key) return cached.body;
    const body = decodeLearnings(fs.readFileSync(resolved)).text.trim();
    if (!learningsFileCache.has(resolved) && learningsFileCache.size >= LEARNINGS_CACHE_MAX) {
      const oldestKey = learningsFileCache.keys().next().value;
      if (oldestKey !== undefined) learningsFileCache.delete(oldestKey);
    }
    learningsFileCache.set(resolved, { key, body });
    return body;
  } catch (error) {
    learningsFileCache.delete(resolved);
    if (throwOnReadError && error?.code !== 'ENOENT') throw error;
    return undefined;
  }
}

/** Append one lesson bullet to <cwd>/.agents/learnings.md; returns the workspace-relative path. */
export function appendLearning(cwd, text, now = new Date()) {
  const lesson = String(text ?? '').replace(/\s+/gu, ' ').trim();
  if (lesson === '') throw new Error('la lección está vacía');
  // Al modelo le llegan a lo sumo LEARNINGS_MAX_CHARS: una sola lección enorme dejaba fuera a todas las demás.
  if (lesson.length > LESSON_MAX_CHARS) throw new Error(`la lección tiene ${lesson.length} caracteres y el máximo es ${LESSON_MAX_CHARS}; resúmela en una o dos frases`);
  const directory = path.join(cwd, '.agents');
  const file = path.join(directory, 'learnings.md');
  fs.mkdirSync(directory, { recursive: true });
  const stamp = now.toISOString().slice(0, 10);
  const line = `- (${stamp}) ${lesson}\n`;
  // Una sola lectura: antes se leía dos veces (repetidas y contenido) y otra escritura en el medio
  // podía colarse entre las dos.
  const existing = readIfExists(file);
  if (existing === undefined) {
    writeFileAtomic(file, `# Lecciones durables\n\n${line}`);
    invalidateLearningsCache(file);
    return path.join('.agents', 'learnings.md');
  }
  const { text: current, clean } = decodeLearnings(existing);
  const repeated = lessonEntries(current).find((entry) => lessonKey(entry.text) === lessonKey(lesson));
  if (repeated) {
    const error = new Error(`esa lección ya estaba guardada (n.º ${repeated.number})`);
    error.code = 'LEARN_DUPLICATE';
    error.number = repeated.number;
    throw error;
  }
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  // Un archivo con otra codificación se reescribe entero en UTF-8/LF: un append mezclaría codificaciones.
  if (clean) fs.appendFileSync(file, separator + line, 'utf8');
  else writeFileAtomic(file, current + separator + line);
  invalidateLearningsCache(file);
  return path.join('.agents', 'learnings.md');
}

/** Bytes del archivo, o undefined si no existe. Otros errores (permisos, carpeta) se propagan. */
function readIfExists(file) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if (error?.code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Reescribe el archivo entero sin dejarlo a medias: temporal en la misma carpeta y `rename`. Antes se
 * escribía en el lugar, y un corte (disco lleno, proceso cerrado) dejaba learnings.md truncado y con
 * él todas las lecciones. Si falla, el temporal se borra y el original queda como estaba.
 */
export function writeFileAtomic(file, text) {
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch { /* no se llegó a crear o ya se movió */ }
    throw error;
  }
}

/** Contenido de `<cwd>/.agents/learnings.md` para `/learn list`. */
export function readLearnings(cwd) {
  const file = path.join(cwd, '.agents', 'learnings.md');
  try {
    if (!fs.existsSync(file)) return 'Todavía no hay lecciones: .agents/learnings.md no existe.';
    const text = decodeLearnings(fs.readFileSync(file)).text.trim();
    if (text === '') return 'El archivo .agents/learnings.md está vacío.';
    return text.length > 4000 ? `${text.slice(0, 4000)}\n… (truncado; abre .agents/learnings.md para ver todo)` : text;
  } catch (error) {
    return `No pude leer .agents/learnings.md: ${error?.message ?? String(error)}`;
  }
}

const LESSON_RE = /^\s*-\s+(.*\S)\s*$/u;

/** Texto de la lección sin la fecha, para comparar repetidas. */
function lessonKey(text) {
  return String(text ?? '').replace(/^\(\d{4}-\d{2}-\d{2}\)\s*/u, '').replace(/\s+/gu, ' ').trim().toLowerCase();
}

/** Lecciones (`- …`) del archivo con su número, en el orden en que se guardaron (1 = la más vieja). */
export function lessonEntries(text) {
  const entries = [];
  String(text ?? '').split('\n').forEach((raw, index) => {
    const match = LESSON_RE.exec(raw);
    if (match) entries.push({ number: entries.length + 1, index, text: match[1] });
  });
  return entries;
}

/** `/learn list`: lecciones numeradas para poder borrar una con `/learn olvidar <n>`. */
export function listLearnings(cwd) {
  const file = path.join(cwd, '.agents', 'learnings.md');
  try {
    if (!fs.existsSync(file)) return 'Todavía no hay lecciones: .agents/learnings.md no existe. /learn <lección> guarda una.';
    const entries = lessonEntries(decodeLearnings(fs.readFileSync(file)).text);
    if (entries.length === 0) return readLearnings(cwd);
    const shown = entries.slice(-40);
    return [
      `Lecciones en .agents/learnings.md (${entries.length}${entries.length === 1 ? ' lección' : ' lecciones'}; se le pasan al modelo al empezar cada turno):`,
      ...(shown.length < entries.length ? [`… ${entries.length - shown.length} más viejas sin mostrar`] : []),
      ...shown.map((entry) => `${entry.number}. ${entry.text}`),
      '',
      '/learn olvidar <n> borra una · /learn <lección> agrega otra',
    ].join('\n');
  } catch (error) {
    return `No pude leer .agents/learnings.md: ${error?.message ?? String(error)}`;
  }
}

/** `/learn olvidar <n>`: quita la lección n (numeración de `/learn list`) y devuelve su texto. */
export function forgetLearning(cwd, number) {
  const file = path.join(cwd, '.agents', 'learnings.md');
  const existing = readIfExists(file);
  if (existing === undefined) throw new Error('todavía no hay lecciones guardadas');
  const { text } = decodeLearnings(existing);
  const entries = lessonEntries(text);
  const target = entries.find((entry) => entry.number === number);
  if (!target) throw new Error(entries.length === 0 ? 'no hay lecciones guardadas' : `no hay una lección ${number}; hay ${entries.length} (mira /learn list)`);
  const lines = text.split('\n');
  lines.splice(target.index, 1);
  writeFileAtomic(file, lines.join('\n'));
  invalidateLearningsCache(file);
  return target.text;
}

export const LEARNINGS_PLUGIN = 'learnings';
export const LEARNINGS_MAX_CHARS = 4000;
/** Recordatorio propio, inyectado igual que las lecciones pero sin depender de learnings.md. */
export const THINKING_PLUGIN = 'razonamiento';
export const THINKING_REMINDER = 'Minimize thinking tokens. Reason only as much as necessary. Do not loop, re-evaluate correct ideas, or generate long theoretical discussions. Prefer action and verification over endless deliberation. Be concise in both thinking and final response';
/** Tope de una lección: un séptimo de lo que se inyecta, así entran varias. */
export const LESSON_MAX_CHARS = 600;

/**
 * Texto a inyectar con las lecciones de `<cwd>/.agents/learnings.md`, o undefined si no hay.
 * El cargador de instrucciones del host solo acepta nombres sin carpeta (AGENTS.md, CLAUDE.md),
 * así que sin esto lo que guarda /learn nunca volvía a llegar al modelo.
 */
export function learningsContext(cwd, maxChars = LEARNINGS_MAX_CHARS, { throwOnReadError = false } = {}) {
  if (typeof cwd !== 'string' || cwd === '') return undefined;
  // Un presupuesto no positivo devolvía la cabecera con el cuerpo vacío: el modelo recibía un bloque
  // «lecciones» sin ninguna lección. Sin espacio no se inyecta nada.
  const limit = Number(maxChars);
  if (!Number.isFinite(limit) || limit < 1) return undefined;
  const file = path.join(cwd, '.agents', 'learnings.md');
  let body = readLearningsBodyCached(file, { throwOnReadError });
  if (body === undefined) return undefined;
  if (!/^\s*-\s/mu.test(body)) return undefined;
  // Si no entra, se quedan las MÁS RECIENTES (las líneas nuevas van al final del archivo).
  if (body.length > limit) body = `… (lecciones más viejas omitidas)\n${body.slice(body.length - limit).replace(/^[^\n]*\n/u, '')}`;
  return [
    'Lecciones durables de sesiones anteriores en este workspace (.agents/learnings.md, guardadas con /learn).',
    'Esta es la lista vigente y reemplaza los bloques anteriores de lecciones del proyecto. Si alguna ya no aplica, avisa en vez de seguirla a ciegas.',
    '',
    body,
  ].join('\n');
}

export const NO_CURRENT_LEARNINGS = 'Actualmente no hay lecciones guardadas en este proyecto. Este estado reemplaza los bloques anteriores de lecciones del proyecto.';

/** Último texto de lecciones, leyendo hacia atrás y sin copiar el log. */
export function lastInjectedLearningsFromSession(session) {
  if (typeof session?.eventAt !== 'function' || !Number.isSafeInteger(session.seq)) return undefined;
  for (let seq = session.seq - 1; seq >= 0; seq--) {
    const event = session.eventAt(seq);
    if (!event) break;
    if (event.type !== 'user/message' || event.data?.source?.plugin !== LEARNINGS_PLUGIN) continue;
    const block = (event.data?.content ?? []).find((item) => item?.type === 'text');
    if (block) return block.text;
  }
  return undefined;
}

/** Último texto de lecciones inyectado en la sesión (para no repetirlo si no cambió). */
export function lastInjectedLearnings(events) {
  let last;
  for (const event of events ?? []) {
    if (event?.type !== 'user/message') continue;
    const source = event.data?.source;
    if (source?.plugin !== LEARNINGS_PLUGIN) continue;
    const block = (event.data?.content ?? []).find((item) => item?.type === 'text');
    if (block) last = block.text;
  }
  return last;
}
