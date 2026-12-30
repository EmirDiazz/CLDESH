// Aplica los comandos de un mensaje compuesto: crea el objetivo o el loop, y arma las instrucciones
// que acompañan al mensaje en este turno. El texto de la persona llega al modelo sin cambios.

import { buildLoopPrompt, normalizeWordedInterval, parseLoopArgs } from './loop.js';
import { buildGrillPrompt, buildPrompt, buildSchedulePrompt } from './prompts.js';
import { LEARN_PROMPT } from './learnings.js';
import { GOAL_LONG_OBJECTIVE, parseGoalInput, precheckObjective } from './goal-command.js';
import { findSlashTokens } from './gestures.js';

const LABELS = {
  goal: 'objetivo', 'grill-me': 'interrogatorio', learn: 'lecciones', loop: 'loop', review: 'revisión',
  'security-review': 'revisión de seguridad', init: 'AGENTS.md', plan: 'modo plan', schedule: 'recordatorio',
};

/** Encabezado que le dice al modelo que la instrucción viene de un comando escrito en el mensaje. */
const header = (name) => `La persona escribió /${name} en su mensaje (${LABELS[name] ?? name}). Aplícalo a ese mensaje:`;

// Qué texto es un control y no una tarea, para cada comando que los tiene.
const LOOP_CONTROL_KINDS = new Set(['stop', 'pause', 'resume', 'status']);
const isControl = {
  goal: (input, adjacent) => {
    const parsed = parseGoalInput(input);
    // Pegado al comando solo cuentan los controles sin texto libre: «/goal editar el README» sigue siendo tarea.
    if (adjacent) return parsed.kind !== 'objective' && parsed.kind !== 'edit' && (parsed.kind !== 'rounds' || parsed.value !== '');
    return parsed.kind !== 'objective';
  },
  loop: (input) => LOOP_CONTROL_KINDS.has(parseLoopArgs(input).kind),
};

/**
 * Los controles de /goal y /loop que pide un mensaje compuesto: la palabra pegada al comando al final
 * de su línea («listo /loop stop») o, si no, el resto del mensaje («pausa /goal»). Sin esto, «gracias
 * /goal pausa» cambiaba el objetivo por esa frase y «… /loop stop» arrancaba otro loop.
 * @param {string} message texto original del mensaje.
 * @param {{names: string[], text: string}} plan de `composePlan`
 * @returns {{goal?: string, loop?: string}} argumento con el que se ejecuta cada comando.
 */
export function messageControls(message, plan) {
  const tokens = findSlashTokens(message);
  const controls = {};
  for (const name of ['goal', 'loop']) {
    if (!plan.names.includes(name)) continue;
    let input;
    tokens.forEach((token, index) => {
      if (input !== undefined || token.name !== name) return;
      const lineEnd = message.indexOf('\n', token.end);
      const end = Math.min(lineEnd < 0 ? message.length : lineEnd, tokens[index + 1]?.start ?? message.length);
      const tail = message.slice(token.end, end).trim().replace(/(?<![.!])[.!]+$/u, '');
      if (tail !== '' && isControl[name](tail, true)) input = tail;
    });
    if (input === undefined && plan.text !== '' && isControl[name](plan.text, false)) input = plan.text;
    if (input !== undefined) controls[name] = input;
  }
  return controls;
}

const PHASE_WORDS = { paused: 'en pausa', blocked: 'bloqueado' };

/**
 * Crea el objetivo con el texto del mensaje, o actualiza el vigente (nunca borra historial).
 * @returns {string} lo que se le cuenta al modelo.
 */
