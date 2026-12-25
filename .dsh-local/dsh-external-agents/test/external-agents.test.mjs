import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { test } from 'node:test';
import { Context } from '@deepseek-ai/cordis';
import { ExternalAgents, acpModelChoices, loadCline, probeAcp, probeEnv } from '../lib/index.js';
import { runPinnedProxy } from '../lib/pinned-proxy.js';
import pin from '../cline.json' with { type: 'json' };
const fakeTemp = join(tmpdir(), 'dsh-cline-probe-mock');

async function fixture(fn) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cline-test-'));
  try {
    const binary = join(root, `cline-${pin.version}`, 'bin', 'cline.exe');
    await mkdir(join(root, `cline-${pin.version}`, 'bin'), { recursive: true });
    await writeFile(binary, 'mock');
    await writeFile(join(root, 'installed.json'), JSON.stringify({ package: pin.package, version: pin.version, integrity: pin.integrity, binarySha256: pin.binarySha256 }));
    return await fn(root, binary);
  } finally { await rm(root, { recursive: true, force: true }); }
}

function fakeAcp({ auth = false, unsolicited = false, configOptions = undefined } = {}) {
  const calls = [];
  let child;
  const spawn = (_command, args, options) => {
    assert.deepEqual(args, ['--acp']);
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    child = new EventEmitter();
    child.exitCode = null;
    child.killed = false;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new Writable({
      write(chunk, _encoding, done) {
        const message = JSON.parse(String(chunk));
        calls.push(message);
        if (message.method === 'initialize') {
          queueMicrotask(() => child.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: 1 } })}\n`));
        } else if (message.method === 'session/new') {
          queueMicrotask(() => {
            if (unsolicited) child.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'session/request_permission', params: { title: 'SECRET' } })}\n`);
            child.stdout.write(`${JSON.stringify(auth
              ? { jsonrpc: '2.0', id: message.id, error: { code: -32000, message: 'Authentication required: SECRET' } }
              : { jsonrpc: '2.0', id: message.id, result: { sessionId: 'private-session-id', models: { currentModelId: 'secret-model' }, ...(configOptions ? { configOptions } : {}) } })}\n`);
          });
        }
        done();
      },
    });
    child.kill = () => {
      child.killed = true;
      child.exitCode = 0;
      queueMicrotask(() => child.emit('close', 0));
      return true;
    };
    return child;
  };
  return { spawn, calls, get child() { return child; } };
}

test('catalog is read-only and reports only verified installation', async () => {
  await fixture(async (root, binary) => {
    assert.equal(loadCline({ root }).command, binary);
    let probes = 0;
    const catalog = new ExternalAgents(new Context(), { root, env: {}, hash: async () => pin.binarySha256, probe: async () => { probes++; return { state: 'ready' }; } });
    assert.equal(catalog.catalog().entries[0].state, 'needs_setup');
    assert.equal(probes, 0);
    assert.deepEqual(catalog.catalog().entries[1].models, []);
    assert.equal(catalog.catalog().entries[1].id, 'kiro');
    assert.equal(catalog.catalog().entries[2].id, 'devin');
    assert.equal(catalog.catalog().entries[2].state, 'not_installed');
    assert.equal(catalog.catalog().entries[3].state, 'unsupported');
    assert.equal((await catalog.refresh()).entries[0].state, 'needs_setup');
    assert.match(catalog.catalog().entries[0].note, /Conexión ACP comprobada/);
    assert.equal(probes, 1);
    assert.deepEqual(catalog.catalog().entries[0].models, []);
  });
});

test('el sondeo usa el entorno inyectado sin exponer claves al hijo', async () => fixture(async root => {
  const fake = fakeAcp();
  const service = new ExternalAgents(new Context(), {
    root, hash: async () => pin.binarySha256,
    env: { PATH: 'fixture-path', CLINE_API_KEY: 'fixture-key' },
    makeTemp: async () => fakeTemp, removeTemp: async () => {},
    spawn(command, args, options) {
      assert.deepEqual(options.env, { PATH: 'fixture-path', NO_COLOR: '1' });
      return fake.spawn(command, args, options);
    },
  });
  assert.match((await service.refresh()).entries[0].note, /Conexión ACP comprobada/u);
}));

