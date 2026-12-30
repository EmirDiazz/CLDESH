// `read`/`write`/`edit`/`read_image` del host con descripciones que dicen las reglas que el host
// aplica (observación previa, unicidad de old_string, formato de número de línea). `read` además lee
// PDF (parámetro `pages`), cuadernos .ipynb (read-formats.js) y documentos de Office con las CLI de
// dsh-office, sin cambiar la definición del host de objeto: los hooks que comparan identidad y el "leer
// antes de editar" siguen funcionando.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import * as fsHost from '@deepseek-ai/dsh-tool-fs';
import * as fsObservationPolicy from '@deepseek-ai/dsh-fs-observation-policy';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { officeTextLines } from '../../dsh-office/lib/extract.js';
import { buildMultiEditDefinition, normalizeEol, occurrences, resolveSessionPath } from './multi-edit.js';
import { sessionCwd } from './session-cwd.js';
import { coordinateFileTool } from '../../dsh-office/lib/write-coordinator.js';
import { findPdfToText, notebookLines, offsetRangeHint, parsePages, pdfAbortError, pdfTextLines, PDF_MAX_PAGES, readFormatOf, runPdfToText, windowLines } from './read-formats.js';
import { overrideDefinition, wrapContext } from './wrap.js';
import { withPowerShellBom } from './script-guards.js';
import { patchOperations } from './patch-targets.js';
import { trackObservedContent } from './observed-content.js';
import { BINARY_EXCERPT, MAX_EXCERPT_CHARS, MAX_SCAN_CHARS, ambiguousHint, currentFileExcerpt, notFoundHint, notReadHint, staleHint, writeNotReadHint, writeStaleHint } from './edit-hints.js';
// Solo tipos: trae el servicio `fs` del host al Context para la verificación de tipos (no se carga en ejecución).
/** @import { FileSystem } from '@deepseek-ai/dsh-fs' */

export const name = 'extra-tools-fs';
// 0.2.x: el host suma `workingDirectory`; el envoltorio hereda su lista para no quedarse atrás.
export const inject = [...new Set(['tools', 'fs', 'systemPrompt', ...(fsHost.inject ?? [])])];

export const FS_OVERRIDES = {
  read: {
    description: 'Read a text file: up to 2000 lines from `offset`, each prefixed "N: " (not part of the file). Page big files with offset/limit; read several files in parallel. '
      + `Also PDFs (text with "--- page N ---"; pages "1-5", max ${PDF_MAX_PAGES}), notebooks (.ipynb cells; edit with notebook_edit via tool_search) `
      + 'and Office files (.docx as Markdown, .xlsx a table per sheet, .pptx outline and notes; change them with word/excel/powerpoint, not edit). '
      + 'Read a file before editing or overwriting it. Images: read_image. Folders: glob.',
    parameters: {
      file_path: 'Absolute or workspace-relative path.',
      offset: '1-based first line.',
      limit: 'Max lines (default 2000).',
    },
  },
  write: {
    description: 'Create or fully replace a UTF-8 text file; prefer edit for partial changes. '
      + 'An existing file must be read first in this session, except inside a first-level tmp/, .tmp/, temp/ or scratch/ folder of the workspace or the system temp folder. '
      + 'Parent folders are created. A .ps1/.psm1/.psd1 with non-ASCII text gets the UTF-8 BOM that Windows PowerShell 5.1 needs.',
    parameters: {
      file_path: 'Absolute or workspace-relative path.',
      content: 'Full file content.',
    },
  },
  edit: {
    description: 'Replace exact text in a file. Read the file first in this session; if it changed since, read it again (or set ifStale: "apply"). '
      + 'old_string must match exactly, whitespace included, without the "N: " prefix of read, and must be unique in the file: '
      + 'add surrounding lines, or set replace_all: true to change every occurrence. Keep it short. For several changes to one file use multi_edit.',
    parameters: {
      file_path: 'Absolute or workspace-relative path.',
      old_string: 'Exact text, without the "N: " prefix; unique unless replace_all.',
      new_string: 'Replacement; "" deletes.',
      replace_all: 'Change every occurrence.',
    },
  },
};

/** Valida offset/limit como el `read` del host (parseReadArgs) para los formatos propios. */
function readWindowArgs(args, maxLimit) {
  if (typeof args.file_path !== 'string' || args.file_path.trim().length === 0) throw new Error('file_path must be a non-empty string');
  const positive = (value, key) => {
    if (!Number.isInteger(value) || value < 1) throw new Error(`${key} must be a positive integer`);
    return value;
  };
  const offset = args.offset === undefined ? 1 : positive(args.offset, 'offset');
  const limit = args.limit === undefined ? maxLimit : positive(args.limit, 'limit');
  return { offset, limit };
}

const PDF_HEADER = Buffer.from('%PDF-');
const DECODE_MAX_BYTES = 2 * 1024 * 1024;
const CP1252_HIGH = [
  '\u20AC', '\u0081', '\u201A', '\u0192', '\u201E', '\u2026', '\u2020', '\u2021',
  '\u02C6', '\u2030', '\u0160', '\u2039', '\u0152', '\u008D', '\u017D', '\u008F',
  '\u0090', '\u2018', '\u2019', '\u201C', '\u201D', '\u2022', '\u2013', '\u2014',
  '\u02DC', '\u2122', '\u0161', '\u203A', '\u0153', '\u009D', '\u017E', '\u0178',
];
function decodeWindows1252(bytes) {
  // Node 22.20 mapea windows-1252 a latin1 en el fast-path de TextDecoder y deja 0x80-0x9F sin traducir.
  return bytes.toString('latin1').replace(/[\u0080-\u009F]/gu, (ch) => CP1252_HIGH[ch.charCodeAt(0) - 0x80]);
}

/** Primeros bytes de un archivo local: alcanzan para `%PDF-` y no leen el archivo entero. */
function firstBytes(file, count = PDF_HEADER.length) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(count);
    return fs.readSync(fd, head, 0, count, 0) === count ? head : undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ya cerrado */ }
  }
}

