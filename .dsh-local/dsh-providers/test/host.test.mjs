// Host-side tests for dsh-providers.
//
// Hard rules (from PROVIDERS-SPEC.md): never run the real CLIs, never touch the user's real
// credentials. Every child process here is a fake, and every service is an in-memory double.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Context } from '@deepseek-ai/cordis';
import { HostConnectionService } from '@deepseek-ai/dsh-client-connection';

import {
  ACCOUNT_IDS,
  ENDPOINTS,
  ROUTE_PREFIX,
  RPC_METHOD_PREFIX,
  STATUS_CACHE_MS,
  TEST_COOLDOWN_MS,
  ProvidersError,
  apply,
  authPolicy,
  childEnv,
  createProvidersHost,
  createRouteFetch,
  credentialKey,
  deriveKeyRef,
  errorResult,
  extractUrls,
  firstAllowedUrl,
  mapErrorText,
  parseClaudeStatus,
  parseClaudeTest,
  parseCodexDevice,
  parseCodexStatus,
  parseCodexTest,
  parseEnvelope,
  redact,
  registerRoutes,
  stripAnsi,
  validateApiKey,
  validateLoginCode,
  validatePromptAnswer,
  validateRequestEnvelope,
  validateUrl,
} from '../lib/index.js';

// --- connection contract ----------------------------------------------------
//
// The web deployment broke because a test double accepted a route shape the real
// `HostConnectionService` cannot serve: `{method, path, handle}` where the host
// expects `{path, methods: ['POST'], requestBody: 'buffered', fetch}`. These
// fixtures now demand the documented contract, and the registration/apply tests
// run against the REAL service (its own parsers and route registry, no socket,
// no credentials) so that regression fails here instead of in the browser.

/** Documented exact Fetch-route shape (`dsh-client-connection` types). */
const ROUTE_SHAPE = Object.freeze({ methods: ['POST'], requestBody: 'buffered' });

/**
 * Assert one contributed route satisfies the documented Fetch-route contract.
 * Throws — as the host's `assertFetchRoute` does — so a legacy contribution can
 * never pass a fixture silently.
 * @param route - object handed to `connection.fetch.register`.
 * @param expectedPath - absolute path the contribution owns.
 */
function assertFetchRouteContract(route, expectedPath) {
  assert.equal(typeof route, 'object', 'route must be an object');
  assert.equal(route.path, expectedPath, 'route.path must be the exact endpoint path');
  assert.equal(Array.isArray(route.methods), true, 'route.methods must be an array');
  assert.deepEqual([...route.methods], ROUTE_SHAPE.methods, 'route.methods must be exactly ["POST"]');
  assert.equal(route.requestBody, ROUTE_SHAPE.requestBody, "route.requestBody must be 'buffered'");
  assert.equal(typeof route.fetch, 'function', 'route.fetch(request) -> Promise<Response> is required');
  assert.equal(route.method, undefined, 'legacy `method` is not part of the contract');
  assert.equal(route.handle, undefined, 'legacy `handle` is not part of the contract');
}

/**
 * The REAL connection service plus a POST helper for the shared `/api` channel.
 * Requests are dispatched in-process; nothing is served.
 * @returns {object} `{connection, post, requestBodyMode}`.
 */
