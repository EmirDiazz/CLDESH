// Panel en vivo: el panel de Office se entera cuando otro (el agente con la herramienta `excel`, la app
// de escritorio, un script) cambia el archivo abierto, y muestra qué celdas cambiaron.
// - GET  /api/dsh-office/stat?session&path: huella del archivo en disco ({ sha256, size, mtimeMs }).
// - POST /api/dsh-office/diff?session&path: cuerpo = la versión que tenía el panel; responde las celdas
//   distintas contra la del disco (solo hojas de cálculo: con la CLI de GridCraft, `convert … .json`).
// Las dos usan `openFile` de routes.js: misma sesión dueña y mismo confinamiento que el guardado.
import { execFile as nodeExecFile } from 'node:child_process';
import nodeFs from 'node:fs';
import { officeTempDir, removeTemp } from './tmp.js';
import path from 'node:path';
import { craftEnv, accessDeniedHint } from './install.js';
import { BASE, json, openFile, sha256 } from './routes.js';

export const MAX_DIFF_CHANGES = 200;
const SHEET_EXTS = new Set(['xlsx', 'xlsm', 'xls', 'csv', 'tsv', 'ods']);
const WORD_EXTS = new Set(['docx', 'dotx', 'doc', 'odt', 'rtf']);
const DECK_EXTS = new Set(['pptx', 'deckcraft']);
const MAX_LCS_CELLS = 160_000;

function trimPreview(text, max = 180) {
  const flat = String(text ?? '').replace(/\s+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function parseWordBlocks(md) {
  const rawBlocks = String(md ?? '').replace(/\r\n/gu, '\n').split(/\n\s*\n/u).map((b) => b.trim()).filter(Boolean);
  let heading = '';
  return rawBlocks.map((block, index) => {
    const firstLine = block.split('\n')[0];
    const hMatch = /^#{1,6}\s+(.+)$/u.exec(firstLine);
    if (hMatch) heading = trimPreview(hMatch[1], 50);
    const preview = trimPreview(block);
    const label = heading && !hMatch ? `${heading} · Párrafo ${index + 1}` : `Párrafo ${index + 1}`;
    return { text: preview, label };
  });
}

function lcsOps(a, b) {
  const m = a.length;
  const n = b.length;
  if (m * n > MAX_LCS_CELLS) {
    const ops = [];
    const maxLen = Math.max(m, n);
    for (let i = 0; i < maxLen; i += 1) {
      if (i < m && i < n) {
        if (a[i].text === b[i].text) ops.push({ type: 'eq', a: a[i], b: b[i] });
        else { ops.push({ type: 'del', a: a[i] }); ops.push({ type: 'add', b: b[i] }); }
      } else if (i < m) ops.push({ type: 'del', a: a[i] });
      else ops.push({ type: 'add', b: b[i] });
    }
    return ops;
  }
  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i].text === b[j].text ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i].text === b[j].text) { ops.push({ type: 'eq', a: a[i], b: b[j] }); i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'del', a: a[i] }); i += 1; }
    else { ops.push({ type: 'add', b: b[j] }); j += 1; }
  }
  while (i < m) { ops.push({ type: 'del', a: a[i] }); i += 1; }
  while (j < n) { ops.push({ type: 'add', b: b[j] }); j += 1; }
  return ops;
}

/**
 * Párrafos distintos entre dos versiones Markdown de un documento Word.
 * @returns {{ kind: 'word', changes: Array<{ label: string, before: string, after: string, kind: 'edit'|'add'|'remove' }>, total: number, edited: number, added: number, removed: number, truncated: boolean }}
 */
