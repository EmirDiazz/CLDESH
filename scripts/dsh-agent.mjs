// Local agent control through DSH's existing authenticated APIs. No tokens in argv or logs.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createDshClient, questionAtEnd, DEFAULT_BASE, DEFAULT_HISTORY_READ_TIMEOUT_MS, DEFAULT_HISTORY_MAX_PAGES, turnResult } from '../.dsh-local/dsh-agy-bridge/lib/dsh-client.mjs';
import { readContextHealth, DEFAULT_CONTEXT_HEALTH_TIMEOUT_MS } from '../.dsh-local/dsh-agy-bridge/lib/context-health.mjs';
import { readConnectionHealth } from '../.dsh-local/dsh-agy-bridge/lib/connection-health.mjs';
import { createSessionAffinity } from '../.dsh-local/dsh-agy-bridge/lib/session-affinity.mjs';
import { RemoteInteractions } from '../.dsh-local/dsh-agy-bridge/lib/remote-interactions.mjs';
import { createNoticeJournal, createNotificationMonitor } from '../.dsh-local/dsh-agy-bridge/lib/notifications.mjs';
import { REPOSITORY_WRITE_BOUNDARY, cancelAndConfirm, selectAndVerifyModel, inspectModelDrift, sendAddressedMessage } from '../.dsh-local/dsh-agy-bridge/lib/session-controls.mjs';
import { inspectProjectWatcher, startProjectWatcher } from '../.dsh-local/dsh-agy-bridge/lib/watcher-service.mjs';
import { DEFAULT_COMMAND_TIMEOUT_S, describeCatalog, executeLine, parseSlash, readCommandCatalog, runSlash } from '../.dsh-local/dsh-agy-bridge/lib/slash-commands.mjs';
import { externalRequestIdV2, parseExternalRequestId, normalizeAgentIdentity } from '../.dsh-local/dsh-agy-bridge/lib/agent-identity.mjs';

