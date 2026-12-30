// `grep` con modos de salida, contexto, paginación y filtros de tipo, sobre el mismo ripgrep
// empaquetado y la misma ejecución que el `grep` del host (`runRipgrep`: binario de
// @vscode/ripgrep, `--no-config`, argv sin shell, ruta detrás de `--`, cwd de la sesión).
import { access, stat } from 'node:fs/promises';
import path from 'node:path';
import { findByNameWithin } from './fs.js';
import { sessionCwd } from './session-cwd.js';

export const OUTPUT_MODES = ['content', 'files_with_matches', 'count'];
export const DEFAULT_HEAD_LIMIT = 250;
export const MAX_ENTRIES = 2000;
export const MAX_CONTEXT_LINES = 20;
const TYPE_NAME = /^[A-Za-z0-9_+-]{1,32}$/;

function nonNegativeInteger(args, key) {
  const value = args[key];
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0) throw new Error(`${key} must be a non-negative integer`);
  return value;
}

function validateInclude(include) {
  if (include.trim().length === 0) throw new Error('include must be a non-empty glob when given');
  if (include.startsWith('!')) throw new Error('include must be a positive glob filter; negated patterns ("!…") are not supported');
  let depth = 0;
  for (const char of include) {
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) throw new Error('include must be one glob, not a comma-separated list (use {a,b} alternation instead)');
  }
}

/** Valida y normaliza los argumentos del modelo. Lanza Error común (error de argumentos). */
export function parseArgs(args) {
  if (typeof args.pattern !== 'string' || args.pattern.length === 0) throw new Error('pattern must be a non-empty string');
  if (args.path !== undefined && (typeof args.path !== 'string' || args.path.trim().length === 0)) throw new Error('path must be a non-empty string when given');
  if (args.include !== undefined) validateInclude(args.include);
  if (args.type !== undefined && !TYPE_NAME.test(args.type)) throw new Error('type must be one ripgrep file type name such as "js", "py" or "rust" (see rg --type-list)');
  const mode = args.output_mode ?? 'content';
  if (!OUTPUT_MODES.includes(mode)) throw new Error(`output_mode must be one of: ${OUTPUT_MODES.join(', ')}`);
  const after = nonNegativeInteger(args, '-A');
  const before = nonNegativeInteger(args, '-B');
  const around = nonNegativeInteger(args, '-C');
  // Con `!== undefined` y no una comparación de verdad: `-A 0` también es contexto y esquivaba la validación.
  if (mode !== 'content' && (after !== undefined || before !== undefined || around !== undefined)) throw new Error('-A, -B and -C only apply to output_mode "content"');
  // `-C` ya fija contexto en los dos lados: con `-A` o `-B` se descartaba uno de los dos sin avisar.
  if (around !== undefined && (after !== undefined || before !== undefined)) {
    throw new Error('-C sets the context on both sides: it cannot be combined with -A or -B (use -C alone, or -A and -B)');
  }
  // Recortar en silencio hacía creer que el bloque terminaba: se acota y el resultado lo dice.
  const over = ['-A', '-B', '-C'].filter((key) => args[key] > MAX_CONTEXT_LINES).map((key) => `${key} ${args[key]}`);
  const context = (value) => Math.min(value ?? around ?? 0, MAX_CONTEXT_LINES);
  const headLimit = nonNegativeInteger(args, 'head_limit');
  const offset = nonNegativeInteger(args, 'offset') ?? 0;
  if (args['-i'] !== undefined && typeof args['-i'] !== 'boolean') throw new Error('-i must be a boolean');
  if (args.multiline !== undefined && typeof args.multiline !== 'boolean') throw new Error('multiline must be a boolean');
  if (args['-o'] !== undefined && typeof args['-o'] !== 'boolean') throw new Error('-o must be a boolean');
  if (args['-o'] === true && mode !== 'content') throw new Error('-o only applies to output_mode "content"');
  if (args['-o'] === true && (after !== undefined || before !== undefined || around !== undefined)) throw new Error('-o prints only the matched text: it cannot be combined with -A, -B or -C');
  if (args.hidden !== undefined && typeof args.hidden !== 'boolean') throw new Error('hidden must be a boolean');
  if (args.no_ignore !== undefined && typeof args.no_ignore !== 'boolean') throw new Error('no_ignore must be a boolean');
  return {
    pattern: args.pattern,
    ...(args.path !== undefined ? { path: args.path } : {}),
    ...(args.include !== undefined ? { include: args.include } : {}),
    ...(args.type !== undefined ? { type: args.type } : {}),
    mode,
    after: context(after),
    before: context(before),
    ...(over.length > 0 ? { notice: `(Asked for ${over.join(', ')}; context is capped at ${MAX_CONTEXT_LINES} lines per side, so blocks may continue: use read around the match for more.)` } : {}),
    ignoreCase: args['-i'] === true,
    multiline: args.multiline === true,
    onlyMatching: args['-o'] === true,
    hidden: args.hidden === true,
    noIgnore: args.no_ignore === true,
    // 0 = sin límite propio; el tope duro MAX_ENTRIES protege el contexto igualmente.
    limit: headLimit === undefined ? DEFAULT_HEAD_LIMIT : headLimit === 0 ? MAX_ENTRIES : Math.min(headLimit, MAX_ENTRIES),
    offset,
  };
}

