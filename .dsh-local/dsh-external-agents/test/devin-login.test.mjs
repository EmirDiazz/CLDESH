// Inicio de sesión de agentes externos desde el panel: Devin con PTY y Kiro con código de dispositivo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Context } from '@deepseek-ai/cordis';
import { checkDevinAuth, extractDevinLoginUrl, parseDevinAuthStatus } from '../lib/devin-login.js';
import { parseKiroDeviceOutput, checkKiroAuth, isKiroDeviceUrl } from '../lib/agent-login.js';
import { ExternalAgents } from '../lib/index.js';

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const AUTH_URL = 'https://app.devin.ai/auth/cli/continue?state=abc&prompt=select_account&code_challenge=xyz&code_challenge_method=S256&cli_pkce_marker=1';
const KIRO_OUT = 'Confirm the following code in the browser\nCode: QPLQ-XWTH\n\nOpen this URL: https://view.awsapps.com/start/#/device?user_code=QPLQ-XWTH\n\n▰▱▱▱▱▱▱ Logging in...';
const KIRO_URL = 'https://view.awsapps.com/start/#/device?user_code=QPLQ-XWTH';

function fakeStatus({ stdout = '', stderr = '', code = 0 } = {}) {
  const calls = [];
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    setImmediate(() => {
      if (stdout) child.stdout.write(stdout);
      if (stderr) child.stderr.write(stderr);
      child.stdout.end();
      child.stderr.end();
      child.emit('close', code);
    });
    return child;
  };
  return { spawn, calls };
}

/** PTY falsa con la misma forma que el adaptador de agent-login.js. */
function fakePty() {
  const spawned = [];
  const spawnPty = (options) => {
    const data = new Set();
    const exits = new Set();
    const term = {
      writes: [],
      killed: false,
      closed: false,
      onData(fn) { data.add(fn); return () => data.delete(fn); },
      onExit(fn) { exits.add(fn); return () => exits.delete(fn); },
      write(text) { term.writes.push(text); },
      kill() { term.killed = true; term.exit(0); },
      emitData(text) { for (const fn of [...data]) fn(text); },
      exit(code) { term.closed = true; for (const fn of [...exits]) fn(code); },
    };
    spawned.push({ options, term });
    return term;
  };
  return { spawnPty, spawned };
}

/** Hijo falso por tubería (Kiro). */
function fakeChild() {
  const spawned = [];
  const spawn = (command, args, options) => {
    const child = new EventEmitter();
    child.closed = false;
    child.killed = false;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.writes = [];
    child.stdin = new Writable({ write(chunk, _encoding, done) { child.writes.push(String(chunk)); done(); } });
    child.kill = () => {
      child.killed = true;
      if (!child.closed) {
        child.closed = true;
        queueMicrotask(() => child.emit('close', 1));
      }
      return true;
    };
    spawned.push({ command, args, options, child });
    return child;
  };
  return { spawn, spawned };
}

function loginService({ pty = undefined, spawn = undefined, env = { PATH: 'fixture-path', OPENAI_API_KEY: 'secret' }, auth = async () => ({ connected: false, state: 'disconnected' }), kiroAuth = async () => ({ connected: false, state: 'disconnected' }) } = {}) {
  return new ExternalAgents(new Context(), {
    root: join(tmpdir(), 'no-existe-cline-agent-login'),
    env,
    kiroCommand: 'C:/mock/kiro-cli.exe',
    devinCommand: 'C:/mock/devin.exe',
    devinAuth: auth,
    kiroAuth,
    ...(pty ? { spawnPty: pty.spawnPty } : {}),
    ...(spawn ? { spawn: spawn.spawn } : {}),
    probe: async () => ({ state: 'ready' }),
  });
}