// v1 keeps its explicit credential contract. v2 opts into this installed
// profile's local credential discovery; it never supplies a filesystem path.
export function agentClient(packet, { fetchImpl, descriptorStore, logFiles, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = Date.now, monitorFactory, stateDir } = {}) {
  const validToken = typeof packet?.token === 'string' && Boolean(packet.token);
  const versionSupported = packet?.version === 1 ? validToken
    : packet?.version === 2 && packet.discovery === 'profile-local' && (packet.token === undefined || validToken);
  if (!versionSupported || typeof packet.base !== 'string') throw new Error('Paquete de conexión inválido. Usa el acceso v1 de /agent-access o v2 con discovery profile-local.');
  const url = new URL(packet.base);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('La conexión debe ser una URL HTTP local sin credenciales.');
  // These options are trusted JS construction seams, never CLI/packet paths.
  const client = createDshClient({ base: packet.base, token: packet.token, ...(fetchImpl ? { fetchImpl } : {}), ...(descriptorStore ? { descriptorStore } : {}), ...(logFiles === undefined ? {} : { logFiles }) });
  const notificationConsumer = packet.consumerId ?? `helper:${randomUUID()}`;
  let watcher;
  function monitor() {
    if (!watcher) {
      if (!packet.cwd || !path.isAbsolute(packet.cwd)) throw new Error('El acceso necesita la carpeta del proyecto para observar sus preguntas.');
      watcher = monitorFactory ? monitorFactory(client) : createNotificationMonitor({ client, cwd: packet.cwd,
        remote: new RemoteInteractions({ authenticate: (options) => client.authentication(options), ...(fetchImpl ? { fetchImpl } : {}) }),
        journal: createNoticeJournal({ cwd: packet.cwd, base: packet.base, stateDir: stateDir ?? process.env.DSH_BRIDGE_STATE_DIR }) });
    }
    return watcher;
  }

  function waitForSignal(operation, signal) {
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const cleanup = () => signal.removeEventListener('abort', abort);
      const abort = () => { cleanup(); reject(signal.reason); };
      signal.addEventListener('abort', abort, { once: true });
      Promise.resolve().then(() => {
        if (signal.aborted) throw signal.reason;
        return operation();
      }).then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
      if (signal.aborted) abort();
    });
  }

  async function events(sessionId, { requestId, signal, timeoutMs = DEFAULT_HISTORY_READ_TIMEOUT_MS, maxPages = DEFAULT_HISTORY_MAX_PAGES } = {}) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) throw new RangeError('timeoutMs debe ser un entero entre 1 y 2147483647 ms.');
    if (!Number.isSafeInteger(maxPages) || maxPages < 1) throw new RangeError('maxPages debe ser un entero positivo.');
    const budgetSignal = AbortSignal.timeout(timeoutMs);
    const readSignal = signal ? AbortSignal.any([signal, budgetSignal]) : budgetSignal;
    const address = packet.cwd
      ? await waitForSignal(() => monitor().address(sessionId), readSignal)
      : { kind: 'session', sessionId };
    return client.events(sessionId, { requestId, address, signal: readSignal, timeoutMs, maxPages });
  }

  async function result(sessionId, requestId, { signal, timeoutMs = DEFAULT_HISTORY_READ_TIMEOUT_MS, maxPages = DEFAULT_HISTORY_MAX_PAGES } = {}) {
    if (!requestId) throw new Error('Falta requestId.');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) throw new RangeError('timeoutMs debe ser un entero entre 1 y 2147483647 ms.');
    const readSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    const history = await waitForSignal(() => events(sessionId, { requestId, signal: readSignal, timeoutMs, maxPages }), readSignal);
    const value = { ...resultFor(history, requestId), sessionId };
    const attention = value.reason?.kind === 'completed' ? questionAtEnd(value.text) : undefined;
    if (attention) return { ...value, status: 'needs_attention', turnStatus: value.status, attention };
    if (packet.cwd && value.status === 'pending') {
      await waitForSignal(() => monitor().start({ waitForHistory: false }), readSignal);
      const pending = watcher.pending();
      if (pending.length) return { ...value, status: 'needs_attention', pending };
    }
    return value;
  }
  async function wait(sessionId, requestId, timeoutMs = 600000, submitted = false) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647) throw new RangeError('wait timeoutMs debe ser un entero entre 0 y 2147483647 ms.');
    const admission = submitted ? { submitted: true } : {};
    const deadline = now() + timeoutMs;
    for (;;) {
      const remaining = deadline - now();
      if (remaining <= 0) return { status: 'pending', requestId, sessionId, ...admission, waitReason: 'outer-timeout' };
      const signal = AbortSignal.timeout(Math.min(remaining, 2_147_483_647));
      let value;
      try {
        value = await waitForSignal(() => result(sessionId, requestId, { signal, timeoutMs: Math.min(remaining, DEFAULT_HISTORY_READ_TIMEOUT_MS) }), signal);
      } catch (error) {
        if ((signal.aborted && signal.reason?.name === 'TimeoutError') || error?.name === 'TimeoutError' || ['history-timeout', 'history-page-limit'].includes(error?.code)) {
          return { status: 'pending', requestId, sessionId, ...admission, waitReason: error?.code === 'history-page-limit' ? 'history-page-limit' : 'read-timeout' };
        }
        throw error;
      }
      if (value.status !== 'pending') return value;
      if (now() >= deadline) return { ...value, status: 'pending', requestId, sessionId, ...admission, waitReason: 'outer-timeout' };
      await sleep(Math.min(1000, Math.max(0, deadline - now())));
    }
  }
  async function send(sessionId, text, { mode = 'queue', requestId, agentName, agentClient, agentApp, agentProvider, agentModel, waitMs = 0, provider, model, reasoningEffort } = {}) {
    if (!sessionId || typeof text !== 'string' || !text.trim() || !['queue', 'steer'].includes(mode)) throw new Error('Se necesita chat, texto y modo queue o steer.');
    // The native prompt schema only persists source.kind=user and source.rpcId. Mark
    // generated IDs in that supported field so old request IDs and result correlation
    // remain intact. Caller-supplied IDs are deliberately preserved byte-for-byte.
    const external = requestId === undefined;
    const id = requestId ?? randomUUID();
    const identity = normalizeAgentIdentity({ agent: agentName, client: agentClient, app: agentApp, provider: agentProvider, model: agentModel });
    const attributedId = external ? externalRequestId(id, identity, mode === 'steer' ? 'context' : 'task') : id;
    let selected;
    let address;
    if (packet.cwd && mode === 'queue') {
      await monitor().start({ waitForHistory: false });
      const pending = watcher.pendingFor?.(sessionId) ?? watcher.pending();
      if (pending.length) return { status: 'needs_attention', submitted: false, sessionId, pending };
      address = await watcher.address?.(sessionId);
      const expected = watcher.expectedModel?.(sessionId);
      if (address?.kind !== 'subagent') {
        selected = await selectAndVerifyModel({ client, sessionId, provider: provider ?? expected?.provider ?? 'river', modelQuery: model ?? expected?.model ?? 'deepseek-ai/DeepSeek-V4.1-Flash-1017', reasoningEffort: reasoningEffort ?? expected?.reasoningEffort ?? 'max' });
        watcher.setExpectedModel?.(sessionId, selected);
      }
    }
    if (!address && packet.cwd) address = await monitor().address(sessionId);
    const modelBoundary = selected ? `Usa únicamente ${selected.provider}/${selected.model}, razonamiento ${selected.reasoningEffort}, también al delegar. No uses otras cuentas o proveedores sin autorización explícita.\n\n` : '';
    await sendAddressedMessage({ client, sessionId, requestId: attributedId, mode, address, content: [{ type: 'text', text: `${REPOSITORY_WRITE_BOUNDARY}\n\n${modelBoundary}${text}` }] });
    return waitMs > 0 ? wait(sessionId, attributedId, waitMs, true) : { status: 'accepted', requestId: attributedId, sessionId, ...(selected ? { model: selected } : {}) };
  }
  // El proceso del helper termina con el comando: cortar la conexión antes lo cancelaría en DSH, así que
  // la espera por defecto es la de un comando largo y no la de una llamada normal.
  async function command(sessionId, text, { authorized = false, timeoutMs = DEFAULT_COMMAND_TIMEOUT_S * 1000, waitMs = 0, ...options } = {}) {
    if (!sessionId || typeof text !== 'string') throw new Error('Se necesita chat y comando.');
    if (packet.cwd) await monitor().address?.(sessionId);
    const { ok, ...result } = await runSlash({ client, sessionId, text, authorized, how: 'command y --authorized',
      execute: (line) => executeLine({ client, sessionId, line, timeoutMs }),
      sendSkill: (line) => send(sessionId, line, { ...options, waitMs }) });
    return { ...result, sessionId, isError: !ok };
  }
  /** Como el chat: un texto que empieza con «/comando» se ejecuta; lo demás se envía. */
  const prompt = (sessionId, text, options = {}) => sessionId && typeof text === 'string' && parseSlash(text) ? command(sessionId, text, options) : send(sessionId, text, options);
  return { call: client.call, events, result, wait, prompt, command, createSession: client.createSession, listSessions: client.listSessions,
    contextHealth: (sessionId, options = {}) => readContextHealth({ client, sessionId, ...options }),
    connectionStatus: (cwd = packet.cwd, options = {}) => readConnectionHealth({
      client,
      cwd,
      base: packet.base,
      stateDir: stateDir ?? process.env.DSH_BRIDGE_STATE_DIR,
      consumerId: options.consumerId ?? packet.consumerId,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    }),
    cancel: (sessionId) => cancelAndConfirm({ client, sessionId }),
    notifications: (options) => monitor().deliver({ ...options, consumerId: options?.consumerId ?? notificationConsumer }),
    acknowledge: (deliveryId, consumerId = notificationConsumer) => monitor().acknowledge(consumerId, deliveryId),
    deliveryStatus: (consumerId = notificationConsumer) => monitor().receipt(consumerId),
    respond: (options) => monitor().respond(options),
    commands: async (sessionId) => describeCatalog(await readCommandCatalog({ client, sessionId })).structured,
    modelCatalog: client.modelCatalog,
    selectModel: async (sessionId, options) => { const model = await selectAndVerifyModel({ client, sessionId, ...options }); if (packet.cwd) monitor().setExpectedModel(sessionId, model); return model; },
    inspectModel: (sessionId, options) => inspectModelDrift({ client, sessionId, ...options }),
    close: () => watcher?.close(),
  };
}