/**
 * Un PDF que no se llama .pdf llegaba al `read` del host y salía como texto binario (`%PDF-1.7` y basura)
 * sin decir qué pasaba. Solo se miran los archivos sin extensión, que es el caso visto.
 * @returns {Promise<string>} el motivo para rechazarlo, o '' si no es un PDF sin extensión.
 */
async function pdfWithoutExtension(ctx, args, exec, headOf) {
  try {
    if (typeof args?.file_path !== 'string' || path.extname(args.file_path) !== '') return '';
    const cwd = sessionCwd(ctx, exec);
    const target = await ctx.fs.resolve(args.file_path, { ...(cwd === undefined ? {} : { cwd }), signal: exec?.signal });
    const info = await ctx.fs.stat(target, exec?.signal);
    if (!info || info.type !== 'file') return '';
    const local = path.isAbsolute(target.displayPath) ? target.displayPath : path.resolve(cwd ?? '', target.displayPath);
    const head = headOf(local);
    if (!head || !head.subarray(0, PDF_HEADER.length).equals(PDF_HEADER)) return '';
    return `"${target.displayPath}" is a PDF (its content starts with %PDF-) but the name has no .pdf extension: rename or copy it to a .pdf path, then read it again`;
  } catch {
    return '';
  }
}

/**
 * Agrega `pages` y los formatos PDF/.ipynb al `read` del host EN EL MISMO objeto (la validación del host
 * usa este mismo `parameters`). Los demás archivos siguen por el `execute` del host sin cambios.
 * @param {any} def definición `read` del host
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ limit: number, maxBytes: number, maxLineLength: number }} caps
 */
export function extendRead(def, ctx, caps, { findPdf = findPdfToText, run = runPdfToText, office = officeTextLines, cache = createExtractCache(), headOf = firstBytes } = {}) {
  /** @type {string | undefined | null} null = todavía no se buscó (se busca en la primera lectura de PDF). */
  let pdftotext = null;
  def.parameters.properties.pages = {
    type: 'string',
    description: `PDF only: e.g. "3" or "1-5" (max ${PDF_MAX_PAGES}; default the first ${PDF_MAX_PAGES}).`,
  };
  const hostExecute = def.execute;
  // Un `limit` sobre el tope se acota: el pie «Showing lines 1-600 of N. Use offset=601» ya dice que falta.
  const clampLimit = (args) => (args?.limit > caps.limit ? { ...args, limit: caps.limit } : args);
  def.execute = async (rawArgs, exec) => {
    const args = clampLimit(rawArgs);
    if (args?.offset !== undefined && (!Number.isInteger(args.offset) || args.offset < 1)) throw new Error('offset must be a positive integer (1-based; omit it to start at 1)');
    // Mismos textos que el host: las suites fijan esos mensajes y un fallo temprano no debe cambiarlos.
    if (args?.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1)) throw new Error('limit must be a positive integer');
    const format = typeof args?.file_path === 'string' ? readFormatOf(args.file_path) : undefined;
    if (format !== 'pdf' && args?.pages !== undefined) throw new Error('pages only applies to PDF files');
    if (format === undefined) {
      const reason = await pdfWithoutExtension(ctx, args, exec, headOf);
      if (reason) throw new Error(reason);
      // UTF-16 con BOM o CP1252 (logs Windows): una sola resolución y stat antes de decidir si decodificar.
      if (typeof args?.file_path === 'string') {
        try {
          const cwd = sessionCwd(ctx, exec);
          const target = await ctx.fs.resolve(args.file_path, { ...(cwd === undefined ? {} : { cwd }), signal: exec.signal });
          const local = path.isAbsolute(target.displayPath) ? target.displayPath : path.resolve(cwd ?? '', target.displayPath);
          const head = headOf(local, 2);
          const isLe = head?.length === 2 && head[0] === 0xff && head[1] === 0xfe;
          const isBe = head?.length === 2 && head[0] === 0xfe && head[1] === 0xff;
          const isWinTextExt = ['.log', '.txt', '.csv', '.ini'].includes(path.extname(args.file_path).toLowerCase());
          if (isLe || isBe || isWinTextExt) {
            const info = await ctx.fs.stat(target, exec.signal);
            const size = fs.statSync(local).size;
            if (info?.type === 'file' && size <= DECODE_MAX_BYTES) {
              const bytes = fs.readFileSync(local);
              let decodedText;
              let encoding;
              if (isLe || isBe) {
                decodedText = bytes.subarray(2).toString('utf16le');
                if (isBe) { const swapped = Buffer.from(bytes.subarray(2)); swapped.swap16?.(); decodedText = swapped.toString('utf16le'); }
              } else if (!bytes.includes(0x00)) {
                let isUtf8 = true;
                try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { isUtf8 = false; }
                if (!isUtf8) {
                  decodedText = decodeWindows1252(bytes);
                  encoding = 'windows-1252';
                }
              }
              if (decodedText !== undefined) {
                const all = decodedText.replace(/\r\n/gu, '\n').replace(/\r/gu, '\n').split('\n');
                if (all.length && all[all.length - 1] === '') all.pop();
                const { offset, limit } = readWindowArgs(args, caps.limit);
                const window = windowLines(all, { offset, limit, maxBytes: caps.maxBytes, maxLineLength: caps.maxLineLength }, target.displayPath);
                ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, exec);
                return { path: target.displayPath, offset, lines: window.lines, totalLines: window.totalLines, ...(encoding ? { encoding } : {}) };
              }
            }
          }
        } catch { /* sin BOM, binario o sin acceso: sigue el camino del host */ }
      }
      return hostExecute.call(def, args, exec);
    }
    const { offset, limit } = readWindowArgs(args, caps.limit);
    const cwd = sessionCwd(ctx, exec);
    const target = await ctx.fs.resolve(args.file_path, { ...(cwd === undefined ? {} : { cwd }), signal: exec.signal });
    const info = await ctx.fs.stat(target, exec.signal);
    if (info === undefined) throw new Error(`"${target.displayPath}" does not exist`);
    if (info.type !== 'file') throw new Error(`"${target.displayPath}" is not a regular file`);
    // pdftotext y las CLI de Office necesitan una ruta local; el backend local de este perfil la da en displayPath.
    const local = path.isAbsolute(target.displayPath) ? target.displayPath : path.resolve(cwd ?? '', target.displayPath);
    // Paginar un .docx de 3000 renglones (offset 1, 2001…) volvía a lanzar la CLI en cada página. La
    // extracción se guarda por (ruta, versión del archivo, páginas): si el archivo cambia, cambia la versión.
    const key = `${format}\u0000${local}\u0000${String(info.version)}\u0000${args.pages ?? ''}`;
    const checkPdfAbort = () => {
      const aborted = pdfAbortError(exec.signal);
      if (aborted) throw aborted;
    };
    if (format === 'pdf') checkPdfAbort();
    let all = cache.get(key);
    if (all === undefined) {
      if (format === 'notebook') {
        all = notebookLines(await ctx.fs.readText(target, exec.signal));
      } else if (format === 'office') {
        all = await office(local, { signal: exec.signal });
      } else {
        if (pdftotext === null) pdftotext = findPdf();
        if (pdftotext === undefined) throw new Error('reading PDFs needs pdftotext, which comes with Git for Windows (or set DSH_PDFTOTEXT to its path)');
        const range = parsePages(args.pages);
        const text = await run(pdftotext, local, range, exec.signal);
        checkPdfAbort();
        const extracted = pdfTextLines(text, range.first);
        if (extracted.pages === 0) throw new Error(`"${target.displayPath}" has no page ${range.first}`);
        all = extracted.lines;
        const next = range.last + 1;
        if (!range.explicit && extracted.pages === PDF_MAX_PAGES && (await run(pdftotext, local, { first: next, last: next }, exec.signal)) !== '') {
          all.push(`[the PDF has more pages: read again with pages: "${next}-${next + PDF_MAX_PAGES - 1}"]`);
        }
        checkPdfAbort();
      }
      cache.set(key, all);
    }
    const window = windowLines(all, { offset, limit, maxBytes: caps.maxBytes, maxLineLength: caps.maxLineLength }, target.displayPath);
    ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, exec);
    return { path: target.displayPath, offset, lines: window.lines, totalLines: window.totalLines };
  };
  if (def.output?.schema?.properties) {
    def.output.schema = { ...def.output.schema, properties: { ...def.output.schema.properties, encoding: { type: 'string' } } };
  }
  const hostOutputRender = def.output?.render;
  if (typeof hostOutputRender === 'function') {
    def.output.render = (renderArgs, value) => {
      const blocks = hostOutputRender(clampLimit(renderArgs), value);
      if (value?.encoding !== 'windows-1252' || !Array.isArray(blocks) || !blocks.length) return blocks;
      const first = blocks[0];
      if (first?.type !== 'text' || typeof first.text !== 'string') return blocks;
      // La nota va dentro de <content> para conservar intacto el match de presentResult y no correr líneas +1.
      const note = '[Nota: archivo decodificado como Windows-1252/latin1 (codificación detectada)]\n';
      const updated = first.text.includes('<content>\n')
        ? first.text.replace('<content>\n', `<content>\n${note}`)
        : `${note}${first.text}`;
      return [{ ...first, text: updated }, ...blocks.slice(1)];
    };
  }
  return def;
}