test('parsea `devin auth status` y solo acepta la URL oficial de inicio de sesión', () => {
  assert.equal(parseDevinAuthStatus('Not logged in.\n  Credentials path: C:\\Users\\x\\AppData\\Roaming\\devin\\credentials.toml\nRun `devin.exe auth login` to authenticate.'), 'disconnected');
  assert.equal(parseDevinAuthStatus('Logged in (via Devin).\nCredentials:\n  File: C:\\x\\credentials.toml'), 'connected');
  assert.equal(parseDevinAuthStatus('\x1b[1mLogged in (via API key).\x1b[0m'), 'connected');
  assert.equal(parseDevinAuthStatus('salida desconocida'), 'unknown');
  assert.equal(extractDevinLoginUrl(`Visit ${AUTH_URL} to sign in, then copy the code and paste it below.`), AUTH_URL);
  assert.equal(extractDevinLoginUrl(`Visit \x1b[36m${AUTH_URL}\x1b[0m to sign in`), AUTH_URL);
  // En la PTY el CLI imprime la URL como enlace OSC 8 (opener con la URL) y además el texto visible.
  assert.equal(extractDevinLoginUrl(`Visit \x1b]8;id=1;${AUTH_URL}\x1b\\${AUTH_URL}\x1b]8;;\x1b\\ to sign in`), AUTH_URL);
  assert.equal(extractDevinLoginUrl('Visit https://evil.example/auth/cli/continue?state=abc to sign in'), undefined);
  assert.equal(extractDevinLoginUrl('Visit https://app.devin.ai/other?x=1 to sign in'), undefined);
});

test('checkDevinAuth ejecuta `devin auth status`, interpreta la salida y no la devuelve', async () => {
  const logged = fakeStatus({ stdout: 'Logged in (via Devin).\nCredentials:\n  File: C:\\secret\\credentials.toml\n' });
  const ok = await checkDevinAuth({ command: 'C:/mock/devin.exe', env: { PATH: 'fixture-path' }, spawn: logged.spawn });
  assert.deepEqual(ok, { state: 'connected', connected: true });
  assert.equal(logged.calls[0].command, 'C:/mock/devin.exe');
  assert.deepEqual(logged.calls[0].args, ['auth', 'status']);
  assert.equal(logged.calls[0].options.shell, false);
  assert.equal(logged.calls[0].options.windowsHide, true);
  assert.equal(JSON.stringify(ok).includes('credentials'), false);

  const out = fakeStatus({ stdout: 'Not logged in.\n  Credentials path: C:\\x\\credentials.toml\nRun `devin.exe auth login` to authenticate.' });
  const no = await checkDevinAuth({ command: 'C:/mock/devin.exe', env: {}, spawn: out.spawn });
  assert.deepEqual(no, { state: 'disconnected', connected: false });
});

test('startAgentLogin(devin) usa una PTY, captura la URL, escribe el código con retorno de carro y queda conectado', async () => {
  const pty = fakePty();
  const service = loginService({ pty });
  const started = await service.startAgentLogin('devin');
  assert.equal(started.id, 'devin');
  assert.equal(started.phase, 'starting');
  assert.equal(pty.spawned.length, 1);
  const run = pty.spawned[0];
  assert.equal(run.options.command, 'C:/mock/devin.exe');
  assert.deepEqual(run.options.args, ['auth', 'login', '--force-manual-token-flow']);
  assert.equal(run.options.env.PATH, 'fixture-path');
  assert.equal(run.options.env.OPENAI_API_KEY, undefined);

  run.term.emitData(`Visit \x1b]8;id=1;${AUTH_URL}\x1b\\${AUTH_URL}\x1b]8;;\x1b\\ to sign in, then copy the code and paste it below.\n`);
  run.term.emitData('\x1b[?2004h\r Code:\r\n ❭ Paste the code from the sign-in page\r\n');
  await tick();
  const waiting = service.agentLoginStatus();
  assert.equal(waiting.id, 'devin');
  assert.equal(waiting.phase, 'waiting_input');
  assert.equal(waiting.authUrl, AUTH_URL);

  assert.throws(() => service.submitAgentLogin('a\nb'), (error) => error.code === 'INVALID_CODE');
  assert.throws(() => service.submitAgentLogin('   '), (error) => error.code === 'INVALID_CODE');
  const submitted = service.submitAgentLogin('  code-123  ');
  assert.equal(submitted.phase, 'verifying');
  assert.deepEqual(run.term.writes, ['code-123\r']);

  let authConnected = false;
  service.devinAuth = async () => authConnected
    ? { connected: true, state: 'connected' }
    : { connected: false, state: 'disconnected' };
  authConnected = true;
  run.term.exit(0);
  await tick();
  const done = service.agentLoginStatus();
  assert.equal(done.phase, 'authenticated');
  const devin = service.catalog().entries.find((entry) => entry.id === 'devin');
  assert.equal(devin.state, 'ready');
  assert.match(devin.note, /Conexión ACP comprobada y sesión de Devin iniciada/u);
  assert.match(devin.note, /no se ha verificado un modelo utilizable/u);
});

