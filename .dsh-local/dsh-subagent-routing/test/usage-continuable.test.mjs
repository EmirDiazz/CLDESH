import * as dshHost from '../../../scripts/dsh-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createUsageAndBudgetTracker } from '../lib/usage-accounting.js';
import { registerF7CommandsForTest as registerSlashCommands } from './register-f7-test-helper.mjs';
import * as waitAgent from '../lib/wait-agent.js';

const home = await mkdtemp(path.join(tmpdir(), 'dsh-continuable-usage-'));
const previousHome = process.env.DSH_HOME;
process.env.DSH_HOME = home;
test.after(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME;
  else process.env.DSH_HOME = previousHome;
  await rm(home, { recursive: true, force: true });
});
const fromHost = createRequire(dshHost.hostAnchor);
const loadHost = (name) => import(pathToFileURL(fromHost.resolve(name)).href);

// Un hijo continuable publica su consumo ACUMULADO en cada época; el tracker debe sumar el delta.
const settle = (tracker, tokens, { costUsd = null, id = 'child', sessionId = 'root', estimated = false } = {}) => tracker.recordUsage({
  sessionId, provider: 'fixture/model', model: 'model', tokens, costUsd, estimated, subagentId: id,
});

test('dos épocas del mismo hijo suman el delta: 100 y 250 dan 250 tokens', () => {
  const tracker = createUsageAndBudgetTracker();
  settle(tracker, 100);
  settle(tracker, 250);
  const summary = tracker.summary();
  assert.equal(summary.totalTokens, 250);
  assert.equal(summary.providers[0].requests, 2);
});

test('la segunda época sí consume el presupuesto que la primera no alcanzaba a exceder', () => {
  const tracker = createUsageAndBudgetTracker();
  tracker.setTurnBudget('root', { maxTokens: 200 });
  assert.equal(settle(tracker, 100).exceeded, false);
  const second = settle(tracker, 250);
  assert.equal(second.exceeded, true);
  assert.equal(tracker.checkBudgetGate('root').budget.usedTokens, 250);
});

test('una liquidación repetida del mismo acumulado no suma solicitud ni aviso', () => {
  const tracker = createUsageAndBudgetTracker();
  tracker.setTurnBudget('root', { maxTokens: 1000 });
  settle(tracker, 250, { costUsd: 0.02 });
  const repeated = settle(tracker, 250, { costUsd: 0.02 });
  assert.deepEqual(repeated, { allowed: true, warning: null, exceeded: false });
  assert.equal(tracker.summary().totalTokens, 250);
  assert.equal(tracker.summary().providers[0].requests, 1);
  assert.equal(tracker.checkBudgetGate('root').warning, null);
});

test('un acumulado menor se reancla, se cuenta completo y queda como anomalía visible', () => {
  const tracker = createUsageAndBudgetTracker();
  settle(tracker, 250);
  settle(tracker, 100);
  assert.equal(tracker.summary().totalTokens, 350);
  assert.deepEqual(tracker.resetSubagents(), ['child']);
});

test('opción B: diferencia de importes cuando AMBOS extremos tienen tarifa', () => {
  const tracker = createUsageAndBudgetTracker();
  settle(tracker, 100, { costUsd: 0.01 });
  settle(tracker, 250, { costUsd: 0.03 });
  const provider = tracker.summary().providers[0];
  assert.equal(provider.tokens, 250);
  assert.equal(provider.costUsd, 0.03);
  assert.equal(provider.pricedRequests, 2);
  assert.equal(provider.unpricedRequests, 0);
});

test('si la primera época no tenía tarifa, ese tramo queda sin precio en vez de repreciarse', () => {
  const tracker = createUsageAndBudgetTracker();
  settle(tracker, 100, { costUsd: null });
  settle(tracker, 250, { costUsd: 0.03 });
  const provider = tracker.summary().providers[0];
  assert.equal(provider.tokens, 250);
  // Cobrar 0.03 aplicaría la tarifa nueva a 100 tokens que se registraron sin precio: el tramo
  // desconocido se declara como tal y el total queda parcial.
  assert.equal(provider.costUsd, 0);
  assert.equal(provider.pricedRequests, 0);
  assert.equal(provider.unpricedRequests, 2);

  // Una tercera época con ambos extremos tarifados sí aporta un importe conocido.
  settle(tracker, 400, { costUsd: 0.05 });
  const later = tracker.summary().providers[0];
  assert.equal(later.tokens, 400);
  assert.equal(later.costUsd, 0.02, 'sólo la diferencia tarifada de la última época');
  assert.equal(later.pricedRequests, 1);
  assert.equal(later.unpricedRequests, 2);
});

