// Catálogo de proveedores, claves API y metadatos de modelos (rutas provider/*, catalog, models/meta).
import {
  API_PROTOCOLS, MAX_ADDED_MODELS, MAX_META_ROUTES, MAX_SOURCE_MODELS, MAX_VISIBLE_MODELS, MESSAGES, PICKER_SETTINGS_NS, PI_SCOPE, PI_SETTINGS_NS, POPULAR, ProvidersError, authPolicy, credentialKey, declaredModelIds, deriveKeyRef, invalid,
  isCredentialKeySegment, isCredentialRefName, isFreeModelId, isObject, mapErrorText, requireString, safe, validateApiKey,
  validateApiProtocol, validateBaseUrl, validateDisplayName, validateModelIds, validateRouteId,
} from './helpers.js';
import { fetchListing, isPublicListing, LISTING_OVERRIDES, LISTING_PROTOCOLS, newestFirst } from './discovery.js';

// Proveedores del catálogo instalado con endpoint público de lista. El host responde el
// catálogo del paquete sin tocar la red cuando se pide por `provider`: un modelo nuevo del
// proveedor jamás aparecería. Para estos ids se consulta el endpoint vivo (sin `provider`,
// con la clave) y el catálogo queda como respaldo. `baseURL`/`api` son los defaults del
// catálogo instalado; una ruta con valores propios los reemplaza.
const LIVE_DISCOVERY = {
  google: { baseURL: 'https://generativelanguage.googleapis.com/v1beta', api: 'google-generative-ai' },
  anthropic: { baseURL: 'https://api.anthropic.com', api: 'anthropic-messages' },
  openai: { baseURL: 'https://api.openai.com/v1', api: 'openai-completions' },
  deepseek: { baseURL: 'https://api.deepseek.com', api: 'openai-completions' },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', api: 'openai-completions' },
  xai: { baseURL: 'https://api.x.ai/v1', api: 'openai-completions' },
};
const LISTABLE_PROTOCOLS = new Set(['anthropic-messages', 'google-generative-ai', 'openai-completions', 'openai-responses']);

/**
 * @param {object} deps
 * @param {(name:string)=>any} deps.getService
 * @param {()=>Promise<{providers:any[], models:(id:string)=>any[]}>} deps.piCatalog
 * @param {()=>string[]} deps.piOauthIds
 * @param {(id:string, force?:boolean)=>Promise<object>} deps.accountView
 * @param {(payload:object)=>Promise<object>} deps.logout
 * @param {(id?:string)=>void} deps.invalidate
 * @param {(level:string, message:string, ...args:any[])=>void} deps.log
 */
