// Operaciones sobre las carpetas de Drive, sin herramientas ni host: listar, buscar, leer, describir,
// escribir, crear carpetas y copiar. Todo pasa por `confine` y por los topes de `limits`. Asíncrono a
// propósito: Drive para escritorio puede tardar (archivos solo en línea) y un recorrido síncrono
// congelaría el host.
import { randomUUID } from 'node:crypto';
import nodeFs from 'node:fs';
import path from 'node:path';
import { BLOCKED_NAMES, DrivePathError, confine } from './paths.js';
import { APPS } from '../../dsh-office/lib/catalog.js';
import { MAX_SHORTCUT_BYTES, parseShortcut, shortcutKindOf, shortcutNotice } from './gdoc.js';

export const DEFAULT_LIMITS = Object.freeze({
  listMax: 200,
  listDefault: 100,
  searchMaxResults: 100,
  searchDefaultResults: 50,
  searchMaxDirs: 5000,
  searchMaxDepth: 12,
  searchSeconds: 20,
  contentMaxFiles: 200,
  contentMaxBytes: 1024 * 1024,
  readMaxBytes: 2 * 1024 * 1024,
  readMaxLines: 2000,
  lineMaxChars: 2000,
  documentMaxBytes: 50 * 1024 * 1024,
  writeMaxBytes: 10 * 1024 * 1024,
  copyMaxBytes: 200 * 1024 * 1024,
});

export function limitsFrom(config = {}) {  const out = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    const value = config[key];
    if (!Number.isFinite(value) || value <= 0) continue;
    if (key === 'searchSeconds') out[key] = value;
    else if (value >= 1 && value <= Number.MAX_SAFE_INTEGER) out[key] = Math.floor(value);
  }
  return out;
}

const OFFICE_OR_PDF = new Set(['.pdf', '.ppt', ...Object.values(APPS).flatMap(app => app.readExtensions.map(ext => `.${ext}`))]);
const compareNames = new Intl.Collator('es', { sensitivity: 'base' }).compare;
const throwIfAborted = (signal) => { if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('aborted'); };

function kindOf(dirent, name) {
  if (dirent.isSymbolicLink?.()) return 'link';
  if (dirent.isDirectory()) return 'dir';
  if (shortcutKindOf(name)) return 'google-shortcut';
  return dirent.isFile() ? 'file' : 'other';
}

/** Unidades detectadas, para `drive_list` sin ruta. */
export function describeRoots(roots) {
  return roots.map((root) => ({
    id: root.id,
    path: root.path,
    source: root.source,
    ...(root.account ? { account: root.account } : {}),
    ...(root.label ? { label: root.label } : {}),
    folders: [...root.markers, ...root.shared],
  }));
}

/**
 * Lista una carpeta. Las entradas van ordenadas (carpetas primero, luego por nombre) y paginadas.
 */
export async function listFolder(roots, requested, { offset = 0, limit, limits = DEFAULT_LIMITS, fs = nodeFs, signal, readDecision } = {}) {
  const { real, absolute } = confine(roots, requested, { fs });
  const stat = await fs.promises.stat(real).catch(() => undefined);
  if (!stat) throw new DrivePathError(`not found: ${absolute}`);
  if (!stat.isDirectory()) throw new DrivePathError(`not a folder: ${absolute} (use drive_info or drive_read)`);
  throwIfAborted(signal);
  const dirents = await fs.promises.readdir(real, { withFileTypes: true });
  const visible = dirents.filter((d) => {
    if (BLOCKED_NAMES.has(d.name.toLowerCase())) return false;
    if (typeof readDecision === 'function') {
      const shownDecision = readDecision(path.join(absolute, d.name));
      const realDecision = real === absolute ? undefined : readDecision(path.join(real, d.name));
      if (shownDecision === 'deny' || shownDecision === 'ask' || realDecision === 'deny' || realDecision === 'ask') return false;
    }
    return true;
  });
  visible.sort((a, b) => (Number(b.isDirectory()) - Number(a.isDirectory())) || compareNames(a.name, b.name));
  const size = Math.min(Math.max(1, Number.isInteger(limit) ? limit : limits.listDefault), limits.listMax);
  const start = Math.max(0, Number.isInteger(offset) ? offset : 0);
  const page = visible.slice(start, start + size);
  // Hasta 8 metadatos a la vez: una página de 100 archivos en Drive no espera uno por uno.
  // El orden de la página no cambia.
  const entries = await mapLimit(page, 8, async (dirent) => {
    throwIfAborted(signal);
    const kind = kindOf(dirent, dirent.name);
    const entry = { name: dirent.name, kind };
    if (kind === 'file' || kind === 'google-shortcut') {
      const info = await fs.promises.stat(path.join(real, dirent.name)).catch(() => undefined);
      if (info) { entry.size = info.size; entry.modified = info.mtime.toISOString(); }
    }
    return entry;
  });
  const next = start + page.length < visible.length ? start + page.length : undefined;
  return { path: absolute, total: visible.length, offset: start, entries, ...(next !== undefined ? { nextOffset: next } : {}) };
}

