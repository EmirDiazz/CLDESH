// Navegador unificado: monta el plugin BrowserSkill 0.4.1 (herramientas bsk_* del agente, observación
// en vivo, sesiones con dueño) y le agrega el control desde la interfaz. Reemplaza la fila
// `browserskill`: no hay dos instancias del plugin ni dos registros de las mismas herramientas.
//
// BrowserSkill 0.7.0 (el paquete que instala el perfil) dejó de registrar las herramientas bsk_*: ahora
// solo registra la skill `browser-skill` y guía al modelo a usar el CLI `bsk` (daemon + extensión del
// navegador personal). Ese contrato no sirve para el navegador interno de CLDESH, así que la capa de
// herramientas de la 0.4.1 queda vendorizada en `lib/upstream-browserskill-041/` (MIT, sin cambios) y es
// la que se monta acá. La skill del navegador interno sigue siendo la de `skill/SKILL.md` (override).
//
// - El runner de bsk se envuelve para que agente y panel se turnen por sesión (`createSerializedRunner`).
// - Las definiciones bsk_* se capturan al registrarse: el panel las ejecuta igual que el agente,
//   con la misma cola, el mismo registro de dueños y las mismas capturas de observación.
// - El plugin se monta con `lazyTools: false`: sus herramientas existen desde el arranque y el panel abre
//   el navegador sin pasar por el modelo. (La 0.4.x las revela en `tools/post-execute` tras invocar la skill;
//   este paquete ya las registraba siempre con la 0.3.x, y así queda.)
// - Nombres: `tool-names.js`. Superficie que ve el modelo: `surface.js`. Un chat no ve las sesiones de otro
//   (el plugin ya no lo garantiza): `isolation.js`.
// - Modo externo opt-in (`DSH_BROWSER_EXTERNAL=1` o `external: true`): el runner es el CLI `bsk`
//   (`external-runner.js`) y la extensión del navegador personal manda; sin recortes ni skill override.
import * as bsk from './upstream-browserskill-041/lib/index.mjs';
import { WebSocketServer } from 'ws';
import { wrapContext } from '../../dsh-extra-tools/lib/wrap.js';
import { CONTROL_PATH, LIVE_SOCKET_PATH, STREAM_PATH, createControl, createControlFetch, createLiveSocket, createSerializedRunner, createStreamFetch, rejectUpgrade } from './control.js';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { extendBrowserTools } from './assist-extras.js';
import { createPermissionRules } from '../../dsh-permission-rules/lib/index.js';
import { createCwdResolver } from '../../dsh-git-worktree/lib/index.js';
import { createHeadlessRunner } from './headless-runner.js';
import { randomUUID } from 'node:crypto';
import { createProjectServers, findEntries } from './project-server.js';
import { createServerFinder } from './servers.js';
import { extendBrowserSessionTarget } from './browser-targets.js';
import { createExternalBskRunner, isExternalBrowserEnabled } from './external-runner.js';
import { extendSessionInitScripts } from './init-scripts.js';
import { extendSessionFresh } from './session-fresh.js';
import { extendPageArgs } from './page-args.js';
import { BROWSER_TOOLS, TOOL } from './tool-names.js';
import { guardSurface, pruneSurface } from './surface.js';
import { createIsolation } from './isolation.js';
import { THUMBNAIL_PATH, createThumbnailFetch } from './tool-extras.js';
import nodePath from 'node:path';
import nodeOs from 'node:os';

export * from './control.js';
export { BROWSER_TOOLS, TOOL } from './tool-names.js';
export { guardSurface, pruneSurface } from './surface.js';
export { createIsolation } from './isolation.js';
export { THUMBNAIL_PATH, DIALOG_ACTIONS, createThumbnailFetch, renderDialog } from './tool-extras.js';
export { extractSpec, renderExtract } from './extract.js';
export * from './headless-runner.js';
export { createExternalBskRunner, isExternalBrowserEnabled, EXTERNAL_BROWSER_ENV } from './external-runner.js';
export * from './servers.js';
export * from './project-server.js';

/**
 * Páginas y servidor del proyecto de cada conversación. La carpeta es la de la conversación (como la
 * resuelven el árbol de trabajo y los archivos); sin carpeta no hay nada que servir. El escaneo de páginas
 * se reusa `cacheMs` porque la franja pregunta cada 3 s.
 */