/** argv de ripgrep (sin el binario ni `--no-config`, que añade runRipgrep). */
export function buildArgv(input) {
  const argv = [];
  if (input.mode === 'content') argv.push('--json');
  else if (input.mode === 'files_with_matches') argv.push('--files-with-matches');
  else argv.push('--count-matches', '--with-filename');
  if (input.ignoreCase) argv.push('--ignore-case');
  if (input.multiline) argv.push('--multiline', '--multiline-dotall');
  if (input.mode === 'content') {
    if (input.after > 0) argv.push(`--after-context=${input.after}`);
    if (input.before > 0) argv.push(`--before-context=${input.before}`);
  }
  // Ocultos (.dsh-local, .github…) y lo ignorado por .gitignore, solo si se pide; .git nunca.
  if (input.hidden) argv.push('--hidden', '--glob=!.git');
  // Sin `--no-require-git`, ripgrep ignora el .gitignore de una carpeta que no es repo y recorre node_modules entero.
  argv.push(input.noIgnore ? '--no-ignore' : '--no-require-git');
  if (input.type !== undefined) argv.push(`--type=${input.type}`);
  if (input.include !== undefined) argv.push(`--glob=${input.include}`);
  argv.push(`--regexp=${input.pattern}`);
  if (input.path !== undefined) argv.push('--', input.path);
  return argv;
}

function recordText(lines) {
  if (typeof lines?.text === 'string') return lines.text.replace(/\r?\n$/, '');
  if (typeof lines?.bytes === 'string') return '(line is not valid UTF-8)';
  return undefined;
}

function parseRgJsonLine(raw) {
  try { return JSON.parse(raw); } catch (error) {
    throw new Error(`grep received malformed ripgrep --json output (${error.message})`, { cause: error });
  }
}

/**
 * `rg --json` → las entradas { path, lineNumber, line, kind } en orden y cuántos REGISTROS `match` había.
 * Una coincidencia multilínea es UN registro y varias entradas: el encabezado cuenta registros y la
 * paginación sigue contando entradas.
 * @returns {{ entries: Array<{ path: string, lineNumber: number, line: string, kind: string }>, matches: number }}
 */
export function parseJsonRecords(stdout) {
  const entries = [];
  let matches = 0;
  for (const raw of stdout.split('\n')) {
    if (raw.length === 0) continue;
    const record = parseRgJsonLine(raw);
    if (record?.type !== 'match' && record?.type !== 'context') continue;
    const data = record.data ?? {};
    const path = data.path?.text;
    const text = recordText(data.lines);
    if (typeof path !== 'string' || typeof data.line_number !== 'number' || text === undefined) continue;
    if (record.type === 'match') matches += 1;
    text.split(/\r?\n/).forEach((line, i) => entries.push({ path, lineNumber: data.line_number + i, line, kind: record.type }));
  }
  return { entries, matches };
}

