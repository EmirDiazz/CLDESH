// «Reabrir» con cambios sin guardar: el botón de confirmar es el mismo nodo, así que el segundo clic de
// un doble clic (o mantener Enter) descartaba los cambios sin que la persona llegara a leer la pregunta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function view(state, onReload) {
  let exports;
  let slot = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
    useState: (init) => {
      const key = `s${slot++}`;
      return [Object.hasOwn(state, key) ? state[key] : (typeof init === 'function' ? init() : init), () => {}];
    },
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
  };
  const sandbox = {
    window: { __ModuleLoader__: { load: ({ factory }) => { exports = factory((name) => { if (name === 'react') return react; throw new Error(name); }); } } },
    URL, URLSearchParams, encodeURIComponent, decodeURIComponent, console,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'client.js' });
  const deps = { fetch: async () => ({ ok: true, json: async () => ({}) }), window: {}, timers: { setTimeout: () => 1, clearTimeout: () => {} } };
  const address = { scope: 'session', sessionId: 'chat', path: 'informe.docx' };
  const tree = exports.__test.makeView(exports.__test.APPS.wordcraft, deps)({ address, bytes: new Uint8Array([1]), onReload });
  return tree.children[0].children[2].children.filter(Boolean).at(-1);
}

const installed = { s1: { apps: { wordcraft: { installed: true, web: true } } }, s2: 0 };

test('el segundo clic de un doble clic no descarta los cambios', () => {
  let reloads = 0;
  const armed = view({ s0: { tone: 'ok', dirty: true, reloadArmed: true }, ...installed }, () => reloads++);
  assert.equal(armed.children[0], '¿Descartar cambios?');
  armed.props.onClick({ detail: 2 });
  assert.equal(reloads, 0);
  armed.props.onClick({ detail: 1 });
  assert.equal(reloads, 1);
});

test('mantener Enter en «Reabrir» no confirma el descarte', () => {
  const button = view({ s0: { tone: 'ok', dirty: true }, ...installed }, () => {});
  let prevented = 0;
  const key = (repeat) => ({ key: 'Enter', repeat, preventDefault: () => { prevented += 1; } });
  button.props.onKeyDown(key(true));
  button.props.onKeyDown(key(false));
  assert.equal(prevented, 1);
});
