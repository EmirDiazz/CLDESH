// La ventana flotante del Navegador se abre por encima del editor: la apertura automática pasaba el tamaño de
// la ventana y eso desactivaba la medida del composer, así que tapaba «Enviar».
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function loadModule(composer) {
  let exported;
  const react = { createElement: (type, props, ...children) => ({ type, props, children }), Fragment: "fragment" };
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === "react" ? react : {})); } } },
    document: { querySelectorAll: (selector) => (selector === "[data-composer-card]" ? [{ getBoundingClientRect: () => composer }] : []) },
    console, setTimeout, clearTimeout, queueMicrotask, AbortController,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  return exported;
}

test("al abrir flotante con el tamaño de ventana dado, queda por encima del composer", () => {
  const composer = { left: 300, right: 1061, top: 655, bottom: 757, width: 761, height: 102 };
  const { openBrowserTab, TAB_KIND } = loadModule(composer).__test;
  let rect;
  const sidebar = {
    openTabIn() {},
    tabsIn: () => [{ id: "t1", kind: TAB_KIND }],
    float: (_id, value) => { rect = value; },
  };
  assert.equal(openBrowserTab(sidebar, "s1", { small: true, viewport: { width: 1400, height: 800 } }), true);
  assert.ok(rect.y + rect.height <= composer.top, `la ventana (${rect.y}+${rect.height}) tapa el editor (${composer.top})`);
  assert.ok(rect.height >= 320);
});
