import { apply as applyHostGoal, inject } from '@deepseek-ai/dsh-command-goal';

export { inject };
export const name = 'command-goal-local';

// Envoltorio del /goal del host: conserva su validación, adjuntos, compare-and-set y eventos durables,
// y agrega lo que le faltaba para usarlo en español:
//   - un objetivo nuevo actualiza el actual (nunca borra el goal ni el historial del chat);
//   - palabras de control en español («/goal pausa» antes cambiaba el objetivo a «pausa»);
//   - /goal rondas <n> (límite de rondas) y /goal cumplido (marcarlo terminado a mano);
//   - respuestas en español, con el estado explicado y los comandos que sirven en ese estado;
//   - avisos concretos en vez de «The goal command is not valid for the current state».

export const GOAL_MAX_ROUNDS_LIMIT = 10_000;
// El objetivo viaja en cada ronda: más largo que esto encarece cada continuación, así que se avisa.
export const GOAL_LONG_OBJECTIVE = 2000;

export const GOAL_USAGE = 'Uso: /goal <objetivo> [--rondas <n>] · /goal edit <objetivo> · /goal pause · /goal resume · /goal rondas <n|+n> · /goal cumplido · /goal clear · /goal ayuda';

export const GOAL_HELP = [
  'Objetivo de largo plazo: el agente trabaja en rondas hasta marcarlo cumplido.',
  '',
  '/goal <objetivo>              crea el objetivo (o actualiza el vigente sin borrar el historial)',
  '/goal <objetivo> --rondas 30  lo crea con un límite de 30 rondas',
  '/goal edit <objetivo>         cambia el texto del objetivo vigente',
  '/goal pausa · /goal reanudar  frena o retoma las rondas automáticas',
  '/goal rondas                  muestra el límite; /goal rondas 50 lo fija, /goal rondas +10 lo sube',
  '/goal cumplido                lo marca terminado a mano',
  '/goal clear                   lo borra (el historial del chat queda)',
  '/goal                         muestra el estado',
].join('\n');

// Códigos estables de `dsh-goal` (GoalErrorCode) en español; el mensaje del host está en inglés.
const GOAL_ERROR_TEXT = {
  GOAL_AGENT_NOT_LIVE: 'el chat no está abierto en este proceso; recárgalo y vuelve a intentarlo',
  GOAL_NOT_FOUND: 'ya no hay un objetivo vigente',
  GOAL_ALREADY_EXISTS: 'ya hay un objetivo vigente; /goal edit <objetivo> lo cambia',
  GOAL_STALE_REVISION: 'el objetivo cambió mientras tanto (otra pestaña o el agente); mira /goal y vuelve a intentarlo',
  GOAL_INVALID_OBJECTIVE: 'el objetivo no puede estar vacío',
  GOAL_INVALID_MAX_ROUNDS: 'el límite de rondas tiene que ser un entero positivo',
  GOAL_INVALID_BLOCK_REASON: 'el motivo del bloqueo no es válido',
  GOAL_INVALID_EDIT: 'no hay nada que cambiar',
  GOAL_INVALID_TRANSITION: 'esa acción no corresponde al estado actual',
};

/** Texto en español de un GoalError; con un código desconocido conserva el mensaje original. */
export function goalErrorText(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  return GOAL_ERROR_TEXT[code] ?? String(error?.message ?? error);
}

// El motivo de un bloqueo lo redacta el host en inglés y viaja como dato (`blockedReason.message`), así
// que no lo alcanza ningún mapa de códigos. Se reconoce por su forma, conservando el número adentro:
// `dsh-goal-round-driver` escribe «Goal reached its configured limit of 256 rounds.» al agotar rondas.
const BLOCKED_REASON_TEXT = [
  [
    /^Goal reached its configured limit of (\d+) rounds\.$/u,
    (rounds) => `Llegó al límite de ${rounds} rondas. Súmale rondas con /goal rondas +${rounds}.`,
  ],
];

/**
 * Traduce el motivo de bloqueo del host conservando el número; si no lo reconoce, lo deja tal cual
 * (mejor en inglés que inventado) con su código entre paréntesis.
 * @returns {{text: string, translated: boolean}}
 */