/** `rg --json` → entradas { path, lineNumber, line, kind } en orden; las coincidencias multilínea se separan por línea. */
export function parseJsonEntries(stdout) {
  return parseJsonRecords(stdout).entries;
}

const MATCH_PREFIX = '{"type":"match"';
const CONTEXT_PREFIX = '{"type":"context"';

/**
 * Pagina salida `rg --json` sin decodificar registros fuera de `[offset, offset + limit)`.
 * @returns {{ page: Array<{ path: string, lineNumber: number, line: string, kind: string }>, total: number, totalMatches: number }}
 */
export function parseJsonWindow(stdout, offset, limit) {
  const page = [];
  let total = 0;
  let totalMatches = 0;
  const end = offset + limit;
  let start = 0;
  while (start < stdout.length) {
    let stop = stdout.indexOf('\n', start);
    if (stop === -1) stop = stdout.length;
    const isMatch = stdout.startsWith(MATCH_PREFIX, start);
    if (isMatch || stdout.startsWith(CONTEXT_PREFIX, start)) {
      if (total >= offset && total < end) {
        const record = parseRgJsonLine(stdout.slice(start, stop));
        const data = record.data ?? {};
        const text = recordText(data.lines);
        if (typeof data.path?.text === 'string' && typeof data.line_number === 'number' && text !== undefined) {
          page.push({ path: data.path.text, lineNumber: data.line_number, line: text.split(/\r?\n/)[0], kind: record.type });
        } else { start = stop + 1; continue; }
      }
      total += 1;
      if (isMatch) totalMatches += 1;
    }
    start = stop + 1;
  }
  return { page, total, totalMatches };
}

/** `rg --json` → una entrada por texto coincidente (-o) con desplazamientos en bytes de ripgrep. */
export function parseOnlyMatching(stdout) {
  const entries = [];
  let matches = 0;
  for (const raw of stdout.split('\n')) {
    if (raw.length === 0) continue;
    const record = parseRgJsonLine(raw);
    if (record?.type !== 'match') continue;
    const data = record.data ?? {};
    const path = data.path?.text;
    const text = data.lines?.text;
    if (typeof path !== 'string' || typeof data.line_number !== 'number' || typeof text !== 'string') continue;
    const bytes = Buffer.from(text, 'utf8');
    for (const sub of Array.isArray(data.submatches) ? data.submatches : []) {
      if (typeof sub?.match?.text !== 'string' || typeof sub.start !== 'number') continue;
      matches += 1;
      const before = bytes.subarray(0, sub.start).toString('utf8');
      const firstLine = data.line_number + (before.match(/\n/g)?.length ?? 0);
      sub.match.text.replace(/\r?\n$/, '').split(/\r?\n/).forEach((line, i) => entries.push({ path, lineNumber: firstLine + i, line, kind: 'match' }));
    }
  }
  return { entries, matches };
}

/** Salida de `--files-with-matches` o `--count-matches --with-filename`. */
export function parseListEntries(stdout, mode) {
  const entries = [];
  for (const raw of stdout.split(/\r?\n/)) {
    if (raw.length === 0) continue;
    if (mode === 'files_with_matches') { entries.push({ path: raw }); continue; }
    const cut = raw.lastIndexOf(':');
    const count = Number(raw.slice(cut + 1));
    if (cut <= 0 || !Number.isInteger(count)) continue;
    entries.push({ path: raw.slice(0, cut), count });
  }
  return entries;
}

const STAT_CONCURRENCY = 32;

/**
 * Más recientes primero. No se usa `rg --sortr=modified`: obliga a ripgrep a recorrer el árbol con un solo
 * hilo. Un archivo que ya no se puede leer va al final.
 */
async function sortByModified(entries, workdir, signal) {
  const times = await modifiedTimes(entries, workdir, signal);
  return entries.sort((a, b) => {
    const [x, y] = [times.get(a), times.get(b)];
    return x !== y ? (y > x ? 1 : -1) : a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  });
}

