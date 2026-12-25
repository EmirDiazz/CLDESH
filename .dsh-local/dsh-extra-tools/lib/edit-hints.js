// Pistas para los rechazos de `edit`/`multi_edit`: extracto acotado del archivo actual (nunca entero, sin binarios, tope MAX_EXCERPT_CHARS).
// El mensaje conserva el motivo del host como prefijo para que el registro de carencias agrupe igual.
const LINE_PREFIX = /^\s*\d+: /u;
export const MAX_SCAN_CHARS = 2_000_000;
/** Renglones de contexto que se muestran del «fragmento más parecido» de `closestSnippet`. */
const SNIPPET_LINES = 3;
/** Palabras significativas para comparar renglones: cortas como `a`/`de` no distinguen nada. */
const WORD = /[\p{L}\p{N}_$]+/gu;
const MIN_WORD = 3;
/** Cuántas palabras tiene que compartir un renglón para considerarlo «parecido» y no inventar una pista. */
const MIN_SHARED = 2;
/** Tope duro del extracto que se agrega al error, en caracteres. */
export const MAX_EXCERPT_CHARS = 2_000;
/** Renglones de ventana cuando se busca el parecido en un archivo que el agente no leyó. */
const EXCERPT_CONTEXT = 20;
/** Renglones de ventana cuando el old_string no está en un archivo ya leído. */
const NOT_FOUND_CONTEXT = 5;
/** Candidatos que se muestran cuando hay más de un fragmento parecido. */
const MAX_CANDIDATES = 2;
/** Apariciones de un old_string ambiguo cuyos renglones se muestran; las demás, solo con su número. */
export const MAX_AMBIGUOUS_SHOWN = 3;
/** Renglones de contexto (arriba y abajo) que se prueban para devolver un old_string único. */
const AMBIGUOUS_CONTEXT = 2;
/** Renglones que puede tener el `old_string` sugerido de un fragmento parecido. */
const MAX_SUGGESTION_LINES = 8;
/** Rótulo del extracto: deja claro que son líneas del archivo actual. */
const EXCERPT_LABEL = 'Extracto del archivo actual';
/** Lo que se devuelve cuando el archivo no es texto: no se vuelca ni una línea. */
export const BINARY_EXCERPT = 'El archivo actual no es texto (parece binario): no muestro su contenido. Si es .docx/.xlsx/.pptx usa word/excel/powerpoint; si es imagen, read_image; si es texto minificado, léelo con read por offset y edita un fragmento corto.';

const squash = (text) => text.replace(/\s+/gu, ' ').trim();

/** Número de línea (1-based) del carácter `index` en `text`. */
function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * Recordatorio de la salida que el modelo no encontraba cuando el texto había cambiado: `ifStale: "apply"`.
 * Se agrega solo en las pistas de «no hay coincidencia exacta», que es cuando el archivo pudo cambiar desde
 * la lectura; en una coincidencia exacta serían palabras de más.
 */
export const STALE_REMINDER = ' Si el archivo cambió desde tu última lectura, agrega ifStale: "apply" al repetir la llamada (aplica solo si old_string sigue siendo único).';

const quotePath = (filePath) => (typeof filePath === 'string' && filePath !== '' ? `"${filePath}"` : 'el archivo');

/** Pista cuando `write` intenta sobrescribir un archivo existente sin leerlo (`FS_NOT_OBSERVED`). */
export function writeNotReadHint(filePath) {
  const where = quotePath(filePath);
  return `Pista: write sobrescribe un archivo existente: llama read(${where}) primero (con offset/limit si es largo) y después repite; si el archivo no existe, write lo crea sin leer; las rutas tmp/ de primer nivel están exentas.`;
}

/** Pista cuando `edit`/`multi_edit` fallan por archivo no leído (`FS_NOT_OBSERVED`). */
export function notReadHint(filePath, excerpt = '') {
  const where = quotePath(filePath);
  const lead = `Pista: llama read(${where}) primero (con su offset si es largo) y después repite este reemplazo tal cual. `
    + 'Si el archivo todavía no existe, créalo con write: write puede crear archivos nuevos, edit y multi_edit no.';
  if (typeof excerpt !== 'string' || excerpt === '') return lead;
  return `${lead}\nEl extracto de abajo sale de este mismo archivo: el host sigue pidiendo read antes de editar, pero el texto exacto ya no hay que adivinarlo.\n${excerpt}`;
}