export function translateBlockedReason(reason) {
  const message = typeof reason?.message === 'string' ? reason.message : '';
  for (const [pattern, build] of BLOCKED_REASON_TEXT) {
    const match = pattern.exec(message);
    if (match) return { text: build(match[1]), translated: true };
  }
  const code = typeof reason?.code === 'string' ? reason.code : '';
  return { text: message || code, translated: false };
}

const CONTROL_ALIASES = new Map([
  ['clear', 'clear'], ['borrar', 'clear'], ['limpiar', 'clear'], ['quitar', 'clear'], ['eliminar', 'clear'],
  ['pause', 'pause'], ['pausa', 'pause'], ['pausar', 'pause'],
  // «stop» no destruye nada: pausa y se puede reanudar. Para borrarlo está /goal clear.
  ['stop', 'pause'], ['detener', 'pause'], ['parar', 'pause'],
  ['resume', 'resume'], ['reanudar', 'resume'], ['seguir', 'resume'], ['continuar', 'resume'], ['continue', 'resume'],
  ['status', 'show'], ['estado', 'show'], ['ver', 'show'], ['show', 'show'],
  ['done', 'complete'], ['cumplido', 'complete'], ['completo', 'complete'], ['completar', 'complete'], ['terminado', 'complete'], ['listo', 'complete'],
  ['help', 'help'], ['ayuda', 'help'], ['?', 'help'],
]);
// Pausar con estas palabras merece aclarar que no se borró nada.
const STOP_WORDS = new Set(['stop', 'detener', 'parar']);
// Solo «rondas» solo o con un número: «/goal límite de memoria a 2GB» sigue siendo un objetivo.
const ROUNDS_RE = /^(?:rondas|rounds|l[ií]mite|limit)(?:\s+([+-]?\d+))?\s*$/iu;
// Solo `edit` (la gramática del host): «/goal editar el README» es un objetivo, no una edición.
const EDIT_RE = /^edit(?:\s+([\s\S]*))?$/iu;
// `--rondas N` al final de un objetivo fija el límite al crearlo o editarlo. Solo al final y con
// guiones, para que «terminar las rondas 3 y 4» siga siendo texto.
const ROUNDS_FLAG_RE = /(?:^|\s+)--(?:rondas|rounds)(?:=|\s+)([+-]?\d+)\s*$/iu;

/** Separa `--rondas N` del final de un objetivo. */
export function splitRoundsFlag(objective) {
  const text = String(objective ?? '');
  const match = ROUNDS_FLAG_RE.exec(text);
  if (!match) return { objective: text.trim() };
  return { objective: text.slice(0, match.index).trim(), rounds: match[1] };
}

/**
 * Clasifica lo escrito después de /goal. `kind: 'host'` pasa al handler del host con `rawInput`
 * (ya traducido a su gramática); el resto lo resuelve este envoltorio.
 * @returns {{kind:'show'} | {kind:'host', control:string, rawInput:string, alias:string}
 *   | {kind:'edit', objective:string} | {kind:'rounds', value:string} | {kind:'complete'}
 *   | {kind:'objective', objective:string}}
 */
export function parseGoalInput(rawInput) {
  // «/loop /goal <tarea>» puede llegar acá con los comandos ya intercambiados («/goal /loop <tarea>»),
  // y entonces el objetivo se guarda con el prefijo `/loop ` pegado: el agente recibe una consigna que
  // empieza con un comando y el objetivo queda activo siguiéndose solo. El prefijo no es parte de la
  // tarea, así que se descarta acá, que es donde el daño ocurre.
  const original = String(rawInput ?? '').trim();
  const swapped = /^\/loop\s+/iu.test(original);
  const input = original.replace(/^\/loop\s+/iu, '');
  if (input === '') return { kind: 'show' };
  const word = input.toLowerCase();
  const control = CONTROL_ALIASES.get(word);
  if (control === 'show') return { kind: 'show' };
  if (control === 'complete') return { kind: 'complete' };
  if (control === 'help') return { kind: 'help' };
  if (control !== undefined) return { kind: 'host', control, rawInput: control, alias: word };
  const rounds = ROUNDS_RE.exec(input);
  if (rounds) return { kind: 'rounds', value: String(rounds[1] ?? '').trim() };
  const edit = EDIT_RE.exec(input);
  if (edit) return withRounds({ kind: 'edit', ...(swapped ? { swapped } : {}) }, String(edit[1] ?? ''));
  return withRounds({ kind: 'objective', ...(swapped ? { swapped } : {}) }, input);
}

