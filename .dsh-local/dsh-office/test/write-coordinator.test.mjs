import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withFileWrites, coordinateFileTool } from '../lib/write-coordinator.js';
const file = path.resolve('coordinator-test.docx');
const turn = () => new Promise(resolve => setImmediate(resolve));

test('writers for the same file serialize while independent files and nested edits proceed', async () => {
  let release;
  const order = [];
  const first = withFileWrites([file], async () => { order.push('first'); await new Promise(resolve => { release = resolve; }); await withFileWrites([file], () => order.push('nested')); });
  const second = withFileWrites([file], () => order.push('second'));
  await withFileWrites([path.resolve('independent.xlsx')], () => order.push('other'));
  await turn();
  assert.deepEqual(order, ['first', 'other']);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first', 'other', 'nested', 'second']);
});

test('a cancelled waiter never runs and does not let later writers bypass the current owner', async () => {
  let release;
  const first = withFileWrites([file], () => new Promise(resolve => { release = resolve; }));
  await turn();
  const controller = new AbortController();
  const cancelled = withFileWrites([file], () => assert.fail('cancelled writer ran'), { signal: controller.signal });
  controller.abort(new Error('cancelled'));
  await assert.rejects(cancelled, /cancelled/);
  let ran = false;
  const third = withFileWrites([file], () => { ran = true; });
  await turn();
  assert.equal(ran, false);
  release();
  await Promise.all([first, third]);
  assert.equal(ran, true);
});

test('host tool coordination retains definition identity and releases after errors', async () => {
  const def = { execute: async function() { assert.equal(this, def); throw new Error('failed'); } };
  assert.equal(coordinateFileTool(def, () => file), def);
  await assert.rejects(def.execute({ file_path: 'test.docx' }, {}), /failed/);
  assert.equal(await withFileWrites([file], () => 'available'), 'available');
});

test('a writer waits a bounded time and says who holds the file', async () => {
  let release;
  const first = withFileWrites([file], () => new Promise(resolve => { release = resolve; }));
  await turn();
  await assert.rejects(withFileWrites([file], () => assert.fail('ran while held'), { waitMs: 20 }), /another writer still holds .*coordinator-test\.docx after 0 s; read the file again and retry/);
  release();
  await first;
  let ran = false;
  await withFileWrites([file], () => { ran = true; });
  assert.equal(ran, true, 'the timed-out waiter did not break the queue');
});