test('el sondeo de Devin recibe solo WINDSURF_API_KEY además del entorno permitido', async () => {
  const fake = fakeAcp();
  let childEnv;
  const spawn = (command, args, options) => {
    childEnv = options.env;
    return fake.spawn(command, args, options);
  };
  const result = await probeAcp({
    command: 'mock', spawn,
    env: { PATH: 'fixture-path', WINDSURF_API_KEY: 'devin-key', OPENAI_API_KEY: 'secret' },
    extraEnvKeys: ['WINDSURF_API_KEY'],
    makeTemp: async () => fakeTemp, removeTemp: async () => {},
  });
  assert.deepEqual(result, { state: 'ready' });
  assert.deepEqual(childEnv, { PATH: 'fixture-path', NO_COLOR: '1', WINDSURF_API_KEY: 'devin-key' });
});

test('el proxy fijado sale tras un error de spawn sin esperar close ni matar el hijo', async () => fixture(async root => {
  const output = new PassThrough();
  const opts = { root, provider: 'cline-pass', model: 'fixture', hash: async () => pin.binarySha256, input: new PassThrough(), output };
  const fail = code => Object.assign(new Error('detalle no publicable'), { code });
  await assert.rejects(runPinnedProxy({ ...opts, spawn() { throw fail('ENOENT'); } }), /no se encontró el ejecutable/u);
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    kill() { assert.fail('un hijo que no arrancó no se mata'); },
  });
  await assert.rejects(runPinnedProxy({ ...opts, spawn() { queueMicrotask(() => child.emit('error', fail('EPERM'))); return child; } }),
    error => /EPERM/u.test(error.message) && !error.message.includes('detalle no publicable'));
  assert.equal(output.listenerCount('error'), 0);
}));

test('manifest mismatch never nominates another executable', async () => {
  await fixture(async (root) => {
    await writeFile(join(root, 'installed.json'), JSON.stringify({ package: pin.package, version: pin.version, integrity: 'wrong', command: 'C:\\secret.exe' }));
    assert.equal(loadCline({ root }), null);
    const catalog = new ExternalAgents(new Context(), { root });
    assert.equal(catalog.catalog().entries[0].state, 'not_installed');
  });
});

