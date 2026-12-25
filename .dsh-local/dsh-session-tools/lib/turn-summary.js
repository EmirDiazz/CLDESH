// Resumen de fin de turno: el agente deja una tarjeta corta con lo que quedó hecho y, si hace falta,
// una sola pregunta con hasta tres respuestas. La herramienta NO escribe eventos propios en la sesión:
// un tipo de evento desconocido sin la marca `ignorable` impide reabrir la sesión, y `append` no deja
// ponerla. La tarjeta se reconstruye desde el `tool/call` de esta herramienta (ver dsh-cldesh-ui).

export const TURN_SUMMARY_TOOL = 'turn_summary';
export const TURN_SUMMARY_LIMITS = Object.freeze({ recap: 420, question: 140, option: 48, options: 3 });
export const TURN_SUMMARY_STATUSES = Object.freeze(['done', 'partial', 'blocked']);

const clean = (value) => String(value).replace(/\s+/gu, ' ').trim();

/**
 * Recorta sin partir palabras y sin dejar puntuación colgando. Devuelve el texto tal cual si ya
 * entra, así que quien llama puede comparar para saber si hubo recorte.
 */
function shorten(value, max) {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  const body = (at > (max - 1) * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.!?\-–—]+$/u, '');
  return `${body}\u2026`;
}

/**
 * Valida y normaliza los argumentos. Devuelve `{ value }` o `{ error }`, nunca lanza: la misma función
 * la usa la interfaz para leer llamadas ya registradas, que pueden traer argumentos inválidos.
 * @param {unknown} args objeto o JSON (así llegan en `tool/call`).
 */
export function normalizeTurnSummary(args) {
  let input = args;
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { return { error: 'los argumentos no son JSON válido' }; }
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'faltan los argumentos' };
  if (typeof input.recap !== 'string' || clean(input.recap) === '') return { error: '`recap` es obligatorio' };
  const rawRecap = clean(input.recap);
  const recap = shorten(rawRecap, TURN_SUMMARY_LIMITS.recap);
  let shortened = recap !== rawRecap;
  const status = input.status === undefined ? 'done' : input.status;
  if (!TURN_SUMMARY_STATUSES.includes(status)) return { error: '`status` debe ser done, partial o blocked' };
  let question;
  if (input.question !== undefined && input.question !== null && clean(input.question) !== '') {
    if (typeof input.question !== 'string') return { error: '`question` debe ser texto' };
    const rawQuestion = clean(input.question);
    question = shorten(rawQuestion, TURN_SUMMARY_LIMITS.question);
    if (question !== rawQuestion) shortened = true;
  }
  const rawOptions = input.options === undefined || input.options === null ? [] : input.options;
  if (!Array.isArray(rawOptions)) return { error: '`options` debe ser una lista' };
  if (rawOptions.length > 0 && question === undefined) {
    if (status === 'partial' || status === 'blocked') {
      question = status === 'blocked' ? '¿Cómo quieres seguir?' : '¿Qué hacemos con lo pendiente?';
    } else {
      return { error: '`options` necesita `question`' };
    }
  }
  if (rawOptions.length > TURN_SUMMARY_LIMITS.options) return { error: `como mucho ${TURN_SUMMARY_LIMITS.options} opciones` };
  const options = [];
  for (const option of rawOptions) {
    if (typeof option !== 'string' || clean(option) === '') return { error: 'cada opción debe ser un texto no vacío' };
    const rawOption = clean(option);
    const text = shorten(rawOption, TURN_SUMMARY_LIMITS.option);
    if (text !== rawOption) shortened = true;
    if (options.includes(text)) return { error: 'hay opciones repetidas' };
    options.push(text);
  }
  return { value: { recap, status, ...(question === undefined ? {} : { question }), options, ...(shortened ? { shortened: true } : {}) } };
}

export const TURN_SUMMARY_TEXT = [
  'Show the user a short end-of-turn summary card above the composer.',
  'Call it once, after the work of this turn is finished and before your final message, whenever the turn edited files, ran commands or did multi-step work. Skip it for short answers and plain conversation.',
  'recap: two or three short sentences in the user\'s language about what is now true and what is NOT done or NOT verified (for example: nothing committed, only tested in unit tests). No recommendations here.',
  'status: done (nothing pending), partial (something left or unverified) or blocked (you cannot continue without the user).',
  'question + options: only when the next move is the user\'s decision (an approval, a choice, a go-ahead). One decision, one short question; up to 3 short answers written as the user would reply, your recommendation first. Clicking an answer only writes it in the composer; the user still sends it.',
  'Your final message still has to be complete on its own: the card does not replace it, and do not repeat the card\'s question there.',
  'The card disappears when the next turn starts. Never use it to ask for permissions that were denied.',
].join(' ');

/** Definición de la herramienta (mismo contrato que las demás de session-tools). */
export function buildTurnSummaryDefinition(define, output) {
  return define({
    name: TURN_SUMMARY_TOOL,
    description: TURN_SUMMARY_TEXT,
    parameters: {
      recap: { type: 'string', required: true, description: `Two or three short sentences (max ${TURN_SUMMARY_LIMITS.recap} characters): what is now true, then what is not done or not verified.` },
      status: { type: 'string', enum: [...TURN_SUMMARY_STATUSES], description: 'done (default) | partial | blocked.' },
      question: { type: 'string', description: `Optional single decision for the user (max ${TURN_SUMMARY_LIMITS.question} characters). Omit when nothing waits on the user.` },
      options: {
        type: 'array',
        description: `Optional answers to question (max ${TURN_SUMMARY_LIMITS.options}, ${TURN_SUMMARY_LIMITS.option} characters each), recommendation first.`,
        items: { type: 'string' },
      },
    },
    output,
    execute: (args) => {
      const { value, error } = normalizeTurnSummary(args);
      if (error) throw new Error(`turn_summary: ${error}`);
      return Promise.resolve({
        shown: true,
        status: value.status,
        asked: value.question !== undefined,
        ...(value.shortened ? { shortened: true, note: `La tarjeta tiene topes (${TURN_SUMMARY_LIMITS.recap}/${TURN_SUMMARY_LIMITS.question}/${TURN_SUMMARY_LIMITS.option} caracteres) y el texto se acortó para entrar: lo que quedó fuera va en tu mensaje final, no lo repitas aquí.` } : {}),
      });
    },
  });
}