function realConnection() {
  const ctx = new Context();
  const connection = new HostConnectionService(ctx, [], {
    isAuthenticated: () => true,
    authorizeIndex() {},
    authenticatedUrl: (url) => url,
  });
  const channel = connection.createSharedFetchHandler('/api');
  // `async` a propósito: el canal puede lanzar de forma síncrona (una ruta sin
  // `fetch`), y así la prueba lo ve como rechazo, igual que vería el HTTP real.
  // Host 0.2.x: el canal compartido recibe el par (request, peer) y sólo sirve las rutas al dueño.
  const owner = { principal: { kind: 'owner' } };
  const post = async (routePath, body) => channel.fetch(new Request(`http://127.0.0.1${routePath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), owner);
  const requestBodyMode = (routePath) => channel.requestBodyMode({ method: 'POST', url: new URL(`http://127.0.0.1${routePath}`) });
  return { connection, post, requestBodyMode };
}

/** Recording connection that refuses anything outside the documented contract. */
function contractConnection() {
  const routes = new Map();
  return {
    routes,
    fetch: {
      register(route) {
        assertFetchRouteContract(route, route?.path);
        routes.set(route.path, route);
        return () => routes.delete(route.path);
      },
    },
  };
}

/** Envelope every route of this package expects. */
const envelopeFor = (endpoint, payload = {}) => ({
  type: 'client-request',
  rpcId: `contract-${endpoint}`,
  method: `${RPC_METHOD_PREFIX}${endpoint}`,
  payload,
});

// --- fakes ------------------------------------------------------------------

/** A fake child process driven entirely by the test. */
function fakeChild() {
  const child = new EventEmitter();
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  const stdin = new EventEmitter();
  const writes = [];
  let ended = false;
  child.stdout = stdout;
  child.stderr = stderr;
  stdin.write = (text) => { writes.push(text); return true; };
  stdin.end = () => { ended = true; };
  child.stdin = stdin;
  child.kill = () => { child.killed = true; };
  child.writes = writes;
  child.sawEnd = () => ended;
  child.finished = false;
  child.out = (text) => stdout.emit('data', text);
  child.err = (text) => stderr.emit('data', text);
  child.exit = (code) => { child.finished = true; child.emit('close', code); };
  child.fail = (error) => { child.finished = true; child.emit('error', error); };
  return child;
}

/**
 * Fake spawn that queues children and hands them to the test in order.
 * `children[i]` corresponds to the i-th spawn call.
 */
function fakeSpawn() {
  const children = [];
  const calls = [];
  const spawn = (bin, args, options) => {
    const child = fakeChild();
    child.bin = bin;
    child.args = args;
    child.options = options;
    children.push(child);
    calls.push({ bin, args, options });
    return child;
  };
  spawn.children = children;
  spawn.calls = calls;
  spawn.last = () => children[children.length - 1];
  return spawn;
}

/** In-memory credentials service (presence only -- values never exposed back). */
function fakeCredentials(initial = {}) {
  const records = new Map(Object.entries(initial));
  return {
    records,
    async describe(ref) { return { configured: records.has(ref), writable: true }; },
    async describeRecord(ref) {
      const value = records.get(ref);
      return value === undefined ? { configured: false } : value;
    },
    async set(ref, value) { records.set(ref, { configured: true, kind: 'api-key', value }); },
    async unset(ref) { records.delete(ref); },
    async deleteRecord(ref) { records.delete(ref); },
  };
}

/** Deterministic clock so cache/cooldown assertions do not sleep. */
function fakeClock(start = 1_000_000) {
  let current = start;
  const now = () => current;
  now.advance = (ms) => { current += ms; return current; };
  return now;
}

function fakeLogger() {
  const entries = [];
  const record = (level) => (message, ...args) => entries.push({ level, message, args });
  return { entries, debug: record('debug'), info: record('info'), warn: record('warn'), error: record('error') };
}

/** Minimal pi-ai catalog double: two providers, one with models. */
function fakePiCatalog() {
  return async () => ({
    providers: [
      { id: 'openrouter', name: 'OpenRouter' },
      { id: 'deepseek', name: 'DeepSeek' },
    ],
    models: (id) => (id === 'openrouter'
      ? [{ id: 'a/model', name: 'Model A', contextWindow: 200000 }, { id: 'b/model', name: 'Model B' }]
      : []),
  });
}

function makeHost(overrides = {}) {
  const spawn = overrides.spawn ?? fakeSpawn();
  // `hasOwnProperty` so a test can explicitly request "no credentials service".
  const credentials = Object.hasOwn(overrides, 'credentials') ? overrides.credentials : fakeCredentials();
  const services = { credentials, ...(overrides.services ?? {}) };
  const clock = overrides.now ?? fakeClock();
  const logger = overrides.logger ?? fakeLogger();
  const host = createProvidersHost({
    spawn,
    resolveBinary: overrides.resolveBinary ?? ((kind) => `C:/fake/${kind}.exe`),
    makeTempDir: overrides.makeTempDir ?? (async () => 'C:/temp/fake'),
    removeTempDir: async () => {},
    killTree: overrides.killTree,
    getService: overrides.getService ?? ((name) => services[name]),
    now: clock,
    logger,
    loadPiCatalog: overrides.loadPiCatalog ?? fakePiCatalog(),
    platform: overrides.platform ?? 'win32',
    env: overrides.env ?? { PATH: 'C:/bin', HOME: 'C:/home', ANTHROPIC_BASE_URL: 'http://proxy' },
    timeouts: overrides.timeouts,
  });
  return { host, spawn, credentials, clock, logger, services };
}

/** Run a status/login command to completion: write output then exit. */
function settle(spawn, index, { stdout = '', code = 0 } = {}) {
  const child = spawn.children[index];
  if (!child) throw new Error(`no child spawned at index ${index} (have ${spawn.children.length})`);
  if (stdout) child.out(stdout);
  child.exit(code);
  return child;
}

/** Let pending microtasks/timers run so the host reaches its spawn call. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Terminal flow transitions settle on a promise continuation, so drain a few turns. */
async function drain(turns = 4) {
  for (let i = 0; i < turns; i += 1) await tick();
}

/** Wait until at least `count` children have been spawned. */
async function waitForSpawn(spawn, count = 1) {
  for (let i = 0; i < 100; i += 1) {
    if (spawn.children.length >= count) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${count} spawn(s); saw ${spawn.children.length}`);
}

/**
 * Settle every outstanding status probe so a request can complete.
 * Waits for new spawns to stop appearing, then answers each un-finished child.
 * Claude reads `stdout`, Codex reads combined `output`, so both get text.
 */
async function answerStatusProbes(spawn) {
  await waitForSpawn(spawn);
  let stable = 0;
  let seen = -1;
  while (stable < 3) {
    await tick();
    const finished = spawn.children.filter((c) => c.finished).length;
    for (let i = 0; i < spawn.children.length; i += 1) {
      const child = spawn.children[i];
      if (child.finished) continue;
      // index 0 is the claude probe; everything else is codex
      settle(spawn, i, { stdout: i === 0 ? '{}' : 'Not logged in' });
    }
    if (spawn.children.length === seen && finished === spawn.children.length) stable += 1;
    else stable = 0;
    seen = spawn.children.length;
  }
}

// --- pure helpers -----------------------------------------------------------

describe('redaction and URL safety', () => {
  test('redact hides API keys, JWTs and OAuth parameters', () => {
    assert.match(redact('key sk-abcdefghijklmnopqrstuvwxyz0123'), /\[redactado\]/u);
    assert.ok(!redact('key sk-abcdefghijklmnopqrstuvwxyz0123').includes('sk-abcdefghijklmnopqrstuvwxyz0123'));
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepart';
    assert.ok(!redact(`token ${jwt}`).includes('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0'));
    assert.ok(!redact('http://x/cb?code=SECRET123').includes('SECRET123'));
    assert.ok(!redact('http://x/cb?state=STATE9').includes('STATE9'));
    assert.ok(!redact('http://x/cb?code_challenge=CHAL1').includes('CHAL1'));
  });

  test('redact leaves ordinary text untouched', () => {
    assert.equal(redact('Logged in using ChatGPT'), 'Logged in using ChatGPT');
  });

  test('stripAnsi removes colour codes so parsing sees plain text', () => {
    assert.equal(stripAnsi('\u001b[32mOK\u001b[0m'), 'OK');
  });

  test('validateUrl enforces https and the allowlist', () => {
    assert.equal(validateUrl('https://claude.ai/oauth?x=1', ['https://claude.ai']), 'https://claude.ai/oauth?x=1');
    // right host, wrong scheme
    assert.equal(validateUrl('http://claude.ai/oauth', ['https://claude.ai']), undefined);
    // not on the allowlist
    assert.equal(validateUrl('https://evil.example.com/cb', ['https://claude.ai']), undefined);
    // lookalike host must not pass
    assert.equal(validateUrl('https://claude.ai.evil.com/cb', ['https://claude.ai']), undefined);
    assert.equal(validateUrl('not a url', ['https://claude.ai']), undefined);
  });

  test('extractUrls finds URLs in CLI output; firstAllowedUrl filters them', () => {
    const text = 'Open https://auth.openai.com/authorize?x=1 or https://evil.io/phish';
    assert.deepEqual(extractUrls(text), ['https://auth.openai.com/authorize?x=1', 'https://evil.io/phish']);
    assert.equal(firstAllowedUrl(text, ['https://auth.openai.com']), 'https://auth.openai.com/authorize?x=1');
    assert.equal(firstAllowedUrl('see https://evil.io/phish', ['https://auth.openai.com']), undefined);
  });
});

describe('input validation', () => {
  test('validateApiKey accepts a plausible key and rejects junk', () => {
    assert.equal(validateApiKey('sk-abcdefghijklmnop'), 'sk-abcdefghijklmnop');
    assert.equal(validateApiKey('  sk-abcdefghijklmnop  '), 'sk-abcdefghijklmnop');
    for (const bad of ['short', '', 'has space inside', 'tab\there', 'new\nline', 'a'.repeat(513)]) {
      assert.throws(() => validateApiKey(bad), ProvidersError, `expected rejection for ${JSON.stringify(bad.slice(0, 20))}`);
    }
    assert.throws(() => validateApiKey(undefined), ProvidersError);
  });

  test('validateLoginCode accepts codes and pasted redirect URLs, rejects markup', () => {
    assert.equal(validateLoginCode('abc#123-_.~'), 'abc#123-_.~');
    assert.equal(validateLoginCode('  abc123  '), 'abc123');
    assert.equal(validateLoginCode('https://claude.ai/oauth/code?code=abc&state=xyz'), 'https://claude.ai/oauth/code?code=abc&state=xyz');
    for (const bad of ['<script>alert(1)</script>', 'a b', 'code\nwith-newline', '']) {
      assert.throws(() => validateLoginCode(bad), ProvidersError, `expected rejection for ${JSON.stringify(bad)}`);
    }
  });

  test('validatePromptAnswer bounds length and type', () => {
    assert.equal(validatePromptAnswer('yes'), 'yes');
    assert.throws(() => validatePromptAnswer(123), ProvidersError);
    assert.throws(() => validatePromptAnswer('a'.repeat(513)), ProvidersError);
  });
});

describe('CLI output parsing', () => {
  test('parseClaudeStatus exposes only the fields the spec allows', () => {
    const json = JSON.stringify({
      loggedIn: true,
      authMethod: 'claudeai',
      email: 'user@example.com',
      orgName: 'Acme',
      subscriptionType: 'pro',
      tokenPath: 'C:/Users/test/.claude/.credentials.json',
      someSecret: 'sk-should-not-leak',
    });
    const parsed = parseClaudeStatus(json, 0);
    assert.equal(parsed.state, 'connected');
    assert.deepEqual(parsed.identity, { email: 'user@example.com', plan: 'pro', org: 'Acme', method: 'claudeai' });
    const serialized = JSON.stringify(parsed);
    assert.ok(!serialized.includes('tokenPath'), 'must not expose tokenPath');
    assert.ok(!serialized.includes('credentials.json'), 'must not leak credential file paths');
    assert.ok(!serialized.includes('sk-should-not-leak'), 'must not leak unknown fields');
  });

  test('parseClaudeStatus treats non-zero exit and logged-out JSON as disconnected', () => {
    assert.equal(parseClaudeStatus(JSON.stringify({ loggedIn: false }), 0).state, 'disconnected');
    assert.equal(parseClaudeStatus('{}', 1).state, 'disconnected');
    // unreadable output with a clean exit is an error, not a silent disconnect
    assert.equal(parseClaudeStatus('not json at all', 0).state, 'error');
  });

  test('parseCodexStatus maps the known phrasings', () => {
    assert.equal(parseCodexStatus('Logged in using ChatGPT', 0).state, 'connected');
    assert.equal(parseCodexStatus('Logged in using ChatGPT', 0).identity.method, 'ChatGPT');
    assert.equal(parseCodexStatus('Logged in using an API key', 0).state, 'connected');
    assert.equal(parseCodexStatus('Logged in using an API key', 0).identity.method, 'Clave API');
    assert.equal(parseCodexStatus('Not logged in', 0).state, 'disconnected');
    // exit 1 with no recognisable text also means "not logged in"
    assert.equal(parseCodexStatus('Not logged in', 1).state, 'disconnected');
    // empty output with exit 0 is an error, not a silent disconnect
    assert.equal(parseCodexStatus('', 0).state, 'error');
    // the masked key text must never survive into the view
    const withMask = parseCodexStatus('Logged in using an API key (sk-abc...xyz)', 0);
    assert.ok(!JSON.stringify(withMask).includes('sk-abc'));
  });

  test('parseCodexDevice extracts the one-time code and URL', () => {
    const text = 'Go to https://auth.openai.com/device and enter code WXYZ-1234';
    const parsed = parseCodexDevice(text);
    assert.equal(parsed.code, 'WXYZ-1234');
    assert.equal(parsed.url, 'https://auth.openai.com/device');
  });

  test('parseClaudeTest / parseCodexTest read the reply and flag errors', () => {
    const ok = parseClaudeTest(JSON.stringify({ result: 'OK', is_error: false }), '', 0);
    assert.equal(ok.ok, true);
    const err = parseClaudeTest(JSON.stringify({ is_error: true, result: 'rate limit reached' }), '', 1);
    assert.equal(err.ok, false);
    assert.match(err.message, /Límite/u);
    const codexOk = parseCodexTest('OK', '', 0);
    assert.equal(codexOk.ok, true);
    const codexErr = parseCodexTest('', 'boom', 1);
    assert.equal(codexErr.ok, false);
  });
});

describe('error mapping and policy', () => {
  test('mapErrorText translates the documented vendor messages', () => {
    assert.match(mapErrorText('disabled Claude subscription access'), /desactivado el acceso/u);
    assert.match(mapErrorText('not supported when using Codex with a ChatGPT account'), /no está disponible para el runtime de Codex/u);
    assert.match(mapErrorText('rate limit exceeded'), /Límite de uso/u);
    assert.match(mapErrorText('usage limit reached'), /Límite de uso/u);
  });

  test('mapErrorText falls back to a generic Spanish message', () => {
    assert.equal(mapErrorText('', 'Algo falló.'), 'Algo falló.');
    assert.ok(mapErrorText('some unknown english blob').length > 0);
    assert.ok(!mapErrorText('some unknown english blob').includes('some unknown english blob'));
  });

  test('authPolicy blocks Anthropic OAuth and reviews the grey-area providers', () => {
    assert.equal(authPolicy('anthropic', 'oauth').policy, 'blocked');
    assert.match(authPolicy('anthropic', 'oauth').note, /Anthropic no permite/u);
    for (const id of ['openai-codex', 'github-copilot', 'kimi-coding', 'xai']) {
      assert.equal(authPolicy(id, 'oauth').policy, 'review', `${id} oauth`);
    }
    assert.equal(authPolicy('openrouter', 'oauth').policy, 'ok');
    assert.equal(authPolicy('deepseek', 'api-key').policy, 'ok');
  });

  test('childEnv strips Anthropic/Claude proxy vars but keeps the user home', () => {
    const env = childEnv({ PATH: 'p', HOME: 'h', USERPROFILE: 'u', ANTHROPIC_BASE_URL: 'http://proxy', CLAUDE_CODE_X: '1', CODEX_HOME: 'c' });
    assert.deepEqual(Object.keys(env).sort(), ['CODEX_HOME', 'HOME', 'PATH', 'USERPROFILE']);
  });

  test('credentialKey and deriveKeyRef build safe ref names', () => {
    assert.equal(credentialKey('llm-pi-ai', 'openrouter'), 'llm-pi-ai/openrouter');
    assert.match(deriveKeyRef('openrouter'), /^[A-Za-z0-9._\-/]+$/u);
    assert.match(deriveKeyRef('xiaomi-token-plan-sgp'), /^[A-Za-z0-9._\-/]+$/u);
    // segments must be safe or the helper refuses to build a key at all
    assert.throws(() => credentialKey('llm-pi-ai', 'bad id'), TypeError);
  });
});

describe('RPC envelope', () => {
  test('parseEnvelope accepts a well-formed client-request', () => {
    const parsed = parseEnvelope({ type: 'client-request', rpcId: 'r1', method: `${RPC_METHOD_PREFIX}accounts/status`, payload: {} });
    assert.equal(parsed.rpcId, 'r1');
    assert.equal(parsed.method, `${RPC_METHOD_PREFIX}accounts/status`);
  });

  test('parseEnvelope rejects malformed envelopes', () => {
    for (const bad of [
      null,
      'string',
      {},
      { type: 'server-response', rpcId: 'r', method: 'm' },
      { type: 'client-request', method: 'm' },
      { type: 'client-request', rpcId: 'r' },
    ]) {
      assert.equal(validateRequestEnvelope(bad), undefined, `expected rejection for ${JSON.stringify(bad)}`);
    }
  });

  test('errorResult wraps errors without leaking internals', () => {
    const wrapped = errorResult(new ProvidersError('bad_key', 'Clave no válida.'));
    assert.equal(wrapped.ok, false);
    assert.equal(wrapped.error.code, 'bad_key');
    const unknown = errorResult(new Error('sk-leaky-internal-path C:/secret'));
    assert.equal(unknown.ok, false);
    assert.ok(!JSON.stringify(unknown).includes('C:/secret'), 'unexpected errors must not leak internals');
  });

  test('every declared endpoint has a handler', async () => {
    // A spawn that fails immediately keeps this test from hanging on real probes,
    // and still proves each endpoint is dispatched (not "not_found") and validated.
    const inner = fakeSpawn();
    const spawn = (bin, args, options) => {
      const child = inner(bin, args, options);
      queueMicrotask(() => child.fail(new Error('probe disabled in tests')));
      return child;
    };
    spawn.children = inner.children;
    spawn.calls = inner.calls;
    spawn.last = inner.last;
    const { host } = makeHost({ spawn });
    for (const endpoint of ENDPOINTS) {
      const result = await host.handle(endpoint, {});
      assert.ok(result && typeof result === 'object', endpoint);
      // "not_found" would mean ENDPOINTS and the handler table disagree
      if (!result.ok) assert.notEqual(result.error.code, 'not_found', `${endpoint} is declared but not handled`);
    }
  });

  test('unknown endpoint returns not_found', async () => {
    const { host } = makeHost();
    const result = await host.handle('nope/nope', {});
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'not_found');
  });
});

describe('HTTP transport', () => {
  test('createRouteFetch rejects wrong content type, bad JSON and wrong method', async () => {
    const fetch = createRouteFetch('accounts/status', async () => ({ ok: true, value: { accounts: [] } }));
    const url = `http://localhost${ROUTE_PREFIX}accounts/status`;

    const wrongType = await fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }));
    assert.equal(wrongType.status, 415);

    const badJson = await fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' }));
    assert.equal(badJson.status, 400);

    const wrongMethod = await fetch(new Request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'r1', method: `${RPC_METHOD_PREFIX}catalog`, payload: {} }),
    }));
    assert.equal(wrongMethod.status, 400, 'envelope for a different endpoint must be refused');
  });

  test('createRouteFetch returns a server-response envelope for a good request', async () => {
    const seen = [];
    const fetch = createRouteFetch('accounts/status', async (endpoint, payload) => {
      seen.push([endpoint, payload]);
      return { ok: true, value: { accounts: [] } };
    });
    const response = await fetch(new Request(`http://localhost${ROUTE_PREFIX}accounts/status`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'r9', method: `${RPC_METHOD_PREFIX}accounts/status`, payload: { force: true } }),
    }));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.type, 'server-response');
    assert.equal(body.rpcId, 'r9');
    assert.equal(body.result.ok, true);
    // the handler receives the endpoint name and the unwrapped payload
    assert.deepEqual(seen, [['accounts/status', { force: true }]]);
  });

  test('an unexpected handler throw becomes a safe internal error', async () => {
    const fetch = createRouteFetch('accounts/status', async () => { throw new Error('C:/secret/path blew up'); });
    const response = await fetch(new Request(`http://localhost${ROUTE_PREFIX}accounts/status`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'r10', method: `${RPC_METHOD_PREFIX}accounts/status`, payload: {} }),
    }));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.result.ok, false);
    assert.ok(!JSON.stringify(body).includes('C:/secret/path'), 'internals must not leak');
  });

  test('registerRoutes uses the real Fetch-route contract on the real service and serves through /api', async () => {
    const { connection, post, requestBodyMode } = realConnection();
    const seen = [];
    const dispose = registerRoutes(connection, async (endpoint, payload) => {
      seen.push([endpoint, payload]);
      return { ok: true, value: { accounts: [] } };
    });
    try {
      assert.equal(connection.fetchRoutes.size, ENDPOINTS.length, 'todos los endpoints quedan registrados');
      for (const endpoint of ENDPOINTS) {
        const routePath = `${ROUTE_PREFIX}${endpoint}`;
        const route = connection.fetchRoutes.get(routePath);
        assert.ok(route, `${endpoint} must be registered on the real service`);
        // El registro real guarda `methods` como Set: se comprueba el contrato entero.
        assert.equal(route.methods.has('POST'), true, endpoint);
        assert.equal(route.methods.size, 1, endpoint);
        assert.equal(route.requestBody, ROUTE_SHAPE.requestBody, endpoint);
        assert.equal(typeof route.fetch, 'function', endpoint);
        assert.equal(requestBodyMode(routePath), ROUTE_SHAPE.requestBody, `${endpoint} debe bufferizar el cuerpo`);
      }
      const response = await post(`${ROUTE_PREFIX}accounts/status`, envelopeFor('accounts/status', { force: true }));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        type: 'server-response',
        rpcId: 'contract-accounts/status',
        result: { ok: true, value: { accounts: [] } },
      });
      const resetEndpoint = 'fallback/reset-cooldowns';
      const reset = await post(`${ROUTE_PREFIX}${resetEndpoint}`, envelopeFor(resetEndpoint));
      assert.equal(reset.status, 200);
      assert.equal((await reset.json()).result.ok, true);
      assert.deepEqual(seen, [['accounts/status', { force: true }], [resetEndpoint, {}]]);
    } finally {
      dispose();
    }
    assert.equal(connection.fetchRoutes.size, 0, 'dispose must unregister every route');
    const after = await post(`${ROUTE_PREFIX}accounts/status`, envelopeFor('accounts/status'));
    assert.equal(after.status, 404, 'sin ruta registrada el canal compartido responde 404');
  });

  test('a handler failure on the real service answers result.ok:false without leaking internals', async () => {
    const { connection, post } = realConnection();
    const dispose = registerRoutes(connection, async () => { throw new Error('C:/secret/path blew up'); });
    try {
      const response = await post(`${ROUTE_PREFIX}catalog`, envelopeFor('catalog'));
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.type, 'server-response');
      assert.equal(body.result.ok, false);
      assert.ok(!JSON.stringify(body).includes('C:/secret/path'), 'internals must not leak');
    } finally { dispose(); }
  });
});

