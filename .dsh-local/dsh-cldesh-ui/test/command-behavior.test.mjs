// Todos los comandos «/» del host responden igual a Enter y al menú, y el menú en línea encuentra
// su controlador (el host 0.3 los guarda por vínculo de sesión, no por id).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function loadModule() {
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

const plain = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

/** commandUi falso con la forma que usa el parche: el dispatch original reclama los argumentos. */
function patchedCommandUi(hints) {
  const module = loadModule();
  const runs = [];
  const claims = [];
  const commandUi = {
    directory: { resolve: (_sid, name) => (name in hints ? { name, input: { hint: hints[name] } } : undefined) },
    live: { contributions: new Map(), decorations: new Map() },
    consumeVia: () => {},
    runDetached: (_desc, _session, line) => runs.push(line),
    dispatch(pick) {
      claims.push(pick.candidate.name);
      return { claim: { token: `/${pick.candidate.name} ` } };
    },
  };
  const patch = module.__test.createCommandUiPatcher({
    svc: () => undefined, recordRecentCommand: () => {}, readRecentCommands: () => [], rememberSlashRows: () => {},
    preferCommandHighlight: () => {}, charAfterSpan: () => "", clearComposerSlashDraft: () => {}, clearComposer: () => {}, flash: () => {},
  });
  patch(commandUi);
  /** Elige `name` en el menú habiendo escrito `typed`. */
  const pick = (name, typed, position = "leading") => commandUi.dispatch({
    session: { sessionId: "s" }, candidate: { name }, action: "pick", position,
    span: { start: 0, end: typed.length },
  });
  return { pick, runs, claims };
}

test("un comando sin argumentos corre al elegirlo, escrito entero o a medias", () => {
  const ui = patchedCommandUi({ status: "(sin argumentos)" });
  assert.equal(ui.pick("status", "/status"), "handled");
  assert.equal(ui.pick("status", "/stat"), "handled");
  assert.deepEqual(ui.runs, ["/status", "/status"]);
  assert.deepEqual(ui.claims, []);
});

test("/goal se comporta como los demás comandos que usan el mensaje", () => {
  const ui = patchedCommandUi({ goal: "[<objetivo> | pausa]", loop: "[30s] <prompt> | stop" });
  for (const name of ["goal", "loop"]) {
    assert.equal(ui.pick(name, `/${name}`), "handled", `/${name} entero corre con un solo Enter`);
    assert.deepEqual(plain(ui.pick(name, `/${name.slice(0, 2)}`)), { text: `/${name} ` }, `/${name} a medias queda escrito, en color`);
  }
  assert.deepEqual(ui.runs, ["/goal", "/loop"]);
  assert.deepEqual(ui.claims, []);
});

test("un argumento obligatorio siempre queda esperando", () => {
  const ui = patchedCommandUi({ rename: "<título>" });
  assert.deepEqual(plain(ui.pick("rename", "/rename")), { claim: { token: "/rename " } });
  assert.deepEqual(ui.runs, []);
});

test("a mitad del mensaje el menú solo completa el nombre, también con /goal", () => {
  const ui = patchedCommandUi({ goal: "[<objetivo>]", status: "(sin argumentos)" });
  assert.deepEqual(plain(ui.pick("goal", "/go", "inline")), { text: "/goal " });
  assert.deepEqual(plain(ui.pick("status", "/st", "inline")), { text: "/status " });
  assert.deepEqual(ui.runs, []);
});

test("el controlador del menú «/» se busca por vínculo de sesión", () => {
  const { triggerController, inlineCommandMenuOpen } = loadModule().__test;
  const binding = { sessionId: "s" };
  const menu = { open: true, hit: { trigger: "/", position: "inline" }, highlight: { source: "command", index: 0 } };
  const controller = { menu: { getSnapshot: () => menu } };
  const triggers = { live: { controllers: new WeakMap([[binding, controller]]) } };
  const sessions = { binding: (id) => (id === "s" ? binding : undefined) };
  assert.equal(triggerController(triggers, sessions, "s"), controller);
  assert.equal(triggerController(triggers, sessions, "otra"), undefined);
  assert.equal(triggerController(triggers, sessions, undefined), undefined);
  assert.equal(triggerController(undefined, sessions, "s"), undefined);
  assert.equal(inlineCommandMenuOpen(triggers, "s", sessions), true);
  assert.equal(inlineCommandMenuOpen(triggers, "otra", sessions), false);
});

test("un host que guarda los controladores por id sigue funcionando", () => {
  const { triggerController } = loadModule().__test;
  const controller = {};
  const triggers = { live: { controllers: new Map([["s", controller]]) } };
  assert.equal(triggerController(triggers, { binding: () => undefined }, "s"), controller);
  assert.equal(triggerController(triggers, undefined, "s"), controller);
});
