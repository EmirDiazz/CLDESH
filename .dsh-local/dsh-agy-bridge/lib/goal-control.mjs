// /goal para el agente externo. El host solo interpreta comandos por commands/execute:
// por session/prompt un «/goal …» llega al modelo como texto y no crea ningún objetivo.

export const GOAL_ACTIONS = ['status', 'set', 'pause', 'resume', 'rounds', 'complete'];
export const GOAL_MAX_ROUNDS = 10_000;
export const GOAL_OBJECTIVE_MAX = 4000;

// Misma gramática que dsh-cldesh-ui/lib/goal-command.js (parseGoalInput): un objetivo que el
// envoltorio leería como control («pausa», «rondas 5», «edit …») pausaría o editaría en vez de fijarlo.
// test/goal-tool.test.mjs compara esta lista con la del envoltorio.
const CONTROL_WORDS = new Set([
  'clear', 'borrar', 'limpiar', 'quitar', 'eliminar',
  'pause', 'pausa', 'pausar', 'stop', 'detener', 'parar',
  'resume', 'reanudar', 'seguir', 'continuar', 'continue',
  'status', 'estado', 'ver', 'show',
  'done', 'cumplido', 'completo', 'completar', 'terminado', 'listo',
]);
const ROUNDS_RE = /^(?:rondas|rounds|l[ií]mite|limit)(?:\s+\d+)?\s*$/iu;
const EDIT_RE = /^edit(?:\s|$)/iu;

/** true si el envoltorio de /goal leería este texto como un objetivo. */
export function isPlainObjective(text) {
  const input = String(text ?? '').trim();
  return input !== '' && !CONTROL_WORDS.has(input.toLowerCase()) && !ROUNDS_RE.test(input) && !EDIT_RE.test(input);
}

/**
 * Arma la línea de /goal para una acción, o explica por qué no se puede.
 * @returns {{ line: string } | { error: string }}
 */
export function goalLine({ action, objective, rounds }) {
  switch (action) {
    case 'status': return { line: '/goal' };
    case 'pause': return { line: '/goal pause' };
    case 'resume': return { line: '/goal resume' };
    case 'complete': return { line: '/goal cumplido' };
    case 'rounds':
      if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > GOAL_MAX_ROUNDS) return { error: `rounds debe ser un entero entre 1 y ${GOAL_MAX_ROUNDS}.` };
      return { line: `/goal rondas ${rounds}` };
    case 'set': {
      const text = typeof objective === 'string' ? objective.trim() : '';
      if (!text) return { error: 'Falta objective: el objetivo completo, con su criterio de terminado.' };
      if (text.length > GOAL_OBJECTIVE_MAX) return { error: `objective supera ${GOAL_OBJECTIVE_MAX} caracteres.` };
      if (!isPlainObjective(text)) return { error: 'Ese objective se leería como un control de /goal (pausa, rondas, edit…). Para eso usa action; como objetivo, redáctalo como una tarea.' };
      return { line: `/goal ${text}` };
    }
    default:
      return { error: `action debe ser una de: ${GOAL_ACTIONS.join(', ')}.` };
  }
}

/**
 * Ejecuta /goal en la sesión por commands/execute. El host lo registra como comando de la persona:
 * no distingue al agente externo.
 * @param {{ client: { call: (method: string, args?: object) => Promise<any> }, sessionId: string, action: string, objective?: string, rounds?: number }} options
 */
export async function runGoal({ client, sessionId, action, objective, rounds }) {
  const built = goalLine({ action, objective, rounds });
  if ('error' in built) return { ok: false, text: built.error };
  const execution = await client.call('commands/execute', { agentId: sessionId, line: built.line, submittedAttachments: [] });
  if (execution === undefined || execution === null) return { ok: false, text: 'La sesión no tiene /goal montado (¿es un subagente o un chat sin el preset multi-agent?).' };
  const kind = execution.result?.kind;
  const text = typeof execution.result?.text === 'string' && execution.result.text ? execution.result.text : (kind === 'success' ? 'Hecho.' : 'DSH rechazó el comando sin explicar el motivo.');
  return { ok: kind === 'success', text, commandId: execution.commandId };
}