/** Pista cuando el archivo cambió entre `read` y `write` (`FS_STALE_VERSION`). */
export function writeStaleHint(filePath) {
  const where = quotePath(filePath);
  return `Pista: el archivo cambió desde tu última lectura (u otra herramienta lo escribió). Vuelve a leerlo con read(${where}) y reintenta con el texto actual.`;
}

/** Pista cuando el archivo cambió entre `read` y `edit` (`FS_STALE_VERSION`). */
export function staleHint(filePath) {
  const where = quotePath(filePath);
  return `Pista: el archivo cambió desde tu última lectura (u otra herramienta lo escribió). Vuelve a leerlo con read(${where}) `
    + 'y reintenta con el texto actual; si old_string sigue siendo único, repite la misma llamada con ifStale: "apply" para aplicarla igual.';
}

/**
 * Busca `needle` ignorando diferencias de espacios en blanco. Devuelve la línea donde empieza, o 0.
 * Compara palabra por palabra para no armar una expresión regular con el texto del modelo.
 */
function whitespaceInsensitiveLine(content, needle) {
  const words = squash(needle).split(' ').filter(Boolean);
  if (!words.length) return 0;
  const re = /\S+/gu;
  const tokens = [];
  for (let m = re.exec(content); m; m = re.exec(content)) tokens.push({ text: m[0], at: m.index });
  outer: for (let i = 0; i + words.length <= tokens.length; i++) {
    for (let k = 0; k < words.length; k++) if (tokens[i + k].text !== words[k]) continue outer;
    return lineAt(content, tokens[i].at);
  }
  return 0;
}

/** Palabras significativas de un texto, en minúsculas, sin repetir. */
function wordsOf(text) {
  const out = new Set();
  for (const match of String(text).matchAll(WORD)) {
    const word = match[0].toLowerCase();
    if (word.length >= MIN_WORD) out.add(word);
  }
  return out;
}

/**
 * Renglones del archivo que comparten al menos MIN_SHARED palabras con `needle`, del más parecido al menos.
 * La nota pondera por la fracción del renglón que coincide: así un renglón enorme no gana por tamaño.
 * @param {string[]} lines renglones del archivo (sin finales de línea).
 * @param {string} needle texto pedido por el modelo.
 * @returns {Array<{ index: number, score: number }>} `index` es 0-based.
 */
function rankLines(lines, needle) {
  const wanted = wordsOf(needle);
  if (wanted.size === 0) return [];
  const ranked = [];
  for (const [index, line] of lines.entries()) {
    const have = wordsOf(line);
    if (have.size === 0) continue;
    let shared = 0;
    for (const word of wanted) if (have.has(word)) shared++;
    if (shared < MIN_SHARED) continue;
    ranked.push({ index, score: shared / Math.max(wanted.size, have.size) });
  }
  return ranked.sort((a, b) => b.score - a.score || a.index - b.index);
}

/**
 * El renglón del archivo que más palabras comparte con `needle`, con el número de renglones de contexto que
 * se muestran a cada lado. Devuelve `undefined` si no hay nada razonablemente parecido: en ese caso la pista
 * no inventa un fragmento (el modelo lo copiaría y volvería a fallar).
 * @param {string} text contenido con finales LF.
 * @param {string} needle texto que el modelo pidió reemplazar.
 * @returns {{ line: number, snippet: string } | undefined}
 */
export function closestSnippet(text, needle) {
  const lines = String(text).split('\n');
  const [best] = rankLines(lines, needle);
  if (best === undefined) return undefined;
  const from = Math.max(1, best.index);
  const to = Math.min(lines.length, from + SNIPPET_LINES - 1);
  const snippet = lines.slice(from - 1, to).map((line) => `| ${line}`).join('\n');
  return { line: best.index + 1, snippet };
}

