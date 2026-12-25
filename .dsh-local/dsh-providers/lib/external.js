// Agentes externos (Cline, Kiro, Devin, Zed), catálogos de modelos de orígenes externos y estado del respaldo de modelos.
import { MAX_SOURCE_MODELS, ProvidersError, SOURCE_FAILURES, clip, firstAllowedUrl, invalid, isObject } from './helpers.js';

/**
 * @param {object} deps
 * @param {(name:string)=>any} deps.getService
 * @param {()=>any} deps.getExternalAgents
 * @param {(level:string, message:string, ...args:any[])=>void} deps.log
 */
export function createExternalViews({ getService, getExternalAgents, log }) {
  // External coding agents are a separate catalog from LLM providers. Their optional
  // service owns local discovery; refresh is an explicit user action and receives the
  // request signal so a disconnected client can cancel any bounded probe.
  function externalAgentsService() {
    const service = getExternalAgents();
    if (!service || typeof service.catalog !== 'function' || typeof service.refresh !== 'function') {
      throw new ProvidersError('unavailable', 'La detección de agentes externos todavía no está disponible.');
    }
    return service;
  }

  function externalAgentEntries(value) {
    const entries = Array.isArray(value?.entries) ? value.entries : [];
    const seen = new Set();
    const out = [];
    for (const item of entries) {
      if (!isObject(item) || !['cline', 'kiro', 'devin', 'zed'].includes(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      const docsUrl = typeof item.docsUrl === 'string' ? validateExternalAgentDocsUrl(item.id, item.docsUrl) : undefined;
      const models = Array.isArray(item.models) ? item.models.slice(0, 100).flatMap((model) => {
        if (!isObject(model) || typeof model.id !== 'string' || model.id.length === 0 || model.id.length > 160) return [];
        return [{ id: model.id, ...(typeof model.name === 'string' ? { name: clip(model.name, 100) } : {}) }];
      }) : [];
      out.push({
        id: item.id,
        installed: item.installed === true,
        state: typeof item.state === 'string' ? clip(item.state, 40) : 'unavailable',
        label: clip(item.label || (item.id === 'cline' ? 'Cline' : item.id === 'kiro' ? 'Kiro' : item.id === 'devin' ? 'Devin' : 'Zed'), 48),
        note: clip(item.note || '', 240),
        ...(docsUrl ? { docsUrl } : {}),
        models,
        ...(models.some((model) => model.id === item.currentModel) ? { currentModel: item.currentModel } : {}),
      });
    }
    return { entries: out };
  }

  function validateExternalAgentDocsUrl(id, value) {
    const allowed = id === 'cline'
      ? ['https://docs.cline.bot', 'https://cline.bot', 'https://github.com/cline/cline']
      : id === 'kiro'
        ? ['https://kiro.dev']
        : id === 'devin'
          ? ['https://docs.devin.ai']
          : ['https://zed.dev', 'https://github.com/zed-industries/zed'];
    const href = firstAllowedUrl(value, allowed);
    if (!href) return undefined;
    const parsed = new URL(href);
    if (parsed.hostname !== 'github.com') return href;
    const repositoryPath = id === 'cline' ? '/cline/cline' : id === 'zed' ? '/zed-industries/zed' : '';
    return parsed.pathname === repositoryPath || parsed.pathname.startsWith(`${repositoryPath}/`) ? href : undefined;
  }

  function externalAgentsStatus() {
    const service = externalAgentsService();
    return externalAgentEntries(service.catalog());
  }

  async function externalAgentsRefresh(_payload, context = {}) {
    const service = externalAgentsService();
    let value;
    try {
      value = await service.refresh({ signal: context.signal });
    } catch (error) {
      // El servicio ya explica el motivo (comprobación en curso, sandbox que bloquea el arranque de
      // Cline). Sin esta traducción el panel recibía «no se pudo completar la operación» y perdía lo
      // único que la persona puede hacer.
      throw sourceFailure(error, 'No se pudo comprobar la conexión de Cline. Vuelve a intentarlo; si sigue igual, revisa la instalación con scripts/install-cline.ps1.');
    }
    return externalAgentEntries(value);
  }

  // Agentes cuyo inicio de sesión se puede impulsar desde este panel: Devin (código pegado en una
  // PTY) y Kiro (código de dispositivo que se confirma en la página oficial). Cline y OpenCode
  // quedan fuera: su autenticación es una TUI de varios pasos que no se puede guiar desde acá.
  const EXTERNAL_CONNECT_AGENTS = Object.freeze(['devin', 'kiro']);
  const EXTERNAL_CONNECT_LABELS = Object.freeze({ devin: 'Devin', kiro: 'Kiro' });

  function assertExternalConnectAgent(payload) {
    const agent = isObject(payload) ? payload.agent : undefined;
    if (!EXTERNAL_CONNECT_AGENTS.includes(agent)) throw invalid('«agent» debe ser «devin» o «kiro».', ['agent']);
    return agent;
  }

  function externalConnectService() {
    const service = getExternalAgents();
    if (!service || typeof service.startAgentLogin !== 'function' || typeof service.agentLoginStatus !== 'function'
      || typeof service.submitAgentLogin !== 'function' || typeof service.cancelAgentLogin !== 'function') {
      throw new ProvidersError('unavailable', 'La conexión de agentes externos desde el panel no está disponible en esta instalación. Reinicia CLDESH para activarla.');
    }
    return service;
  }

  function externalLoginUrl(agent, value) {
    if (typeof value !== 'string') return undefined;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') return undefined;
      const host = url.hostname.toLowerCase();
      if (agent === 'devin') return host === 'app.devin.ai' && url.pathname.startsWith('/auth/') ? url.href : undefined;
      if (agent === 'kiro') {
        return host.endsWith('.awsapps.com') || host.endsWith('.amazonaws.com') || host === 'kiro.dev' || host.endsWith('.kiro.dev') ? url.href : undefined;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  function externalLoginView(value) {
    if (!isObject(value) || typeof value.phase !== 'string') return null;
    const agent = EXTERNAL_CONNECT_AGENTS.includes(value.id) ? value.id : undefined;
    if (!agent) return null;
    const view = { id: agent, phase: clip(value.phase, 40) };
    if (typeof value.flowId === 'string' && value.flowId) view.flowId = clip(value.flowId, 80);
    const authUrl = externalLoginUrl(agent, value.authUrl);
    if (authUrl) view.authUrl = authUrl;
    if (typeof value.deviceCode === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/u.test(value.deviceCode)) view.deviceCode = value.deviceCode;
    if (typeof value.message === 'string' && value.message) view.message = clip(value.message, 240);
    return view;
  }

  function connectFailure(error, fallback, agent) {
    if (error?.code === 'NOT_INSTALLED') {
      return new ProvidersError('not_installed', `No se encontró el CLI de ${EXTERNAL_CONNECT_LABELS[agent] ?? 'este agente'} en este equipo. Míralo en Agentes externos para instalarlo.`);
    }
    return sourceFailure(error, fallback);
  }

  async function externalAgentsConnectStart(payload) {
    const agent = assertExternalConnectAgent(payload);
    const service = externalConnectService();
    try {
      return externalLoginView(await service.startAgentLogin(agent));
    } catch (error) {
      throw connectFailure(error, 'No se pudo iniciar la conexión con el agente externo.', agent);
    }
  }

  function externalAgentsConnectStatus(payload) {
    const agent = assertExternalConnectAgent(payload);
    const view = externalLoginView(externalConnectService().agentLoginStatus());
    return view && view.id === agent ? view : null;
  }

  async function externalAgentsConnectSubmit(payload) {
    const agent = assertExternalConnectAgent(payload);
    const code = typeof payload.code === 'string' ? payload.code : '';
    if (code.trim() === '' || code.length > 4096 || /[\x00-\x1f\x7f]/u.test(code)) throw invalid('Pega el código que muestra la página de inicio de sesión.', ['code']);
    const service = externalConnectService();
    const current = externalLoginView(service.agentLoginStatus());
    if (!current || current.id !== agent) throw new ProvidersError('invalid_state', 'No hay un inicio de sesión en curso para ese agente.');
    try {
      return externalLoginView(await service.submitAgentLogin(code));
    } catch (error) {
      throw connectFailure(error, 'No se pudo enviar el código al CLI.', agent);
    }
  }

  async function externalAgentsConnectCancel(payload) {
    const agent = assertExternalConnectAgent(payload);
    try {
      return externalLoginView((await externalConnectService().cancelAgentLogin())?.flow);
    } catch (error) {
      throw connectFailure(error, 'No se pudo cancelar la conexión con el agente externo.', agent);
    }
  }

  // A source catalog only names what an external CLI says it can run. Comparing those names with
  // the profile is informative: nothing here authorizes, selects, or creates a route.
  function sourceCatalogService() {
    const service = getExternalAgents();
    if (!service || typeof service.sourcesModels !== 'function') {
      throw new ProvidersError('unavailable', 'El catálogo de modelos de orígenes externos todavía no está disponible.');
    }
    return service;
  }

  function sourceFailure(error, fallback) {
    const code = typeof error?.code === 'string' ? error.code : '';
    const known = SOURCE_FAILURES[code];
    // dsh-external-agents marca con `blocked: true` un START_FAILED que frenó el sandbox (EPERM): el panel
    // muestra «Bloqueado por el sandbox» en vez de «no se pudo iniciar». Solo cruza el booleano.
    if (code === 'START_FAILED' && error?.blocked === true) {
      return new ProvidersError(known[0], 'El sandbox o los permisos de Windows bloquean el arranque del CLI de este origen.', [], { blocked: true });
    }
    if (known) return new ProvidersError(known[0], known[1]);
    if (error?.name === 'AbortError') return new ProvidersError('cancelled', 'Se canceló la consulta del catálogo.');
    return new ProvidersError('discovery_failed', fallback ?? 'No se pudo obtener el catálogo de modelos de este origen.');
  }

  // Identifiers are compared, never rewritten: a value that does not fit is dropped, not clipped.
  const identity = (value, max) => (typeof value === 'string' && value.length > 0 && value.length <= max
    && !/[\x00-\x1f\x7f\s]/u.test(value));

  function sourceModelEntry(item) {
    if (!isObject(item)) return undefined;
    if (!identity(item.id, 240)) return undefined;
    if (item.sourceProvider !== undefined && !identity(item.sourceProvider, 120)) return undefined;
    const matched = item.state === 'matched';
    if (matched && (!identity(item.directProvider, 120) || !identity(item.directModel, 240))) return undefined;
    const name = typeof item.name === 'string' ? clip(item.name, 160) : '';
    const note = typeof item.note === 'string' ? clip(item.note, 240) : '';
    return {
      id: item.id,
      ...(name ? { name } : {}),
      ...(item.sourceProvider ? { sourceProvider: item.sourceProvider } : {}),
      ...(matched ? { directProvider: item.directProvider, directModel: item.directModel } : {}),
      state: matched ? 'matched' : 'unmapped',
      ...(note ? { note } : {}),
    };
  }

  function sourceReport(value, source, connection) {
    const observed = typeof value?.observedAt === 'string' ? Date.parse(value.observedAt) : Number.NaN;
    // Inventing a date here would present an old catalog as a fresh one.
    if (Number.isNaN(observed)) throw new ProvidersError('discovery_failed', 'El catálogo no trajo una fecha de observación válida.');
    const observedAt = new Date(observed).toISOString();
    const models = [];
    const seen = new Set();
    for (const item of Array.isArray(value?.models) ? value.models : []) {
      if (models.length >= MAX_SOURCE_MODELS) break;
      const entry = sourceModelEntry(item);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      models.push(entry);
    }
    const note = clip(typeof value?.note === 'string' ? value.note : '', 240);
    return {
      source,
      ...(connection ? { connection } : {}),
      observedAt,
      models,
      note: note || 'Catálogo informativo: no prueba conexión, sesión ni cuota.',
    };
  }

  async function sourcesModels(payload, context = {}) {
    const source = payload.source;
    if (source !== 'opencode' && source !== 'cline') throw invalid('«source» debe ser «opencode» o «cline».', ['source']);
    let connection;
    if (source === 'cline') {
      if (payload.connection !== 'cline' && payload.connection !== 'cline-pass') throw invalid('«connection» debe ser «cline» o «cline-pass».', ['connection']);
      connection = payload.connection;
    } else if (payload.connection !== undefined) {
      throw invalid('«connection» solo se acepta con «source: cline».', ['connection']);
    }
    const service = sourceCatalogService();
    let value;
    try {
      // `fresh` del panel («Volver a consultar») tiene que llegar al servicio: sin esto repetía el
      // catálogo guardado de los últimos minutos y podía seguir diciendo que un proveedor no existe.
      value = await service.sourcesModels({ source, ...(connection ? { connection } : {}), ...(payload.fresh === true ? { fresh: true } : {}), signal: context.signal });
    } catch (error) {
      throw sourceFailure(error);
    }
    return sourceReport(value, source, connection);
  }

  // The fallback plugin (dsh-model-fallback) keeps the recent route changes in memory. Only ids,
  // codes and times cross the wire: never the failing request's text.
  function fallbackStatus() {
    return readFallbackStatus(getService('modelFallback'));
  }

  function readFallbackStatus(service) {
    if (!service || typeof service.status !== 'function') {
      throw new ProvidersError('unavailable', 'El respaldo de modelos no está activo en esta instalación.');
    }
    let raw;
    try {
      raw = service.status();
    } catch (error) {
      log('warn', 'dsh-providers: fallback status failed: %s', error?.message);
      throw new ProvidersError('unavailable', 'No se pudo leer el estado del respaldo de modelos.');
    }
    // El esfuerzo va como campo aditivo: es la única forma de que el panel sepa con qué nivel se
    // reintentó cada ruta. Si la cadena no lo declara, la ruta queda con la forma de siempre.
    const route = (value) => (isObject(value) && identity(value.provider, 128)
      ? {
        provider: value.provider,
        ...(identity(value.model, 256) ? { model: value.model } : {}),
        ...(identity(value.reasoningEffort, 64) ? { reasoningEffort: value.reasoningEffort } : {}),
      }
      : undefined);
    const code = (value) => (typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,40}$/.test(value) ? value : undefined);
    const chain = (Array.isArray(raw?.chain) ? raw.chain : []).map(route).filter((r) => r?.model).slice(0, 50);
    const hops = [];
    for (const hop of Array.isArray(raw?.hops) ? raw.hops.slice(0, 20) : []) {
      const at = typeof hop?.at === 'string' ? Date.parse(hop.at) : Number.NaN;
      const hopCode = code(hop?.code);
      if (Number.isNaN(at) || !hopCode) continue;
      const from = route(hop.from);
      const to = route(hop.to);
      hops.push({ at: new Date(at).toISOString(), code: hopCode, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(hop.exhausted === true ? { exhausted: true } : {}) });
    }
    return {
      enabled: raw?.enabled !== false,
      onCodes: (Array.isArray(raw?.onCodes) ? raw.onCodes : []).map(code).filter(Boolean).slice(0, 20),
      chain,
      hops,
      ...(Array.isArray(raw?.cooldowns) ? { cooldowns: sanitizeCooldowns(raw.cooldowns) } : {}),
    };
  }

  function sanitizeCooldowns(items) {
    const cooldowns = [];
    for (const item of items.slice(0, 256)) {
      if (!identity(item?.provider, 128) || !identity(item?.model, 256)) continue;
      if (item.code !== 'QUOTA' && item.code !== 'RATE_LIMIT') continue;
      if (!Number.isSafeInteger(item.until) || item.until <= 0 || item.until > 8.64e15) continue;
      cooldowns.push({
        provider: item.provider,
        model: item.model,
        ...(identity(item.reasoningEffort, 64) ? { reasoningEffort: item.reasoningEffort } : {}),
        code: item.code,
        until: item.until,
      });
    }
    return cooldowns;
  }

  async function resetFallbackCooldowns() {
    const service = getService('modelFallback');
    if (typeof service?.status !== 'function' || typeof service.resetCooldowns !== 'function') {
      throw new ProvidersError('unavailable', 'Esta instalación no permite restablecer las pausas de rotación.');
    }
    try {
      await service.resetCooldowns();
    } catch {
      throw new ProvidersError('unavailable', 'No se pudieron restablecer las pausas de rotación. Vuelve a intentarlo.');
    }
    return readFallbackStatus(service);
  }

  return {
    externalAgentsStatus, externalAgentsRefresh,
    externalAgentsConnectStart, externalAgentsConnectStatus, externalAgentsConnectSubmit, externalAgentsConnectCancel,
    sourcesModels, fallbackStatus, resetFallbackCooldowns,
  };
}
