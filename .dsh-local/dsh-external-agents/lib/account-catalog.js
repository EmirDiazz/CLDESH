// Explicit provider discovery through the official CLI, with no prompt or credential-file access.
import { spawn as nodeSpawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { cachedSha256File, loadCline, probeEnv } from './index.js';
import { stopChild, parseJsonLine, spawnProblem, startFailureMessage, waitForClose } from './child-io.js';

const PIN = JSON.parse(readFileSync(new URL('../cline.json', import.meta.url), 'utf8'));
export const ACCOUNT_PROVIDERS = Object.freeze(['cline', 'cline-pass']);
const MAX_OUTPUT = 2 * 1024 * 1024;
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 240 && !/[\x00-\x1f\x7f]/u.test(value);
// Fixed Spanish text per code; the code stays in the message so logs and tests can match it.
const MESSAGES = Object.freeze({
  PROVIDER_REQUIRED: 'Indica la conexión de Cline: «cline» o «cline-pass».',
  PROVIDER_NOT_ADVERTISED: 'Cline no ofrece esta conexión en esta instalación.',
  PROVIDER_MISMATCH: 'Cline devolvió el catálogo de otra conexión.',
  MODEL_REQUIRED: 'Indica un identificador de modelo de Cline válido.',
  MODEL_CATALOG_INVALID: 'El catálogo de modelos de Cline no es válido.',
  MODEL_MISMATCH: 'Cline no coincide con el modelo que declara su catálogo.',
  NOT_INSTALLED: 'Cline CLI no está instalado; usa scripts/install-cline.ps1.',
  INTEGRITY_UNAVAILABLE: 'No se pudo verificar la integridad del binario de Cline.',
  INTEGRITY_MISMATCH: 'La integridad del binario de Cline no coincide con la versión fijada.',
  TEMP_OUTSIDE_ROOT: 'No se pudo preparar un directorio temporal seguro.',
  START_FAILED: 'No se pudo iniciar Cline.',
  CLOSED: 'Cline cerró la conexión antes de responder.',
  TRANSPORT_FAILED: 'No se pudo hablar con Cline por su entrada o salida.',
  OUTPUT_LIMIT: 'La salida de Cline superó el límite permitido.',
  PROTOCOL_INVALID: 'Cline respondió algo que no es el protocolo ACP esperado.',
  AUTH_REQUIRED: 'Cline requiere iniciar sesión antes de enumerar sus modelos.',
  REQUEST_FAILED: 'Cline rechazó la consulta del catálogo.',
  ABORTED: 'Se canceló la consulta a Cline.',
  TIMEOUT: 'Cline no respondió a tiempo.',
  TEARDOWN_INCOMPLETE: 'El proceso de Cline no terminó a tiempo.',
});
/** Códigos que puede dar este módulo; los scripts los informan tal cual en vez de «DISCOVERY_FAILED». */
export const ACCOUNT_ERROR_CODES = Object.freeze(Object.keys(MESSAGES));
const failure = (code, message = MESSAGES[code] ?? 'Cline falló.') => Object.assign(new Error(`${message} (${code})`), { code });
const startFailure = error => Object.assign(failure('START_FAILED', startFailureMessage('Cline', error)), { blocked: spawnProblem(error).blocked });

export function assertAccountProvider(provider) {
  if (!ACCOUNT_PROVIDERS.includes(provider)) throw failure('PROVIDER_REQUIRED');
  return provider;
}

export function assertAuthMethod(initialized, provider) {
  assertAccountProvider(provider);
  if (initialized?.protocolVersion !== 1 || !Array.isArray(initialized.authMethods) || initialized.authMethods.filter(method => method?.id === provider).length !== 1) throw failure('PROVIDER_NOT_ADVERTISED');
}

/** Match the provider by option ID, never by category (provider and model share that category). */
export function readAccountSession(session, provider, model) {
  assertAccountProvider(provider);
  const options = Array.isArray(session?.configOptions) ? session.configOptions : [];
  const providers = options.filter(option => option?.id === 'provider');
  if (providers.length !== 1 || providers[0].currentValue !== provider) throw failure('PROVIDER_MISMATCH');
  const seen = new Set();
  const models = [];
  const advertised = session?.models?.availableModels;
  if (!Array.isArray(advertised) || advertised.length > 5000) throw failure('MODEL_CATALOG_INVALID');
  for (const item of advertised) {
    if (!validId(item?.modelId) || seen.has(item.modelId)) throw failure('MODEL_CATALOG_INVALID');
    seen.add(item.modelId);
    models.push({ id: item.modelId, name: typeof item.name === 'string' ? item.name.replace(/[\x00-\x1f\x7f]/gu, '').slice(0, 160) : item.modelId });
  }
  const currentModelId = session?.models?.currentModelId;
  if (!validId(currentModelId) || !seen.has(currentModelId)) throw failure('MODEL_MISMATCH');
  if (model !== undefined && (!validId(model) || model !== currentModelId)) throw failure('MODEL_MISMATCH');
  const modelOptions = options.filter(option => option?.id === 'model');
  if (modelOptions.length > 1 || (modelOptions.length === 1 && modelOptions[0].currentValue !== currentModelId)) throw failure('MODEL_MISMATCH');
  return { provider, currentModelId, models, state: 'catalogued', usableModelVerified: false, subscriptionVerified: false };
}

export async function verifiedCline({ root, signal, hash = cachedSha256File } = {}) {
  signal?.throwIfAborted();
  const installed = loadCline(root === undefined ? {} : { root });
  if (!installed) throw failure('NOT_INSTALLED');
  let actualHash;
  try { actualHash = await hash(installed.command, signal); }
  catch { signal?.throwIfAborted(); throw failure('INTEGRITY_UNAVAILABLE'); }
  signal?.throwIfAborted();
  if (actualHash !== PIN.binarySha256) throw failure('INTEGRITY_MISMATCH');
  return installed.command;
}

/** Shared bounded transport for initialize/new-session, never a model task. */
export async function withAccountConnection({ provider, model, signal, root, timeoutMs = 20000, spawn = nodeSpawn, env: baseEnv = process.env, hash, makeTemp = mkdtemp, removeTemp = rm }, action) {
  assertAccountProvider(provider);
  if (model !== undefined && !validId(model)) throw failure('MODEL_REQUIRED');
  const command = await verifiedCline({ root, signal, hash });
  const cwd = await makeTemp(join(tmpdir(), 'dsh-cline-account-'));
  if (dirname(resolve(cwd)) !== resolve(tmpdir()) || !basename(cwd).startsWith('dsh-cline-account-')) throw failure('TEMP_OUTSIDE_ROOT');
  let child;
  let closed = false;
  let spawnFailed = false;
  let abort;
  let deadline;
  const pending = new Map();
  const failAll = error => { for (const item of pending.values()) item.reject(error); pending.clear(); };
  let sequence = 0;
  let fatal;
  const abortRun = new Promise((_, reject) => { fatal = error => { failAll(error); reject(error); }; });
  abortRun.catch(() => {});
  try {
    signal?.throwIfAborted();
    const env = { ...probeEnv(baseEnv), CLINE_PROVIDER: provider, ...(model === undefined ? {} : { CLINE_MODEL: model }) };
    try { child = spawn(command, ['--acp', '--auto-approve', 'false'], { cwd, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (error) { throw startFailure(error); }
    let buffer = '';
    let bytes = 0;
    let stderrBytes = 0;
    child.on('error', error => { spawnFailed = true; fatal(startFailure(error)); });
    child.on('close', () => { closed = true; fatal(failure('CLOSED')); });
    child.stdin.on('error', () => fatal(failure('TRANSPORT_FAILED')));
    child.stdout.on('error', () => fatal(failure('TRANSPORT_FAILED')));
    child.stderr.on('error', () => fatal(failure('TRANSPORT_FAILED')));
    child.stderr.on('data', chunk => { stderrBytes += Buffer.byteLength(chunk); if (stderrBytes > MAX_OUTPUT) fatal(failure('OUTPUT_LIMIT')); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_OUTPUT) { fatal(failure('OUTPUT_LIMIT')); return; }
      buffer += chunk;
      for (let end; (end = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        const parsed = parseJsonLine(line);
        if (parsed.skip) continue;
        if (parsed.invalid) { fatal(failure('PROTOCOL_INVALID')); return; }
        const { message } = parsed;
        if (message?.jsonrpc !== '2.0') { fatal(failure('PROTOCOL_INVALID')); return; }
        if (typeof message.method === 'string') {
          if (message.id !== undefined) {
            try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unavailable during discovery' } }) + '\n'); }
            catch { fatal(failure('TRANSPORT_FAILED')); return; }
          }
          continue;
        }
        const request = pending.get(message.id);
        if (!request) { fatal(failure('PROTOCOL_INVALID')); return; }
        pending.delete(message.id);
        if (message.error) request.reject(failure(message.error.code === -32000 ? 'AUTH_REQUIRED' : 'REQUEST_FAILED'));
        else if (!message.result || typeof message.result !== 'object') request.reject(failure('PROTOCOL_INVALID'));
        else request.resolve(message.result);
      }
    });
    const request = (method, params) => new Promise((resolveRequest, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve: resolveRequest, reject });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
    abort = () => fatal(failure('ABORTED'));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    deadline = setTimeout(() => fatal(failure('TIMEOUT')), Math.min(20000, Math.max(1, timeoutMs)));
    return await Promise.race([action({ request, cwd }), abortRun]);
  } finally {
    clearTimeout(deadline);
    if (abort) signal?.removeEventListener('abort', abort);
    failAll(failure('CLOSED'));
    let incomplete = false;
    // A child that failed to spawn never ran, so there is nothing to wait for.
    if (child && !closed && !spawnFailed) {
      await stopChild(child, { isClosed: () => closed });
      incomplete = !(await waitForClose(child, 2000, () => closed));
    }
    // Always remove the temporary workspace; a busy Windows handle must not mask the real outcome.
    await removeTemp(cwd, { recursive: true, force: true }).catch(() => {});
    if (incomplete) throw failure('TEARDOWN_INCOMPLETE');
  }
}

export async function discoverAccountModels(options) {
  return withAccountConnection(options, async ({ request, cwd }) => {
    const initialized = await request('initialize', { protocolVersion: 1, clientCapabilities: {} });
    assertAuthMethod(initialized, options.provider);
    const session = await request('session/new', { cwd, mcpServers: [] });
    return readAccountSession(session, options.provider, options.model);
  });
}
