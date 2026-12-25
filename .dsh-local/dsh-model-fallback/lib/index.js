import { Service } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';

export const name = 'model-fallback';

const routeSchema = z.object({
	provider: z.string().min(1),
	model: z.string().min(1),
	// Effort propio del adaptador para esta ruta. Sin él, el salto degradaba el razonamiento y el
	// modelo elegido quedaba después como «razonamiento predeterminado» del proveedor anterior.
	reasoningEffort: z.string().min(1),
});

export const DEFAULT_CONFIG = {
	enabled: true,
	onCodes: ['QUOTA', 'AUTH', 'RATE_LIMIT'],
	chain: [],
	persistSelection: false,
};

// Los paneles en DSH 0.2.x solo leen campos `.volatile()` del Config.
export const Config = z.object({
	enabled: z.boolean().default(DEFAULT_CONFIG.enabled).volatile(),
	onCodes: z.array(z.string().min(1)).default([...DEFAULT_CONFIG.onCodes]).volatile(),
	chain: z.array(routeSchema).default([]).volatile(),
	persistSelection: z.boolean().default(DEFAULT_CONFIG.persistSelection).volatile(),
});

export const MAX_HOPS = 20;

export const COOLDOWN_CODES = ['QUOTA', 'RATE_LIMIT'];

export const COOLDOWN_TTL_MS = { QUOTA: 15 * 60_000, RATE_LIMIT: 60_000 };

const cooldownCodes = new Set(COOLDOWN_CODES);

const routeKey = (route) => `${route.provider}/${route.model}`;
const effortOf = (route) => (typeof route?.reasoningEffort === 'string' ? route.reasoningEffort.trim() : '');
// La espera sigue siendo por proveedor/modelo: el evento de fallo puede no traer el esfuerzo y la
// ruta que cae es esa. El dedupe de la cadena (uniqueRoutes) sí distingue el esfuerzo.

const providerLevelCodes = new Set(['AUTH', 'MISSING_CREDENTIAL', 'INVALID_CREDENTIAL']);

/**
 * `deriveKeyRef` del panel de Proveedores (`dsh-providers/lib/helpers.js`): el nombre de la credencial
 * de un proveedor. Se repite aquí para no depender del otro paquete y para poder reconocer, al guardar
 * una clave, a qué proveedor vetado pertenece.
 */
