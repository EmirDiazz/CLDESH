// El vigía del borrador restaurado cierra el menú «/» que el host abre solo al recargar, pero nunca
// el que la persona acaba de abrir escribiendo. Lexical cancela `beforeinput`, así que `input` no llega.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function mount() {
  let exported;
  const listeners = new Map();
  const input = { textContent: "/" };
  const document = {
    body: {},
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    querySelector: (selector) => (selector === "[data-composer-input]" ? input : null),
  };
  const timers = [];
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === "react" ? { createElement: () => null } : {})); } } },
    document,
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: (fn) => timers.push(fn), clearTimeout: () => {}, queueMicrotask, console,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  let dismissed = 0;
  const controller = { menu: { getSnapshot: () => ({ open: true, hit: { trigger: "/" } }) }, dismiss: () => { dismissed += 1; } };
  const dispose = exported.__test.installRestoredMenuGuard(() => controller);
  const composerTarget = { closest: (selector) => (selector === "[data-composer-input]" ? input : null) };
  return {
    emit: (type) => listeners.get(type)?.({ target: composerTarget }),
    runTimers: () => timers.splice(0).forEach((fn) => fn()),
    dismissed: () => dismissed,
    listeners,
    dispose,
  };
}

test("un menú abierto por un borrador restaurado se cierra", () => {
  const guard = mount();
  guard.runTimers();
  assert.equal(guard.dismissed(), 1);
});

for (const type of ["keydown", "beforeinput", "input", "paste"]) {
  test(`después de «${type}» el menú es de la persona y no se cierra`, () => {
    const guard = mount();
    guard.emit(type);
    guard.runTimers();
    assert.equal(guard.dismissed(), 0);
  });
}

test("al desmontarse no deja escuchas", () => {
  const guard = mount();
  guard.dispose();
  assert.equal(guard.listeners.size, 0);
});
