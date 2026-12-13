// Capítulos: el agente marca cuándo una conversación larga pasa a otra etapa («Exploración», «Arreglo del
// login», «Verificación») y la interfaz ofrece un índice para saltar a cada una. Igual que turn_summary,
// no escribe eventos propios en la sesión (un tipo desconocido sin `ignorable` impide reabrirla): la
// proyección `chapters` de dsh-cldesh-ui se arma desde el `tool/call` de esta herramienta.

export const CHAPTER_TOOL = 'mark_chapter';
export const CHAPTER_LIMITS = Object.freeze({ title: 60, summary: 200 });

const clean = (value) => String(value).replace(/\s+/gu, ' ').trim();

/** Valida y normaliza; `{ value }` o `{ error }`, nunca lanza (la interfaz relee llamadas ya hechas). */
export function normalizeChapter(args) {
  let input = args;
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { return { error: 'los argumentos no son JSON válido' }; }
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'faltan los argumentos' };
  if (typeof input.title !== 'string' || clean(input.title) === '') return { error: '`title` es obligatorio' };
  const title = clean(input.title);
  if (title.length > CHAPTER_LIMITS.title) return { error: `\`title\` supera ${CHAPTER_LIMITS.title} caracteres` };
  let summary;
  if (input.summary !== undefined && input.summary !== null && clean(input.summary) !== '') {
    if (typeof input.summary !== 'string') return { error: '`summary` debe ser texto' };
    summary = clean(input.summary);
    if (summary.length > CHAPTER_LIMITS.summary) return { error: `\`summary\` supera ${CHAPTER_LIMITS.summary} caracteres` };
  }
  return { value: { title, ...(summary === undefined ? {} : { summary }) } };
}

export const CHAPTER_TEXT = [
  'Mark the start of a new chapter in this conversation, shown to the user as a table of contents they can jump through.',
  'Call it when the work shifts to a meaningfully different phase (exploration done → implementation, fix landed → verification, or the user changes topic).',
  'Use sparingly: a long session has 3–8 chapters, not one per tool call; never for the very first message.',
  'title: a short noun phrase (under 60 characters), e.g. "Auth bug fix". summary: optional one line.',
].join(' ');

export function buildChapterDefinition(define, output) {
  return define({
    name: CHAPTER_TOOL,
    description: CHAPTER_TEXT,
    parameters: {
      title: { type: 'string', required: true, description: `Short noun phrase (max ${CHAPTER_LIMITS.title} characters).` },
      summary: { type: 'string', description: `Optional one-line summary (max ${CHAPTER_LIMITS.summary} characters).` },
    },
    output,
    execute: (args) => {
      const { value, error } = normalizeChapter(args);
      if (error) throw new Error(`mark_chapter: ${error}`);
      return Promise.resolve({ marked: true, title: value.title });
    },
    // En el chat se lee como separador («Capítulo: …»), no como una llamada técnica.
    presentCall: (args) => {
      const { value } = normalizeChapter(args);
      return { card: 'generic', kind: 'other', title: value ? `Capítulo: ${value.title}` : 'Capítulo' };
    },
  });
}
