// Host (server) half of dsh-providers: account connection for the native Claude Code / Codex
// CLIs, pi-ai OAuth flows through the DSH authorization seam, API-key provider connection,
// provider catalog and model metadata. Exposed as polled RPC routes under /api/dsh-providers/.
//
// Host services used (G = global @deepseek-ai install, read-only reference):
//   connection.fetch.register({path, methods, requestBody, fetch})   dsh-client-connection lib/index.js:546-550, 583-596
//   ctx.authorization.begin/describe/cancel                          dsh-authorization lib/index.js:96-160
//   ctx.credentials.describe/set/unset/describeRecord/deleteRecord   dsh-credentials lib/types/index.d.ts (CredentialProvider)
//   ctx.llm.listProviders/listConfigurableProviders/listModels/
//          discoverModels/resolveModelInfo                           dsh-llm lib/index.js:1846, 1905, 1942, 2018, 2043
//   ctx.settings.get/mutate                                          dsh-settings lib/types/index.d.ts
// Everything except `connection` is read with ctx.get() at call time, so a missing service only
// disables the feature that needs it.
//
// Safety: children run with shell:false, windowsHide, a fresh temp cwd and an env without
// ANTHROPIC*/CLAUDE* variables; output is parsed, never logged verbatim; pasted codes and API
// keys go straight to stdin / the credential service and are never stored, logged or returned.
import { spawn as nodeSpawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ACCOUNT_IDS, DEFAULT_TIMEOUTS, MAX_OUTPUT, MESSAGES, PI_OAUTH_EXCLUDED, PI_OAUTH_IDS, PI_SCOPE, ProvidersError,
  STATUS_CACHE_MS, TEST_COOLDOWN_MS, URL_ALLOWLISTS, CODEX_SUBSCRIPTION_RECORD, CODEX_SUBSCRIPTION_REF, authPolicy,
  childEnv, clip, credentialKey, delay, errorResult, firstAllowedUrl, invalid, isCredentialKeySegment, mapErrorText,
  parseClaudeStatus, parseClaudeTest, parseCodexDevice, parseCodexStatus, parseCodexTest, payloadObject, redact,
  requireString, safe, stripAnsi, validateLoginCode, validatePromptAnswer, validateUrl,
} from './helpers.js';
import { defaultKillTree, defaultLoadPiCatalog, resolveNativeBinary } from './native.js';
import { withholdSubscriptionLogin } from './subscription-guard.js';
import { createCatalog } from './catalog.js';
import { createExternalViews } from './external.js';
import { registerRoutes } from './transport.js';

export const name = 'providers';
export const inject = ['connection'];

// Partido en módulos (antes 1865 líneas); se reexporta todo para no cambiar la API del paquete.
export * from './helpers.js';
export { resolveNativeBinary } from './native.js';
export { createRouteFetch, MAX_BODY_BYTES, readJsonBody, registerRoutes, validateRequestEnvelope } from './transport.js';

const TERMINAL = new Set(['authenticated', 'failed', 'cancelled']);

const ACCOUNT_META = {
  'claude-code': { label: 'Claude Code', kind: 'native', unlocks: 'Subagentes nativos de Claude Code (subagent_claude_*) con tu plan de Claude.' },
  codex: { label: 'Codex', kind: 'native', unlocks: 'Subagentes nativos de Codex (subagent_codex*) con tu plan de ChatGPT.' },
  chatgpt: { label: 'ChatGPT', kind: 'dsh', unlocks: 'Modelos de ChatGPT como modelos de chat y subagentes de CLDESH.' },
  'pi:openrouter': { label: 'OpenRouter', kind: 'pi', unlocks: 'Modelos de OpenRouter en Modelos y como subagentes.' },
  'pi:kimi-coding': { label: 'Kimi For Coding', kind: 'pi', unlocks: 'Modelos de Kimi For Coding en Modelos y como subagentes.' },
  'pi:xai': { label: 'xAI (Grok)', kind: 'pi', unlocks: 'Modelos de xAI en Modelos y como subagentes.' },
  'pi:github-copilot': { label: 'GitHub Copilot', kind: 'pi', unlocks: 'Modelos de GitHub Copilot en Modelos y como subagentes.' },
  'anthropic-oauth': { label: 'Claude Pro/Max como modelo directo', kind: 'info', unlocks: 'No disponible.' },
};

/**
 * Build the host core. All side-effecting dependencies are injectable for tests.
 * @param {object} deps
 * @param {(name:string)=>any} [deps.getService] - ctx.get
 * @param {Function} [deps.spawn] - child_process.spawn-compatible
 * @param {(kind:'claude'|'codex')=>string|undefined} [deps.resolveBinary]
 * @param {(child:any)=>void} [deps.killTree]
 * @param {()=>Promise<string>} [deps.makeTempDir]
 * @param {(dir:string)=>Promise<void>} [deps.removeTempDir]
 * @param {()=>number} [deps.now]
 * @param {object} [deps.timeouts]
 * @param {object} [deps.logger]
 * @param {()=>Promise<{providers:any[], models:(id:string)=>any[]}>} [deps.loadPiCatalog]
 * @param {Record<string,string|undefined>} [deps.env]
 * @param {string} [deps.platform]
 */