/** Caché chica (LRU) de texto extraído de PDF y Office, por clave; tope por entradas y por renglones totales. */
export function createExtractCache({ maxEntries = 8, maxLines = 200000 } = {}) {
  const map = new Map();
  let lines = 0;
  return {
    get(key) {
      const value = map.get(key);
      if (value === undefined) return undefined;
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set(key, value) {
      if (!Array.isArray(value) || value.length > maxLines) return;
      if (map.has(key)) { lines -= map.get(key).length; map.delete(key); }
      map.set(key, value);
      lines += value.length;
      while (map.size > maxEntries || lines > maxLines) {
        const [oldest, old] = map.entries().next().value;
        map.delete(oldest);
        lines -= old.length;
      }
    },
    get size() { return map.size; },
  };
}

/** Tope de la búsqueda por nombre: sin él, un `read` fallido en un árbol grande se vuelve una espera. */
const NAME_SEARCH_MAX_DIRS = 400;
const NAME_SEARCH_MAX_MS = 1500;
const NAME_SEARCH_SKIP = new Set(['node_modules', '.git', '.dsh-local', 'dist', 'build', 'vendor', '.cache']);

/**
 * Rutas relativas al chat cuyo nombre de archivo coincide exactamente con `base`. Anchura primero y
 * acotada: tope de carpetas visitadas, plazo y sin salir del directorio del chat.
 * @returns {Promise<string[]>} hasta `limit` rutas relativas, ordenadas por cercanía
 */
export async function findByNameWithin(cwd, base, { limit = 3, maxDirs = NAME_SEARCH_MAX_DIRS, maxMs = NAME_SEARCH_MAX_MS } = {}) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || typeof base !== 'string' || base === '') return [];
  const deadline = Date.now() + maxMs;
  const found = [];
  const queue = [cwd];
  let visited = 0;
  while (queue.length && found.length < limit && visited < maxDirs && Date.now() < deadline) {
    const dir = queue.shift();
    visited += 1;
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!NAME_SEARCH_SKIP.has(entry.name) && !entry.name.startsWith('.')) queue.push(path.join(dir, entry.name));
        continue;
      }
      if (entry.name !== base) continue;
      const rel = path.relative(cwd, path.join(dir, entry.name));
      if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) found.push(rel.split(path.sep).join('/'));
      if (found.length >= limit) break;
    }
  }
  return found;
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.tif', '.tiff']);

/**
 * Errores de `read` con la salida a mano: el host decía «not a regular file» (era una carpeta), «invalid
 * UTF-8 text» (era una imagen) o «not found» sin pista. El código del host se conserva.
 */
