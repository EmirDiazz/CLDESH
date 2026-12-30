import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSessionHeader, checkSessionLog, SessionId } from '@deepseek-ai/dsh-session';
import { ArraySessionData } from '@deepseek-ai/dsh-session-data';
import { Session, pluginRecordOf } from '@deepseek-ai/dsh-session-store';
import { createLoopManager, loopTransitionPayload, LOOP_RECORD_TYPE } from '../lib/loop.js';
import { appendLoopRecord, resetLoopRecordApi, warmLoopRecordApi } from '../lib/loop-record.js';
import {
  applyLoopEvent, LOOP_NEUTRAL, LOOP_PROJECTION, loopSchema, normalizeLoopRecord, registerLoopProjection,
} from '../lib/session-views.js';

const record = (data) => ({ type: LOOP_RECORD_TYPE, data });
const projectionDef = () => {
  let def;
  registerLoopProjection({ register: (definition) => { def = definition; return () => {}; } });
  return def;
};
const FIXED = { phase: 'start', mode: 'fixed', intervalMs: 60_000, iterations: 1, paused: false, nextAt: 1_700_000_060_000, promptShort: 'revisá el CI', at: 1_700_000_000_000, reason: '' };

// --- (a) el plegado del registro y su versión neutra ------------------------

test('la proyección loop se registra con el contrato del host y arranca neutra', () => {
  const def = projectionDef();
  assert.equal(def.key, LOOP_PROJECTION);
  assert.equal(def.key, 'loop');
  assert.equal(def.stateVersion, 1);
  assert.deepEqual(def.init(), {
    phase: '', active: false, paused: false, mode: '', intervalMs: 0, iterations: 0, skipped: 0, nextAt: null, promptShort: '', at: 0, reason: '',
  });
  // Dos sesiones distintas no comparten el objeto neutro (el host lo muta con `apply`).
  assert.notEqual(def.init(), def.init());
  assert.deepEqual(loopSchema.parse(def.init()), def.init());
  assert.equal(def.wire.view(def.init()).active, false);
});

test('una sesión sin registros (anterior al loop en la línea de estado) queda neutra y no se pinta nada', () => {
  const def = projectionDef();
  let state = def.init();
  for (const event of [{ type: 'turn/start', data: { turn: 1 } }, { type: 'tool/call', data: { name: 'read', arguments: '{}' } }, { type: 'turn/end', data: {} }]) {
    const next = applyLoopEvent(state, event);
    assert.equal(next, state, 'un evento ajeno no cambia el estado (misma referencia)');
    state = next;
  }
  assert.equal(state.active, false);
  assert.equal(normalizeLoopRecord(undefined), undefined);
});

test('el registro se pliega: start activa, tick cuenta, pause conserva, stop termina', () => {
  let state = LOOP_NEUTRAL;
  state = applyLoopEvent(state, record(FIXED));
  assert.deepEqual(
    { active: state.active, paused: state.paused, mode: state.mode, iterations: state.iterations, nextAt: state.nextAt },
    { active: true, paused: false, mode: 'fixed', iterations: 1, nextAt: 1_700_000_060_000 },
  );
  state = applyLoopEvent(state, record({ ...FIXED, phase: 'tick', iterations: 2, nextAt: 1_700_000_120_000 }));
  assert.equal(state.iterations, 2);
  assert.equal(state.nextAt, 1_700_000_120_000);
  state = applyLoopEvent(state, record({ ...FIXED, phase: 'pause', iterations: 2, paused: true, nextAt: 1_700_000_120_000 }));
  // En pausa el loop sigue existiendo (se reanuda con /loop resume): el segmento dice «en pausa».
  assert.equal(state.active, true);
  assert.equal(state.paused, true);
  assert.equal(state.nextAt, null, 'en pausa no hay próxima ronda que contar');
  state = applyLoopEvent(state, record({ ...FIXED, phase: 'stop', iterations: 2, reason: 'detenido con /loop stop' }));
  assert.equal(state.active, false);
  assert.equal(state.paused, false);
  assert.equal(state.reason, 'detenido con /loop stop');
  assert.deepEqual(loopSchema.parse(state), state, 'el estado plegado cumple el esquema que el host persiste');
});