export function createCatalog({ getService, piCatalog, piOauthIds, accountView, logout, invalidate, log, discoveryMs = 20_000, fetchImpl }) {
  /**
   * `discoverModels` es una consulta HTTP al proveedor y el host no la acota: si el panel cancela o se
   * cierra, la consulta seguía viva y cada reintento apilaba otra. Se limita con la señal de la
   * petición y un plazo propio, ambos por debajo del tope del cliente para que el motivo llegue antes.
   */
  function boundedDiscovery(call, signal, timeoutMs) {
    const cancelled = () => new ProvidersError('cancelled', 'Se canceló la consulta de modelos.');
    if (signal?.aborted) return Promise.reject(cancelled());
    return new Promise((resolveValue, rejectValue) => {
      let settled = false;
      const finish = (settle, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', onAbort);
        settle(value);
      };
      const onAbort = () => finish(rejectValue, cancelled());
      const timer = setTimeout(() => finish(rejectValue, new ProvidersError('discovery_failed',
        'El proveedor no contestó al pedir su lista de modelos. Vuelve a intentarlo; si sigue igual, revisa la dirección base y la clave.')), Math.max(1, timeoutMs));
      signal?.addEventListener?.('abort', onAbort, { once: true });
      Promise.resolve().then(call).then((value) => finish(resolveValue, value), (error) => finish(rejectValue, error));
    });
  }

  /**
   * Capas de la configuración del adaptador de modelos, por namespace de la fila del perfil.
   *
   * `effective` es lo que usa el adaptador (perfil + ajustes), `user` lo que guardaron los ajustes
   * y `base` lo que declara el perfil. La distinción no es cosmética: decidir con el valor efectivo
   * si un proveedor «es de los ajustes» hace que la interfaz ofrezca borrar uno del perfil, y el
   * `unset` solo re-materializa la capa heredada mientras la credencial sí desaparece.
   *
   * Del host 0.2.1 en adelante el namespace de ajustes **es el id de la fila** del patch
   * (`dsh-settings/lib/index.js`: `ns: entry.options.id`) y el servicio ya no tiene `get`: se lee con
   * `describe()`, que devuelve un descriptor por fila viva. Por eso este perfil monta pi-ai como
   * `llm-pi-ai-local` y buscar el literal `llm-pi-ai` dejaba todas las rutas vacías, en silencio.
   * En 0.1.x `describe` no existe y se conserva la lectura por `get` con el namespace fijo.
   */
  function piSettingsLayers(revisions) {
    const settings = getService('settings');
    const layers = { effective: new Map(), user: new Map(), base: new Map() };
    if (!settings) return layers;
    if (typeof settings.describe === 'function') {
      let forms = [];
      try {
        forms = settings.describe() ?? [];
      } catch (error) {
        log('warn', 'dsh-providers: no se pudieron leer los ajustes: %s', error?.message);
        return layers;
      }
      const providersOf = (value) => (isObject(value) && isObject(value.providers) ? value.providers : {});
      for (const form of Array.isArray(forms) ? forms : []) {
        const ns = typeof form?.ns === 'string' ? form.ns : '';
        if (!ns) continue;
        const hasProviders = isObject(form?.value) && isObject(form.value.providers);
        if (hasProviders || ns === PI_SETTINGS_NS || ns.startsWith(`${PI_SETTINGS_NS}-`)) {
          layers.effective.set(ns, providersOf(form?.value));
          // Solo se anota la capa si el host la informa: sin `user`/`base` se conserva la lectura vieja.
          if (isObject(form?.user)) layers.user.set(ns, providersOf(form.user));
          if (isObject(form?.base)) layers.base.set(ns, providersOf(form.base));
          if (Number.isInteger(form.revision)) revisions?.set(ns, form.revision);
        }
      }
      return layers;
    }
    if (typeof settings.get !== 'function') return layers;
    try {
      const value = settings.get(PI_SETTINGS_NS);
      const providers = isObject(value) && isObject(value.providers) ? value.providers : {};
      layers.effective.set(PI_SETTINGS_NS, providers);
      layers.user.set(PI_SETTINGS_NS, providers);
    } catch {
      /* sin ajustes legibles: quedan las capas vacías */
    }
    return layers;
  }

  /** Rutas declaradas en todos los namespaces del adaptador: un proveedor puede vivir en dos filas. */
  function mergeRoutes(byNs) {
    const routes = {};
    for (const providers of byNs.values()) {
      for (const [id, route] of Object.entries(providers)) {
        if (!isObject(routes[id]) || !isObject(route)) { routes[id] = isObject(routes[id]) ? routes[id] : route; continue; }
        // Campos del último namespace que los declare, sin perder los modelos del anterior.
        const models = new Map();
        for (const model of [...(Array.isArray(routes[id].models) ? routes[id].models : []), ...(Array.isArray(route.models) ? route.models : [])]) {
          if (!isObject(model) || typeof model.id !== 'string') continue;
          models.set(model.id, { ...(models.get(model.id) ?? {}), ...model });
        }
        routes[id] = { ...routes[id], ...route, ...(models.size ? { models: [...models.values()] } : {}) };
      }
    }
    return routes;
  }

  /** Namespace por defecto del adaptador pi-ai activo (ej. `llm-pi-ai-local` en 0.2.x o `llm-pi-ai`). */
  function defaultPiNs(byNs, directory = []) {
    for (const [ns, providers] of byNs) {
      if ((ns === PI_SETTINGS_NS || ns.startsWith(`${PI_SETTINGS_NS}-`)) && Object.keys(providers).length > 0) return ns;
    }
    for (const entry of directory) {
      if (typeof entry?.settingsNs === 'string' && (entry.settingsNs === PI_SETTINGS_NS || entry.settingsNs.startsWith(`${PI_SETTINGS_NS}-`))) {
        return entry.settingsNs;
      }
    }
    for (const ns of byNs.keys()) {
      if (ns === PI_SETTINGS_NS || ns.startsWith(`${PI_SETTINGS_NS}-`)) return ns;
    }
    return byNs.keys().next().value ?? PI_SETTINGS_NS;
  }

  /** Namespace dueño de un proveedor concreto, o el del adaptador activo. */
  function ownerNsOf(byNs, id, fallbackNs) {
    for (const [ns, providers] of byNs) {
      if (Object.hasOwn(providers, id)) return ns;
    }
    return fallbackNs;
  }

  async function catalogContext() {
    const llm = getService('llm');
    const credentials = getService('credentials');
    const authorization = getService('authorization');
    const pi = await piCatalog();
    const revisions = new Map();
    const layers = piSettingsLayers(revisions);
    const routesByNs = layers.effective;
    const routes = mergeRoutes(routesByNs);
    const registered = new Set();
    let directory = [];
    if (llm) {
      for (const p of (await safe(() => llm.listProviders())) ?? []) if (typeof p?.id === 'string') registered.add(p.id);
      directory = ((await safe(() => llm.listConfigurableProviders())) ?? []).filter((e) => typeof e?.provider === 'string');
    }
    const defaultNs = defaultPiNs(routesByNs, directory);
    return { llm, credentials, authorization, pi, routesByNs, userRoutesByNs: layers.user, baseRoutesByNs: layers.base, routes, defaultNs, registered, directory, revisions, piOauth: piOauthIds() };
  }

  /**
   * Mapa id -> { builtin, displayName, settingsNs, settingsPath }, memoizado en el contexto: `cx` ya
   * no cambia, y cada llamada recorre todas las rutas de todos los namespaces. `provider/disconnect`
   * lo pedía dos veces sobre el mismo contexto y `provider/refresh` dos veces con uno solo.
   */
  function piProviderIds(cx) {
    if (cx.providerIds) return cx.providerIds;
    const ids = new Map(); // id -> { builtin, displayName, settingsNs, settingsPath }
    for (const p of cx.pi.providers) ids.set(p.id, { builtin: p, settingsNs: ownerNsOf(cx.routesByNs, p.id, cx.defaultNs), settingsPath: ['providers', p.id] });
    for (const entry of cx.directory) {
      const ns = entry.settingsNs;
      const isPiNs = typeof ns === 'string' && (ns === PI_SETTINGS_NS || ns.startsWith(`${PI_SETTINGS_NS}-`) || cx.routesByNs.has(ns));
      if (!isPiNs) continue;
      const current = ids.get(entry.provider) ?? {};
      ids.set(entry.provider, { ...current, displayName: entry.displayName !== entry.provider ? entry.displayName : current.displayName, settingsNs: ns, settingsPath: entry.settingsPath, declared: entry.declared });
    }
    for (const [id, route] of Object.entries(cx.routes)) {
      const settingsNs = ownerNsOf(cx.routesByNs, id, cx.defaultNs);
      if (!ids.has(id)) ids.set(id, { settingsNs, settingsPath: ['providers', id], declared: true, displayName: route?.displayName });
      else {
        const current = ids.get(id);
        if (route?.displayName && !current.displayName) current.displayName = route.displayName;
        if (cx.routesByNs.get(settingsNs) && Object.hasOwn(cx.routesByNs.get(settingsNs), id)) current.settingsNs = settingsNs;
      }
    }
    ids.delete('openai-codex');
    cx.providerIds = ids;
    return ids;
  }

  async function modelCountFor(cx, id) {
    const route = cx.routes[id];
    if (isObject(route) && Array.isArray(route.models) && route.models.length > 0) return route.models.length;
    if (cx.llm && cx.registered.has(id)) {
      const models = await safe(() => cx.llm.listModels(id));
      if (Array.isArray(models)) return models.length;
    }
    return cx.pi.models(id).length;
  }

  /**
   * Política del método OAuth de un proveedor del catálogo, en orden: fuera de este panel → bloqueado;
   * la política de términos lo bloquea → bloqueado con su nota; la instalación no trae el método →
   * bloqueado; si no, la política de términos (ok o revisar) con su nota.
   */
  async function oauthAvailability(cx, id) {
    // pi-ai ships a login DSH does not offer from this panel (login/start refuses it).
    if (!cx.piOauth.includes(id) && id !== 'anthropic') return { policy: 'blocked', note: 'Inicio de sesión no disponible desde este panel; usa una clave API.' };
    const { policy, note } = authPolicy(id, 'oauth');
    const withNote = { policy, ...(note ? { note } : {}) };
    if (policy === 'blocked') return withNote;
    const entry = cx.authorization ? await safe(() => cx.authorization.describe(credentialKey(PI_SCOPE, id))) : undefined;
    const hasOauth = Array.isArray(entry?.methods) && entry.methods.some((m) => m?.id === 'oauth');
    return hasOauth ? withNote : { policy: 'blocked', note: 'El inicio de sesión de este proveedor no está disponible en esta instalación; usa una clave API.' };
  }

  /**
   * Qué abre cada proveedor, en una línea. Describe el acceso, no la cuota ni el saldo: ver una
   * tarjeta conectada no prueba que un modelo responda.
   */
  const UNLOCKS = Object.freeze({
    anthropic: 'Modelos de Claude por clave API.',
    openai: 'Modelos de OpenAI por clave API.',
    google: 'Modelos Gemini por clave API.',
    deepseek: 'Modelos de DeepSeek por clave API.',
    xai: 'Modelos Grok por clave API.',
    groq: 'Modelos de Groq por clave API.',
    mistral: 'Modelos Mistral por clave API.',
    openrouter: 'Modelos de varios proveedores con una sola clave.',
    zenmux: 'Modelos de varios proveedores con una sola cuenta.',
    modal: 'Modelos de chat open-weight en Modal por Proxy Token (wk-id.ws-secret en MODAL_API_KEY).',
  });
  const UNLOCK_BY_KIND = Object.freeze({
    native: 'Cuenta de suscripción con su runtime oficial.',
    plugin: 'Cuenta de suscripción del complemento, sin clave API.',
    catalog: 'Modelos del proveedor por clave API.',
    custom: 'Los modelos que le declares, en su propia dirección.',
  });

  function unlocksFor(id, kind, name) {
    if (id === 'claude-code') return 'Subagentes de Claude Code con tu plan de Claude.';
    if (id === 'codex') return 'Modelos de Codex con tu plan y los subagentes Codex.';
    if (id === 'openai-codex') return 'Modelos de ChatGPT con tu suscripción, sin clave API.';
    if (UNLOCKS[id]) return UNLOCKS[id];
    if (kind === 'custom' && typeof name === 'string' && name) return UNLOCK_BY_KIND.custom;
    return UNLOCK_BY_KIND[kind] || UNLOCK_BY_KIND.catalog;
  }

  function accountSource(cx, id, info) {
    if (!info || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) || id.length > 60 || id === 'codex' || id === 'claude-code') return undefined;
    const ns = info.settingsNs;
    if (!(ns === PI_SETTINGS_NS || ns?.startsWith(`${PI_SETTINGS_NS}-`))) return undefined;
    const route = cx.routesByNs.get(ns)?.[id];
    if (!isObject(route) || typeof route.baseURL !== 'string' || !API_PROTOCOLS.includes(route.api) || !Array.isArray(route.models) || route.models.length === 0) return undefined;
    if (Object.keys(route.headers ?? {}).some((name) => !/^(?:user-agent|http-referer|x-title)$/i.test(name))) return undefined;
    try {
      const url = new URL(validateBaseUrl(route.baseURL));
      if (url.search || url.hash) return undefined;
    } catch {
      return undefined;
    }
    return { ns, route };
  }

  async function catalogProviderView(cx, id, info) {
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const builtin = info.builtin;
    const envVar = typeof route?.apiKeyEnv === 'string' && isCredentialRefName(route.apiKeyEnv) ? route.apiKeyEnv : deriveKeyRef(id);
    let credential = 'none';
    if (cx.credentials) {
      credential = 'missing';
      const record = isCredentialKeySegment(id) ? await safe(() => cx.credentials.describeRecord(credentialKey(PI_SCOPE, id))) : undefined;
      if (record?.configured === true) credential = record.kind === 'grant' ? 'oauth' : 'set';
      else {
        const ref = isCredentialRefName(envVar) ? await safe(() => cx.credentials.describe(envVar)) : undefined;
        if (ref?.configured === true) credential = 'set';
      }
    }
    const authMethods = [];
    if (builtin?.oauth) authMethods.push({ id: 'oauth', label: id === 'anthropic' ? 'Claude Pro/Max (OAuth)' : 'Iniciar sesión con la cuenta', ...await oauthAvailability(cx, id) });
    authMethods.push({ id: 'api-key', label: 'Clave API', policy: 'ok' });
    const ownerNs = ownerNsOf(cx.routesByNs, id, cx.defaultNs ?? PI_SETTINGS_NS);
    const userLayer = cx.userRoutesByNs.get(ownerNs);
    // El mismo id puede vivir en dos filas pi: se elimina solo si ninguna capa del perfil lo declara
    // y alguna capa propia lo tiene; si no, la baja dejaría una escritura a medias.
    const declaredAnywhere = [...cx.baseRoutesByNs.values()].some((providers) => Object.hasOwn(providers, id));
    const ownedAnywhere = [...cx.userRoutesByNs.values()].some((providers) => Object.hasOwn(providers, id));
    const deletable = !builtin && ownedAnywhere && !declaredAnywhere && userLayer !== undefined;
    const view = {
      id,
      name: info.displayName || builtin?.name || id,
      kind: builtin ? 'catalog' : 'custom',
      deletable,
      connected: credential === 'set' || credential === 'oauth',
      credential,
      authMethods,
      envVar,
      modelCount: await modelCountFor(cx, id),
      unlocks: unlocksFor(id, builtin ? 'catalog' : 'custom', info.displayName || builtin?.name || id),
    };
    if (accountSource(cx, id, info)) view.canAddAccount = true;
    if (POPULAR.includes(id)) view.popular = true;
    return view;
  }

  async function nativeProviderView(id) {
    const account = await accountView(id);
    return {
      id,
      name: id === 'claude-code' ? 'Claude Code (suscripción)' : 'Codex (suscripción)',
      kind: 'native',
      connected: account.state === 'connected',
      credential: 'native',
      authMethods: [{ id: 'account', label: id === 'claude-code' ? 'Cuenta de Claude (Pro/Max)' : 'Cuenta de ChatGPT', policy: 'ok' }],
      modelCount: id === 'claude-code' ? 5 : 3,
      unlocks: unlocksFor(id, 'native'),
      popular: true,
    };
  }

  async function codexPluginView(cx) {
    const chat = await accountView('chatgpt');
    const { policy, note } = authPolicy('openai-codex', 'account');
    return {
      id: 'openai-codex',
      name: 'ChatGPT (suscripción)',
      kind: 'plugin',
      connected: chat.state === 'connected',
      credential: chat.state === 'connected' ? 'oauth' : cx.credentials ? 'missing' : 'none',
      authMethods: [{ id: 'account', label: 'Cuenta de ChatGPT', policy, note }],
      modelCount: cx.llm && cx.registered.has('openai-codex')
        ? ((await safe(() => cx.llm.listModels('openai-codex'))) ?? cx.pi.models('openai-codex')).length
        : cx.pi.models('openai-codex').length,
      unlocks: unlocksFor('openai-codex', 'plugin'),
      popular: true,
    };
  }

  function sortProviders(list) {
    return list.sort((a, b) => {
      const pa = POPULAR.indexOf(a.id);
      const pb = POPULAR.indexOf(b.id);
      if (pa !== -1 || pb !== -1) return (pa === -1 ? Infinity : pa) - (pb === -1 ? Infinity : pb);
      return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    });
  }

  async function buildCatalog(onlyId) {
    const cx = await catalogContext();
    const ids = piProviderIds(cx);
    const tasks = [];
    const want = (id) => onlyId === undefined || onlyId === id;
    if (want('claude-code')) tasks.push(nativeProviderView('claude-code'));
    if (want('codex')) tasks.push(nativeProviderView('codex'));
    if (want('openai-codex')) tasks.push(codexPluginView(cx));
    for (const [id, info] of ids) if (want(id)) tasks.push(catalogProviderView(cx, id, info));
    const settled = await Promise.allSettled(tasks);
    const providers = settled.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    return { providers: sortProviders(providers), cx, ids };
  }

  async function catalog() {
    const { providers } = await buildCatalog();
    return { providers };
  }

  async function providerView(id) {
    const { providers } = await buildCatalog(id);
    const view = providers.find((p) => p.id === id);
    if (!view) throw new ProvidersError('unknown_provider', 'Proveedor desconocido.');
    return view;
  }

  const providerIdOf = (payload) => {
    const id = requireString(payload, 'provider', 128);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) throw invalid('Proveedor no válido.', ['provider']);
    return id;
  };

  /**
   * Avisa a `dsh-model-fallback` que el proveedor acaba de recibir una credencial nueva: el veto por
   * AUTH/credencial que ese plugin guarda por chat ya no vale. Es best-effort y nunca hace fallar el
   * guardado: si el respaldo no está montado, `getService` devuelve undefined.
   * @param {string} id
   */
  function clearFallbackVeto(id) {
    if (typeof id !== 'string' || id === '') return;
    try {
      const service = getService('modelFallback');
      if (typeof service?.clearProviderVeto === 'function') service.clearProviderVeto(id);
    } catch (error) {
      log('warn', 'dsh-providers: no se pudo limpiar el veto de respaldo de %s: %s', id, error?.message);
    }
  }

  async function connectKey(payload, context = {}) {
    const id = providerIdOf(payload);
    // Validate the key before anything else; from here on it is never logged nor returned.
    let apiKey = validateApiKey(payload.apiKey);
    let liveKey;
    if (id === 'claude-code' || id === 'codex' || id === 'openai-codex') throw new ProvidersError('unsupported', 'Este proveedor se conecta con su cuenta, no con una clave API.');
    const credentials = getService('credentials');
    if (!credentials || typeof credentials.set !== 'function') throw new ProvidersError('unavailable', 'El servicio de credenciales de CLDESH no está disponible.');
    const cx = await catalogContext();
    const ids = piProviderIds(cx);
    const info = ids.get(id);
    if (!info) throw new ProvidersError('unknown_provider', 'Proveedor desconocido.');
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const ref = typeof route?.apiKeyEnv === 'string' && isCredentialRefName(route.apiKeyEnv) ? route.apiKeyEnv : deriveKeyRef(id);
    if (!isCredentialRefName(ref)) throw new ProvidersError('invalid_provider', 'No se puede guardar una clave para este proveedor.');
    try {
      await credentials.set(ref, apiKey);
      liveKey = apiKey;
    } catch (error) {
      const message = String(error?.message ?? '').split(apiKey).join('[redactado]');
      log('warn', 'dsh-providers: storing credential for %s failed: %s', id, message);
      throw new ProvidersError('store_failed', 'No se pudo guardar la clave API.');
    } finally {
      apiKey = undefined;
    }
    // Materialize the route like the Models settings card (client.js:1514-1541): an empty
    // profile for a catalog route, plus apiKeyEnv when the route names none.
    const settings = getService('settings');
    if (settings && typeof settings.mutate === 'function') {
      const ops = [];
      if (route === undefined) ops.push({ op: 'set', path: [...(info.settingsPath ?? ['providers', id])], value: { apiKeyEnv: ref } });
      else if (route.apiKeyEnv === undefined) ops.push({ op: 'set', path: [...(info.settingsPath ?? ['providers', id]), 'apiKeyEnv'], value: ref });
      if (ops.length > 0) {
        try {
          // Misma revisión esperada que en `saveAccount`/`persistModels`: si los ajustes cambiaron
          // mientras se guardaba la clave, la mutación se rechaza en vez de pisar el cambio ajeno.
          await settings.mutate(info.settingsNs ?? PI_SETTINGS_NS, ops, cx.revisions.get(info.settingsNs ?? PI_SETTINGS_NS));
        } catch (error) {
          log('warn', 'dsh-providers: activating route %s failed: %s', id, error?.message);
          throw new ProvidersError('settings_failed', 'La clave se guardó, pero no se pudo activar el proveedor. Actívalo desde Modelos.');
        }
      }
    }
    // La tarjeta de cuenta se lee de una caché de 5 s: sin invalidar, después de guardar la clave la
    // persona seguía viendo «Error»/«Sin conectar» (disconnectProvider ya lo hacía).
    invalidate(`pi:${id}`);
    // El proveedor estaba vetado en el respaldo de modelos del chat donde falló por AUTH/credencial:
    // con la clave guardada, el veto ya no vale.
    clearFallbackVeto(id);
    // Con la clave ya guardada, el proveedor puede decir qué modelos ofrece: se descubren y se suman
    // los que falten, sin esperar a que alguien pulse «Actualizar modelos».
    const discovery = await discoverAfterKey(id, context.signal, liveKey);
    liveKey = undefined;
    return { ...(await providerView(id)), ...discovery };
  }

  function sharesKeyRef(cx, id, ref) {
    const sameRef = (other, route) => other !== id
      && (isCredentialRefName(route?.apiKeyEnv) ? route.apiKeyEnv : deriveKeyRef(other)).toUpperCase() === ref.toUpperCase();
    for (const routes of cx.routesByNs.values()) {
      if (Object.entries(routes).some(([other, route]) => sameRef(other, route))) return true;
    }
    return [...piProviderIds(cx).keys()].some((other) => sameRef(other, cx.routes[other]));
  }

  async function disconnectProvider(payload) {
    const id = providerIdOf(payload);
    if (id === 'claude-code' || id === 'codex') {
      await logout({ id });
      return providerView(id);
    }
    if (id === 'openai-codex') throw new ProvidersError('unsupported', MESSAGES.chatgptSettings);
    const credentials = getService('credentials');
    if (!credentials) throw new ProvidersError('unavailable', 'El servicio de credenciales de CLDESH no está disponible.');
    const cx = await catalogContext();
    if (!piProviderIds(cx).has(id)) throw new ProvidersError('unknown_provider', 'Proveedor desconocido.');
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const ref = typeof route?.apiKeyEnv === 'string' && isCredentialRefName(route.apiKeyEnv) ? route.apiKeyEnv : deriveKeyRef(id);
    try {
      const described = await safe(() => credentials.describe(ref));
      if (described?.configured === true) {
        if (sharesKeyRef(cx, id, ref)) throw new ProvidersError('shared_credential', 'Esta clave también se usa en otro proveedor. No se borró ni se desconectó ninguna cuenta.');
        if (described.writable === false) throw new ProvidersError('not_writable', 'Esta clave viene del entorno del sistema y no se puede borrar desde CLDESH.');
        await credentials.unset(ref);
      }
      if (isCredentialKeySegment(id)) {
        const record = await safe(() => credentials.describeRecord(credentialKey(PI_SCOPE, id)));
        if (record?.configured === true && typeof credentials.deleteRecord === 'function') await credentials.deleteRecord(credentialKey(PI_SCOPE, id));
      }
    } catch (error) {
      if (error instanceof ProvidersError) throw error;
      log('warn', 'dsh-providers: disconnect %s failed: %s', id, error?.message);
      throw new ProvidersError('disconnect_failed', 'No se pudo desconectar el proveedor.');
    }
    invalidate();
    return providerView(id);
  }

  /**
   * Alta de un proveedor personalizado (compatible con OpenAI o Anthropic por URL).
   *
   * El perfil guarda SOLO la referencia de la credencial (`apiKeyEnv`); la clave va al servicio de
   * credenciales. Si el guardado de la clave falla, la ruta se retira para no dejar un proveedor que
   * no puede hablar con nadie (el adaptador daría MISSING_CREDENTIAL en el primer turno).
   */
  async function createProvider(payload, context = {}) {
    const route = validateRouteId(payload.route);
    const displayName = validateDisplayName(payload.displayName);
    const baseURL = validateBaseUrl(payload.baseURL);
    const api = validateApiProtocol(payload.api);
    // Los modelos pueden venir vacíos si hay clave: entonces se descubren solos al terminar. Sin clave
    // no hay a quién preguntar, así que se sigue pidiendo al menos uno.
    const modelIds = declaredModelIds(payload.models);
    const withKey = payload.apiKey !== undefined && payload.apiKey !== null && payload.apiKey !== '';
    if (modelIds.length === 0 && !withKey) throw invalid('Agrega al menos un modelo, o conecta una clave API para que se descubran solos.', ['models']);
    const settings = getService('settings');
    if (!settings || typeof settings.mutate !== 'function') throw new ProvidersError('unavailable', 'El servicio de ajustes de CLDESH no está disponible.');
    const cx = await catalogContext();
    const ns = cx.defaultNs ?? PI_SETTINGS_NS;
    const taken = piProviderIds(cx);
    if (taken.has(route)) {
      const owner = ownerNsOf(cx.routesByNs, route, ns);
      const note = owner === ns && !cx.pi.providers.some((entry) => entry?.id === route)
        ? 'Ya existe un proveedor personalizado con esa ruta.'
        : 'Ese identificador ya lo usa otro proveedor del catálogo; elige otro.';
      throw new ProvidersError('provider_exists', note);
    }
    let apiKey;
    let keyRef;
    if (payload.apiKey !== undefined && payload.apiKey !== null && payload.apiKey !== '') {
      apiKey = validateApiKey(payload.apiKey);
      keyRef = deriveKeyRef(route);
      if (!isCredentialRefName(keyRef)) throw new ProvidersError('invalid_payload', 'La ruta no permite derivar un nombre de credencial; elige otra.', [{ path: ['route'], message: 'ruta no válida' }]);
      const credentials = getService('credentials');
      if (!credentials || typeof credentials.set !== 'function') throw new ProvidersError('unavailable', 'El servicio de credenciales de CLDESH no está disponible.');
    }
    const value = {
      ...(displayName === undefined ? {} : { displayName }),
      ...(keyRef === undefined ? {} : { apiKeyEnv: keyRef }),
      api,
      baseURL,
      models: modelIds.map((id) => ({ id })),
    };
    try {
      await settings.mutate(ns, [{ op: 'set', path: ['providers', route], value }], cx.revisions.get(ns));
    } catch (error) {
      log('warn', 'dsh-providers: alta de %s rechazada por los ajustes: %s', route, error?.message);
      const message = /conflict/i.test(String(error?.code ?? '') + String(error?.message ?? ''))
        ? 'Otro cambio en los ajustes ganó la carrera. Vuelve a intentarlo.'
        : 'No se pudo guardar el proveedor en los ajustes.';
      throw new ProvidersError('settings_failed', message);
    }
    if (keyRef !== undefined) {
      try {
        await getService('credentials').set(keyRef, apiKey);
      } catch (error) {
        const message = String(error?.message ?? '').split(String(apiKey)).join('[redactado]');
        log('warn', 'dsh-providers: la clave de %s no se pudo guardar: %s', route, message);
        // Sin credencial la ruta no sirve: se deshace para no dejar un proveedor roto a la vista.
        try { await rollbackRoute(ns, route, value); } catch { /* queda la ruta sin clave; el panel la muestra en error */ }
        throw new ProvidersError('store_failed', 'No se pudo guardar la clave API. El proveedor no se creó.');
      } finally {
        apiKey = undefined;
      }
    }
    invalidate();
    // Con clave guardada, el proveedor dice qué modelos ofrece: se descubren y se agregan. Si no
    // contesta, el proveedor queda creado igual y la respuesta lo informa (`discoveryFailed`).
    clearFallbackVeto(route);
    const discovery = keyRef === undefined ? {} : await discoverAfterKey(route, context.signal);
    return { ...(await providerView(route)), ...discovery };
  }

  /**
   * Retira una ruta recién creada solo si en los ajustes sigue siendo exactamente la que escribimos.
   * Si otro escritor la reemplazó (o el conflicto de revisión impide confirmarlo), no se toca nada.
   */
  async function rollbackRoute(ns, id, value) {
    try {
      const settings = getService('settings');
      if (!settings || typeof settings.mutate !== 'function') return false;
      const fresh = await catalogContext();
      const current = fresh.routesByNs.get(ns)?.[id];
      if (!isObject(current) || JSON.stringify(current) !== JSON.stringify(value)) return false;
      await settings.mutate(ns, [{ op: 'unset', path: ['providers', id] }], fresh.revisions.get(ns));
      return true;
    } catch {
      return false;
    }
  }

  let pendingAccount = Promise.resolve();

  function createAccount(payload) {
    const pending = pendingAccount.then(() => saveAccount(payload));
    pendingAccount = pending.then(() => {}, () => {});
    return pending;
  }

  async function saveAccount(payload) {
    const base = providerIdOf(payload);
    const apiKey = validateApiKey(payload.apiKey);
    const cx = await catalogContext();
    const ids = piProviderIds(cx);
    const info = ids.get(base);
    const source = accountSource(cx, base, info);
    if (!source) throw new ProvidersError('unsupported', 'Este proveedor no permite agregar otra cuenta con clave API.');
    const settings = getService('settings');
    const credentials = cx.credentials;
    if (!settings?.mutate || !credentials?.set || !credentials?.unset || !credentials?.describe || !credentials?.describeRecord) {
      throw new ProvidersError('unavailable', 'No se pueden guardar los ajustes o la clave API en este momento.');
    }
    const reserved = new Set([...ids.keys()].map(deriveKeyRef));
    for (const routes of cx.routesByNs.values()) {
      for (const route of Object.values(routes)) {
        if (typeof route?.apiKeyEnv === 'string') reserved.add(route.apiKeyEnv.toUpperCase());
      }
    }
    for (let n = 1; n <= 9999; n++) {
      const id = `${base}${n}`;
      const ref = deriveKeyRef(id);
      if (ids.has(id) || cx.registered.has(id) || reserved.has(ref)) continue;
      try {
        if ((await credentials.describe(ref))?.configured || (await credentials.describeRecord(credentialKey(PI_SCOPE, id)))?.configured) continue;
      } catch {
        throw new ProvidersError('store_failed', 'No se pudo comprobar si la nueva cuenta tiene una clave guardada.');
      }
      const displayName = `${info.displayName || source.route.displayName || info.builtin?.name || base} ${n}`;
      const value = structuredClone({ ...source.route, apiKeyEnv: ref, displayName });
      // Los ajustes son el punto de reserva del id: primero se escribe la ruta y solo después su clave.
      // Al revés, una cuenta y un proveedor nuevos podían elegir el mismo id/ref a la vez; el conflicto
      // de ajustes retiraba entonces la clave del proveedor que sí había quedado creado.
      try {
        await settings.mutate(source.ns, [{ op: 'set', path: ['providers', id], value }], cx.revisions.get(source.ns));
      } catch (error) {
        const raw = typeof error?.message === 'string' ? error.message : '';
        const reason = raw.split(apiKey).join('[redactado]').split(/\r?\n/)[0].trim().slice(0, 300);
        log('warn', 'dsh-providers: alta de la cuenta %s rechazada por los ajustes: %s', id, reason || String(error?.code ?? 'error'));
        throw new ProvidersError('settings_failed', `No se pudo guardar la cuenta en los ajustes y no se guardó ninguna clave nueva.${reason ? ` Motivo: ${reason}` : ''}`);
      }
      try {
        await credentials.set(ref, apiKey);
      } catch {
        const rolled = await rollbackRoute(source.ns, id, value);
        throw new ProvidersError('store_failed', rolled
          ? 'No se pudo guardar la clave API. La cuenta nueva no se creó.'
          : 'No se pudo guardar la clave API. La cuenta quedó guardada sin clave; vuelve a guardarla desde Modelos.');
      }
      invalidate();
      clearFallbackVeto(id);
      return providerView(id);
    }
    throw new ProvidersError('provider_exists', 'No quedan identificadores libres para otra cuenta de este proveedor.');
  }

  /** Baja de un proveedor creado desde el panel: ruta en los ajustes y credencial, si existe. */
  async function deleteProvider(payload) {
    const id = providerIdOf(payload);
    const settings = getService('settings');
    if (!settings || typeof settings.mutate !== 'function') throw new ProvidersError('unavailable', 'El servicio de ajustes de CLDESH no está disponible.');
    const cx = await catalogContext();
    const ns = ownerNsOf(cx.routesByNs, id, cx.defaultNs ?? PI_SETTINGS_NS);
    // `routesByNs` es el valor efectivo (perfil + ajustes): un proveedor del perfil también
    // aparece ahí, y su `unset` solo re-materializa la herencia mientras la credencial se
    // borraría. La propiedad se decide con la capa `user` y se niega si el perfil lo declara.
    const userLayer = cx.userRoutesByNs.get(ns);
    const owned = userLayer !== undefined ? Object.hasOwn(userLayer, id) : Object.hasOwn(cx.routesByNs.get(ns) ?? {}, id);
    const declared = [...cx.baseRoutesByNs.values()].some((providers) => Object.hasOwn(providers, id));
    const builtin = cx.pi.providers.some((entry) => entry?.id === id);
    if (!owned || declared || builtin) {
      throw new ProvidersError('not_custom', declared
        ? 'Ese proveedor viene declarado en el perfil de CLDESH: no se elimina desde el panel. Usa Desconectar o edita cordis.patch.yml.'
        : 'Solo se pueden eliminar los proveedores personalizados. Para el resto, usa Desconectar.');
    }
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const ref = typeof route?.apiKeyEnv === 'string' && isCredentialRefName(route.apiKeyEnv) ? route.apiKeyEnv : deriveKeyRef(id);
    try {
      await settings.mutate(ns, [{ op: 'unset', path: ['providers', id] }], cx.revisions.get(ns));
    } catch (error) {
      log('warn', 'dsh-providers: baja de %s rechazada por los ajustes: %s', id, error?.message);
      throw new ProvidersError('settings_failed', 'No se pudo eliminar el proveedor de los ajustes.');
    }
    // El `unset` de una ruta heredada se convierte en `set` del valor heredado: si la ruta
    // sigue viva después de la escritura, la eliminación no ocurrió y la clave no se toca.
    const after = await catalogContext();
    if (Object.hasOwn(after.routes, id)) {
      invalidate();
      throw new ProvidersError('settings_failed', 'El proveedor sigue declarado fuera de los ajustes; no se borró su clave.');
    }
    const credentials = getService('credentials');
    if (credentials && isCredentialRefName(ref) && !sharesKeyRef(cx, id, ref)) {
      const described = await safe(() => credentials.describe(ref));
      if (described?.configured === true && described.writable !== false && typeof credentials.unset === 'function') {
        await safe(() => credentials.unset(ref));
      }
    }
    invalidate();
    return { deleted: id };
  }

  /**
   * Guarda en los ajustes la lista de modelos de un proveedor.
   *
   * "Actualizar modelos" descubría la lista y la tiraba: el selector seguía mostrando la de
   * arranque. El namespace de ajustes es el id de la fila (`llm-pi-ai-local`), así que guardar
   * `providers.<id>` llega al adaptador sin depender de que la fila siga en el patch.
   *
   * Lo que se escribe es la capa propia, no el valor efectivo: copiar la ruta resuelta
   * (incluidos `defaultContextWindow`, `modelOverrides` y cada modelo con sus metadatos)
   * congelaba el perfil, porque los arrays de los ajustes reemplazan a los del patch y una
   * corrección posterior ya no se veía nunca. Si la ruta viene del perfil se guarda solo
   * `models`, y la lista se fusiona contra lo curado para no perder sus metadatos.
   */
  async function persistModels(cx, id, models) {
    const settings = getService('settings');
    if (!settings || typeof settings.mutate !== 'function') {
      throw new ProvidersError('unavailable', 'El servicio de ajustes de CLDESH no está disponible.');
    }
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const info = piProviderIds(cx).get(id);
    if (!route && !info) throw new ProvidersError('unknown_provider', 'Ese proveedor no tiene una ruta que se pueda editar desde aquí.');
    const ns = info?.settingsNs ?? cx.defaultNs ?? PI_SETTINGS_NS;
    if (typeof ns !== 'string' || !ns) throw new ProvidersError('unavailable', 'No pude resolver el espacio de ajustes de este proveedor.');
    // Un proveedor de catálogo sin ruta propia no tiene dónde guardar modelos. Se materializa su ruta
    // de usuario en el diccionario `providers`; una fila de proveedor (settingsPath []) o una ruta
    // declarada fuera de ese diccionario no se pisan por esta vía.
    const settingsPath = Array.isArray(info?.settingsPath) ? info.settingsPath : ['providers', id];
    const materializable = settingsPath.length === 2 && settingsPath[0] === 'providers' && settingsPath[1] === id;
    if (!route && !materializable) throw new ProvidersError('unknown_provider', 'Ese proveedor no tiene una ruta que se pueda editar desde aquí.');
    const userRoute = isObject(cx.userRoutesByNs.get(ns)?.[id]) ? cx.userRoutesByNs.get(ns)[id] : undefined;
    const baseRoute = isObject(cx.baseRoutesByNs.get(ns)?.[id]) ? cx.baseRoutesByNs.get(ns)[id] : undefined;
    // Precedencia: lo curado del perfil > lo que ya está en los ajustes > lo descubierto.
    // Solo se restauran metadatos de ids que siguen en la lista final: `models` ya es la lista
    // autoritativa y volver a sumar los ausentes haría que un modelo quitado reaparezca.
    const declared = new Map([
      ...(Array.isArray(userRoute?.models) ? userRoute.models : []),
      ...(Array.isArray(baseRoute?.models) ? baseRoute.models : []),
    ].filter((m) => isObject(m) && typeof m.id === 'string' && m.id).map((m) => [m.id, m]));
    const merged = (Array.isArray(models) ? models : []).map((entry) => {
      const before = isObject(entry) && typeof entry.id === 'string' ? declared.get(entry.id) : undefined;
      return before ? { ...entry, ...before } : entry;
    });
    const value = userRoute !== undefined ? { ...userRoute, models: merged } : { models: merged };
    try {
      await settings.mutate(ns, [{ op: 'set', path: ['providers', id], value }], cx.revisions.get(ns));
    } catch (error) {
      if (error?.code === 'SETTINGS_CONFLICT') {
        throw new ProvidersError('settings_conflict', 'Los ajustes cambiaron mientras se cargaban los modelos. Vuelve a intentarlo.');
      }
      log('warn', 'dsh-providers: no se pudo guardar la lista de modelos de %s: %s', id, error?.message);
      throw new ProvidersError('settings_failed', 'No se pudo guardar la lista de modelos en los ajustes.');
    }
    invalidate();
    return models;
  }

  /** Une lo descubierto con lo ya declarado: el metadato del perfil gana y nada se pierde. */
  function mergeModels(declared, discovered) {
    const previous = new Map((Array.isArray(declared) ? declared : [])
      .filter((m) => isObject(m) && typeof m.id === 'string' && m.id)
      .map((m) => [m.id, m]));
    const merged = [];
    for (const entry of discovered) {
      const before = previous.get(entry.id);
      if (before) {
        merged.push({ ...entry, ...before });
        previous.delete(entry.id);
      } else merged.push(entry);
    }
    for (const leftover of previous.values()) merged.push(leftover);
    return merged;
  }

  /** Lo que anuncia el adaptador, recortado a lo que el catálogo guarda por modelo. */
  function toModelEntries(models) {
    return (Array.isArray(models) ? models : [])
      .filter((m) => typeof m?.id === 'string' && m.id)
      .slice(0, 2000)
      .map((m) => ({
        id: m.id,
        ...(typeof m.name === 'string' ? { name: m.name } : {}),
        ...(Number.isFinite(m.contextWindow) ? { contextWindow: m.contextWindow } : {}),
        ...(Number.isFinite(m.maxTokens) ? { maxTokens: m.maxTokens } : {}),
        // El catálogo informa las modalidades como `inputModalities`; guardarlas evita que un
        // modelo con visión quede como solo texto cuando el catálogo instalado ya no lo describe.
        ...(Array.isArray(m.inputModalities) && m.inputModalities.length > 0
          ? { input: m.inputModalities.filter((entry) => typeof entry === 'string') }
          : {}),
      }));
  }

  /**
   * Lista viva del proveedor para los ids de `LIVE_DISCOVERY`, o `undefined` para seguir por
   * el camino actual (catálogo del host o endpoint de una ruta sin catálogo). La clave solo
   * viaja a la consulta del propio proveedor: nunca se registra ni vuelve en respuestas.
   * Cualquier fallo (red, clave inválida, protocolo no listable) devuelve `undefined` y el
   * llamador usa su respaldo; una cancelación sí se propaga.
   */
  async function discoverLive(cx, id, { signal, apiKey } = {}) {
    const live = LIVE_DISCOVERY[id];
    if (!live || !cx.llm || typeof cx.llm.discoverModels !== 'function') return undefined;
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const baseURL = typeof route?.baseURL === 'string' && route.baseURL ? route.baseURL : live.baseURL;
    const api = typeof route?.api === 'string' && route.api ? route.api : live.api;
    if (!LISTABLE_PROTOCOLS.has(api)) return undefined;
    let key = apiKey;
    if (typeof key !== 'string' || !key) {
      const ref = typeof route?.apiKeyEnv === 'string' && isCredentialRefName(route.apiKeyEnv) ? route.apiKeyEnv : deriveKeyRef(id);
      const resolved = await safe(() => cx.credentials?.resolve?.(ref));
      key = typeof resolved?.value === 'string' && resolved.value ? resolved.value : undefined;
    }
    const ns = piProviderIds(cx).get(id)?.settingsNs ?? cx.defaultNs;
    const request = { baseURL, api, ...(key ? { apiKey: key } : {}) };
    try {
      const discovered = await boundedDiscovery(() => cx.llm.discoverModels(ns, request, signal), signal, discoveryMs);
      const entries = toModelEntries(discovered);
      return entries.length > 0 ? entries : undefined;
    } catch (error) {
      if (signal?.aborted) throw error;
      const message = key ? String(error?.message ?? '').split(key).join('[redactado]') : String(error?.message ?? '');
      log('warn', 'dsh-providers: descubrimiento vivo de %s falló, se usa el catálogo: %s', id, message);
      return undefined;
    }
  }

  /**
   * Pregunta al proveedor qué modelos ofrece y los guarda fusionados con los ya declarados.
   *
   * Se llama al guardar una clave API: antes había que pulsar «Actualizar modelos» o pedirle a un
   * agente que agregara a mano el que faltaba. Nunca lanza: si el proveedor no contesta, la clave
   * queda guardada y la respuesta lo informa. Devuelve la lista guardada, o `undefined` si no pudo.
   */
  async function discoverInto(cx, id, { signal, apiKey } = {}) {
    if (!cx.llm || typeof cx.llm.discoverModels !== 'function') return undefined;
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    if (!route) return undefined;
    let entries = await discoverLive(cx, id, { signal, apiKey });
    if (!entries) {
      const request = { provider: id };
      if (typeof route.baseURL === 'string' && route.baseURL) request.baseURL = route.baseURL;
      if (typeof route.api === 'string' && route.api) request.api = route.api;
      const ns = piProviderIds(cx).get(id)?.settingsNs ?? cx.defaultNs;
      const discovered = await boundedDiscovery(() => cx.llm.discoverModels(ns, request, signal), signal, discoveryMs);
      entries = toModelEntries(discovered);
      if (entries.length === 0) return undefined;
    }
    return persistModels(cx, id, mergeModels(route.models, servable(cx, id, entries)));
  }

  /** Redescubre tras guardar una credencial y cuenta lo que se sumó; nunca rompe el guardado. */
  async function discoverAfterKey(id, signal, apiKey) {
    try {
      invalidate();
      const fresh = await catalogContext();
      const before = new Set((Array.isArray(fresh.routes[id]?.models) ? fresh.routes[id].models : [])
        .map((m) => (typeof m?.id === 'string' ? m.id : '')).filter(Boolean));
      const list = await discoverInto(fresh, id, { signal, apiKey });
      if (!Array.isArray(list)) return { modelsDiscovered: 0, modelsAdded: 0 };
      const added = list.filter((m) => !before.has(m.id)).length;
      return { modelsDiscovered: list.length, modelsAdded: added };
    } catch (error) {
      log('warn', 'dsh-providers: descubrimiento de modelos de %s tras guardar la clave: %s', id, error?.message);
      return { modelsDiscovered: 0, modelsAdded: 0, discoveryFailed: true };
    }
  }

  /**
   * Alta y baja de modelos sueltos en un proveedor existente.
   *
   * `action: "add"` suma los ids que no estén (sin tocar los metadatos ya declarados) y
   * `action: "remove"` los quita. El guardado pasa por los ajustes, igual que el alta de proveedor.
   */
  async function updateModels(payload) {
    const id = providerIdOf(payload);
    const action = payload.action === 'remove' ? 'remove' : 'add';
    const wanted = validateModelIds(payload.models ?? (typeof payload.model === 'string' ? [payload.model] : undefined));
    const cx = await catalogContext();
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    if (!route && !piProviderIds(cx).has(id)) throw new ProvidersError('unknown_provider', 'Ese proveedor no tiene una ruta que se pueda editar desde aquí.');
    const current = Array.isArray(route?.models) && route.models.length ? route.models : cx.pi.models(id).map((m) => ({ id: m.id }));
    const byId = new Map((Array.isArray(current) ? current : [])
      .filter((m) => isObject(m) && typeof m.id === 'string' && m.id)
      .map((m) => [m.id, m]));
    for (const modelId of wanted) {
      if (action === 'add') {
        if (!byId.has(modelId)) byId.set(modelId, { id: modelId });
      } else byId.delete(modelId);
    }
    const models = [...byId.values()];
    await persistModels(cx, id, models);
    return {
      provider: id,
      modelCount: models.length,
      models: models.map((m) => ({ id: m.id, ...(typeof m.name === 'string' ? { name: m.name } : {}) })),
    };
  }

  /**
   * Modelos de un proveedor y cuáles están ocultos en el selector.
   *
   * Ocultar es reversible y no toca la configuración del proveedor: la lista `hidden` del
   * selector (namespace `model-picker`, `provider\0model`) decide qué filas se ven. Así elegir
   * modelos no borra sus metadatos ni obliga a reescribir el proveedor.
   */
  async function visibleModels(payload) {
    const id = providerIdOf(payload);
    const cx = await catalogContext();
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    // Un proveedor integrado (builtin) puede no tener todavía una ruta materializada en los ajustes:
    // sus modelos salen del catálogo y la preferencia se guarda en el namespace del selector, sin tocar
    // la ruta, la clave ni las cuentas existentes.
    const known = route !== undefined || piProviderIds(cx).has(id);
    if (!known) throw new ProvidersError('unknown_provider', 'Ese proveedor no tiene una ruta que se pueda editar desde aquí.');
    const settings = getService('settings');
    const pickerEntry = () => {
      if (!settings || typeof settings.describe !== 'function') return undefined;
      return (settings.describe() ?? []).find((e) => e && e.ns === PICKER_SETTINGS_NS);
    };
    const readHidden = () => {
      const list = pickerEntry()?.value?.hidden;
      return (Array.isArray(list) ? list : []).filter((k) => typeof k === 'string' && k);
    };
    const source = Array.isArray(route?.models) && route.models.length ? route.models : cx.pi.models(id);
    const models = (Array.isArray(source) ? source : [])
      .filter((m) => isObject(m) && typeof m.id === 'string' && m.id)
      .map((m) => ({ id: m.id, ...(typeof m.name === 'string' ? { name: m.name } : {}) }))
      .slice(0, MAX_VISIBLE_MODELS);
    if (payload.hidden === undefined) return { provider: id, models, hidden: readHidden() };
    const prefix = `${id}\u0000`;
    const wanted = (Array.isArray(payload.hidden) ? payload.hidden : [])
      .filter((k) => typeof k === 'string' && k.startsWith(prefix));
    if (!settings || typeof settings.mutate !== 'function') {
      throw new ProvidersError('unavailable', 'El servicio de ajustes de CLDESH no está disponible.');
    }
    const value = readHidden().filter((k) => !k.startsWith(prefix)).concat(wanted);
    // La revisión sale del descriptor del selector: `hidden` vive en su namespace, no en el del
    // adaptador de modelos, así que `cx.revisions` no la conoce.
    const pickerRevision = pickerEntry()?.revision;
    try {
      await settings.mutate(PICKER_SETTINGS_NS, [{ op: 'set', path: ['hidden'], value }], pickerRevision);
    } catch (error) {
      log('warn', 'dsh-providers: no se pudo guardar la visibilidad de %s: %s', id, error?.message);
      throw new ProvidersError('settings_failed', 'No se pudo guardar qué modelos se ven.');
    }
    invalidate();
    return { provider: id, models, hidden: value };
  }

  async function refreshProvider(payload, context = {}) {
    const id = providerIdOf(payload);
    if (id === 'claude-code') return { modelCount: 5 };
    if (id === 'codex') return { modelCount: 3 };
    const cx = await catalogContext();
    const ids = piProviderIds(cx);
    if (id !== 'openai-codex' && !ids.has(id)) throw new ProvidersError('unknown_provider', 'Proveedor desconocido.');
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    let models;
    let liveEntries;
    if (cx.llm && typeof cx.llm.discoverModels === 'function' && id !== 'openai-codex') {
      liveEntries = await discoverLive(cx, id, { signal: context.signal });
    }
    if (liveEntries) {
      models = liveEntries;
    } else if (cx.llm && typeof cx.llm.discoverModels === 'function' && id !== 'openai-codex') {
      const request = { provider: id };
      if (typeof route?.baseURL === 'string' && route.baseURL) request.baseURL = route.baseURL;
      if (typeof route?.api === 'string' && route.api) request.api = route.api;
      const discoverNs = ids.get(id)?.settingsNs ?? cx.defaultNs;
      try {
        models = await boundedDiscovery(() => cx.llm.discoverModels(discoverNs, request, context.signal), context.signal, discoveryMs);
      } catch (error) {
        if (error instanceof ProvidersError) {
          log('warn', 'dsh-providers: discovery for %s stopped: %s', id, error.message);
          throw error;
        }
        log('warn', 'dsh-providers: discovery for %s failed: %s', id, error?.message);
        throw new ProvidersError('discovery_failed', mapErrorText(error?.message, 'No se pudieron obtener los modelos de este proveedor.'));
      }
    } else {
      models = cx.pi.models(id);
    }
    const discovered = liveEntries ?? toModelEntries(models);
    // `openai-codex` no es una ruta pi editable desde el panel: se informa sin guardar nada.
    if (id === 'openai-codex' || !isObject(cx.routes[id])) {
      return { modelCount: discovered.length, models: discovered, saved: false, live: Boolean(liveEntries) };
    }
    const list = mergeModels(cx.routes[id].models, servable(cx, id, discovered));
    await persistModels(cx, id, list);
    return { modelCount: list.length, models: list, saved: true, live: Boolean(liveEntries) };
  }

  // Modelos nuevos: la lista viva del proveedor contra lo que ya ofrece el selector.

  /** Última lista leída de cada proveedor: al agregar se guardan sus datos sin fiarse del navegador. */
  const listedByProvider = new Map();

  const catalogApis = (cx, id) => [...new Set(cx.pi.models(id).map((m) => m.api).filter(Boolean))];
  const builtinOf = (cx, id) => cx.pi.providers.find((p) => p.id === id);
  const nameOf = (cx, id) => piProviderIds(cx).get(id)?.displayName || builtinOf(cx, id)?.name || id;

  /** Modelos que hoy ofrece la ruta: los suyos o, sin lista propia, los del catálogo instalado. */
  function servedModels(cx, id) {
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const own = Array.isArray(route?.models) && route.models.length ? route.models : cx.pi.models(id).map((m) => ({ id: m.id }));
    return own.filter((m) => isObject(m) && typeof m.id === 'string' && m.id);
  }

  /**
   * Por qué el adaptador rechazaría este modelo, o `undefined` si lo acepta. Una sola entrada que no
   * acepta hace fallar la escritura entera de los ajustes, así que se filtra antes de guardar.
   */
  function blockedReason(cx, id, modelId) {
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    if (isObject(route?.modelOverrides) && Object.keys(route.modelOverrides).length > 0 && !route.models?.length) {
      return 'Este proveedor usa ajustes por modelo y no admite una lista propia.';
    }
    if (cx.pi.models(id).some((m) => m.id === modelId)) return undefined;
    if (!route?.api && catalogApis(cx, id).length !== 1) {
      return 'Este proveedor mezcla protocolos. Para usar este modelo, crea un proveedor personalizado con su dirección.';
    }
    if (!route?.baseURL && !builtinOf(cx, id)?.baseUrl) return 'Falta la dirección base del proveedor.';
    return undefined;
  }

  function servable(cx, id, entries) {
    const declared = new Set((Array.isArray(cx.routes[id]?.models) ? cx.routes[id].models : []).map((m) => m?.id));
    return entries.filter((entry) => declared.has(entry.id) || !blockedReason(cx, id, entry.id));
  }

  /** Dónde y con qué clave se pide la lista de un proveedor. */
  function listingTarget(cx, id) {
    const unreadable = { unsupported: 'Este proveedor no publica una lista de modelos que se pueda leer.' };
    if (id === 'openai-codex' || id === 'claude-code' || id === 'codex') return { unsupported: 'Usa los modelos de su cuenta; no publica una lista para consultar.' };
    const route = isObject(cx.routes[id]) ? cx.routes[id] : undefined;
    const builtin = builtinOf(cx, id);
    const known = LISTING_OVERRIDES[id] ?? LIVE_DISCOVERY[id];
    const apis = catalogApis(cx, id);
    const api = route?.api || known?.api || (apis.length === 1 ? apis[0] : undefined);
    const baseURL = route?.baseURL || known?.baseURL || builtin?.baseUrl || cx.pi.models(id)[0]?.baseUrl;
    if (!LISTING_PROTOCOLS.has(api) || typeof baseURL !== 'string' || !baseURL || baseURL.includes('{')) return unreadable;
    const ref = isCredentialRefName(route?.apiKeyEnv) ? route.apiKeyEnv : builtin ? deriveKeyRef(id) : undefined;
    return { baseURL, api, ref, headers: route?.headers, keyRequired: ref !== undefined && !isPublicListing(baseURL) };
  }

  /** Proveedores del selector y si su lista se puede consultar. No sale a la red. */
  async function discoveryTargets() {
    const cx = await catalogContext();
    const ids = piProviderIds(cx);
    const providers = await Promise.all(Object.keys(cx.routes).filter((id) => ids.has(id)).map(async (id) => {
      const base = { id, name: nameOf(cx, id) };
      const target = listingTarget(cx, id);
      if (target.unsupported) return { ...base, status: 'unsupported', reason: target.unsupported };
      if (target.keyRequired) {
        const described = await safe(() => cx.credentials?.describe?.(target.ref));
        if (described?.configured !== true) return { ...base, status: 'needs_key' };
      }
      return { ...base, status: 'ready' };
    }));
    return { providers: providers.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })) };
  }

  async function discoverModels(payload, context = {}) {
    const id = providerIdOf(payload);
    const cx = await catalogContext();
    // Un adaptador ajeno (DeepSeek oficial, OpenCode) no tiene ruta aquí: actualiza su lista solo.
    if (!piProviderIds(cx).has(id) && id !== 'openai-codex') throw new ProvidersError('unsupported', 'Este proveedor actualiza su lista por su cuenta.');
    const target = listingTarget(cx, id);
    if (target.unsupported) throw new ProvidersError('unsupported', target.unsupported);
    const resolved = target.ref ? await safe(() => cx.credentials?.resolve?.(target.ref)) : undefined;
    const apiKey = typeof resolved?.value === 'string' && resolved.value ? resolved.value : undefined;
    if (!apiKey && target.keyRequired) throw new ProvidersError('needs_key', 'Falta la clave API de este proveedor.');
    const controller = new AbortController();
    let listed;
    try {
      listed = await boundedDiscovery(() => fetchListing({
        baseURL: target.baseURL, api: target.api, apiKey, headers: target.headers, signal: controller.signal, ...(fetchImpl ? { fetchImpl } : {}),
      }), context.signal, discoveryMs);
    } catch (error) {
      if (error instanceof ProvidersError) throw error;
      log('warn', 'dsh-providers: no se pudo leer la lista de %s: %s', id, error?.message);
      throw new ProvidersError('discovery_failed', 'No se pudo leer la lista de modelos del proveedor.');
    } finally {
      // Un plazo vencido o una cancelación también cortan el pedido que seguía en vuelo.
      controller.abort();
    }
    listedByProvider.set(id, new Map(listed.map((m) => [m.id, m])));
    const served = new Set(servedModels(cx, id).map((m) => m.id));
    const fresh = listed.filter((m) => !served.has(m.id)).sort(newestFirst);
    return {
      provider: id,
      name: nameOf(cx, id),
      total: listed.length,
      known: listed.length - fresh.length,
      truncated: fresh.length > MAX_SOURCE_MODELS,
      models: fresh.slice(0, MAX_SOURCE_MODELS).map((m) => {
        const blocked = blockedReason(cx, id, m.id);
        return blocked ? { ...m, blocked } : m;
      }),
    };
  }

  /** Lo que se guarda de un modelo nuevo: solo lo que el adaptador sabe leer. */
  function addedEntry(listed, id) {
    if (!listed) return { id };
    const { name, contextWindow, maxTokens, input } = listed;
    return {
      id,
      ...(name && name !== id ? { name } : {}),
      ...(contextWindow ? { contextWindow } : {}),
      // Algunas pasarelas repiten la ventana como salida máxima; así cada pedido fallaría.
      ...(maxTokens && (!contextWindow || maxTokens < contextWindow) ? { maxTokens } : {}),
      ...(input?.includes('image') ? { input: ['text', 'image'] } : {}),
    };
  }

  /** Un modelo recién agregado no puede quedar oculto por una elección anterior del selector. */
  async function unhide(id, modelIds) {
    const settings = getService('settings');
    if (typeof settings?.describe !== 'function') return false;
    const entry = (settings.describe() ?? []).find((e) => e?.ns === PICKER_SETTINGS_NS);
    const hidden = Array.isArray(entry?.value?.hidden) ? entry.value.hidden : [];
    const added = new Set(modelIds.map((modelId) => `${id}\u0000${modelId}`));
    const next = hidden.filter((key) => !added.has(key));
    if (next.length !== hidden.length) {
      try {
        await settings.mutate(PICKER_SETTINGS_NS, [{ op: 'set', path: ['hidden'], value: next }], entry.revision);
      } catch (error) {
        log('warn', 'dsh-providers: no se pudo volver a mostrar modelos de %s: %s', id, error?.message);
      }
    }
    return Array.isArray(entry?.value?.hiddenProviders) && entry.value.hiddenProviders.includes(id);
  }

  async function addModels(payload) {
    const id = providerIdOf(payload);
    const wanted = payload.models;
    if (!Array.isArray(wanted) || wanted.length === 0 || wanted.length > MAX_ADDED_MODELS
      || wanted.some((m) => typeof m !== 'string' || !m.trim() || m.length > 120 || /[\u0000-\u001f\u007f]/u.test(m))) {
      throw invalid(`Elige entre 1 y ${MAX_ADDED_MODELS} modelos válidos.`, ['models']);
    }
    const cx = await catalogContext();
    if (!piProviderIds(cx).has(id) || id === 'openai-codex') throw new ProvidersError('unknown_provider', 'Ese proveedor no tiene una ruta que se pueda editar desde aquí.');
    const current = servedModels(cx, id);
    const known = new Set(current.map((m) => m.id));
    const listed = listedByProvider.get(id);
    const added = [];
    const skipped = [];
    for (const modelId of wanted.map((m) => m.trim())) {
      const reason = known.has(modelId) ? 'Ya estaba en la lista.' : blockedReason(cx, id, modelId);
      if (reason) {
        skipped.push({ id: modelId, reason });
        continue;
      }
      known.add(modelId);
      added.push(addedEntry(listed?.get(modelId), modelId));
    }
    let providerHidden = false;
    if (added.length > 0) {
      await persistModels(cx, id, [...current, ...added]);
      providerHidden = await unhide(id, added.map((m) => m.id));
    }
    return { provider: id, added: added.map((m) => m.id), skipped, modelCount: current.length + added.length, providerHidden };
  }

  // models/meta

  async function modelsMeta(payload) {
    const routes = payload.routes;
    if (!Array.isArray(routes)) throw invalid('Falta "routes".', ['routes']);
    if (routes.length > MAX_META_ROUTES) throw invalid(`Máximo ${MAX_META_ROUTES} rutas.`, ['routes']);
    const wanted = [];
    routes.forEach((route, index) => {
      if (!isObject(route) || typeof route.provider !== 'string' || typeof route.model !== 'string'
        || !route.provider || !route.model || route.provider.length > 128 || route.model.length > 256) {
        throw invalid('Ruta no válida.', ['routes', String(index)]);
      }
      wanted.push({ provider: route.provider, model: route.model });
    });
    const llm = getService('llm');
    const pi = await piCatalog();
    const settingsRoutes = mergeRoutes(piSettingsLayers().effective);
    const registered = new Set();
    if (llm) for (const p of (await safe(() => llm.listProviders())) ?? []) if (typeof p?.id === 'string') registered.add(p.id);
    const catalogIndex = new Map();
    const catalogFor = (provider) => {
      if (!catalogIndex.has(provider)) catalogIndex.set(provider, new Map(pi.models(provider).map((m) => [m.id, m])));
      return catalogIndex.get(provider);
    };
    const meta = {};
    const seen = new Set();
    const queue = wanted.filter((r) => {
      const key = `${r.provider}\u0000${r.model}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const settingsIndex = new Map();
    const settingsFor = (provider, model) => {
      if (!settingsIndex.has(provider)) {
        const list = settingsRoutes[provider]?.models;
        settingsIndex.set(provider, new Map(Array.isArray(list) ? list.filter((m) => m && typeof m.id === 'string').map((m) => [m.id, m]) : []));
      }
      return settingsIndex.get(provider).get(model);
    };
    // Un índice compartido: shift() con 16 trabajadores copiaba la cola en cada modelo.
    let nextRoute = 0;
    const worker = async () => {
      for (;;) {
        const index = nextRoute;
        nextRoute += 1;
        if (index >= queue.length) return;
        const r = queue[index];
        const entry = {};
        const fromCatalog = catalogFor(r.provider).get(r.model);
        const fromSettings = settingsFor(r.provider, r.model);
        for (const source of [fromCatalog, fromSettings]) {
          if (!source) continue;
          if (Number.isFinite(source.contextWindow)) entry.contextWindow = source.contextWindow;
          if (Number.isFinite(source.maxTokens)) entry.maxTokens = source.maxTokens;
          if (Array.isArray(source.input)) entry.input = source.input.filter((x) => typeof x === 'string');
          if (source.reasoningEfforts === false) entry.reasoning = false;
          else if (isObject(source.reasoningEfforts)) entry.reasoning = true;
          else if (typeof source.reasoning === 'boolean') entry.reasoning = source.reasoning;
          if (isObject(source.cost) && Number.isFinite(source.cost.input) && Number.isFinite(source.cost.output)) {
            entry.cost = { input: source.cost.input, output: source.cost.output };
          }
        }
        if (llm && registered.has(r.provider)) {
          const info = await safe(() => llm.resolveModelInfo(r.provider, r.model));
          if (info) {
            if (Number.isFinite(info.context?.contextWindow)) entry.contextWindow = info.context.contextWindow;
            if (Number.isFinite(info.defaultMaxTokens)) entry.maxTokens = info.defaultMaxTokens;
            if (Array.isArray(info.inputModalities)) entry.input = [...info.inputModalities];
            if (info.reasoning && Array.isArray(info.reasoning.efforts)) entry.reasoning = info.reasoning.efforts.length > 0;
          }
        }
        if (entry.cost && entry.cost.input + entry.cost.output === 0) {
          // pi-ai pone 0/0 en los planes por suscripción y en los modelos sin tarifa publicada:
          // solo es «gratis» lo que el propio id declara así (`:free`, `-free`). El resto, sin precio.
          delete entry.cost;
          if (isFreeModelId(r.model)) entry.free = true;
        } else if (entry.cost) entry.free = false;
        if (r.provider === 'opencode-free' && entry.free !== false) entry.free = true;
        if (Object.keys(entry).length > 0) meta[`${r.provider}\u0000${r.model}`] = entry;
      }
    };
    await Promise.all(Array.from({ length: Math.min(16, queue.length) }, worker));
    return { meta };
  }

  /**
   * Tras un OAuth pi autorizado: si el proveedor no tiene ruta en los ajustes, crea la suya vacía
   * (`providers.<id> = {}`, sin `apiKeyEnv`) para que el adaptador lo registre y use la credencial
   * OAuth. Devuelve `true` si la creó; no lanza por falta de servicio de ajustes.
   */
  async function ensureProviderRoute(id) {
    const settings = getService('settings');
    if (!settings || typeof settings.mutate !== 'function') return false;
    const cx = await catalogContext();
    if (isObject(cx.routes[id])) return false;
    const info = piProviderIds(cx).get(id);
    if (!info) return false;
    const ns = info.settingsNs ?? cx.defaultNs ?? PI_SETTINGS_NS;
    const path = Array.isArray(info.settingsPath) && info.settingsPath.length > 0 ? [...info.settingsPath] : ['providers', id];
    try {
      await settings.mutate(ns, [{ op: 'set', path, value: {} }], cx.revisions.get(ns));
    } catch (error) {
      log('warn', 'dsh-providers: no se pudo activar la ruta %s tras el OAuth: %s', id, error?.message);
      throw new ProvidersError('settings_failed', 'La cuenta quedó conectada, pero no se pudo activar el proveedor en los ajustes. Revisa Modelos y vuelve a intentarlo.');
    }
    invalidate();
    return true;
  }

  return { catalog, providerView, connectKey, disconnectProvider, refreshProvider, updateModels, visibleModels, createProvider, createAccount, deleteProvider, modelsMeta, ensureProviderRoute, discoveryTargets, discoverModels, addModels };
}