function withRounds(base, text) {
  const split = splitRoundsFlag(text);
  return split.rounds === undefined ? { ...base, objective: split.objective } : { ...base, objective: split.objective, rounds: split.rounds };
}

// Un objetivo nuevo con un goal vigente se convierte en `edit`: actualiza en su lugar.
// `--rondas N` nunca llega al host: se quita del texto y se aplica aparte.
export function goalInvocation(goals, invocation) {
  const input = String(invocation.rawInput ?? '').trim();
  if (!input || /^(?:clear|pause|resume|edit)$/iu.test(input)) return invocation;
  const parsed = parseGoalInput(input);
  if (parsed.kind === 'edit') return parsed.rounds === undefined && !parsed.swapped ? invocation : { ...invocation, rawInput: `edit ${parsed.objective}` };
  if (parsed.kind === 'host') return { ...invocation, rawInput: parsed.rawInput };
  if (parsed.kind === 'show') return { ...invocation, rawInput: '' };
  if (parsed.kind !== 'objective') return invocation;
  const current = goals.get(invocation.agent);
  if (current === undefined || current.phase === 'complete') return parsed.rounds === undefined && !parsed.swapped ? invocation : { ...invocation, rawInput: parsed.objective };
  return { ...invocation, rawInput: `edit ${parsed.objective}` };
}

// Fase durable del goal (`dsh-goal`: GoalPhase). `paused` es una pausa pedida y guardada en el log.
const PHASE_LABEL = { active: 'activo', paused: 'en pausa', blocked: 'bloqueado', complete: 'cumplido' };
// Activación local del proceso, aparte de la fase. `disarmed` solo dice que ahora no se encola la
// ronda siguiente: no prueba una pausa ni una detención permanente (puede ser un arranque nuevo).
const ACTIVATION_LABEL = {
  armed: 'sigue solo entre rondas',
  disarmed: 'sin continuación automática (/goal resume para seguir)',
};

function phaseLabel(phase) {
  return PHASE_LABEL[phase] ?? `desconocido (${String(phase)})`;
}

function stateLine(goal) {
  const phase = phaseLabel(goal.phase);
  if (goal.phase !== 'active') return `Estado: ${phase}`;
  return `Estado: ${phase} · ${ACTIVATION_LABEL[goal.activation] ?? ACTIVATION_LABEL.disarmed}`;
}

function exhausted(goal) {
  return Number.isSafeInteger(goal.roundsStarted) && Number.isSafeInteger(goal.maxGoalRounds) && goal.roundsStarted >= goal.maxGoalRounds;
}

/** Comandos que sirven en el estado exacto del goal. */
export function goalCommandHint(goal) {
  if (goal.phase === 'complete') return '/goal <objetivo nuevo> · /goal clear';
  const running = goal.phase === 'active' && goal.activation === 'armed';
  return ['/goal edit <objetivo>', running ? '/goal pause' : '/goal resume', '/goal rondas <n>', '/goal cumplido', '/goal clear'].join(' · ');
}

/** «hace 5 min» para una marca de tiempo; undefined si no es un número válido. */
export function formatAgo(time, now = Date.now()) {
  if (!Number.isFinite(time) || !Number.isFinite(now)) return undefined;
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 45) return 'hace un momento';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'hace 1 día' : `hace ${days} días`;
}

function roundsLine(goal) {
  const used = goal.roundsStarted ?? 0;
  const max = goal.maxGoalRounds;
  if (exhausted(goal) && goal.phase !== 'complete') return `Rondas: ${used}/${max} · límite alcanzado: /goal rondas +10 para seguir`;
  const left = Number.isSafeInteger(max) && Number.isSafeInteger(used) && goal.phase !== 'complete' ? ` (quedan ${max - used})` : '';
  return `Rondas: ${used}/${max}${left}`;
}