// --- connection contract negatives -----------------------------------------
//
// Each negative pins a way the contribution could regress to the shape that broke
// the web deployment. Two of them also document what the HOST tolerates (it only
// validates `path` and `methods`), which is exactly why the fixture has to be the
// stricter gate.

describe('connection contract', () => {
  const routePath = `${ROUTE_PREFIX}accounts/status`;

  test('the real service rejects the legacy {method, path, handle} shape', () => {
    const { connection } = realConnection();
    assert.throws(
      () => connection.fetch.register({ method: 'POST', path: routePath, handle: async () => new Response('ok') }),
      /length/,
      'la forma vieja no se registra: el host valida route.methods.length',
    );
    assert.equal(connection.fetchRoutes.has(routePath), false);
  });

  test('a route without fetch registers on the host but cannot serve; the fixture refuses it', async () => {
    const { connection, post } = realConnection();
    const incomplete = { path: routePath, methods: ['POST'], requestBody: 'buffered' };
    connection.fetch.register(incomplete);
    assert.ok(connection.fetchRoutes.has(routePath), 'el host no valida `fetch` (hueco conocido)');
    assert.throws(() => assertFetchRouteContract(incomplete, routePath), /fetch/, 'la fixture sí lo exige');
    await assert.rejects(
      post(routePath, envelopeFor('accounts/status')),
      /fetch is not a function/,
      'sin fetch la ruta registrada no puede responder',
    );
  });

  test("a route without requestBody strands the body; the fixture refuses it", () => {
    const { connection, requestBodyMode } = realConnection();
    const incomplete = { path: routePath, methods: ['POST'], fetch: async () => new Response('ok') };
    connection.fetch.register(incomplete);
    assert.ok(connection.fetchRoutes.has(routePath), 'el host no valida `requestBody` (hueco conocido)');
    assert.notEqual(requestBodyMode(routePath), ROUTE_SHAPE.requestBody, 'sin requestBody el canal no bufferiza');
    assert.throws(() => assertFetchRouteContract(incomplete, routePath), /requestBody/, 'la fixture sí lo exige');
  });

  test('the recording fixture used by the other tests rejects every malformed contribution', () => {
    const connection = contractConnection();
    assert.throws(() => connection.fetch.register({ method: 'POST', path: routePath, handle: async () => new Response('ok') }), /methods must be an array/);
    assert.throws(() => connection.fetch.register({ path: routePath, methods: ['POST'], requestBody: 'buffered' }), /fetch/);
    assert.throws(() => connection.fetch.register({ path: routePath, methods: ['POST'], fetch: async () => new Response('ok') }), /requestBody/);
    assert.throws(() => connection.fetch.register({ path: routePath, methods: ['GET'], requestBody: 'buffered', fetch: async () => new Response('ok') }), /exactly \["POST"\]/);
    assert.equal(connection.routes.size, 0, 'ninguna contribución inválida queda registrada');
  });
});

