// Botones masivos «armados» de «Tus subagentes»: el segundo clic de un doble clic (o mantener Enter)
// no puede contar como confirmación y borrar subagentes sin querer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

/** React mínimo: el estado sobrevive entre renders; los efectos no hacen falta acá. */
function fakeReact() {
  const slots = [];
  let cursor = 0;
  return {
    start() { cursor = 0; },
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (value) => { slots[index] = typeof value === "function" ? value(slots[index]) : value; }];
    },
    useRef(initial) { const index = cursor++; return (slots[index] ||= { current: initial }); },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useSyncExternalStore: (_subscribe, get) => get(),
  };
}

function load(react, fetchCalls) {
  let exported;
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === "react" ? react : {})); } } },
    console, setTimeout, clearTimeout, queueMicrotask, AbortController,
    fetch: async (url, init) => {
      fetchCalls.push(JSON.parse(init.body));
      return { ok: true, json: async () => ({ type: "server-response", result: { ok: true, value: { deletedIds: JSON.parse(init.body).ids } } }) };
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  return /** @type {any} */ (exported);
}

const snapshot = {
  ids: ["a", "a1", "a2"],
  byId: {
    a: { id: "a" },
    a1: { id: "a1", origin: "subagent", parentId: "a", running: true },
    a2: { id: "a2", origin: "subagent", parentId: "a", running: true },
  },
  projectionsBySession: { a: { values: { subagentCatalog: [{ id: "a1", mode: "continuable", label: "Uno" }, { id: "a2", mode: "continuable", label: "Dos" }] } } },
};

function panel() {
  const fetchCalls = [];
  const react = fakeReact();
  const { LiveChildren, createSessionsFacade } = load(react, fetchCalls).__test;
  const sessions = { list: { getSnapshot: () => snapshot, subscribe: () => () => {} } };
  const uiWorkspace = { selection: { getSnapshot: () => ({ sessionId: "a" }) }, openSession() {} };
  const facade = createSessionsFacade({ get: (name) => ({ sessions, uiWorkspace })[name] });
  const find = (node, out = []) => {
    if (Array.isArray(node)) { for (const item of node) find(item, out); return out; }
    if (!node || typeof node !== "object") return out;
    if (node.type === "button" && node.props.className === "dsr-live-bulk-btn") out.push(node);
    find(node.children, out);
    return out;
  };
  const button = (prefix) => {
    react.start();
    const found = find(LiveChildren({ sessions: facade })).find((node) => node.children.join("").startsWith(prefix));
    assert.ok(found, "falta el botón " + prefix);
    return found;
  };
  return { button, fetchCalls };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

for (const [idle, armed] of [["Detener activos", "¿Detener 2? Confirmar"], ["Borrar todos", "¿Borrar 2? Confirmar"]]) {
  test(`«${idle}»: un doble clic solo arma la confirmación`, async () => {
    const { button, fetchCalls } = panel();
    button(idle).props.onClick({ detail: 1 });
    button(armed).props.onClick({ detail: 2 });
    await settle();
    assert.equal(fetchCalls.length, 0);
    // Un clic aparte (o el teclado, detail 0) confirma.
    button(armed).props.onClick({ detail: 1 });
    await settle();
    assert.equal(fetchCalls.length, 1);
    assert.deepEqual(fetchCalls[0].ids, ["a1", "a2"]);
  });

  test(`«${idle}»: mantener Enter no confirma`, () => {
    const { button } = panel();
    let prevented = 0;
    const key = (repeat) => ({ key: "Enter", repeat, preventDefault: () => { prevented += 1; }, stopPropagation() {} });
    button(idle).props.onKeyDown(key(true));
    button(idle).props.onKeyDown(key(false));
    assert.equal(prevented, 1);
  });
}
