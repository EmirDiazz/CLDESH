// Texto visible de un título: limpieza de la salida del modelo y detección de idioma.
// Vive aparte para que `title.js` (proveedor envuelto del host) y `title-late.js` (título de las
// sesiones que el host nunca titula) compartan las mismas reglas sin importarse en círculo.

/** Más palabras que esto ya no es un título (el host pide ~5). */
export const MAX_TITLE_WORDS = 12;

const LABEL = /^(?:session\s+title|conversation\s+title|chat\s+title|title|t[ií]tulo(?:\s+de\s+la\s+(?:sesi[oó]n|conversaci[oó]n))?|nombre)\s*[:：\-–—]\s*/iu;
const WRAPPERS = [['"', '"'], ['“', '”'], ['«', '»'], ["'", "'"], ['‘', '’'], ['`', '`'], ['**', '**'], ['*', '*'], ['_', '_']];
// Explicaciones en vez de un título: hablan del pedido, de la persona o del propio modelo.
const REASONING = [
  /^(?:based\s+on|according\s+to|the\s+(?:user|human)|this\s+(?:session|conversation|message|request)|here(?:'s|\s+is|\s+are)|i\s+(?:would|will|think|suggest)|let\s+me|okay\b|ok\b|sure\b|so\b)/iu,
  /^(?:basad[oa]\s+en|bas[aá]ndo(?:me|se)\s+en|seg[uú]n\s+el\s+mensaje|el\s+usuario|la\s+persona|este\s+(?:mensaje|pedido)|esta\s+(?:sesi[oó]n|conversaci[oó]n)|aqu[ií]\s+(?:est[aá]|tienes|va))/iu,
  // En cualquier lugar solo frases que un título no usa («Fix the user login» sigue siendo título).
  /\b(?:human\s+message|user'?s\s+message|which\s+means|mensaje\s+humano|que\s+significa)\b/iu,
];

/** Título limpio, o `''` si lo que devolvió el modelo no sirve como título. */
export function cleanModelTitle(raw) {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\s+/gu, ' ').trim();
  text = text.replace(/^#{1,6}\s+/u, '');
  for (let round = 0; round < 3; round += 1) {
    const before = text;
    text = text.replace(LABEL, '').trim();
    for (const [open, close] of WRAPPERS) {
      if (text.length > open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
        text = text.slice(open.length, text.length - close.length).trim();
      }
    }
    if (text === before) break;
  }
  text = text.replace(/[.。]+$/u, '').trim();
  if (!text) return '';
  if (REASONING.some((pattern) => pattern.test(text))) return '';
  if (text.split(' ').filter(Boolean).length > MAX_TITLE_WORDS) return '';
  return text;
}

/** Nota que se suma al primer mensaje (el único que ve el proveedor first-prompt) si está en español. */
export const SPANISH_TITLE_HINT = '\n\n(Nota para el título: la persona escribe en español; el título va en español.)';

/** Puntaje de español y de inglés: el mismo criterio que el recordatorio de idioma de dsh-cldesh-ui. */
function languageScores(text) {
  const t = String(text ?? '').toLowerCase();
  const marks = (t.match(/[ñ¿¡áéíóú]/gu) ?? []).length;
  const words = (t.match(/(?<![\p{L}])(que|de|la|el|los|las|una|por|para|con|en|y|qué|cómo|también|pero|esto|eso|está|hacé|corré|probá|contame|después|si)(?![\p{L}])/gu) ?? []).length;
  const english = (t.match(/(?<![\p{L}])(the|and|to|of|is|are|with|without|for|from|in|into|this|that|please|you|it|on|what|how)(?![\p{L}])/gu) ?? []).length;
  return { spanish: marks * 2 + words, english };
}

/** Si un pedido parece español. */
export function looksSpanish(text) {
  if (String(text ?? '').trim().length < 8) return false;
  const { spanish, english } = languageScores(text);
  return spanish >= 3 && spanish > english * 1.5;
}

/** Título en inglés: alguna palabra frecuente del inglés y ninguna señal del español («Browser session list» no decide). */
export function looksEnglishTitle(title) {
  const { spanish, english } = languageScores(title);
  return english >= 1 && spanish === 0;
}