/** Vista del goal para la persona, en español. */
export function renderGoal(title, goal, now = Date.now()) {
  const reason = goal.phase === 'blocked' ? goal.blockedReason : undefined;
  const lines = [title, stateLine(goal)];
  if (reason) {
    // El código solo se agrega cuando el texto sigue en inglés: con el motivo traducido ya dice qué hacer.
    const blocked = translateBlockedReason(reason);
    const code = !blocked.translated && reason.code ? ` (${reason.code})` : '';
    lines.push(`Bloqueo: ${blocked.text}${code}`);
  }
  if (goal.phase === 'blocked') lines.push('Resuelve lo que lo frena y usa /goal resume; /goal edit <objetivo> si hay que replantearlo.');
  lines.push(`Objetivo: ${goal.objective}`);
  lines.push(roundsLine(goal));
  const created = formatAgo(goal.createdAt, now);
  const updated = formatAgo(goal.updatedAt, now);
  if (created) lines.push(`Creado ${created}${updated && updated !== created ?` · último cambio ${updated}` : ''}`);
  lines.push('', `Comandos: ${goalCommandHint(goal)}`);
  return lines.join('\n');
}

const TITLES = new Map([
  ['Goal', 'Objetivo'],
  ['Goal created', 'Objetivo creado'],
  ['Goal updated', 'Objetivo actualizado'],
  ['Goal paused', 'Objetivo en pausa'],
  ['Goal resumed', 'Objetivo reanudado'],
]);

/**
 * Traduce una respuesta del /goal del host. Las vistas de goal se rearman desde el estado real
 * (no se traduce línea por línea); los mensajes sueltos se mapean uno a uno. Un texto que no se
 * reconoce se devuelve tal cual: mejor en inglés que inventado.
 */
export function translateGoalResult(result, goal) {
  if (!result || typeof result.text !== 'string') return result;
  const text = result.text;
  const title = TITLES.get(text.split('\n', 1)[0].trim());
  if (title !== undefined && goal !== undefined && /\nStatus: /u.test(text)) return { ...result, text: renderGoal(title, goal) };
  if (/^No goal is currently set\.\s*/u.test(text)) {
    return { ...result, text: `No hay ningún objetivo.\n${GOAL_USAGE}\nCon un objetivo, el agente sigue trabajando en rondas hasta marcarlo cumplido.` };
  }
  let match = /^No goal is currently set; \/goal (\S+) requires one\./u.exec(text);
  if (match) return { ...result, text: `No hay ningún objetivo: /goal ${match[1]} necesita uno.\n${GOAL_USAGE}` };
  if (/^No goal to clear\./u.test(text)) return { ...result, text: 'No hay ningún objetivo para borrar.' };
  if (/^Goal cleared\./u.test(text)) return { ...result, text: 'Objetivo borrado. El historial del chat queda intacto.' };
  if (/^Goal editing requires a replacement objective\./u.test(text)) return { ...result, text: `Falta el objetivo nuevo: /goal edit <objetivo>.\n${GOAL_USAGE}` };
  if (/^Attachments only accompany a goal objective/u.test(text)) return { ...result, text: 'Los adjuntos solo acompañan a un objetivo: /goal <objetivo> o /goal edit <objetivo>.' };
  match = /^A goal is already (\w+)\./u.exec(text);
  if (match) return { ...result, text: `Ya hay un objetivo ${phaseLabel(match[1])}. /goal edit <objetivo> lo cambia; /goal clear lo borra.` };
  if (/^The goal command is not valid for the current state/u.test(text)) {
    return { ...result, text: `Esa acción no corresponde al estado actual del objetivo.${goal ? `\n\n${renderGoal('Objetivo', goal)}` : `\n${GOAL_USAGE}`}` };
  }
  return result;
}

const isGoalError = (error) => error?.name === 'GoalError' || (typeof error?.code === 'string' && error.code.startsWith('GOAL_'));