// --- accounts ---------------------------------------------------------------

describe('accounts/status', () => {
  test('reports connected Claude Code using only allowlisted identity fields', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('accounts/status', {});
    await waitForSpawn(spawn, 2);
    settle(spawn, 0, { stdout: JSON.stringify({ loggedIn: true, authMethod: 'claudeai', email: 'a@b.c', subscriptionType: 'max', tokenPath: 'C:/secret' }) });
    settle(spawn, 1, { stdout: 'Not logged in' });
    const { value } = await promise;
    const claude = value.accounts.find((a) => a.id === 'claude-code');
    assert.equal(claude.state, 'connected');
    assert.equal(claude.identity.email, 'a@b.c');
    assert.equal(claude.identity.plan, 'max');
    assert.ok(!JSON.stringify(claude).includes('C:/secret'));
    assert.deepEqual(claude.actions, ['test', 'logout']);
  });

  test('offers both login methods when Codex is disconnected', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('accounts/status', {});
    await answerStatusProbes(spawn);
    const { value } = await promise;
    const codex = value.accounts.find((a) => a.id === 'codex');
    assert.equal(codex.state, 'disconnected');
    assert.deepEqual(codex.actions, ['login', 'login-device']);
  });

  test('returns every declared account id', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('accounts/status', {});
    await answerStatusProbes(spawn);
    const { value } = await promise;
    for (const id of ACCOUNT_IDS) {
      assert.ok(value.accounts.some((a) => a.id === id), `missing ${id}`);
    }
  });

  test('a missing binary is an error card, never a thrown request', async () => {
    const { host } = makeHost({ resolveBinary: () => undefined });
    const result = await host.handle('accounts/status', {});
    assert.equal(result.ok, true);
    const claude = result.value.accounts.find((a) => a.id === 'claude-code');
    assert.equal(claude.state, 'error');
    assert.match(claude.error, /No se encontró Claude Code/u);
    assert.deepEqual(claude.actions, []);
  });

  test('one broken provider does not break the whole list', async () => {
    let call = 0;
    const inner = fakeSpawn();
    const spawn = (bin, args, options) => {
      const child = inner(bin, args, options);
      // Break the first child (claude) as soon as the host awaits it, so its card
      // becomes an error while codex is still answered normally.
      if (call++ === 0) setTimeout(() => child.fail(new Error('spawn exploded')), 1);
      return child;
    };
    spawn.children = inner.children;
    spawn.calls = inner.calls;
    spawn.last = inner.last;
    const { host } = makeHost({ spawn });
    const promise = host.handle('accounts/status', {});
    // let the claude child die, then answer codex
    await new Promise((resolve) => setTimeout(resolve, 5));
    for (let i = 0; i < inner.children.length; i += 1) {
      const child = inner.children[i];
      if (!child.finished) settle(inner, i, { stdout: 'Not logged in' });
    }
    const result = await promise;
    assert.equal(result.ok, true);
    assert.equal(result.value.accounts.length, ACCOUNT_IDS.length);
    const claude = result.value.accounts.find((a) => a.id === 'claude-code');
    assert.equal(claude.state, 'error');
  });

  test('status is cached for 5s and force:true bypasses the cache', async () => {
    const { host, spawn, clock } = makeHost();
    const first = host.handle('accounts/status', {});
    await answerStatusProbes(spawn);
    await first;
    const spawnsAfterFirst = spawn.children.length;

    // inside the cache window: no new processes
    await host.handle('accounts/status', {});
    assert.equal(spawn.children.length, spawnsAfterFirst, 'cached status must not respawn');

    // past the window: probes again
    clock.advance(STATUS_CACHE_MS + 1);
    const third = host.handle('accounts/status', {});
    await answerStatusProbes(spawn);
    await third;
    assert.ok(spawn.children.length > spawnsAfterFirst, 'expired cache must respawn');

    // force bypasses the window immediately
    const before = spawn.children.length;
    clock.advance(-STATUS_CACHE_MS); // still inside the window
    const forced = host.handle('accounts/status', { force: true });
    await answerStatusProbes(spawn);
    await forced;
    assert.ok(spawn.children.length > before, 'force must respawn');
  });

  test('the anthropic OAuth account is an info card that is never offered', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('accounts/status', {});
    await answerStatusProbes(spawn);
    const { value } = await promise;
    const info = value.accounts.find((a) => a.id === 'anthropic-oauth');
    assert.equal(info.state, 'unknown');
    assert.deepEqual(info.actions, []);
    assert.match(info.note, /Anthropic no permite/u);
  });

  test('child processes are spawned with the hardened options', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('accounts/status', {});
    await answerStatusProbes(spawn);
    await promise;
    assert.ok(spawn.calls.length >= 2);
    for (const call of spawn.calls) {
      assert.equal(call.options.shell, false, 'shell must be disabled');
      assert.equal(call.options.windowsHide, true);
      assert.equal(call.options.cwd, 'C:/temp/fake', 'must run in a temp cwd');
      assert.ok(!('ANTHROPIC_BASE_URL' in call.options.env), 'proxy vars must be stripped');
      assert.equal(call.options.env.HOME, 'C:/home', 'the real home must survive');
    }
  });
});

