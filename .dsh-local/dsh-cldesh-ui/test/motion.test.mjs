// Entradas del chat: solo se animan las filas que agrega el turno en vivo. Abrir, cambiar o paginar un
// chat no marca nada. Además: lo que la persona despliega y el fundido de salida de las capas propias.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function load() {
  let exported;
  const timers = [];
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === "react" ? { createElement: () => null } : {})); } } },
    setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout: () => {}, queueMicrotask, console,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  return { api: exported.__test, timers };
}

/** Elemento mínimo: atributos, hijos, `closest`, `matches` y `querySelectorAll` de selectores de atributo. */
function el(attrs = {}, children = []) {
  const node = {
    nodeType: 1,
    attrs: { ...attrs },
    children: [],
    parentElement: null,
    getAttribute: (name) => node.attrs[name] ?? null,
    hasAttribute: (name) => name in node.attrs,
    setAttribute: (name, value) => { node.attrs[name] = String(value); },
    removeAttribute: (name) => { delete node.attrs[name]; },
    matches: (selector) => selector.split(",").some((part) => {
      const wanted = [...part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
      return wanted.length > 0 && wanted.every(([, name, value]) => name in node.attrs && (value === undefined || node.attrs[name] === value));
    }),
    closest: (selector) => { let at = node; while (at && !at.matches(selector)) at = at.parentElement; return at; },
    querySelectorAll: (selector) => node.children.flatMap((child) => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]),
    append: (...kids) => { for (const kid of kids) { kid.parentElement = node; node.children.push(kid); } },
    prepend: (kid) => { kid.parentElement = node; node.children.unshift(kid); },
  };
  node.append(...children);
  return node;
}
const item = (key, kind = "tool-call") => el({ "data-chat-flow-kind": kind, "data-chat-flow-key": key });
const column = (...items) => el({ "data-chat-flow": "" }, items);
const added = (...nodes) => [{ type: "childList", addedNodes: nodes }];
const entering = (flow) => flow.querySelectorAll("[data-cldesh-enter]").map((n) => n.getAttribute("data-chat-flow-key"));

function setup(history = 30) {
  const { api } = load();
  let clock = 1000;
  const later = [];
  const enter = api.createChatEntrance({ now: () => clock, setTimer: (fn) => later.push(fn), settleMs: 900, maxBatch: 6 });
  const flow = column(...Array.from({ length: history }, (_, i) => item("h" + i)));
  const view = el({ "data-conversation-session": "s1" }, [flow]);
  return { api, enter, flow, view, tick: (ms) => { clock += ms; }, expire: () => later.splice(0).forEach((fn) => fn()) };
}

test("abrir un chat largo no marca ninguna fila del historial", () => {
  const { enter, flow, view } = setup();
  enter(added(view));
  assert.deepEqual(entering(flow), []);
});

test("el historial que sigue llegando en tandas tampoco se anima", () => {
  const { enter, flow, view, tick } = setup(3);
  enter(added(view));
  tick(200);
  const late = item("h-late");
  flow.append(late);
  enter(added(late));
  tick(2000);
  const batch = Array.from({ length: 10 }, (_, i) => item("b" + i));
  flow.append(...batch);
  enter(added(...batch));
  assert.deepEqual(entering(flow), []);
});

test("una fila nueva del turno entra una sola vez y la marca se quita", () => {
  const { enter, flow, view, tick, expire } = setup();
  enter(added(view));
  tick(2000);
  const fresh = item("n1", "user");
  flow.append(fresh);
  enter(added(fresh));
  assert.deepEqual(entering(flow), ["n1"]);
  expire();
  assert.deepEqual(entering(flow), []);
  // React la vuelve a montar o la mueve: la clave ya está vista.
  enter(added(fresh));
  assert.deepEqual(entering(flow), []);
});

test("cargar mensajes anteriores (arriba) no anima", () => {
  const { enter, flow, view, tick } = setup();
  enter(added(view));
  tick(2000);
  const older = item("viejo");
  flow.prepend(older);
  enter(added(older));
  assert.deepEqual(entering(flow), []);
});

test("las filas dentro de un grupo de pasos usan la columna de afuera", () => {
  const { enter, flow, view, tick } = setup();
  enter(added(view));
  tick(2000);
  const inner = item("g1", "context");
  const group = el({ "data-chat-group-key": "g" }, [column(inner)]);
  flow.append(group);
  enter(added(group));
  assert.deepEqual(entering(flow), ["g1"]);
});

test("cambiar de sesión reusando la columna da por visto el historial nuevo", () => {
  const { enter, flow, view, tick } = setup();
  enter(added(view));
  tick(2000);
  view.setAttribute("data-conversation-session", "s2");
  const other = [item("x1"), item("x2")];
  flow.append(...other);
  enter(added(...other));
  assert.deepEqual(entering(flow), []);
});

test("solo la herramienta que pasa de running a terminada recibe el pulso", () => {
  const { enter } = setup();
  const tool = el({ "data-tool": "pwsh", "data-state": "ok" });
  const change = (oldValue) => [{ type: "attributes", attributeName: "data-state", oldValue, target: tool, addedNodes: [] }];
  enter(change("preparing"));
  assert.equal(tool.hasAttribute("data-cldesh-done"), false);
  enter(change("running"));
  assert.equal(tool.hasAttribute("data-cldesh-done"), true);
});

test("desplegar marca la columna un instante; otras teclas y lo ya abierto no", () => {
  const { api, timers } = load();
  const listeners = new Map();
  const doc = { addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: (type) => listeners.delete(type) };
  const dispose = api.installDisclosureMotion(doc);
  const toggle = el({ "aria-expanded": "false" });
  const flow = column(el({}, [toggle]));
  listeners.get("keydown")({ type: "keydown", key: "Tab", target: toggle });
  assert.equal(flow.hasAttribute("data-cldesh-opening"), false);
  listeners.get("click")({ type: "click", target: toggle });
  assert.equal(flow.hasAttribute("data-cldesh-opening"), true);
  timers.splice(0).forEach((fn) => fn());
  assert.equal(flow.hasAttribute("data-cldesh-opening"), false);
  toggle.setAttribute("aria-expanded", "true");
  listeners.get("keydown")({ type: "keydown", key: "Enter", target: toggle });
  assert.equal(flow.hasAttribute("data-cldesh-opening"), false);
  dispose();
  assert.equal(listeners.size, 0);
});

test("la salida de una capa propia deja de ser modal en el acto; sin WAAPI se quita ya", () => {
  const { api } = load();
  const plain = { removed: 0, remove() { this.removed++; } };
  api.fadeOutAndRemove(plain);
  assert.equal(plain.removed, 1);
  const surface = el({ "aria-modal": "true" });
  let finish;
  const layer = { removed: 0, style: {}, remove() { this.removed++; }, animate: () => ({ set onfinish(fn) { finish = fn; } }) };
  api.fadeOutAndRemove(layer, surface);
  assert.equal(layer.removed, 0);
  assert.equal(layer.inert, true);
  assert.equal(layer.style.pointerEvents, "none");
  assert.equal(surface.hasAttribute("aria-modal"), false);
  finish();
  finish();
  assert.equal(layer.removed, 1);
});