export function addReadHints(def, ctx, { listDir = (dir) => fs.readdirSync(dir) } = {}) {
  const inner = def.execute;
  def.execute = async function(args, exec) {
    try {
      return await inner.call(this, args, exec);
    } catch (error) {
      if (exec?.signal?.aborted) throw error;
      let hint = readHint(error, args?.file_path, ctx, exec, listDir);
      if (!hint) throw error;
      // El hint genérico («buscalo con glob») gastaba un turno. Si el nombre existe en otra carpeta del
      // chat, se dicen las rutas reales; si no, se deja el consejo de siempre.
      if (/^Find it with glob/u.test(hint)) {
        const cwd = sessionCwd(ctx, exec);
        const located = cwd === undefined ? [] : await findByNameWithin(cwd, path.basename(String(args?.file_path ?? '')));
        if (located.length) hint = `Con ese nombre hay ${located.length === 1 ? 'esta ruta' : 'estas rutas'} dentro del directorio del chat: ${located.map((rel) => JSON.stringify(rel)).join(', ')}. Lee una de esas.`;
      }
      const better = new Error(`${error.message}. ${hint}`, { cause: error });
      if (error?.code !== undefined) Object.assign(better, { code: error.code });
      throw better;
    }
  };
  return def;
}

function readHint(error, filePath, ctx, exec, listDir) {
  if (typeof filePath !== 'string' || filePath === '') return '';
  const code = error?.code;
  const message = String(error?.message ?? '');
  const ext = path.extname(filePath).toLowerCase();
  // Fuera del directorio permitido (sandbox): pista en español con el directorio del chat y cómo
  // proceder. Se conserva el código y el prefijo del error del host (la prueba de permisos lo fija).
  if (code === 'FS_SANDBOX_DENIED' || code === 'FS_FORBIDDEN' || /outside.*(?:workspace|directory)|file access denied|fuera del (?:directorio|espacio)/iu.test(message)) {
    const cwd = sessionCwd(ctx, exec);
    if (typeof cwd === 'string' && path.isAbsolute(cwd)) {
      return `La ruta está fuera del directorio de este chat (${cwd}): usa una ruta relativa al directorio del chat o trabaja dentro de ${cwd}`;
    }
    return 'La ruta está fuera del directorio de este chat: usa una ruta relativa al directorio del chat';
  }
  // «offset 45 is out of range for "ruta" (39 lines)»: el total ya viene en el mensaje del host, así que no
  // se relee ni se cuenta el archivo (uno enorme no cuesta nada acá); solo se dice qué offset sí se puede pedir.
  const outOfRange = /offset (\d+) is out of range for ".+" \((\d+) lines?\)/u.exec(message);
  if (outOfRange) {
    const hint = offsetRangeHint(Number(outOfRange[1]), Number(outOfRange[2]));
    return hint === '' ? '' : `${hint.charAt(0).toUpperCase()}${hint.slice(1)}`;
  }
  if (code === 'FS_NOT_TEXT' || /invalid UTF-8 text|binary file/u.test(message)) {
    if (IMAGE_EXTENSIONS.has(ext)) return 'It is an image: use read_image to see it';
    if (['.log', '.txt', '.csv', '.ini'].includes(ext)) {
      return 'Parece texto en codificación Windows-1252/cp1252 (sin BOM UTF-8, frecuente en logs de herramientas Windows): vuelve a pedirlo o conviértelo a UTF-8';
    }
    return 'It is a binary file: read handles text, PDF, .ipynb and Office files only';
  }
  if (code === 'FS_NOT_REGULAR_FILE' || /not a regular file/u.test(message)) {
    return `If it is a folder, list it with glob {"pattern": "*", "path": ${JSON.stringify(filePath)}}`;
  }
  if (code !== 'FS_NOT_FOUND' || !/not found/u.test(message)) return '';
  const cwd = sessionCwd(ctx, exec);
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return '';
  const absolute = path.resolve(cwd, filePath);
  // Solo dentro del directorio del chat: no se ofrecen nombres de carpetas ajenas.
  const rel = path.relative(cwd, absolute);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  const similar = similarNames(path.dirname(absolute), path.basename(absolute), listDir);
  if (similar.length) return `Similar names there: ${similar.map((name) => JSON.stringify(path.join(path.dirname(filePath), name))).join(', ')}`;
  return `Find it with glob {"pattern": ${JSON.stringify(`**/${path.basename(filePath)}`)}}`;
}

/** Caché chica (LRU, 32 directorios) del listado por (dir, mtimeMs) con TTL corto: un `read` fallido en carpetas grandes es instantáneo. */
const SIMILAR_CACHE_MAX = 32;
const SIMILAR_TTL_MS = 5000;
const similarCache = new Map();

/**
 * Hasta 3 nombres parecidos: otra mayúscula, otra extensión o hasta 2 letras distintas.
 * @param {string} dir @param {string} base @param {(dir: string) => unknown[]} listDir
 * @returns {string[]}
 */
export function similarNames(dir, base, listDir) {
  let names;
  let mtimeMs;
  try {
    mtimeMs = fs.statSync(dir).mtimeMs;
  } catch { mtimeMs = undefined; }
  const cacheKey = mtimeMs === undefined ? undefined : `${dir}\u0000${mtimeMs}`;
  if (cacheKey !== undefined) {
    const hit = similarCache.get(cacheKey);
    if (hit && Date.now() - hit.at < SIMILAR_TTL_MS) {
      similarCache.delete(cacheKey);
      similarCache.set(cacheKey, hit);
      names = hit.names;
    }
  }
  if (names === undefined) {
    try { names = listDir(dir); } catch { return []; }
    if (cacheKey !== undefined && Array.isArray(names)) {
      similarCache.set(cacheKey, { at: Date.now(), names });
      while (similarCache.size > SIMILAR_CACHE_MAX) similarCache.delete(similarCache.keys().next().value);
    }
  }
  const lower = base.toLowerCase();
  const stem = lower.replace(/\.[^.]*$/u, '');
  /** @type {Array<[number, string]>} */
  const scored = [];
  for (const name of names.slice(0, 500)) {
    const n = String(name);
    const l = n.toLowerCase();
    if (n === base) continue;
    let score;
    if (l === lower) score = 0;
    else if (stem !== '' && l.replace(/\.[^.]*$/u, '') === stem) score = 1;
    else if (Math.abs(l.length - lower.length) <= 2 && editDistance(l, lower, 2) <= 2) score = 2;
    if (score !== undefined) scored.push([score, n]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).slice(0, 3).map(([, n]) => n);
}

function editDistance(a, b, max) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, row[j]);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Solo los tres primeros bytes: antes leía el archivo entero para mirar el BOM. */
function hasBom(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(3);
    return fs.readSync(fd, head, 0, 3, 0) === 3 && head.equals(UTF8_BOM);
  } catch {
    return false;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ya cerrado */ }
  }
}