export function diffWordMarkdown(beforeMd, afterMd, { limit = MAX_DIFF_CHANGES } = {}) {
  const beforeBlocks = parseWordBlocks(beforeMd);
  const afterBlocks = parseWordBlocks(afterMd);
  const ops = lcsOps(beforeBlocks, afterBlocks);
  const changes = [];
  let edited = 0;
  let added = 0;
  let removed = 0;
  for (let i = 0; i < ops.length; ) {
    if (ops[i].type === 'eq') { i += 1; continue; }
    const dels = [];
    const adds = [];
    while (i < ops.length && ops[i].type === 'del') { dels.push(ops[i].a); i += 1; }
    while (i < ops.length && ops[i].type === 'add') { adds.push(ops[i].b); i += 1; }
    const paired = Math.min(dels.length, adds.length);
    for (let k = 0; k < paired; k += 1) {
      edited += 1;
      changes.push({ label: adds[k].label || dels[k].label, before: dels[k].text, after: adds[k].text, kind: 'edit' });
    }
    for (let k = paired; k < dels.length; k += 1) {
      removed += 1;
      changes.push({ label: dels[k].label, before: dels[k].text, after: '', kind: 'remove' });
    }
    for (let k = paired; k < adds.length; k += 1) {
      added += 1;
      changes.push({ label: adds[k].label, before: '', after: adds[k].text, kind: 'add' });
    }
  }
  const sliced = changes.slice(0, limit);
  return { kind: 'word', changes: sliced, total: changes.length, edited, added, removed, truncated: changes.length > sliced.length };
}

function slideSummary(slide) {
  if (!slide) return '';
  const parts = [slide.title ? `"${trimPreview(slide.title, 80)}"` : '(sin título)'];
  if (slide.hidden) parts.push('oculta');
  if (typeof slide.notes === 'string' && slide.notes.trim()) parts.push(`notas: ${trimPreview(slide.notes, 80)}`);
  return parts.join(' · ');
}

/**
 * Diapositivas distintas entre dos salidas JSON de `deckcraft-cli info`.
 * @returns {{ kind: 'deck', changes: Array<{ label: string, before: string, after: string, kind: 'edit'|'add'|'remove' }>, total: number, edited: number, added: number, removed: number, truncated: boolean }}
 */
export function diffDecks(beforeInfo, afterInfo, { limit = MAX_DIFF_CHANGES } = {}) {
  const oldSlides = Array.isArray(beforeInfo?.slides) ? beforeInfo.slides : [];
  const newSlides = Array.isArray(afterInfo?.slides) ? afterInfo.slides : [];
  const maxLen = Math.max(oldSlides.length, newSlides.length);
  const changes = [];
  let edited = 0;
  let added = 0;
  let removed = 0;
  for (let i = 0; i < maxLen; i += 1) {
    const a = oldSlides[i];
    const b = newSlides[i];
    const label = `Diapositiva ${i}`;
    if (a && !b) {
      removed += 1;
      changes.push({ label, before: slideSummary(a), after: '', kind: 'remove' });
    } else if (!a && b) {
      added += 1;
      changes.push({ label, before: '', after: slideSummary(b), kind: 'add' });
    } else if (a && b) {
      const sa = slideSummary(a);
      const sb = slideSummary(b);
      if (sa !== sb) {
        edited += 1;
        changes.push({ label, before: sa, after: sb, kind: 'edit' });
      }
    }
  }
  const sliced = changes.slice(0, limit);
  return { kind: 'deck', changes: sliced, total: changes.length, edited, added, removed, truncated: changes.length > sliced.length };
}

