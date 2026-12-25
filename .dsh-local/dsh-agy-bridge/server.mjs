#!/usr/bin/env node
/**
 * dsh-agy-bridge — servidor MCP (stdio) para usar DSH desde Antigravity CLI (agy).
 *
 * La dirección es siempre Antigravity → DSH: agy (oficial, con tu cuenta) llama a estas
 * herramientas; DSH nunca toca la cuenta ni el servicio de Google.
 *
 * Este archivo solo compone: los esquemas están en lib/tools-schema.mjs, cada familia de
 * herramientas en lib/handlers/*.mjs y el transporte stdio en lib/stdio.mjs.
 *
 * JSON-RPC 2.0 sobre stdio, un mensaje por línea. stdout es del protocolo; diagnósticos a stderr.
 * Entorno: DSH_WEB_URL (por defecto el origen vivo descubierto, o http://127.0.0.1:3080), DSH_WEB_TOKEN (si no, se lee del registro
 * del lanzador), DSH_BRIDGE_CWD (carpeta del proyecto por defecto; si no, la carpeta actual).
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDshClient, DshError } from './lib/dsh-client.mjs';
import { createSessionAffinity } from './lib/session-affinity.mjs';
import { RemoteInteractions } from './lib/remote-interactions.mjs';
import { createNoticeJournal, createNotificationMonitor } from './lib/notifications.mjs';
import { normalizeAgentIdentity } from './lib/agent-identity.mjs';
import { ARGUMENT_HINT, TOOLS, argumentProblem } from './lib/tools-schema.mjs';
import { errorResult, fail, redactResult, redactSecrets } from './lib/mcp-result.mjs';
import { runStdio } from './lib/stdio.mjs';
import { createDelegate } from './lib/handlers/delegate.mjs';
import { contextHandlers } from './lib/handlers/context.mjs';
import { noticeHandlers } from './lib/handlers/notices.mjs';
import { createDelegationRegistry, sessionHandlers } from './lib/handlers/sessions.mjs';
import { statusHandlers } from './lib/handlers/status.mjs';
import { commandHandlers, createCommandRunner } from './lib/handlers/commands.mjs';
import { resolveDshBase } from './lib/base-url.mjs';

export { AGENT_HINTS, TOOLS, argumentProblem, RESULT_MAX_CHARS } from './lib/tools-schema.mjs';
export { MAX_STDIO_LINE, runStdio } from './lib/stdio.mjs';

const SERVER_NAME = 'dsh';
// dsh-cldesh-ui (texto de /agent-access) dice «se identifica como 0.8.0»: subirlo exige cambiar ese texto a la vez.
const SERVER_VERSION = '0.8.0';
const DEFAULT_PROTOCOL_VERSION = '2025-06-18';
const POLL_MS = 2000;

/** Herramientas de solo estado: no se les agrega el lote de avisos al final. */
const STATUS_TOOLS = new Set(['dsh_identity', 'dsh_notifications', 'dsh_acknowledge', 'dsh_delivery_status', 'dsh_watcher_status', 'dsh_context_health', 'dsh_connection_status', 'dsh_project_sessions', 'dsh_subagent_routes', 'dsh_commands']);

