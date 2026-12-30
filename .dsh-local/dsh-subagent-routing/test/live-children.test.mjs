// «Tus subagentes → En esta conversación» en el host 0.3: la lista de sesiones ya no trae `current` ni
// existe `sessions.openSubagent`. Sin eso se listaban los hijos de todos los chats (y «Borrar todos»
// los alcanzaba) y «Abrir» cerraba el panel sin ir a ningún lado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function loadModule() {
  /** @type {any} */
  let exported;
  const react = { createElement: (type, props, ...children) => ({ type, props, children }), Fragment: "fragment" };
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === "react" ? react : {})); } } },
    console, setTimeout, clearTimeout, queueMicrotask, AbortController,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  return exported;
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const { readLiveChildren, currentSessionOf, createSessionsFacade, resolveChild, openChild } = loadModule().__test;

// Forma real de la lista en 0.3: sin `current` y con el catálogo de cada padre como proyección.
const snapshot = {
  ids: ["a", "b", "a1"],
  byId: {
    a: { id: "a" },
    b: { id: "b" },
    a1: { id: "a1", origin: "subagent", parentId: "a", running: false },
  },
  projectionsBySession: {
    a: { values: { subagentCatalog: [{ id: "a1", mode: "continuable", label: "Uno" }, { id: "a2", mode: "one-shot", label: "Dos" }] } },
    b: { values: { subagentCatalog: [{ id: "b1", mode: "continuable", label: "De otro chat" }] } },
  },
};

function facadeFor(currentId, opened = []) {
  const sessions = {
    list: { getSnapshot: () => snapshot, subscribe: () => () => {} },
    subagentAddress: (id) => (id === "a1" ? { parentSessionId: "a", childSessionId: "a1", mode: "continuable" } : undefined),
  };
  const uiWorkspace = {
    selection: { getSnapshot: () => (currentId ? { sessionId: currentId } : {}) },
    openSession: (target) => opened.push(target),
  };
  return createSessionsFacade({ get: (name) => ({ sessions, uiWorkspace })[name] });
}

test("solo lista los hijos del chat abierto, incluidos los del catálogo sin fila", () => {
  const facade = facadeFor("a");
  assert.equal(currentSessionOf(facade), "a");
  const result = readLiveChildren(facade);
  assert.deepEqual(plain(result.children.map((c) => c.id)).sort(), ["a1", "a2"]);
  assert.equal(result.rootId, "a");
});

test("un chat sin subagentes no muestra los de otros", () => {
  const result = readLiveChildren(facadeFor("b"));
  assert.deepEqual(plain(result.children.map((c) => c.id)), ["b1"]);
});

test("sin chat abierto no se lista nada (no hay acciones masivas sobre todos los chats)", () => {
  const result = readLiveChildren(facadeFor(undefined));
  assert.deepEqual(plain(result.children), []);
  assert.equal(result.error, "");
});

test("«Abrir» navega con uiWorkspace por la dirección del hijo", () => {
  const opened = [];
  const facade = facadeFor("a", opened);
  const target = resolveChild(facade, "a1");
  assert.equal(openChild(facade, target), true);
  assert.deepEqual(plain(opened), [{ parentSessionId: "a", childSessionId: "a1", mode: "continuable" }]);
});
