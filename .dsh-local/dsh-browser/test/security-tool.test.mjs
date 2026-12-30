import test from 'node:test';
import assert from 'node:assert/strict';
// La capa de herramientas es la 0.4.1 vendorizada (ver lib/index.js): el paquete instalado solo trae la skill.
import { apply as applyBrowserSkill } from '../lib/upstream-browserskill-041/lib/index.mjs';
import { extendInspect } from '../lib/assist-extras.js';

function fixture({ available = true, denied = false } = {}) {
  const calls = [];
  const security = { url: 'https://example.com/', state: 'secure', issuer: 'Test issuer' };
  const permissionReport = { tab_id: 8, url: 'https://example.com/', origin: 'https://example.com', secure_context: true, permissions: [{ name: 'camera', state: 'prompt' }] };
  const def = extendInspect({
    name: 'bsk_inspect', description: 'Inspect', parameters: { action: { type: 'string', enum: ['observe'] } },
    execute: async () => ({ original: true }), output: { render: () => [] },
  }, {
    runner: { native: available ? { security: async (...args) => { calls.push(args); return security; }, permissions: async (...args) => { calls.push(args); return permissionReport; } } : undefined },
    tool: (name) => name === 'bsk_tabs' ? {
      execute: async (args, exec) => {
        calls.push({ args, agent: exec?.agent?.id });
        if (denied) throw new Error('session not owned by this chat');
        return { session: 'owned', tabs: [{ tabId: 7, active: true }] };
      },
    } : undefined,
  });
  return { def, calls, security, permissionReport };
}

test('security resolves plugin ownership before reading TLS; renders certificate metadata', async () => {
  const { def, calls, security } = fixture();
  const args = { action: 'security', session: 'owned', tabId: 8 };
  const result = await def.execute(args, { agent: { id: 'chat' } });
  assert.deepEqual(calls, [{ args: { action: 'list', scope: 'agent', session: 'owned' }, agent: 'chat' }, ['owned', 8]]);
  assert.deepEqual(result, { session: 'owned', security });
  assert.match(def.output.render(args, result)[0].text, /Test issuer/);
  assert.ok(def.parameters.action.enum.includes('security'));
});

test('security cannot bypass other-chat ownership, unavailable backend or cancellation', async () => {
  const denied = fixture({ denied: true });
  await assert.rejects(denied.def.execute({ action: 'security', session: 'other' }, {}), /not owned/);
  assert.equal(denied.calls.length, 1);
  const absent = fixture({ available: false });
  await assert.rejects(absent.def.execute({ action: 'security' }, {}), /internal CLDESH browser/);
  const aborted = fixture();
  await assert.rejects(aborted.def.execute({ action: 'security' }, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(aborted.calls.length, 0);
});

test('permissions resolves plugin ownership before reading only the active document state', async () => {
  const { def, calls, permissionReport } = fixture();
  const args = { action: 'permissions', session: 'owned', tabId: 8 };
  const result = await def.execute(args, { agent: { id: 'chat' } });
  assert.deepEqual(calls, [{ args: { action: 'list', scope: 'agent', session: 'owned' }, agent: 'chat' }, ['owned', 8]]);
  assert.deepEqual(result, { session: 'owned', permissions: permissionReport });
  assert.match(def.output.render(args, result)[0].text, /does not request or grant permissions/u);
  assert.ok(def.parameters.action.enum.includes('permissions'));
});

test('permissions cannot bypass ownership, unavailable backend or cancellation', async () => {
  const denied = fixture({ denied: true });
  await assert.rejects(denied.def.execute({ action: 'permissions', session: 'other' }, {}), /not owned/u);
  assert.equal(denied.calls.length, 1);
  const absent = fixture({ available: false });
  await assert.rejects(absent.def.execute({ action: 'permissions' }, {}), /internal CLDESH browser/u);
  const aborted = fixture();
  await assert.rejects(aborted.def.execute({ action: 'permissions' }, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(aborted.calls.length, 0);
});

test('security extension keeps existing inspect actions', async () => {
  const { def } = fixture();
  assert.deepEqual(await def.execute({ action: 'observe' }, {}), { original: true });
});

test('security is added to the real BrowserSkill JSON Schema properties, keeping its required fields', () => {
  const defs = new Map();
  const runner = { run: async () => ({ code: 0, stdout: '{}' }), killFor: () => 0, killAll() {} };
  applyBrowserSkill({
    tools: { register(def) { defs.set(def.name, def); return () => defs.delete(def.name); } },
    on: () => () => {},
    get: () => undefined,
    inject: () => {},
    effect: () => {},
  }, { lazyTools: false, observationEnabled: false }, {
    runnerFactory: () => runner,
    startJournal: { records: new Map(), save() {}, release() {} },
  });
  const original = defs.get('bsk_inspect');
  assert.ok(original, 'the vendored BrowserSkill layer registers bsk_inspect');
  const upstreamActions = original.parameters.properties.action.enum;
  const def = extendInspect(original, {});
  const actions = def.parameters.properties.action.enum;
  assert.deepEqual(actions.slice(0, upstreamActions.length), upstreamActions, 'las acciones del plugin siguen primero y sin cambios');
  for (const own of ['security', 'permissions']) assert.ok(actions.includes(own), own);
  assert.equal(new Set(actions).size, actions.length, 'sin acciones repetidas');
  assert.equal(def.parameters.properties.query.type, 'string');
  assert.deepEqual(def.parameters.required, ['action']);
  // `eval` es una acción propia agregada a propósito (AGENTS.md: «JS solo con bsk_inspect eval»).
  assert.ok(actions.includes('eval'));
  assert.equal(def.parameters.properties.expression.type, 'string');
  assert.deepEqual(original.parameters.properties.action.enum, upstreamActions);
});