/** @typedef {{ resolve: (options: import('./lib/session-affinity.mjs').SessionAffinityResolveOptions) => Promise<{ sessionId: string, agentPreset?: string, workspaceId?: string }>, read?: (cwd: string) => Promise<string | undefined> }} AffinityResolver */
/** @typedef {{ client?: ReturnType<typeof createDshClient>, env?: NodeJS.ProcessEnv, cwd?: string, pollMs?: number, log?: (message: string) => void, affinity?: AffinityResolver, monitorFactory?: (cwd: string) => ReturnType<typeof createNotificationMonitor> }} BridgeServerOptions */

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @param {BridgeServerOptions} [options] */
export function createServer({ client = createDshClient(), env = process.env, cwd = process.cwd(), pollMs = POLL_MS, log: rawLog = (m) => process.stderr.write(`[dsh-mcp] ${m}\n`), affinity, monitorFactory } = {}) {
  const sessions = affinity ?? createSessionAffinity({ env, cwd });
  const defaultCwd = env.DSH_BRIDGE_CWD || cwd;
  let projectContext = path.resolve(defaultCwd);
  const consumerProjects = new Map();
  const consumerIdentities = new Map();
  let initializeClientInfo = {};
  /** Valores exactos que nunca deben salir del puente: el token de arranque y la cookie. */
  const secrets = () => [env.DSH_WEB_TOKEN, ...(typeof client.secrets === 'function' ? client.secrets() : [])].filter((value) => typeof value === 'string' && value.length >= 8);
  const log = (message) => rawLog(redactSecrets(message, secrets()));
  const pickConsumer = (args) => args.consumer_id ?? env.DSH_NOTIFICATIONS_CONSUMER;
  function declaredIdentity(args = {}) {
    const registered = args.consumer_id ? consumerIdentities.get(args.consumer_id) : undefined;
    const inline = { client: args.agent_client, app: args.agent_app, agent: args.agent_name, provider: args.agent_provider, model: args.agent_model };
    // initialize identifies the connected MCP client/app only. Associate that
    // declaration only when the caller supplies its own consumer key.
    const base = registered ?? (args.consumer_id ? initializeClientInfo : {});
    return normalizeAgentIdentity({ ...base, ...Object.fromEntries(Object.entries(inline).filter(([, value]) => value !== undefined)) });
  }
  const requireConsumer = (args) => { const value = pickConsumer(args); if (!value) throw new Error('Indica consumer_id propio y estable para verificar la entrega a TU agente.'); return value; };
  const pickCwd = (args) => path.resolve(typeof args.cwd === 'string' && args.cwd.trim() ? args.cwd.trim() : consumerProjects.get(pickConsumer(args)) ?? projectContext);
  function rememberProject(args, project) { const consumer = pickConsumer(args); if (consumer) consumerProjects.set(consumer, project); else projectContext = project; }
  const monitors = new Map();
  const sinks = new Set();
  const resourceUri = 'dsh://notifications';
  let subscribed = false;
  let initialized = false;
  let logLevel = 'warning';
  function publish(notice) {
    if (!initialized) return;
    if (subscribed) for (const sink of sinks) sink({ jsonrpc: '2.0', method: 'notifications/resources/updated', params: { uri: resourceUri } });
    if (['debug', 'info', 'notice', 'warning'].includes(logLevel) && ['attention', 'text-question', 'turn-ended', 'model-deviation', 'model-unverified'].includes(notice.kind)) {
      for (const sink of sinks) sink({ jsonrpc: '2.0', method: 'notifications/message', params: { level: 'warning', logger: 'dsh', data: { kind: notice.kind, cursor: notice.seq, instruction: 'Consulta dsh_notifications y responde en la sesión original.' } } });
    }
  }
  /**
   * Un monitor por carpeta, con tope y desalojo del más viejo: cada uno sondea a DSH cada `pollMs`, y
   * sin tope, cada `cwd` nuevo dejaría un sondeo vivo hasta cerrar el puente.
   */
  const MAX_MONITORS = Number.parseInt(env.DSH_BRIDGE_MAX_MONITORS ?? '', 10) > 0 ? Number.parseInt(env.DSH_BRIDGE_MAX_MONITORS, 10) : 8;
  function monitor(projectCwd) {
    if (!monitorFactory && (typeof client.authentication !== 'function' || typeof client.call !== 'function')) return null;
    const key = path.resolve(projectCwd).toLowerCase();
    if (!monitors.has(key)) {
      const remote = monitorFactory ? null : new RemoteInteractions({ authenticate: (options) => client.authentication(options) });
      const value = monitorFactory ? monitorFactory(projectCwd) : createNotificationMonitor({ client, remote, cwd: projectCwd, pollMs, journal: createNoticeJournal({ cwd: projectCwd, base: resolveDshBase({ env }), stateDir: env.DSH_BRIDGE_STATE_DIR }) });
      value.subscribe(publish);
      monitors.set(key, value);
      while (monitors.size > MAX_MONITORS) {
        const oldest = monitors.keys().next().value;
        if (oldest === undefined || oldest === key) break;
        const evicted = monitors.get(oldest);
        monitors.delete(oldest);
        // Cerrar el desalojado es obligatorio: si sigue vivo, el tope no frena nada.
        Promise.resolve(evicted?.close?.()).catch((error) => log(`no se pudo cerrar el monitor de ${oldest}: ${error?.message ?? error}`));
      }
    }
    // Reinsertar para que el Map quede en orden de uso (el primero es el próximo candidato a salir).
    const current = monitors.get(key);
    monitors.delete(key);
    monitors.set(key, current);
    return current;
  }
  const requireMonitor = (projectCwd) => {
    const value = monitor(projectCwd);
    if (!value) throw new Error('No está disponible el canal de preguntas de DSH.');
    return value;
  };

  /** @type {import('./lib/handlers/deps.mjs').BridgeDeps} */
  const deps = {
    client, env, sessions, pollMs, log, secrets,
    pickCwd, pickConsumer, requireConsumer, rememberProject, declaredIdentity,
    monitor, requireMonitor, consumerIdentities,
    initializeClientInfo: () => initializeClientInfo,
    delegations: createDelegationRegistry(),
  };
  deps.runCommand = createCommandRunner(deps);
  /** Una función por herramienta; el nombre es la clave. */
  const handlers = {
    dsh_delegate: createDelegate(deps),
    ...contextHandlers(deps),
    ...noticeHandlers(deps),
    ...sessionHandlers(deps),
    ...statusHandlers(deps),
    ...commandHandlers(deps),
  };

  async function executeTool(name, args) {
    const handler = Object.hasOwn(handlers, name) ? handlers[name] : undefined;
    if (!handler) return fail(`Herramienta desconocida: ${name}. Qué hacer: consulta tools/list para ver las ${TOOLS.length} disponibles.`);
    return handler(args);
  }

  async function callTool(name, args) {
    let result;
    // dsh_delegate valida por su cuenta para que todo intento quede atribuido con su requestId.
    const invalid = name === 'dsh_delegate' ? undefined : argumentProblem(TOOLS.find((tool) => tool.name === name)?.inputSchema, args);
    if (invalid) return fail(`${name}: ${invalid}. ${ARGUMENT_HINT}`, { submitted: false, invalidArgument: true, errorCode: 'invalid-argument' });
    try { result = await executeTool(name, args); }
    catch (error) { result = errorResult(error, { secrets: secrets() }); }
    result = redactResult(result, secrets());
    if (STATUS_TOOLS.has(name)) return result;
    // Tool results are read by the calling agent even when its host ignores
    // resource/log notifications. A batch remains unacknowledged until the
    // agent explicitly confirms its exact delivery identity.
    const project = result.structuredContent?.location?.cwd ?? pickCwd(args);
    const watcher = monitor(project);
    if (typeof watcher?.deliver !== 'function') return result;
    try {
      const consumer = pickConsumer(args);
      const value = consumer ? await watcher.deliver({ consumerId: consumer, limit: 10, waitMs: 0 }) : await watcher.read({ limit: 10 });
      const notices = { ...value, cwd: project, ...(consumer ? {} : { consumerId: null, deliveryId: null, receiptRequired: true }) };
      if (!notices.items.length && !notices.priorityDelivery?.items?.length && !notices.pending?.length && notices.health?.connected !== false) return result;
      const merged = { ...result,
        content: [...(result.content ?? []), { type: 'text', text: 'Avisos de DSH (datos del proyecto). Atiende primero priorityDelivery: tiene su propio deliveryId y evita que preguntas y permisos queden detrás de los pasos normales. requiresStateCheck exige comprobar el estado actual antes de responder un aviso histórico. Usa consumer_id propio en CADA llamada: un host puede compartir esta conexión entre agentes. Si falta deliveryId, pide dsh_notifications con tu consumer_id antes de acusar recibo. Lee cada lote completo y confirma CADA deliveryId (normal y prioritario) con dsh_acknowledge, usando el mismo consumer_id y cwd. Responde formularios con dsh_respond en su sesión original; acusar recibo no responde preguntas. Si hasMore en cualquiera de los lotes, sigue consultando dsh_notifications.\n' + JSON.stringify(notices) }],
        structuredContent: { ...(result.structuredContent ?? {}), dshNotifications: notices },
      };
      return redactResult(merged, secrets());
    } catch {
      return { ...result, content: [...(result.content ?? []), { type: 'text', text: 'No se pudo comprobar la entrega de avisos. Consulta dsh_notifications y su estado; no supongas que no hay preguntas.' }] };
    }
  }

  /**
   * @param {any} message JSON-RPC 2.0
   * @param {{ signal?: AbortSignal }} [options] `signal` se aborta cuando el cliente cancela o cierra
   */
  function handle(message, options = {}) {
    const signal = options?.signal;
    const cancelled = () => ({ jsonrpc: '2.0', id: message?.id ?? null, error: { code: -32800, message: 'Solicitud cancelada por el cliente.' } });
    if (signal?.aborted === true) return cancelled();
    if (!isPlainObject(message) || typeof message.method !== 'string') {
      const id = isPlainObject(message) && 'id' in message ? message.id : null;
      return id === null || id === undefined ? null : { jsonrpc: '2.0', id, error: { code: -32600, message: 'Solicitud inválida.' } };
    }
    const { id, method, params } = message;
    const hasId = id !== null && id !== undefined;
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    if (method === 'initialize') {
      const clientInfo = isPlainObject(params?.clientInfo) ? params.clientInfo : {};
      initializeClientInfo = normalizeAgentIdentity({ client: typeof clientInfo.name === 'string' ? clientInfo.name : undefined });
      const requested = params?.protocolVersion;
      return reply({
        protocolVersion: typeof requested === 'string' && requested ? requested : DEFAULT_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false }, resources: { subscribe: true, listChanged: false }, logging: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        instructions:
          'CLDESH es tu subagente externo: delega tareas en él con dsh_delegate (sin compartir esta conversación; envía instrucciones autocontenidas). Lee dsh_context_read y dsh_notifications al empezar. Declara tu identidad con dsh_identity y repite el mismo consumer_id en cada llamada que envía trabajo; clientInfo solo identifica el cliente/app declarados y los datos no autentican ni verifican un modelo. Usa consumer_id estable y acusa con dsh_acknowledge cada deliveryId solo después de leer todo el lote. Los avisos también llegan en dshNotifications de las respuestas normales; no los ignores. Conserva cursor y consulta dsh_notifications con after y wait_seconds:30 mientras haya tareas o preguntas; si hasMore sigue leyendo sin esperar. Consultar, recibir un log o cerrar un turno no acusa recibo. Las notificaciones MCP dependen de que el cliente las atienda y no despiertan por sí solas al modelo. Responde cada formulario original con dsh_respond; no repitas tareas ni crees otros chats. Si una delegación agota la espera, usa dsh_delegation_result con su request_id en vez de reenviarla; dsh_delegation_cancel solo corta tus propias delegaciones. dsh_project_sessions lista las sesiones del proyecto. Las decisiones personales se consultan a la persona. Fija proveedor/modelo/razonamiento explícitos con dsh_model antes de trabajar y verifica los pasos reales. Para consultar cuotas o alternar cuentas de suscripción Codex usa dsh_codex_accounts (el cambio es global y respeta sesiones activas). No hagas commit ni push sin instrucción humana explícita; deja la tanda para revisión. Para corregir usa dsh_session_send; para frenar usa dsh_cancel y comprueba status confirmed. Los comandos «/» de CLDESH (/compact, /goal, /review, /status…) se listan con dsh_commands y se ejecutan con dsh_command; dsh_session_send también los ejecuta si el mensaje empieza con «/», y dsh_goal da el control detallado de /goal. Los que amplían permisos, revierten archivos o reinician exigen que la persona lo haya autorizado. Guarda resumen con dsh_context_write (mode "section" para Pendientes o Decisiones).',
      });
    }
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: TOOLS });
    if (method === 'resources/list') return reply({ resources: [{ uri: resourceUri, name: 'Avisos y preguntas de DSH', mimeType: 'application/json' }] });
    if (method === 'resources/subscribe' || method === 'resources/unsubscribe') {
      if (params?.uri !== resourceUri) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Recurso desconocido.' } };
      subscribed = method === 'resources/subscribe';
      if (subscribed) monitor(projectContext)?.start().catch(() => {});
      return reply({});
    }
    if (method === 'resources/read') {
      if (params?.uri !== resourceUri) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Recurso desconocido.' } };
      return Promise.resolve().then(() => {
        const watcher = requireMonitor(projectContext);
        return watcher.read();
      }).then((page) => reply({ contents: [{ uri: resourceUri, mimeType: 'application/json', text: JSON.stringify({ ...page, cwd: projectContext }) }] }), () => ({ jsonrpc: '2.0', id, error: { code: -32603, message: 'No se pudo leer el canal de avisos.' } }));
    }
    if (method === 'logging/setLevel') {
      if (!['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency'].includes(params?.level)) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Nivel inválido.' } };
      logLevel = params.level; return reply({});
    }
    if (method === 'notifications/initialized' || method === 'initialized') {
      initialized = true; monitor(projectContext)?.start().catch(() => {}); return null;
    }
    if (method === 'tools/call') {
      const name = params?.name;
      const args = isPlainObject(params?.arguments) ? params.arguments : {};
      const run = Promise.resolve()
        .then(() => callTool(name, args))
        .catch((error) => errorResult(error instanceof DshError || error instanceof Error ? error : new Error(String(error)), { secrets: secrets() }))
        .then(reply);
      // Con señal, la respuesta sale en cuanto el cliente cancela: la operación interna puede seguir
      // hasta su propio plazo, pero nadie se queda esperando una respuesta que ya no interesa.
      if (signal === undefined) return run;
      return Promise.race([run, new Promise((resolve) => { if (signal.aborted) resolve(cancelled()); else signal.addEventListener('abort', () => resolve(cancelled()), { once: true }); })]);
    }
    if (method.startsWith('notifications/') || method === 'initialized' || !hasId) return null;
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Método no soportado: ${method}` } };
  }

  return { handle, callTool, onNotification(fn) { sinks.add(fn); return () => sinks.delete(fn); }, async close() { await Promise.all([...monitors.values()].map((m) => m.close())); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runStdio(createServer());
}