test('un registro de otra versión o corrupto no rompe el plegado', () => {
  const state = applyLoopEvent(LOOP_NEUTRAL, record(FIXED));
  for (const data of [null, 'texto', 42, {}, { phase: 'desconocida' }, { phase: 7 }]) {
    assert.equal(applyLoopEvent(state, record(data)), state, JSON.stringify(data));
  }
  // Un modo desconocido no se inventa: queda sin modo y el segmento no muestra «cada …».
  assert.equal(normalizeLoopRecord({ phase: 'start', mode: 'raro' }).mode, '');
  // Campos de tipo equivocado caen a su valor seguro en vez de tirar la proyección.
  const tolerant = normalizeLoopRecord({ phase: 'tick', mode: 'self', intervalMs: 'x', iterations: -3, nextAt: 'mañana', promptShort: 7, at: NaN });
  assert.deepEqual(
    { intervalMs: tolerant.intervalMs, iterations: tolerant.iterations, nextAt: tolerant.nextAt, promptShort: tolerant.promptShort, at: tolerant.at, active: tolerant.active },
    { intervalMs: 0, iterations: 0, nextAt: null, promptShort: '', at: 0, active: true },
  );
});

test('el esquema rechaza estados inválidos (el host no persiste una fila rota)', () => {
  for (const broken of [
    null, 'x', { ...LOOP_NEUTRAL, phase: 'corriendo' }, { ...LOOP_NEUTRAL, active: 1 }, { ...LOOP_NEUTRAL, paused: 'no' },
    { ...LOOP_NEUTRAL, mode: 'cada-rato' }, { ...LOOP_NEUTRAL, intervalMs: -1 }, { ...LOOP_NEUTRAL, iterations: 1.5 },
    { ...LOOP_NEUTRAL, nextAt: 0 }, { ...LOOP_NEUTRAL, promptShort: 3 }, { ...LOOP_NEUTRAL, at: -1 },
  ]) {
    assert.throws(() => loopSchema.parse(broken), undefined, JSON.stringify(broken));
  }
});

test('el payload de la transición es plano, corto y con la próxima ronda ya calculada', () => {
  const at = 1_700_000_030_000;
  const payload = loopTransitionPayload('tick', {
    mode: 'fixed', intervalMs: 60_000, tickBase: 1_700_000_000_000, iterations: 1, prompt: 'x'.repeat(400),
  }, { at });
  assert.equal(payload.phase, 'tick');
  assert.equal(payload.nextAt, 1_700_000_060_000, 'la próxima sale de tickBase, no de cuando corrió el tick');
  assert.equal(payload.promptShort.length, 80, 'el prompt viaja recortado: es una pista, no el prompt entero');
  assert.equal(payload.paused, false);
  // Stop y pausa no dejan una próxima ronda colgada en la línea de estado.
  assert.equal(loopTransitionPayload('stop', { mode: 'fixed', intervalMs: 60_000, tickBase: 0 }, { at }).nextAt, null);
  assert.equal(loopTransitionPayload('pause', { mode: 'self', nextAt: at + 60_000, timer: 1 }, { at }).paused, true);
  // A ritmo propio la próxima es la del temporizador; sin temporizador (ronda en curso) no hay cuenta.
  assert.equal(loopTransitionPayload('next', { mode: 'self', nextAt: at + 60_000, timer: 1 }, { at }).nextAt, at + 60_000);
  assert.equal(loopTransitionPayload('tick', { mode: 'self', iterations: 2 }, { at }).nextAt, null);
  assert.equal(loopTransitionPayload('stop', { mode: 'fixed', intervalMs: 5_000, iterations: 3, prompt: 'hola' }, { at, reason: 'agente cerrado' }).reason, 'agente cerrado');
});

// --- emisión real: manager -> registro -> plegado (recarga incluida) --------

