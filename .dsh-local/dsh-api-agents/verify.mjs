import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import YAML from 'yaml';
import * as dshHost from '../../scripts/dsh-runtime.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
const nativeRoot = dshHost.hostModules;
const [{ Config: toolConfig }, spawn] = await Promise.all([
  import(pathToFileURL(join(nativeRoot, 'dsh-tool-subagent', 'lib', 'index.js')).href),
  import(pathToFileURL(join(nativeRoot, 'dsh-subagent-spawn-in-process', 'lib', 'index.js')).href),
]);

const source = await readFile(join(directory, 'preset.fragment.yml'), 'utf8');
const rows = YAML.parse(source);
// El fragmento creció de una fila (Gemini) a todas las rutas fijas y a las filas manuales de
// dsh-extra-tools: se valida cada ruta `subagent_*` en vez de exigir exactamente una fila.
const routes = rows.filter((row) => row?.name === 'dsh-extra-tools/subagent');
assert.ok(routes.length >= 1, 'el fragmento no trae rutas de subagente');
const toolNames = new Set();
for (const row of routes) {
  const { summary, promptDescription: _prompt, ...hostConfig } = row.config ?? {};
  assert.equal(typeof summary, 'string', `${row.id}: falta summary`);
  assert.ok(summary.trim().length > 0, `${row.id}: summary vacío`);
  const config = toolConfig(hostConfig);
  // `spawn` para el bucle de DSH; las rutas nativas nombran su proveedor (claude-opus, codex-sol…).
  assert.ok(typeof config.provider === 'string' && config.provider.length > 0, `${row.id}: provider`);
  assert.match(config.toolName, /^subagent_[a-z0-9_]+$/, `${row.id}: toolName`);
  assert.ok(!toolNames.has(config.toolName), `${row.id}: toolName repetido ${config.toolName}`);
  toolNames.add(config.toolName);
  assert.equal(config.modelSelectionSettings, false, `${row.id}: las rutas fijas no eligen modelo`);
  // Las nativas delegan la profundidad en su CLI (`provider-managed`); las de DSH fijan 3 niveles.
  assert.ok(config.provider === 'spawn' ? config.maxDepth === 3 : config.maxDepth === 'provider-managed', `${row.id}: maxDepth ${config.maxDepth}`);
  const options = hostConfig.agentOptions ?? {};
  assert.equal(options.provider === undefined, options.model === undefined, `${row.id}: provider y model van juntos`);
  if (row.config.toolFilter) {
    for (const tool of row.config.toolFilter.allow ?? []) assert.ok(['read', 'grep', 'glob', 'web_fetch', 'web_search'].includes(tool), `${row.id}: ${tool} no es de solo lectura`);
  }
}
const gemini = routes.find((row) => row.id === 'tool-subagent-gemini');
assert.ok(gemini, 'falta la ruta de Gemini');
const config = toolConfig((({ summary: _s, promptDescription: _p, ...rest }) => rest)(gemini.config));
assert.equal(config.provider, 'spawn');
assert.equal(config.toolName, 'subagent_gemini');
assert.equal(config.backgroundMode, 'continuable');
let registered;
spawn.apply({ subagents: { registerProvider(provider) { registered = provider; } } }, { providerName: 'spawn' });
assert.equal(registered.name, config.provider);
assert.equal(registered.capabilities.agentOptions, true);
assert.equal(registered.capabilities.depthLimit, true);
assert.equal(typeof registered.prepareContinuable, 'function');

console.log(`API subagent preset fragment validates against native DSH (${routes.length} rutas).`);
