import assert from 'node:assert/strict';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { profileRoot, runtimeRoot, runtimePackage, runtimeRequire, yaml, importRuntime } from './dsh-runtime.mjs';

const patchCheck = spawnSync(process.execPath, ['scripts/verify-installed-patches.mjs'], { cwd: profileRoot, stdio: 'inherit', timeout: 15000 });
assert.equal(patchCheck.status, 0, 'Los archivos instalados no coinciden con los parches del perfil; reparar la instalación antes de verificarlo.');

// En una copia del perfil `node_modules` puede estar enlazado con junctions: la ruta escrita en
// cordis.patch.yml y la ruta real del archivo difieren en texto pero son el mismo archivo.
const sameFile = (got, expected) => {
  const pathOf = (value) => (String(value).startsWith('file:') ? fileURLToPath(String(value)) : String(value));
  const real = (value) => {
    try { return realpathSync(pathOf(value)); } catch { return pathOf(value); }
  };
  assert.equal(real(got), real(expected));
};

const manifest = JSON.parse(readFileSync(path.join(profileRoot, 'package.json'), 'utf8'));
const workspace = yaml.load(readFileSync(path.join(profileRoot, 'pnpm-workspace.yaml'), 'utf8'));
// web-next (host 0.3.0-rc.2): pi-ai 1.9.1 con parche de ids, editor de modelos, bootstrap de cookie y claude-code.
const semverCheck = runtimeRequire('semver');
assert.ok(semverCheck.satisfies(semverCheck.minVersion(manifest.dependencies['@earendil-works/pi-ai']), '>=1.0.0'), 'pi-ai debe ser 1.x');
// pi-ai 1.9.1 lleva un parche de una línea: dos llamadas con el mismo id en UNA respuesta se fundían.
assert.ok(workspace.patchedDependencies['@earendil-works/pi-ai@1.9.1'], 'falta el parche de ids de pi-ai 1.9.1');
assert.ok(workspace.patchedDependencies['@deepseek-ai/dsh-client-ui-settings-models@0.3.0-rc.2'], 'falta el parche del editor de modelos 0.3');
assert.ok(workspace.patchedDependencies['@deepseek-ai/dsh-host-authentication-token@0.3.0-rc.2'], 'falta el parche de bootstrap de cookie 0.3');
assert.ok(workspace.patchedDependencies['@deepseek-ai/dsh-subagent-claude-code@0.3.0-rc.2'], 'falta el parche de detalle de claude-code 0.3');
const { loadProfileDirectory, composeEntries } = await importRuntime('dsh-app-boot');
const anchor = path.join(runtimeRoot, 'package.json');
const profile = loadProfileDirectory('verify-profile', profileRoot, anchor);
const entries = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches]);
assert.equal(new Set(entries.map(row => row.id)).size, entries.length, 'duplicate host row ids');
assert.equal(entries.find(row => row.id === 'llm-pi-ai').disabled, true);
const adapter = entries.find(row => row.id === 'llm-pi-ai-local');
// El adaptador del host envuelto para que los ids de llamada repetidos no rompan la conversación.
sameFile(adapter.name, pathToFileURL(path.join(profileRoot, '.dsh-local', 'dsh-api-agents', 'lib', 'pi-adapter-ids.mjs')).href);
assert.equal(adapter.config.providers.google.apiKeyEnv, 'GEMINI_API_KEY');
assert.equal(adapter.config.providers.google.api, undefined, 'Google must reuse the native catalog protocol');
const marin = adapter.config.providers.marin;
if (marin) {
  assert.equal(marin.api, 'openai-completions');
  assert.equal(marin.baseURL, 'https://fabric.marin.io/v1');
  assert.equal(marin.apiKeyEnv, 'MARIN_API_KEY');
  assert.equal(marin.reasoning, 'max');
  const marinModel = marin.models?.find((model) => model.id === 'deepseek-v4.1-flash-1214');
  assert.equal(marinModel?.contextWindow, 1048576);
  assert.equal(marinModel?.maxTokens, 384000);
  assert.equal(marinModel?.reasoningEfforts?.max, 'max');
  assert.equal(marinModel?.reasoningEfforts?.off, null);
  assert.equal(marinModel?.cost?.input, 0.0182);
  assert.equal(marinModel?.cost?.output, 0.0714);
}
const semver = runtimeRequire('semver');
let peerCount = 0;
for (const name of ['dsh-subagent-codex', 'dsh-subagent-claude-code', 'dsh-llm-pi-ai']) {
  const local = JSON.parse(readFileSync(path.join(profileRoot, 'node_modules', '@deepseek-ai', name, 'package.json'), 'utf8'));
  for (const [peer, range] of Object.entries(local.peerDependencies || {})) {
    assert.ok(peer.startsWith('@deepseek-ai/'), `unexpected external host peer ${peer}`);
    const file = path.join(runtimePackage(peer.split('/')[1]), 'package.json');
    assert.ok(existsSync(file), `missing host-supplied peer ${peer}`);
    const host = JSON.parse(readFileSync(file, 'utf8'));
    assert.ok(semver.satisfies(host.version, range), `${peer} host ${host.version} does not satisfy ${range}`);
    peerCount++;
  }
}
console.log(`Profile layers and patched local Google adapter: verified; ${peerCount} peer requirements satisfied by the installed DSH host.`);
for (const args of [
  ['.dsh-local/dsh-native-agents/test/verify-providers.mjs'],
  ['.dsh-local/dsh-native-agents/verify-runtime.mjs'],
  ['.dsh-local/dsh-native-agents/verify-preset.mjs'],
  ['--test', 'tests/activation.test.mjs', '.dsh-local/dsh-api-agents/test/gemini-transport.test.mjs', '.dsh-local/dsh-native-agents/test/bundle.test.mjs'],
]) {
  // Avoid shell interpolation and use only fixed argument arrays.
  const run = spawnSync(process.execPath, args, { cwd: profileRoot, stdio: 'inherit', timeout: 60000 });
  if (run.error || run.status !== 0) {
    throw new Error(`Local verification failed: ${args.join(' ')} (${run.error?.code || run.status})`);
  }
}
console.log('Local verification passed. No live model, account access, or API quota was tested.');
