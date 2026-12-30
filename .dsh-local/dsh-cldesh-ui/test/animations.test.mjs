// Las animaciones de lib/animations: bien formadas, ninguna repetida y con su regla en la hoja.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOADERS, TOOL_ANIMATIONS, toolAnimationCss } from "../lib/logo.js";
import { checkPack, duplicates, packData } from "../scripts/animation-check.mjs";

const PACKS = ["pack-1", "pack-2", "pack-3", "pack-4", "pack-5"];

test("cada paquete suma al menos 10 cargas y 10 herramientas, sin problemas de forma", async () => {
  for (const name of PACKS) {
    const pack = await packData(name);
    assert.ok(Object.keys(pack.loaders).length >= 10, `${name}: cargas`);
    assert.ok(Object.keys(pack.tools).length >= 10, `${name}: herramientas`);
    assert.deepEqual(checkPack(pack), [], name);
  }
});

test("ningún paquete pisa a otro y no hay dos animaciones iguales", async () => {
  const seen = new Set(["auto", "tarea", "orbita", "letra", "relevo", "latido", "molino", "cruce", "espiral", "marco", "rombo", "anillo", "flor", "estallido", "pendulo", "fila", "barras", "infinito"]);
  const tools = new Set();
  for (const name of PACKS) {
    const pack = await packData(name);
    for (const id of Object.keys(pack.loaders)) { assert.ok(!seen.has(id), `${name}: la carga ${id} ya existe`); seen.add(id); }
    for (const id of Object.keys(pack.tools)) { assert.ok(!tools.has(id), `${name}: la herramienta ${id} ya tiene dibujo`); tools.add(id); }
  }
  assert.deepEqual(duplicates(LOADERS, TOOL_ANIMATIONS), []);
});

test("cada herramienta tiene su regla en curso y quieta, solo en «Al azar» y «Según la tarea»", () => {
  const css = toolAnimationCss();
  const [moving, still] = css.split("@media (prefers-reduced-motion:reduce)");
  for (const [name, { prefix }] of Object.entries(TOOL_ANIMATIONS)) {
    const selector = `[data-tool][data-tool${prefix ? "^" : ""}="${name}"][data-state="running"]`;
    assert.ok(moving.includes(`${selector}{--cldesh-mark-quick:url(`), `${name} en curso`);
    assert.ok(still.includes(`${selector}{--cldesh-mark:url(`), `${name} quieta`);
  }
  assert.equal(moving.startsWith(':root:is([data-cldesh-carga="auto"],[data-cldesh-carga="tarea"]){'), true);
  const sheet = readFileSync(new URL("../lib/client.css", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.ok(sheet.includes(css), "client.css al día (scripts/build-logo.mjs)");
});