/** ¿Parece binario? NUL o más de un 5 % de caracteres de control: no se vuelca ni una línea. */
export function looksBinary(content) {
  if (typeof content !== 'string' || content === '') return false;
  const sample = content.slice(0, 8192);
  let control = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13) continue;
    if (code < 32 || (code >= 127 && code < 160)) control += 1;
  }
  return control > sample.length / 20;
}

/** Posiciones [inicio, fin) de cada aparición de `needle` en `text`; los dos con finales LF. */
function sampledLines(text, spans) {
  return spans.slice(0, 12).map(([at]) => lineAt(text, at));
}

function matchSpans(text, needle) {
  const spans = [];
  if (needle === '') return spans;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) spans.push([at, at + needle.length]);
  return spans;
}

/** Abrevia un texto de una sola línea sin pasar de `max` caracteres. */
function clampText(text, max) {
  if (max <= 1) return '';
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** El texto de las líneas completas que contienen el tramo [start, end). */
function fullLines(text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const to = text.indexOf('\n', end);
  return text.slice(from, to === -1 ? text.length : to);
}

/** Renglones [from, to] (1-based) con el mismo «N: » que devuelve `read`. */
function numberedRows(lines, from, to) {
  const rows = [];
  for (let n = from; n <= to && n <= lines.length; n++) rows.push(`${n}: ${lines[n - 1]}`);
  return rows;
}

/** Los renglones que entran en `max` caracteres, cortando por renglón entero (nunca a mitad de línea). */
function fitRows(rows, max) {
  const kept = [];
  let used = 0;
  for (const row of rows) {
    const cost = row.length + (kept.length === 0 ? 0 : 1);
    if (used + cost > max) break;
    kept.push(row);
    used += cost;
  }
  return kept;
}

/** Bloque copiable, con vallas que no choquen con el contenido del archivo. */
function fenced(text) {
  const fence = text.includes('```') ? '~~~' : '```';
  return `${fence}\n${text}\n${fence}`;
}

/**
 * Bloque con el `old_string` sugerido. `note` avisa cuando el texto aparece más de una vez en el archivo.
 * @param {string} suggestion texto exacto del archivo.
 * @param {string} [note] aclaración de unicidad.
 */
function suggestionBlock(suggestion, note = '') {
  const tail = note === '' ? '' : `, pero ${note}`;
  return `old_string sugerido (texto exacto del archivo actual, sin el número de línea; se puede usar tal cual${tail}):\n${fenced(suggestion)}`;
}

/**
 * Arma el extracto: encabezado y notas primero, renglones numerados después y la sugerencia al final. Los
 * renglones se cortan por renglón entero; el tope es duro, así que al final se abrevia si hace falta.
 * @param {string[]} head líneas fijas (encabezado y notas).
 * @param {string[]} rows renglones numerados.
 * @param {string} block bloque de la sugerencia ('' si no hay).
 * @param {number} maxChars tope en caracteres.
 */
function assemble(head, rows, block, maxChars) {
  const fixed = head.join('\n');
  const room = maxChars - fixed.length - (block === '' ? 0 : block.length + 1);
  const kept = room > 0 ? fitRows(rows, room) : [];
  const missing = rows.length - kept.length;
  const body = kept.length === 0
    ? ''
    : `${kept.join('\n')}${missing > 0 ? `\n… (${missing} renglón(es) más en el archivo; read con offset para verlos)` : ''}`;
  const text = [fixed, body, block].filter((part) => part !== '').join('\n');
  return text.length <= maxChars ? text : clampText(text, maxChars);
}

/**
 * Sugerencia de un fragmento parecido: el renglón `line` y los vecinos que comparten alguna palabra con el
 * old_string pedido, para que el texto sugerido sea un bloque contiguo del archivo.
 * @param {string[]} lines renglones del archivo.
 * @param {number} line renglón del candidato (1-based).
 * @param {string} wanted old_string pedido.
 * @returns {{ from: number, to: number, text: string }}
 */
function suggestionAt(lines, line, wanted) {
  const wantedWords = wordsOf(wanted);
  const shares = (index) => {
    for (const word of wordsOf(lines[index] ?? '')) if (wantedWords.has(word)) return true;
    return false;
  };
  // El bloque sugerido no crece más allá de los renglones pedidos más dos de contexto.
  const room = Math.min(MAX_SUGGESTION_LINES, Math.max(1, String(wanted).split('\n').length) + 2);
  let from = line;
  let to = line;
  while (from > 1 && to - from + 1 < room && shares(from - 2)) from--;
  while (to < lines.length && to - from + 1 < room && shares(to)) to++;
  return { from, to, text: lines.slice(from - 1, to).join('\n') };
}

/**
 * @typedef {{ kind: 'present' | 'similar' | 'binary' | 'none', text: string, suggestions: string[] }} Excerpt
 */

/**
 * Extracto acotado del archivo actual para que un `edit`/`multi_edit` rechazado se pueda reintentar sin una
 * vuelta extra de diagnóstico. Nunca devuelve el archivo entero ni contenido binario, y siempre sale del
 * mismo archivo que el agente pidió editar.
 * @param {string} content contenido actual del archivo (finales CRLF o LF).
 * @param {string} [oldString] el `old_string` que el agente mandó.
 * @param {{ maxChars?: number, context?: number, maxCandidates?: number, preferLine?: number }} [options]
 *   `maxChars` tope duro (2000 por defecto), `context` renglones de ventana, `maxCandidates` fragmentos
 *   parecidos que se muestran (1 por defecto; «old_string was not found» pide 2) y `preferLine` renglón
 *   que se muestra primero cuando el old_string no está tal cual (lo usa la pista de «otros espacios»).
 * @returns {Excerpt}
 */
export function currentFileExcerpt(content, oldString, options = {}) {
  const maxChars = Number.isInteger(options.maxChars) && options.maxChars > 0 ? options.maxChars : MAX_EXCERPT_CHARS;
  const context = Number.isInteger(options.context) && options.context > 0 ? options.context : EXCERPT_CONTEXT;
  const maxCandidates = Number.isInteger(options.maxCandidates) && options.maxCandidates > 0 ? options.maxCandidates : 1;
  if (typeof content !== 'string' || content === '') return { kind: 'none', text: '', suggestions: [] };
  if (content.length > MAX_SCAN_CHARS) {
    return { kind: 'none', text: clampText(`${EXCERPT_LABEL}: es demasiado grande para mirarlo desde este error; léelo con read y copia el texto exacto.`, maxChars), suggestions: [] };
  }
  const text = content.replace(/\r\n/gu, '\n');
  if (looksBinary(text)) return { kind: 'binary', text: clampText(BINARY_EXCERPT, maxChars), suggestions: [] };
  const wanted = typeof oldString === 'string' ? oldString.replace(/\r\n/gu, '\n') : '';
  if (wanted === '') return { kind: 'none', text: '', suggestions: [] };
  const lines = text.split('\n');
  const total = lines.length;
  const label = `${EXCERPT_LABEL} (${total} ${total === 1 ? 'línea' : 'líneas'})`;
  const spans = matchSpans(text, wanted);
  if (spans.length > 0) return presentExcerpt(text, lines, spans, { label, maxChars });
  return similarExcerpt(text, lines, wanted, { label, maxChars, context, maxCandidates, preferLine: options.preferLine });
}

/**
 * El old_string SÍ está en el archivo: las líneas que lo contienen con su número y el texto exacto para
 * copiar. Si aparece más de una vez, se dice y se sugiere la línea entera (única) cuando alcanza.
 * @param {string} text contenido con finales LF.
 * @param {string[]} lines renglones del archivo.
 * @param {number[][]} spans apariciones del old_string.
 * @param {{ label: string, maxChars: number }} options
 * @returns {Excerpt}
 */
function presentExcerpt(text, lines, spans, { label, maxChars }) {
  const [start, end] = spans[0];
  const firstLine = lineAt(text, start);
  const lastLine = lineAt(text, end > start ? end - 1 : start);
  const from = Math.max(1, firstLine - 1);
  const to = Math.min(lines.length, lastLine + 1);
  const head = [`${label}, tal como está ahora:`];
  let suggestion = text.slice(start, end);
  if (spans.length > 1) {
    const where = sampledLines(text, spans).join(', ') + (spans.length > 12 ? ', …' : '');
    head.push(`El old_string aparece ${spans.length} veces en el archivo (líneas ${where}): agrega contexto para que sea único o usa replace_all.`);
    const widened = fullLines(text, start, end);
    if (matchSpans(text, widened).length === 1) suggestion = widened;
  }
  let block = suggestionBlock(suggestion);
  let suggestions = [suggestion];
  if (block.length > maxChars / 2) {
    // Un old_string enorme no entra en el tope: se dice dónde está, sin repetirlo truncado.
    suggestions = [];
    block = `El texto está en las líneas ${firstLine}–${lastLine} (${suggestion.length} caracteres): es largo y no lo repito aquí; cópialo con read(file_path, offset ${firstLine}, limit ${Math.max(1, to - from + 1 + 20)}).`;
  }
  return { kind: 'present', text: assemble(head, numberedRows(lines, from, to), block, maxChars), suggestions };
}

/**
 * El old_string no está tal cual: los fragmentos más parecidos del archivo actual (hasta `maxCandidates`),
 * cada uno con sus líneas numeradas y el `old_string` sugerido exacto. Si hay más de uno, se aclara.
 * @param {string} text contenido con finales LF.
 * @param {string[]} lines renglones del archivo.
 * @param {string} wanted old_string pedido.
 * @param {{ label: string, maxChars: number, context: number, maxCandidates: number, preferLine?: number }} options
 * @returns {Excerpt}
 */
function similarExcerpt(text, lines, wanted, { label, maxChars, context, maxCandidates, preferLine }) {
  const ranked = rankLines(lines, wanted);
  /** @type {Array<{ line: number, score: number }>} */
  const picked = [];
  const preferred = Number.isInteger(preferLine) ? Number(preferLine) : 0;
  if (preferred >= 1 && preferred <= lines.length) picked.push({ line: preferred, score: 1 });
  for (const item of ranked) {
    if (picked.length >= maxCandidates) break;
    const line = item.index + 1;
    if (picked.some((other) => Math.abs(other.line - line) <= context)) continue;
    if (picked.length > 0 && item.score < picked[0].score / 2) break;
    picked.push({ line, score: item.score });
  }
  if (picked.length === 0) {
    return {
      kind: 'none',
      text: clampText(`${label}: no hay ningún renglón parecido a old_string; puede ser otro archivo o haber cambiado por completo.`, maxChars),
      suggestions: [],
    };
  }
  const head = [`${label}, tal como está ahora:`];
  if (picked.length > 1) head.push(`Hay más de un fragmento parecido: van los dos mejores (líneas ${picked.map((item) => item.line).join(' y ')}).`);
  let budget = maxChars - head.join('\n').length - 1;
  const blocks = [];
  const suggestions = [];
  for (const [i, candidate] of picked.entries()) {
    const from = Math.max(1, candidate.line - Math.floor(context / 2));
    const to = Math.min(lines.length, from + context - 1);
    const run = suggestionAt(lines, candidate.line, wanted);
    const found = matchSpans(text, run.text).length;
    const block = suggestionBlock(run.text, found > 1 ? `aparece ${found} veces: agrega contexto o usa replace_all` : '');
    const header = `${picked.length > 1 ? `Fragmento ${i + 1}` : 'Fragmento'} en la línea ${candidate.line} (renglones ${from}–${to} del archivo actual):`;
    const room = budget - header.length - block.length - 2;
    if (room <= 0) break;
    const rows = numberedRows(lines, from, to);
    const kept = fitRows(rows, room);
    if (kept.length === 0) break;
    const missing = rows.length - kept.length;
    const body = `${header}\n${kept.join('\n')}${missing > 0 ? `\n… (${missing} renglón(es) más en el archivo; read con offset para verlos)` : ''}\n${block}`;
    blocks.push(body);
    suggestions.push(run.text);
    budget -= body.length + 1;
  }
  if (blocks.length === 0) {
    return { kind: 'none', text: clampText(`${label}: los fragmentos parecidos no entran en el tope de ${maxChars} caracteres; léelo con read.`, maxChars), suggestions: [] };
  }
  return { kind: 'similar', text: [head.join('\n'), blocks.join('\n')].join('\n'), suggestions };
}

/**
 * @param {string} content contenido actual del archivo.
 * @param {string} oldString el texto que el modelo mandó.
 * @param {{ maxChars?: number }} [options]
 * @returns {string} una o más oraciones de pista (con el extracto del archivo cuando hay), o cadena vacía
 *   si no hay nada útil que decir.
 */
export function notFoundHint(content, oldString, options = {}) {
  if (typeof content !== 'string' || typeof oldString !== 'string' || oldString === '') return '';
  if (content.length > MAX_SCAN_CHARS) {
    return 'El archivo es demasiado grande para mirarlo desde este error. Búscalo con grep y edita un old_string corto y único.';
  }
  const maxChars = Number.isInteger(options.maxChars) && options.maxChars > 0 ? options.maxChars : MAX_EXCERPT_CHARS;
  const text = content.replace(/\r\n/gu, '\n');
  const wanted = oldString.replace(/\r\n/gu, '\n');
  const lines = wanted.split('\n');
  const join = (lead, excerpt) => (excerpt === '' ? lead : `${lead}\n${excerpt}`);
  if (lines.some((line) => LINE_PREFIX.test(line))) {
    const stripped = lines.map((line) => line.replace(LINE_PREFIX, '')).join('\n');
    if (text.includes(stripped)) {
      const excerpt = currentFileExcerpt(text, stripped, { maxChars }).text;
      return join('Pista: old_string trae el prefijo «N: » que agrega read; ese número no es parte del archivo. Sácalo y reintenta.', excerpt);
    }
  }
  const loose = whitespaceInsensitiveLine(text, wanted);
  if (loose) {
    const excerpt = currentFileExcerpt(text, wanted, { maxChars, context: NOT_FOUND_CONTEXT, preferLine: loose }).text;
    return join(`Pista: el texto existe cerca de la línea ${loose} pero con otros espacios, tabulaciones o saltos de línea. Cópialo exacto desde read (offset ${Math.max(1, loose - 2)}).`, excerpt);
  }
  // El renglón más largo suele ser el más distintivo.
  const probe = lines.map((line) => line.trim()).filter((line) => line.length >= 8).sort((a, b) => b.length - a.length)[0];
  if (probe) {
    const at = text.indexOf(probe);
    if (at >= 0) {
      const line = lineAt(text, at);
      const excerpt = currentFileExcerpt(text, wanted, { maxChars, context: NOT_FOUND_CONTEXT, preferLine: line }).text;
      return join(`Pista: el renglón «${probe.length > 70 ? `${probe.slice(0, 69)}…` : probe}» está en la línea ${line}, pero lo que lo rodea es distinto. Vuelve a leer desde la línea ${Math.max(1, line - 5)} y copia el bloque actual.`, excerpt);
    }
  }
  // Sin coincidencia exacta: el fragmento o los fragmentos más parecidos del archivo actual.
  const excerpt = currentFileExcerpt(text, wanted, { maxChars, context: NOT_FOUND_CONTEXT, maxCandidates: MAX_CANDIDATES });
  if (excerpt.kind === 'similar') {
    const which = excerpt.suggestions.length > 1 ? 'uno de los old_string sugeridos' : 'el old_string sugerido';
    return `Pista: no hay coincidencia exacta; el old_string no está tal cual. En el archivo actual hay texto parecido: si es lo que buscabas, usa ${which}.${STALE_REMINDER}\n${excerpt.text}`;
  }
  if (excerpt.kind === 'binary') return `${excerpt.text}${STALE_REMINDER}`;
  return `Pista: no hay nada parecido en el archivo: ningún renglón se parece a old_string. Puede ser otro archivo o haber cambiado por completo. Vuelve a leerlo antes de reintentar.${STALE_REMINDER}`;
}

/**
 * Renglones completos de la aparición [start, end) ensanchados con contexto arriba y abajo hasta que el
 * bloque resultante sea único en el archivo. Devuelve '' si ni con AMBIGUOUS_CONTEXT renglones por lado se
 * vuelve único: entonces la solución es `replace_all`, no agregar contexto.
 * @param {string} text contenido con finales LF.
 * @param {string[]} lines renglones del archivo.
 * @param {number[]} span aparición [inicio, fin) del old_string.
 * @returns {string}
 */
function uniqueWindow(text, lines, [start, end]) {
  const first = lineAt(text, start);
  const last = lineAt(text, end > start ? end - 1 : start);
  for (let pad = 1; pad <= AMBIGUOUS_CONTEXT; pad++) {
    const from = Math.max(1, first - pad);
    const to = Math.min(lines.length, last + pad);
    if (from === first && to === last) continue;
    const block = lines.slice(from - 1, to).join('\n');
    if (matchSpans(text, block).length === 1) return block;
  }
  return '';
}

/**
 * Qué hacer cuando `edit`/`multi_edit` rechazan el cambio porque `old_string` aparece varias veces (el host
 * dice cuántas y nada más). Agrega los renglones de cada aparición —número de línea y la línea tal cual,
 * hasta MAX_AMBIGUOUS_SHOWN apariciones— y cómo desambiguar: contexto de arriba o de abajo, que se ofrece ya
 * armado cuando alcanza, o `replace_all`. Tope MAX_EXCERPT_CHARS y nunca contenido binario, como el resto.
 * El mensaje del host queda arriba del todo: la clave del registro de carencias no cambia.
 * @param {string} content contenido actual del archivo.
 * @param {string} oldString el texto que el modelo mandó.
 * @param {{ maxChars?: number, count?: boolean }} [options] `count: false` omite la oración del conteo porque
 *   quien llama ya la dijo (multi_edit numera el reemplazo que falló).
 * @returns {string} la pista, o '' si el old_string no aparece más de una vez.
 */
export function ambiguousHint(content, oldString, options = {}) {
  if (typeof content !== 'string' || typeof oldString !== 'string' || oldString === '') return '';
  const maxChars = Number.isInteger(options.maxChars) && options.maxChars > 0 ? options.maxChars : MAX_EXCERPT_CHARS;
  const count = options.count !== false;
  if (content.length > MAX_SCAN_CHARS) {
    return clampText(count
      ? 'El old_string aparece más de una vez en un archivo demasiado grande para mirarlo desde este error: agrega contexto de arriba o de abajo al old_string, o usa replace_all.'
      : 'El archivo es demasiado grande para mirarlo desde este error: agrega contexto de arriba o de abajo al old_string, o usa replace_all.', maxChars);
  }
  const text = content.replace(/\r\n/gu, '\n');
  const spans = matchSpans(text, oldString.replace(/\r\n/gu, '\n'));
  if (spans.length < 2) return '';
  if (looksBinary(text)) return count ? clampText(BINARY_EXCERPT, maxChars) : '';
  const lines = text.split('\n');
  const where = sampledLines(text, spans);
  const shown = where.slice(0, MAX_AMBIGUOUS_SHOWN);
  const unico = spans.length === 2 ? 'las dos apariciones' : `las ${spans.length} apariciones`;
  const head = [count
    ? `El old_string aparece ${spans.length} veces en el archivo (líneas ${where.join(', ')}${spans.length > where.length ? ', …' : ''}): agrega contexto de arriba o de abajo al old_string para que sea único, o usa replace_all para cambiar ${unico}.`
    : 'Renglones de cada aparición (texto exacto del archivo actual):'];
  if (spans.length > where.length) {
    head.push(`Van las ${shown.length} primeras apariciones; se omiten ${spans.length - shown.length}.`);
  } else if (where.length > shown.length) {
    const resto = where.slice(shown.length);
    const donde = resto.length === 1 ? "la línea " + resto[0] : "las líneas " + resto.join(", ");
    head.push("Van las " + shown.length + " primeras apariciones; el resto está en " + donde + ".");
  }
  const rows = shown.map((line) => `${line}: ${lines[line - 1] ?? ''}`);
  const widened = uniqueWindow(text, lines, spans[0]);
  const block = widened === '' ? '' : `Con contexto de arriba y de abajo ya es único (texto exacto del archivo actual):\n${fenced(widened)}`;
  return assemble(head, rows, block, maxChars);
}
