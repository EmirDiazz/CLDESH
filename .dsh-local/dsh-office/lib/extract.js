// `read` de documentos de Office con las CLI de ArtCraft: .docx → Markdown (WordCraft), .xlsx → una
// tabla alineada por hoja (GridCraft), .pptx → esquema y notas del orador (DeckCraft). Lo usa el `read`
// de dsh-extra-tools igual que pdftotext para los PDF: ruta local, sin pasar por el motor MCP.
import { execFile as nodeExecFile } from 'node:child_process';
import nodeFs from 'node:fs';
import { officeTempDir, removeTemp } from './tmp.js';
import path from 'node:path';
import { APPS } from './catalog.js';
import { craftEnv, loadInstall, accessDeniedHint } from './install.js';

export const MAX_SHEETS = 20;
export const MAX_ROWS_PER_SHEET = 500;
const TIMEOUT_MS = 60000;

/** 'wordcraft' | 'gridcraft' | 'deckcraft' | undefined, por extensión. */
export function officeAppOf(filePath) {
  const ext = path.extname(String(filePath ?? '')).slice(1).toLowerCase();
  if (!ext) return undefined;
  return Object.values(APPS).find(app => app.readExtensions.includes(ext))?.id;
}

function run(execFile, file, args, signal) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { env: craftEnv(), windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, signal, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || error.message).trim().split(/\r?\n/).slice(-3).join(' | ');
        accessDeniedHint(file, detail).then((hint) => reject(new Error(`la app ${path.basename(file)} no pudo completar "${args[0]}": ${detail}; revisa que el archivo no esté dañado ni abierto en otra aplicación.${hint}`)));
      } else resolve(stdout);
    });
  });
}

/** "B2:F15" → { col: 'B', first: 2, last: 15, endCol: 'F' } */
export function parseUsedRange(range) {
  const match = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(String(range ?? '').toUpperCase());
  if (!match) return undefined;
  return { col: match[1], first: Number(match[2]), endCol: match[3] ?? match[1], last: Number(match[4] ?? match[2]) };
}

function formatWordHeader(info) {
  const fallback = '[shown as Markdown by WordCraft; edit it with the word tool]';
  if (!info || typeof info !== 'object') return fallback;
  const { pages, words, paragraphs, sections, comments, trackChanges, properties } = info;
  if (!Number.isInteger(pages) || !Number.isInteger(words) || !Number.isInteger(paragraphs)) return fallback;
  const parts = [
    `${pages} page${pages === 1 ? '' : 's'}`,
    `${words} word${words === 1 ? '' : 's'}`,
    `${paragraphs} paragraph${paragraphs === 1 ? '' : 's'}`,
  ];
  if (Number.isInteger(sections) && sections > 1) parts.push(`${sections} sections`);
  if (Number.isInteger(comments) && comments > 0) parts.push(`${comments} comment${comments === 1 ? '' : 's'} (included below)`);
  if (trackChanges === true) parts.push('track changes on');
  const title = typeof properties?.title === 'string' ? properties.title.trim() : '';
  if (title) parts.push(`title: ${JSON.stringify(title.slice(0, 80))}`);
  return `[Word document: ${parts.join(', ')}; shown as Markdown by WordCraft; edit it with the word tool]`;
}