/** «A», «Z», «AA»… a partir de la columna 0-based. */
export function columnName(index) {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    name = String.fromCharCode(65 + rest) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/** Valor de una celda del JSON de GridCraft como lo ve la persona ('' si está vacía). */
export function valueText(cell) {
  const value = cell && typeof cell === 'object' ? cell.value : null;
  if (!value || typeof value !== 'object' || value.v === undefined || value.v === null) return '';
  // Hasta 4 decimales: «2.6429» en vez de «2.64285714286», y sin falsos cambios por ruido de coma flotante.
  if (value.t === 'Number' && typeof value.v === 'number') return String(Math.round(value.v * 1e4) / 1e4);
  if (value.t === 'Bool') return value.v ? 'VERDADERO' : 'FALSO';
  return String(value.v);
}

/** Fórmula de la celda con «=» (GridCraft la guarda como `{ text, array }`), o null. */
export function formulaText(cell) {
  const raw = cell && typeof cell === 'object' ? cell.formula : null;
  const text = typeof raw === 'string' ? raw : raw && typeof raw.text === 'string' ? raw.text : '';
  if (text === '') return null;
  return text.startsWith('=') ? text : `=${text}`;
}

/** Lo que se ve de una celda: la fórmula si tiene, si no el valor. */
export function cellText(cell) {
  return formulaText(cell) ?? valueText(cell);
}

function cellMap(sheet) {
  const cells = new Map();
  const bands = sheet?.cells?.bands;
  if (!bands || typeof bands !== 'object') return cells;
  for (const band of Object.values(bands)) {
    for (const [row, cols] of Object.entries(band?.rows ?? {})) {
      for (const [col, cell] of Object.entries(cols ?? {})) {
        const formula = formulaText(cell);
        const value = valueText(cell);
        if (formula !== null || value !== '') cells.set(`${row}:${col}`, { formula, value });
      }
    }
  }
  return cells;
}

/**
 * Celdas distintas entre dos libros (JSON de `gridcraft-cli convert`). Primero las editadas (valor o
 * fórmula distinta) y después las recalculadas (misma fórmula, otro resultado), en orden de hoja,
 * fila y columna. Las editadas muestran la fórmula si tienen; las recalculadas, el resultado.
 * @returns {{ changes: Array<{ sheet: string, cell: string, before: string, after: string, kind: 'edit'|'calc' }>, total: number, edited: number, recalculated: number, truncated: boolean, sheetsAdded: string[], sheetsRemoved: string[] }}
 */
export function diffWorkbooks(before, after, { limit = MAX_DIFF_CHANGES } = {}) {
  const oldSheets = new Map((before?.sheets ?? []).map((s) => [String(s.name), s]));
  const newSheets = new Map((after?.sheets ?? []).map((s) => [String(s.name), s]));
  const edits = [];
  const calcs = [];
  const EMPTY = { formula: null, value: '' };
  for (const [name, sheet] of newSheets) {
    if (!oldSheets.has(name)) continue;
    const a = cellMap(oldSheets.get(name));
    const b = cellMap(sheet);
    const keys = new Set([...a.keys(), ...b.keys()]);
    const ordered = [...keys].map((k) => k.split(':').map(Number)).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    for (const [row, col] of ordered) {
      const key = `${row}:${col}`;
      const was = a.get(key) ?? EMPTY;
      const now = b.get(key) ?? EMPTY;
      const cell = `${columnName(col)}${row + 1}`;
      if (was.formula !== now.formula || (was.formula === null && was.value !== now.value)) {
        edits.push({ sheet: name, cell, before: was.formula ?? was.value, after: now.formula ?? now.value, kind: 'edit' });
      } else if (was.value !== now.value) {
        calcs.push({ sheet: name, cell, before: was.value, after: now.value, kind: 'calc' });
      }
    }
  }
  const all = [...edits, ...calcs];
  const changes = all.slice(0, limit);
  return {
    changes,
    total: all.length,
    edited: edits.length,
    recalculated: calcs.length,
    truncated: all.length > changes.length,
    sheetsAdded: [...newSheets.keys()].filter((n) => !oldSheets.has(n)),
    sheetsRemoved: [...oldSheets.keys()].filter((n) => !newSheets.has(n)),
  };
}

function runCli(execFile, cli, args, signal) {
  return new Promise((resolve, reject) => {
    execFile(cli, args, { env: craftEnv(), windowsHide: true, timeout: 60000, encoding: 'utf8', signal }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const detail = String(stderr || error.message).trim().split(/\r?\n/).slice(-2).join(' | ');
      accessDeniedHint(cli, detail).then((hint) => reject(new Error(`${detail}${hint}`)));
    });
  });
}

/** Huella del archivo; con la misma fecha y tamaño se reusa (el panel consulta cada pocos segundos). */
export function createStatHandler(ctx, { fs = nodeFs } = {}) {
  const cache = new Map();
  return async (request) => {
    try {
      const { absolute } = openFile(ctx, new URL(request.url), fs);
      const stat = fs.statSync(absolute);
      const key = `${stat.mtimeMs}:${stat.size}`;
      let entry = cache.get(absolute);
      if (!entry || entry.key !== key) {
        entry = { key, sha256: sha256(fs.readFileSync(absolute)) };
        cache.set(absolute, entry);
        if (cache.size > 64) cache.delete(cache.keys().next().value);
      }
      return json(200, { sha256: entry.sha256, size: stat.size, mtimeMs: stat.mtimeMs });
    } catch (error) {
      return json(error.status ?? 500, { error: error.message, ...(typeof error.code === 'string' && !error.code.startsWith('E') ? { code: error.code } : {}) });
    }
  };
}

