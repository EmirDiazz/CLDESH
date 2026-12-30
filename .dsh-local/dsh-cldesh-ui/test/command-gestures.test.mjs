// Cuándo un mensaje lleva comandos para aplicar, y que la interfaz (copia del parser) diga lo mismo
// que el servidor: lo que se pinta de color es lo que se aplica.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { GESTURE_COMMANDS, composePlan, findSlashTokens } from "../lib/gestures.js";
import { parseInterval } from "../lib/loop.js";

const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");

function loadClient() {
  let exported;
  const sandbox = {
    window: { __ModuleLoader__: { load({ factory }) { exported = factory((name) => (name === "react" ? { createElement: () => null } : {})); } } },
    console, setTimeout, clearTimeout, queueMicrotask, AbortController,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  return exported.__test;
}
const client = loadClient();
const plain = (value) => JSON.parse(JSON.stringify(value ?? null));
const commands = new Set([...GESTURE_COMMANDS, "status", "clear", "deny"]);
const options = { isCommand: (name) => commands.has(name), parseInterval };

const CASES = [
  // [mensaje, nombres que se aplican o null, texto sin los comandos]
  ["arregla el login /goal", ["goal"], "arregla el login"],
  ["arregla el login /goal /grill-me /learn", ["goal", "grill-me", "learn"], "arregla el login"],
  ["/grill-me la migración /learn", ["grill-me", "learn"], "la migración"],
  ["revisa /review el panel", ["review"], "revisa el panel"],
  ["haz esto\n/goal", ["goal"], "haz esto"],
  ["usa /modern-web-guidance /goal", ["goal"], "usa /modern-web-guidance"],
  ["/goal usa /modern-web-guidance", ["goal"], "usa /modern-web-guidance"],
  // Un solo comando al principio es el comando normal del host.
  ["/goal terminar las pruebas", null],
  ["/goal pausa", null],
  ["  /learn list", null],
  // Los que no usan el mensaje no se combinan.
  ["explica que hace /clear", null],
  ["mira /status", null],
  ["/status /goal", null],
  // Código, citas, escapes y rutas no son comandos.
  ["mira `/goal`", null],
  ["dice \"usa /goal ya\" en la doc", null],
  ["> /goal citado\nnada", null],
  ["```\n/goal\n```", null],
  ["un \\/goal escapado", null],
  ["la ruta /usr/goal y https://a.com/learn", null],
  ["/goalie no existe", null],
];

test("qué comandos se aplican en cada mensaje", () => {
  for (const [text, names, rest] of CASES) {
    const plan = composePlan(text, options);
    if (names === null) assert.equal(plan, null, JSON.stringify(text));
    else {
      assert.deepEqual(plan?.names, names, JSON.stringify(text));
      assert.equal(plan.text, rest, JSON.stringify(text));
    }
  }
});

test("el intervalo que sigue a /loop no queda en la tarea", () => {
  assert.deepEqual(composePlan("revisa el deploy /loop 5m", options), { names: ["loop"], text: "revisa el deploy", intervalToken: "5m" });
  assert.equal(composePlan("revisa /loop el deploy", options).intervalToken, undefined);
});

test("la copia del parser en la interfaz coincide con la del servidor", () => {
  for (const [text] of CASES) {
    assert.deepEqual(plain(client.findSlashTokens(text)), findSlashTokens(text), JSON.stringify(text));
    assert.deepEqual(plain(client.composePlan(text, options)), plain(composePlan(text, options)), JSON.stringify(text));
  }
});

test("el composer pinta exactamente los comandos que se pueden combinar", () => {
  assert.deepEqual(plain(client.createGestureSource().lexicon()), GESTURE_COMMANDS);
});

test("en el mensaje enviado solo se marca lo que se aplicó", () => {
  const marks = (text) => {
    const found = [];
    for (let from = 0, hit; (hit = client.gestureTextRule.match(text, from)); from = hit.end) found.push(text.slice(hit.start, hit.end));
    return found;
  };
  assert.deepEqual(marks("arregla /goal el login /learn"), ["/goal", "/learn"]);
  assert.deepEqual(marks("mira `/goal`"), []);
  assert.deepEqual(marks("explica que hace /clear"), []);
  assert.deepEqual(marks("/goal terminar"), [], "un comando al principio lo pinta el host");
});

test("varios comandos salen como mensaje; uno solo al principio sigue siendo comando", async () => {
  const hints = { goal: "[<objetivo>]", "grill-me": "[tema]", status: "(sin argumentos)" };
  const hostCalls = [];
  const commandUi = {
    directory: { resolve: (_sid, name) => (name in hints ? { name, input: { hint: hints[name] } } : undefined) },
    live: { contributions: new Map(), decorations: new Map() },
    matchEnter: async (_session, line) => { hostCalls.push(line); return { claim: {} }; },
    matchSpace: () => ({ claim: {} }),
    matchClaim: async () => ({}),
  };
  client.createCommandUiPatcher({
    svc: () => undefined, recordRecentCommand: () => {}, readRecentCommands: () => [], rememberSlashRows: () => {},
    preferCommandHighlight: () => {}, charAfterSpan: () => "", clearComposerSlashDraft: () => {}, clearComposer: () => {}, flash: () => {},
  })(commandUi);
  const session = { sessionId: "s" };
  assert.equal(await commandUi.matchEnter(session, "/goal x /grill-me", undefined, { attachments: 0 }), undefined);
  assert.equal(await commandUi.matchEnter(session, "/goal /grill-me", undefined, { attachments: 0 }), undefined);
  assert.deepEqual(hostCalls, []);
  await commandUi.matchEnter(session, "/goal terminar", undefined, { attachments: 0 });
  assert.deepEqual(hostCalls, ["/goal terminar"]);
  // Los combinables quedan como texto en color, sin ficha; los demás conservan la del host.
  assert.equal(commandUi.matchSpace(session, "/goal"), undefined);
  assert.equal(await commandUi.matchClaim(session, "/grill-me"), undefined);
  assert.ok(commandUi.matchSpace(session, "/status"));
});