export function externalRequestId(requestId, agentName, mode = 'queue') {
  const identity = typeof agentName === 'string' ? { agent: agentName } : agentName ?? {};
  return externalRequestIdV2(requestId, identity, mode === 'steer' || mode === 'context' ? 'context' : 'task');
}

export function externalRequestSource(requestId) {
  return parseExternalRequestId(requestId);
}

export function resultFor(events, requestId) {
  const start = events.find((event) => event.type === 'user/message' && event.data?.source?.rpcId === requestId);
  const pending = { status: 'pending', requestId };
  if (!start) return pending;
  const end = events.find((event) => event.seq > start.seq && event.type === 'turn/end');
  if (!end) return pending;
  const inTurn = events.filter((event) => event.seq > start.seq && event.seq < end.seq);
  const messages = inTurn.filter((event) => event.type === 'assistant/message').map((event) => event.data);
  const reason = end.data?.reason;
  const text = (messages.at(-1)?.message?.content ?? []).filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('');
  // A terminal turn can fail or need input. Preserve the host's exact reason and all messages.
  const native = turnResult(events, requestId);
  return {
    status: 'ended', requestId, reason, text, messages, events: inTurn, startSeq: start.seq, endSeq: end.seq,
    ...(native ? { nativeTurnStatus: native.status, isError: native.isError, cause: native.cause, steps: native.steps, usage: native.usage } : {}),
  };
}

