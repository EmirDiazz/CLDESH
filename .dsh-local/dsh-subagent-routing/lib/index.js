import { readFileSync } from 'node:fs';
import { Service } from '@deepseek-ai/cordis';
import { MAX_BODY_BYTES as SHARED_MAX_BODY_BYTES, createRouteFetch as createSharedRouteFetch, readJsonBody as readSharedJsonBody } from '../../dsh-rpc-shared/transport.js';
import z from '@deepseek-ai/schemastery';
import { isVolatile } from '@deepseek-ai/cosmokit';
import { assertBridgeRoute, bridgePolicyForAgent, bridgeToolDenial, createBridgeRequestGuard, createBridgeStreamGuard } from './bridge-model-policy.js';
import { parentAgentOptionsForDelegation, readModelSelection } from './model-selection-compat.js';
import { isSubagentHeader } from './control-plane.js';

export const name = 'subagent-routing';
export const inject = ['settings', 'tools'];
// DSH 0.2.x: el valor editable en caliente es un campo `volatile` (referencia `.get()` que el servicio
// de ajustes actualiza al escribir); las rutas ya no viven en `ctx.settings.get(<ns>)`.
export const Config = z.object({
  nativeRoutes: z.array(z.object({ provider: z.string().min(1).required(), model: z.string().min(1).required() })).default([]).volatile(),
  // Herramientas `acp_*` que la persona habilitó en «Tus subagentes». Vacío = ninguna.
  acpRoutes: z.array(z.string().min(1)).default([]).volatile(),
});
// En 0.2.x el espacio de nombres de los ajustes es el id de la fila del perfil, no un nombre libre.
export const SETTINGS_NS = 'dsh-subagent-routing';
export const MODEL_SELECTION_NS = 'subagent-model-selection-settings';
const key = r => `${r.provider}\0${r.model}`;
const same = (a, b) => a?.provider === b?.provider && a?.model === b?.model;
const DENIAL = 'Esta ruta de subagente no la eligió la persona. Usa select_subagent_model para elegir el proveedor y el modelo exactos; nunca sustituyas la ruta por tu cuenta.';
const ACP_DENIAL = 'Ese agente externo no está habilitado para delegar: la persona tiene que marcarlo en «Tus subagentes». Pídele que lo active ahí; no uses otro agente por tu cuenta.';

/** Runtime al que pertenece una herramienta `acp_*` (para agruparla y nombrarla en el panel). */
export function acpRuntime(toolName) {
  if (toolName.startsWith('acp_cline')) return { id: 'cline', label: 'Cline CLI' };
  if (toolName.startsWith('acp_opencode')) return { id: 'opencode', label: 'OpenCode CLI' };
  if (toolName.startsWith('acp_kiro')) return { id: 'kiro', label: 'Kiro CLI' };
  if (toolName.startsWith('acp_devin')) return { id: 'devin', label: 'Devin CLI' };
  return { id: toolName, label: toolName };
}

/** Nombre corto de una ruta ACP; el resto del texto (modelo fijado, etc.) queda en `label`. */
export function acpDisplayName(toolName) {
  const rest = toolName.slice('acp_'.length);
  const known = {
    devin: 'Devin', kiro: 'Kiro', cline: 'Cline', cline_free: 'Cline · gratis',
    opencode: 'OpenCode', opencode_free: 'OpenCode · gratis',
  };
  if (known[rest]) return known[rest];
  if (rest.startsWith('opencode_free_')) return 'OpenCode gratis · ' + rest.slice('opencode_free_'.length).replaceAll('_', ' ');
  return rest.replaceAll('_', ' ');
}

// Parse ONLY literal known fields. Never evaluate !!js/env entries in these patches.
export function extractModelVersion(text) {
  if (typeof text !== 'string' || !text) return null;
  const matches = [...text.toLowerCase().matchAll(/(?:^|[\s/_-])v?(\d+(?:[.-]\d+)*)(?!\d*k\b)(?=$|[\s/_-])/g)];
  if (matches.length === 0) return null;
  return matches.at(-1)[1].replaceAll('-', '.');
}