test('startAgentLogin rechaza un código si no hay flujo esperando y cancelAgentLogin cierra la PTY', async () => {
  const pty = fakePty();
  const service = loginService({ pty });
  assert.throws(() => service.submitAgentLogin('code'), (error) => error.code === 'NO_LOGIN');
  await service.startAgentLogin('devin');
  pty.spawned[0].term.emitData(`Visit ${AUTH_URL} to sign in.\n`);
  await tick();
  assert.equal(service.agentLoginStatus().phase, 'waiting_input');
  const cancelled = service.cancelAgentLogin();
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.flow.phase, 'cancelled');
  assert.equal(service.agentLoginStatus().phase, 'cancelled');
  assert.equal(pty.spawned[0].term.killed, true);
  assert.equal(service.cancelAgentLogin().cancelled, false);
  assert.equal(service.agentLoginStatus().phase, 'cancelled');
});

test('startAgentLogin(devin) no abre PTY si `devin auth status` ya confirma la sesión', async () => {
  const pty = fakePty();
  const service = loginService({ pty, auth: async () => ({ connected: true, state: 'connected' }) });
  const flow = await service.startAgentLogin('devin');
  assert.equal(flow.phase, 'authenticated');
  assert.equal(pty.spawned.length, 0);
  assert.equal(service.catalog().entries.find((entry) => entry.id === 'devin').state, 'ready');
});

test('parseKiroDeviceOutput lee el código y solo acepta URL https de Kiro o AWS', () => {
  assert.deepEqual(parseKiroDeviceOutput(KIRO_OUT), { code: 'QPLQ-XWTH', url: KIRO_URL });
  assert.deepEqual(parseKiroDeviceOutput('\x1b[1mCode: ABCD-EFGH\x1b[0m\nOpen this URL: https://d-123.awsapps.com/start/#/device?user_code=ABCD-EFGH'), { code: 'ABCD-EFGH', url: 'https://d-123.awsapps.com/start/#/device?user_code=ABCD-EFGH' });
  assert.equal(isKiroDeviceUrl(KIRO_URL), true);
  assert.equal(isKiroDeviceUrl('https://device.sso.us-east-1.amazonaws.com/?user_code=ABCD-EFGH'), true);
  assert.equal(isKiroDeviceUrl('https://evil.example/start/'), false);
  assert.equal(isKiroDeviceUrl('http://view.awsapps.com/start/'), false);
  assert.deepEqual(parseKiroDeviceOutput('Open this URL: https://evil.example/x\nCode: ABCD-EFGH'), { code: 'ABCD-EFGH' });
});

test('checkKiroAuth ejecuta `kiro-cli whoami` y distingue la sesión por la salida y el código', async () => {
  const logged = fakeStatus({ stdout: 'Account: someone@example.com\n' });
  assert.deepEqual(await checkKiroAuth({ command: 'C:/mock/kiro-cli.exe', env: {}, spawn: logged.spawn }), { state: 'connected', connected: true });
  assert.deepEqual(logged.calls[0].args, ['whoami']);
  assert.equal(logged.calls[0].command, 'C:/mock/kiro-cli.exe');
  const out = fakeStatus({ stdout: 'Not logged in\n', code: 1 });
  assert.deepEqual(await checkKiroAuth({ command: 'C:/mock/kiro-cli.exe', env: {}, spawn: out.spawn }), { state: 'disconnected', connected: false });
  const unknown = fakeStatus({ stdout: '???', code: 2 });
  assert.deepEqual(await checkKiroAuth({ command: 'C:/mock/kiro-cli.exe', env: {}, spawn: unknown.spawn }), { state: 'unknown', connected: false });
});