/** Rutas de la más vieja a la más nueva, como `rg --sort=modified`; las ilegibles cuentan como las más viejas. */
export async function byModifiedAscending(paths, workdir, signal) {
  const entries = paths.map((file) => ({ path: file }));
  const times = await modifiedTimes(entries, workdir, signal);
  return entries.sort((a, b) => {
    const [x, y] = [times.get(a), times.get(b)];
    return x !== y ? (x > y ? 1 : -1) : a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  }).map((entry) => entry.path);
}

async function modifiedTimes(entries, workdir, signal) {
  const times = new Map();
  const pending = entries.values();
  const worker = async () => {
    for (const entry of pending) {
      signal?.throwIfAborted();
      try { times.set(entry, (await stat(path.resolve(workdir ?? '', entry.path))).mtimeMs); } catch { times.set(entry, -Infinity); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(STAT_CONCURRENCY, entries.length) }, worker));
  return times;
}

function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

function renderContent(entries) {
  const sections = [];
  let current;
  let last;
  for (const e of entries) {
    if (current?.path !== e.path) { current = { path: e.path, lines: [] }; sections.push(current); last = undefined; }
    else if (last !== undefined && e.lineNumber > last + 1) current.lines.push('--');
    current.lines.push(`Line ${e.lineNumber}${e.kind === 'context' ? '-' : ':'} ${e.line}`);
    last = e.lineNumber;
  }
  return sections.map(s => `${s.path}\n${s.lines.join('\n')}`).join('\n\n');
}

function pageFooter(offset, shown, total) {
  if (offset === 0 && shown === total) return '';
  if (shown === 0) return `\n\n(offset ${offset} is past the end: there are ${total} entries.)`;
  const next = offset + shown;
  return `\n\n(Showing entries ${offset + 1}-${next} of ${total}.${next < total ? ` Use offset: ${next} to see more, or narrow the search.` : ''})`;
}

/** Texto final para el modelo. `page` = entradas ya recortadas; `total` = todas. */
export function formatResult(input, page, total, extra = {}) {
  if (total === 0) return 'No matches found';
  const footer = pageFooter(input.offset, page.length, total);
  if (input.mode === 'files_with_matches') return `Found ${plural(total, 'file', 'files')} (most recently modified first)\n${page.map(e => e.path).join('\n')}${footer}`;
  if (input.mode === 'count') {
    const sum = extra.totalMatches ?? 0;
    return `Found ${plural(sum, 'match', 'matches')} in ${plural(total, 'file', 'files')}\n${page.map(e => `${e.path}:${e.count}`).join('\n')}${footer}`;
  }
  const matches = extra.totalMatches ?? 0;
  const header = input.before || input.after
    ? `Found ${plural(matches, 'match', 'matches')} (lines marked "Line N:" match; "Line N-" are context)`
    : `Found ${plural(matches, 'match', 'matches')}`;
  return `${header}\n\n${renderContent(page)}${footer}`;
}

export const GREP_DESCRIPTION = 'Search file contents with a ripgrep regex (instead of grep, rg or Select-String in the shell). '
  + 'output_mode: content (default; "Line N: text" by file), files_with_matches (paths, newest first: cheapest way to locate code) or count. '
  + 'Paginate with head_limit/offset. Escape literal ( ) { } ("interface\\{\\}"). Hidden and .gitignore\'d files are skipped unless hidden/no_ignore (or path is inside them).';

/** @satisfies {import('@deepseek-ai/dsh-tools').ParameterSchemaSpec} */
/** Plazo por llamada: por defecto el de siempre, con techo explícito para árboles grandes. */
export const CALL_TIMEOUT_DEFAULT_MS = 30_000;
export const CALL_TIMEOUT_MAX_MS = 120_000;