/**
 * Orden de presentación de las opciones de la pregunta: disponibles primero, la ya
 * habilitada visible sin buscarla, y después agrupadas por proveedor y modelo.
 * Es solo orden visual: la etiqueta exacta sigue apuntando a su candidata en el servidor.
 */
export function routePresentationOrder(routes) {
  const texto = (value) => String(value ?? '').toLocaleLowerCase('es');
  const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...routes].sort((a, b) =>
    Number(Boolean(b.available)) - Number(Boolean(a.available))
    || Number(Boolean(b.selected)) - Number(Boolean(a.selected))
    || comparar(texto(a.providerName ?? a.provider), texto(b.providerName ?? b.provider))
    || comparar(texto(a.provider), texto(b.provider))
    || comparar(texto(a.kind), texto(b.kind))
    || comparar(texto(a.model), texto(b.model)));
}

/** Descripción corta de una opción: runtime o API, versión pedida, estado real de la ruta. */
export function routeOptionDescription(route, { versionMismatch = false, requested = '' } = {}) {
  const partes = [];
  if (route.kind === 'acp') {
    partes.push('agente externo por ACP');
  } else if (route.kind === 'native') {
    const runtime = String(route.label ?? '').split(' · ')[0].trim();
    partes.push(runtime && runtime.length <= 40 && !runtime.includes(':') && runtime !== route.provider && runtime !== route.model
      ? `${runtime} (CLI oficial)` : 'CLI oficial (nativo)');
  } else {
    partes.push(route.providerName && route.providerName !== route.provider ? `${route.providerName} (API en CLDESH)` : 'API en CLDESH');
  }
  if (versionMismatch) partes.push(`versión distinta a ${requested}`);
  if (route.selected) partes.push('ya habilitada');
  if (!route.available) partes.push('no disponible');
  return partes.join(' · ');
}