// Host 0.3: `Session` se construye sobre un `SessionData`; el de arreglo en memoria alcanza para
// appendPluginRecord y para reconstruir la sesion desde el mismo log (lo que hace una recarga).
function makeSession(id, events) {
  const sessionId = SessionId(id);
  const log = checkSessionLog(sessionId, buildSessionHeader(sessionId, { cwd: process.cwd() }), events, undefined, 'snapshot');
  return Session.fromData(new ArraySessionData(log, undefined), { mode: events === undefined ? 'create' : 'restore' });
}

test('cada transición del manager deja un registro en el log y el estado sobrevive a recargar', async () => {
  await warmLoopRecordApi();
  const session = makeSession('sess-loop-a');
  const agent = { id: 'agent-loop-a', status: 'idle', session, followup() {} };
  const emitted = [];
  const manager = createLoopManager({}, {
    now: () => 1_700_000_000_000,
    onTransition: (payload, owner) => { emitted.push(payload); appendLoopRecord(owner?.session, payload); },
  });
  try {
    manager.start(agent, { kind: 'fixed', intervalMs: 60_000, prompt: 'revisá el CI' });
    manager.pause(agent);
    manager.resume(agent);
    manager.stop(agent, 'detenido con /loop stop');
  } finally {
    manager.stopAll('fin de la prueba');
  }
  assert.deepEqual(emitted.map((p) => p.phase), ['tick', 'start', 'pause', 'tick', 'start', 'stop']);
  const records = session.snapshotEvents().map((event) => pluginRecordOf(event)).filter(Boolean);
  assert.equal(records.length, 6, 'una por transición');
  assert.ok(records.every((entry) => entry.type === LOOP_RECORD_TYPE));

  const def = projectionDef();
  const fold = (events) => events.reduce((state, event) => def.apply(state, event), def.init());
  assert.equal(fold(session.snapshotEvents()).active, false, 'el último registro es el stop');
  // Recargar la página equivale a reconstruir la sesión desde el mismo log.
  const reloaded = makeSession('sess-loop-b', session.snapshotEvents());
  const afterReload = fold(reloaded.snapshotEvents());
  assert.deepEqual(afterReload, fold(session.snapshotEvents()));
  assert.equal(afterReload.phase, 'stop');
  assert.equal(afterReload.iterations, 2);

  // Y a mitad de camino (después de la pausa) el estado que ve la línea de estado es el de pausa.
  const all = session.snapshotEvents();
  const pauseAt = all.findIndex((event) => pluginRecordOf(event)?.data?.phase === 'pause');
  assert.ok(pauseAt >= 0);
  const paused = fold(all.slice(0, pauseAt + 1));
  assert.equal(paused.paused, true);
  assert.equal(paused.active, true);
  assert.equal(paused.nextAt, null);
});

test('un tick ocupado publica el salto y adelanta la próxima ronda sin encolar', async (t) => {
  await warmLoopRecordApi();
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: FIXED.at });
  const session = makeSession('sess-loop-skipped');
  const agent = { id: session.id, session, status: 'busy', followup() { assert.fail('agente ocupado'); } };
  const manager = createLoopManager({}, { onTransition: (payload) => appendLoopRecord(session, payload) });
  try {
    manager.start(agent, { kind: 'fixed', intervalMs: 60_000, prompt: 'revisá el CI' });
    t.mock.timers.tick(60_000);
    const state = session.snapshotEvents().reduce(applyLoopEvent, LOOP_NEUTRAL);
    assert.equal(state.skipped, 1);
    assert.equal(state.iterations, 0);
    assert.equal(state.nextAt, FIXED.at + 120_000);
  } finally { manager.stopAll(); }
});

