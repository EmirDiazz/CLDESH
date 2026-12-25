// Informe final estructurado de un subagente: pruebas corridas (comandos de shell reconocidos),
// archivos tocados y pendientes que el propio hijo escribió. Lo usan lifecycle.js y wait_agent.

/** Comandos de prueba reconocidos en las shells del hijo (para el informe final). */
const TEST_COMMAND_RE = /(?:^|[\s;&|(])(?:node\s+(?:--test|[^\s]*test[^\s]*\.m?[jt]s)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|npx\s+(?:vitest|jest|mocha|playwright)|vitest|jest|pytest|python\s+-m\s+(?:pytest|unittest)|go\s+test|cargo\s+test|dotnet\s+test|mvn\s+test|gradle\w*\s+test|Invoke-Pester|tsc\b|eslint\b)/i;
/** ¿El comando de shell es una prueba o un chequeo? */
export function isTestCommand(command) {
  return typeof command === 'string' && TEST_COMMAND_RE.test(command);
}

// Sin código de salida del corredor: cortes, fondo o shell cerrada (el aviso lo escribe la herramienta).
const NO_EXIT_RE = /^(?:\[(?:timed out after|still running after|stopped:|killed by signal|shell (?:exited|killed)|cancelled:)|Started background job|Your command timed out)/m;

/**
 * ¿El código de salida de la línea completa es el del corredor? No lo es si algo corre después
 * (tubería, `;`, `||`, otra línea) o si la prueba solo aparece como argumento o texto.
 */
function exitCodeIsRunners(command) {
  const bare = command
    .replace(/'[^'\n]*'|"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/(^|\s)#.*$/gm, '$1')
    .replace(/\d?>&\d|&>/g, ' ')
    .replace(/[\s;]+$/, '');
  const match = TEST_COMMAND_RE.exec(bare);
  if (!match) return false;
  const before = bare.slice(0, match.index + 1).split(/[;&|\n(]/).at(-1) ?? '';
  if (/^\s*(?:echo|printf|write-(?:output|host)|grep|rg|select-string|cat|get-content|git|which|where(?:\.exe)?|get-command)\b/i.test(before)) return false;
  // Pester no fija el código de salida aunque fallen pruebas.
  if (/invoke-pester/i.test(match[0])) return false;
  return !/[;|\n]|(?<!&)&(?!&)/.test(bare.slice(match.index + match[0].length));
}

/**
 * Resultado de una prueba a partir de lo que devolvió la herramienta de shell. Nunca se deduce el
 * éxito del texto del corredor: solo del marcador de salida que agregan `pwsh`/`bash`.
 * @param {{command: string, isError?: boolean, output?: string, background?: boolean}} run
 * @returns {{status: 'passed'|'failed'|'unknown', exitCode?: number}}
 */
export function classifyTestRun({ command, isError = false, output, background = false }) {
  const unknown = /** @type {const} */ ({ status: 'unknown' });
  if (background || typeof output !== 'string' || NO_EXIT_RE.test(output)) return unknown;
  if (isError && /comando interrumpido|cancell?ed|aborted|interrupted/i.test(output.slice(0, 300))) return unknown;
  // Solo las líneas de marcadores del final: en medio de la salida las puede imprimir el hijo.
  let exitCode;
  const lines = output.trimEnd().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0 && /^\[.*\]$/.test(lines[i]); i--) {
    const code = /^\[(?:exit code:|bash salió con código) (-?\d+)\]$/.exec(lines[i])?.[1];
    if (code !== undefined && Number(code) !== 0) { exitCode = Number(code); break; }
  }
  if (!isError && !exitCodeIsRunners(command)) return unknown;
  if (exitCode !== undefined) return { status: 'failed', exitCode };
  return { status: isError ? 'failed' : 'passed' };
}

/** Tope de líneas de pendientes y de comandos que se conservan en el informe. */
export const REPORT_LIMIT = 8;

/**
 * Líneas de pendientes del texto final del hijo: «Pendiente: …», «- TODO …», «Falta …», «Queda …»,
 * «No probado …», o los puntos bajo un encabezado «Pendientes». Sin inventar: solo lo que escribió.
 * @param {string} text
 * @returns {string[]}
 */
export function extractPendingLines(text) {
  if (typeof text !== 'string' || !text) return [];
  const out = [];
  let underHeading = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { underHeading = false; continue; }
    const heading = /^(?:#{1,6}\s*)?\**\s*(?:pendientes?|por hacer|to-?dos?|lo que (?:qued[oó]|falta)|next steps|remaining)\s*\**\s*:?\s*$/i.test(line);
    if (heading) { underHeading = true; continue; }
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    const body = bullet ? bullet[1] : line;
    if (/^#{1,6}\s/.test(line)) underHeading = false;
    // «TODO»/«FIXME» solo en mayúsculas («Todo bien.» no es un pendiente); «queda» solo con «pendiente».
    const marked = /^(?:\[ \]\s*)?(?:TODO|FIXME)\b/.test(body)
      || /^(?:\[ \]\s*)?(?:pendientes?\b|falta\b|quedan? pendientes?\b|no (?:se )?prob[oóa]|sin probar\b|follow[- ]up\b)/i.test(body);
    if ((underHeading && bullet) || marked) {
      const clean = body.replace(/^\[ \]\s*/, '').slice(0, 200);
      if (clean && !out.includes(clean)) out.push(clean);
      if (out.length >= REPORT_LIMIT) break;
    }
  }
  return out;
}

/**
 * Informe final estructurado del hijo: archivos tocados, pruebas corridas y pendientes.
 * `commands` admite textos sueltos (resultado desconocido) o registros con el resultado.
 * @param {{filesChanged?: string[], commands?: Array<string | {command: string, status?: 'passed'|'failed'|'unknown', exitCode?: number}>, outputText?: string}} input
 */
export function buildSubagentReport({ filesChanged = [], commands = [], outputText = '' } = {}) {
  const byCommand = new Map();
  for (const item of commands) {
    const run = typeof item === 'string' ? { command: item } : item;
    if (!isTestCommand(run.command)) continue;
    const key = run.command.trim();
    const failures = (byCommand.get(key)?.failures ?? 0) + (run.status === 'failed' ? 1 : 0);
    // Se reinserta para que el tope conserve lo corrido más recientemente.
    byCommand.delete(key);
    byCommand.set(key, {
      command: key.slice(0, 160),
      status: run.status ?? 'unknown',
      ...(run.exitCode !== undefined ? { exitCode: run.exitCode } : {}),
      failures,
    });
  }
  const testResults = [...byCommand.values()].slice(-REPORT_LIMIT);
  return {
    filesChanged: [...new Set(filesChanged)],
    tests: testResults.map((run) => run.command),
    testResults,
    commandCount: commands.length,
    pending: extractPendingLines(outputText),
  };
}

// Texto del hijo dentro de la línea del informe: sin saltos, separadores ni cierre del sobre.
const inline = (text) => String(text).replace(/\s+/g, ' ').replace(/·/g, '•').replace(/\|/g, '¦')
  .replace(/<(\/?)subagent_data/giu, '&lt;$1subagent_data');

const RESULT_LABELS = /** @type {const} */ ([['failed', 'tests failed'], ['passed', 'tests passed'], ['unknown', 'tests with unknown result']]);

/** Una línea del informe para el padre, o '' si no hay nada que decir. @param {Partial<ReturnType<typeof buildSubagentReport>> | undefined} report */
export function renderSubagentReport(report) {
  if (!report) return '';
  const parts = [];
  const results = report.testResults ?? (report.tests ?? []).map((command) => ({ command, status: 'unknown' }));
  for (const [status, label] of RESULT_LABELS) {
    const items = results.filter((run) => run.status === status).map((run) => {
      if (status !== 'failed') return inline(run.command);
      const code = 'exitCode' in run ? `exit ${run.exitCode}` : 'tool error';
      const times = 'failures' in run && run.failures > 1 ? `, ${run.failures} failed runs` : '';
      return `${inline(run.command)} (${code}${times})`;
    });
    if (items.length) parts.push(`${label}: ${items.join(' | ')}`);
  }
  if (!results.length && report.commandCount > 0) parts.push(`no tests run (${report.commandCount} shell command${report.commandCount === 1 ? '' : 's'})`);
  if (report.pending?.length) parts.push(`pending: ${report.pending.map(inline).join(' | ')}`);
  return parts.join(' · ');
}