export function literalRows(text) {
  return text.split(/(?=^\s*- id:)/m).flatMap(block => {
    const field = name => block.match(new RegExp(`^\\s+${name}:\\s*([^\\r\\n#]+)`, 'm'))?.[1]?.trim().replace(/^['"]|['"]$/g, '');
    const effort = field('reasoningEffort') ?? field('reasoning_effort');
    const plugin = field('name');
    if (!plugin) return [];
    return [{ plugin, providerName: field('providerName'), provider: field('provider'), model: field('model'), toolName: field('toolName'), reasoningEffort: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(effort) ? effort : null }];
  });
}
export function readPins(nativeText, apiText, acpText = '') {
  const native = literalRows(nativeText).filter(r => /dsh-subagent-(claude-code|codex)$/.test(r.plugin) && r.model).map(r => {
    const provider = r.providerName ?? (r.plugin.endsWith('claude-code') ? 'claude-code' : 'codex');
    return { provider, model: r.model, kind: 'native', toolName: `subagent_${provider.replaceAll('-', '_')}`, reasoningEffort: r.reasoningEffort, label: `${r.plugin.endsWith('claude-code') ? 'Claude Code' : 'Codex'} · ${provider} / ${r.model}: CLI oficial; autenticación configurada en el CLI` };
  });
  const aliases = literalRows(apiText).filter(r => r.toolName && r.provider === 'spawn' && r.model).map(r => {
    // Nested agentOptions.provider is the second provider literal in the block.
    const block = apiText.split(/(?=^\s*- id:)/m).find(b => b.includes(`toolName: ${r.toolName}`));
    const provider = [...block.matchAll(/^\s+provider:\s*([^\r\n#]+)/gm)].at(-1)?.[1].trim();
    return { provider, model: r.model, kind: 'api', toolName: r.toolName, reasoningEffort: r.reasoningEffort, label: `${provider} / ${r.model}: modelos de CLDESH; conexión del proveedor` };
  });
  // Herramientas fijas de agentes externos (dsh-extra-tools/subagent con toolName acp_*), tal como
  // las monta el preset del perfil: aquí solo se leen literales, nunca se ejecuta nada del YAML.
  const acp = literalRows(acpText)
    .filter(r => r.toolName && r.toolName.startsWith('acp_') && r.plugin === 'dsh-extra-tools/subagent' && typeof r.provider === 'string' && r.provider)
    .map(r => ({ toolName: r.toolName, provider: r.provider }));
  return { native, aliases, acp };
}

/** Lee `nativeRoutes` de una referencia volatile (0.2.x) o de un arreglo plano (fixtures). */
export function readNativeRoutes(source) {
  const value = isVolatile(source) ? source.get() : source;
  return Array.isArray(value) ? value : [];
}

/**
 * Los literales de los parches se leen cuando hacen falta, no en cada montaje del plugin.
 * @param {() => { native: any[], aliases: any[], acp?: any[] }} [load]
 */
export function lazyPins(load = () => readPins(
  readFileSync(new URL('../../dsh-native-agents/cordis.patch.yml', import.meta.url), 'utf8'),
  readFileSync(new URL('../../dsh-api-agents/preset.fragment.yml', import.meta.url), 'utf8'),
  readFileSync(new URL('../../../cordis.patch.yml', import.meta.url), 'utf8'),
)) {
  let value;
  const read = () => (value ??= load());
  return {
    get native() { return read().native; },
    get aliases() { return read().aliases; },
    get acp() { return read().acp; },
  };
}

/**
 * @param {{ getService: (name: string) => any, pins?: { native: any[], aliases: any[], acp?: any[] }, nativeRoutes?: () => any[], acpRoutes?: () => string[] }} options
 */
export function createRoutingHost({ getService, pins = { native: [], aliases: [] }, nativeRoutes = () => [], acpRoutes = () => [] }) {
  const settings = () => getService('settings');
  const apiPreference = () => readModelSelection(getService('subagentModelSelection'));
  function selected(route) {
    if (route.kind === 'native') return nativeRoutes().some(r => same(r, route));
    if (route.kind === 'acp') return acpRoutes().includes(route.toolName);
    const pref = apiPreference();
    return pref.enabled && pref.allowedModels.some(r => same(r, route));
  }
  function assertSelected(route, agent) {
    if (bridgePolicyForAgent(agent)) { assertBridgeRoute(route, { effort: false }); return; }
    if (!selected(route)) throw new Error(`${DENIAL} Requested ${route.provider} / ${route.model}: use select_subagent_model with provider="${route.provider}" model="${route.model}" and ask the person to enable it, or choose a registered route. Esto no es cuota ni cuenta: no sustituyas la ruta sin la persona.`);
  }
  function fixedRoutes() {
    return [...pins.native, ...pins.aliases]
      .filter(r => typeof r.toolName === 'string' && typeof r.provider === 'string' && typeof r.model === 'string')
      .map(r => ({ toolName: r.toolName, provider: r.provider, model: r.model, reasoningEffort: r.reasoningEffort ?? null }));
  }
  function getFixedRoute(toolName) {
    if (typeof toolName !== 'string') return null;
    return fixedRoutes().find(r => r.toolName === toolName) ?? null;
  }
  async function catalog() {
    const llm = getService('llm');
    const subagents = getService('subagents');
    const native = new Map(pins.native.map(r => [key(r), r]));
    // Keep previously selected pins removable after a provider/pin is removed.
    for (const r of nativeRoutes()) {
      if (!native.has(key(r))) native.set(key(r), { ...r, kind: 'native', label: `${r.provider} / ${r.model}: ruta nativa retirada` });
    }
    const routes = [...native.values()].map(r => ({ ...r, selected: selected(r), available: !!r.toolName && !!subagents?.getProvider(r.provider) }));
    const failures = [];
    let providers = [];
    let providerListFailed = false;
    try { providers = llm ? await llm.listProviders() : []; }
    catch {
      providerListFailed = true;
      failures.push({ provider: '*', message: 'No se pudo cargar el catálogo de proveedores. No se seleccionó otra ruta.' });
    }
    const orderedProviders = [];
    const providerSeen = new Set();
    for (const provider of Array.isArray(providers) ? providers : []) {
      if (!provider || typeof provider.id !== 'string' || !provider.id || providerSeen.has(provider.id)) continue;
      providerSeen.add(provider.id);
      orderedProviders.push(provider);
    }
    const providerIds = new Set(orderedProviders.map(p => p.id));
    const api = new Map();
    const catalogStates = new Map();
    const providerResults = new Array(orderedProviders.length);
    let nextProvider = 0;
    const readProviderModels = async () => {
      for (;;) {
        const index = nextProvider++;
        if (index >= orderedProviders.length) return;
        const provider = orderedProviders[index];
        try {
          const models = await llm.listModels(provider.id);
          providerResults[index] = { models: Array.isArray(models) ? models : [] };
        } catch {
          providerResults[index] = { error: true };
        }
      }
    };
    // A small worker pool bounds provider discovery while keeping provider-order
    // output and per-provider failure reporting deterministic.
    await Promise.all(Array.from({ length: Math.min(4, orderedProviders.length) }, () => readProviderModels()));
    orderedProviders.forEach((provider, index) => {
      const result = providerResults[index];
      if (result?.error) {
        catalogStates.set(provider.id, 'error');
        failures.push({ provider: provider.id, message: 'No se pudo cargar el catálogo de modelos; no se eligió otra ruta.' });
        return;
      }
      catalogStates.set(provider.id, 'loaded');
      for (const model of result?.models ?? []) {
        if (!model || typeof model.id !== 'string' || !model.id) continue;
        // El nombre del catálogo («Modelo simulado», «DeepSeek V4.1 Flash») es mejor título que uno armado desde el id.
        const route = {
          provider: provider.id, model: model.id, kind: 'api',
          label: `${provider.name ?? provider.id} / ${model.id}: modelos de CLDESH; conexión del proveedor`,
          available: true, catalogStatus: 'available',
          ...(typeof model.name === 'string' && model.name.trim() ? { name: model.name.trim() } : {}),
          ...(typeof provider.name === 'string' && provider.name.trim() ? { providerName: provider.name.trim() } : {}),
        };
        api.set(key(route), route);
      }
    });
    // Catalog membership is advisory. Keep explicit stored routes and fixed aliases visible,
    // with unavailable providers visibly unavailable rather than substituting a version.
    // Un proveedor cuyo catálogo no cargó igual aporta su nombre legible para el encabezado del panel.
    const providerNameById = new Map(orderedProviders.map(p => [p.id, typeof p.name === 'string' && p.name.trim() ? p.name.trim() : '']));
    for (const route of [...apiPreference().allowedModels, ...pins.aliases]) {
      if (!api.has(key(route))) {
        const registered = providerIds.has(route.provider);
        const catalogStatus = providerListFailed || catalogStates.get(route.provider) === 'error'
          ? 'error'
          : !registered ? 'provider-missing' : 'model-missing';
        api.set(key(route), {
          ...route,
          kind: 'api',
          label: `${route.provider} / ${route.model}: modelos de CLDESH; conexión del proveedor`,
          available: false,
          catalogStatus,
          ...(providerNameById.get(route.provider) ? { providerName: providerNameById.get(route.provider) } : {}),
        });
      }
      else if (route.toolName) api.get(key(route)).toolName = route.toolName;
      if (route.toolName) api.get(key(route)).reasoningEffort = route.reasoningEffort ?? null;
    }
    routes.push(...[...api.values()].map(r => ({ ...r, selected: selected(r) })));
    // Agentes externos por ACP (Devin, Kiro, Cline, OpenCode y sus variantes gratuitas): son
    // herramientas fijas del preset, no modelos del catálogo LLM. Se pueden habilitar o quitar por
    // separado; `selected` solo refleja la lista guardada, no prueba sesión ni cuota.
    const seenAcp = new Set();
    for (const pin of Array.isArray(pins.acp) ? pins.acp : []) {
      if (!pin || typeof pin.toolName !== 'string' || !pin.toolName.startsWith('acp_') || seenAcp.has(pin.toolName)) continue;
      seenAcp.add(pin.toolName);
      const runtime = acpRuntime(pin.toolName);
      const name = acpDisplayName(pin.toolName);
      routes.push({
        kind: 'acp', provider: pin.provider, model: pin.toolName, toolName: pin.toolName, name,
        runtime: runtime.label, runtimeId: runtime.id,
        label: `${name} · ${runtime.label}: agente externo por ACP`,
        available: !!subagents?.getProvider(pin.provider),
        selected: acpRoutes().includes(pin.toolName),
      });
    }
    return { routes, failures, fixedRoutes: fixedRoutes(), scope: 'profile', note: 'La disponibilidad confirma que el agente o modelo aparece registrado en el catálogo; no comprueba el inicio de sesión, la conexión ni la cuota. Los catálogos integrados son instantáneas de sesión; usa authorized_subagent para rutas API recién elegidas.' };
  }
  async function setSelection(payload) {
    if (!payload || typeof payload.provider !== 'string' || typeof payload.model !== 'string' || typeof payload.selected !== 'boolean') throw refusal('Se necesitan el proveedor, el modelo y el estado (selected) exactos.');
    if (payload.kind !== undefined && !['native', 'api', 'acp'].includes(payload.kind)) throw refusal('El tipo de ruta debe ser native, api o acp.');
    const candidates = (await catalog()).routes.filter(r => same(r, payload) && (payload.kind === undefined || r.kind === payload.kind));
    if (candidates.length > 1) throw refusal('Hay dos rutas con ese proveedor y modelo: indica native o api.');
    const route = candidates[0];
    if (!route) throw refusal('No existe una ruta con ese proveedor y modelo exactos.');
    if (payload.selected && !route.available) throw refusal('Esa ruta exacta no está disponible. No se activará otro proveedor.');
    const ns = route.kind === 'api' ? MODEL_SELECTION_NS : SETTINGS_NS;
    const field = route.kind === 'native' ? 'nativeRoutes' : route.kind === 'acp' ? 'acpRoutes' : 'allowedModels';
    // Revision checked, path addressed: preserve unrelated settings and reject stale writes.
    const descriptor = settings().describe({ redactSecrets: true }).find(d => d.ns === ns);
    if (!descriptor) throw refusal(`El espacio de ajustes ${ns} no está registrado.`);
    const before = route.kind === 'native' ? nativeRoutes() : route.kind === 'acp' ? acpRoutes() : apiPreference().allowedModels;
    const routes = route.kind === 'acp'
      ? before.filter(name => name !== route.toolName).concat(payload.selected ? [route.toolName] : [])
      : before.filter(r => !same(r, route)).concat(payload.selected ? [{ provider: route.provider, model: route.model }] : []);
    const ops = [{ op: 'set', path: [field], value: routes }];
    if (route.kind === 'api') ops.push({ op: 'set', path: ['enabled'], value: routes.length > 0 });
    await settings().mutate(ns, ops, descriptor.revision);
    return { ...route, selected: payload.selected };
  }
  function guard(exec) {
    if (bridgePolicyForAgent(exec.agent)) return bridgeToolDenial(exec);
    const args = exec.arguments ?? {};
    let route;
    if (exec.name === 'authorized_subagent') {
      if (typeof args.provider !== 'string' || typeof args.model !== 'string') return 'authorized_subagent requires an exact provider and model.';
      route = { provider: args.provider, model: args.model, kind: 'api' };
    } else if (exec.name === 'subagent' || exec.name === 'subagent_fork' || exec.name === 'subagent_explore' || exec.name === 'subagent_plan') {
      if ((args.provider === undefined) !== (args.model === undefined)) return 'Specify provider and model together; ask which provider when ambiguous.';
      if (args.provider !== undefined) route = { provider: args.provider, model: args.model, kind: 'api' };
      else {
        if (!exec.agent) return 'Subagent requires a caller with an exact selected route.';
        try { route = { ...parentAgentOptionsForDelegation(exec.agent), kind: 'api' }; } catch { return 'Unable to establish inherited subagent route; use authorized_subagent with exact selected provider/model.'; }
      }
    } else if (exec.name.startsWith('subagent_')) {
      route = [...pins.native, ...pins.aliases].find(r => r.toolName === exec.name);
      if (!route) return 'Unpinned or unsupported native subagent tool; choose an exact pinned provider/model instead.';
      if (args.provider !== undefined || args.model !== undefined || args.reasoning_effort !== undefined) return 'Pinned subagent tools cannot override their provider/model/effort; use authorized_subagent for API routes.';
    } else if (exec.name.startsWith('acp_')) {
      const pin = (Array.isArray(pins.acp) ? pins.acp : []).find(r => r.toolName === exec.name);
      if (!pin) return;
      return acpRoutes().includes(pin.toolName) ? undefined : `${ACP_DENIAL} (${acpDisplayName(pin.toolName)})`;
    } else return;
    return selected(route) ? undefined : DENIAL;
  }
  async function choose(args, exec, userQuestions) {
    exec.signal.throwIfAborted();
    let routes = (await catalog()).routes;
    const requested = String(args.model ?? args.query ?? '').trim();
    const normalize = value => String(value).toLowerCase().replace(/[-_/]+/g, ' ');
    let exactVersionMatch = true;

    if (args.provider !== undefined) routes = routes.filter(r => r.provider === args.provider);
    if (args.model !== undefined) {
      const exact = routes.filter(r => r.model === args.model);
      if (exact.length > 0) {
        routes = exact;
      } else {
        const requestedVer = extractModelVersion(args.model);
        const words = normalize(args.model).trim().split(/\s+/).filter(Boolean);
        const familyWords = words.filter(w => !/^v?\d+(?:\.\d+)*$/.test(w));
        if (requestedVer !== null && familyWords.length > 0) {
          const family = routes.filter(r => {
            const hay = normalize(`${r.label} ${r.provider} ${r.model} ${r.toolName ?? ''}`);
            return familyWords.every(w => hay.includes(w));
          });
          routes = family;
          exactVersionMatch = false;
        } else {
          routes = [];
        }
      }
    }
    if (args.query) {
      const requestedVer = extractModelVersion(args.query);
      const words = normalize(args.query).trim().split(/\s+/).filter(Boolean);
      const familyWords = words.filter(w => !/^v?\d+(?:\.\d+)*$/.test(w));
      const hasWordToken = (hay, word) => hay.split(/\s+/).some(t => t === word || (!/^\d+(?:\.\d+)*$/.test(word) && t.includes(word)));

      const exactMatches = routes.filter(r => {
        const hay = normalize(`${r.label} ${r.provider} ${r.model} ${r.toolName ?? ''}`);
        if (!words.every(word => hasWordToken(hay, word))) return false;
        if (requestedVer !== null) return extractModelVersion(r.model) === requestedVer;
        return true;
      });

      if (exactMatches.length > 0) {
        routes = exactMatches;
      } else if (requestedVer !== null && familyWords.length > 0) {
        routes = routes.filter(r => {
          const hay = normalize(`${r.label} ${r.provider} ${r.model} ${r.toolName ?? ''}`);
          return familyWords.every(word => hay.includes(word));
        });
        exactVersionMatch = false;
      } else {
        routes = [];
      }
    }
    if (routes.length === 0) throw new Error('No hay una ruta que coincida. No se sustituirá proveedor ni versión; revisa Tus subagentes.');
    if (routes.length > 40) throw new Error('Hay demasiadas rutas: limita la búsqueda al nombre del modelo solicitado, sin adivinar el proveedor. Puedes ver el catálogo completo en Tus subagentes.');
    if (exactVersionMatch && routes.length === 1 && routes[0].selected) {
      if (!routes[0].available) throw new Error('La ruta elegida ya no está disponible. No se usará otro proveedor.');
      assertSelected(routes[0]);
      return routes[0];
    }
    // Even one unselected match (or any version mismatch) needs an authentic human answer.
    // Labels map back to server-held candidates, never model-supplied booleans or a fabricated answer.
    const versionTag = exactVersionMatch ? '' : ' (versión distinta)';
    const labels = new Map(routePresentationOrder(routes).map(r => [`${r.provider} / ${r.model} [${r.kind}]${versionTag}`, r]));
    const cancel = 'Cancelar: no habilitar nada';
    const id = 'subagent-route';
    const questionText = exactVersionMatch
      ? '¿Qué proveedor y modelo quieres habilitar como subagente?'
      : `No existe ${requested}; estas son otras versiones: ¿cuál quieres habilitar?`;
    const detailText = exactVersionMatch
      ? 'Se habilita solo la opción elegida, sin sustituciones automáticas. Claude Code y Codex nativos usan el CLI oficial; las demás rutas usan la conexión de su proveedor en CLDESH.'
      : 'Ninguna coincide con la versión pedida: cada opción es una versión distinta. Se habilita solo la opción elegida, sin sustituciones automáticas. Claude Code y Codex nativos usan el CLI oficial; las demás rutas usan la conexión de su proveedor en CLDESH.';
    const answer = await userQuestions.ask({
      agent: exec.agent,
      signal: exec.signal,
      questions: [{
        id,
        header: exactVersionMatch ? 'Elegir proveedor' : 'Versión no encontrada',
        question: questionText,
        detail: detailText,
        options: [...labels].map(([label, r]) => ({
          label,
          description: routeOptionDescription(r, { versionMismatch: !exactVersionMatch, requested }),
        })).concat({ label: cancel, description: 'Cancelar: no habilitar ninguna ruta.' }),
        multiSelect: false,
      }],
    });
    exec.signal.throwIfAborted();
    const item = answer.answers.find(a => a.id === id);
    if (!item || item.custom || item.selected.length !== 1 || item.selected[0] === cancel) throw new Error('No route enabled: choice cancelled or not an exact offered option.');
    const route = labels.get(item.selected[0]);
    if (!route) throw new Error('No route enabled: invalid human selection.');
    const current = (await catalog()).routes.find(candidate => same(candidate, route) && candidate.kind === route.kind);
    exec.signal.throwIfAborted();
    if (!current?.available) throw new Error('La ruta elegida ya no está disponible. No se usará otro proveedor.');
    if (route.selected) {
      if (!selected(current)) throw new Error('La autorización de esta ruta cambió mientras elegías. Revisa Subagentes y vuelve a seleccionarla.');
      return { ...current, selected: true };
    }
    return setSelection({ provider: current.provider, model: current.model, kind: current.kind, selected: true });
  }
  return { catalog, setSelection, guard, choose, selected, assertSelected, getFixedRoute };
}

export class SubagentRouting extends Service {
  bridgeModelPolicyVersion = 1;
  constructor(ctx, pins, nativeRoutes, acpRoutes = () => []) {
    super(ctx, 'subagentRouting');
    this.host = createRoutingHost({ getService: n => ctx.get(n), pins, nativeRoutes, acpRoutes });
  }
  catalog() { return this.host.catalog(); }
  setSelection(payload) { return this.host.setSelection(payload); }
  choose(args, exec, userQuestions) { return this.host.choose(args, exec, userQuestions); }
  assertSelected(route, agent) { return this.host.assertSelected(route, agent); }
  getFixedRoute(toolName) { return this.host.getFixedRoute(toolName); }
  guard(exec) { return this.host.guard(exec); }
}
/** Tope y lectura del cuerpo: los del módulo compartido, una sola implementación. */
export const MAX_BODY_BYTES = SHARED_MAX_BODY_BYTES;
export const readJsonBody = readSharedJsonBody;

/** Negativa de la política: el texto está pensado para la persona y se publica tal cual en el panel. */
const refusal = (message) => Object.assign(new Error(message), { expose: true });

/**
 * Ruta del panel sobre el transporte compartido (`../../dsh-rpc-shared/transport.js`).
 * Lo propio de este paquete va por opciones: la negativa de la política se publica tal cual
 * (`expose`) y una cancelación responde 499 en vez de un error genérico.
 * @param {string} endpoint
 * @param {any} host
 * @param {{ logger?: { warn?: (...args: any[]) => void } }} [options]
 */
export function createRouteFetch(endpoint, host, options = {}) {
  return createSharedRouteFetch(endpoint, async (name, payload) => {
    const value = name === 'catalog' ? await host.catalog() : await host.setSelection(payload);
    return { ok: true, value };
  }, {
    ...options,
    methodPrefix: 'dsh-subagent-routing/',
    name: 'dsh-subagent-routing',
    // El panel manda el sobre mínimo (sin `payload` cuando no hace falta): se valida con la misma forma
    // de siempre en vez del esquema completo del host, que exige más campos.
    validateEnvelope: (body) => (body?.type === 'client-request' && typeof body.rpcId === 'string' && typeof body.method === 'string'
      ? { type: body.type, rpcId: body.rpcId, method: body.method, payload: body.payload }
      : undefined),
    // Una cancelación no es una negativa de la política: responde 499.
    mapError: (error) => (error instanceof Error && error.name === 'AbortError' ? new Response('aborted', { status: 499 }) : undefined),
    internalError: (error) => ({
      ok: false,
      error: {
        code: 'SUBAGENT_ROUTING_REFUSED',
        message: error instanceof Error && Reflect.get(error, 'expose') === true ? error.message : 'No se pudo completar la operación.',
      },
    }),
  });
}

// Workflow/Ralph/internal spawn paths do not necessarily call a subagent_* tool.
// Gate their actual DSH child model requests too, and pin the original route so
// another request middleware cannot silently substitute a different allowed one.
export function createDelegatedRequestGuard(routing) {
  const pinned = new WeakMap();
  return async (payload, next) => {
    const agent = payload.agent;
    const header = agent?.session?.header;
    if (!isSubagentHeader(header)) return next();
    let route = pinned.get(agent);
    if (!route) {
      const options = parentAgentOptionsForDelegation(agent);
      route = { provider: options.provider, model: options.model, kind: 'api' };
      if (typeof route.provider !== 'string' || typeof route.model !== 'string') throw new Error('No se pudo determinar la ruta del subagente. No se ejecutará otro modelo.');
      pinned.set(agent, route);
    }
    routing.assertSelected(route, agent);
    const resolved = await next();
    payload.signal?.throwIfAborted();
    routing.assertSelected(route, agent);
    if (!same(resolved, route)) throw new Error('El runtime intentó cambiar proveedor o modelo del subagente. Selecciona otra ruta explícitamente; no hay fallback automático.');
    return resolved;
  };
}

export function apply(ctx, config = {}) {
  const pins = lazyPins();
  const routing = new SubagentRouting(ctx, pins, () => readNativeRoutes(config?.nativeRoutes), () => readNativeRoutes(config?.acpRoutes));
  ctx.tools.guard(exec => routing.guard(exec));
  ctx.on('agent/request', createDelegatedRequestGuard(routing), { prepend: true });
  ctx.on('agent/request', createBridgeRequestGuard(), { prepend: true });
  ctx.on('llm/stream', createBridgeStreamGuard(id => ctx.get('agents')?.get(id)), { prepend: true });
  ctx.inject(['connection'], c => c.effect(() => {
    const disposers = [];
    try {
      for (const endpoint of ['catalog', 'selection/set']) disposers.push(c.connection.fetch.register({ path: `/api/dsh-subagent-routing/${endpoint}`, methods: ['POST'], requestBody: 'buffered', fetch: createRouteFetch(endpoint, routing, { logger: ctx.logger }) }));
    } catch (error) { for (const dispose of disposers.reverse()) dispose(); throw error; }
    return () => { for (const dispose of disposers.reverse()) dispose(); };
  }));
  return routing;
}