test('el descarte purga pausas y finales, y la caché acota tamaño y edad', () => {
  let clock = FIXED.at;
  const manager = createLoopManager({}, { now: () => clock });
  const spec = { kind: 'fixed', intervalMs: 60_000, prompt: 'revisá el CI' };
  const agent = { id: 'cerrado', followup() {} };
  try {
    manager.start(agent, spec);
    manager.pause(agent);
    assert.ok(manager.pausedFor(agent));
    assert.ok(manager.lastEndedFor(agent));
    manager.discard(agent);
    assert.equal(manager.pausedFor(agent), undefined);
    assert.equal(manager.lastEndedFor(agent), undefined);
    for (let id = 0; id <= 256; id += 1) {
      const owner = { id: `agente-${id}`, followup() {} };
      manager.start(owner, spec);
      manager.pause(owner);
    }
    assert.equal(manager.pausedFor({ id: 'agente-0' }), undefined);
    assert.equal(manager.lastEndedFor({ id: 'agente-0' }), undefined);
    assert.ok(manager.pausedFor({ id: 'agente-256' }));
    assert.ok(manager.lastEndedFor({ id: 'agente-256' }));
    clock += 24 * 60 * 60 * 1000;
    assert.equal(manager.resume({ id: 'agente-256' }), undefined);
    assert.equal(manager.lastEndedFor({ id: 'agente-256' }), undefined);
  } finally { manager.stopAll(); }
});

test('el registro no entra a la superficie visible del modelo y una sesión sin él se lee igual', async () => {
  await warmLoopRecordApi();
  const session = makeSession('sess-loop-c');
  appendLoopRecord(session, loopTransitionPayload('start', { mode: 'self', iterations: 1, prompt: 'seguí' }, { at: Date.now() }));
  assert.equal(session.snapshotEvents().filter((event) => event.type === LOOP_RECORD_TYPE).length, 1);
  assert.equal(session.snapshotEvents().filter((event) => event.type === LOOP_RECORD_TYPE)[0].ignorable, true);
  assert.equal(session.surface.nodes.length, 0, 'un registro de plugin no produce mensaje visible');
  // Sin sesión o sin payload no se escribe nada ni se lanza: lo llama el temporizador del loop.
  assert.equal(appendLoopRecord(undefined, { phase: 'start' }), false);
  assert.equal(appendLoopRecord(session, undefined), false);
  resetLoopRecordApi();
  await warmLoopRecordApi();
});

test('el comando /loop real deja los registros: iniciar, pausar, reanudar y detener', async () => {
  await warmLoopRecordApi();
  const { createCommands } = await import('../lib/index.js');
  const session = makeSession('sess-loop-command');
  const agent = { id: 'agent-loop-command', status: 'idle', session, followup() {} };
  const manager = createLoopManager({}, { now: () => 1_700_000_000_000, onTransition: (payload, owner) => appendLoopRecord(owner?.session, payload) });
  const commands = createCommands(manager, {}, () => undefined);
  const loop = commands.find((definition) => definition.name === 'loop');
  assert.ok(loop, 'el comando /loop sigue registrado');
  const run = (rawInput) => loop.handler({ agent, rawInput, signal: new AbortController().signal });
  try {
    assert.equal((await run('2m revisá el CI')).kind, 'success');
    let state = LOOP_NEUTRAL;
    for (const event of session.snapshotEvents()) state = applyLoopEvent(state, event);
    assert.equal(state.active, true);
    assert.equal(state.mode, 'fixed');
    assert.equal(state.intervalMs, 120_000);
    assert.equal(state.promptShort, 'revisá el CI');
    // `/loop` sin argumentos sigue mostrando el estado en el chat, y ahora la línea de estado ya lo dice.
    assert.match((await run('')).text, /Loop activo/);
    await run('pause');
    state = session.snapshotEvents().reduce((acc, event) => applyLoopEvent(acc, event), LOOP_NEUTRAL);
    assert.equal(state.paused, true);
    await run('resume');
    await run('stop');
    state = session.snapshotEvents().reduce((acc, event) => applyLoopEvent(acc, event), LOOP_NEUTRAL);
    assert.equal(state.active, false);
    assert.equal(state.reason, 'detenido con /loop stop');
  } finally {
    manager.stopAll('fin de la prueba');
  }
});
