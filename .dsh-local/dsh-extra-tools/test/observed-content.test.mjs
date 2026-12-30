import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contentDigest, onlyChangeTimeDiffers, trackObservedContent, MAX_HASHED_BYTES } from '../lib/observed-content.js';
import { patchOperations, patchPaths } from '../lib/patch-targets.js';

test('solo una diferencia de ctime cuenta como cambio de metadatos', () => {
  assert.equal(onlyChangeTimeDiffers('1:2:3:4:5', '1:2:3:4:6'), true);
  assert.equal(onlyChangeTimeDiffers('1:2:3:4:5', '1:2:3:4:5'), false);
  for (const other of ['9:2:3:4:6', '1:9:3:4:6', '1:2:9:4:6', '1:2:3:9:6']) assert.equal(onlyChangeTimeDiffers('1:2:3:4:5', other), false, other);
  assert.equal(onlyChangeTimeDiffers('missing:x', 'missing:y'), false);
  assert.equal(onlyChangeTimeDiffers(undefined, '1:2:3:4:5'), false);
});

function fixture(current) {
  const listeners = new Map();
  const ctx = { on: (name, fn, options) => listeners.set(name, { fn, options }), fs: { stat: async () => ({ version: current.version }) } };
  trackObservedContent(ctx, { digest: () => current.bytes });
  const session = {};
  const actor = { agent: { session } };
  const target = { targetKey: 'C:\\w\\a.txt' };
  const observe = () => listeners.get('fs/observed').fn(target, { kind: 'present', version: current.version }, actor);
  const intent = (event, value) => listeners.get(event).fn(target, actor, async () => value);
  return { listeners, observe, intent, actor, target };
}

test('mismos bytes: la guarda usa la versión actual; bytes distintos: queda la vieja', async () => {
  const current = { version: '1:2:3:4:5', bytes: 'igual' };
  const f = fixture(current);
  f.observe();
  current.version = '1:2:3:4:99';
  assert.deepEqual(await f.intent('fs/edit-intent', { version: '1:2:3:4:5' }), { version: '1:2:3:4:99' });
  assert.deepEqual(await f.intent('fs/write-intent', { kind: 'replaceIfVersion', version: '1:2:3:4:5' }), { kind: 'replaceIfVersion', version: '1:2:3:4:99' });
  current.bytes = 'otro';
  assert.deepEqual(await f.intent('fs/edit-intent', { version: '1:2:3:4:5' }), { version: '1:2:3:4:5' });
  assert.deepEqual(await f.intent('fs/delete-intent', { version: '1:2:3:4:5' }), { version: '1:2:3:4:5' });
});

test('sin intención con versión, sin registro o con otra sesión no se cambia nada', async () => {
  const current = { version: '1:2:3:4:5', bytes: 'b' };
  const f = fixture(current);
  assert.deepEqual(await f.intent('fs/write-intent', { kind: 'createIfAbsent' }), { kind: 'createIfAbsent' });
  assert.equal(await f.intent('fs/edit-intent', undefined), undefined);
  current.version = '1:2:3:4:6';
  assert.deepEqual(await f.intent('fs/edit-intent', { version: '1:2:3:4:5' }), { version: '1:2:3:4:5' }, 'nunca observado');
  f.observe();
  f.listeners.get('fs/observed').fn(f.target, { kind: 'absent' }, f.actor);
  current.version = '1:2:3:4:7';
  assert.deepEqual(await f.intent('fs/edit-intent', { version: '1:2:3:4:6' }), { version: '1:2:3:4:6' }, 'borrado olvida el registro');
  for (const { options } of [...f.listeners].filter(([name]) => name.endsWith('-intent')).map(([, value]) => value)) assert.equal(options?.prepend, true);
});

test('el resumen no lee archivos por encima del tope ni rutas relativas', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'x');
  fs.writeFileSync(file, 'x');
  assert.match(contentDigest(file, '1:2:1:4:5'), /^[a-f0-9]{64}$/u);
  assert.equal(contentDigest(file, `1:2:${MAX_HASHED_BYTES + 1}:4:5`), undefined);
  assert.equal(contentDigest('x', '1:2:1:4:5'), undefined);
  assert.equal(contentDigest(path.join(dir, 'no'), '1:2:1:4:5'), undefined);
});

test('rutas que toca un parche; uno mal formado no toca nada', () => {
  const input = ['*** Begin Patch', '*** Add File: n.txt', '+x', '*** Delete File: d.txt', '*** Update File: a.txt', '*** Move to: b.txt', '@@', '-1', '+2', '*** End Patch'].join('\n');
  assert.deepEqual(patchOperations(input), [{ kind: 'add', path: 'n.txt' }, { kind: 'delete', path: 'd.txt' }, { kind: 'move', path: 'a.txt', moveTo: 'b.txt' }]);
  assert.deepEqual(patchPaths(input), ['n.txt', 'd.txt', 'a.txt', 'b.txt']);
  assert.deepEqual(patchPaths('*** Begin Patch\nbasura'), []);
  assert.deepEqual(patchPaths(undefined), []);
});