function applyGoal(goals, agent, text) {
  if (!goals || typeof goals.create !== 'function') return 'No hay servicio de objetivos: avisa a la persona que /goal no se aplicó.';
  const parsed = parseGoalInput(text);
  if (text === '' || parsed.kind !== 'objective' || parsed.objective === '') {
    return 'No creé ningún objetivo: el mensaje no trae una tarea además de los comandos. Pregúntale a la persona cuál es.';
  }
  const { objective } = parsed;
  const long = objective.length > GOAL_LONG_OBJECTIVE
    ? `\nAvísale a la persona que el objetivo tiene ${objective.length} caracteres y se repite en cada ronda; uno más corto gasta menos.`
    : '';
  try {
    const current = goals.get(agent);
    // `--rondas N` fija el límite, como en el comando /goal; fuera de rango no se cambia nada.
    if (parsed.rounds !== undefined) {
      const refused = precheckObjective(parsed, current);
      if (refused?.kind === 'error') return `No cambié el objetivo. Avísale a la persona: ${refused.text}`;
    }
    const limit = parsed.rounds === undefined ? {} : { maxGoalRounds: Number(parsed.rounds) };
    if (current !== undefined && current.phase !== 'complete') {
      goals.edit(agent, { id: current.id, revision: current.revision }, { objective, ...limit });
      const view = goals.get(agent);
      // Editar conserva la fase: un objetivo pausado o bloqueado no vuelve a avanzar solo.
      if (view && (view.phase !== 'active' || view.activation === 'disarmed')) {
        return `Actualicé el objetivo vigente a: «${objective}», pero sigue ${PHASE_WORDS[view.phase] ?? 'sin continuación automática'}: no habrá rondas automáticas hasta /goal resume. Haz en este turno lo que pide el mensaje y díselo a la persona.${long}`;
      }
      return `Actualicé el objetivo vigente a: «${objective}». Trabaja en él y márcalo completo con update_goal cuando se cumpla.${long}`;
    }
    goals.create(agent, { objective, ...limit });
    return `Quedó creado un objetivo activo: «${objective}». No llames a create_goal. Trabaja en él y márcalo completo con update_goal cuando se cumpla; si no termina en este turno, seguirás en rondas automáticas.${long}`;
  } catch (error) {
    return `No pude crear el objetivo (${error?.message ?? String(error)}). Avísale a la persona.`;
  }
}
/** Arranca el loop contando este turno como la primera ronda, para no hacer la tarea dos veces. */
function applyLoop(loopManager, agent, plan, goals) {
  const raw = plan.intervalToken === undefined ? normalizeWordedInterval(plan.text) : `${plan.intervalToken} ${plan.text}`;
  const parsed = parseLoopArgs(raw);
  if (parsed.kind === 'error') return `No inicié el loop: ${parsed.text}`;
  if (parsed.kind !== 'fixed' && parsed.kind !== 'self') {
    return 'No inicié el loop: el mensaje no trae una tarea para repetir. Pregúntale a la persona cuál es.';
  }
  const replaced = loopManager.get?.(agent) !== undefined;
  loopManager.start(agent, { ...parsed, currentTurn: true });
  let goalActive = false;
  try { goalActive = goals?.get?.(agent)?.phase === 'active'; } catch { /* sin estado del objetivo: no se avisa */ }
  return [
    'Quedó iniciado un loop y este turno es su primera ronda. /loop stop lo detiene.',
    // Los mismos avisos que da el comando /loop: nada se reemplaza ni se duplica en silencio.
    ...(replaced ? ['Reemplazó el loop que estaba activo: díselo a la persona.'] : []),
    ...(goalActive ? ['Hay un objetivo activo que también encola sus rondas: avísale a la persona que van a convivir; /goal pause o /loop stop deja uno solo.'] : []),
    buildLoopPrompt(parsed.prompt, { iteration: 1, selfPaced: parsed.kind === 'self' }),
  ].join('\n');
}

/**
 * @param {{names: string[], text: string, intervalToken?: string}} plan de `composePlan`
 * @param {{agent: object, goals?: object, loopManager?: object, isAvailable?: (name: string) => boolean, controls?: {goal?: {input: string, result: string}, loop?: {input: string, result: string}}}} deps
 *   `controls` son los controles de /goal y /loop que el mensaje pedía y ya se ejecutaron (ver `messageControls`).
 * @returns {{name: string, text: string}[]} instrucciones en el orden en que conviene leerlas.
 */
export function applyPlan(plan, { agent, goals, loopManager, isAvailable = () => true, controls = {} }) {
  const has = (name) => plan.names.includes(name) && isAvailable(name);
  const out = [];
  const add = (name, text) => out.push({ name, text: `${header(name)}\n${text}` });
  const { text } = plan;
  const ran = (name) => (controls[name] === undefined ? undefined : `Ya ejecuté /${name} ${controls[name].input}. Resultado:\n${controls[name].result}`);

  if (has('plan')) add('plan', 'Entraste en modo plan: investiga y presenta el plan con exit_plan_mode antes de cambiar nada.');
  if (has('grill-me')) add('grill-me', buildGrillPrompt(text));
  if (has('goal')) add('goal', ran('goal') ?? applyGoal(goals, agent, text));
  if (has('loop')) {
    // El objetivo ya se continúa solo: sumarle un loop duplicaría los turnos.
    add('loop', ran('loop') ?? (has('goal') || !loopManager
      ? 'No inicié un loop: el objetivo ya se continúa solo y sumar rondas duplicaría los turnos.'
      : applyLoop(loopManager, agent, plan, goals)));
  }
  if (has('init')) add('init', buildPrompt('init', text));
  if (has('review')) add('review', buildPrompt('review', text));
  if (has('security-review')) add('security-review', buildPrompt('security-review', text));
  if (has('schedule')) add('schedule', buildSchedulePrompt(text));
  if (has('learn')) {
    add('learn', `Hazlo al final, cuando termines lo que pide el mensaje${has('goal') && !controls.goal ? ' y antes de marcar completo el objetivo' : ''}.\n${LEARN_PROMPT}`);
  }
  return out;
}