/** Respuesta sin mutar nada cuando el pedido no tiene sentido en el estado actual; undefined si se puede seguir. */
export function precheckControl(control, goal) {
  if (goal === undefined) {
    const verb = control === 'pause' ? 'pausar' : control === 'resume' ? 'reanudar' : 'borrar';
    return { kind: control === 'clear' ? 'success' : 'error', text: `No hay ningún objetivo para ${verb}.\n${GOAL_USAGE}` };
  }
  if (control === 'pause') {
    if (goal.phase === 'paused') return { kind: 'success', text: `El objetivo ya está en pausa.\n\n${renderGoal('Objetivo', goal)}` };
    if (goal.phase === 'complete') return { kind: 'success', text: `El objetivo ya está cumplido; no hay nada que pausar.\n\n${renderGoal('Objetivo', goal)}` };
    if (goal.phase === 'blocked') return { kind: 'success', text: `El objetivo está bloqueado y no avanza solo.\n\n${renderGoal('Objetivo', goal)}` };
    if (goal.activation !== 'armed') return { kind: 'pause-now' };
  }
  if (control === 'resume') {
    if (goal.phase === 'complete') return { kind: 'success', text: `El objetivo ya está cumplido. /goal <objetivo> empieza otro.\n\n${renderGoal('Objetivo', goal)}` };
    if (goal.phase === 'active' && goal.activation === 'armed') return { kind: 'success', text: `El objetivo ya está en marcha.\n\n${renderGoal('Objetivo', goal)}` };
    if (exhausted(goal)) {
      return { kind: 'error', text: `No puedo reanudarlo: ya usó sus ${goal.maxGoalRounds} rondas. Sube el límite con /goal rondas +10 (o /goal rondas <n>, más de ${goal.roundsStarted}) y después /goal resume.` };
    }
  }
  return undefined;
}

/**
 * Revisa un objetivo antes de tocar nada: `--rondas` sin texto, un límite fuera de rango o una
 * edición idéntica (que gastaría una revisión sin cambiar nada). undefined si se puede seguir.
 */
export function precheckObjective(parsed, goal) {
  if (parsed.objective === '') {
    if (parsed.kind === 'edit' && parsed.rounds === undefined) return undefined;
    return { kind: 'error', text: `Falta el objetivo: /goal <objetivo> --rondas ${parsed.rounds ?? 20}.\n${GOAL_USAGE}` };
  }
  if (parsed.rounds !== undefined) {
    const limit = Number(parsed.rounds);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > GOAL_MAX_ROUNDS_LIMIT) {
      return { kind: 'error', text: `El límite tiene que estar entre 1 y ${GOAL_MAX_ROUNDS_LIMIT} rondas. No cambié nada.` };
    }
    const live = goal !== undefined && goal.phase !== 'complete';
    const used = live ? goal.roundsStarted ?? 0 : 0;
    if (live && limit <= used) return { kind: 'error', text: `Ya van ${used} rondas: el límite tiene que ser mayor que ${used}. No cambié nada.` };
  }
  const live = goal !== undefined && goal.phase !== 'complete';
  if (live && parsed.rounds === undefined && parsed.objective === String(goal.objective ?? '').trim()) {
    return { kind: 'success', text: `El objetivo ya es ese; no cambié nada.\n\n${renderGoal('Objetivo', goal)}` };
  }
  return undefined;
}