export function parseArgs(argv) {
  const options = {};
  const positional = [];
  const names = new Set(['connection', 'session', 'text-file', 'args-file', 'request-id', 'wait-ms', 'cwd', 'preset', 'agent-name', 'agent-client', 'agent-app', 'agent-model', 'agent-provider', 'event-id', 'after', 'limit', 'model', 'provider', 'reasoning-effort', 'consumer-id', 'delivery-id']);
  for (let i = 0; i < argv.length; i++) {
    const part = argv[i];
    if (part === '--steer' || part === '--authorized') { options[part.slice(2)] = true; continue; }
    if (!part.startsWith('--')) { positional.push(part); continue; }
    const name = part.slice(2);
    if (!names.has(name) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Opción inválida: ${part}`);
    options[name] = argv[++i];
  }
  const waitMs = options['wait-ms'] === undefined ? 0 : Number(options['wait-ms']);
  if (!Number.isSafeInteger(waitMs) || waitMs < 0) throw new Error('--wait-ms debe ser un entero ≥ 0.');
  return { options, positional, waitMs };
}

/** Pin the shared bridge to the explicitly shared main chat, without submitting any work. */
export async function bindMainSession(packet, { client, env = process.env, sessionId = packet?.sessionId, cwd = packet?.cwd, affinity } = {}) {
  const validatedClient = agentClient(packet);
  if (typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('Falta el chat principal del paquete; vuelve a copiar el acceso desde ese chat.');
  if (typeof cwd !== 'string' || !cwd.trim() || !path.isAbsolute(cwd.trim())) throw new Error('Falta la carpeta absoluta del proyecto en el acceso.');
  const id = sessionId.trim();
  const project = path.resolve(cwd.trim());
  const controller = client ?? validatedClient;
  const row = (await controller.listSessions()).items?.find((item) => item.sessionId === id);
  if (!row) throw new Error('No existe el chat principal indicado; no se creó otro.');
  // Native summaries also carry parentSessionId for an independent fork. Only
  // the subagent classification proves this is a child rather than a new root.
  if (row.origin === 'subagent' || row.header?.origin === 'subagent' || row.header?.delegationDepth > 0) throw new Error('El destino debe ser el chat principal, no una subsesión.');
  const normalized = (value) => path.resolve(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (typeof row.cwd !== 'string' || !path.isAbsolute(row.cwd) || normalized(row.cwd) !== normalized(project)) throw new Error('El chat principal pertenece a otro proyecto.');
  const store = affinity ?? createSessionAffinity({ env: { ...env, DSH_WEB_URL: packet.base } });
  await store.bind(project, id);
  return { status: 'bound', sessionId: id, mainSessionId: id, cwd: project, base: new URL(packet.base).origin };
}

export async function main(argv = process.argv.slice(2), env = process.env, clientOptions = {}) {
  const { options, positional, waitMs } = parseArgs(argv);
  const packet = options.connection ? JSON.parse(readFileSync(options.connection, 'utf8').replace(/^\uFEFF/u, '')) : { version: 2, discovery: 'profile-local', base: env.DSH_WEB_URL ?? DEFAULT_BASE, token: env.DSH_WEB_TOKEN, sessionId: env.DSH_SESSION_ID, cwd: env.DSH_BRIDGE_CWD };
  const client = agentClient({ ...packet, ...(options['consumer-id'] ? { consumerId: options['consumer-id'] } : {}) }, clientOptions);
  const sessionId = options.session || packet.sessionId;
  const command = positional[0];
  const identityOptions = Object.fromEntries([['request-id', 'requestId'], ['agent-name', 'agentName'], ['agent-client', 'agentClient'], ['agent-app', 'agentApp'], ['agent-provider', 'agentProvider'], ['agent-model', 'agentModel']]
    .filter(([option]) => options[option]).map(([option, key]) => [key, options[option]]));
  try {
  async function executeCommand() {
  if (command === 'watcher-status') return inspectProjectWatcher({ cwd: options.cwd || packet.cwd, base: packet.base, stateDir: env.DSH_BRIDGE_STATE_DIR });
  if (command === 'watch') {
    const watcher = startProjectWatcher({ cwd: options.cwd || packet.cwd, base: packet.base, stateDir: env.DSH_BRIDGE_STATE_DIR, createClient: (options) => createDshClient({ ...options, token: packet.token }) });
    const stop = () => { void watcher.close(); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
    try { await watcher.finished; return { status: 'stopped' }; }
    finally { process.off('SIGINT', stop); process.off('SIGTERM', stop); }
  }
  if (command === 'list') return client.listSessions();
  if (command === 'bind') return bindMainSession(packet, { client, env, sessionId, cwd: options.cwd || packet.cwd });
  if (command === 'create') return client.createSession(options.cwd || packet.cwd, options.preset);
  if (command === 'rpc' && positional[1]) return client.call(positional[1], options['args-file'] ? JSON.parse(readFileSync(options['args-file'], 'utf8').replace(/^\uFEFF/u, '')) : {});
  if (command === 'notifications') return await client.notifications({ ...(options.after === undefined ? {} : { after: Number(options.after) }), limit: Number(options.limit ?? 100), waitMs, ...(options['consumer-id'] ? { consumerId: options['consumer-id'] } : {}) });
  if (command === 'acknowledge') return client.acknowledge(options['delivery-id'], options['consumer-id']);
  if (command === 'delivery-status') return client.deliveryStatus(options['consumer-id']);
  if (command === 'catalog') return await client.modelCatalog();
  if (command === 'connection-status') return client.connectionStatus(options.cwd || packet.cwd, { consumerId: options['consumer-id'] });
  if (!sessionId) throw new Error('Falta --session o sessionId en el paquete.');
  if (command === 'cancel') return await client.cancel(sessionId);
  if (command === 'respond' && options['args-file']) return await client.respond({ sessionId, eventId: options['event-id'], answer: JSON.parse(readFileSync(options['args-file'], 'utf8').replace(/^\uFEFF/u, '')) });
  if (command === 'model') return await client.selectModel(sessionId, { modelQuery: options.model, provider: options.provider, reasoningEffort: options['reasoning-effort'] });
  if (command === 'model-check') return await client.inspectModel(sessionId, { expectedProvider: options.provider, expectedModel: options.model });
  if (command === 'result') return await (waitMs ? client.wait(sessionId, options['request-id'], waitMs) : client.result(sessionId, options['request-id']));
  if (command === 'context-health') {
    if (typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('Indica una sesión con --session o en el paquete de conexión.');
    return client.contextHealth(sessionId);
  }
  if (command === 'events') return client.events(sessionId);
  if (command === 'commands') return client.commands(sessionId);
  if (command === 'command') {
    // Nombre en la línea y argumentos en el archivo, o la línea entera en cualquiera de los dos.
    const text = [...positional.slice(1), ...(options['text-file'] ? [readFileSync(options['text-file'], 'utf8').replace(/^\uFEFF/u, '').trim()] : [])].join(' ');
    return await client.command(sessionId, `/${text.replace(/^\s*\//u, '')}`, { authorized: options.authorized === true, ...(waitMs ? { timeoutMs: waitMs, waitMs } : {}), ...identityOptions });
  }
  if ((command === 'prompt' || command === 'context') && options['text-file']) return await client.prompt(sessionId, readFileSync(options['text-file'], 'utf8'), { mode: options.steer || command === 'context' ? 'steer' : 'queue', waitMs, ...identityOptions, provider: options.provider, model: options.model, reasoningEffort: options['reasoning-effort'] });
  throw new Error('Uso: --connection acceso.json list|bind|watcher-status|watch|notifications --after 0 --wait-ms 30000|acknowledge --delivery-id ID|delivery-status|respond --event-id ID --args-file respuesta.json|catalog|model --provider ID --model ID --reasoning-effort ID|model-check --provider ID --model ID|prompt --text-file tarea.txt [--agent-client ID --agent-app ID --agent-name ID --agent-provider ID --agent-model ID]|context --text-file contexto.txt [opciones de identidad]|commands|command NOMBRE [argumentos] [--text-file comando.txt] [--authorized] [--wait-ms 300000]|result --request-id ID|cancel|events|rpc método --args-file argumentos.json');
  }
  const value = await executeCommand();
  if (!packet.cwd || !['prompt', 'context', 'command', 'result', 'list', 'create', 'cancel', 'model', 'model-check'].includes(command) || !value || typeof value !== 'object' || Array.isArray(value)) return value;
  return await withAgentNotifications(value, client);
  } finally { await client.close(); }
}

export async function withAgentNotifications(value, client) {
  try {
    const page = await client.notifications({ limit: 10, waitMs: 0 });
    return { ...value, dshNotifications: page };
  } catch {
    return { ...value, dshNotifications: { health: { connected: false, complete: false }, error: 'No se pudo comprobar la entrega de avisos. Consulta notifications; no supongas que no hay preguntas.' } };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((value) => process.stdout.write(`${JSON.stringify(value)}\n`), (error) => {
    // Transport errors can contain server-controlled data: never echo credentials or request bodies.
    process.stderr.write(error?.code === 'no-token'
      ? 'No hay credenciales locales disponibles. El descriptor requiere cargar el emisor actualizado; también puedes usar /agent-access o DSH_WEB_TOKEN.\n'
      : 'No se pudo ejecutar la solicitud. Comprueba conexión, chat, argumentos y permisos en DSH.\n');
    process.exitCode = 1;
  });
}
