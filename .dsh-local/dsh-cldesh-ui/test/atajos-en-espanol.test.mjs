// /keybindings mostraba «interrupt: Escape · cycleMode: Shift+Tab…»: los nombres internos en inglés.
// Cada atajo va con su nombre en español y, entre paréntesis, la clave que se escribe en settings.yaml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
let helpers;
vm.runInNewContext(source, {
  window: { __ModuleLoader__: { load({ factory }) { helpers = factory(() => ({ createElement() {}, useState() {}, useEffect() {} })).__test; } } },
  console, URL, URLSearchParams,
});

test('el aviso de atajos se lee en español y conserva las claves de ajuste', () => {
  const text = helpers.keybindingsSummary({ newSession: 'Ctrl+K' });
  assert.match(text, /^Interrumpir \(interrupt: Escape\) · Cambiar modo \(cycleMode: Shift\+Tab\) · Nueva sesión \(newSession: Ctrl\+K\) · Ayuda \(help: \?\)/u);
  assert.match(text, /claude-ui → keybindings de settings\.yaml$/u);
});

test('un atajo propio inválido muestra el de fábrica', () => {
  assert.match(helpers.keybindingsSummary({ help: 'basura+' }), /Ayuda \(help: \?\)/u);
});