export function createDiffHandler(ctx, install, { fs = nodeFs, execFile = nodeExecFile } = {}) {
  return async (request) => {
    let dir;
    try {
      const { absolute } = openFile(ctx, new URL(request.url), fs);
      const ext = path.extname(absolute).slice(1).toLowerCase();
      const mode = SHEET_EXTS.has(ext) ? 'sheet' : WORD_EXTS.has(ext) ? 'word' : DECK_EXTS.has(ext) ? 'deck' : null;
      if (!mode) return json(415, { error: 'unsupported format for diff', code: 'unsupported' });
      const appId = mode === 'sheet' ? 'gridcraft' : mode === 'word' ? 'wordcraft' : 'deckcraft';
      const cli = install.apps[appId]?.cli;
      if (!cli) return json(503, { error: `${appId} is not installed`, code: 'not-installed' });
      const previous = Buffer.from(await request.arrayBuffer());
      if (!previous.length) return json(400, { error: 'empty file', code: 'empty' });
      dir = await officeTempDir('dsh-office-diff-');
      const oldFile = path.join(dir, `antes.${ext}`);
      const newFile = path.join(dir, `ahora.${ext}`);
      await fs.promises.writeFile(oldFile, previous);
      // Copia de lo que hay ahora: si el agente vuelve a escribir durante la conversión, se compara una sola versión.
      const current = fs.readFileSync(absolute);
      await fs.promises.writeFile(newFile, current);
      const conversions = new AbortController();
      const propagateAbort = () => conversions.abort(request.signal?.reason);
      request.signal?.addEventListener?.('abort', propagateAbort, { once: true });
      if (request.signal?.aborted) propagateAbort();
      const runPair = async (oldArgs, newArgs) => {
        try {
          const results = await Promise.allSettled([
            runCli(execFile, cli, oldArgs, conversions.signal),
            runCli(execFile, cli, newArgs, conversions.signal),
          ]);
          const failed = results.find((result) => result.status === 'rejected');
          if (failed) {
            propagateAbort();
            throw failed.reason;
          }
          return results.map((result) => result.value);
        } finally {
          request.signal?.removeEventListener?.('abort', propagateAbort);
        }
      };
      if (mode === 'sheet') {
        await runPair(['convert', oldFile, path.join(dir, 'antes.json')], ['convert', newFile, path.join(dir, 'ahora.json')]);
        const before = JSON.parse(await fs.promises.readFile(path.join(dir, 'antes.json'), 'utf8'));
        const after = JSON.parse(await fs.promises.readFile(path.join(dir, 'ahora.json'), 'utf8'));
        return json(200, { kind: 'sheet', ...diffWorkbooks(before, after), sha256: sha256(current) });
      }
      if (mode === 'word') {
        await runPair(['convert', oldFile, path.join(dir, 'antes.md'), '--markup'], ['convert', newFile, path.join(dir, 'ahora.md'), '--markup']);
        const beforeMd = await fs.promises.readFile(path.join(dir, 'antes.md'), 'utf8');
        const afterMd = await fs.promises.readFile(path.join(dir, 'ahora.md'), 'utf8');
        return json(200, { ...diffWordMarkdown(beforeMd, afterMd), sha256: sha256(current) });
      }
      const [beforeOut, afterOut] = await runPair(['info', oldFile], ['info', newFile]);
      return json(200, { ...diffDecks(JSON.parse(beforeOut), JSON.parse(afterOut)), sha256: sha256(current) });
    } catch (error) {
      return json(error.status ?? 500, { error: error.message, ...(typeof error.code === 'string' && !error.code.startsWith('E') ? { code: error.code } : {}) });
    } finally {
      if (dir) await removeTemp(dir, { fs });
    }
  };
}

export function liveRoutes(ctx, install, deps = {}) {
  return [
    { path: `${BASE}/stat`, methods: ['GET'], requestBody: 'buffered', fetch: createStatHandler(ctx, deps) },
    { path: `${BASE}/diff`, methods: ['POST'], requestBody: 'buffered', fetch: createDiffHandler(ctx, install, deps) },
  ];
}
