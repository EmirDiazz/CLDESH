// La hoja que se sirve es la de lib/client.css, y en pantalla angosta los diálogos quedan sobre el cajón.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyBlock } from "../scripts/build-client-css.mjs";

const css = readFileSync(new URL("../lib/client.css", import.meta.url), "utf8");
const client = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

test("el bloque generado de client.js está al día con client.css", () => {
  assert.equal(applyBlock(client, css), client);
});

test("con la barra lateral como cajón, la capa de diálogos queda por encima de su z-index (71)", () => {
  const rule = /\[data-sidebar-drawer\] \[data-shell-overlay\]\{z-index:(\d+)\}/u.exec(css);
  assert.ok(rule, "falta la regla de la capa de diálogos con el cajón");
  assert.ok(Number(rule[1]) > 71);
});