const keyRefFor = (provider) => `${String(provider).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;

/**
 * Proveedores a los que corresponde una referencia de credencial. Acepta las dos formas del host: la
 * referencia de entorno (`ANTHROPIC_API_KEY`) y el registro con alcance (`llm-pi-ai/anthropic`, que es
 * lo que llega al reconectar una cuenta con OAuth).
 * @param {Iterable<string>} providers
 * @param {string} ref
 */
export function providersMatchingRef(providers, ref) {
	const subject = typeof ref === 'string' ? ref.trim().toUpperCase() : '';
	if (!subject) return [];
	const matches = new Set();
	for (const candidate of providers) {
		const id = String(candidate ?? '');
		if (!id) continue;
		if (keyRefFor(id) === subject) matches.add(id);
		else if (subject.endsWith(`/${id.toUpperCase()}`)) matches.add(id);
	}
	return [...matches];
}

// Dos rutas son la misma cuando comparten proveedor, modelo y esfuerzo. Un esfuerzo ausente no es
// comodín: elegir «predeterminado» sobre una ruta pegada es una decisión nueva, igual que elegir un
// nivel concreto, y la regla anterior dejaba la cadena pisando esa elección.
function sameRoute(left, right) {
	return left !== undefined
		&& right !== undefined
		&& left.provider === right.provider
		&& left.model === right.model
		&& left.reasoningEffort === right.reasoningEffort;
}

function uniqueRoutes(chain) {
	const seen = new Set();
	const out = [];
	for (const route of chain) {
		const provider = typeof route?.provider === 'string' ? route.provider.trim() : '';
		const model = typeof route?.model === 'string' ? route.model.trim() : '';
		const effort = typeof route?.reasoningEffort === 'string' ? route.reasoningEffort.trim() : '';
		const key = `${provider}/${model}\u0000${effort}`;
		if (!provider || !model || seen.has(key)) continue;
		seen.add(key);
		out.push(effort ? { provider, model, reasoningEffort: effort } : { provider, model });
	}
	return out;
}

const isRef = (value) => value !== null && typeof value === 'object' && typeof value.get === 'function';

/**
 * Lee la configuración efectiva: referencias volátiles (0.2.x), un objeto plano (pruebas y 0.1.x)
 * o el `scope.get()` de `settings.register` (0.1.x). Lo que no tiene forma válida cae al valor por
 * defecto en vez de lanzar en medio de un pedido.
 */
export function readConfig(raw) {
	const field = (key) => {
		const value = raw?.[key];
		return isRef(value) ? value.get() : value;
	};
	const enabled = field('enabled');
	const onCodes = field('onCodes');
	const chain = field('chain');
	const persistSelection = field('persistSelection');
	return {
		enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_CONFIG.enabled,
		// Los códigos del host van en mayúsculas: `quota ` escrito a mano en Ajustes nunca coincidía y el
		// fallback no se disparaba sin ningún aviso. Se normalizan y se quitan repetidos.
		onCodes: Array.isArray(onCodes)
			? [...new Set(onCodes.filter((code) => typeof code === 'string').map((code) => code.trim().toUpperCase()).filter(Boolean))]
			: [...DEFAULT_CONFIG.onCodes],
		// Una ruta repetida en la cadena gastaba otro intento contra el mismo modelo que ya falló.
		chain: Array.isArray(chain) ? uniqueRoutes(chain) : [],
		// Por defecto, un salto de la cadena no reescribe la selección durable de la sesión.
		persistSelection: typeof persistSelection === 'boolean' ? persistSelection : DEFAULT_CONFIG.persistSelection,
	};
}

// User-selected subagents must preserve the exact route. A parent-chat fallback
// chain is not consent to substitute the child's provider or model after failure.
export function isDelegatedAgent(agent) {
	const header = agent?.session?.header;
	return header?.origin === 'subagent' || header?.parentSession !== undefined;
}

/**
 * Servicio de solo lectura `modelFallback`: lo consulta dsh-providers (`fallback/status`) para que
 * el panel de Rotación muestre qué cambio hubo y por qué. Guarda solo proveedor, modelo, código y
 * hora: nunca el texto del error ni datos de la sesión.
 */
export class ModelFallbackStatus extends Service {
	constructor(ctx, api) {
		super(ctx, 'modelFallback');
		this.api = api;
	}

	status() {
		return this.api.status();
	}

	/** Levanta la espera de todas las rutas; el resultado lo ignora quien llama. */
	resetCooldowns() {
		return this.api.resetCooldowns();
	}

	/**
	 * Borra el veto por AUTH/credencial del proveedor en todos los chats vivos. Lo llama
	 * `dsh-providers` después de guardar una clave o reconectar la cuenta: sin esto el chat donde falló
	 * seguía saltando ese proveedor aunque la credencial ya estuviera puesta.
	 * @param {string} provider
	 */
	clearProviderVeto(provider) {
		return this.api.clearVeto({ provider });
	}
}

export function apply(ctx, config = DEFAULT_CONFIG) {
	const composition = config ?? {};
	let current = readConfig(composition);
	let legacyScope;

	ctx.inject(['settings'], (sctx) => {
		const settings = sctx.settings;
		// 0.2.x: el panel propio reemplaza la página automática de Ajustes.
		if (typeof settings?.configure === 'function' && ctx.fiber) {
			try { sctx.effect(() => settings.configure({ auto: false }, ctx.fiber)); } catch { /* sin política de página */ }
		}
		// 0.1.x: el espacio de nombres propio con `register`.
		if (typeof settings?.register !== 'function') return;
		legacyScope = settings.register(name, Config, { base: Config(DEFAULT_CONFIG) });
		current = readConfig(legacyScope.get());
		legacyScope.watch?.(() => {
			current = readConfig(legacyScope.get());
		});
		sctx.effect(() => () => {
			legacyScope = undefined;
			current = readConfig(composition);
		});
	});

	// Con referencias volátiles se relee en cada uso: el Loader actualiza el valor sin remontar.
	const getConfig = () => (legacyScope ? current : readConfig(composition));

	/** agent → { sticky, lastRequest, failedProviders, failedRoutes } */
	const agentState = new WeakMap();
	/**
	 * Agentes con estado, en `WeakRef`. `agentState` es un WeakMap y no se puede recorrer; limpiar un
	 * veto al guardar una credencial necesita llegar a los chats vivos. Se poda al recorrer.
	 */
	const liveAgents = new Set();
	/** session → agent, to drop sticky when the user picks another model. */
	const sessionAgents = new WeakMap();
	/** Agentes con salto activo en WeakRef para hallarlos si `agent.session` se adjunta después. */
	const watching = new Set();
	const hops = [];
	// Cuota/límite es por ruta global, no por sesión.
	const cooldowns = new Map();

	function recordHop(entry) {
		hops.unshift({ at: new Date().toISOString(), ...entry });
		if (hops.length > MAX_HOPS) hops.length = MAX_HOPS;
	}

	function pruneCooldowns(now) {
		for (const [key, entry] of cooldowns) if (entry.until <= now) cooldowns.delete(key);
	}

	/** Deja la ruta en espera. Devuelve el registro vigente, o `undefined` si el código no espera. */
	function holdRoute(route, code, now) {
		const ttl = COOLDOWN_TTL_MS[code];
		if (ttl === undefined || typeof route?.model !== 'string' || route.model === '') return undefined;
		const key = routeKey(route);
		const entry = { provider: route.provider, model: route.model, code, until: now + ttl };
		const previous = cooldowns.get(key);
		if (previous === undefined || previous.until <= entry.until) cooldowns.set(key, entry);
		return cooldowns.get(key);
	}

	function isHeld(route, now) {
		const entry = cooldowns.get(routeKey(route));
		return entry !== undefined && entry.until > now;
	}

	function cooldownList(now) {
		pruneCooldowns(now);
		return [...cooldowns.values()]
			.map((entry) => ({ provider: entry.provider, model: entry.model, code: entry.code, until: entry.until }))
			.sort((left, right) => left.until - right.until || routeKey(left).localeCompare(routeKey(right)));
	}

	function resetCooldowns() {
		const removed = cooldowns.size;
		cooldowns.clear();
		return removed;
	}

	const api = {
		status() {
			const cfg = getConfig();
			return {
				enabled: cfg.enabled,
				onCodes: [...cfg.onCodes],
				chain: cfg.chain.map((route) => ({ ...route })),
				hops: hops.map((hop) => ({ ...hop, ...(hop.from ? { from: { ...hop.from } } : {}), ...(hop.to ? { to: { ...hop.to } } : {}) })),
				cooldowns: cooldownList(Date.now()),
			};
		},
		resetCooldowns,
		clearVeto,
	};
	try {
		new ModelFallbackStatus(ctx, api);
	} catch (error) {
		ctx.logger?.debug?.('model-fallback: status service unavailable: %s', error?.message);
	}

	function ensureState(agent) {
		let state = agentState.get(agent);
		if (!state) {
			state = { sticky: undefined, lastRequest: undefined, failedProviders: new Set(), failedRoutes: new Set() };
			agentState.set(agent, state);
			liveAgents.add(new WeakRef(agent));
		}
		return state;
	}

	/** Recorre el estado de cada chat vivo y descarta las referencias ya recolectadas. */
	function forEachState(visit) {
		for (const ref of [...liveAgents]) {
			const agent = ref.deref();
			if (agent === undefined) { liveAgents.delete(ref); continue; }
			const state = agentState.get(agent);
			if (state !== undefined) visit(state, agent);
		}
	}

	/**
	 * Borra el veto de un proveedor (y de sus rutas) en todos los chats vivos. Se llama cuando la
	 * credencial del proveedor se guarda, se reconecta o cambia su configuración: el veto por
	 * `AUTH`/`MISSING_CREDENTIAL`/`INVALID_CREDENTIAL` pedía justamente eso, y hasta ahora sobrevivía al
	 * arreglo dentro del mismo chat.
	 * @param {{provider?: string, model?: string, ref?: string}} [what]
	 * @returns {number} cuántos vetos se borraron
	 */
	function clearVeto({ provider, model, ref } = {}) {
		const explicit = typeof provider === 'string' && provider !== '' ? provider : undefined;
		let cleared = 0;
		forEachState((state) => {
			const targets = new Set();
			if (explicit !== undefined) targets.add(explicit);
			if (typeof ref === 'string' && ref.trim() !== '') {
				const known = [...state.failedProviders];
				for (const key of state.failedRoutes) {
					const at = key.indexOf('/');
					if (at > 0) known.push(key.slice(0, at));
				}
				for (const match of providersMatchingRef(known, ref)) targets.add(match);
			}
			for (const target of targets) {
				if (state.failedProviders.delete(target)) cleared += 1;
				const prefix = `${target}/`;
				for (const key of [...state.failedRoutes]) {
					if (!key.startsWith(prefix)) continue;
					// Con modelo explícito sólo se borra esa ruta; sin él, todas las del proveedor.
					if (typeof model === 'string' && model !== '' && key !== `${target}/${model}`) continue;
					if (state.failedRoutes.delete(key)) cleared += 1;
				}
			}
		});
		if (cleared > 0) ctx.logger?.info?.('model-fallback: %s veto(s) cleared after a credential or settings update', String(cleared));
		return cleared;
	}

	/** Reintenta una vez todos los proveedores vetados por credencial: cambió la configuración del adaptador. */
	function clearProviderVetoes() {
		let cleared = 0;
		forEachState((state) => {
			for (const target of [...state.failedProviders]) {
				if (state.failedProviders.delete(target)) cleared += 1;
				const prefix = `${target}/`;
				for (const key of [...state.failedRoutes]) if (key.startsWith(prefix) && state.failedRoutes.delete(key)) cleared += 1;
			}
		});
		if (cleared > 0) ctx.logger?.info?.('model-fallback: %s veto(s) cleared after a settings update', String(cleared));
		return cleared;
	}

	function rememberSession(agent) {
		if (agent?.session !== null && typeof agent?.session === 'object') sessionAgents.set(agent.session, agent);
	}

	function agentForSession(session) {
		const known = sessionAgents.get(session);
		if (known !== undefined) return known;
		for (const ref of [...watching]) {
			const agent = ref.deref();
			if (agent === undefined) { watching.delete(ref); continue; }
			if (agent.session === session) return agent;
		}
		return undefined;
	}

	function watchAgent(agent) {
		for (const ref of [...watching]) if (ref.deref() === undefined) watching.delete(ref);
		watching.add(new WeakRef(agent));
	}

	function forgetAgent(agent) {
		for (const ref of [...watching]) {
			const watched = ref.deref();
			if (watched === undefined || watched === agent) watching.delete(ref);
		}
		for (const ref of [...liveAgents]) {
			const watched = ref.deref();
			if (watched === undefined || watched === agent) liveAgents.delete(ref);
		}
	}

	function pickNext(agent, cfg, now) {
		const state = agentState.get(agent);
		const providers = state?.failedProviders ?? new Set();
		const routes = state?.failedRoutes ?? new Set();
		for (const route of cfg.chain) {
			const key = routeKey(route);
			if (routes.has(key) || providers.has(route.provider) || isHeld(route, now)) continue;
			return route;
		}
		return undefined;
	}

	/**
	 * Guardar o reconectar una credencial deja sin efecto el veto por AUTH/credencial del proveedor: la
	 * persona ya hizo lo que el veto pedía. Antes el chat donde falló seguía saltándolo hasta abrirse
	 * otro. Las dos formas del host están cubiertas: la referencia de entorno que se guarda desde
	 * Proveedores y el registro con alcance del flujo OAuth.
	 */
	const onCredentialUpdated = (subject) => {
		try {
			clearVeto({ ref: subject });
		} catch (error) {
			ctx.logger?.warn?.('model-fallback: clearing a provider veto failed: %s', error?.message);
		}
	};
	ctx.on?.('credentials/reference-updated', onCredentialUpdated);
	ctx.on?.('credentials/record-updated', onCredentialUpdated);
	// Cambió la configuración del adaptador de modelos (ruta nueva, `apiKeyEnv`, modelos): los
	// proveedores vetados por credencial vuelven a intentarse una vez en cada chat vivo. Los ajustes de
	// otros plugins (el selector, este mismo) no tocan el veto.
	ctx.on?.('settings/document-updated', (ns) => {
		if (typeof ns !== 'string' || !/^llm(?:-|$)/u.test(ns)) return;
		try {
			clearProviderVetoes();
		} catch (error) {
			ctx.logger?.warn?.('model-fallback: clearing provider vetoes failed: %s', error?.message);
		}
	});

	ctx.on('agent/request-error', async (payload, next) => {
		const { agent, failure, provider, signal } = payload ?? {};
		if (isDelegatedAgent(agent)) return next();
		const cfg = getConfig();
		if (!cfg.enabled || signal?.aborted === true || cfg.chain.length === 0) return next();
		if (agent === undefined || agent === null || typeof failure?.code !== 'string' || !cfg.onCodes.includes(failure.code)) return next();

		const state = ensureState(agent);
		rememberSession(agent);
		const now = Date.now();
		const active = state.sticky;
		const sent = state.lastRequest;
		state.lastRequest = undefined;
		const from = sent?.provider === provider && sent?.model ? sent : active ?? (typeof provider === 'string' ? { provider, model: typeof payload.model === 'string' ? payload.model : undefined } : undefined);
		if (from?.model) {
			if (cooldownCodes.has(failure.code)) holdRoute(from, failure.code, now);
			else state.failedRoutes.add(routeKey(from));
		} else if (typeof provider === 'string') state.failedProviders.add(provider);
		if (providerLevelCodes.has(failure.code) && typeof provider === 'string' && provider) state.failedProviders.add(provider);

		pruneCooldowns(now);
		const route = pickNext(agent, cfg, now);
		if (route === undefined) {
			ctx.logger.warn(
				cfg.chain.some((candidate) => isHeld(candidate, now))
					? 'model-fallback: %s on %s; every remaining route is cooling down'
					: 'model-fallback: %s on %s and no unused route left; preserving the original failure',
				failure.code,
				provider,
			);
			recordHop({ code: failure.code, ...(from ? { from: compactRoute(from) } : {}), exhausted: true });
			return next();
		}

		const previous = state.sticky;
		state.sticky = route;
		watchAgent(agent);
		ctx.logger.info(
			'model-fallback: %s on %s; retrying with %s',
			failure.code,
			provider,
			routeKey(route),
		);
		recordHop({
			code: failure.code,
			...(from ? { from: compactRoute(from) } : {}),
			to: { provider: route.provider, model: route.model, ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}) },
		});
		if (previous !== undefined && sameRoute(previous, route)) return { kind: 'retry' };
		if (cfg.persistSelection) {
			try {
				agent.session.append('model/selection', {
					provider: route.provider,
					model: route.model,
					...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
				});
			} catch (error) {
				ctx.logger.warn('model-fallback: failed to record model/selection: %o', error);
			}
		}
		return { kind: 'retry' };
	});

	ctx.on(
		'agent/request',
		async (payload, next) => {
			const resolved = await next();
			const agent = payload.agent;
			rememberSession(agent);
			if (isDelegatedAgent(agent)) return resolved;
			const state = agent != null ? agentState.get(agent) : undefined;
			const route = state?.sticky;
			const cfg = getConfig();
			if (!cfg.enabled || agent == null) return resolved;
			const selected = route ?? resolved;
			const now = Date.now();
			const held = selected?.provider && selected?.model && isHeld(selected, now);
			if (!held && route === undefined) {
				if (selected?.provider && selected?.model) ensureState(agent).lastRequest = compactRoute(selected);
				else if (state) state.lastRequest = undefined;
				return resolved;
			}
			let target = route;
			if (selected?.provider && selected?.model && isHeld(selected, now)) {
				const st = ensureState(agent);
				pruneCooldowns(now);
				const heldCode = cooldowns.get(routeKey(selected))?.code ?? 'COOLDOWN';
				target = pickNext(agent, cfg, now);
				if (target === undefined) {
					if (resolved?.provider && resolved?.model && !isHeld(resolved, now)) {
						st.sticky = undefined;
						st.lastRequest = compactRoute(resolved);
						return resolved;
					}
					st.lastRequest = undefined;
					throw new Error('Las rutas de rotación están en espera. Vuelve a intentarlo al vencer la pausa o reactívalas desde Rotación.');
				}
				const prev = st.lastRequest;
				watchAgent(agent);
				if (!prev || !sameRoute(prev, target)) {
					recordHop({ code: heldCode, from: compactRoute(selected), to: compactRoute(target) });
				}
			}
			ensureState(agent).lastRequest = compactRoute(target);
			// Descartar esfuerzo heredado del proveedor original para no degradar la ruta destino.
			const { reasoningEffort: _inheritedEffort, ...withoutInheritedEffort } = resolved ?? {};
			return {
				...withoutInheritedEffort,
				provider: target.provider,
				model: target.model,
				...(target.reasoningEffort ? { reasoningEffort: target.reasoningEffort } : {}),
			};
		},
		{ prepend: true },
	);

	ctx.on('session/event', (session, event) => {
		if (event.type !== 'model/selection') return;
		const agent = agentForSession(session);
		if (agent === undefined) return;
		const state = agentState.get(agent);
		if (state?.sticky === undefined) return;
		const picked = event.data;
		if (sameRoute(state.sticky, picked)) return;
		agentState.delete(agent);
		forgetAgent(agent);
		ctx.logger.info(
			'model-fallback: user selected %s/%s; clearing fallback state',
			picked.provider,
			picked.model,
		);
	});
}

function compactRoute(route) {
	const effort = effortOf(route);
	return {
		provider: route.provider,
		...(route.model ? { model: route.model } : {}),
		...(effort ? { reasoningEffort: effort } : {}),
	};
}