/** Devuelve true si tuvo que volver a escribir el BOM. */
function restoreBom(file) {
  try {
    const body = fs.readFileSync(file);
    if (body.subarray(0, 3).equals(UTF8_BOM)) return false;
    fs.writeFileSync(file, Buffer.concat([UTF8_BOM, body]));
    return true;
  } catch {
    // si no se puede reescribir, el contenido ya quedó guardado
    return false;
  }
}

/**
 * `edit`/`multi_edit` reescriben el archivo y pierden el BOM que el script tenía. Al devolverlo cambia la
 * versión del archivo (tamaño y fecha): sin volver a observarlo, el `edit` siguiente se rechazaba con
 * «file changed since it was read» (visto con el host 0.2.1 real: dos `edit` seguidos a un .ps1 con BOM,
 * y todo `multi_edit` de dos o más reemplazos sobre ese archivo).
 */
export function addBomPreservation(def, ctx) {
  const hostExecute = def.execute;
  def.execute = async function(args, exec) {
    const filePath = args?.file_path;
    if (typeof filePath !== 'string') return hostExecute.call(this, args, exec);
    let absolute;
    let target;
    try {
      const cwd = sessionCwd(ctx, exec);
      target = await ctx.fs.resolve(filePath, { ...(cwd === undefined ? {} : { cwd }), signal: exec?.signal });
      absolute = path.isAbsolute(target.displayPath) ? target.displayPath : path.resolve(cwd ?? '', target.displayPath);
    } catch {
      return hostExecute.call(this, args, exec);
    }
    const hadBom = hasBom(absolute);
    let result;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await hostExecute.call(this, args, exec);
        break;
      } catch (error) {
        if (attempt >= 3 || !/ReplaceFileW EIO \(Win32 1175\)/u.test(String(error?.message))) throw error;
        await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
      }
    }
    if (hadBom && restoreBom(absolute)) await observeTarget(ctx, target, exec);
    return result;
  };
  return def;
}

/**
 * `apply_patch` (host 0.3) reescribe sin BOM. Como `edit`, lo repone en los archivos que lo tenían (en el
 * destino, si se movieron) y, como `write`, lo pone a un .ps1 nuevo con acentos.
 */
export function addPatchBomPreservation(def, ctx) {
  const hostExecute = def.execute;
  const locate = async (filePath, exec) => {
    const cwd = sessionCwd(ctx, exec);
    const target = await ctx.fs.resolve(filePath, { ...(cwd === undefined ? {} : { cwd }), signal: exec?.signal });
    return { target, absolute: path.isAbsolute(target.displayPath) ? target.displayPath : path.resolve(cwd ?? '', target.displayPath) };
  };
  def.execute = async function(args, exec) {
    // Los archivos de un host de ejecución remoto no se tocan desde acá.
    if (exec?.host !== undefined) return hostExecute.call(this, args, exec);
    const hadBom = [];
    for (const operation of patchOperations(args?.input)) {
      let had = false;
      try { had = operation.kind !== 'delete' && hasBom((await locate(operation.path, exec)).absolute); } catch { /* ruta que el host rechazará */ }
      hadBom.push(had);
    }
    const result = await hostExecute.call(this, args, exec);
    for (const operation of result?.operations ?? []) {
      // Un movimiento a medias deja escrito el destino: también lleva su BOM.
      const written = operation.status === 'completed' || (operation.kind === 'move' && operation.changes?.length);
      if (!written || operation.kind === 'delete') continue;
      try {
        const { target, absolute } = await locate(operation.destination ?? operation.path, exec);
        let needed = hadBom[operation.index] === true;
        if (!needed && operation.kind === 'add') {
          const content = fs.readFileSync(absolute, 'utf8');
          needed = withPowerShellBom(absolute, content) !== content;
        }
        if (needed && restoreBom(absolute)) await observeTarget(ctx, target, exec);
      } catch { /* el contenido ya quedó guardado */ }
    }
    return result;
  };
  return def;
}

/** Registra la versión actual de un destino ya resuelto (después de una escritura propia). */
async function observeTarget(ctx, target, exec) {
  try {
    const info = await ctx.fs.stat(target, exec?.signal);
    if (info !== undefined) ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, exec);
  } catch { /* sin stat: el próximo edit pedirá releer, como antes */ }
}

/** Códigos del `edit`/`write` del host: archivo sin leer y archivo cambiado desde la lectura. */
const NOT_OBSERVED = (error) => error?.code === 'FS_NOT_OBSERVED' || /has not been read/u.test(String(error?.message));
const STALE = (error) => error?.code === 'FS_STALE_VERSION' || /changed since it was read/u.test(String(error?.message));

const SCRATCH_DIR = /^(?:\.tmp|tmp|scratch|temp)$/iu;

/**
 * Rutas de usar y tirar: no exigen lectura previa. Solo dos lugares (un segmento `tmp` en cualquier
 * parte no vale: `src/temp/config.js` se pisaría sin leerlo):
 * - una carpeta `.tmp`, `tmp`, `temp` o `scratch` de PRIMER nivel del directorio del chat (`tmp/x.txt`);
 * - cualquier ruta dentro del temporal del sistema (os.tmpdir()).
 * @param {unknown} filePath ruta como la pasó el modelo.
 * @param {{ cwd?: string, tmp?: string }} [where] directorio del chat y temporal del sistema.
 */
