// Quitar un respaldo: un doble clic no se lleva también el que sube a ese lugar, y con teclado el foco
// pasa a la fila siguiente en vez de perderse en el cuerpo de la página.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'client.js'), 'utf8');

/** React mínimo: refs que sobreviven entre renders y efectos de layout que se corren a mano. */
function fakeReact() {
  const refs = [];
  let cursor = 0;
  const effects = [];
  return {
    start() { cursor = 0; effects.length = 0; },
    flush() { for (const effect of effects.splice(0)) effect(); },
    createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.flat(Infinity) } }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: (initial) => (refs[cursor] ||= { current: initial }, refs[cursor++]),
    useEffect: () => {},
    useLayoutEffect: (effect) => effects.push(effect),
    useSyncExternalStore: (_subscribe, get) => get(),
  };
}

function load(react) {
  let exports;
  const window = { __ModuleLoader__: { load: ({ factory }) => { exports = factory((name) => { if (name === 'react') return react; throw new Error('require ' + name); }); } } };
  const sandbox = { window, console, JSON, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'client.js' });
  return exports;
}

function find(node, match, out = []) {
  if (Array.isArray(node)) { for (const item of node) find(item, match, out); return out; }
  if (!node || typeof node !== 'object' || !node.props) return out;
  if (match(node)) out.push(node);
  find(node.props.children, match, out);
  return out;
}

const chain = [
  { provider: 'a', model: 'uno' },
  { provider: 'b', model: 'dos' },
  { provider: 'c', model: 'tres' },
];

function renderPanel() {
  const react = fakeReact();
  const exports = load(react);
  const registered = [];
  const ctx = {
    slots: { inject: (_name, fn) => fn(), register: (options, component) => { registered.push({ options, component }); return () => {}; } },
    layout: { selectPanel() {} },
    remote: { session: { modelCatalog: async () => ({ ok: true, value: null }) }, $on: () => () => {} },
    on: () => () => {},
  };
  exports.apply(ctx);
  const element = registered.find((entry) => entry.options.name === 'main').component();
  const writes = [];
  const settings = { status: 'ready', writable: true, value: { enabled: false, chain } };
  const store = (value) => ({ subscribe: () => () => {}, getSnapshot: () => value, retain: () => () => {}, reload: async () => {} });
  react.start();
  const tree = element.type({
    ...element.props,
    settingsScope: { ...store(settings), set: async (field, value) => { writes.push([field, value]); } },
    catalogStore: store({ status: 'ready', value: { groups: [], routableProviders: [] } }),
    fallbackStore: store({ cooldowns: [] }),
  });
  return { tree, writes };
}

test('el segundo clic de un doble clic en «Quitar modelo» no quita otro respaldo', async () => {
  const { tree, writes } = renderPanel();
  const remove = find(tree, (node) => node.type === 'button' && /^Quitar modelo:/.test(node.props['aria-label'] || ''));
  assert.equal(remove.length, 3);
  remove[1].props.onClick({ detail: 2 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, []);
  // Un clic (detail 1) y la activación por teclado (detail 0) siguen quitando.
  remove[1].props.onClick({ detail: 1 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][1].map((route) => route.model), ['uno', 'tres']);
});

test('mantener Enter en «Quitar modelo» no repite el borrado', () => {
  const { tree } = renderPanel();
  const [remove] = find(tree, (node) => node.type === 'button' && /^Quitar modelo:/.test(node.props['aria-label'] || ''));
  let prevented = 0;
  const key = (repeat) => ({ key: 'Enter', repeat, preventDefault: () => { prevented += 1; } });
  remove.props.onKeyDown(key(true));
  remove.props.onKeyDown(key(false));
  assert.equal(prevented, 1);
});

test('tras quitar un respaldo el foco va a «Quitar» de la fila que ocupa su lugar', () => {
  const react = fakeReact();
  const { useRowShift } = load(react).__test;
  const focused = [];
  const rows = ['a/uno', 'b/dos', 'c/tres'].map((key) => ({
    key,
    offsetTop: 0,
    parentElement: null,
    querySelector: (selector) => (selector.includes('data-dshr-remove') ? { focus: () => focused.push(key) } : null),
  }));
  const render = (order) => { react.start(); const shift = useRowShift(order.join('\n'), false); for (const row of rows) shift.ref(row.key)(order.includes(row.key) ? row : null); return shift; };
  let shift = render(['a/uno', 'b/dos', 'c/tres']);
  react.flush();
  shift.beforeRemove(1);
  render(['a/uno', 'c/tres']);
  react.flush();
  assert.deepEqual(focused, ['c/tres']);
  // Si era la última, pasa a la anterior.
  shift = render(['a/uno', 'c/tres']);
  shift.beforeRemove(1);
  render(['a/uno']);
  react.flush();
  assert.deepEqual(focused, ['c/tres', 'a/uno']);
});
