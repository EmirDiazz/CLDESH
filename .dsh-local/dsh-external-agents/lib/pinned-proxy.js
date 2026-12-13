// A narrow ACP relay: a prompt cannot cross until the exact provider/model is verified.
import { spawn as nodeSpawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { assertAccountProvider, assertAuthMethod, readAccountSession, verifiedCline } from './account-catalog.js';
import { probeEnv } from './index.js';
import { killTree, parseJsonLine, redactText, startFailureMessage } from './child-io.js';

const MAX_LINE = 2 * 1024 * 1024;
const idValid = id => (typeof id === 'string' && id.length > 0 && id.length <= 200) || (typeof id === 'number' && Number.isSafeInteger(id));
const refusal = id => ({ jsonrpc: '2.0', id, error: { code: -32001, message: 'Cline exact provider/model verification refused this operation.' } });

export function createPinnedGate(provider, model) {
  assertAccountProvider(provider);
  if (typeof model !== 'string' || !model || model.length > 240 || /[\x00-\x1f\x7f]/u.test(model)) throw new Error('Exact Cline model required');
  let initialized = false;
  let created = false;
  let sessionId;
  let invalid = false;
  const pending = new Map();
  const deny = message => ({ toParent: idValid(message?.id) ? refusal(message.id) : undefined });
  return {
    parent(message) {
      if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return deny(message);
      const method = message.method;
      if (method === 'session/cancel' && message.id === undefined && message.params?.sessionId === sessionId && sessionId) return { toChild: message };
      if (!idValid(message.id) || pending.has(message.id) || invalid) return deny(message);
      if (method === 'initialize' && !initialized && pending.size === 0 && !created) {
        pending.set(message.id, method);
        return { toChild: { jsonrpc: '2.0', id: message.id, method, params: { protocolVersion: 1, clientCapabilities: {} } } };
      }
      if (method === 'session/new' && initialized && !created && pending.size === 0 && Array.isArray(message.params?.mcpServers) && message.params.mcpServers.length === 0) {
        if (typeof message.params?.cwd !== 'string' || message.params.cwd !== process.cwd()) return deny(message);
        pending.set(message.id, method);
        created = true;
        return { toChild: message };
      }
      if (method === 'session/prompt' && initialized && sessionId && message.params?.sessionId === sessionId && pending.size === 0 && Array.isArray(message.params.prompt)) {
        pending.set(message.id, method);
        return { toChild: message };
      }
      return deny(message);
    },
    child(message) {
      if (!message || message.jsonrpc !== '2.0') return { fatal: true };
      if (typeof message.method === 'string') {
        if (idValid(message.id)) {
          // No file/terminal/permission request is approved by this relay.
          return { toChild: message.method === 'session/request_permission'
            ? { jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'cancelled' } } }
            : { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unavailable' } } };
        }
        if (message.method !== 'session/update' || message.params?.sessionId !== sessionId || !sessionId || invalid) return {};
        const update = message.params?.update;
        // Provider/model/config changes may also change billing. They need a new verified run.
        if (!update || /config|model|organization/u.test(String(update.sessionUpdate))) {
          invalid = true;
          return { fatal: true };
        }
        return { toParent: message };
      }
      if (!idValid(message.id) || !pending.has(message.id)) return { fatal: true };
      const method = pending.get(message.id);
      pending.delete(message.id);
      if (message.error || !message.result || typeof message.result !== 'object') { invalid = true; return { toParent: refusal(message.id) }; }
      try {
        if (method === 'initialize') {
          assertAuthMethod(message.result, provider);
          initialized = true;
          return { toParent: { jsonrpc: '2.0', id: message.id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [{ id: provider, name: provider === 'cline-pass' ? 'ClinePass' : 'Cline' }] } } };
        }
        if (method === 'session/new') {
          readAccountSession(message.result, provider, model);
          const value = message.result.sessionId;
          if (typeof value !== 'string' || !value || value.length > 240) throw new Error('Invalid session');
          const approvals = (message.result.configOptions || []).filter(option => /auto.?approve/iu.test(option.id || ''));
          if (approvals.some(option => !['false', false].includes(option.currentValue))) throw new Error('Auto approval refused');
          sessionId = value;
          return { toParent: { jsonrpc: '2.0', id: message.id, result: { sessionId } } };
        }
        const stops = ['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled'];
        if (!stops.includes(message.result.stopReason)) throw new Error('Unknown stop');
        return { toParent: { jsonrpc: '2.0', id: message.id, result: { stopReason: message.result.stopReason } } };
      } catch { invalid = true; return { toParent: refusal(message.id) }; }
    },
  };
}