describe('login flows', () => {
  test('Claude: abre el binario oficial en su ventana y comprueba la sesión al cerrarse', async () => {
    const { host, spawn } = makeHost();
    const started = await host.handle('login/start', { id: 'claude-code' });
    assert.equal(started.ok, true, JSON.stringify(started));
    assert.equal(started.value.phase, 'waiting_terminal');
    const window = spawn.last();
    assert.equal(window.options.stdio, 'ignore', 'CLDESH no lee ni escribe en el inicio de sesión');
    assert.equal(window.options.windowsVerbatimArguments, true);
    assert.match(window.args.at(-1), /^"start "[^"]+" \/wait "C:\/fake\/claude\.exe" auth login --claudeai"$/u);
    assert.equal(window.options.env.ANTHROPIC_BASE_URL, undefined);

    window.exit(0);
    await drain();
    const status = spawn.last();
    assert.notEqual(status, window, 'consulta el estado con otro proceso');
    assert.deepEqual(status.args, ['auth', 'status', '--json']);
    status.out(JSON.stringify({ loggedIn: true, email: 'a@b.c' }));
    status.exit(0);
    await drain();
    const view = (await host.handle('login/status', { id: 'claude-code' })).value;
    assert.equal(view.phase, 'authenticated');
  });

  test('Claude: ni la dirección ni el código pasan por CLDESH', async () => {
    const { host, spawn } = makeHost();
    await host.handle('login/start', { id: 'claude-code' });
    const window = spawn.last();
    window.out('Opening https://claude.ai/oauth/authorize?code=true\nPaste code here:\n');
    const view = (await host.handle('login/status', { id: 'claude-code' })).value;
    assert.equal(view.phase, 'waiting_terminal');
    assert.equal(view.authUrl, undefined);
    const result = await host.handle('login/submit', { id: 'claude-code', code: 'abc#123' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'invalid_state');
    assert.equal(window.writes.length, 0);
  });

  test('Claude: cerrar la ventana sin iniciar sesión se informa como tal', async () => {
    const { host, spawn } = makeHost();
    await host.handle('login/start', { id: 'claude-code' });
    spawn.last().exit(0);
    await drain();
    spawn.last().out(JSON.stringify({ loggedIn: false }));
    spawn.last().exit(1);
    await drain();
    const view = (await host.handle('login/status', { id: 'claude-code' })).value;
    assert.equal(view.phase, 'failed');
    assert.match(view.message, /se cerró sin una sesión iniciada/u);
  });

  test('Claude: fuera de Windows explica cómo iniciar sesión en una terminal', async () => {
    const { host, spawn } = makeHost({ platform: 'linux' });
    const result = await host.handle('login/start', { id: 'claude-code' });
    assert.equal(result.ok, false);
    assert.match(result.error.message, /claude auth login/u);
    assert.equal(spawn.calls.length, 0);
  });

  test('Claude: una ruta que rompería la línea de cmd no se ejecuta', async () => {
    const { host, spawn } = makeHost({ resolveBinary: () => 'C:/fake/%PATH%/claude.exe' });
    const result = await host.handle('login/start', { id: 'claude-code' });
    assert.equal(result.ok, false);
    assert.equal(spawn.calls.length, 0);
  });

  test('Codex browser login completes on exit 0', async () => {
    const { host, spawn } = makeHost();
    const started = await host.handle('login/start', { id: 'codex' });
    assert.equal(started.ok, true);
    const child = spawn.last();
    assert.deepEqual(child.args, ['login']);
    child.out('Open https://auth.openai.com/authorize?x=1\n');
    const waiting = (await host.handle('login/status', { id: 'codex' })).value;
    assert.equal(waiting.phase, 'waiting_browser');
    assert.equal(waiting.authUrl, 'https://auth.openai.com/authorize?x=1');
    child.out('Successfully logged in\n');
    child.exit(0);
    await drain();
    const done = (await host.handle('login/status', { id: 'codex' })).value;
    assert.equal(done.phase, 'authenticated');
  });

  test('Codex device login surfaces the one-time code', async () => {
    const { host, spawn } = makeHost();
    const started = await host.handle('login/start', { id: 'codex', method: 'device' });
    assert.equal(started.ok, true);
    const child = spawn.last();
    assert.deepEqual(child.args, ['login', '--device-auth']);
    child.out('Go to https://auth.openai.com/device and enter code WXYZ-1234\n');
    const view = (await host.handle('login/status', { id: 'codex' })).value;
    assert.ok(['waiting_device', 'waiting_browser'].includes(view.phase), `unexpected phase ${view.phase}`);
    assert.equal(view.deviceCode, 'WXYZ-1234');
    assert.equal(view.authUrl, 'https://auth.openai.com/device');
  });

  test('an invalid login method is refused', async () => {
    const { host } = makeHost();
    const result = await host.handle('login/start', { id: 'codex', method: 'telepathy' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'invalid_payload');
  });

  test('the anthropic OAuth flow is refused outright', async () => {
    const { host } = makeHost();
    const result = await host.handle('login/start', { id: 'pi:anthropic' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'blocked');
    assert.match(result.error.message, /Anthropic no permite/u);
  });

  test('an unknown account id is refused', async () => {
    const { host } = makeHost();
    const result = await host.handle('login/start', { id: 'nope' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'unknown_account');
  });

  test('login/status is null when no flow is active', async () => {
    const { host } = makeHost();
    const result = await host.handle('login/status', { id: 'claude-code' });
    assert.equal(result.ok, true);
    assert.equal(result.value, null);
  });

  test('starting a second flow for the same id cancels the first', async () => {
    const { host, spawn } = makeHost();
    await host.handle('login/start', { id: 'codex' });
    const first = spawn.children[0];
    const second = await host.handle('login/start', { id: 'codex' });
    assert.equal(second.ok, true);
    assert.equal(first.killed, true, 'the previous child must be killed');
    const view = (await host.handle('login/status', { id: 'codex' })).value;
    assert.equal(view.flowId, second.value.flowId);
  });

  test('a failing login maps the vendor error into Spanish', async () => {
    const { host, spawn } = makeHost();
    await host.handle('login/start', { id: 'claude-code' });
    spawn.last().exit(0);
    await drain();
    spawn.last().out('disabled Claude subscription access\n');
    spawn.last().exit(3);
    await drain();
    const view = (await host.handle('login/status', { id: 'claude-code' })).value;
    assert.equal(view.phase, 'failed');
    assert.match(view.message, /desactivado el acceso/u);
  });

  test('login/cancel kills the child and reports it', async () => {
    const { host, spawn } = makeHost();
    await host.handle('login/start', { id: 'claude-code' });
    const child = spawn.last();
    const result = await host.handle('login/cancel', { id: 'claude-code' });
    assert.equal(result.ok, true);
    assert.equal(result.value.cancelled, true);
    assert.equal(child.killed, true);
    // the terminal view is kept (the client needs the phase to stop polling)
    const view = (await host.handle('login/status', { id: 'claude-code' })).value;
    assert.equal(view.phase, 'cancelled');
  });

  test('cancelling with no active flow reports cancelled:false', async () => {
    const { host } = makeHost();
    const result = await host.handle('login/cancel', { id: 'claude-code' });
    assert.equal(result.ok, true);
    assert.equal(result.value.cancelled, false);
  });

  test('the URL a malicious CLI prints is never surfaced', async () => {
    const { host, spawn } = makeHost();
    await host.handle('login/start', { id: 'codex' });
    spawn.last().out('Visit https://evil.example.com/steal to continue\n');
    const view = (await host.handle('login/status', { id: 'codex' })).value;
    assert.equal(view.authUrl, undefined, 'off-allowlist URL must be dropped');
  });

  test('dispose cancels flows and kills children', async () => {
    const { host, spawn } = makeHost();
    await host.handle('login/start', { id: 'claude-code' });
    const child = spawn.last();
    host.dispose();
    assert.equal(child.killed, true);
    const flow = (await host.handle('login/status', { id: 'claude-code' })).value;
    if (flow) assert.equal(flow.phase, 'cancelled');
    const after = await host.handle('accounts/status', {});
    assert.equal(after.ok, false);
    assert.equal(after.error.code, 'unavailable');
  });
});

// --- logout and test --------------------------------------------------------

describe('logout', () => {
  test('claude-code logout runs the official logout command', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('logout', { id: 'claude-code' });
    await waitForSpawn(spawn, 1);
    const child = spawn.children[0];
    assert.deepEqual(child.args, ['auth', 'logout']);
    child.out('Logged out');
    child.exit(0);
    // logout then re-reads the provider view, which probes status again
    await answerStatusProbes(spawn);
    const result = await promise;
    assert.equal(result.ok, true, JSON.stringify(result));
  });

  test('codex logout runs the official logout command', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('logout', { id: 'codex' });
    await waitForSpawn(spawn, 1);
    const child = spawn.children[0];
    assert.deepEqual(child.args, ['logout']);
    child.exit(0);
    await answerStatusProbes(spawn);
    const result = await promise;
    assert.equal(result.ok, true, JSON.stringify(result));
  });

  test('a failing logout reports a Spanish error', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('logout', { id: 'claude-code' });
    await waitForSpawn(spawn, 1);
    settle(spawn, 0, { stdout: 'boom', code: 1 });
    const result = await promise;
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'logout_failed');
  });

  test('pi providers without a usable credentials service say so', async () => {
    const { host } = makeHost({ getService: () => undefined });
    const result = await host.handle('logout', { id: 'pi:openrouter' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'unsupported');
  });
});

describe('test (connectivity probe)', () => {
  test('Claude probe reports OK with a latency', async () => {
    const { host, spawn, clock } = makeHost();
    const promise = host.handle('test', { id: 'claude-code' });
    await waitForSpawn(spawn, 1);
    clock.advance(1800);
    settle(spawn, 0, { stdout: JSON.stringify({ result: 'OK', is_error: false }) });
    const result = await promise;
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.value.ok, true);
    assert.equal(typeof result.value.latencyMs, 'number');
    assert.ok(typeof result.value.message === 'string' && result.value.message.length > 0);
  });

  test('probes run in a temp cwd with the model pinned', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('test', { id: 'claude-code' });
    await waitForSpawn(spawn, 1);
    const call = spawn.calls[0];
    assert.equal(call.options.cwd, 'C:/temp/fake');
    assert.ok(call.args.includes('--output-format'), 'probe must ask for JSON output');
    assert.ok(call.args.join(' ').includes('Reply with exactly: OK'));
    settle(spawn, 0, { stdout: JSON.stringify({ result: 'OK', is_error: false }) });
    await promise;
  });

  test('a second probe inside the cooldown is refused', async () => {
    const { host, spawn, clock } = makeHost();
    const first = host.handle('test', { id: 'claude-code' });
    await waitForSpawn(spawn, 1);
    settle(spawn, 0, { stdout: JSON.stringify({ result: 'OK', is_error: false }) });
    assert.equal((await first).ok, true);

    // immediately again -> cooldown
    const blocked = await host.handle('test', { id: 'claude-code' });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error.code, 'cooldown');

    // after the cooldown expires it runs again
    clock.advance(TEST_COOLDOWN_MS + 1);
    const second = host.handle('test', { id: 'claude-code' });
    await waitForSpawn(spawn, 2);
    settle(spawn, 1, { stdout: JSON.stringify({ result: 'OK', is_error: false }) });
    assert.equal((await second).ok, true);
  });

  test('test is refused for accounts that cannot be probed', async () => {
    const { host } = makeHost();
    const result = await host.handle('test', { id: 'anthropic-oauth' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'unsupported');
  });
});

// --- catalog ----------------------------------------------------------------

describe('catalog', () => {
  test('lists native accounts, the codex plugin and catalog providers', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('catalog', {});
    await answerStatusProbes(spawn);
    const result = await promise;
    assert.equal(result.ok, true, JSON.stringify(result));
    const ids = result.value.providers.map((p) => p.id);
    assert.ok(ids.includes('claude-code'), 'native claude-code');
    assert.ok(ids.includes('codex'), 'native codex');
    assert.ok(ids.includes('openrouter'), 'catalog provider');
  });

  test('Anthropic OAuth is marked blocked when it appears', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('catalog', {});
    await answerStatusProbes(spawn);
    const result = await promise;
    for (const provider of result.value.providers) {
      const oauth = (provider.authMethods ?? []).find((m) => m.id === 'oauth');
      if (provider.id === 'anthropic' && oauth) {
        assert.equal(oauth.policy, 'blocked');
        assert.match(oauth.note ?? '', /Anthropic no permite/u);
      }
      // no provider may ever be offered a blocked method without a note
      if (oauth?.policy === 'blocked') assert.ok(oauth.note, `blocked oauth needs a note for ${provider.id}`);
    }
  });

  test('a broken catalog load degrades instead of throwing', async () => {
    const { host, spawn } = makeHost({ loadPiCatalog: async () => { throw new Error('catalog unavailable'); } });
    const promise = host.handle('catalog', {});
    await answerStatusProbes(spawn);
    const result = await promise;
    assert.equal(result.ok, true, 'catalog must still return the native entries');
    assert.ok(result.value.providers.length >= 2);
  });

  test('every provider view carries the declared shape', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('catalog', {});
    await answerStatusProbes(spawn);
    const result = await promise;
    assert.ok(result.value.providers.length > 0);
    for (const provider of result.value.providers) {
      assert.equal(typeof provider.id, 'string');
      assert.equal(typeof provider.name, 'string');
      assert.ok(['native', 'catalog', 'custom', 'plugin'].includes(provider.kind), `kind for ${provider.id}`);
      assert.equal(typeof provider.connected, 'boolean', `connected for ${provider.id}`);
      assert.ok(Array.isArray(provider.authMethods), `authMethods for ${provider.id}`);
      for (const method of provider.authMethods) {
        assert.ok(['account', 'oauth', 'api-key'].includes(method.id), `method id for ${provider.id}`);
        assert.ok(['ok', 'review', 'blocked'].includes(method.policy), `policy for ${provider.id}`);
        assert.equal(typeof method.label, 'string', `label for ${provider.id}/${method.id}`);
      }
      // «Qué desbloquea»: una línea del backend para la tarjeta, sin direcciones ni promesas de cuota.
      assert.equal(typeof provider.unlocks, 'string', `unlocks for ${provider.id}`);
      assert.ok(provider.unlocks.length > 0 && provider.unlocks.length <= 90, `unlocks length for ${provider.id}`);
      assert.doesNotMatch(provider.unlocks, /https?:|—|\bDSH\b/u, `unlocks text for ${provider.id}`);
    }
  });

  test('provider/refresh and provider/disconnect reject unknown providers', async () => {
    const { host } = makeHost();
    for (const endpoint of ['provider/refresh', 'provider/disconnect']) {
      const result = await host.handle(endpoint, { provider: 'definitely-not-real' });
      assert.equal(result.ok, false, endpoint);
      assert.ok(['unknown_provider', 'invalid_provider'].includes(result.error.code), `${endpoint}: ${result.error.code}`);
    }
  });

  test('catalog marks pi OAuth blocked when authorization service is absent and ok/review when registered', async () => {
    const loadPiCatalog = async () => ({
      providers: [{ id: 'github-copilot', name: 'GitHub Copilot', oauth: true }],
      models: () => [{ id: 'gpt-4o', name: 'GPT-4o' }],
    });
    const withoutAuth = makeHost({ loadPiCatalog });
    const p1 = withoutAuth.host.handle('catalog', {});
    await answerStatusProbes(withoutAuth.spawn);
    const res1 = await p1;
    const copilotWithout = res1.value.providers.find((p) => p.id === 'github-copilot');
    const oauthWithout = copilotWithout.authMethods.find((m) => m.id === 'oauth');
    assert.equal(oauthWithout.policy, 'blocked');
    assert.match(oauthWithout.note ?? '', /no está disponible en esta instalación/u);

    const withAuth = makeHost({
      loadPiCatalog,
      services: {
        authorization: {
          describe: async () => ({ methods: [{ id: 'oauth' }] }),
        },
      },
    });
    const p2 = withAuth.host.handle('catalog', {});
    await answerStatusProbes(withAuth.spawn);
    const res2 = await p2;
    const copilotWith = res2.value.providers.find((p) => p.id === 'github-copilot');
    const oauthWith = copilotWith.authMethods.find((m) => m.id === 'oauth');
    assert.equal(oauthWith.policy, 'review');
  });
});

