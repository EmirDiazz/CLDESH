// Comandos escritos dentro de un mensaje («arregla el login /goal /grill-me»): el mensaje se envía tal
// cual y el servidor aplica cada uno, igual que el host hace con las skills.
// El cliente tiene una copia de estas funciones (su pack es un solo archivo);
// `test/command-gestures.test.mjs` comprueba que las dos digan lo mismo.

/** Comandos que usan el mensaje: los únicos que valen en cualquier parte y combinados. */
export const GESTURE_COMMANDS = ['goal', 'grill-me', 'learn', 'loop', 'review', 'security-review', 'init', 'plan', 'schedule'];

// Cierres de las comillas que sacan del texto lo que va adentro: ahí un /comando es una cita.
const QUOTE_CLOSERS = { '"': '"', '«': '»', '“': '”' };
const TOKEN_RE = /^\/([a-z][\w-]*)(?=$|\s)/iu;

/**
 * Todos los `/nombre` sueltos del texto, fuera de código, citas, escapes y rutas.
 * @returns {{name: string, start: number, end: number}[]}
 */
export function findSlashTokens(text) {
  const value = String(text ?? '');
  const found = [];
  let code = null;
  let fenced = null;
  let indented = false;
  let previousBlank = true;
  let quote = null;
  // Cierres que ya no aparecen más adelante: sin esto, miles de comillas sin cerrar releían el texto entero.
  const unclosed = new Set();
  for (let i = 0; i < value.length;) {
    if (i === 0 || value[i - 1] === '\n') {
      const line = value.slice(i).split('\n', 1)[0];
      const fence = /^\s*(`{3,}|~{3,})/u.exec(line);
      if (fence) {
        if (!fenced) fenced = fence[1];
        else if (fence[1][0] === fenced[0] && fence[1].length >= fenced.length) fenced = null;
        indented = false;
        previousBlank = false;
        i += line.length + 1;
        continue;
      }
      if (fenced) { i += line.length + 1; continue; }
      if (/^\s*>/u.test(line)) { indented = false; previousBlank = false; i += line.length + 1; continue; }
      const blank = line.trim() === '';
      // Bloque de código indentado: 4 espacios o un tab después de una línea en blanco.
      if (!blank && (indented || previousBlank) && /^(?: {4}|\t)/u.test(line)) {
        indented = true;
        previousBlank = false;
        i += line.length + 1;
        continue;
      }
      if (!blank) indented = false;
      previousBlank = blank;
    }
    // El escape vale solo fuera de los `code spans`: adentro, la barra es texto.
    if (value[i] === '\\') { i += code === null ? 2 : 1; continue; }
    if (code === null) {
      if (quote !== null) { if (value[i] === quote) quote = null; i++; continue; }
      const closer = QUOTE_CLOSERS[value[i]];
      // Solo si hay cierre: una comilla suelta no puede tapar el resto del mensaje.
      if (closer !== undefined && !unclosed.has(closer)) {
        if (value.indexOf(closer, i + 1) !== -1) { quote = closer; i++; continue; }
        unclosed.add(closer);
      }
    }
    if (value[i] === '`') {
      let end = i + 1;
      while (value[end] === '`') end++;
      const size = end - i;
      if (code === null) code = size;
      else if (code === size) code = null;
      i = end;
      continue;
    }
    if (code === null && value[i] === '/' && (i === 0 || /\s/u.test(value[i - 1]))) {
      const match = TOKEN_RE.exec(value.slice(i));
      if (match) {
        found.push({ name: match[1].toLowerCase(), start: i, end: i + match[0].length });
        i += match[0].length;
        continue;
      }
    }
    i++;
  }
  return found;
}

// Quita los tramos y se come un espacio contiguo, para no dejar huecos.
function without(text, ranges) {
  let out = text;
  for (const range of [...ranges].sort((a, b) => b.start - a.start)) {
    let { start, end } = range;
    const after = out[end];
    if (after === ' ' || after === '\t') end += 1;
    else if (start > 0 && (out[start - 1] === ' ' || out[start - 1] === '\t')) start -= 1;
    out = out.slice(0, start) + out.slice(end);
  }
  // El `lookbehind` prueba solo el inicio de cada tanda: sin él, 50 000 espacios seguidos tardaban 5 s.
  return out.replace(/(?<![ \t])[ \t]+$/gmu, '').trim();
}

/**
 * ¿Este mensaje lleva comandos para aplicar? Un solo comando al principio, sin nada más, sigue el
 * camino normal del host (`/goal pausa`, `/learn list`); se compone cuando hay varios, cuando va en
 * medio o al final, o cuando lo acompaña una skill.
 * @param {string} text
 * @param {{isCommand?: (name: string) => boolean, parseInterval?: (token: string) => object|null}} [options]
 *   `isCommand` distingue un comando de una skill o una palabra cualquiera.
 * @returns {{names: string[], text: string, intervalToken?: string} | null}
 */
export function composePlan(text, { isCommand, parseInterval } = {}) {
  const value = String(text ?? '');
  const tokens = findSlashTokens(value);
  const gestures = tokens.filter((token) => GESTURE_COMMANDS.includes(token.name));
  if (gestures.length === 0) return null;
  const first = value.length - value.trimStart().length;
  const leading = tokens[0]?.start === first ? tokens[0] : undefined;
  // Empieza por otro comando («/status /goal»): manda ese, como siempre.
  if (leading && !GESTURE_COMMANDS.includes(leading.name) && isCommand?.(leading.name)) return null;
  const skills = tokens.some((token) => !GESTURE_COMMANDS.includes(token.name) && !isCommand?.(token.name));
  if (gestures.length === 1 && gestures[0].start === first && !skills) return null;
  const ranges = [...gestures];
  let intervalToken;
  for (const gesture of gestures) {
    if (gesture.name !== 'loop' || intervalToken !== undefined) continue;
    const match = /^([ \t]+)(\S+)/u.exec(value.slice(gesture.end));
    if (match && parseInterval?.(match[2])) {
      intervalToken = match[2];
      ranges.push({ start: gesture.end + match[1].length, end: gesture.end + match[0].length });
    }
  }
  return {
    names: [...new Set(gestures.map((gesture) => gesture.name))],
    text: without(value, ranges),
    ...(intervalToken === undefined ? {} : { intervalToken }),
  };
}
