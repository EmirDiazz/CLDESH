// Hallazgos de una revisión como lista tipada: archivo, línea, qué está mal y cómo falla. La interfaz
// los muestra ordenados por gravedad sin tener que interpretar prosa. Como turn_summary y mark_chapter,
// no escribe eventos propios: todo sale del `tool/call` y del texto que devuelve la herramienta.

export const FINDINGS_TOOL = 'report_findings';
export const FINDINGS_LIMITS = Object.freeze({ findings: 32, file: 300, summary: 300, short: 60, scenario: 600, category: 40 });
export const FINDINGS_SEVERITIES = Object.freeze(['high', 'medium', 'low']);
export const FINDINGS_VERDICTS = Object.freeze(['confirmed', 'plausible']);
export const FINDINGS_OUTCOMES = Object.freeze(['fixed', 'skipped', 'no_change_needed']);
const SEVERITY_RANK = { high: 0, medium: 1, low: 2 };
const SEVERITY_LABEL = { high: 'alta', medium: 'media', low: 'baja' };
const OUTCOME_LABEL = { fixed: 'corregido', skipped: 'sin tocar', no_change_needed: 'no hacía falta' };

const clean = (value) => String(value).replace(/\s+/gu, ' ').trim();

function text(input, key, max, { required = false } = {}) {
  const raw = input[key];
  if (raw === undefined || raw === null || (typeof raw === 'string' && clean(raw) === '')) {
    return required ? { error: `\`${key}\` es obligatorio` } : { value: undefined };
  }
  if (typeof raw !== 'string') return { error: `\`${key}\` debe ser texto` };
  const value = clean(raw);
  if (value.length > max) return { error: `\`${key}\` supera ${max} caracteres` };
  return { value };
}

function oneOf(input, key, allowed, fallback) {
  const raw = input[key];
  if (raw === undefined || raw === null || raw === '') return { value: fallback };
  if (!allowed.includes(raw)) return { error: `\`${key}\` debe ser ${allowed.join(', ')}` };
  return { value: raw };
}

function normalizeFinding(input, index) {
  const at = `hallazgo ${index + 1}`;
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: `${at}: debe ser un objeto` };
  const out = {};
  for (const [key, max, required] of [['file', FINDINGS_LIMITS.file, true], ['summary', FINDINGS_LIMITS.summary, true], ['failure_scenario', FINDINGS_LIMITS.scenario, true], ['short_summary', FINDINGS_LIMITS.short, false], ['category', FINDINGS_LIMITS.category, false]]) {
    const { value, error } = text(input, key, max, { required });
    if (error) return { error: `${at}: ${error}` };
    if (value !== undefined) out[key] = value;
  }
  if (/^[a-z]:[\\/]|^[\\/]/iu.test(out.file)) return { error: `${at}: \`file\` va relativo a la raíz del proyecto` };
  if (input.line !== undefined && input.line !== null) {
    if (!Number.isInteger(input.line) || input.line < 1) return { error: `${at}: \`line\` debe ser un entero desde 1` };
    out.line = input.line;
  }
  for (const [key, allowed, fallback] of [['severity', FINDINGS_SEVERITIES, 'medium'], ['verdict', FINDINGS_VERDICTS, undefined], ['outcome', FINDINGS_OUTCOMES, undefined]]) {
    const { value, error } = oneOf(input, key, allowed, fallback);
    if (error) return { error: `${at}: ${error}` };
    if (value !== undefined) out[key] = value;
  }
  return { value: out };
}

/** `{ value }` o `{ error }`, nunca lanza: la interfaz relee llamadas ya registradas. */
export function normalizeFindings(args) {
  let input = args;
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { return { error: 'los argumentos no son JSON válido' }; }
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'faltan los argumentos' };
  if (!Array.isArray(input.findings)) return { error: '`findings` debe ser una lista (vacía si no quedó ninguno)' };
  if (input.findings.length > FINDINGS_LIMITS.findings) return { error: `como mucho ${FINDINGS_LIMITS.findings} hallazgos; deja los más graves` };
  const findings = [];
  for (const [index, raw] of input.findings.entries()) {
    const { value, error } = normalizeFinding(raw, index);
    if (error) return { error };
    findings.push(value);
  }
  const seen = new Set();
  for (const finding of findings) {
    const key = `${finding.file}:${finding.line ?? ''}:${finding.summary}`;
    if (seen.has(key)) return { error: `hallazgo repetido: ${finding.file}${finding.line ? `:${finding.line}` : ''}` };
    seen.add(key);
  }
  // Orden estable por gravedad: el que llama ya los ordenó dentro de cada nivel.
  findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const scope = text(input, 'scope', 200);
  if (scope.error) return { error: scope.error };
  return { value: { findings, ...(scope.value ? { scope: scope.value } : {}) } };
}

