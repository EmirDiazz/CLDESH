// Formatos que el `read` del host no sabía leer: PDF (texto extraído con el pdftotext que trae Git para
// Windows) y cuadernos .ipynb (celdas con sus salidas). El resultado tiene la MISMA forma que devuelve el
// host ({ path, offset, lines, totalLines }) y se pagina con sus mismas reglas (offset/limit, tope de
// bytes y de largo de línea), así su render y su tarjeta en la interfaz no cambian.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HarnessError } from '@deepseek-ai/dsh-llm';
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools';
import { parseNotebook } from './notebook.js';
import { officeAppOf } from '../../dsh-office/lib/extract.js';

/** Páginas de PDF por llamada (como el Read de Claude Code). */
export const PDF_MAX_PAGES = 20;

/** @returns {'pdf' | 'notebook' | 'office' | undefined} 'office': .docx/.xlsx/.pptx… vía las CLI de dsh-office. */
export function readFormatOf(filePath) {
  if (/\.pdf$/i.test(filePath)) return 'pdf';
  if (/\.ipynb$/i.test(filePath)) return 'notebook';
  if (officeAppOf(filePath)) return 'office';
  return undefined;
}

/**
 * `pages` del modelo ("3", "1-5") → rango 1-based. Sin `pages`: las primeras PDF_MAX_PAGES.
 * @param {unknown} pages
 * @returns {{ first: number, last: number, explicit: boolean }}
 */
export function parsePages(pages) {
  if (pages === undefined) return { first: 1, last: PDF_MAX_PAGES, explicit: false };
  const match = typeof pages === 'string' ? /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(pages) : null;
  if (!match) throw new Error('pages must look like "3" or "1-5"');
  const first = Number(match[1]);
  const last = match[2] === undefined ? first : Number(match[2]);
  if (first < 1 || last < first) throw new Error('pages must be a 1-based range with first <= last');
  if (last - first + 1 > PDF_MAX_PAGES) throw new Error(`pages covers ${last - first + 1} pages; ask for at most ${PDF_MAX_PAGES} per call`);
  return { first, last, explicit: true };
}

/**
 * pdftotext de Git para Windows (mingw64, binario nativo: no usa la memoria compartida de MSYS que el
 * sandbox bloquea). DSH_PDFTOTEXT lo fija a mano.
 * @param {Record<string, string | undefined>} env
 * @param {(file: string) => boolean} exists
 */
export function findPdfToText(env = process.env, exists = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } }) {
  const candidates = [];
  if (typeof env.DSH_PDFTOTEXT === 'string' && env.DSH_PDFTOTEXT.trim() !== '') candidates.push(env.DSH_PDFTOTEXT.trim());
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432, env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs')]
    .filter((root) => typeof root === 'string' && root.trim() !== '');
  for (const root of roots) candidates.push(path.win32.join(root, 'Git', 'mingw64', 'bin', 'pdftotext.exe'));
  // Git en el PATH: <instalación>\cmd\git.exe → <instalación>\mingw64\bin\pdftotext.exe.
  for (const dir of String(env.PATH ?? env.Path ?? '').split(';')) {
    const clean = dir.trim().replace(/^"|"$/g, '');
    if (clean && exists(path.win32.join(clean, 'git.exe'))) candidates.push(path.win32.join(clean, '..', 'mingw64', 'bin', 'pdftotext.exe'));
  }
  return candidates.map((file) => path.win32.normalize(file)).find((file) => exists(file));
}

/** @param {AbortSignal | undefined} signal */
export function pdfAbortError(signal) {
  if (!signal?.aborted) return undefined;
  const error = new HarnessError('tool call aborted', TOOL_ABORTED, { cause: signal.reason });
  error.name = 'AbortError';
  return error;
}

/**
 * Texto de las páginas [first, last] (UTF-8, con el diseño de columnas). Una página fuera del documento
 * devuelve texto vacío: quien llama decide si eso es un error.
 * @param {string} binary @param {string} file @param {{ first: number, last: number }} range
 * @param {AbortSignal} [signal]
 * @param {typeof execFile} [execFileImpl] inyectable solo para pruebas
 * @returns {Promise<string>}
 */
export function runPdfToText(binary, file, { first, last }, signal, execFileImpl = execFile) {
  return new Promise((resolve, reject) => {
    const aborted = pdfAbortError(signal);
    if (aborted) return reject(aborted);
    execFileImpl(binary, ['-f', String(first), '-l', String(last), '-layout', '-enc', 'UTF-8', file, '-'], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000, windowsHide: true, ...(signal ? { signal } : {}),
    }, (error, stdout, stderr) => {
      const aborted = pdfAbortError(signal);
      if (aborted) return reject(aborted);
      if (error) {
        const detail = String(stderr || error.message).trim().split(/\r?\n/)[0];
        const partial = stdout ? ` (after ${stdout.length} characters of partial output)` : '';
        reject(new Error(`could not extract text from the PDF${partial}: ${detail}`));
        return;
      }
      resolve(stdout);
    });
  });
}

/**
 * Salida de pdftotext → renglones con una marca por página. pdftotext separa páginas con \f; una página
 * sin texto (escaneada) llega como "\f", y un rango fuera del documento como "" (0 páginas).
 * @param {string} text @param {number} firstPage
 * @returns {{ lines: string[], pages: number }}
 */