/** Valida `timeout_ms` y devuelve el plazo a usar (el de siempre cuando no viene). */
export function callTimeout(args) {
  const raw = args?.timeout_ms;
  if (raw === undefined) return CALL_TIMEOUT_DEFAULT_MS;
  if (!Number.isInteger(raw) || raw < 1000 || raw > CALL_TIMEOUT_MAX_MS) throw new Error(`timeout_ms must be an integer between 1000 and ${CALL_TIMEOUT_MAX_MS}`);
  return raw;
}

/** Señal con el plazo de la llamada, encadenada a la del turno si existe. */
export function withCallDeadline(exec, ms) {
  const timeout = AbortSignal.timeout(Math.max(1, ms));
  return { ...exec, signal: exec?.signal === undefined ? timeout : AbortSignal.any([exec.signal, timeout]) };
}

export const GREP_PARAMETERS = {
  pattern: { type: 'string', required: true, description: 'Regex (ripgrep syntax).' },
  path: { type: 'string', description: 'File or folder. Default: the workspace.' },
  include: { type: 'string', description: 'One glob, e.g. "*.ts" or "*.{js,jsx}".' },
  type: { type: 'string', description: 'Ripgrep file type: js, py, rust…' },
  output_mode: { type: 'string', enum: OUTPUT_MODES },
  timeout_ms: { type: 'integer', description: `Plazo de esta búsqueda en ms (1000-${CALL_TIMEOUT_MAX_MS}); por defecto ${CALL_TIMEOUT_DEFAULT_MS}.` },
  '-A': { type: 'integer', description: `Lines after each match (content; max ${MAX_CONTEXT_LINES}).` },
  '-B': { type: 'integer', description: `Lines before each match (content; max ${MAX_CONTEXT_LINES}).` },
  '-C': { type: 'integer', description: `Lines before and after each match (content; max ${MAX_CONTEXT_LINES}).` },
  '-i': { type: 'boolean', description: 'Case-insensitive.' },
  multiline: { type: 'boolean', description: 'Match across lines ("." matches newlines).' },
  '-o': { type: 'boolean', description: 'Content: only the matched text, one entry per match (no -A/-B/-C).' },
  head_limit: { type: 'integer', description: `Max entries. Default ${DEFAULT_HEAD_LIMIT}; 0 = up to ${MAX_ENTRIES}.` },
  offset: { type: 'integer', description: 'Entries to skip first.' },
  hidden: { type: 'boolean', description: 'Include dot files and folders (.git never).' },
  no_ignore: { type: 'boolean', description: 'Include .gitignore\'d files (build output, node_modules): narrow with path/include.' },
};

/** Plazo con el que se armó la llamada: el explícito si vino, o el de siempre (`parseArgs` no lleva `timeout_ms`). */
function timeoutBudgetMs(input, deadlineMs) {
  if (Number.isInteger(deadlineMs) && deadlineMs > 0) return deadlineMs;
  try { return callTimeout(input); } catch (error) { return CALL_TIMEOUT_DEFAULT_MS; }
}

/**
 * Errores de ripgrep con la salida a mano. El host dice «pattern rejected by ripgrep: regex parse error…»
 * o «search failed (exit 2): rg: x: The system cannot find the file specified»: correcto, pero el modelo
 * solía reintentar lo mismo. Se agrega qué cambiar; el código del host (SEARCH_*) se conserva.
 */