export function isScratchPath(filePath, { cwd, tmp = os.tmpdir() } = {}) {
  if (typeof filePath !== 'string' || filePath.trim() === '' || filePath.includes('\0')) return false;
  const inside = (root, target) => {
    const rel = path.relative(path.resolve(root), target);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : undefined;
  };
  const firstIsScratch = (rel) => {
    const parts = rel.split(/[\\/]+/u).filter(Boolean);
    return parts.length >= 2 && SCRATCH_DIR.test(parts[0]) && !parts.includes('..');
  };
  if (!path.isAbsolute(filePath)) {
    if (typeof cwd === 'string' && path.isAbsolute(cwd)) {
      const rel = inside(cwd, path.resolve(cwd, filePath));
      return rel !== undefined && firstIsScratch(rel);
    }
    return firstIsScratch(filePath);
  }
  const target = path.resolve(filePath);
  if (typeof tmp === 'string' && tmp !== '' && inside(tmp, target) !== undefined) return true;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return false;
  const rel = inside(cwd, target);
  return rel !== undefined && firstIsScratch(rel);
}

/** Marca el archivo como observado para la política del host, sin devolver su contenido. */
async function observeQuietly(ctx, filePath, exec) {
  if (typeof ctx?.fs?.resolve !== 'function') return false;
  try {
    const cwd = sessionCwd(ctx, exec);
    const target = await ctx.fs.resolve(filePath, { ...(cwd === undefined ? {} : { cwd }), signal: exec?.signal });
    const info = await ctx.fs.stat(target, exec?.signal);
    if (info === undefined) return false;
    ctx.emit('fs/observed', target, { kind: 'present', version: info.version }, exec);
    return true;
  } catch {
    return false;
  }
}

/** `write` del host, en el mismo objeto, que pone el BOM a los scripts de PowerShell con acentos. */
export function addPowerShellBom(def, ctx) {
  const hostExecute = def.execute;
  def.execute = async function(args, exec) {
    const content = withPowerShellBom(args?.file_path, args?.content);
    const nextArgs = content === args?.content ? args : { ...args, content };
    const scratch = isScratchPath(args?.file_path, { cwd: sessionCwd(ctx, exec) });
    // En rutas de descarte el archivo existente se considera observado.
    if (scratch) await observeQuietly(ctx, args.file_path, exec);
    try {
      return await hostExecute.call(this, nextArgs, exec);
    } catch (error) {
      // Solo el rechazo por «sin leer»: antes cualquier mensaje con «read» (p. ej. «read-only») reintentaba.
      if (!scratch || !NOT_OBSERVED(error)) throw error;
      if (!(await observeQuietly(ctx, args.file_path, exec))) throw error;
      return hostExecute.call(this, nextArgs, exec);
    }
  };
  return def;
}

/**
 * `edit`: `ifStale: "apply"` reintenta una vez tras volver a observar el archivo, SOLO si el host lo rechazó
 * por versión vieja. Antes reintentaba ante cualquier error, así que un archivo que el agente nunca leyó
 * se editaba igual: `ifStale` se saltaba la regla de «leer antes de editar» (probado con el host real).
 */
/**
 * Cuenta y devuelve el bloque literal del archivo que coincide con `needle` ignorando espacios y sangría
 * línea a línea. Las líneas vacías del needle no cuentan; una sola coincidencia es requisito para aplicar.
 * @returns {{ count: number, text: string }}
 */
export function locateWhitespaceBlock(content, needle) {
  const norm = (line) => line.replace(/\s+/gu, '');
  const contentLines = String(content ?? '').split(/\r?\n/u);
  const wanted = String(needle ?? '').split(/\r?\n/u).map(norm).filter((line) => line !== '');
  if (wanted.length === 0) return { count: 0, text: '' };
  let count = 0;
  let first;
  for (let start = 0; start + wanted.length <= contentLines.length; start += 1) {
    let ok = true;
    for (let offset = 0; offset < wanted.length; offset += 1) {
      if (norm(contentLines[start + offset]) !== wanted[offset]) { ok = false; break; }
    }
    if (!ok) continue;
    count += 1;
    if (first === undefined) first = contentLines.slice(start, start + wanted.length).join('\n');
  }
  return { count, text: first ?? '' };
}

/**
 * `edit` con `match: "whitespace"`: localiza el bloque tolerando sangría y lo aplica con el texto exacto del
 * archivo. Un bloque que aparece dos veces se rechaza: adivinar cuál quería es peor que pedir precisión.
 */
export function addWhitespaceMatch(def, ctx, readFile = readForExcerpt) {
  const inner = def.execute;
  def.parameters.properties.match = {
    type: 'string',
    enum: ['exact', 'whitespace'],
    description: 'whitespace: same lines ignoring indentation/spacing, only if unique.',
  };
  def.execute = async function(args, exec) {
    const { match, ...rest } = args ?? {};
    if (match !== 'whitespace') return inner.call(this, rest, exec);
    const wanted = rest.old_string;
    if (typeof wanted !== 'string' || wanted === '') throw new Error('edit: `match: "whitespace"` necesita `old_string`.');
    const file = await readFile(ctx, rest.file_path, exec);
    if (file?.content === undefined) {
      throw new Error('edit: no pude leer el archivo para comparar sin espacios; usa el match exacto.');
    }
    const located = locateWhitespaceBlock(file.content, wanted);
    if (located.count === 0) {
      throw new Error('edit: el texto no aparece ni tal cual ni ignorando espacios; revisa el contenido con read.');
    }
    if (located.count > 1) {
      throw new Error(`edit: ignorando espacios el texto aparece ${located.count} veces; agrega líneas de contexto para que sea único. No se cambió nada.`);
    }
    return inner.call(this, { ...rest, old_string: located.text }, exec);
  };
  return def;
}

export function addStaleRetry(def, ctx) {
  const hostExecute = def.execute;
  def.parameters.properties.ifStale = {
    type: 'string',
    enum: ['apply'],
    description: 'apply: apply anyway if the file changed but old_string is unique.',
  };
  // 118 carencias registradas eran «file has not been read»: el propio `edit` puede leer el archivo, que es
  // justo lo que la regla pide, en vez de gastar un turno en `read`. Sigue exigiendo lectura previa por
  // defecto; el flag es opt-in y solo aplica si `old_string` sigue siendo único.
  def.parameters.properties.ifNotRead = {
    type: 'string',
    enum: ['apply'],
    description: 'apply: read the file first, then apply.',
  };
  def.execute = async function(args, exec) {
    const { ifStale, ifNotRead, ...rest } = args ?? {};
    const run = () => hostExecute.call(this, rest, exec);
    if (ifStale !== 'apply' && ifNotRead !== 'apply') return run();
    try {
      return await run();
    } catch (error) {
      const stale = ifStale === 'apply' && STALE(error);
      const unread = ifNotRead === 'apply' && NOT_OBSERVED(error);
      if (!stale && !unread) throw error;
      if (!(await observeQuietly(ctx, rest.file_path, exec))) throw error;
      return run();
    }
  };
  return def;
}

