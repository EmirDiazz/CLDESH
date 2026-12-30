// Turno sin credencial: el botón decía «Conectar pi-ai» (la librería) en lugar del proveedor, y el panel
// de Proveedores respondía que «pi-ai» no existe.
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

const PI_AI = 'llm-pi-ai: no credential for provider route "meta"; its profile resolves META_API_KEY, which is not set';

test('con el adaptador genérico, el proveedor es la ruta nombrada en el error', () => {
  assert.equal(helpers.classifyTurnError('MISSING_CREDENTIAL', PI_AI).provider, 'meta');
});

test('sin ruta nombrada no se ofrece «Conectar pi-ai»', () => {
  assert.equal(helpers.classifyTurnError('MISSING_CREDENTIAL', 'llm-pi-ai: no API key').provider, undefined);
});

test('los adaptadores propios siguen dando su nombre', () => {
  assert.equal(helpers.classifyTurnError('MISSING_CREDENTIAL', 'llm-deepseek: no API key for provider route "deepseek-official"').provider, 'deepseek');
});