export function withGrepHint(error, input, deadlineMs) {
  const message = String(error?.message ?? error);
  let hint = '';
  if (error?.code === 'SEARCH_INVALID_PATTERN' || /regex parse error/u.test(message)) {
    hint = 'To match literal text, escape the special characters ( ) [ ] { } . * + ? | ^ $ \\ with a backslash';
  } else if (/os error (2|3)\b|cannot find the (file|path)|No such file or directory/iu.test(message)) {
    hint = `The path ${JSON.stringify(input?.path ?? '')} does not exist: check it with glob, or omit path to search the workspace`;
  } else if (error?.code === 'SEARCH_RAW_OUTPUT_OVERFLOW') {
    hint = 'Use output_mode "files_with_matches" or "count" first, or narrow with path, include or type';
  } else if (error?.code === 'SEARCH_ABORTED' || /tool call timed out after/u.test(message)) {
    const budget = timeoutBudgetMs(input, deadlineMs);
    const budgetSec = Math.round(budget / 1000);
    const recovery = budget >= CALL_TIMEOUT_MAX_MS
      ? `output_mode "files_with_matches", or a narrower path, include or type (timeout_ms was already at its ${CALL_TIMEOUT_MAX_MS} ms ceiling)`
      : 'output_mode "files_with_matches", a higher timeout_ms, or a narrower path, include or type';
    hint = `Search timed out before completion (${budgetSec} s tool budget): retry ONCE with ${recovery}; do not repeat the identical call`;
  } else if (/literal "\\n" is not allowed/iu.test(message)) {
    hint = 'Search for "\\n" as a literal newline needs multiline: true, or search for one line at a time without the literal newline';
  }
  if (!hint) return error;
  const better = new Error(`${message}\n${hint}.`, { cause: error });
  if (error?.code !== undefined) Object.assign(better, { code: error.code });
  return better;
}

/** Ruta inexistente: suma las rutas del chat con ese mismo nombre, para no gastar otro turno en buscarlas. */
export async function withPathHint(error, input, cwdOf) {
  if (typeof input?.path !== 'string' || !/The path .* does not exist/u.test(String(error?.message))) return error;
  let found = [];
  try { found = await findByNameWithin(cwdOf(), path.basename(input.path)); } catch { /* sin directorio del chat no hay pista */ }
  if (!found.length) return error;
  const better = new Error(`${error.message} Same name in the workspace: ${found.map((file) => JSON.stringify(file)).join(', ')}.`, { cause: error });
  if (error.code !== undefined) Object.assign(better, { code: error.code });
  return better;
}

/**
 * Registra el `grep` extendido.
 * @param host funciones del paquete del host: runRipgrep, previewLine, toWorkdirRelative.
 */
