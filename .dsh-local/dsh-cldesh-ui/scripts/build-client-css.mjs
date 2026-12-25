// Copia la hoja de estilos del plugin (lib/client.css) al bloque generado de lib/client.js.
//
//   node .dsh-local/dsh-cldesh-ui/scripts/build-client-css.mjs           # reescribe el bloque
//   node .dsh-local/dsh-cldesh-ui/scripts/build-client-css.mjs --check   # falla si está desactualizado
//
// El cargador de DSH sirve un solo archivo por plugin de cliente (lib/client.js, sin imports
// relativos). La hoja se edita en lib/client.css, con resaltado y sin escapes de plantilla, y este
// script la pega como `const CSS = `…`` entre `// BEGIN:client-css` y `// END:client-css`.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const lib = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib');
const BEGIN = '// BEGIN:client-css';
const END = '// END:client-css';

/** Texto de la hoja → cuerpo de una plantilla de JS que, evaluada, devuelve el mismo texto. */
export function toTemplateBody(css) {
  return css.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

/** Bloque generado completo (con la indentación de client.js). */
export function renderBlock(css) {
  const body = css.endsWith('\n') ? css : css + '\n';
  return [
    `    ${BEGIN} (generado por scripts/build-client-css.mjs desde lib/client.css — no editar a mano)`,
    '    const CSS = `',
    toTemplateBody(body) + '`;',
    `    ${END}`
  ].join('\n');
}

/** client.js con el bloque reemplazado; lanza si faltan los marcadores. */
export function applyBlock(source, css) {
  // Un clon en Windows trae CRLF: se compone en LF y se devuelve con el salto de línea de client.js.
  if (source.includes('\r\n')) return applyBlock(source.replaceAll('\r\n', '\n'), css).replaceAll('\n', '\r\n');
  css = css.replaceAll('\r\n', '\n');
  const start = source.indexOf(BEGIN);
  const finish = source.indexOf(END);
  if (start < 0 || finish < 0 || finish < start) throw new Error(`No encuentro ${BEGIN} … ${END} en lib/client.js`);
  const lineStart = source.lastIndexOf('\n', start) + 1;
  const lineEnd = source.indexOf('\n', finish);
  return source.slice(0, lineStart) + renderBlock(css) + source.slice(lineEnd);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = path.join(lib, 'client.js');
  const current = readFileSync(target, 'utf8');
  const next = applyBlock(current, readFileSync(path.join(lib, 'client.css'), 'utf8'));
  if (next === current) {
    console.log('client-css: al día');
  } else if (process.argv.includes('--check')) {
    console.error('client-css: lib/client.js está desactualizado; ejecuta `node .dsh-local/dsh-cldesh-ui/scripts/build-client-css.mjs`');
    process.exitCode = 1;
  } else {
    writeFileSync(target, next);
    console.log('client-css: bloque actualizado');
  }
}
