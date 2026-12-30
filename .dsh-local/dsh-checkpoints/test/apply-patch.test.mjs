// `apply_patch` (host 0.3) crea, cambia, borra y mueve varios archivos: cada uno queda en el grupo de
// /rewind, incluidos los que el parche crea (se borran al restaurar) y el origen de un movimiento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCheckpoints, resolveTargets } from '../lib/index.js';

const input = ['*** Begin Patch', '*** Update File: a.txt', '@@', '-a', '+A', '*** Add File: sub/n.txt', '+n',
  '*** Delete File: d.txt', '*** Update File: m.txt', '*** Move to: moved.txt', '@@', '-m', '+M', '*** End Patch'].join('\n');

test('resuelve cada ruta del parche contra el directorio vigente', () => {
  const cwd = path.resolve(os.tmpdir(), 'w');
  const exec = { name: 'apply_patch', arguments: { input }, agent: { session: { header: { cwd } } } };
  assert.deepEqual(resolveTargets(exec), ['a.txt', 'sub/n.txt', 'd.txt', 'm.txt', 'moved.txt'].map((f) => path.resolve(cwd, f)));
  assert.deepEqual(resolveTargets({ ...exec, arguments: { input: 'no' } }), []);
});

test('/rewind deshace un parche entero', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ckpt-patch-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const cwd = path.join(base, 'w');
  fs.mkdirSync(path.join(cwd, 'sub'), { recursive: true });
  for (const [name, content] of [['a.txt', 'a\n'], ['d.txt', 'd\n'], ['m.txt', 'm\n']]) fs.writeFileSync(path.join(cwd, name), content);
  const agent = { id: 's1', status: 'idle', session: { header: { cwd } } };
  const store = createCheckpoints({ home: path.join(base, 'home') });
  await store.preExecute({ name: 'apply_patch', callId: 'c1', arguments: { input }, agent }, async () => undefined);
  // Lo que el parche habría hecho.
  fs.writeFileSync(path.join(cwd, 'a.txt'), 'A\n');
  fs.writeFileSync(path.join(cwd, 'sub', 'n.txt'), 'n\n');
  fs.rmSync(path.join(cwd, 'd.txt'));
  fs.renameSync(path.join(cwd, 'm.txt'), path.join(cwd, 'moved.txt'));
  store.setSessionCwd(() => cwd);
  const result = await store.restoreGroup('s1', 'last', agent);
  assert.equal(result.kind, 'success', result.text);
  assert.equal(fs.readFileSync(path.join(cwd, 'a.txt'), 'utf8'), 'a\n');
  assert.equal(fs.readFileSync(path.join(cwd, 'd.txt'), 'utf8'), 'd\n');
  assert.equal(fs.readFileSync(path.join(cwd, 'm.txt'), 'utf8'), 'm\n');
  assert.equal(fs.existsSync(path.join(cwd, 'sub', 'n.txt')), false);
  assert.equal(fs.existsSync(path.join(cwd, 'moved.txt')), false);
});