/** /goal rondas <n>: muestra o cambia el límite de rondas del goal vigente. */
export function setGoalRounds(goals, agent, value) {
  const goal = goals.get(agent);
  if (goal === undefined) return { kind: 'error', text: `No hay ningún objetivo al que cambiarle el límite.\n${GOAL_USAGE}` };
  if (value === '') return { kind: 'success', text: `Límite actual: ${goal.maxGoalRounds} rondas (${goal.roundsStarted ?? 0} usadas). /goal rondas <n> lo cambia.` };
  if (goal.phase === 'complete') return { kind: 'error', text: 'El objetivo ya está cumplido; /goal <objetivo> empieza otro.' };
  if (!/^[+-]?\d+$/u.test(value)) return { kind: 'error', text: `El límite tiene que ser un número entero: /goal rondas 20, o /goal rondas +10 para sumar (máximo ${GOAL_MAX_ROUNDS_LIMIT}).` };
  // Un negativo antes caía en la rama de «objetivo» y **reemplazaba el objetivo**: ahora se rechaza.
  if (value.startsWith('-')) return { kind: 'error', text: 'El límite no puede ser negativo: /goal rondas 20, o /goal rondas +10 para sumar.' };
  // «+N» suma al límite actual: lo práctico cuando se agotaron las rondas.
  const relative = value.startsWith('+');
  if (relative && Number(value.slice(1)) < 1) return { kind: 'error', text: 'Para sumar rondas usa un número mayor que cero: /goal rondas +10.' };
  const limit = relative ? goal.maxGoalRounds + Number(value.slice(1)) : Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > GOAL_MAX_ROUNDS_LIMIT) return { kind: 'error', text: `El límite tiene que estar entre 1 y ${GOAL_MAX_ROUNDS_LIMIT} rondas.` };
  const used = goal.roundsStarted ?? 0;
  if (limit <= used) return { kind: 'error', text: `Ya van ${used} rondas: el límite nuevo tiene que ser mayor que ${used}.` };
  if (limit === goal.maxGoalRounds) return { kind: 'success', text: `El límite ya es de ${limit} rondas.\n\n${renderGoal('Objetivo', goal)}` };
  let edited;
  try {
    edited = goals.edit(agent, { id: goal.id, revision: goal.revision }, { maxGoalRounds: limit });
  } catch (error) {
    if (isGoalError(error)) return { kind: 'error', text: `No pude cambiar el límite: ${goalErrorText(error)}.` };
    throw error;
  }
  const view = goals.get(agent) ?? edited;
  const next = view.phase !== 'active' || view.activation !== 'armed' ? '\nSigue sin continuación automática: /goal resume para continuar.' : '';
  return { kind: 'success', text: `${renderGoal(`Límite de rondas: ${limit}`, view)}${next}` };
}

/** /goal cumplido: lo marca terminado a mano (deja de encolar rondas; el historial queda). */
export function completeGoal(goals, agent) {
  const goal = goals.get(agent);
  if (goal === undefined) return { kind: 'error', text: `No hay ningún objetivo para marcar como cumplido.\n${GOAL_USAGE}` };
  if (goal.phase === 'complete') return { kind: 'success', text: `El objetivo ya estaba cumplido.\n\n${renderGoal('Objetivo', goal)}` };
  if (typeof goals.complete !== 'function') return { kind: 'error', text: 'Este CLDESH no permite marcar el objetivo como cumplido a mano; usa /goal clear.' };
  try {
    goals.complete(agent, { id: goal.id, revision: goal.revision });
  } catch (error) {
    if (isGoalError(error)) return { kind: 'error', text: `No pude marcarlo cumplido: ${goalErrorText(error)}.` };
    throw error;
  }
  const view = goals.get(agent);
  return { kind: 'success', text: view ? renderGoal('Objetivo cumplido', view) : 'Objetivo cumplido.' };
}

export function apply(ctx) {
  return applyHostGoal({
    goals: ctx.goals,
    commands: { register: (definition) => ctx.commands.register(wrapGoalCommand(ctx, definition)) },
  });
}