export function createProvidersHost(deps = {}) {
  const getService = deps.getService ?? (() => undefined);
  const spawn = deps.spawn ?? nodeSpawn;
  const resolveBinary = deps.resolveBinary ?? ((kind) => resolveNativeBinary(kind));
  const killTree = deps.killTree ?? defaultKillTree;
  const makeTempDir = deps.makeTempDir ?? (() => mkdtemp(join(tmpdir(), 'dsh-providers-')));
  const removeTempDir = deps.removeTempDir ?? ((dir) => rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {}));
  const now = deps.now ?? (() => Date.now());
  const timeouts = { ...DEFAULT_TIMEOUTS, ...(deps.timeouts ?? {}) };
  const logger = deps.logger;
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const loadPiCatalog = deps.loadPiCatalog ?? defaultLoadPiCatalog;
  const getExternalAgents = deps.getExternalAgents ?? (() => getService('externalAgents'));

  const flows = new Map(); // id -> flow
  const children = new Set();
  const statusCache = new Map(); // id -> { at, view }
  const statusInFlight = new Map(); // id -> promise
  const statusGeneration = new Map(); // id -> número de la última consulta pedida
  const tests = new Map(); // id -> { running, finishedAt }
  let piCatalogPromise;
  let disposed = false;

  const log = (level, message, ...args) => {
    try {
      logger?.[level]?.(message, ...args.map((arg) => redact(String(arg))));
    } catch { /* logging never breaks a request */ }
  };

  /**
   * Catálogo del adaptador de modelos, memoizado.
   *
   * Un fallo o un catálogo vacío **no** se memorizan: antes `piCatalogPromise` guardaba para siempre el
   * resultado del primer intento, así que si el paquete aún no había publicado sus rutas cuando este
   * plugin arrancó, el servidor se quedaba con «no hay proveedores» hasta reiniciar. Ahora se limpia la
   * promesa para que el siguiente intento vuelva a preguntar; quien llamó recibe igual un catálogo vacío
   * y sigue funcionando.
   */
  const emptyPiCatalog = () => ({ providers: [], models: () => [] });
  const piCatalog = () => {
    if (piCatalogPromise === undefined) {
      piCatalogPromise = Promise.resolve().then(loadPiCatalog).then(
        (value) => {
          // Una sola lectura de `providers`: el catálogo real lo expone con un getter que arma la lista
          // y leerlo dos veces duplicaba ese trabajo dentro de la misma petición.
          const raw = value?.providers;
          const providers = Array.isArray(raw) ? raw : [];
          if (providers.length === 0) {
            // Sin rutas no hay nada que memorizar: el próximo pedido vuelve a intentarlo.
            piCatalogPromise = undefined;
            return emptyPiCatalog();
          }
          return { providers, models: typeof value.models === 'function' ? value.models : () => [] };
        },
        (error) => {
          log('warn', 'dsh-providers: no se pudo leer el catálogo de modelos: %s', error?.message);
          piCatalogPromise = undefined;
          return emptyPiCatalog();
        },
      );
    }
    return piCatalogPromise;
  };

  // child processes

  async function startChild(kind, args, { launch } = {}) {
    const bin = resolveBinary(kind);
    if (!bin) throw new ProvidersError('not_installed', kind === 'claude' ? 'No se encontró Claude Code en este equipo.' : 'No se encontró Codex en este equipo.');
    const cwd = await makeTempDir();
    let child;
    try {
      child = launch
        ? launch(bin, cwd)
        : spawn(bin, args, { cwd, env: childEnv(env), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      await removeTempDir(cwd);
      throw new ProvidersError('spawn_failed', mapErrorText(error?.message, 'No se pudo iniciar el proceso.'));
    }
    children.add(child);
    let output = '';
    let stdout = '';
    let stderr = '';
    const listeners = new Set();
    let done = false;
    const onData = (which) => (chunk) => {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      if (output.length < MAX_OUTPUT) output += text;
      if (which === 'out' && stdout.length < MAX_OUTPUT) stdout += text;
      if (which === 'err' && stderr.length < MAX_OUTPUT) stderr += text;
      for (const listener of listeners) {
        try { listener(output, text); } catch (error) { log('warn', 'dsh-providers: output listener failed: %s', error?.message); }
      }
    };
    child.stdout?.on('data', onData('out'));
    child.stderr?.on('data', onData('err'));
    child.stdin?.on?.('error', () => {});
    const exited = new Promise((resolve) => {
      let settled = false;
      let exitTimer;
      const finish = (code, error) => {
        if (settled) return;
        settled = true;
        done = true;
        if (exitTimer) clearTimeout(exitTimer);
        children.delete(child);
        removeTempDir(cwd);
        resolve({ code, error, output, stdout, stderr });
      };
      child.on('error', (error) => finish(null, error));
      child.on('close', (code) => finish(code));
      child.on('exit', (code) => {
        exitTimer = setTimeout(() => finish(code), 400);
        exitTimer.unref?.();
      });
    });
    return {
      child,
      exited,
      onOutput(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      get output() { return output; },
      get done() { return done; },
      write(text) {
        try {
          child.stdin?.write(text);
          return true;
        } catch {
          return false;
        }
      },
      kill() { if (!done) killTree(child); },
    };
  }

  /** Abre el binario oficial en su propia ventana de terminal; su entrada y su salida no pasan por CLDESH. */
  function startTerminal(kind, args) {
    if (platform !== 'win32') throw new ProvidersError('unsupported', MESSAGES.claudeTerminal);
    return startChild(kind, args, {
      launch: (bin, cwd) => {
        // `"` y `%` romperían la línea de cmd; ninguna instalación normal los lleva en la ruta.
        if (/["%]/u.test(bin)) throw new Error('ruta no admitida');
        const line = `"start "Claude Code: inicio de sesión" /wait "${bin}" ${args.join(' ')}"`;
        return spawn(env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', line], { cwd, env: childEnv(env), shell: false, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' });
      },
    });
  }

  /** Run a short command to completion with a timeout. */
  async function runCommand(kind, args, timeoutMs) {
    const handle = await startChild(kind, args);
    try { handle.child.stdin?.end?.(); } catch { /* ignore */ }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      handle.kill();
    }, timeoutMs);
    timer.unref?.();
    const result = await handle.exited;
    clearTimeout(timer);
    return { ...result, timedOut };
  }

  // accounts

  /** Labels of pi-ai logins found in `authorization.list()` that ACCOUNT_META does not name. */
  const discoveredPi = new Map();

  /**
   * pi-ai providers with an OAuth login in this installation: the fixed list plus whatever the
   * authorization seam lists under the `llm-pi-ai` scope (pi-ai 1.5 added Meta and Radius). A
   * newer pi-ai login therefore shows up as a card without a code change, and nothing is shown
   * that the seam cannot actually run.
   */
  function piOauthIds() {
    const ids = [...PI_OAUTH_IDS];
    const authorization = getService('authorization');
    let listed;
    try {
      listed = typeof authorization?.list === 'function' ? authorization.list() : undefined;
    } catch {
      listed = undefined;
    }
    for (const entry of Array.isArray(listed) ? listed : []) {
      const key = typeof entry?.key === 'string' ? entry.key : '';
      if (!key.startsWith(`${PI_SCOPE}/`)) continue;
      const id = key.slice(PI_SCOPE.length + 1);
      if (!isCredentialKeySegment(id) || PI_OAUTH_EXCLUDED.includes(id) || ids.includes(id)) continue;
      if (!Array.isArray(entry.methods) || !entry.methods.some((method) => method?.id === 'oauth')) continue;
      const label = typeof entry.label === 'string' && entry.label.trim() ? clip(entry.label, 60) : id;
      discoveredPi.set(id, label);
      ids.push(id);
    }
    return ids;
  }

  function accountIds() {
    return ['claude-code', 'codex', 'chatgpt', ...piOauthIds().map((id) => `pi:${id}`), 'anthropic-oauth'];
  }

  function accountMeta(id) {
    if (ACCOUNT_META[id]) return ACCOUNT_META[id];
    if (id.startsWith('pi:') && discoveredPi.has(id.slice(3))) {
      const label = discoveredPi.get(id.slice(3));
      return { label, kind: 'pi', unlocks: `Modelos de ${label} en Modelos y como subagentes.` };
    }
    return undefined;
  }

  function baseView(id) {
    const meta = accountMeta(id) ?? { label: id, kind: 'pi', unlocks: '' };
    return { id, label: meta.label, kind: meta.kind, state: 'unknown', unlocks: meta.unlocks, actions: [] };
  }

  async function claudeView() {
    const view = baseView('claude-code');
    if (!resolveBinary('claude')) return { ...view, state: 'error', reason: 'not_installed', error: 'No se encontró Claude Code en este equipo.', actions: [] };
    const result = await runCommand('claude', ['auth', 'status', '--json'], timeouts.status);
    if (result.timedOut) return { ...view, state: 'error', error: MESSAGES.timeout, actions: ['login'] };
    if (result.error) return { ...view, state: 'error', error: mapErrorText(result.error.message), actions: ['login'] };
    const parsed = parseClaudeStatus(result.stdout || result.output, result.code);
    return withActions({ ...view, ...parsed }, 'native');
  }

  async function codexView() {
    const view = baseView('codex');
    if (!resolveBinary('codex')) return { ...view, state: 'error', reason: 'not_installed', error: 'No se encontró Codex en este equipo.', actions: [] };
    const result = await runCommand('codex', ['login', 'status'], timeouts.status);
    if (result.timedOut) return { ...view, state: 'error', error: MESSAGES.timeout, actions: ['login', 'login-device'] };
    if (result.error) return { ...view, state: 'error', error: mapErrorText(result.error.message), actions: ['login', 'login-device'] };
    const parsed = parseCodexStatus(result.output, result.code);
    const out = withActions({ ...view, ...parsed }, 'native');
    if (out.state !== 'connected') out.actions = ['login', 'login-device'];
    return out;
  }

  function withActions(view, kind) {
    if (kind === 'native') {
      view.actions = view.state === 'connected' ? ['test', 'logout'] : ['login'];
    }
    if (view.identity && Object.keys(view.identity).length === 0) delete view.identity;
    return view;
  }

  async function chatgptView() {
    const view = { ...baseView('chatgpt'), actions: ['open-settings'], note: 'Se gestiona en Ajustes → ChatGPT (Codex).' };
    const credentials = getService('credentials');
    if (!credentials) return view;
    const [record, ref] = await Promise.all([
      safe(() => credentials.describeRecord?.(CODEX_SUBSCRIPTION_RECORD)),
      safe(() => credentials.describe?.(CODEX_SUBSCRIPTION_REF)),
    ]);
    const connected = record?.configured === true || ref?.configured === true;
    return { ...view, state: connected ? 'connected' : 'disconnected' };
  }

  async function piView(id) {
    const providerId = id.slice(3);
    const view = baseView(id);
    const { policy, note } = authPolicy(providerId, 'oauth');
    if (policy === 'review') view.note = note;
    const authorization = getService('authorization');
    const credentials = getService('credentials');
    const key = credentialKey(PI_SCOPE, providerId);
    const entry = authorization ? await safe(() => authorization.describe(key)) : undefined;
    const hasOauth = Array.isArray(entry?.methods) && entry.methods.some((m) => m?.id === 'oauth');
    const record = credentials ? await safe(() => credentials.describeRecord(key)) : undefined;
    if (record?.configured === true) {
      view.state = 'connected';
      view.identity = { method: record.kind === 'api-key' ? 'Clave API' : 'OAuth' };
      view.actions = typeof credentials?.deleteRecord === 'function' ? ['logout'] : [];
      if (view.actions.length === 0) view.note = MESSAGES.piLogout;
      return view;
    }
    if (!hasOauth) {
      view.state = 'unknown';
      view.reason = 'no_method';
      view.note = 'El inicio de sesión de este proveedor no está disponible en esta instalación.';
      return view;
    }
    if (!credentials) {
      // Sin almacén no hay dónde guardar el resultado: «Conectar» terminaría en NOT_COMMITTED.
      view.state = 'unknown';
      view.reason = 'no_store';
      view.note = 'Falta el almacén de credenciales de CLDESH. Reinicia CLDESH para conectar esta cuenta.';
      return view;
    }
    view.state = 'disconnected';
    view.reason = 'missing_credential';
    view.actions = ['login'];
    return view;
  }

  async function infoView() {
    const view = { ...baseView('anthropic-oauth'), note: MESSAGES.anthropicInfo };
    const credentials = getService('credentials');
    const record = credentials ? await safe(() => credentials.describeRecord?.(credentialKey(PI_SCOPE, 'anthropic'))) : undefined;
    if (record?.configured === true && record.kind !== 'api-key') view.note = MESSAGES.anthropicStored;
    return view;
  }

  async function computeAccount(id) {
    if (id === 'claude-code') return claudeView();
    if (id === 'codex') return codexView();
    if (id === 'chatgpt') return chatgptView();
    if (id === 'anthropic-oauth') return infoView();
    if (id.startsWith('pi:')) return piView(id);
    throw new ProvidersError('unknown_account', 'Cuenta desconocida.');
  }

  async function accountView(id, force = false) {
    const cached = statusCache.get(id);
    if (!force && cached && now() - cached.at < STATUS_CACHE_MS) return cached.view;
    if (!force && statusInFlight.has(id)) return statusInFlight.get(id);
    // Cada consulta lleva su generación: una consulta forzada (tras un login o logout) deja vieja a la
    // que ya estaba en curso. Antes la vieja, al terminar después, pisaba la caché con el estado de
    // antes del cambio y su `finally` borraba del mapa la consulta nueva.
    const generation = (statusGeneration.get(id) ?? 0) + 1;
    statusGeneration.set(id, generation);
    const promise = (async () => {
      try {
        const view = await computeAccount(id);
        if (statusGeneration.get(id) === generation) statusCache.set(id, { at: now(), view });
        return view;
      } catch (error) {
        log('warn', 'dsh-providers: status for %s failed: %s', id, error?.message);
        return { ...baseView(id), state: 'error', error: error instanceof ProvidersError ? error.message : mapErrorText(error?.message), actions: id === 'codex' ? ['login', 'login-device'] : id === 'claude-code' ? ['login'] : [] };
      } finally {
        if (statusInFlight.get(id) === promise) statusInFlight.delete(id);
      }
    })();
    statusInFlight.set(id, promise);
    return promise;
  }

  // Invalidar también deja vieja la consulta en curso: su resultado es de antes del cambio y no debe
  // volver a la caché ni servirse a quien pregunte después.
  const invalidate = (id) => {
    for (const key of id === undefined ? [...new Set([...statusCache.keys(), ...statusInFlight.keys()])] : [id]) {
      statusCache.delete(key);
      statusInFlight.delete(key);
      statusGeneration.set(key, (statusGeneration.get(key) ?? 0) + 1);
    }
  };

  async function accountsStatus(payload) {
    const force = payload.force === true;
    const accounts = await Promise.all(accountIds().map((id) => accountView(id, force)));
    return { accounts };
  }

  function assertAccountId(payload) {
    const id = requireString(payload, 'id');
    if (!accountIds().includes(id)) {
      if (id === 'pi:anthropic') throw new ProvidersError('blocked', MESSAGES.anthropicBlocked);
      throw new ProvidersError('unknown_account', 'Cuenta desconocida.', [{ path: ['id'], message: 'Cuenta desconocida.' }]);
    }
    return id;
  }

  // login flows

  function publicFlow(flow) {
    if (!flow) return null;
    const v = flow.view;
    const out = { id: v.id, flowId: v.flowId, phase: v.phase };
    if (v.authUrl) out.authUrl = v.authUrl;
    if (v.deviceCode) out.deviceCode = v.deviceCode;
    if (v.prompt) out.prompt = v.prompt;
    if (v.message) out.message = v.message;
    if (typeof v.expiresAt === 'number') out.expiresAt = v.expiresAt;
    if (Array.isArray(v.options)) out.options = v.options.map((o) => ({ id: o.id, label: o.label }));
    return out;
  }

  function newFlow(id) {
    const flow = {
      view: { id, flowId: randomUUID(), phase: 'starting' },
      handle: undefined,
      timer: undefined,
      cleanup: [],
      set(patch) {
        if (TERMINAL.has(flow.view.phase)) return;
        flow.view = { ...flow.view, ...patch };
        if (TERMINAL.has(flow.view.phase)) flow.finish();
      },
      finish() {
        if (flow.timer) clearTimeout(flow.timer);
        flow.timer = undefined;
        for (const fn of flow.cleanup.splice(0)) {
          try { fn(); } catch { /* ignore */ }
        }
      },
      cancel: () => {},
      submit: () => { throw new ProvidersError('invalid_state', 'Este paso no admite un código.'); },
    };
    return flow;
  }

  function terminate(flow, phase, message) {
    if (!flow || TERMINAL.has(flow.view.phase)) return false;
    flow.cancel();
    flow.set({ phase, ...(message ? { message } : {}), prompt: undefined, options: undefined });
    return true;
  }

  function armTimeout(flow, ms) {
    flow.timer = setTimeout(() => terminate(flow, 'failed', MESSAGES.timeout), ms);
    flow.timer.unref?.();
  }

  /**
   * Anthropic solo admite la suscripción dentro de su binario oficial y sin intermediarios: la persona
   * inicia sesión en la ventana de Claude Code y CLDESH no ve ni la dirección ni el código.
   */
  async function startClaudeLogin(flow) {
    const handle = await startTerminal('claude', ['auth', 'login', '--claudeai']);
    if (disposed || TERMINAL.has(flow.view.phase)) { handle.kill(); return; }
    flow.handle = handle;
    flow.cancel = () => handle.kill();
    flow.cleanup.push(() => handle.kill());
    flow.set({ phase: 'waiting_terminal' });
    handle.exited.then(async (result) => {
      if (TERMINAL.has(flow.view.phase)) return;
      flow.set({ phase: 'verifying' });
      invalidate('claude-code');
      // El código de salida de `start /wait` no es fiable: la sesión se comprueba en el propio Claude Code.
      const view = result.error ? undefined : await claudeView();
      if (view?.state === 'connected') flow.set({ phase: 'authenticated', message: 'Sesión iniciada.' });
      else flow.set({ phase: 'failed', message: result.error ? MESSAGES.claudeTerminal : view.state === 'error' && view.error ? view.error : MESSAGES.claudeNotFinished });
    }).catch((error) => flow.set({ phase: 'failed', message: mapErrorText(error?.message, MESSAGES.generic) }));
  }

  async function startCodexLogin(flow, method) {
    const args = method === 'device' ? ['login', '--device-auth'] : ['login'];
    const handle = await startChild('codex', args);
    if (disposed || TERMINAL.has(flow.view.phase)) { handle.kill(); return; }
    flow.handle = handle;
    flow.cancel = () => handle.kill();
    const off = handle.onOutput((output) => {
      if (TERMINAL.has(flow.view.phase)) return;
      if (method === 'device') {
        if (/device code (?:login|auth\w*) is not enabled/i.test(output)) {
          terminate(flow, 'failed', MESSAGES.deviceDisabled);
          return;
        }
        const { url, code } = parseCodexDevice(output);
        if (url && code && flow.view.phase !== 'waiting_device') {
          flow.set({ phase: 'waiting_device', authUrl: url, deviceCode: code, expiresAt: now() + 15 * 60_000 });
        }
      } else if (!flow.view.authUrl) {
        const url = firstAllowedUrl(output, URL_ALLOWLISTS.codex);
        if (url) flow.set({ phase: 'waiting_browser', authUrl: url });
      }
      if (/successfully logged in/i.test(output)) flow.set({ phase: 'verifying' });
    });
    flow.cleanup.push(off, () => handle.kill());
    handle.exited.then((result) => {
      if (TERMINAL.has(flow.view.phase)) return;
      invalidate('codex');
      if (result.code === 0) flow.set({ phase: 'authenticated', message: 'Sesión iniciada.' });
      else flow.set({ phase: 'failed', message: mapErrorText(result.error?.message ?? result.output, 'No se pudo iniciar sesión en Codex.') });
    });
  }

  async function startPiLogin(flow, providerId, previous) {
    if (providerId === 'anthropic' || authPolicy(providerId, 'oauth').policy === 'blocked') {
      throw new ProvidersError('blocked', MESSAGES.anthropicBlocked);
    }
    if (!piOauthIds().includes(providerId)) throw new ProvidersError('unsupported', 'Este proveedor no ofrece inicio de sesión desde este panel.');
    const authorization = getService('authorization');
    if (!authorization) throw new ProvidersError('unavailable', 'El servicio de autorización de CLDESH no está disponible.');
    const key = credentialKey(PI_SCOPE, providerId);
    const entry = await safe(() => authorization.describe(key));
    if (disposed || TERMINAL.has(flow.view.phase)) return;
    if (!entry || !entry.methods?.some((m) => m?.id === 'oauth')) {
      throw new ProvidersError('unavailable', 'Este proveedor no ofrece inicio de sesión en esta instalación.');
    }
    if (entry.inFlight) {
      authorization.cancel(key);
      if (previous?.run) await Promise.race([previous.run.catch(() => {}), delay(2_000)]);
      if (disposed || TERMINAL.has(flow.view.phase)) return;
    }
    const controller = new AbortController();
    let pending; // { resolve, reject, kind, options }
    flow.cancel = () => {
      controller.abort(new Error('cancelled'));
      try { authorization.cancel(key); } catch { /* ignore */ }
      pending?.reject(new Error('cancelled'));
      pending = undefined;
    };
    const interaction = {
      notify(notice) {
        if (TERMINAL.has(flow.view.phase) || !notice || typeof notice !== 'object') return;
        const url = typeof notice.url === 'string' ? validateUrl(notice.url, 'https') : undefined;
        const message = typeof notice.message === 'string' ? clip(redact(notice.message)) : undefined;
        const code = typeof notice.code === 'string' && notice.code.length <= 64 ? notice.code : undefined;
        if (url && code) flow.set({ phase: 'waiting_device', authUrl: url, deviceCode: code, ...(message ? { message } : {}) });
        else if (url) flow.set({ phase: 'waiting_browser', authUrl: url, ...(message ? { message } : {}) });
        else if (message) flow.set({ message });
      },
      prompt(prompt) {
        if (controller.signal.aborted) return Promise.reject(new Error('cancelled'));
        return new Promise((resolve, reject) => {
          const options = prompt?.kind === 'select' && Array.isArray(prompt.options)
            ? prompt.options.filter((o) => o && typeof o.id === 'string').map((o) => ({ id: o.id, label: clip(String(o.label ?? o.id), 120) }))
            : undefined;
          const entryPending = { resolve, reject, kind: prompt?.kind, options };
          pending = entryPending;
          const withdraw = () => {
            if (pending === entryPending) pending = undefined;
            reject(new Error('withdrawn'));
            if (flow.view.phase === 'waiting_input') flow.set({ phase: 'waiting_browser', prompt: undefined, options: undefined });
          };
          prompt?.signal?.addEventListener?.('abort', withdraw, { once: true });
          flow.set({
            phase: 'waiting_input',
            prompt: clip(redact(typeof prompt?.message === 'string' ? prompt.message : 'Introduce el valor solicitado.')),
            options,
          });
        });
      },
    };
    flow.submit = (raw) => {
      if (flow.view.phase !== 'waiting_input' || !pending) throw new ProvidersError('invalid_state', 'El inicio de sesión no está esperando una respuesta.');
      const current = pending;
      const answer = validatePromptAnswer(raw);
      if (current.kind === 'select' && !current.options?.some((o) => o.id === answer)) throw invalid('Elige una de las opciones.', ['code']);
      pending = undefined;
      flow.set({ phase: 'verifying', prompt: undefined, options: undefined });
      current.resolve(answer);
    };
    flow.cleanup.push(() => {
      if (!controller.signal.aborted) controller.abort(new Error('finished'));
    });
    flow.run = authorization.begin({ key, method: 'oauth', signal: controller.signal, interaction })
      .then(async (outcome) => {
        invalidate(`pi:${providerId}`);
        if (outcome?.status !== 'authorized') {
          flow.set({ phase: 'cancelled', prompt: undefined, options: undefined });
          return;
        }
        // La credencial OAuth sola no registra una ruta: el adaptador solo publica las de
        // `profiles()`. Si el proveedor no estaba declarado en ajustes, la cuenta quedaría
        // «Conectada» sin modelos utilizables. Se materializa su ruta vacía (sin apiKeyEnv para
        // que autentique con el registro OAuth) antes de dar el login por terminado.
        let message = 'Sesión iniciada.';
        try {
          await catalogViews.ensureProviderRoute(providerId);
        } catch (error) {
          log('warn', 'dsh-providers: ruta %s sin activar tras OAuth: %s', providerId, error?.message);
          message = 'Sesión iniciada. La cuenta quedó conectada, pero no se pudo activar el proveedor en Modelos; vuelve a intentarlo desde Proveedores.';
        }
        flow.set({ phase: 'authenticated', prompt: undefined, options: undefined, message });
      }, (error) => {
        invalidate(`pi:${providerId}`);
        if (TERMINAL.has(flow.view.phase)) return;
        const code = error?.code;
        const message = code === 'NO_FLOW' || code === 'UNKNOWN_METHOD'
          ? 'Este proveedor no ofrece inicio de sesión en esta instalación.'
          : code === 'ALREADY_IN_FLIGHT'
            ? 'Ya hay un inicio de sesión en curso para este proveedor.'
            : code === 'NOT_COMMITTED'
              ? 'El inicio de sesión terminó sin guardar la credencial.'
              : mapErrorText(error?.message, 'No se pudo iniciar sesión.');
        log('warn', 'dsh-providers: pi login %s failed: %s', providerId, error?.message);
        flow.set({ phase: 'failed', prompt: undefined, options: undefined, message });
      });
  }

  async function loginStart(payload) {
    const id = assertAccountId(payload);
    const method = payload.method ?? 'browser';
    if (method !== 'browser' && method !== 'device') throw invalid('Método no válido.', ['method']);
    if (id === 'anthropic-oauth') throw new ProvidersError('blocked', MESSAGES.anthropicBlocked);
    if (id === 'chatgpt') throw new ProvidersError('unsupported', MESSAGES.chatgptSettings);
    if (method === 'device' && id !== 'codex') throw invalid('Este proveedor no admite código de dispositivo.', ['method']);
    const previous = flows.get(id);
    if (previous) terminate(previous, 'cancelled');
    const flow = newFlow(id);
    flows.set(id, flow);
    try {
      if (id === 'claude-code') {
        armTimeout(flow, timeouts.claudeLogin);
        await startClaudeLogin(flow);
      } else if (id === 'codex') {
        armTimeout(flow, timeouts.codexLogin);
        await startCodexLogin(flow, method);
      } else {
        armTimeout(flow, timeouts.piLogin);
        await startPiLogin(flow, id.slice(3), previous);
      }
    } catch (error) {
      flow.finish();
      if (flows.get(id) === flow) flows.delete(id);
      throw error;
    }
    // Give the child / flow a moment to report its first phase without making the browser wait.
    await delay(0);
    return publicFlow(flow);
  }

  function loginStatus(payload) {
    const id = assertAccountId(payload);
    return publicFlow(flows.get(id));
  }

  function loginSubmit(payload) {
    const id = assertAccountId(payload);
    const flow = flows.get(id);
    if (!flow || TERMINAL.has(flow.view.phase)) throw new ProvidersError('no_flow', 'No hay un inicio de sesión en curso.');
    flow.submit(payload.code);
    return publicFlow(flow);
  }

  function loginCancel(payload) {
    const id = assertAccountId(payload);
    return { cancelled: terminate(flows.get(id), 'cancelled') };
  }

  // logout

  async function logout(payload) {
    const id = assertAccountId(payload);
    const flow = flows.get(id);
    if (flow) terminate(flow, 'cancelled');
    if (id === 'claude-code' || id === 'codex') {
      const result = await runCommand(id === 'claude-code' ? 'claude' : 'codex', id === 'claude-code' ? ['auth', 'logout'] : ['logout'], timeouts.logout);
      invalidate(id);
      if (result.timedOut) throw new ProvidersError('timeout', MESSAGES.timeout);
      if (result.error) throw new ProvidersError('logout_failed', mapErrorText(result.error.message, 'No se pudo cerrar la sesión.'));
      if (result.code !== 0 && !/not logged in|successfully logged out|logged out/i.test(stripAnsi(result.output))) {
        throw new ProvidersError('logout_failed', mapErrorText(result.output, 'No se pudo cerrar la sesión.'));
      }
      return accountView(id, true);
    }
    if (id.startsWith('pi:')) {
      const credentials = getService('credentials');
      if (!credentials || typeof credentials.deleteRecord !== 'function') throw new ProvidersError('unsupported', MESSAGES.piLogout);
      try {
        await credentials.deleteRecord(credentialKey(PI_SCOPE, id.slice(3)));
      } catch (error) {
        log('warn', 'dsh-providers: logout %s failed: %s', id, error?.message);
        throw new ProvidersError('logout_failed', 'No se pudo cerrar la sesión.');
      }
      invalidate(id);
      return accountView(id, true);
    }
    if (id === 'chatgpt') throw new ProvidersError('unsupported', MESSAGES.chatgptSettings);
    throw new ProvidersError('unsupported', 'Esta cuenta no admite desconexión.');
  }

  // test

  async function test(payload) {
    const id = assertAccountId(payload);
    if (id !== 'claude-code' && id !== 'codex') throw new ProvidersError('unsupported', 'Esta cuenta no admite prueba.');
    const state = tests.get(id) ?? { running: false, finishedAt: -Infinity };
    if (state.running) throw new ProvidersError('busy', MESSAGES.busy);
    if (now() - state.finishedAt < TEST_COOLDOWN_MS) throw new ProvidersError('cooldown', MESSAGES.cooldown);
    state.running = true;
    tests.set(id, state);
    const started = now();
    try {
      const result = id === 'claude-code'
        ? await runCommand('claude', ['-p', 'Reply with exactly: OK', '--model', 'haiku', '--output-format', 'json'], timeouts.test)
        : await runCommand('codex', ['exec', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-m', 'gpt-5.6-luna', '-c', 'model_reasoning_effort=low', 'Reply with exactly: OK'], timeouts.test);
      const latencyMs = Math.max(0, now() - started);
      if (result.timedOut) return { ok: false, latencyMs, message: MESSAGES.timeout };
      if (result.error) return { ok: false, latencyMs, message: mapErrorText(result.error.message) };
      const parsed = id === 'claude-code' ? parseClaudeTest(result.stdout, result.stderr, result.code) : parseCodexTest(result.stdout, result.stderr, result.code);
      return { ok: parsed.ok, latencyMs, message: parsed.message };
    } finally {
      state.running = false;
      state.finishedAt = now();
    }
  }

  // catálogo, claves API y agentes externos (catalog.js, external.js)

  const catalogViews = createCatalog({ getService, piCatalog, piOauthIds, accountView, logout, invalidate, log, discoveryMs: deps.discoveryMs, fetchImpl: deps.fetchImpl });
  const external = createExternalViews({ getService, getExternalAgents, log });

  // dispatch

  const handlers = {
    'accounts/status': accountsStatus,
    'login/start': loginStart,
    'login/status': loginStatus,
    'login/submit': loginSubmit,
    'login/cancel': loginCancel,
    logout,
    test,
    catalog: catalogViews.catalog,
    'agents/status': external.externalAgentsStatus,
    'agents/refresh': external.externalAgentsRefresh,
    'agents/connect/start': external.externalAgentsConnectStart,
    'agents/connect/status': external.externalAgentsConnectStatus,
    'agents/connect/submit': external.externalAgentsConnectSubmit,
    'agents/connect/cancel': external.externalAgentsConnectCancel,
    'sources/models': external.sourcesModels,
    'provider/connect-key': catalogViews.connectKey,
    'provider/disconnect': catalogViews.disconnectProvider,
    'provider/refresh': catalogViews.refreshProvider,
    'provider/models': catalogViews.updateModels,
    'models/visible': catalogViews.visibleModels,
    'provider/create': catalogViews.createProvider,
    'provider/create-account': catalogViews.createAccount,
    'provider/delete': catalogViews.deleteProvider,
    'models/meta': catalogViews.modelsMeta,
    'models/targets': catalogViews.discoveryTargets,
    'models/discover': catalogViews.discoverModels,
    'models/add': catalogViews.addModels,
    'fallback/status': external.fallbackStatus,
    'fallback/reset-cooldowns': external.resetFallbackCooldowns,
  };

  async function handle(endpoint, rawPayload, context = {}) {
    if (disposed) return errorResult(new ProvidersError('unavailable', 'El complemento se está deteniendo.'));
    const handler = handlers[endpoint];
    if (!handler) return errorResult(new ProvidersError('not_found', 'Operación desconocida.'));
    try {
      const value = await handler(payloadObject(rawPayload), context);
      return { ok: true, value: value === undefined ? null : value };
    } catch (error) {
      const result = errorResult(error);
      if (!(error instanceof ProvidersError)) log('warn', 'dsh-providers: %s failed [%s]: %s', endpoint, result?.error?.details?.ref, error?.message);
      return result;
    }
  }

  function dispose() {
    disposed = true;
    for (const flow of flows.values()) terminate(flow, 'cancelled');
    flows.clear();
    for (const child of children) killTree(child);
    children.clear();
  }

  return { handle, dispose, flows, children, invalidate };
}

export function apply(ctx, _config, overrides = {}) {
  const host = createProvidersHost({
    getService: (serviceName) => {
      try {
        return ctx.get?.(serviceName);
      } catch {
        return undefined;
      }
    },
    logger: ctx.logger,
    ...overrides,
  });
  ctx.effect(() => () => host.dispose(), 'dsh-providers: kill login children');
  ctx.inject(['authorization'], (authorizationContext) => authorizationContext.effect(() => {
    const restore = withholdSubscriptionLogin(authorizationContext.authorization, credentialKey(PI_SCOPE, 'anthropic'));
    if (!restore) ctx.logger?.warn?.('dsh-providers: el host cambió la forma de `authorization`; no se pudo retirar el inicio con Claude Pro/Max');
    return restore ?? (() => {});
  }, 'dsh-providers: sin inicio con Claude Pro/Max fuera de Claude Code'));
  ctx.inject(['connection'], (connectionContext) => connectionContext.effect(
    () => registerRoutes(connectionContext.connection, host.handle, { logger: ctx.logger }),
    'dsh-providers: account and provider RPC',
  ));
  return host;
}