/** ¿La ruta resuelta está dentro del directorio del chat? Sin eso no se lee nada para el extracto. */
function insideWorkspace(cwd, absolute) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return false;
  const rel = path.relative(path.resolve(cwd), absolute);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Texto del archivo que el `edit` iba a tocar, por el `fs` del host (mismo sandbox) y solo si está dentro
 * del directorio del chat: el extracto del error nunca sale de otro sitio.
 * @param {any} ctx contexto de Cordis.
 * @param {unknown} filePath ruta como la pasó el modelo.
/** Resuelve `filePath` contra el cwd de la sesión; devuelve `{ target, absolute }` solo si cae dentro del workspace. */
async function resolveWorkspaceTarget(ctx, filePath, exec) {
  if (typeof filePath !== 'string' || filePath === '' || typeof ctx?.fs?.resolve !== 'function') return undefined;
  const cwd = sessionCwd(ctx, exec);
  const target = await ctx.fs.resolve(filePath, { ...(cwd === undefined ? {} : { cwd }), signal: exec?.signal });
  const absolute = path.isAbsolute(target.displayPath) ? target.displayPath : path.resolve(cwd ?? '', target.displayPath);
  return insideWorkspace(cwd, absolute) ? { target, absolute } : undefined;
}

/** Relanza `error` agregando `hint` debajo, preservando `code` y `cause`. */
function rethrowWithHint(error, hint) {
  if (!hint) throw error;
  const better = new Error(`${error.message}\n${hint}`, { cause: error });
  if (error?.code !== undefined) Object.assign(better, { code: error.code });
  throw better;
}

/** Envuelve `def.execute` para anexar una pista accionable cuando `computeHint(error, args, exec)` devuelve texto. */
function wrapErrorHint(def, computeHint) {
  const hostExecute = def.execute;
  def.execute = async function(args, exec) {
    try {
      return await hostExecute.call(this, args, exec);
    } catch (error) {
      rethrowWithHint(error, await computeHint(error, args, exec));
    }
  };
  return def;
}

/**
 * @param {any} ctx contexto Cordis.
 * @param {string | undefined} filePath ruta pedida por la herramienta.
 * @param {any} exec ejecución de la herramienta.
 * @returns {Promise<{ content?: string, binary?: boolean } | undefined>} undefined = no hay extracto.
 */
async function readForExcerpt(ctx, filePath, exec) {
  if (typeof ctx?.fs?.readText !== 'function') return undefined;
  try {
    const resolved = await resolveWorkspaceTarget(ctx, filePath, exec);
    if (!resolved) return undefined;
    // Un archivo enorme no entra entero en memoria solo para armar una pista de error: se mira el
    // tamaño antes y, si pasa el tope, no hay extracto (el error lo dice igual).
    const info = typeof ctx.fs.stat === 'function' ? await ctx.fs.stat(resolved.target, exec?.signal) : undefined;
    if (Number.isSafeInteger(info?.size) && info.size > MAX_SCAN_CHARS) return undefined;
    const content = await ctx.fs.readText(resolved.target, exec?.signal);
    return { content: typeof content === 'string' ? content : undefined };
  } catch (error) {
    if (error?.code === 'FS_NOT_TEXT' || /invalid UTF-8|binary file/u.test(String(error?.message))) return { binary: true };
    return undefined;
  }
}

/** Extracto acotado del archivo actual para el error (pista + extracto ≤ MAX_EXCERPT_CHARS), o ''. */
async function excerptForEdit(ctx, args, exec) {
  const oldString = args?.old_string;
  if (typeof oldString !== 'string' || oldString === '') return '';
  const file = await readForExcerpt(ctx, args?.file_path, exec);
  if (file === undefined) return '';
  if (file.binary === true) return BINARY_EXCERPT;
  // El extracto no puede comerse el tope: la pista, la línea que lo presenta y el cierre ya gastan parte.
  const room = Math.max(400, MAX_EXCERPT_CHARS - notReadHint(args?.file_path).length - 200);
  return currentFileExcerpt(file.content ?? '', oldString, { maxCandidates: 1, maxChars: room }).text;
}

/** `edit`: «file has not been read» suma pista y extracto acotado del archivo actual. */
export function addNotReadHint(def, ctx) {
  return wrapErrorHint(def, async (error, args, exec) => (
    NOT_OBSERVED(error) ? notReadHint(args?.file_path, await excerptForEdit(ctx, args, exec)) : ''
  ));
}

/** `write`: sobrescribir un archivo existente sin leer. */
export function addWriteNotReadHint(def) {
  return wrapErrorHint(def, (error, args) => (NOT_OBSERVED(error) ? writeNotReadHint(args?.file_path) : ''));
}

/** `write`: paridad con `edit` para `FS_STALE_VERSION`. */
export function addWriteStaleHint(def) {
  return wrapErrorHint(def, (error, args) => (STALE(error) ? writeStaleHint(args?.file_path) : ''));
}

/** `edit`: pistas accionables para binario y `old_string === new_string`. */
export function addEditGuards(def) {
  return wrapErrorHint(def, (error, args) => {
    const message = String(error?.message ?? '');
    if (error?.code === 'FS_NOT_TEXT' || /invalid UTF-8|binary file/u.test(message)) return BINARY_EXCERPT;
    if (typeof args?.old_string === 'string' && typeof args?.new_string === 'string' && args.old_string === args.new_string) {
      return 'si era borrar, `new_string: ""`; si era renombrar, cambia el contexto de `old_string`';
    }
    return '';
  });
}