test('startAgentLogin(kiro) lanza el código de dispositivo, captura código y URL, y confirma al cerrar', async () => {
  const child = fakeChild();
  const pty = fakePty();
  const service = loginService({ pty, spawn: child });
  const started = await service.startAgentLogin('kiro');
  assert.equal(started.id, 'kiro');
  assert.equal(started.phase, 'starting');
  assert.equal(pty.spawned.length, 0, 'Kiro no necesita PTY: su salida de dispositivo va por tubería');
  assert.equal(child.spawned.length, 1);
  const run = child.spawned[0];
  assert.equal(run.command, 'C:/mock/kiro-cli.exe');
  assert.deepEqual(run.args, ['login', '--use-device-flow', '--license', 'free']);
  assert.equal(run.options.shell, false);
  assert.equal(run.options.windowsHide, true);
  assert.equal(run.options.env.PATH, 'fixture-path');
  assert.equal(run.options.env.OPENAI_API_KEY, undefined);

  run.child.stdout.write(KIRO_OUT);
  run.child.stderr.write('▰▱▱ Logging in...');
  await tick();
  const waiting = service.agentLoginStatus();
  assert.equal(waiting.phase, 'waiting_device');
  assert.equal(waiting.deviceCode, 'QPLQ-XWTH');
  assert.equal(waiting.authUrl, KIRO_URL);
  assert.throws(() => service.submitAgentLogin('code'), (error) => error.code === 'NO_INPUT');

  let connected = false;
  service.kiroAuth = async () => connected ? { connected: true, state: 'connected' } : { connected: false, state: 'disconnected' };
  connected = true;
  run.child.closed = true;
  run.child.emit('close', 0);
  await tick();
  assert.equal(service.agentLoginStatus().phase, 'authenticated');
  assert.equal(service.agentLoginStatus().message, 'Sesión de Kiro iniciada.');
});

test('startAgentLogin(kiro) informa el fallo si el CLI sale con error o no confirma la sesión', async () => {
  const child = fakeChild();
  const service = loginService({ spawn: child });
  await service.startAgentLogin('kiro');
  child.spawned[0].child.closed = true;
  child.spawned[0].child.emit('close', 1);
  await tick();
  assert.equal(service.agentLoginStatus().phase, 'failed');
  assert.match(service.agentLoginStatus().message, /No se pudo iniciar sesión en Kiro/u);
});

test('startAgentLogin(kiro) no lanza el CLI si la sesión ya está confirmada', async () => {
  const child = fakeChild();
  const service = loginService({ spawn: child, kiroAuth: async () => ({ connected: true, state: 'connected' }) });
  const flow = await service.startAgentLogin('kiro');
  assert.equal(flow.phase, 'authenticated');
  assert.equal(child.spawned.length, 0);
});

test('cancelAgentLogin cierra el hijo de Kiro y un agente desconocido se rechaza', async () => {
  const child = fakeChild();
  const service = loginService({ spawn: child });
  await assert.rejects(service.startAgentLogin('opencode'), (error) => error.code === 'AGENT_REQUIRED');
  await service.startAgentLogin('kiro');
  child.spawned[0].child.stdout.write(KIRO_OUT);
  await tick();
  assert.equal(service.agentLoginStatus().phase, 'waiting_device');
  const cancelled = service.cancelAgentLogin();
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.flow.phase, 'cancelled');
  assert.equal(child.spawned[0].child.killed, true);
  assert.equal(service.agentLoginStatus().phase, 'cancelled');
});