async function wordLines(cli, local, { execFile, fs, signal }) {
  const dir = await officeTempDir('dsh-office-');
  try {
    const out = path.join(dir, 'document.md');
    const [convertRes, infoRes] = await Promise.allSettled([
      run(execFile, cli, ['convert', local, out, '--markup'], signal),
      run(execFile, cli, ['info', local], signal),
    ]);
    if (convertRes.status === 'rejected') throw convertRes.reason;
    let info;
    if (infoRes.status === 'fulfilled') {
      try { info = JSON.parse(infoRes.value); } catch { info = undefined; }
    }
    const text = await fs.promises.readFile(out, 'utf8');
    return [formatWordHeader(info), ...text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n')];
  } finally {
    await removeTemp(dir, { fs });
  }
}

/** Hojas leídas a la vez con `cat` (procesos cortos; antes iban de a una). */
export const SHEET_CONCURRENCY = 4;

/** Como Promise.all pero con a lo sumo `limit` tareas a la vez; conserva el orden. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Math.min(Math.max(1, limit), items.length);
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  return out;
}

async function sheetLines(cli, local, { execFile, signal }) {
  const infoText = await run(execFile, cli, ['info', local, '--json'], signal);
  let info;
  try {
    info = JSON.parse(infoText);
  } catch (error) {
    throw new Error('No se pudo leer la estructura del archivo de Office (salida JSON inválida de GridCraft al pedir la información del libro). Revisa que el archivo no esté dañado ni abierto en otra aplicación.', { cause: error });
  }
  const sheets = Array.isArray(info?.sheets) ? info.sheets : [];
  const lines = [`[workbook with ${sheets.length} sheet${sheets.length === 1 ? '' : 's'}, values as displayed; formulas and edits with the excel tool]`];
  // Una CLI por hoja, hasta SHEET_CONCURRENCY a la vez (8 hojas: 271 ms → 105 ms con los motores reales).
  const blocks = await mapLimit(sheets.slice(0, MAX_SHEETS), SHEET_CONCURRENCY, async (sheet) => {
    const used = parseUsedRange(sheet.usedRange);
    const extras = [
      sheet.charts?.length ? `${sheet.charts.length} chart${sheet.charts.length === 1 ? '' : 's'}` : '',
      sheet.tables?.length ? `${sheet.tables.length} table${sheet.tables.length === 1 ? '' : 's'}` : '',
      sheet.visibility && sheet.visibility !== 'Visible' ? String(sheet.visibility).toLowerCase() : '',
    ].filter(Boolean);
    const block = [`=== sheet "${sheet.name}"${sheet.usedRange ? ` (${sheet.usedRange})` : ' (empty)'}${extras.length ? `, ${extras.join(', ')}` : ''} ===`];
    if (!used) return block;
    const args = ['cat', local, '--sheet', String(sheet.name)];
    let clipped = false;
    if (used.last - used.first + 1 > MAX_ROWS_PER_SHEET) {
      args.push('--range', `${used.col}${used.first}:${used.endCol}${used.first + MAX_ROWS_PER_SHEET - 1}`);
      clipped = true;
    }
    const table = (await run(execFile, cli, args, signal)).replace(/\r\n/g, '\n').replace(/\n+$/, '');
    block.push(...table.split('\n'));
    if (clipped) {
      // El rango exacto del tramo siguiente, para que el modelo no tenga que calcularlo.
      const next = used.first + MAX_ROWS_PER_SHEET;
      const range = `${used.col}${next}:${used.endCol}${Math.min(used.last, next + MAX_ROWS_PER_SHEET - 1)}`;
      block.push(`[rows ${used.first}–${next - 1} of ${used.first}–${used.last}; next rows: excel read_range ${JSON.stringify({ sheet: String(sheet.name), range })}]`);
    }
    return block;
  });
  for (const block of blocks) lines.push(...block);
  if (sheets.length > MAX_SHEETS) lines.push(`[${sheets.length - MAX_SHEETS} more sheets not shown]`);
  return lines;
}

async function deckLines(cli, local, { execFile, fs, signal }) {
  const dir = await officeTempDir('dsh-office-');
  const localAbort = new AbortController();
  const childSignal = signal ? AbortSignal.any([signal, localAbort.signal]) : localAbort.signal;
  let info;
  let outline;
  let infoTask;
  let convertTask;
  try {
    const out = path.join(dir, 'outline.md');
    infoTask = run(execFile, cli, ['info', local], childSignal);
    convertTask = run(execFile, cli, ['convert', local, out], childSignal);
    let infoText;
    try {
      [infoText] = await Promise.all([infoTask, convertTask]);
    } catch (error) {
      localAbort.abort(error);
      await Promise.allSettled([infoTask, convertTask]);
      throw error;
    }
    try {
      info = JSON.parse(infoText);
    } catch (error) {
      throw new Error('No se pudo leer la estructura del archivo de Office (salida JSON inválida de DeckCraft al pedir la información de la presentación). Revisa que el archivo no esté dañado ni abierto en otra aplicación.', { cause: error });
    }
    outline = (await fs.promises.readFile(out, 'utf8')).replace(/\r\n/g, '\n').replace(/\n+$/, '');
  } finally {
    localAbort.abort();
    await Promise.allSettled([infoTask, convertTask].filter(Boolean));
    await removeTemp(dir, { fs });
  }
  const slides = Array.isArray(info?.slides) ? info.slides : [];
  const size = Array.isArray(info?.slideSize) ? `, ${info.slideSize.join('×')} pt` : '';
  const lines = [`[presentation with ${slides.length} slide${slides.length === 1 ? '' : 's'}${size}; slide indices are 0-based (slide 0 is the first), matching the powerpoint tool; outline below, edit with the powerpoint tool]`];
  lines.push(...(outline ? outline.split('\n') : ['(no text)']));
  // El índice va como lo usa la herramienta `powerpoint` (catalog.js): desde 0, no desde 1. Sin `index`
  // informado, el orden de la lista.
  const numbered = slides.map((s, position) => ({ slide: s, index: Number.isInteger(s.index) ? s.index : position }));
  const titles = numbered.map(({ slide: s, index }) => `slide ${index}${s.title ? ` "${s.title}"` : ''}${s.hidden ? ' (hidden)' : ''}`);
  lines.push('--- slides ---', ...titles);
  const notes = numbered.filter(({ slide: s }) => typeof s.notes === 'string' && s.notes.trim());
  if (notes.length) {
    lines.push('--- speaker notes ---');
    for (const { slide: s, index } of notes) lines.push(`slide ${index}: ${s.notes.replace(/\s*\n\s*/g, ' ')}`);
  }
  return lines;
}

/**
 * Texto de un documento de Office, en renglones (sin numerar).
 * @param {string} local ruta local del archivo
 * @param {{ app?: string, signal?: AbortSignal, install?: import('./install.js').CraftInstall,
 *   execFile?: Function, fs?: typeof nodeFs }} [options]
 * @returns {Promise<string[]>}
 */
export async function officeTextLines(local, { app = officeAppOf(local), signal, install = loadInstall(), execFile = nodeExecFile, fs = nodeFs } = {}) {
  const entry = app ? install.apps[app] : undefined;
  if (!app) throw new Error(`"${local}" no es un documento de Office: read abre .docx/.dotx/.doc/.odt/.rtf, .xlsx/.xlsm/.xls/.xlsb/.ods o .pptx`);
  if (!entry) throw new Error(`no puedo leer ${path.extname(local)} porque ${APPS[app].label} no está instalado; instálalo con scripts/install-craft.ps1 en el perfil web de CLDESH y vuelve a intentarlo${install.error ? ` (detalle: ${install.error})` : ''}`);
  const deps = { execFile, fs, signal };
  if (app === 'wordcraft') return wordLines(entry.cli, local, deps);
  if (app === 'gridcraft') return sheetLines(entry.cli, local, deps);
  return deckLines(entry.cli, local, deps);
}