export function readNdjson(stream, receive, fail, limit = MAX_LINE) {
  let buffered = '';
  let failed = false;
  stream.setEncoding('utf8');
  stream.on('error', () => { if (!failed) { failed = true; fail(); } });
  stream.on('data', chunk => {
    if (failed) return;
    buffered += chunk;
    if (Buffer.byteLength(buffered) > limit) { failed = true; fail(); return; }
    for (let end; (end = buffered.indexOf('\n')) >= 0;) {
      const line = buffered.slice(0, end); buffered = buffered.slice(end + 1);
      const parsed = parseJsonLine(line);
      if (parsed.skip) continue;
      if (parsed.invalid) { failed = true; fail(); return; }
      receive(parsed.message);
      if (failed) return;
    }
  });
  stream.on('end', () => { if (!failed && buffered.trim()) { failed = true; fail(); } });
}

const pinnedStartFailure = error => Object.assign(new Error(startFailureMessage('Cline', error)), { code: 'START_FAILED' });

export async function runPinnedProxy({ provider, model, input = process.stdin, output = process.stdout, spawn = nodeSpawn, root, hash } = {}) {
  const gate = createPinnedGate(provider, model);
  const command = await verifiedCline({ root, hash });
  let child;
  try {
    child = spawn(command, ['--acp', '--auto-approve', 'false'], { cwd: process.cwd(), env: { ...probeEnv(), CLINE_PROVIDER: provider, CLINE_MODEL: model }, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (error) {
    throw pinnedStartFailure(error);
  }
  let closed = false;
  let stopping = false;
  let bad = false;
  let bytes = 0;
  let timer;
  let teardownTimer;
  const { promise: done, resolve: resolveDone } = Promise.withResolvers();
  const stop = failed => {
    bad ||= failed;
    // Si el hijo ya cerró, un nuevo plazo de 1 s terminaría llamando a `killTree` sobre un pid
    // cerrado (que el sistema pudo reutilizar).
    if (stopping || closed) return;
    stopping = true;
    input.pause();
    try { child.stdin.end(); } catch { /* terminate below */ }
    timer = setTimeout(() => {
      killTree(child).catch(() => { /* close proof below */ });
      teardownTimer = setTimeout(() => { bad = true; resolveDone(); }, 2000);
    }, 1000);
  };
  const write = (stream, value) => {
    if (!value || stopping) return;
    // `write() === false` es contrapresión normal (Node encola), no un fallo: con el
    // `highWaterMark` de 16 KB, un `session/prompt` grande mataba una ejecución sana.
    try { stream.write(JSON.stringify(value) + '\n'); } catch { stop(true); }
  };
  const deliver = decision => {
    if (decision.toParent) write(output, decision.toParent);
    if (decision.toChild) write(child.stdin, decision.toChild);
    if (decision.fatal) stop(true);
  };
  const abort = () => stop(false);
  process.once('SIGTERM', abort);
  process.once('SIGINT', abort);
  output.on('error', abort);
  child.stdin.on('error', () => stop(true));
  let startError;
  child.on('error', error => { closed = true; bad = true; startError = pinnedStartFailure(error); input.pause(); resolveDone(); });
  child.once('close', code => { closed = true; input.pause(); clearTimeout(timer); clearTimeout(teardownTimer); if (!stopping && code !== 0) bad = true; resolveDone(); });
  child.stderr.on('data', chunk => { bytes += Buffer.byteLength(chunk); if (bytes > MAX_LINE) stop(true); });
  child.stderr.on('error', () => stop(true));
  readNdjson(input, message => deliver(gate.parent(message)), () => stop(true));
  readNdjson(child.stdout, message => deliver(gate.child(message)), () => stop(true));
  input.once('end', () => stop(false));
  const deadline = setTimeout(() => stop(true), 10 * 60 * 1000);
  try {
    await done;
    if (!closed || bad) throw (startError ?? new Error('Cline pinned relay failed'));
  } finally {
    clearTimeout(deadline); clearTimeout(timer); clearTimeout(teardownTimer);
    process.removeListener('SIGTERM', abort); process.removeListener('SIGINT', abort);
    output.removeListener('error', abort);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== '--provider' || args[2] !== '--model') { console.error('Cline exact provider/model required'); process.exitCode = 1; }
  else await runPinnedProxy({ provider: args[1], model: args[3] }).catch(error => { console.error(error?.code === 'START_FAILED' ? redactText(error.message) : 'Cline pinned relay failed'); process.exitCode = 1; });
}
