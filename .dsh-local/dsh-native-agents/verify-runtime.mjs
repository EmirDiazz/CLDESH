import * as dshHost from '../../scripts/dsh-runtime.mjs';
// Local composition probe. It does not open a native model session or read credentials.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const globalDsh = dshHost.hostAnchor;
const fromDsh = createRequire(globalDsh);
const loadDsh = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);

const codexOnly = process.argv.includes('--codex-only');
const [{ Context }, { default: SubagentRuntime }, { default: LocalSubprocessRuntime }, codex, claude] = await Promise.all([
  loadDsh('@deepseek-ai/cordis'),
  loadDsh('@deepseek-ai/dsh-subagent'),
  loadDsh('@deepseek-ai/dsh-subprocess-local'),
  import('@deepseek-ai/dsh-subagent-codex'),
  codexOnly ? Promise.resolve(null) : import('@deepseek-ai/dsh-subagent-claude-code'),
]);

const ctx = new Context();
// 0.2.x: `ctx.plugin()` devuelve el fiber; el servicio existe recién después de `await()` y se lee con `ctx.get`.
const mount = async (plugin, config) => { const fiber = ctx.plugin(plugin, config); await fiber.await(); return fiber; };
try {
  // 0.2.x: SubagentRuntime inyecta `workingDirectory`. La sonda no lanza ningún hijo de modelo, así que alcanza
  // con la carpeta actual; el servicio real (fs + proyecciones + prompt) no aporta nada a lo que se verifica.
  ctx.provide('workingDirectory', { get: () => process.cwd(), ensure: async () => process.cwd(), resolve: () => process.cwd() });
  // 0.3.x: SubagentRuntime también inyecta `sessionProjections` (registra sus proyecciones al montar).
  ctx.provide('sessionProjections', { async register() { return { stateOf: () => undefined }; }, getProjections: () => undefined, getProjectionsFromCache: () => undefined });
  await mount(SubagentRuntime);
  await mount(LocalSubprocessRuntime);
  await mount(codex, { permissionMode: 'approve-for-me' });
  if (claude) await mount(claude, { permissionMode: 'auto' });
  const subagents = ctx.get('subagents');
  assert.ok(subagents, 'el servicio subagents no quedó montado');

  for (const name of codexOnly ? ['codex'] : ['codex', 'claude-code']) {
    const provider = subagents.getProvider(name);
    assert.ok(provider, `${name} provider was not registered`);
    assert.equal(provider.name, name);
    assert.equal(provider.inheritsParentContext, false);
    process.stdout.write(`${name}: registered on Cordis subagent seam\n`);
  }

  // Verify the real local subprocess service can launch and clean up a child.
  // No product executable, login state, network endpoint, or credential is touched.
  const child = ctx.get('subprocess').spawn({
    argv: [process.execPath, '-e', 'process.stdout.write("ready")'],
    cwd: process.cwd(),
    stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
    graceMs: 3000,
    env: {},
  });
  let output = '';
  for await (const chunk of child.stdout) output += chunk.toString();
  const outcome = await child.done;
  assert.equal(output, 'ready');
  assert.equal(outcome.exitCode, 0);
  process.stdout.write('subprocess-local: local child launched and exited\n');
} finally {
  await ctx.fiber.dispose();
}