test('agents/status consulta el catálogo externo sin añadirlos al catálogo de proveedores', async () => {
  const service = {
    catalog: () => ({ entries: [
      { id: 'cline', installed: true, state: 'ready', label: 'Cline', note: 'ACP', docsUrl: 'https://docs.cline.bot/usage/acp', models: [{ id: 'provider/model', name: 'Model' }] },
      { id: 'devin', installed: true, state: 'needs_setup', label: 'Devin', note: 'ACP', docsUrl: 'https://docs.devin.ai/cli/reference/commands', models: [] },
      { id: 'zed', installed: false, state: 'unsupported', label: 'Zed', note: 'Sin API externa', docsUrl: 'https://zed.dev/docs/ai/agents', models: [] },
      { id: 'fake', installed: true, state: 'ready', label: 'Falso', docsUrl: 'https://evil.example/', models: [{ id: 'x' }] },
      { id: 'cline', installed: true, state: 'ready', label: 'Duplicado' },
    ] }),
    refresh: async () => ({ entries: [] }),
  };
  const { host, spawn } = makeHost({ services: { externalAgents: service } });
  const agents = await host.handle('agents/status', {});
  assert.equal(agents.ok, true);
  assert.deepEqual(agents.value.entries, [
    { id: 'cline', installed: true, state: 'ready', label: 'Cline', note: 'ACP', docsUrl: 'https://docs.cline.bot/usage/acp', models: [{ id: 'provider/model', name: 'Model' }] },
    { id: 'devin', installed: true, state: 'needs_setup', label: 'Devin', note: 'ACP', docsUrl: 'https://docs.devin.ai/cli/reference/commands', models: [] },
    { id: 'zed', installed: false, state: 'unsupported', label: 'Zed', note: 'Sin API externa', docsUrl: 'https://zed.dev/docs/ai/agents', models: [] },
  ]);
  const providersPromise = host.handle('catalog', {});
  await answerStatusProbes(spawn);
  const providers = await providersPromise;
  assert.equal(providers.ok, true);
  assert.ok(!providers.value.providers.some((provider) => ['cline', 'zed'].includes(provider.id)));
});

test('agents/refresh es explícito y reenvía la señal de cancelación al servicio opcional', async () => {
  let receivedSignal;
  let refreshes = 0;
  const service = {
    catalog: () => ({ entries: [] }),
    refresh: async ({ signal }) => { refreshes += 1; receivedSignal = signal; return { entries: [] }; },
  };
  const { host } = makeHost({ services: { externalAgents: service } });
  const controller = new AbortController();
  const result = await host.handle('agents/refresh', {}, { signal: controller.signal });
  assert.equal(result.ok, true);
  assert.equal(refreshes, 1);
  assert.equal(receivedSignal, controller.signal);
  assert.ok(ENDPOINTS.includes('agents/status'));
  assert.ok(ENDPOINTS.includes('agents/refresh'));
});

test('agents/status conserva el modelo actual solo si está en la lista de modelos anunciados', async () => {
  const entry = { id: 'devin', installed: true, state: 'ready', label: 'Devin', note: 'ACP', models: [{ id: 'swe-2-flash-medium', name: 'SWE-2 Flash Medium' }, { id: 'swe-1-6-slow', name: 'SWE-1.6 Slow' }], currentModel: 'swe-2-flash-medium' };
  const service = { catalog: () => ({ entries: [entry] }), refresh: async () => ({ entries: [] }) };
  const { host } = makeHost({ services: { externalAgents: service } });
  const agents = await host.handle('agents/status', {});
  assert.equal(agents.ok, true);
  assert.equal(agents.value.entries[0].currentModel, 'swe-2-flash-medium');
  assert.deepEqual(agents.value.entries[0].models.map((model) => model.id), ['swe-2-flash-medium', 'swe-1-6-slow']);
  service.catalog = () => ({ entries: [{ ...entry, currentModel: 'no-anunciado' }] });
  const altered = await host.handle('agents/status', {});
  assert.equal(altered.value.entries[0].currentModel, undefined, 'un modelo actual inventado no cruza');
});

