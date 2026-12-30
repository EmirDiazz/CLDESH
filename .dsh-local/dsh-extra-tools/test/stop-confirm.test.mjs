// «Detener» en «Shells y trabajos»: la pregunta aparece con su «Detener» bajo el puntero, así que el
// segundo clic de un doble clic detenía el trabajo sin que la persona confirmara nada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function load() {
  const slots = [];
  let cursor = 0;
  let exported;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], (value) => { slots[index] = value; }];
    },
    useRef(initial) { const index = cursor++; return (slots[index] ||= { current: initial }); },
    useEffect: () => {},
  };
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === 'react' ? react : {})); } } },
    console, setTimeout, clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'client.js' });
  return { StopButton: exported.__test.StopButton, start: () => { cursor = 0; } };
}

function buttons(node, out = []) {
  if (Array.isArray(node)) { for (const item of node) buttons(item, out); return out; }
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'button') out.push(node);
  buttons(node.children, out);
  return out;
}

test('el segundo clic de un doble clic no confirma «Detener»', () => {
  const { StopButton, start } = load();
  let stopped = 0;
  const render = () => { start(); return buttons(StopButton({ label: 'Detener', question: '¿Detener?', busy: false, onConfirm: () => stopped++ })); };
  render()[0].props.onClick({ detail: 1 });
  const confirm = render()[1];
  confirm.props.onClick({ detail: 2 });
  assert.equal(stopped, 0);
  assert.equal(render().length, 2, 'la pregunta sigue abierta');
  render()[1].props.onClick({ detail: 1 });
  assert.equal(stopped, 1);
});
