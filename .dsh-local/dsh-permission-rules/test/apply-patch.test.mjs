// `apply_patch` (host 0.3) recibe el parche entero en `input`: sin mirarlo, ninguna regla deny/ask de
// edit/write lo frenaba. Y `~/…` abre lo mismo que la ruta del home, así que las reglas tienen que verlo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { createPermissionRules, decide, executionTargets } from '../lib/index.js';

const CWD = 'C:\\w\\proyecto';
const exec = (name, args) => ({ name, arguments: args, agent: { session: { header: { cwd: CWD } } } });
const patch = (...lines) => ({ input: ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') });
const rules = (...list) => ({ version: 1, rules: list.map(([effect, tool, pattern]) => ({ effect, tool, pattern })) });
const kind = (doc, args) => decide(doc, exec('apply_patch', args))?.kind;

test('deny edit frena cambiar, crear, borrar y mover con un parche', () => {
  const doc = rules(['deny', 'edit', 'secrets/**']);
  assert.equal(kind(doc, patch('*** Update File: secrets/a', '@@', '-1', '+2')), 'deny');
  assert.equal(kind(doc, patch('*** Add File: secrets/b', '+x')), 'deny');
  assert.equal(kind(doc, patch('*** Delete File: secrets/c')), 'deny');
  assert.equal(kind(doc, patch('*** Update File: x', '*** Move to: secrets/x', '@@', '-1', '+2')), 'deny');
  assert.equal(kind(doc, patch('*** Update File: secrets/x', '*** Move to: x', '@@', '-1', '+2')), 'deny');
  assert.equal(kind(doc, patch('*** Update File: src/a', '@@', '-1', '+2', '*** Add File: secrets/d', '+x')), 'deny');
  assert.match(decide(doc, exec('apply_patch', patch('*** Delete File: secrets/c'))).reason, /regla: secrets\/\*\* \(apply_patch\)/u);
});

test('deny write frena crear, borrar y mover, pero no editar, como las herramientas sueltas', () => {
  const doc = rules(['deny', 'write', '**/*.env']);
  assert.equal(kind(doc, patch('*** Add File: a.env', '+x')), 'deny');
  assert.equal(kind(doc, patch('*** Delete File: a.env')), 'deny');
  assert.equal(kind(doc, patch('*** Update File: a.env', '@@', '-1', '+2')), undefined);
});

test('ask se pregunta; sin regla o con un parche ilegible no decide nada', () => {
  assert.equal(kind(rules(['ask', 'edit', 'a']), patch('*** Update File: a', '@@', '-1', '+2')), 'ask');
  assert.equal(kind(rules(['allow', 'edit', '**']), patch('*** Update File: a', '@@', '-1', '+2')), undefined, 'ningún allow autoriza un parche');
  assert.equal(kind(rules(['deny', 'edit', '**']), { input: 'no es un parche' }), undefined);
});

test('/deny apply_patch explica con qué regla se gobierna', async (t) => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createPermissionRules({ rulesPath: path.join(dir, 'rules.json') });
  const out = store.command('deny', 'apply_patch *.env');
  assert.equal(out.kind, 'error');
  assert.match(out.text, /se gobierna con las reglas de edit/u);
});

test('una ruta con ~ se compara como la del home, y la regla escrita con ~ sigue valiendo', () => {
  const home = os.homedir().replaceAll('\\', '/');
  const read = (path) => exec('read', { file_path: path });
  assert.equal(decide(rules(['deny', 'read', `${home}/privado.txt`]), read('~/privado.txt'))?.kind, 'deny');
  assert.equal(decide(rules(['deny', 'read', '**/.dsh/sessions/**']), read('~/.dsh/sessions/x'))?.kind, 'deny');
  assert.equal(decide(rules(['deny', 'read', '~/privado.txt']), read('~/privado.txt'))?.kind, 'deny');
  assert.equal(decide(rules(['allow', 'write', '*']), exec('write', { file_path: '~/x.txt' }))?.kind, undefined, 'un allow del proyecto no cubre el home');
  assert.ok(executionTargets(read('~/x')).primary.startsWith('..'), 'fuera del workspace');
  if (process.platform === 'win32') assert.equal(decide(rules(['deny', 'read', `${home}/privado.txt`]), read('~\\privado.txt'))?.kind, 'deny');
});