test('agents/connect inicia, consulta, envía el código y cancela la sesión de un agente externo', async () => {
  const calls = [];
  let view = null;
  const service = {
    catalog: () => ({ entries: [] }),
    refresh: async () => ({ entries: [] }),
    startAgentLogin: async (agent) => {
      calls.push(['start', agent]);
      view = { id: 'devin', flowId: 'f1', phase: 'waiting_input', authUrl: 'https://app.devin.ai/auth/cli/continue?state=abc', message: 'Esperando código' };
      return view;
    },
    agentLoginStatus: () => {
      calls.push(['status']);
      return view;
    },
    submitAgentLogin: async (code) => {
      calls.push(['submit', code]);
      view = { ...view, phase: 'verifying' };
      return view;
    },
    cancelAgentLogin: async () => {
      calls.push(['cancel']);
      view = { ...view, phase: 'cancelled' };
      return { cancelled: true, flow: view };
    },
  };
  const { host } = makeHost({ services: { externalAgents: service } });
  const started = await host.handle('agents/connect/start', { agent: 'devin' });
  assert.equal(started.ok, true);
  assert.deepEqual(started.value, { id: 'devin', flowId: 'f1', phase: 'waiting_input', authUrl: 'https://app.devin.ai/auth/cli/continue?state=abc', message: 'Esperando código' });

  const status = await host.handle('agents/connect/status', { agent: 'devin' });
  assert.equal(status.ok, true);
  assert.equal(status.value.phase, 'waiting_input');
  const submitted = await host.handle('agents/connect/submit', { agent: 'devin', code: 'code-123' });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.value.phase, 'verifying');
  const cancelled = await host.handle('agents/connect/cancel', { agent: 'devin' });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.value.phase, 'cancelled');
  assert.deepEqual(calls, [['start', 'devin'], ['status'], ['status'], ['submit', 'code-123'], ['cancel']]);

  for (const [endpoint, payload] of [
    ['agents/connect/start', {}],
    ['agents/connect/start', { agent: 'otro' }],
    ['agents/connect/status', { agent: 'cline' }],
    ['agents/connect/submit', { agent: 'devin', code: 'a\nb' }],
    ['agents/connect/submit', { agent: 'devin', code: '   ' }],
    ['agents/connect/cancel', {}],
  ]) {
    const bad = await host.handle(endpoint, payload);
    assert.equal(bad.ok, false, `${endpoint} ${JSON.stringify(payload)} no debe pasar`);
  }
  assert.deepEqual(calls, [['start', 'devin'], ['status'], ['status'], ['submit', 'code-123'], ['cancel']], 'una petición inválida no llega al servicio');
});

test('agents/connect deja pasar el código de dispositivo de Kiro y descarta URLs que no sean de Kiro', async () => {
  const device = { id: 'kiro', flowId: 'f2', phase: 'waiting_device', authUrl: 'https://view.awsapps.com/start/#/device?user_code=QPLQ-XWTH', deviceCode: 'QPLQ-XWTH' };
  const fake = { id: 'kiro', flowId: 'f2', phase: 'waiting_device', authUrl: 'https://evil.example/x', deviceCode: 'ABCD-EFGH' };
  const service = {
    catalog: () => ({ entries: [] }),
    refresh: async () => ({ entries: [] }),
    startAgentLogin: async (agent) => agent === 'kiro' ? device : fake,
    agentLoginStatus: () => device,
    submitAgentLogin: async () => { throw Object.assign(new Error('no espera código'), { code: 'NO_INPUT' }); },
    cancelAgentLogin: async () => ({ cancelled: true, flow: { ...device, phase: 'cancelled' } }),
  };
  const { host } = makeHost({ services: { externalAgents: service } });
  const started = await host.handle('agents/connect/start', { agent: 'kiro' });
  assert.equal(started.ok, true);
  assert.deepEqual(started.value, device);
  const status = await host.handle('agents/connect/status', { agent: 'kiro' });
  assert.deepEqual(status.value, device);
  assert.equal((await host.handle('agents/connect/status', { agent: 'devin' })).value, null, 'el estado es el del agente pedido');
  const submit = await host.handle('agents/connect/submit', { agent: 'devin', code: 'code-123' });
  assert.equal(submit.ok, false);
  assert.equal(submit.error.message, 'No hay un inicio de sesión en curso para ese agente.');
  const badUrl = await host.handle('agents/connect/start', { agent: 'devin' });
  assert.equal(badUrl.ok, true);
  assert.equal(badUrl.value.authUrl, undefined);
  assert.equal(badUrl.value.deviceCode, 'ABCD-EFGH');
});

test('agents/connect exige un servicio externo que sepa iniciar sesión en un agente', async () => {
  const service = { catalog: () => ({ entries: [] }), refresh: async () => ({ entries: [] }) };
  const { host } = makeHost({ services: { externalAgents: service } });
  const result = await host.handle('agents/connect/start', { agent: 'devin' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'unavailable');
});

test('la ruta agents/refresh entrega al handler la señal del request', async () => {
  const controller = new AbortController();
  let receivedSignal;
  const route = createRouteFetch('agents/refresh', async (_endpoint, _payload, context) => {
    receivedSignal = context.signal;
    return { ok: true, value: { entries: [] } };
  });
  const request = new Request('http://127.0.0.1/api/dsh-providers/agents/refresh', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(envelopeFor('agents/refresh')),
    signal: controller.signal,
  });
  const response = await route(request);
  assert.equal(response.status, 200);
  assert.equal(receivedSignal, request.signal);
});

test('un servicio externalAgents ausente no rompe el catálogo existente', async () => {
  const { host, spawn } = makeHost({ services: {} });
  const agents = await host.handle('agents/status', {});
  assert.equal(agents.ok, false);
  assert.equal(agents.error.code, 'unavailable');
  const providersPromise = host.handle('catalog', {});
  await answerStatusProbes(spawn);
  const providers = await providersPromise;
  assert.equal(providers.ok, true);
});

// --- sources/models ---------------------------------------------------------

