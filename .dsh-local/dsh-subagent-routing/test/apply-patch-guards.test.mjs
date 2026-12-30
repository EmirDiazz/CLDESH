// `apply_patch` pasa por las guardas de escritura de subagentes (E27, E18, E17) con todas sus rutas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSubagentControlPlane } from '../lib/control-plane.js';

const patch = (...files) => `*** Begin Patch\n${files.map((file) => `*** Add File: ${file}\n+hola\n`).join('')}*** End Patch`;
const child = (id, cwd, extra = {}) => ({ id, session: { header: { id, parentSession: 'raiz', cwd, ...extra } } });
const ctx = { get: () => undefined, on: () => () => {}, effect: () => {} };

async function setup(t) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'dsh-patch-guard-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const plane = createSubagentControlPlane(ctx);
  const run = (agent, name, args) => plane.preExecute({ name, arguments: args, agent }, async () => ({ kind: 'defer' }));
  return { cwd, plane, run };
}

test('un archivo fuera del alcance dentro de un parche rechaza el parche entero', async (t) => {
  const { cwd, plane, run } = await setup(t);
  plane.setSubagentScope('hijo', { allowedPaths: ['src/**'], cwd });
  const agent = child('hijo', cwd);
  assert.equal((await run(agent, 'apply_patch', { input: patch('src/a.js') })).kind, 'defer');
  const denied = await run(agent, 'apply_patch', { input: patch('src/b.js', '../fuera.js') });
  assert.equal(denied.kind, 'deny');
  assert.match(denied.reason, /E18/u);
});

test('dos subagentes no escriben el mismo archivo, tampoco con un parche; un rechazo no deja reservas', async (t) => {
  const { cwd, run } = await setup(t);
  const [first, second, third] = ['uno', 'dos', 'tres'].map((id) => child(id, cwd));
  assert.equal((await run(first, 'apply_patch', { input: patch('compartido.js') })).kind, 'defer');
  const denied = await run(second, 'apply_patch', { input: patch('propio.js', 'compartido.js') });
  assert.equal(denied.kind, 'deny');
  assert.match(denied.reason, /E17/u);
  assert.equal((await run(third, 'write', { file_path: 'propio.js' })).kind, 'defer', 'propio.js quedó libre');
  assert.equal((await run(second, 'edit', { file_path: 'compartido.js' })).kind, 'deny');
});

test('un subagente en modo plan no aplica parches', async (t) => {
  const { cwd, run } = await setup(t);
  const denied = await run(child('plan', cwd, { agentPreset: 'plan' }), 'apply_patch', { input: patch('a.js') });
  assert.equal(denied.kind, 'deny');
  assert.match(denied.reason, /E27/u);
});

test('/accept-edits sigue sin permitir un parche por su cuenta', async (t) => {
  const { cwd, plane } = await setup(t);
  const agent = child('edita', cwd);
  plane.setAcceptEdits('edita', true);
  // Sin decisión aguas abajo, acceptEdits permite las escrituras; un parche queda como estaba.
  const run = (name, args) => plane.preExecute({ name, arguments: args, agent }, async () => undefined);
  assert.equal((await run('write', { file_path: 'a.js' }))?.kind, 'allow');
  assert.equal(await run('apply_patch', { input: patch('b.js') }), undefined);
});