export function createProjectProvider({ resolveCwd, servers = createProjectServers(), find = findEntries, cacheMs = 10000, now = () => Date.now() }) {
  const scans = new Map();
  const folder = async (conversationId) => {
    const cwd = await resolveCwd(conversationId);
    if (typeof cwd !== 'string' || cwd === '') throw Object.assign(new Error('la conversación no tiene carpeta'), { code: 'not_found' });
    return cwd;
  };
  async function snapshot(conversationId) {
    const cwd = await folder(conversationId);
    let cached = scans.get(cwd);
    if (!cached || now() - cached.at >= cacheMs) {
      cached = { id: cached?.id ?? randomUUID(), at: now(), entries: find(cwd) };
      scans.set(cwd, cached);
    }
    return { id: cached.id, entries: cached.entries, origin: servers.origin?.(cwd), serve: () => servers.serve(cwd) };
  }
  return {
    snapshot,
    async entries(conversationId) {
      return (await snapshot(conversationId)).entries;
    },
    async serve(conversationId) {
      return servers.serve(await folder(conversationId));
    },
    close() { servers.closeAll(); },
  };
}

/** Puerto en el que escucha este DSH (`--port N`, `--port=N`, `-p N`, `DSH_WEB_PORT`), para no ofrecerlo como servidor del agente. */
export function ownPort(argv = process.argv, env = process.env) {
  if (Array.isArray(argv)) {
    for (let i = 0; i < argv.length; i += 1) {
      const arg = String(argv[i] ?? '');
      if ((arg === '--port' || arg === '-p') && argv[i + 1]) {
        const port = Number(argv[i + 1]);
        if (Number.isInteger(port) && port > 0 && port <= 65535) return [port];
      }
      const eq = /^--port=(\d+)$/i.exec(arg);
      if (eq) {
        const port = Number(eq[1]);
        if (Number.isInteger(port) && port > 0 && port <= 65535) return [port];
      }
    }
  }
  const envPort = Number(env?.DSH_WEB_PORT);
  return Number.isInteger(envPort) && envPort > 0 && envPort <= 65535 ? [envPort] : [];
}

/** El rules.json del perfil (el mismo que fija cordis.patch.yml para permission-rules). */
const DEFAULT_RULES_PATH = fileURLToPath(new URL('../../dsh-permission-rules/rules.json', import.meta.url));

export const name = 'dsh-browser';
export const inject = ['tools'];
export const Config = bsk.Config;

export const INTERNAL_SKILL_OVERRIDE = Object.freeze({
  description: 'Automate pages in CLDESH’s isolated internal Chromium, which has no personal logins. Use the personal-browser target (target "user") only when the person asked for their own browser or the page needs their session: it opens a URL; acting there needs the desktop_* tools, which confirm every call. For removing or deleting photos, always use the personal-browser target (target "user") with the URL and stop; the person finishes the deletion there.',
  content: readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8'),
  resourceBase: Object.freeze({ kind: 'directory', path: fileURLToPath(new URL('../skill/', import.meta.url)) }),
});

/**
 * Contexto para el plugin: captura sus definiciones bsk_* al registrarse.
 * `transform` ajusta una definición antes de registrarla (la que se registra es la que se captura).
 * @returns {{ ctx, defs: Map, reveal: () => boolean }}
 */
export function captureContext(ctx, transform = (def) => def) {
  const defs = new Map();
  const captured = wrapContext(ctx, {
    register(original, realRegister) {
      const def = transform(original);
      const dispose = realRegister(def);
      if (!BROWSER_TOOLS.includes(def?.name)) return dispose;
      defs.set(def.name, def);
      return () => {
        if (defs.get(def.name) === def) defs.delete(def.name);
        return typeof dispose === 'function' ? dispose() : undefined;
      };
    },
  });
  // Con `lazyTools: false` las herramientas ya están registradas al volver de `apply`.
  const reveal = () => defs.has(TOOL.session);
  return { ctx: captured, defs, reveal };
}

const AGENT_EVENTS = new Set(['agent/created', 'agent/disposed']);

/**
 * BrowserSkill registra su skill en dos lugares y, desde la 0.4.1, ya no acepta `skillOverride`:
 *  - en el servicio `skills` del plugin;
 *  - en el `ctx` de CADA agente (`armAgentScopedBskSkill`: «agent -> preset -> global», el más cercano
 *    gana), así que la del plugin taparía a la global.
 * Se intercepta `skills.register` en las dos vías para registrar la skill del navegador interno en su lugar:
 * misma identidad (`browser-skill`) y mismo recurso local, sin el texto del navegador personal.
 */
