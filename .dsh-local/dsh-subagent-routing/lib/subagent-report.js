// Informe final estructurado de un subagente: pruebas corridas (comandos de shell reconocidos),
// archivos tocados y pendientes que el propio hijo escribió. Lo usan lifecycle.js y wait_agent.

/** Comandos de prueba reconocidos en las shells del hijo (para el informe final). */
const TEST_COMMAND_RE = /(?:^|[\s;&|(])(?:node\s+(?:--test|[^\s]*test[^\s]*\.m?[jt]s)|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|npx\s+(?:vitest|jest|mocha|playwright)|vitest|jest|pytest|python\s+-m\s+(?:pytest|unittest)|go\s+test|cargo\s+test|dotnet\s+test|mvn\s+test|gradle\w*\s+test|Invoke-Pester|tsc\b|eslint\b)/i;
/** ¿El comando de shell es una prueba o un chequeo? */
export function isTestCommand(command) {
  return typeof command === 'string' && TEST_COMMAND_RE.test(command);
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
 * @param {{filesChanged?: string[], commands?: string[], outputText?: string}} input
 */
export function buildSubagentReport({ filesChanged = [], commands = [], outputText = '' } = {}) {
  const tests = [...new Set(commands.filter(isTestCommand).map((command) => command.trim().slice(0, 160)))].slice(-REPORT_LIMIT);
  return {
    filesChanged: [...new Set(filesChanged)],
    tests,
    commandCount: commands.length,
    pending: extractPendingLines(outputText),
  };
}

/** Una línea del informe para el padre, o '' si no hay nada que decir. @param {ReturnType<typeof buildSubagentReport> | undefined} report */
export function renderSubagentReport(report) {
  if (!report) return '';
  const parts = [];
  if (report.tests?.length) parts.push(`tests run: ${report.tests.join(' | ')}`);
  else if (report.commandCount > 0) parts.push(`no tests run (${report.commandCount} shell command${report.commandCount === 1 ? '' : 's'})`);
  if (report.pending?.length) parts.push(`pending: ${report.pending.join(' | ')}`);
  return parts.join(' · ');
}