export function pdfTextLines(text, firstPage) {
  if (text === '') return { lines: [], pages: 0 };
  const pages = text.split('\f');
  if (pages.length > 1 && pages.at(-1).trim() === '') pages.pop();
  const lines = [];
  pages.forEach((page, i) => {
    lines.push(`--- page ${firstPage + i} ---`);
    const body = page.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map((line) => line.replace(/\s+$/, ''));
    if (body.length === 1 && body[0] === '') lines.push('(no extractable text on this page: it may be scanned or an image)');
    else lines.push(...body);
  });
  return { lines, pages: pages.length };
}

/** @param {unknown} source */
function sourceText(source) {
  return Array.isArray(source) ? source.join('') : typeof source === 'string' ? source : '';
}

/** Salidas de una celda de código como texto legible; las imágenes se nombran sin volcarlas. */
function outputLines(outputs) {
  const lines = [];
  for (const output of Array.isArray(outputs) ? outputs : []) {
    if (output?.output_type === 'stream') lines.push(...sourceText(output.text).replace(/\n$/, '').split('\n'));
    else if (output?.output_type === 'error') lines.push(`${output.ename ?? 'Error'}: ${output.evalue ?? ''}`);
    else if (output?.data && typeof output.data === 'object') {
      const plain = output.data['text/plain'];
      if (plain !== undefined) lines.push(...sourceText(plain).replace(/\n$/, '').split('\n'));
      for (const mime of Object.keys(output.data)) if (mime.startsWith('image/')) lines.push(`[${mime} image omitted: use read_image on an exported file]`);
    }
  }
  return lines;
}

/**
 * Cuaderno → renglones: cabecera por celda (índice base 0, el mismo que usa notebook_edit), su fuente y,
 * si es código, sus salidas.
 * @param {string} text contenido del .ipynb
 * @returns {string[]}
 */
export function notebookLines(text) {
  const notebook = parseNotebook(text);
  const lines = [];
  notebook.cells.forEach((cell, index) => {
    const type = typeof cell?.cell_type === 'string' ? cell.cell_type : 'unknown';
    const run = type === 'code' && Number.isInteger(cell.execution_count) ? ` (execution ${cell.execution_count})` : '';
    // El id de nbformat 4.5 sirve como cell_id en notebook_edit (no cambia si se insertan celdas antes).
    const id = typeof cell?.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/u.test(cell.id) ? ` id:${cell.id}` : '';
    lines.push(`--- cell ${index} [${type}]${run}${id} ---`);
    const source = sourceText(cell?.source);
    lines.push(...(source === '' ? ['(empty)'] : source.replace(/\n$/, '').split('\n')));
    const outputs = type === 'code' ? outputLines(cell.outputs) : [];
    if (outputs.length > 0) lines.push('--- output ---', ...outputs);
  });
  if (lines.length === 0) lines.push('(notebook has no cells)');
  return lines;
}

/**
 * Sugerencia para el rechazo «offset N is out of range for "ruta" (M lines)» de `read`: qué rango sí se
 * puede pedir. El motivo del host queda primero y la sugerencia va después, separada por `; `, para no
 * cambiar la clave con la que el registro de carencias agrupa estas entradas.
 * @param {number} offset el offset pedido.
 * @param {number} totalLines líneas reales del archivo (las que ya contó quien llama, sin volver a leerlo).
 * @returns {string} la sugerencia, o '' sin un total válido.
 */
export function offsetRangeHint(offset, totalLines) {
  if (!Number.isInteger(totalLines) || totalLines < 0) return '';
  if (totalLines === 0) return 'el archivo está vacío: usa offset 1';
  const total = totalLines === 1 ? 'el archivo tiene 1 línea' : `el archivo tiene ${totalLines} líneas`;
  return `${total}: usa offset ≤ ${totalLines} (o quítalo para empezar por la 1)`;
}

/**
 * Ventana con las reglas del `read` del host: offset 1-based, `limit` renglones, tope de bytes (si se
 * alcanza, se corta y el render del host avisa cómo seguir) y renglones largos recortados.
 * @param {string[]} all @param {{ offset: number, limit: number, maxBytes: number, maxLineLength: number }} request
 * @param {string} displayPath
 * @returns {{ lines: { number: number, text: string }[], totalLines: number }}
 */
export function windowLines(all, { offset, limit, maxBytes, maxLineLength }, displayPath) {
  if (offset > all.length && !(all.length === 0 && offset === 1)) {
    // El total sale del array que ya está en memoria (PDF, Office o cuaderno ya extraídos): no se relee ni
    // se cuenta nada de nuevo, así que un archivo enorme no cuesta más que uno chico.
    const hint = offsetRangeHint(offset, all.length);
    throw new Error(`offset ${offset} is out of range for "${displayPath}" (${all.length} lines)${hint === '' ? '' : `; ${hint}`}`);
  }
  const lines = [];
  let bytes = 0;
  for (let i = offset - 1; i < all.length && lines.length < limit; i += 1) {
    const raw = all[i];
    const text = raw.length > maxLineLength ? `${raw.substring(0, maxLineLength)}... (line truncated to ${maxLineLength} chars)` : raw;
    const size = Buffer.byteLength(text, 'utf8') + (lines.length > 0 ? 1 : 0);
    if (bytes + size > maxBytes) break;
    bytes += size;
    lines.push({ number: i + 1, text });
  }
  return { lines, totalLines: all.length };
}
