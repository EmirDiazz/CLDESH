// Al detener un turno, el host escribe «Error: tool call aborted» (en inglés) en la cabecera de la fila
// de la herramienta que estaba corriendo. Las filas del host y las propias tienen que decirlo en español.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
let helpers;
vm.runInNewContext(source, {
  window: { __ModuleLoader__: { load({ factory }) { helpers = factory(() => ({ createElement() {}, useState() {}, useEffect() {} })).__test; } } },
  console, URL, URLSearchParams,
});

const SPANISH = 'Se interrumpió al detener el turno; puede haber quedado a medias.';

/** Fila de herramienta mínima: un nodo de texto en la cabecera (o en el detalle desplegado). */
function fakeRow(value, { inHeader = true, state = 'error' } = {}) {
  const parent = {
    nodeType: 1,
    childNodes: [],
    closest: (selector) => (inHeader && state === 'error' && selector.includes('[data-disclosure-row]') ? parent : null),
  };
  const text = { nodeType: 3, nodeValue: value, parentElement: parent };
  parent.childNodes.push(text);
  const row = { nodeType: 1, childNodes: [parent] };
  return { root: { querySelectorAll: () => [row] }, text };
}

test('una fila del host detenida a mitad de camino lo dice en español', () => {
  const { root, text } = fakeRow('Error: tool call aborted');
  helpers.decorateGoalReasons(root);
  assert.equal(text.nodeValue, SPANISH);
});

test('antes de ejecutarse también se traduce', () => {
  const { root, text } = fakeRow('Error: tool call aborted before dispatch');
  helpers.decorateGoalReasons(root);
  assert.equal(text.nodeValue, 'No llegó a ejecutarse: el turno se detuvo.');
});

test('no toca otros errores, el detalle desplegado ni la salida de una fila que salió bien', () => {
  for (const [value, options] of [
    ['Error: comando no encontrado', {}],
    ['Error: tool call aborted', { inHeader: false }],
    ['Error: tool call aborted', { state: 'done' }],
    ['el log dice: Error: tool call aborted', {}],
  ]) {
    const { root, text } = fakeRow(value, options);
    helpers.decorateGoalReasons(root);
    assert.equal(text.nodeValue, value);
  }
});

test('las filas propias reciben el mismo texto en español', () => {
  const content = [{ type: 'text', text: 'Error: tool call aborted' }];
  assert.equal(helpers.spanishStopReason(content)[0].text, SPANISH);
});