test('ACP probe sends initialize and session/new only, and declines unsolicited requests', async () => {
  const fake = fakeAcp({ unsolicited: true });
  const result = await probeAcp({ command: 'mock', spawn: fake.spawn, makeTemp: async () => fakeTemp, removeTemp: async () => {} });
  assert.deepEqual(result, { state: 'ready' });
  assert.deepEqual(fake.calls.filter((c) => c.method).map((c) => c.method), ['initialize', 'session/new']);
  assert.equal(fake.calls.some((c) => c.method === 'session/prompt'), false);
  assert.equal(fake.calls.find((c) => c.id === 99)?.error?.code, -32601);
  assert.equal(fake.child.killed, true);
  assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('authentication error is classified without returning provider output', async () => {
  const fake = fakeAcp({ auth: true });
  const result = await probeAcp({ command: 'mock', spawn: fake.spawn, makeTemp: async () => fakeTemp, removeTemp: async () => {} });
  assert.deepEqual(result, { state: 'needs_setup' });
  assert.equal(JSON.stringify(result).includes('SECRET'), false);
});

test('abort prevents a process from starting', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(probeAcp({ command: 'mock', signal: controller.signal, spawn: () => { throw new Error('spawned'); } }));
});

test('discovery environment excludes harness and provider secrets', () => {
  const env = probeEnv({ PATH: 'C:\\tools', APPDATA: 'C:\\user', TYPESAFE_API_KEY: 'secret', OPENAI_API_KEY: 'secret' });
  assert.equal(env.PATH, 'C:\\tools');
  assert.equal(env.TYPESAFE_API_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  const devin = probeEnv({ PATH: 'C:\\tools', WINDSURF_API_KEY: 'devin-key', OPENAI_API_KEY: 'secret' }, ['WINDSURF_API_KEY']);
  assert.equal(devin.WINDSURF_API_KEY, 'devin-key');
  assert.equal(devin.OPENAI_API_KEY, undefined);
});

test('refresh refuses a concurrent probe and releases the slot afterward', async () => {
  await fixture(async (root) => {
    let release;
    let calls = 0;
    let signalStart;
    let started = new Promise((resolve) => { signalStart = resolve; });
    const probe = () => { calls++; signalStart(); return new Promise((resolve) => { release = resolve; }); };
    const service = new ExternalAgents(new Context(), { root, env: {}, hash: async () => pin.binarySha256, probe });
    const first = service.refresh();
    await assert.rejects(service.refresh(), (error) => error.code === 'REFRESH_BUSY' && /comprobación de agentes externos en curso/u.test(error.message));
    await started;
    assert.equal(calls, 1);
    release({ state: 'ready' });
    await first;
    started = new Promise((resolve) => { signalStart = resolve; });
    const second = service.refresh();
    await started;
    release({ state: 'needs_setup' });
    await second;
    assert.equal(calls, 2);
  });
});

test('abort during temp creation never spawns a child and cleans temp', async () => {
  const controller = new AbortController();
  let removed = false;
  await assert.rejects(probeAcp({
    command: 'mock', signal: controller.signal,
    makeTemp: async () => { controller.abort(); return fakeTemp; },
    removeTemp: async () => { removed = true; },
    spawn: () => { throw new Error('unexpected spawn'); },
  }));
  assert.equal(removed, true);
});

test('teardown timeout is surfaced as a fixed failure', async () => {
  const fake = fakeAcp();
  const spawn = (...args) => {
    const child = fake.spawn(...args);
    child.kill = () => { child.killed = true; return true; };
    return child;
  };
  await assert.rejects(probeAcp({
    command: 'mock', spawn, disposeMs: 5,
    makeTemp: async () => fakeTemp, removeTemp: async () => {},
  }), (error) => error.code === 'ACP_PROBE_TEARDOWN');
});

test('binary hash mismatch blocks ACP spawn on explicit refresh', async () => {
  await fixture(async (root) => {
    let spawned = false;
    const service = new ExternalAgents(new Context(), {
      root, env: {},
      probe: async () => { spawned = true; return { state: 'ready' }; },
    });
    const result = await service.refresh();
    assert.equal(result.entries[0].state, 'unavailable');
    assert.match(result.entries[0].note, /integridad/);
    assert.equal(spawned, false);
  });
});

test('refresh sondea Kiro por ACP con sus argumentos y refleja su sesión sin enviar prompts', async () => {
  await fixture(async (root) => {
    const seen = [];
    const service = new ExternalAgents(new Context(), {
      root, env: {}, kiroCommand: 'C:/mock/kiro-cli.exe', hash: async () => pin.binarySha256,
      probe: async (opts) => { seen.push(opts); return { state: 'ready' }; },
    });
    const result = await service.refresh();
    const kiroProbe = seen.find((opts) => opts.args?.[0] === 'acp');
    assert.ok(kiroProbe, 'Kiro se sondea con «kiro-cli acp», no con «--acp» de Cline');
    const kiro = result.entries.find((entry) => entry.id === 'kiro');
    assert.equal(kiro.state, 'ready');
    assert.match(kiro.note, /ningún prompt/u);
  });
});

test('refresh sondea Devin por ACP con «devin acp», le pasa solo su credencial y no afirma un modelo', async () => {
  await fixture(async (root) => {
    const seen = [];
    const authSeen = [];
    const service = new ExternalAgents(new Context(), {
      root,
      env: { PATH: 'fixture-path', WINDSURF_API_KEY: 'devin-key', OPENAI_API_KEY: 'secret' },
      kiroCommand: 'C:/mock/kiro-cli.exe',
      devinCommand: 'C:/mock/devin.exe',
      hash: async () => pin.binarySha256,
      probe: async (opts) => { seen.push(opts); return { state: 'ready' }; },
      devinAuth: async (opts) => { authSeen.push(opts); return { connected: false, state: 'disconnected' }; },
    });
    const result = await service.refresh();
    const devinProbe = seen.find((opts) => opts.probePrefix === 'dsh-devin-probe-');
    assert.ok(devinProbe, 'Devin se sondea con su propio prefijo temporal');
    assert.deepEqual(devinProbe.args, ['acp']);
    assert.equal(devinProbe.env.WINDSURF_API_KEY, 'devin-key');
    assert.equal(authSeen.length, 1);
    assert.equal(authSeen[0].command, 'C:/mock/devin.exe');
    assert.equal(authSeen[0].env.WINDSURF_API_KEY, 'devin-key');
    assert.equal(authSeen[0].env.OPENAI_API_KEY, undefined);
    const devin = result.entries.find((entry) => entry.id === 'devin');
    // Con WINDSURF_API_KEY la identidad de la sesión sale del entorno, sin leer el almacén del CLI.
    assert.equal(devin.state, 'ready');
    assert.match(devin.note, /Conexión ACP comprobada/u);
    assert.match(devin.note, /no se ha verificado un modelo utilizable/u);

    // Sin WINDSURF_API_KEY y con `devin auth status` diciendo que no hay sesión, queda pendiente de configurar.
    const noSession = new ExternalAgents(new Context(), {
      root,
      env: { PATH: 'fixture-path' },
      kiroCommand: 'C:/mock/kiro-cli.exe',
      devinCommand: 'C:/mock/devin.exe',
      hash: async () => pin.binarySha256,
      probe: async () => ({ state: 'ready' }),
      devinAuth: async () => ({ connected: false, state: 'disconnected' }),
    });
    const pending = (await noSession.refresh()).entries.find((entry) => entry.id === 'devin');
    assert.equal(pending.state, 'needs_setup');
    assert.match(pending.note, /iniciar sesión/u);
  });
});

test('an unexpected temporary path is neither used nor recursively removed', async () => {
  let spawned = false;
  let removed = false;
  await assert.rejects(probeAcp({
    command: 'mock', makeTemp: async () => tmpdir(),
    spawn: () => { spawned = true; }, removeTemp: async () => { removed = true; },
  }), /outside the expected directory/);
  assert.equal(spawned, false);
  assert.equal(removed, false);
});

test('probeAcp lee los modelos que el agente anuncia en configOptions (sin devolver nada más)', async () => {
  const configOptions = [
    { id: 'mode', category: 'mode', type: 'select', currentValue: 'accept-edits', options: [{ value: 'accept-edits', name: 'Code' }] },
    { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'swe-2-flash-medium', options: [{ value: 'swe-2-flash-medium', name: 'SWE-2 Flash Medium' }, { value: 'swe-1-6-slow', name: 'SWE-1.6 Slow' }] },
  ];
  const fake = fakeAcp({ configOptions });
  const result = await probeAcp({ command: 'mock', spawn: fake.spawn, makeTemp: async () => fakeTemp, removeTemp: async () => {} });
  assert.deepEqual(result, {
    state: 'ready',
    models: [{ id: 'swe-2-flash-medium', name: 'SWE-2 Flash Medium' }, { id: 'swe-1-6-slow', name: 'SWE-1.6 Slow' }],
    currentModel: 'swe-2-flash-medium',
  });
  assert.equal(JSON.stringify(result).includes('accept-edits'), false, 'solo la opción de modelos');
  assert.equal(JSON.stringify(result).includes('secret-model'), false, 'el campo models crudo no se usa');
});

test('acpModelChoices devuelve undefined sin option de modelos o con opciones inválidas', () => {
  assert.equal(acpModelChoices({ sessionId: 's' }), undefined);
  assert.equal(acpModelChoices({ configOptions: [{ id: 'mode', category: 'mode', options: [{ value: 'x' }] }] }), undefined);
  assert.equal(acpModelChoices({ configOptions: [{ id: 'model', category: 'model', currentValue: 'no-existe', options: [{ value: 'm1', name: 'M1' }] }] }).currentModel, undefined);
  assert.deepEqual(acpModelChoices({ configOptions: [{ id: 'model', category: 'model', options: [{ value: 'm1' }] }] }).models, [{ id: 'm1', name: 'm1' }]);
});