/** `*.pdf`, `informe*`, `*acta?2026*` → RegExp sin distinguir mayúsculas, contra el NOMBRE. */
export function nameMatcher(pattern) {
  const text = typeof pattern === 'string' ? pattern.trim() : '';
  if (!text) return () => true;
  if (!/[*?]/u.test(text)) {
    const needle = text.toLowerCase();
    return (name) => name.toLowerCase().includes(needle);
  }
  const source = text.split('').map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[\\^$.+()[\]{}|]/gu, '\\$&'))).join('');
  const regex = new RegExp(`^${source}$`, 'iu');
  return (name) => regex.test(name);
}

function utf16Bom(buffer) {
  return buffer.length >= 2 && ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff));
}

function looksBinary(buffer) {
  const head = buffer.subarray(0, Math.min(buffer.length, 8192));
  if (utf16Bom(head)) return false;
  return head.includes(0);
}

export function decodeText(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString('utf16le');
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const end = buffer.length - buffer.length % 2;
    return Buffer.from(buffer.subarray(2, end)).swap16().toString('utf16le');
  }
  return buffer.toString('utf8').replace(/^﻿/u, '');
}

const FIND_CHUNK = 64 * 1024;

function matchUtf8Line(raw, lineNo, needle) {
  let slice = raw;
  if (slice.length && slice[slice.length - 1] === 0x0d) slice = slice.subarray(0, -1);
  let text = slice.toString('utf8');
  if (lineNo === 1 && text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text.toLowerCase().includes(needle) ? { line: lineNo, text: text.trim().slice(0, 200) } : undefined;
}

/**
 * Primera línea que contiene `needle` (ya en minúsculas), sin leer el resto del archivo.
 * `binary` si los primeros 8 KB parecen binarios. `utf16` si hay que decodificar el archivo entero.
 */
export async function findTextLine(fs, file, needle, maxBytes) {
  const handle = await fs.promises.open(file, 'r');
  try {
    let offset = 0;
    let pending = Buffer.alloc(0);
    let lineNo = 0;
    let sawNewline = false;
    while (offset < maxBytes) {
      const buf = Buffer.alloc(Math.min(FIND_CHUNK, maxBytes - offset));
      const { bytesRead } = await handle.read(buf, 0, buf.length, offset);
      if (!bytesRead) break;
      offset += bytesRead;
      const data = Buffer.concat([pending, buf.subarray(0, bytesRead)]);
      if (offset === bytesRead && utf16Bom(data)) return { utf16: true };
      if (offset === bytesRead && looksBinary(data.subarray(0, Math.min(8192, data.length)))) return { binary: true };
      let start = 0;
      for (let i = 0; i < data.length; i += 1) {
        if (data[i] !== 0x0a) continue;
        sawNewline = true;
        lineNo += 1;
        const hit = matchUtf8Line(data.subarray(start, i), lineNo, needle);
        if (hit) return hit;
        start = i + 1;
      }
      pending = data.subarray(start);
    }
    if (pending.length && (sawNewline || lineNo === 0)) {
      lineNo += 1;
      const hit = matchUtf8Line(pending, lineNo, needle);
      if (hit) return hit;
    }
    return {};
  } finally {
    await handle.close();
  }
}

async function readHead(fs, file, maxBytes) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Busca por nombre (y opcionalmente por texto dentro de archivos de texto). No sigue enlaces ni junctions.
 * Topes: resultados, carpetas recorridas, profundidad, tiempo, archivos y bytes leídos para el contenido.
 */
export async function searchDrive(roots, { path: requested, pattern, content, maxResults, limits = DEFAULT_LIMITS, fs = nodeFs, signal, now = Date.now, readDecision } = {}) {
  throwIfAborted(signal);
  const starts = requested !== undefined ? [confine(roots, requested, { fs })] : roots.map((root) => ({ root, real: root.path, absolute: root.path }));
  if (!starts.length) throw new DrivePathError('no Google Drive roots detected');
  const matches = nameMatcher(pattern);
  const needle = typeof content === 'string' && content.trim() ? content.trim().toLowerCase() : undefined;
  const decisionOf = typeof readDecision === 'function'
    ? (shownPath, realPath) => {
      const a = readDecision(shownPath);
      if (a === 'deny') return 'deny';
      const b = realPath !== shownPath ? readDecision(realPath) : undefined;
      if (b === 'deny') return 'deny';
      return a ?? b;
    }
    : undefined;
  const wanted = Math.min(Math.max(1, Number.isInteger(maxResults) ? maxResults : limits.searchDefaultResults), limits.searchMaxResults);
  const deadline = now() + limits.searchSeconds * 1000;
  const results = [];
  const stops = new Set();
  let dirs = 0;
  let contentFiles = 0;
  let skippedLarge = 0;
  let skippedBinary = 0;
  let skippedOfficeOrPdf = 0;
  let queue = [];
  for (const start of starts) {
    const startDecision = decisionOf?.(start.absolute, start.real);
    if (startDecision === 'deny' || startDecision === 'ask') continue;
    queue.push({ real: start.real, shown: start.absolute, depth: 0 });
  }
  // Índice en vez de shift(): con muchas carpetas, sacar la primera copiaba el resto cada vez.
  // Cada tanto se tira el prefijo ya visitado para no dejar miles de huecos en memoria.
  let head = 0;
  while (head < queue.length && results.length < wanted) {
    throwIfAborted(signal);
    if (now() > deadline) { stops.add('time'); break; }
    if (dirs >= limits.searchMaxDirs) { stops.add('folders'); break; }
    const { real, shown, depth } = queue[head];
    queue[head] = undefined;
    head += 1;
    ({ queue, head } = dropVisited(queue, head));
    dirs += 1;
    let dirents;
    try { dirents = await fs.promises.readdir(real, { withFileTypes: true }); } catch { continue; }
    dirents.sort((a, b) => compareNames(a.name, b.name));
    for (const dirent of dirents) {
      if (results.length >= wanted) { stops.add('results'); break; }
      throwIfAborted(signal);
      const lower = dirent.name.toLowerCase();
      if (BLOCKED_NAMES.has(lower) || dirent.isSymbolicLink?.()) continue;
      const childReal = path.join(real, dirent.name);
      const childShown = path.join(shown, dirent.name);
      const entryDecision = decisionOf?.(childShown, childReal);
      if (entryDecision === 'deny' || entryDecision === 'ask') continue;
      if (dirent.isDirectory()) {
        if (depth + 1 <= limits.searchMaxDepth) queue.push({ real: childReal, shown: childShown, depth: depth + 1 });
        else stops.add('depth');
        if (!needle && matches(dirent.name)) results.push({ path: childShown, kind: 'dir' });
        continue;
      }
      if (!dirent.isFile() || !matches(dirent.name)) continue;
      if (!needle) { results.push({ path: childShown, kind: kindOf(dirent, dirent.name) }); continue; }
      if (shortcutKindOf(dirent.name)) continue;
      if (OFFICE_OR_PDF.has(path.extname(lower))) { skippedOfficeOrPdf += 1; continue; }
      if (contentFiles >= limits.contentMaxFiles) { stops.add('content-files'); continue; }
      if (now() > deadline) { stops.add('time'); break; }
      const info = await fs.promises.stat(childReal).catch(() => undefined);
      if (!info) continue;
      if (info.size > limits.contentMaxBytes) { skippedLarge += 1; continue; }
      contentFiles += 1;
      let found;
      try { found = await findTextLine(fs, childReal, needle, Math.max(1, info.size)); } catch { continue; }
      if (found.utf16) {
        let buffer;
        try { buffer = await readHead(fs, childReal, Math.max(1, info.size)); } catch { continue; }
        if (looksBinary(buffer)) { skippedBinary += 1; continue; }
        const lines = decodeText(buffer).split(/\r?\n/u);
        const at = lines.findIndex((line) => line.toLowerCase().includes(needle));
        if (at !== -1) results.push({ path: childShown, kind: 'file', line: at + 1, text: lines[at].trim().slice(0, 200) });
        continue;
      }
      if (found.binary) { skippedBinary += 1; continue; }
      if (found.line) results.push({ path: childShown, kind: 'file', line: found.line, text: found.text });
    }
  }
  // Solo es un corte por límite si quedaba cola por recorrer: llegar justo a `wanted` con el árbol
  // recorrido entero es una búsqueda completa, no una interrumpida.
  if (results.length >= wanted && head < queue.length) stops.add('results');
  return {
    results,
    folders: dirs,
    ...(needle ? { contentFilesRead: contentFiles, skippedLarge, skippedBinary, skippedOfficeOrPdf } : {}),
    ...(stops.size ? { stoppedBy: [...stops] } : {}),
  };
}

/** Como Promise.all, con a lo sumo `limit` tareas a la vez. El resultado queda en el orden de `items`. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: workers }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await fn(items[index], index);
    }
  }));
  return out;
}

/** Suelta las carpetas ya visitadas cuando el prefijo muerto pasa de `every`. El orden de lo que queda no cambia. */
export function dropVisited(queue, head, every = 4096) {
  if (head < every) return { queue, head };
  queue.splice(0, head);
  return { queue, head: 0 };
}

/** Metadatos de un archivo o carpeta; para un acceso directo de Google, su enlace. */
export async function infoOf(roots, requested, { fs = nodeFs } = {}) {
  const { real, absolute, root } = confine(roots, requested, { fs });
  const stat = await fs.promises.lstat(real).catch(() => undefined);
  if (!stat) throw new DrivePathError(`not found: ${absolute}`);
  const kind = stat.isSymbolicLink() ? 'link' : stat.isDirectory() ? 'dir' : shortcutKindOf(real) ? 'google-shortcut' : 'file';
  const out = {
    path: absolute,
    root: root.path,
    kind,
    size: stat.size,
    modified: stat.mtime.toISOString(),
    created: stat.birthtime.toISOString(),
  };
  if (kind === 'google-shortcut') {
    const text = stat.size <= MAX_SHORTCUT_BYTES ? decodeText(await readHead(fs, real, Math.max(1, stat.size))) : '';
    const shortcut = parseShortcut(real, text);
    out.shortcut = shortcut;
    out.note = shortcutNotice(real, shortcut);
  }
  return out;
}

/**
 * Entero positivo de un argumento, o el valor por defecto si no vino. Un valor que vino mal (texto,
 * cero, negativo, decimal) se rechaza: caer al valor por defecto devolvía otra página sin avisar.
 */
function positiveInt(value, name, fallback) {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || value < 1) throw new DrivePathError(`${name} must be a positive whole number: ${JSON.stringify(value)}`);
  return value;
}