test('un hijo de una sola época conserva el comportamiento anterior (regresión cero)', () => {
  const tracker = createUsageAndBudgetTracker();
  settle(tracker, 400, { costUsd: 0.05 });
  const provider = tracker.summary().providers[0];
  assert.equal(provider.tokens, 400);
  assert.equal(provider.costUsd, 0.05);
  assert.equal(provider.requests, 1);
  assert.deepEqual(tracker.resetSubagents(), []);
});

test('dos hijos distintos llevan baselines independientes', () => {
  const tracker = createUsageAndBudgetTracker();
  settle(tracker, 100, { id: 'child-a' });
  settle(tracker, 700, { id: 'child-b' });
  settle(tracker, 150, { id: 'child-a' });
  assert.equal(tracker.summary().totalTokens, 850);
  assert.equal(tracker.hasSubagent('child-a'), true);
  assert.equal(tracker.hasSubagent('child-b'), true);
});

test('una estimación por caracteres también suma deltas, marcando lo estimado', () => {
  const tracker = createUsageAndBudgetTracker();
  settle(tracker, 100, { estimated: true });
  settle(tracker, 260, { estimated: true });
  const provider = tracker.summary().providers[0];
  assert.equal(provider.tokens, 260);
  assert.equal(provider.estimatedRequests, 2);
});

// Integración: Cordis, CommandRuntime y el plugin wait-agent reales; sesiones en memoria.
async function e2e(t) {
  const [{ Context }, { default: ToolRuntime }, { default: CommandRuntime }] = await Promise.all([
    loadHost('@deepseek-ai/cordis'), loadHost('@deepseek-ai/dsh-tools'), loadHost('@deepseek-ai/dsh-commands'),
  ]);
  const ctx = new Context();
  const agents = new Map();
  const make = (id, parentSession) => {
    const agent = { id, options: {}, session: {
      header: { id, parentSession, cwd: home },
      tokenUsage: { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      requestHeader: () => ({ config: { provider: 'fixture', model: 'fixture-model' } }),
    } };
    agents.set(id, agent);
    return agent;
  };
  const root = make('root');
  const child = make('child', root.id);
  ctx.provide('agents', { get: (id) => agents.get(id), list: () => [...agents.values()], roots: () => [root] });
  ctx.provide('sessions', { get: (id) => agents.get(id)?.session });
  ctx.provide('settings', { get: () => ({ prices: {} }) });
  ctx.provide('subagents', { getProvider: () => undefined, start() { assert.fail('no debe lanzar hijos'); } });
  ctx.provide('systemPrompt', { tools() {}, section() {}, getSectionOrder: () => 100 });
  for (const plugin of [ToolRuntime, CommandRuntime, waitAgent]) await ctx.plugin(plugin).await();
  t.after(() => ctx.fiber.dispose());
  const activation = (runId, cumulative) => {
    const identity = { id: child.id, runId, provider: 'spawn', local: true };
    ctx.emit('subagent/start', identity);
    child.session.tokenUsage.uncachedInputTokens = cumulative;
    ctx.emit('subagent/end', { ...identity, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'fixture' }] });
  };
  const text = (name, rawInput = '') => ctx.get('commands').find(root, name).handler({ agent: root, rawInput }).text;
  return { activation, text };
}

test('/usage avisa cuando el acumulado de un hijo bajó, en vez de ocultarlo', () => {
  const definitions = new Map();
  const tracker = createUsageAndBudgetTracker();
  const commands = { register: (definition) => { definitions.set(definition.name, definition); return () => {}; } };
  registerSlashCommands({
    get: (name) => name === 'commands' ? commands : undefined,
    effect: (callback) => callback(), on: () => () => {},
  }, { usageTracker: tracker });
  const agent = { id: 'root', session: { header: { cwd: home }, snapshotEvents: () => [], requestHeader: () => undefined } };
  settle(tracker, 250);
  settle(tracker, 100);
  const text = definitions.get('usage').handler({ agent, rawInput: '' }).text;
  assert.match(text, /bajó entre reactivaciones \(child\)/u);
  assert.match(text, /sobrecontado/u);
});

test('wiring real: dos épocas del mismo hijo llegan a /cost y al presupuesto', async (t) => {
  const f = await e2e(t);
  f.activation('run-a', 100);
  assert.match(f.text('cost'), /100 tokens totales/u);
  f.activation('run-b', 250);
  const cost = f.text('cost');
  assert.match(cost, /250 tokens totales/u);
  assert.doesNotMatch(cost, /100 tokens totales/u);
  assert.match(f.text('usage', 'budget 200'), /máx 200 tokens/u);
  assert.doesNotMatch(f.text('usage'), /bajó entre reactivaciones/u);
});