/** `edit`: si el archivo cambió entre la lectura y el reemplazo, recuerda releer o `ifStale: "apply"`. */
export function addStaleHint(def) {
  return wrapErrorHint(def, (error, args) => (STALE(error) ? staleHint(args?.file_path) : ''));
}

/** Lee a lo sumo un carácter de más que el tope de la pista: un archivo enorme no entra entero en memoria. */
export function readTextForHint(file, maxChars = MAX_SCAN_CHARS) {
  const fd = fs.openSync(file, 'r');
  try {
    const toRead = Math.min(fs.fstatSync(fd).size, maxChars + 1);
    const buf = Buffer.alloc(toRead);
    const n = fs.readSync(fd, buf, 0, toRead, 0);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function wrapEditFileHint(def, ctx, readText, matchError, buildHint) {
  return wrapErrorHint(def, async (error, args, exec) => {
    if (!matchError(error) || typeof args?.file_path !== 'string' || typeof args?.old_string !== 'string' || args.old_string === '') return '';
    try {
      const resolved = await resolveWorkspaceTarget(ctx, args.file_path, exec);
      return resolved ? buildHint(readText(resolved.absolute), args.old_string) : '';
    } catch {
      return '';
    }
  });
}

/** `edit`: pista y extracto cuando `old_string` no se encuentra. */
export function addNotFoundHint(def, ctx, readText = readTextForHint) {
  return wrapEditFileHint(
    def,
    ctx,
    readText,
    (error) => error?.code === 'FS_EDIT_NOT_FOUND' || /old_string was not found/u.test(String(error?.message)),
    notFoundHint,
  );
}

/** `edit`: pista y apariciones cuando `old_string` es ambiguo. */
export function addAmbiguousHint(def, ctx, readText = readTextForHint) {
  return wrapEditFileHint(
    def,
    ctx,
    readText,
    (error) => error?.code === 'FS_AMBIGUOUS_EDIT' || /matched \d+ times/u.test(String(error?.message)),
    ambiguousHint,
  );
}

/**
 * `edit` con replace_all: el host solo decía «All occurrences were successfully replaced», sin cuántas. El
 * modelo no sabía si cambió 1 o 40 (y un renombrado parcial pasaba por bueno). Se cuentan en `before`, que
 * es el texto del host con finales LF, con el old_string normalizado igual.
 */
export function addReplaceCount(def) {
  const hostRender = def.output?.render;
  if (typeof hostRender !== 'function') return def;
  def.output.render = (args, value) => {
    const blocks = hostRender(args, value);
    if (args?.replace_all !== true || typeof value?.before !== 'string' || typeof args?.old_string !== 'string' || args.old_string === '') return blocks;
    const count = occurrences(value.before, normalizeEol(args.old_string));
    if (count < 1) return blocks;
    return [{ type: 'text', text: `The file ${value.path} has been updated: ${count} occurrence${count === 1 ? '' : 's'} replaced.` }];
  };
  return def;
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx, config = {}) {
  const { overrides, ...hostConfig } = config;
  const resolved = fsHost.Config(hostConfig);
  const caps = { limit: resolved.readLimit, maxBytes: resolved.readMaxBytes, maxLineLength: resolved.readMaxLineLength };
  const dynamicReadOverride = {
    ...FS_OVERRIDES.read,
    description: FS_OVERRIDES.read.description.replace('up to 2000 lines', `up to ${caps.limit} lines`),
    parameters: { ...FS_OVERRIDES.read.parameters, limit: `Max lines (default ${caps.limit}).` },
  };
  const table = { ...FS_OVERRIDES, read: dynamicReadOverride, ...(overrides ?? {}) };
  // 0.3.x: la fila `fs-observation-policy` de dsh-base viene desactivada; sin ella `edit`/`write` dejan de
  // exigir lectura previa. El envoltorio reemplaza a `tool-fs`, así que monta la misma política (0.2 la traía
  // activa). En fixtures sin Cordis (`schema-size.mjs`) no hay `plugin`.
  if (typeof ctx.plugin === 'function') {
    ctx.plugin(fsObservationPolicy);
    // Un cambio de solo metadatos (permisos del sandbox) no invalida una lectura (observed-content.js).
    trackObservedContent(ctx);
  }
  fsHost.apply(wrapContext(ctx, {
    register: (def, register) => {
      const adjusted = overrideDefinition(def, table[def.name]);
      if (def.name === 'write') addPowerShellBom(adjusted, ctx);
      if (def.name === 'write') addWriteNotReadHint(adjusted);
      if (def.name === 'write') addWriteStaleHint(adjusted);
      if (def.name === 'edit') addNotFoundHint(adjusted, ctx);
      if (def.name === 'edit') addAmbiguousHint(adjusted, ctx);
      if (def.name === 'edit') addNotReadHint(adjusted, ctx);
      if (def.name === 'edit') addEditGuards(adjusted);
      if (def.name === 'edit') addStaleHint(adjusted);
      if (def.name === 'edit') addWhitespaceMatch(adjusted, ctx);
      if (def.name === 'edit') addStaleRetry(adjusted, ctx);
      if (def.name === 'edit') addBomPreservation(adjusted, ctx);
      if (def.name === 'edit') addReplaceCount(adjusted);
      if (def.name === 'apply_patch') addPatchBomPreservation(adjusted, ctx);
      if (def.name === 'write' || def.name === 'edit') coordinateFileTool(adjusted, (file, exec) => resolveSessionPath(file, exec, ctx));
      const dispose = register(def.name === 'read' ? addReadHints(extendRead(adjusted, ctx, caps), ctx) : adjusted);
      if (def.name !== 'edit') return dispose;
      // `multi_edit` vive y muere con el `edit` del host (y delega en su execute, que ya preserva el BOM): si edit se retira, multi_edit también.
      const disposeMulti = register(coordinateFileTool(buildMultiEditDefinition(def, defineTool, { ctx }), (file, exec) => resolveSessionPath(file, exec, ctx)));
      return () => {
        try { if (typeof disposeMulti === 'function') disposeMulti(); } finally { if (typeof dispose === 'function') dispose(); }
      };
    },
  }), resolved);
}