/**
 * Texto de un archivo. `.gdoc` y compañía → aviso con el enlace (sin contenido). Office y PDF → los
 * extractores del perfil (`dsh-office/extract`, `read-formats` de dsh-extra-tools), cargados al usarlos.
 */
export async function readDriveFile(roots, requested, { offset = 1, limit, pages, limits = DEFAULT_LIMITS, fs = nodeFs, signal, extractors = defaultExtractors } = {}) {
  const first = positiveInt(offset, 'offset', 1);
  const count = Math.min(positiveInt(limit, 'limit', limits.readMaxLines), limits.readMaxLines);
  const { real, absolute } = confine(roots, requested, { fs });
  const stat = await fs.promises.stat(real).catch(() => undefined);
  if (!stat) throw new DrivePathError(`not found: ${absolute}`);
  if (stat.isDirectory()) throw new DrivePathError(`${absolute} is a folder: use drive_list`);
  const shortcutKind = shortcutKindOf(real);
  if (shortcutKind) {
    const text = stat.size <= MAX_SHORTCUT_BYTES ? decodeText(await readHead(fs, real, Math.max(1, stat.size))) : '';
    const shortcut = parseShortcut(real, text);
    return { path: absolute, format: 'google-shortcut', shortcut, notice: shortcutNotice(real, shortcut), lines: [], totalLines: 0, offset: 1 };
  }
  let all;
  let format = 'text';
  const ext = path.extname(real).toLowerCase();
  // `pages` sólo vale para un PDF: en un .docx o un .txt se ignoraba en silencio y parecía que había
  // leído esas páginas.
  if (pages !== undefined && pages !== null && String(pages).trim() !== '' && ext !== '.pdf') {
    throw new DrivePathError(`pages only applies to PDF files: ${absolute} is ${ext ? `a ${ext} file` : 'not a PDF'}`);
  }
  const office = await extractors.officeApp(real);
  if (office || ext === '.pdf') {
    if (stat.size > limits.documentMaxBytes) throw new DrivePathError(`${absolute} is ${stat.size} bytes; documents above ${limits.documentMaxBytes} bytes are not read`);
    throwIfAborted(signal);
    format = office ? 'office' : 'pdf';
    all = office ? await extractors.office(real, { signal }) : await extractors.pdf(real, { pages, signal });
  } else {
    if (stat.size > limits.readMaxBytes) throw new DrivePathError(`${absolute} is ${stat.size} bytes; text above ${limits.readMaxBytes} bytes is not read (copy a part or use drive_search with content)`);
    const buffer = await readHead(fs, real, Math.max(1, stat.size));
    if (stat.size > 0 && looksBinary(buffer)) throw new DrivePathError(`${absolute} looks binary (${stat.size} bytes); only text, Office and PDF files can be read`);
    all = decodeText(buffer).replace(/\r\n/gu, '\n').split('\n');
    if (all.length && all[all.length - 1] === '') all.pop();
  }
  const lines = all.slice(first - 1, first - 1 + count).map((line) => (line.length > limits.lineMaxChars ? `${line.slice(0, limits.lineMaxChars)}… [line cut]` : line));
  return { path: absolute, format, offset: first, lines, totalLines: all.length };
}

