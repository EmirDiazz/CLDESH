// Ajustes → General a 390 px: el desplegable «Escritura en el espacio de trabajo» dejaba la descripción
// de «Permisos» en una columna de 59 px (una o dos palabras por renglón). El control tiene que bajar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../lib/client.css', import.meta.url), 'utf8');

/** Cuerpo de cada bloque `@media (max-width:760px)`, contando llaves. */
function narrowBlocks(source) {
  const blocks = [];
  let from = 0;
  for (;;) {
    const start = source.indexOf('@media (max-width:760px){', from);
    if (start < 0) return blocks.join('\n');
    let depth = 0;
    let end = source.indexOf('{', start);
    do {
      if (source[end] === '{') depth += 1;
      else if (source[end] === '}') depth -= 1;
      end += 1;
    } while (depth > 0 && end < source.length);
    blocks.push(source.slice(start, end));
    from = end;
  }
}

test('en pantalla angosta una fila de ajustes deja bajar el control y conserva el ancho del texto', () => {
  const narrow = narrowBlocks(css);
  assert.match(narrow, /\[class\*="_row"\]:has\(> \[class\*="_rowText"\]\)\{flex-wrap:wrap\}/u);
  assert.match(narrow, /> \[class\*="_rowText"\]\{flex:1 1 11rem;min-width:0\}/u);
});