/** /goal local sobre la definición del host: textos en español, rondas, cumplido y avisos. Exportada para probarla con un host falso. */
export function wrapGoalCommand(ctx, definition) {
  return {
    ...definition,
    description: 'Objetivo de largo plazo: el agente trabaja en rondas hasta cumplirlo (pausa, reanudar, rondas, clear)',
    input: { ...definition.input, hint: '[<objetivo> | edit <objetivo> | pausa | reanudar | rondas <n> | cumplido | clear]' },
    handler: (invocation) => {
      const parsed = parseGoalInput(invocation.rawInput);
      const read = () => { try { return ctx.goals.get(invocation.agent); } catch { return undefined; } };
      const attachments = Array.isArray(invocation.attachments) ? invocation.attachments.length : 0;
      if (attachments > 0 && (parsed.kind === 'rounds' || parsed.kind === 'complete')) {
        return { kind: 'error', text: 'Los adjuntos solo acompañan a un objetivo: /goal <objetivo> o /goal edit <objetivo>.' };
      }
      if (parsed.kind === 'help') return { kind: 'success', text: GOAL_HELP };
      if (parsed.kind === 'rounds') return setGoalRounds(ctx.goals, invocation.agent, parsed.value);
      if (parsed.kind === 'complete') return completeGoal(ctx.goals, invocation.agent);
      if (parsed.kind === 'host' && attachments === 0) {
        const early = precheckControl(parsed.control, read());
        // `active` pero sin continuación automática (lo normal tras reiniciar): el host sí acepta
        // pausar un objetivo activo y esa pausa cancela la ronda en curso. Responder «no hay nada que
        // pausar» dejaba la fase durable en `active` y el turno seguía trabajando.
        if (early?.kind === 'pause-now') {
          const goal = read();
          if (goal === undefined) return { kind: 'error', text: `No hay ningún objetivo para pausar.\n${GOAL_USAGE}` };
          try {
            ctx.goals.pause(invocation.agent, { id: goal.id, revision: goal.revision });
          } catch (error) {
            if (!isGoalError(error)) throw error;
            return { kind: 'error', text: `No pude pausarlo: ${goalErrorText(error)}.` };
          }
          const view = read() ?? goal;
          return { kind: 'success', text: `Objetivo en pausa.${view.activation === 'armed' ? '' : ' No tenía continuación automática, pero la fase ya quedó en pausa.'}\n\n${renderGoal('Objetivo', view)}` };
        }
        if (early !== undefined) return early;
      }
      if (parsed.kind === 'objective' || parsed.kind === 'edit') {
        const current = read();
        const early = precheckObjective(parsed, current);
        if (early !== undefined) return early;
        // Mismo texto con --rondas: solo cambia el límite, sin gastar una edición vacía.
        if (parsed.rounds !== undefined && current !== undefined && current.phase !== 'complete' && attachments === 0
          && parsed.objective === String(current.objective ?? '').trim()) {
          return setGoalRounds(ctx.goals, invocation.agent, parsed.rounds);
        }
      }
      const rewritten = goalInvocation(ctx.goals, invocation);
      const raw = definition.handler(rewritten);
      // El handler del host es síncrono en 0.2.1-rc.5; si pasara a devolver una promesa, la
      // traducción y los avisos se saltaban en silencio (una promesa no tiene `text`). Se espera.
      return raw !== null && typeof raw?.then === 'function' ? Promise.resolve(raw).then(finish) : finish(raw);

      function finish(value) {
        let result = translateGoalResult(value, read());
        if (result?.kind !== 'success') return result;
        if ((parsed.kind === 'objective' || parsed.kind === 'edit') && parsed.rounds !== undefined) {
          const limited = setGoalRounds(ctx.goals, invocation.agent, parsed.rounds);
          result = limited.kind === 'success'
            ? { ...result, text: limited.text.replace(/^Límite de rondas: \d+/u, `${result.text.split('\n', 1)[0]} · límite de ${parsed.rounds} rondas`) }
            : { ...result, text: `${result.text}\n\nEl objetivo quedó guardado, pero el límite no: ${limited.text}` };
        }
        if ((parsed.kind === 'objective' || parsed.kind === 'edit') && parsed.objective.length > GOAL_LONG_OBJECTIVE) {
          result = { ...result, text: `${result.text}\n\nAviso: el objetivo tiene ${parsed.objective.length} caracteres y se repite en cada ronda; uno más corto gasta menos. Los detalles pueden ir en un archivo adjunto.` };
        }
        if (parsed.kind === 'host' && STOP_WORDS.has(parsed.alias)) {
          return { ...result, text: `${result.text}\n(«${parsed.alias}» pausa sin borrar nada; /goal clear lo borra.)` };
        }
        if (parsed.kind === 'objective' && rewritten !== invocation) {
          const goal = read();
          if (goal && (goal.phase !== 'active' || goal.activation !== 'armed')) {
            return { ...result, text: `${result.text}\n\nEl objetivo se actualizó sin borrar el historial. No hay continuación automática; usa /goal resume cuando quieras seguir.` };
          }
        }
        // Los comandos llegaron invertidos («/goal /loop X»): el objetivo ya se guardó sin el prefijo,
        // pero la persona escribió otra cosa y no recibe nada que lo explique. Sin este aviso parece
        // que /goal se comió el /loop.
        if (parsed.swapped === true && (parsed.kind === 'objective' || parsed.kind === 'edit')) {
          result = {
            ...result,
            text: `${result.text}\n\nAviso: los comandos llegaron invertidos («/goal /loop …»). Guardé el objetivo con «${String(parsed.objective ?? '').slice(0, 120)}» y no arranqué ningún loop; si querés que se repita, mandá /loop aparte.`,
          };
        }
        return result;
      }
    },
  };
}