export function countBySeverity(findings) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

/** Texto legible para el resultado de la herramienta (también es lo que ve el modelo). */
export function renderFindings({ findings, scope }) {
  const head = scope ? `Revisión: ${scope}` : 'Revisión';
  if (findings.length === 0) return `${head}. Sin hallazgos que sobrevivieran la verificación.`;
  const counts = countBySeverity(findings);
  const parts = FINDINGS_SEVERITIES.filter((s) => counts[s] > 0).map((s) => `${counts[s]} ${SEVERITY_LABEL[s]}`);
  const lines = [`${head}. ${findings.length} ${findings.length === 1 ? 'hallazgo' : 'hallazgos'} (${parts.join(', ')}).`];
  findings.forEach((finding, index) => {
    const where = finding.line ? `${finding.file}:${finding.line}` : finding.file;
    const tags = [SEVERITY_LABEL[finding.severity], finding.category, finding.verdict, finding.outcome && OUTCOME_LABEL[finding.outcome]].filter(Boolean).join(' · ');
    lines.push(`${index + 1}. [${tags}] ${where}: ${finding.summary}`);
    lines.push(`   Cómo falla: ${finding.failure_scenario}`);
  });
  return lines.join('\n');
}

export const FINDINGS_TEXT = [
  'Report code-review findings as a typed list the chat renders as a card, most severe first.',
  'Use it at the end of a review (/review, /security-review, or a review the user asked for) instead of printing the findings as prose; call it once, with an empty list if nothing survived verification.',
  'Only report what you checked: each finding needs the file (relative to the project root), the line when there is one, a one-sentence defect, and a concrete failure scenario (inputs or state → wrong output or crash). Drop style nits and guesses.',
  'severity: high (wrong results, data loss, security), medium (breaks an edge case or a contract), low (fragile or misleading). verdict: confirmed when you reproduced or traced it, plausible otherwise.',
  'After applying fixes the user approved, call it again with outcome set on each finding: fixed, skipped or no_change_needed.',
].join(' ');

export function buildFindingsDefinition(define) {
  return define({
    name: FINDINGS_TOOL,
    description: FINDINGS_TEXT,
    parameters: {
      findings: {
        type: 'array',
        required: true,
        description: `Verified findings, most severe first (max ${FINDINGS_LIMITS.findings}); empty when none survived.`,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            file: { type: 'string', required: true, description: 'Path relative to the project root.' },
            line: { type: 'integer', description: '1-based line the finding anchors to.' },
            summary: { type: 'string', required: true, description: 'One sentence: what is wrong.' },
            short_summary: { type: 'string', description: `Optional label for compact views (max ${FINDINGS_LIMITS.short} characters).` },
            failure_scenario: { type: 'string', required: true, description: 'Concrete inputs/state → wrong output or crash.' },
            severity: { type: 'string', enum: [...FINDINGS_SEVERITIES] },
            category: { type: 'string', description: 'Short kebab-case slug, e.g. correctness, security, test-coverage.' },
            verdict: { type: 'string', enum: [...FINDINGS_VERDICTS] },
            outcome: { type: 'string', enum: [...FINDINGS_OUTCOMES], description: 'Only when re-reporting after fixes.' },
          },
        },
      },
      scope: { type: 'string', description: 'Optional: what was reviewed (branch, PR, files).' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: value?.text ?? JSON.stringify(value) }],
    },
    execute: (args) => {
      const { value, error } = normalizeFindings(args);
      if (error) throw new Error(`report_findings: ${error}`);
      return Promise.resolve({ shown: true, count: value.findings.length, by_severity: countBySeverity(value.findings), text: renderFindings(value) });
    },
    presentCall: (args) => {
      const { value } = normalizeFindings(args);
      if (!value) return { card: 'generic', kind: 'other', title: 'Hallazgos de revisión' };
      const n = value.findings.length;
      return { card: 'generic', kind: 'other', title: n === 0 ? 'Revisión sin hallazgos' : `Hallazgos de revisión: ${n}` };
    },
  });
}