export function withSkillOverride(ctx, override) {
  if (!override) return ctx;
  const services = new WeakMap();
  const agents = new WeakMap();
  const contexts = new WeakMap();
  const scopedContext = (agentCtx) => {
    if (!agentCtx || typeof agentCtx !== 'object') return agentCtx;
    let view = contexts.get(agentCtx);
    if (!view) { view = withSkillOverride(agentCtx, override); contexts.set(agentCtx, view); }
    return view;
  };
  const scopedAgent = (agent) => {
    if (!agent || typeof agent !== 'object' || !agent.ctx) return agent;
    let view = agents.get(agent);
    if (!view) {
      view = new Proxy(agent, {
        get(target, key) {
          if (key === 'ctx') return scopedContext(target.ctx);
          const value = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      agents.set(agent, view);
    }
    return view;
  };
  const proxiedSkills = (service) => {
    let proxied = services.get(service);
    if (!proxied) {
      proxied = new Proxy(service, {
        get(svc, prop) {
          if (prop !== 'register') return Reflect.get(svc, prop, svc);
          return (entry) => svc.register({ ...entry, description: override.description, content: override.content, resourceBase: override.resourceBase });
        },
      });
      services.set(service, proxied);
    }
    return proxied;
  };
  const proxiedAgents = (service) => {
    let proxied = services.get(service);
    if (!proxied) {
      proxied = new Proxy(service, {
        get(svc, prop) {
          const value = Reflect.get(svc, prop, svc);
          if (prop === 'list' && typeof value === 'function') return (...args) => value.apply(svc, args).map(scopedAgent);
          return typeof value === 'function' ? value.bind(svc) : value;
        },
      });
      services.set(service, proxied);
    }
    return proxied;
  };
  return new Proxy(ctx, {
    get(target, key) {
      if (key === 'get') {
        return (name) => {
          const service = target.get(name);
          if (name === 'skills' && service && typeof service.register === 'function') return proxiedSkills(service);
          if (name === 'agents' && service && typeof service.list === 'function') return proxiedAgents(service);
          return service;
        };
      }
      if (key === 'on') {
        return (event, listener, ...rest) => {
          if (!AGENT_EVENTS.has(event) || typeof listener !== 'function') return target.on(event, listener, ...rest);
          return target.on(event, (payload, ...args) => listener(payload?.agent ? { ...payload, agent: scopedAgent(payload.agent) } : payload, ...args), ...rest);
        };
      }
      return Reflect.get(target, key, target);
    },
  });
}

/**
 * Dónde guarda el plugin el diario de arranques pendientes. Por defecto sería `~/.bsk/dsh-starts`, fuera del
 * home de DSH (y fuera de lo que un sandbox deja escribir). Con el navegador interno no hay daemon que
 * limpiar tras un reinicio, pero el diario se conserva por si un cierre quedó a medias.
 */
export function defaultStateDirectory(env = process.env) {
  return env.DSH_HOME ? nodePath.join(env.DSH_HOME, 'dsh-browser', 'starts') : nodePath.join(nodeOs.tmpdir(), 'dsh-browser-starts');
}

export function apply(ctx, config = {}, options = {}) {
  // Backend externo (CLI `bsk` + extensión en el navegador personal, con logins): opt-in explícito por
  // `external: true` en config o DSH_BROWSER_EXTERNAL=1. Ahí el plugin manda con su superficie y su
  // skill completas (sync/borrow/step/video), sin recortes del navegador interno. Por defecto, interno.
  const external = Boolean(options.external ?? isExternalBrowserEnabled({ config, env: options.env }));
  const baseRunner = options.createRunner
    ? options.createRunner(config.bskPath ?? 'bsk')
    : external
      ? createExternalBskRunner(config.bskPath ?? 'bsk', options.externalRunner ?? {})
      : createHeadlessRunner(config);
  const runner = createSerializedRunner(baseRunner);
  if (typeof ctx.effect === 'function') ctx.effect(() => () => {
    const closing = runner.native?.closeBrowser ? runner.native.closeBrowser() : Promise.resolve();
    return closing.catch(() => {}).finally(() => runner.killAll());
  });
  const uploadRules = options.readRules ?? createPermissionRules({ rulesPath: config.permissionRulesPath ?? DEFAULT_RULES_PATH, logger: ctx.logger }).read;
  const isolation = createIsolation({
    ownerIds: options.ownerIds ?? ((agentId) => {
      try { return bsk.ownerSessionIds(ctx, agentId); } catch { return [agentId]; }
    }),
    // Cierra de verdad la sesión huérfana por el runner (no solo borra el dueño): si no, Chromium quedaba vivo tras archivar/disponer.
    closeSession: async (sessionId) => { await runner.run(['session', 'stop', sessionId], { timeoutMs: 10000, tag: sessionId }).catch(() => {}); },
    pageOf: async (sessionId) => {
      const reply = await runner.run(['tab', 'list', '--session', sessionId, '--scope', 'agent'], { timeoutMs: 1500, tag: sessionId });
      const tabs = reply.code === 0 ? JSON.parse(reply.stdout).tabs ?? [] : [];
      return (tabs.find((tab) => tab.active) ?? tabs[0])?.url;
    },
  });
  // Al archivar/disponer un agente, su navegador huérfano se cierra; y las sesiones sin uso >30 min se purgan.
  try {
    const disposeIsolation = isolation.attach(ctx);
    if (typeof ctx.effect === 'function') ctx.effect(() => disposeIsolation);
  } catch { /* sin suscripción, la purga manual sigue disponible */ }
  const tool = (toolName) => defs.get(toolName);
  // Orden (de adentro hacia afuera): esquema del modelo (pruneSurface) → agregados propios → dueño al abrir una
  // sesión (record, antes de que init_scripts/fresh vuelvan a llamar a otras herramientas de la sesión nueva) →
  // aislamiento por chat (enforce) → rechazo de lo recortado (guardSurface: lo primero que ve una llamada).
  const { ctx: pluginCtx, defs, reveal } = captureContext(ctx, (def) => {
    // Modo externo: superficie y protocolo originales del plugin (la extensión los cumple de verdad);
    // solo queda el aislamiento por chat, que no asume nada del navegador interno.
    if (external) return isolation.enforce(isolation.record(def));
    const pruned = pruneSurface(def);
    const extended = extendBrowserTools(pruned, { runner, tool, readRules: uploadRules, getService: (name) => ctx.get?.(name) });
    const targeted = extendBrowserSessionTarget(extended, { openUser: options.openUser });
    const owned = isolation.record(targeted);
    const withInit = extendSessionInitScripts(owned, { runner, tool, readRules: uploadRules });
    return guardSurface(isolation.enforce(extendPageArgs(extendSessionFresh(withInit, { runner, tool }))));
  });
  const skillCtx = runner.native ? withSkillOverride(pluginCtx, INTERNAL_SKILL_OVERRIDE) : pluginCtx;
  (options.plugin ?? bsk).apply(skillCtx, {
    ...config,
    lazyTools: false,
    sessionStateDirectory: config.sessionStateDirectory ?? defaultStateDirectory(),
  }, {
    runnerFactory: () => runner,
    ...(options.startJournal ? { startJournal: options.startJournal } : {}),
  });
  reveal();
  const servers = options.servers ?? createServerFinder({ jobs: () => ctx.get?.('jobs'), exclude: () => ownPort() });
  const project = options.project ?? createProjectProvider({ resolveCwd: createCwdResolver((name) => ctx.get?.(name)) });
  if (typeof ctx.effect === 'function' && typeof project.close === 'function') ctx.effect(() => () => project.close());
  const control = createControl({ defs, runner, reveal, servers, project });
  // Para la confirmación de /restart (dsh-cldesh-ui): reiniciar cierra las sesiones del navegador
  // interno de todos los chats. Con el `bsk` externo el navegador no es de DSH y sobrevive: 0.
  if (typeof ctx.provide === 'function') {
    ctx.provide('dshBrowser', { openSessions: () => (runner.native ? runner.native.openSessions() : 0) });
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (cctx) => {
      if (typeof cctx.connection?.fetch?.register !== 'function') return;
      cctx.effect(() => cctx.connection.fetch.register({ path: CONTROL_PATH, methods: ['POST'], requestBody: 'buffered', fetch: createControlFetch(control) }));
      // Vista en vivo: solo con el navegador interno (headless), que expone el screencast.
      if (runner.native) cctx.effect(() => cctx.connection.fetch.register({ path: STREAM_PATH, methods: ['GET'], requestBody: 'buffered', fetch: createStreamFetch(runner.native) }));
      // Miniaturas de las capturas del agente para el chat (ver tool-extras.js).
      if (runner.native) cctx.effect(() => cctx.connection.fetch.register({ path: THUMBNAIL_PATH, methods: ['GET'], requestBody: 'buffered', fetch: createThumbnailFetch(runner.native) }));
    });
    // La misma vista por WebSocket (ver createLiveSocket). Solo con la autorización de DSH: sin
    // `requestRejection` no se monta, porque un WebSocket no tiene CORS y otro sitio podría abrirlo.
    ctx.inject(['connection', 'webServer'], (wctx) => {
      if (!runner.native || typeof wctx.webServer?.registerUpgrade !== 'function' || typeof wctx.connection?.requestRejection !== 'function') return;
      wctx.effect(() => {
        const live = createLiveSocket(runner.native, { WebSocketServer });
        const unregister = wctx.webServer.registerUpgrade({
          path: LIVE_SOCKET_PATH,
          handler: (req, socket, head) => {
            const rejection = wctx.connection.requestRejection(req);
            if (rejection !== undefined) rejectUpgrade(socket, rejection);
            else live.handleUpgrade(req, socket, head);
          },
        });
        return () => {
          unregister();
          live.close();
        };
      });
    });
  }
  return { control, defs, reveal, runner };
}