async function loadOfficeExtract() {
  try { return await import('dsh-office/extract'); } catch { return import('../../dsh-office/lib/extract.js'); }
}

export const defaultExtractors = {
  async officeApp(file) {
    try { return (await loadOfficeExtract()).officeAppOf(file); } catch { return undefined; }
  },
  async office(file, { signal } = {}) {
    return (await loadOfficeExtract()).officeTextLines(file, { signal });
  },
  async pdf(file, { pages, signal } = {}) {
    const mod = await import('../../dsh-extra-tools/lib/read-formats.js');
    const binary = mod.findPdfToText();
    if (!binary) throw new Error('reading PDF needs pdftotext (it comes with Git for Windows; DSH_PDFTOTEXT sets it by hand)');
    const range = mod.parsePages(pages);
    const text = await mod.runPdfToText(binary, file, range, signal);
    return [`[PDF pages ${range.first}-${range.last}; ask for others with pages]`, ...text.replace(/\r\n/gu, '\n').replace(/\f/gu, '\n').replace(/\n+$/u, '').split('\n')];
  },
};

/** Dónde puede tocar `drive_copy`: las raíces de Drive y la carpeta del chat. */
export function copyScopes(roots, cwd) {
  const scopes = [...roots];
  if (typeof cwd === 'string' && path.isAbsolute(cwd)) scopes.push({ id: 'workspace', path: cwd, source: 'workspace', markers: [], shared: [] });
  return scopes;
}

