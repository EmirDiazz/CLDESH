// «Revertir archivo» → «Confirmar»: el botón de confirmar aparece encima de la parte derecha del que se
// pulsó, así que el segundo clic de un doble clic revertía el archivo sin preguntar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

/** React mínimo: el estado sobrevive entre renders; los efectos no hacen falta acá. */
function fakeReact() {
  const slots = [];
  let cursor = 0;
  return {
    start() { cursor = 0; },
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], (value) => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
    },
    useRef(initial) { const index = cursor++; return (slots[index] ||= { current: initial }); },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useMemo: (make) => make(),
    useCallback: (fn) => fn,
  };
}

function load(react) {
  let exported;
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === 'react' ? react : {})); } } },
    console, setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'client.js' });
  return exported;
}

function buttons(node, out = []) {
  if (Array.isArray(node)) { for (const item of node) buttons(item, out); return out; }
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'button') out.push(node);
  buttons(node.children, out);
  return out;
}

test('el segundo clic de un doble clic no confirma la reversión', () => {
  const react = fakeReact();
  const { FileRow } = load(react).__test;
  const reverted = [];
  const file = { path: 'C:\\p\\notas.txt', status: 'added', revertible: true, before: null, after: 'uno\n' };
  const render = () => {
    react.start();
    return buttons(FileRow({ file, groupId: 'g', base: 'C:\\p', accepted: false, busy: false, pending: false, focusedPath: null, focusTick: 0, onAccept: () => {}, onRevert: (f) => reverted.push(f) }));
  };
  const named = (list, text) => list.find((button) => button.children.includes(text));

  named(render(), 'Revertir archivo').props.onClick({ detail: 1 });
  named(render(), 'Confirmar').props.onClick({ detail: 2 });
  assert.equal(reverted.length, 0);

  // La pregunta sigue abierta y un clic aparte (o el teclado, detail 0) confirma.
  named(render(), 'Confirmar').props.onClick({ detail: 1 });
  assert.equal(reverted.length, 1);
  assert.equal(reverted[0], file);
});
