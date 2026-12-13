// Prompts internos de /init, /review, /security-review, /loop, /grill-me y /schedule.
import { buildLoopPrompt } from './loop.js';

const NO_GIT_WRITES = 'Do not commit, push, create branches, or otherwise change git state.';

/**
 * Build the model-facing prompt for one host command.
 * @param {'init'|'review'|'security-review'|'loop'} command
 * @param {string} [input] extra instructions / scope / loop prompt
 * @param {{iteration?:number, selfPaced?:boolean}} [options] loop-only options
 */
export function buildPrompt(command, input = '', options = {}) {
  const extra = String(input ?? '').trim();
  switch (command) {
    case 'init':
      return [
        'Analyze this repository and create or update an `AGENTS.md` file at the repository root that will guide future coding agents working here.',
        '',
        'Steps:',
        '1. Explore the codebase: README, package manifests / build files, CI configs, scripts, directory layout, and existing agent docs (AGENTS.md, CLAUDE.md, .cursorrules, .github/copilot-instructions.md, CONTRIBUTING.md).',
        '2. Write AGENTS.md with concise, verified sections:',
        '   - Project overview (what it is, main technologies).',
        '   - Commands: install, build, test (including how to run a single test), lint/format, dev/run.',
        '   - Architecture: the big-picture structure that requires reading several files to understand, key modules and how they interact.',
        '   - Conventions: code style, naming, testing patterns, error handling, anything non-obvious.',
        '   - Gotchas: important constraints or pitfalls.',
        '3. If AGENTS.md already exists, improve it in place and preserve accurate content instead of rewriting from scratch.',
        '4. If `CLAUDE.md` does not exist, create a short one that points to AGENTS.md (e.g. "See AGENTS.md for project instructions."). If it exists, leave its content intact and only add a pointer to AGENTS.md if missing.',
        '',
        'Only document what you verified in the repository; do not invent commands. Avoid generic advice and long file listings.',
        NO_GIT_WRITES,
        'When finished, summarize what you created or changed.',
        ...(extra ? ['', `Additional instructions from the user: ${extra}`] : []),
      ].join('\n');
    case 'review':
      return [
        'Review the current code changes for correctness.',
        '',
        extra
          ? `Scope: ${extra}`
          : 'Scope: the uncommitted changes in this repository. Use `git status` and `git diff` (plus `git diff --staged`) to find them; if the working tree is clean, review the latest commit (`git show HEAD`).',
        '',
        'Look for: logic errors, broken edge cases, wrong assumptions about APIs, race conditions, resource leaks, error handling gaps, regressions against existing behavior, and missing or wrong tests. Read surrounding code as needed to confirm each issue.',
        '',
        'Report findings ordered by severity (critical, high, medium, low). For each finding give `file:line`, a short title, why it is a bug, and a concrete suggested fix. Skip pure style nits unless they hide a bug. If you find nothing significant, say so explicitly.',
        '',
        'Do not edit any files unless the user explicitly asks you to. ' + NO_GIT_WRITES,
      ].join('\n');
    case 'security-review':
      return [
        'Perform a security review of the current code changes.',
        '',
        extra
          ? `Scope: ${extra}`
          : 'Scope: the uncommitted changes in this repository. Use `git status` and `git diff` (plus `git diff --staged`) to find them; if the working tree is clean, review the latest commit (`git show HEAD`).',
        '',
        'Focus on exploitable issues: injection (SQL, command, path traversal, template, XSS), authentication/authorization flaws, secrets or credentials in code, unsafe deserialization, SSRF, insecure crypto or randomness, missing input validation at trust boundaries, sensitive data exposure in logs/errors, insecure defaults, and vulnerable dependency changes. Trace untrusted input to the sink to confirm each issue.',
        '',
        'Report findings ordered by severity (critical, high, medium, low). For each finding give `file:line`, the vulnerability class, a realistic exploit scenario, and a concrete remediation. Avoid speculative or theoretical findings with no plausible attack path. If you find nothing significant, say so explicitly.',
        '',
        'Do not edit any files unless the user explicitly asks you to. ' + NO_GIT_WRITES,
      ].join('\n');
    case 'loop':
      return buildLoopPrompt(extra, options);
    default:
      throw new TypeError(`unknown command: ${String(command)}`);
  }
}

/**
 * Prompt de /grill-me: interrogatorio adversarial de a una pregunta, hasta entender lo mismo.
 * Antes eran 5-8 preguntas de golpe sin recomendación: había que contestar un formulario y el
 * modelo preguntaba cosas que podía averiguar leyendo el código.
 */
export function buildGrillPrompt(topic) {
  const focus = String(topic ?? '').trim();
  return [
    'Antes de seguir, hazme un interrogatorio adversarial sobre el trabajo actual, hasta que los dos entendamos lo mismo.',
    focus ? `Tema: ${focus}.` : 'Tema: el plan o la implementación en curso.',
    ...(focus ? [] : ['Si en esta conversación no hay un plan ni una implementación en curso, pregúntame primero sobre qué quieres que te interrogue.']),
    '',
    'Reglas:',
    '- Una pregunta por vez (como mucho tres si son cortas e independientes). Espera mi respuesta antes de la siguiente.',
    '- Usa la herramienta ask_user_question si está disponible, con 2 a 4 opciones concretas: tu recomendación primero y, en una línea, por qué.',
    '- Si la respuesta se puede averiguar leyendo el código, los archivos o el historial, averígualo tú en vez de preguntarme.',
    '- Recorre las decisiones por riesgo: supuestos no verificados, casos borde, datos que podrían invalidar el enfoque, costo y alternativas más simples. Si una depende de otra, resuelve primero la de base.',
    '- No edites archivos ni ejecutes cambios mientras dure el interrogatorio: solo leer.',
    '- Cuando te diga «basta» o «listo», o ya no queden decisiones abiertas, cierra con tres bloques: "Decisiones:" (una línea por cada una), "Riesgos abiertos:" y "Veredicto:" con el riesgo principal.',
  ].join('\n');
}

/** Prompt asking the agent to record a reminder through the schedule_create tool. */
export function buildSchedulePrompt(args) {
  return [
    `Crea un recordatorio para: ${String(args ?? '').trim()}.`,
    'Usa la herramienta schedule_create con exactamente un selector (after_seconds, at o every_seconds) y confirma en una línea cuándo va a sonar.',
    'Si la expresión de tiempo es ambigua, pregunta antes de crearlo.',
  ].join('\n');
}