/** Publica el texto completo de una vez, sin reemplazar por defecto. */
export async function writeDriveFile(roots, requested, content, { overwrite = false, limits = DEFAULT_LIMITS, fs = nodeFs } = {}) {
  if (typeof content !== 'string') throw new DrivePathError('content must be text');
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > limits.writeMaxBytes) throw new DrivePathError(`content is ${bytes} bytes; the limit is ${limits.writeMaxBytes}`);
  const { real, absolute, exists } = confine(roots, requested, { fs });
  if (shortcutKindOf(real)) throw new DrivePathError('Google shortcut files (.gdoc, .gsheet…) are managed by Drive and cannot be written');
  const parent = await fs.promises.stat(path.dirname(real)).catch(() => undefined);
  if (!parent?.isDirectory()) throw new DrivePathError(`the folder does not exist: ${path.dirname(absolute)}`);
  if (exists) {
    const stat = await fs.promises.stat(real);
    if (stat.isDirectory()) throw new DrivePathError(`${absolute} is a folder`);
    if (!overwrite) throw new DrivePathError(`${absolute} already exists; pass overwrite: true to replace it`);
  }
  const temp = path.join(path.dirname(real), `.dsh-drive-${randomUUID()}.tmp`);
  let staged = false;
  try {
    const handle = await fs.promises.open(temp, 'wx', 0o600);
    staged = true;
    try { await handle.writeFile(content, 'utf8'); } finally { await handle.close(); }
    if (overwrite) {
      await fs.promises.rename(temp, real);
      staged = false;
    } else {
      // `rename` puede pisar un archivo aparecido mientras se escribía el temporal.
      await fs.promises.link(temp, real);
    }
  } finally {
    if (staged) await fs.promises.unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  return { path: absolute, bytes, replaced: exists };
}