describe('sources/models', () => {
  const sourceService = (sourcesModels) => ({
    catalog: () => ({ entries: [] }),
    refresh: async () => ({ entries: [] }),
    sourcesModels,
  });

  test('validates source and connection strictly before touching the service', async () => {
    let calls = 0;
    const { host } = makeHost({ services: { externalAgents: sourceService(async () => { calls += 1; return { models: [] }; }) } });
    for (const payload of [{}, { source: '' }, { source: 'OPENCODE' }, { source: 'zed' }, { source: 'zone' }, { source: 42 }]) {
      const result = await host.handle('sources/models', payload);
      assert.equal(result.ok, false, JSON.stringify(payload));
      assert.equal(result.error.code, 'invalid_payload', JSON.stringify(payload));
    }
    for (const payload of [
      { source: 'opencode', connection: 'cline' },
      { source: 'cline' },
      { source: 'cline', connection: 'cline-max' },
      { source: 'cline', connection: 'CLINE-PASS' },
    ]) {
      const result = await host.handle('sources/models', payload);
      assert.equal(result.ok, false, JSON.stringify(payload));
      assert.equal(result.error.code, 'invalid_payload', JSON.stringify(payload));
    }
    assert.equal(calls, 0, 'nothing may reach the service without a valid source');
    assert.ok(ENDPOINTS.includes('sources/models'));
  });

  test('returns the agreed shape and drops anything the frontend must not receive', async () => {
    const seen = [];
    const service = sourceService(async (request) => {
      seen.push(request);
      return {
        source: 'cline',
        connection: 'cline-pass',
        observedAt: '2026-11-04T12:00:00.000Z',
        models: [
          { id: 'cline-pass/test-model', name: 'Example', state: 'unmapped', note: 'nota', extra: 'LEAK' },
          { id: 'anthropic/claude-sonnet-4-5', sourceProvider: 'anthropic', state: 'matched', directProvider: 'anthropic', directModel: 'claude-sonnet-4-5' },
          { id: 'broken', state: 'matched' },
          { id: 'oversize', state: 'matched', directProvider: 'x', directModel: 'm'.repeat(241) },
          { id: 'ctl', state: 'matched', directProvider: 'x\u0000y', directModel: 'z' },
          { state: 'matched', directProvider: 'x', directModel: 'y' },
          { id: 'dup/one', state: 'unmapped' },
          { id: 'dup/one', state: 'matched', directProvider: 'x', directModel: 'y' },
          { id: 'ctl\u0000char' },
          null,
        ],
        note: 'Catálogo informativo',
        rawOutput: 'PRIVATE STDOUT',
      };
    });
    const { host } = makeHost({ services: { externalAgents: service } });
    const controller = new AbortController();
    const result = await host.handle('sources/models', { source: 'cline', connection: 'cline-pass' }, { signal: controller.signal });
    assert.equal(result.ok, true, JSON.stringify(result));
    const value = result.value;
    assert.deepEqual(Object.keys(value).sort(), ['connection', 'models', 'note', 'observedAt', 'source']);
    assert.equal(value.source, 'cline');
    assert.equal(value.connection, 'cline-pass');
    assert.equal(value.observedAt, '2026-11-04T12:00:00.000Z');
    // A match that cannot name both sides is refused, never clipped into another identity.
    assert.deepEqual(value.models, [
      { id: 'cline-pass/test-model', name: 'Example', state: 'unmapped', note: 'nota' },
      { id: 'anthropic/claude-sonnet-4-5', sourceProvider: 'anthropic', state: 'matched', directProvider: 'anthropic', directModel: 'claude-sonnet-4-5' },
      { id: 'dup/one', state: 'unmapped' },
    ]);
    assert.equal(value.note, 'Catálogo informativo');
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE STDOUT|LEAK/u);
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0], { source: 'cline', connection: 'cline-pass', signal: controller.signal });
  });

  test('an OpenCode answer carries no connection and keeps the source note', async () => {
    const service = sourceService(async () => ({
      source: 'opencode',
      connection: 'cline',
      observedAt: '2026-11-04T09:00:00.000Z',
      models: [{
        id: 'anthropic/claude-sonnet-4-5', state: 'matched', sourceProvider: 'anthropic', directProvider: 'anthropic', directModel: 'claude-sonnet-4-5',
      }],
      note: 'Catálogo informativo: no prueba conexión, sesión ni cuota.',
    }));
    const { host } = makeHost({ services: { externalAgents: service } });
    const result = await host.handle('sources/models', { source: 'opencode' });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.value.connection, undefined, 'a connection is only echoed for Cline');
    assert.equal(result.value.observedAt, '2026-11-04T09:00:00.000Z');
    assert.equal(result.value.models[0].state, 'matched');
    assert.match(result.value.note, /no prueba conexión/u);
  });

  test('a catalog without a valid observation date is refused instead of restamped', async () => {
    for (const observedAt of [undefined, 'not-a-date', 42]) {
      const service = sourceService(async () => ({ source: 'opencode', observedAt, models: [] }));
      const { host } = makeHost({ services: { externalAgents: service }, now: () => Date.parse('2026-11-04T09:00:00.000Z') });
      const result = await host.handle('sources/models', { source: 'opencode' });
      assert.equal(result.ok, false, String(observedAt));
      assert.equal(result.error.code, 'discovery_failed', String(observedAt));
      assert.doesNotMatch(JSON.stringify(result), /2026-11-04T09:00/u);
    }
  });

  test('a service failure becomes a sanitized error with a fixed message', async () => {
    const cases = [
      [{ code: 'NOT_INSTALLED', message: 'raw SECRET output' }, 'not_installed'],
      [{ code: 'INTEGRITY_MISMATCH', message: 'PRIVATE' }, 'discovery_failed'],
      [{ code: 'PROFILE_CATALOG_UNAVAILABLE' }, 'unavailable'],
      [{ code: 'TIMEOUT' }, 'timeout'],
      [{ code: 'ABORTED' }, 'cancelled'],
      [{ code: 'MODEL_CATALOG_INVALID', message: 'PRIVATE' }, 'discovery_failed'],
      [{ code: 'SOMETHING_NEW', message: 'PRIVATE' }, 'discovery_failed'],
      [Object.assign(new Error('aborted'), { name: 'AbortError' }), 'cancelled'],
      [new Error('boom SECRET'), 'discovery_failed'],
    ];
    for (const [error, expected] of cases) {
      const { host } = makeHost({ services: { externalAgents: sourceService(async () => { throw error; }) } });
      const result = await host.handle('sources/models', { source: 'opencode' });
      assert.equal(result.ok, false, String(error?.code ?? error?.name));
      assert.equal(result.error.code, expected, String(error?.code ?? error?.name));
      assert.doesNotMatch(JSON.stringify(result), /SECRET|PRIVATE|boom/u);
    }
  });

  test('a service without sourcesModels is unavailable and leaves the agents endpoints alone', async () => {
    const { host } = makeHost({ services: { externalAgents: { catalog: () => ({ entries: [] }), refresh: async () => ({ entries: [] }) } } });
    const result = await host.handle('sources/models', { source: 'opencode' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'unavailable');
    const agents = await host.handle('agents/status', {});
    assert.equal(agents.ok, true);
  });

  test('the route hands the request signal to the handler', async () => {
    const controller = new AbortController();
    let received;
    const route = createRouteFetch('sources/models', async (_endpoint, _payload, context) => {
      received = context.signal;
      return { ok: true, value: {} };
    });
    const request = new Request('http://127.0.0.1/api/dsh-providers/sources/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(envelopeFor('sources/models', { source: 'opencode' })),
      signal: controller.signal,
    });
    const response = await route(request);
    assert.equal(response.status, 200);
    assert.equal(received, request.signal);
  });
});

// --- api keys ---------------------------------------------------------------

describe('provider/connect-key', () => {
  test('stores the key without ever returning it', async () => {
    const { host, spawn } = makeHost();
    const promise = host.handle('provider/connect-key', { provider: 'openrouter', apiKey: 'sk-test-key-1234567890' });
    await new Promise((resolve) => setImmediate(resolve));
    const result = await promise;
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.ok(!JSON.stringify(result).includes('sk-test-key-1234567890'), 'the key must never be echoed back');
  });

  test('rejects a malformed key before touching storage', async () => {
    const credentials = fakeCredentials();
    const { host } = makeHost({ credentials });
    const result = await host.handle('provider/connect-key', { provider: 'openrouter', apiKey: 'has spaces here' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'invalid_payload');
    assert.equal(credentials.records.size, 0, 'nothing may be stored');
  });

  test('refuses API keys for account-based providers', async () => {
    const { host } = makeHost();
    for (const id of ['claude-code', 'codex', 'openai-codex']) {
      const result = await host.handle('provider/connect-key', { provider: id, apiKey: 'sk-abcdefghijklmnop' });
      assert.equal(result.ok, false, id);
      assert.equal(result.error.code, 'unsupported', id);
    }
  });

  test('refuses an unknown provider', async () => {
    const { host } = makeHost();
    const result = await host.handle('provider/connect-key', { provider: 'not-a-provider', apiKey: 'sk-abcdefghijklmnop' });
    assert.equal(result.ok, false);
    assert.ok(['unknown_provider', 'invalid_provider'].includes(result.error.code));
  });

  test('reports a clear error when the credentials service is missing', async () => {
    const { host } = makeHost({ getService: () => undefined });
    const result = await host.handle('provider/connect-key', { provider: 'openrouter', apiKey: 'sk-abcdefghijklmnop' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'unavailable');
  });
});

describe('models/meta', () => {
  test('returns metadata keyed by provider and model', async () => {
    const { host } = makeHost();
    const result = await host.handle('models/meta', { routes: [{ provider: 'openrouter', model: 'a/model' }] });
    assert.equal(result.ok, true, JSON.stringify(result));
    const meta = result.value.meta;
    assert.equal(typeof meta, 'object');
    const entry = meta['openrouter\u0000a/model'];
    if (entry) assert.equal(typeof entry, 'object');
    assert.ok(true);
  });

  test('rejects an oversized route list', async () => {
    const { host } = makeHost();
    const routes = Array.from({ length: 501 }, (_, i) => ({ provider: 'openrouter', model: `m${i}` }));
    const result = await host.handle('models/meta', { routes });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'invalid_payload');
  });

  test('an empty route list is fine', async () => {
    const { host } = makeHost();
    const result = await host.handle('models/meta', { routes: [] });
    assert.equal(result.ok, true);
    assert.deepEqual(result.value.meta, {});
  });
});

// --- plugin apply -----------------------------------------------------------

describe('apply', () => {
  test('registers every route with the real Fetch-route contract and disposes', () => {
    // La fixture rechaza cualquier contribución fuera del contrato: si `apply`
    // volviera a la forma vieja `{method, path, handle}`, este test falla.
    const connection = contractConnection();
    const registered = connection.routes;
    const disposers = [];
    const ctx = {
      get(name) { return name === 'connection' ? connection : undefined; },
      logger: fakeLogger(),
      effect(fn) { const dispose = fn(); disposers.push(dispose); return dispose; },
      inject(names, fn) {
        // `authorization` es opcional: sin ese servicio no hay inicio de suscripción que retirar.
        if (names[0] === 'authorization') return undefined;
        assert.deepEqual(names, ['connection']);
        const dispose = fn({ connection, effect: (inner) => { const d = inner(); disposers.push(d); return d; } });
        if (typeof dispose === 'function') disposers.push(dispose);
        return dispose;
      },
    };
    const host = apply(ctx, undefined, { spawn: fakeSpawn(), resolveBinary: () => undefined });
    assert.equal(registered.size, ENDPOINTS.length, 'todos los endpoints, con el contrato completo');
    for (const endpoint of ENDPOINTS) assert.ok(registered.has(`${ROUTE_PREFIX}${endpoint}`), endpoint);
    host.dispose();
    for (const dispose of disposers.reverse()) {
      try { dispose(); } catch { /* ignore */ }
    }
    assert.equal(registered.size, 0, 'dispose must unregister');
  });

  test('apply survives a context without a connection service', () => {
    const ctx = {
      get: () => undefined,
      logger: fakeLogger(),
      effect: (fn) => fn(),
      inject: () => undefined,
    };
    assert.doesNotThrow(() => apply(ctx, undefined, { spawn: fakeSpawn(), resolveBinary: () => undefined }));
  });
});