export function registerGrep(ctx, defineTool, caps, host) {
  ctx.systemPrompt.section({
    name: 'tool:grep',
    order: ctx.systemPrompt.getSectionOrder('TOOL_GREP'),
    text: ({ scope }) => (ctx.tools.get('grep', scope) === undefined ? '' : 'Use the grep tool (not shell grep, rg or Select-String) to search file contents. Start with output_mode "files_with_matches" when you only need to know where something is.'),
  });
  ctx.tools.register(defineTool({
    name: 'grep',
    description: GREP_DESCRIPTION,
    parameters: GREP_PARAMETERS,
    // Techo del registro: el plazo real lo decide `timeout_ms` en cada llamada.
    timeoutMs: Math.max(caps.timeoutMs ?? 0, CALL_TIMEOUT_MAX_MS),
    isConcurrencySafe: () => true,
    output: { schema: { type: 'string' }, render: (_a, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      const input = parseArgs(args);
      const deadline = callTimeout(args);
      const scoped = withCallDeadline(exec, deadline);
      // Freno previo: un path inexistente gastaba un spawn de ripgrep (exit 2). Sin cwd se omite.
      if (typeof input.path === 'string' && input.path.trim() !== '') {
        const cwd = sessionCwd(ctx, exec);
        if (typeof cwd === 'string' && path.isAbsolute(cwd)) {
          const absolute = path.isAbsolute(input.path) ? path.resolve(input.path) : path.resolve(cwd, input.path);
          try { await access(absolute); } catch (error) {
            if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
              throw new Error(`The path "${input.path}" does not exist: check it with glob, or omit path to search the workspace`, { cause: error });
            }
          }
        }
      }
      let run;
      try {
        run = await host.runRipgrep(ctx, scoped, 'grep', buildArgv(input), caps.rawOutputMaxBytes, caps.graceMs, caps.stderrMaxBytes);
      } catch (error) {
        // Un plazo agotado no es un fallo de la búsqueda: se dice cómo reintentar con más tiempo.
        if (scoped.signal?.aborted === true && exec?.signal?.aborted !== true) {
          const more = Math.min(deadline * 2, CALL_TIMEOUT_MAX_MS);
          throw new Error(more > deadline
            ? `La búsqueda se cortó a los ${deadline} ms sin terminar: repite la misma llamada con timeout_ms: ${more} (máx ${CALL_TIMEOUT_MAX_MS}) o acota con path, include o type. No la repitas sin cambiar algo.`
            : `La búsqueda se cortó a los ${deadline} ms sin terminar y timeout_ms ya está en el máximo (${CALL_TIMEOUT_MAX_MS}): no la repitas igual; acota con path, include, type u output_mode "files_with_matches".`);
        }
        throw await withPathHint(withGrepHint(error, input, deadline), input, () => sessionCwd(ctx, exec));
      }
      // 0.3.x: `runRipgrep` devuelve { stdout, exitCode, stderr } sin clasificar el fallo.
      // Exit 1 es «sin coincidencias»; un patrón/glob rechazado o un fallo sin salida se lanzan.
      if (run.noMatches || run.exitCode === 1) return formatResult(input, [], 0);
      let incomplete;
      if (typeof run.exitCode === 'number' && run.exitCode >= 2) {
        const stderr = String(run.stderr ?? '');
        const invalid = /regex parse error|error parsing glob/iu.test(stderr);
        if (invalid || (run.stdout ?? '') === '') {
          const error = new Error(invalid
            ? `grep pattern rejected by ripgrep: ${stderr}`
            : `grep search failed (exit ${run.exitCode})${stderr.length > 0 ? `: ${stderr}` : ''}`);
          Object.assign(error, { code: invalid ? 'SEARCH_INVALID_PATTERN' : 'SEARCH_FAILED' });
          throw await withPathHint(withGrepHint(error, input, deadline), input, () => sessionCwd(ctx, exec));
        }
        // exit 2 con coincidencias: búsqueda parcial (archivos ilegibles). Se devuelven los
        // resultados, pero nunca como si fueran completos.
        incomplete = `${stderr}${stderr.trim() === '' ? '' : '\n\n'}(Incomplete result: ripgrep reported an error for part of this search, so some results are missing.)`;
      }
      const finish = text => [text, input.notice, incomplete].filter(part => part !== undefined).join('\n\n');
      const rel = p => host.toWorkdirRelative(p, run.workdir);
      if (input.mode === 'content' && !input.onlyMatching && !input.multiline) {
        const { page, total, totalMatches } = parseJsonWindow(run.stdout, input.offset, input.limit);
        return finish(formatResult(input, page.map(e => ({ ...e, path: rel(e.path), line: host.previewLine(e.line, caps.maxLineBytes) })), total, { totalMatches }));
      }
      if (input.mode === 'content') {
        const { entries: all, matches: totalMatches } = input.onlyMatching
          ? parseOnlyMatching(run.stdout)
          : parseJsonRecords(run.stdout);
        const page = all.slice(input.offset, input.offset + input.limit)
          .map(e => ({ ...e, path: rel(e.path), line: host.previewLine(e.line, caps.maxLineBytes) }));
        return finish(formatResult(input, page, all.length, { totalMatches }));
      }
      const listed = parseListEntries(run.stdout, input.mode);
      if (input.mode === 'files_with_matches') await sortByModified(listed, run.workdir, exec?.signal);
      const all = listed.map(e => ({ ...e, path: rel(e.path) }));
      // count sale en orden de hilos: se ordena por ruta.
      if (input.mode === 'count') all.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
      const totalMatches = all.reduce((sum, e) => sum + (e.count ?? 0), 0);
      return finish(formatResult(input, all.slice(input.offset, input.offset + input.limit), all.length, { totalMatches }));
    },
    presentCall: (args) => ({
      card: 'generic',
      kind: 'search',
      title: `Grep ${args.pattern}${args.path ? ` in ${args.path}` : ''}${args.include ? ` (${args.include})` : ''}${args.output_mode && args.output_mode !== 'content' ? ` [${args.output_mode}]` : ''}`,
      rawInput: args.pattern,
    }),
  }));
}