export async function mkdirDriveFolder(roots, requested, { fs = nodeFs } = {}) {
  const { root, absolute, real, exists } = confine(roots, requested, { fs });
  const realRoot = fs.realpathSync.native(root.path);
  const expected = path.resolve(realRoot, path.relative(root.path, absolute));
  if (path.relative(expected, real)) throw new DrivePathError('cannot create a folder through a link or junction');
  if (exists) throw new DrivePathError(`${absolute} already exists`);
  const parent = await fs.promises.stat(path.dirname(real)).catch(() => undefined);
  if (!parent?.isDirectory()) throw new DrivePathError(`the parent folder does not exist: ${path.dirname(absolute)}`);
  await fs.promises.mkdir(real);
  return { path: absolute, created: true };
}

/** Copia un archivo entre Drive y la carpeta del chat (o dentro de Drive). Al menos un lado es Drive. */
export async function copyDriveFile(roots, cwd, source, destination, { overwrite = false, limits = DEFAULT_LIMITS, fs = nodeFs } = {}) {
  const scopes = copyScopes(roots, cwd);
  const from = confine(scopes, source, { fs });
  const to = confine(scopes, destination, { fs });
  if (from.root.source === 'workspace' && to.root.source === 'workspace') throw new DrivePathError('one side of drive_copy must be inside Google Drive');
  if (shortcutKindOf(from.real)) throw new DrivePathError(`${from.absolute} is a Google shortcut: copying it copies only the pointer, not the document`);
  if (shortcutKindOf(to.real)) throw new DrivePathError('cannot create Google shortcut files (.gdoc, .gsheet…)');
  const stat = await fs.promises.stat(from.real).catch(() => undefined);
  if (!stat?.isFile()) throw new DrivePathError(`not a file: ${from.absolute}`);
  if (stat.size > limits.copyMaxBytes) throw new DrivePathError(`${from.absolute} is ${stat.size} bytes; the copy limit is ${limits.copyMaxBytes}`);
  const parent = await fs.promises.stat(path.dirname(to.real)).catch(() => undefined);
  if (!parent?.isDirectory()) throw new DrivePathError(`the folder does not exist: ${path.dirname(to.absolute)}`);
  if (to.exists) {
    const target = await fs.promises.stat(to.real);
    if (target.isDirectory()) throw new DrivePathError(`${to.absolute} is a folder; give the full file name`);
    if (!overwrite) throw new DrivePathError(`${to.absolute} already exists; pass overwrite: true to replace it`);
  }
  await fs.promises.copyFile(from.real, to.real, overwrite ? 0 : nodeFs.constants.COPYFILE_EXCL);
  return { source: from.absolute, destination: to.absolute, bytes: stat.size, replaced: to.exists };
}
