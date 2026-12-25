// Aislamiento del navegador entre chats. BrowserSkill 0.4.x guarda UNA sola sesión «actual» para todo DSH y
// solo distingue sesiones propias de ajenas al plugin (las suyas `dshOwners` sirven para limpiar al archivar
// y para filtrar la franja de observación, no para resolver las herramientas): un chat nuevo listaba,
// tomaba como actual y manejaba la pestaña de otro. El parche de pnpm de la 0.3.1 lo corregía dentro del
// plugin; acá se hace por fuera, sobre las definiciones que registra:
//  - al abrir una sesión se anotan los dueños (el chat que llama y sus ancestros, como `ownerSessionIds`);
//  - cada chat solo ve, lista, usa o cierra las sesiones que abrió él (o sus subagentes);
//  - sin `session`, la herramienta recibe la actual DE ESE CHAT, no la global del plugin;
//  - una llamada sin agente (el panel, las rutas) conserva el comportamiento global.
import { TOOL } from './tool-names.js';

const NOT_OWNED = (name, sessionId) => new Error(`${name}: session "${sessionId}" does not belong to this plugin; only sessions created by ${TOOL.session} action=start are visible and operable here`);

/**
 * @param {{ ownerIds: (agentId: string) => string[], now?: () => number, idleMs?: number, closeSession?: (sessionId: string) => unknown, pageOf?: (sessionId: string) => Promise<string | undefined> }} deps
 * `ownerIds` devuelve el chat y sus ancestros. `closeSession` cierra de verdad la sesión huérfana;
 * si no viene, se usa el `stop` del propio plugin. `pageOf` da la dirección abierta en una sesión. Sin ninguno de los dos, al menos no queda estado sucio.
 */
export function createIsolation({ ownerIds, now = () => Date.now(), idleMs = 30 * 60 * 1000, closeSession, pageOf } = {}) {
  /** @type {Map<string, Set<string>>} sesión → chats dueños, en orden de apertura */
  const owners = new Map();
  /** @type {Map<string, string>} chat → última sesión usada */
  const current = new Map();
  /** @type {Map<string, number>} sesión → momento del último uso (para la purga por inactividad) */
  const lastUsed = new Map();
  let listLive;
  /** Cupo de sesiones simultáneas del navegador interno (lo aplica el plugin del host). */
  const SESSION_LIMIT = 5;

  const touch = (sessionId) => { if (typeof sessionId === 'string' && sessionId) lastUsed.set(sessionId, now()); };
  const forget = (sessionId) => {
    owners.delete(sessionId);
    lastUsed.delete(sessionId);
    for (const [key, id] of [...current]) if (id === sessionId) current.delete(key);
  };
  async function closeOne(sessionId) {
    try {
      if (typeof closeSession === 'function') await closeSession(sessionId);
      else if (typeof listLive === 'function') await listLive({ action: 'stop', session: sessionId }, { agent: undefined });
    } catch { /* la sesión ya voló: la limpieza del mapa ya alcanzó */ }
  }
  function agentIdOf(payload) {
    if (typeof payload === 'string') return payload;
    const agent = payload?.agent ?? payload;
    if (typeof agent === 'string') return agent;
    const id = agent?.id ?? payload?.agentId ?? payload?.id;
    return typeof id === 'string' ? id : undefined;
  }
  /**
   * Al disponerse un agente, sus sesiones huérfanas se cierran. Una sesión compartida con un chat vivo se
   * queda (solo se quita a este dueño); si nadie la reclama, no queda Chromium vacío detrás.
   */
  async function disposeAgent(agentId) {
    if (typeof agentId !== 'string' || agentId === '') return [];
    const orphans = [];
    for (const [sessionId, set] of [...owners]) {
      if (!set.has(agentId)) continue;
      set.delete(agentId);
      if (set.size > 0) continue;
      orphans.push(sessionId);
      forget(sessionId);
      await closeOne(sessionId);
    }
    current.delete(agentId);
    return orphans;
  }
  /** Purga simple por inactividad: cierra sesiones sin uso hace `idleMs` (30 min por defecto). */
  async function purgeIdle(at = now()) {
    const idle = [];
    for (const [sessionId, atUse] of [...lastUsed]) {
      if (at - atUse > idleMs) {
        idle.push(sessionId);
        forget(sessionId);
        await closeOne(sessionId);
      }
    }
    return idle;
  }
  /** Escucha `agent/disposed` y purga periódica (con `unref`). Devuelve un disposer. */
  function attach(ctx) {
    const disposers = [];
    if (typeof ctx?.on === 'function') {
      const off = ctx.on('agent/disposed', (payload) => { disposeAgent(agentIdOf(payload)).catch(() => {}); });
      if (typeof off === 'function') disposers.push(off);
    }
    const timer = setInterval(() => { purgeIdle().catch(() => {}); }, Math.max(60_000, Math.min(idleMs, 5 * 60 * 1000)));
    timer.unref?.();
    disposers.push(() => clearInterval(timer));
    return () => { for (const dispose of disposers) { try { dispose(); } catch { /* nada */ } } };
  }

  const lineageOf = (exec) => (exec?.agent?.id === undefined ? [] : ownerIds(exec.agent.id));
  const visible = (sessionId, lineage) => {
    const set = owners.get(sessionId);
    return set !== undefined && lineage.some((id) => set.has(id));
  };

  /** Sesiones vivas según el plugin (sin filtrar), o undefined si todavía no se conoce la herramienta. */
  async function live(exec) {
    if (typeof listLive !== 'function') return undefined;
    const value = await listLive({ action: 'list' }, { ...exec, agent: undefined });
    return Array.isArray(value?.sessions) ? value.sessions : [];
  }

  async function currentFor(lineage, exec) {
    const key = lineage[0];
    const sessions = await live(exec);
    const alive = sessions === undefined ? undefined : new Set(sessions.filter((s) => s.state === undefined || s.state === 'active').map((s) => s.sessionId));
    const usable = (id) => id !== undefined && visible(id, lineage) && (alive === undefined || alive.has(id));
    const remembered = current.get(key);
    if (usable(remembered)) return remembered;
    // Lo que el plugin ya olvidó (reset de datos, cierre por el panel) no se queda anotado.
    if (alive !== undefined) for (const id of [...owners.keys()]) if (!sessions.some((s) => s.sessionId === id)) { owners.delete(id); lastUsed.delete(id); }
    return [...owners.keys()].filter(usable).at(-1);
  }

  /** Anota dueños y «actual» al abrir una sesión: va DENTRO de las extensiones de `start` (init_scripts, fresh). */
  function record(def) {
    if (def?.name !== TOOL.session || typeof def.execute !== 'function') return def;
    const originalExecute = def.execute;
    return {
      ...def,
      async execute(args, exec) {
        const result = await originalExecute(args, exec);
        const lineage = lineageOf(exec);
        if (args?.action === 'start' && lineage.length > 0 && typeof result?.sessionId === 'string') {
          owners.set(result.sessionId, new Set(lineage));
          current.set(lineage[0], result.sessionId);
          touch(result.sessionId);
        }
        return result;
      },
    };
  }

  /** Dirección sin consulta ni ancla: ahí viajan tokens y datos personales. */
  function plainAddress(value) {
    try { const url = new URL(value); return url.protocol === 'about:' ? value : url.origin + url.pathname; } catch { return ''; }
  }

  /** Sin lugar para otra sesión: se dice cuáles son propias y qué tienen abierto, para reutilizar una en vez de adivinar. */
  async function limitReached(cause, lineage, exec) {
    const all = (await live(exec).catch(() => undefined)) ?? [];
    const own = all.filter((s) => visible(s.sessionId, lineage));
    const rows = await Promise.all(own.map(async ({ sessionId }) => {
      const page = plainAddress(await Promise.resolve(typeof pageOf === 'function' ? pageOf(sessionId) : undefined).catch(() => undefined));
      const used = lastUsed.get(sessionId);
      const idle = used === undefined ? '' : `, sin uso hace ${Math.max(0, Math.round((now() - used) / 60_000))} min`;
      return `${sessionId} (${page || 'página desconocida'}${idle})`;
    }));
    const foreign = all.length - own.length;
    return Object.assign(new Error([
      `Ya hay ${all.length || SESSION_LIMIT} sesiones de navegador abiertas y el máximo es ${SESSION_LIMIT}.`,
      own.length ? `Tuyas: ${rows.join('; ')}. Reutiliza una pasando su id en session, o cierra la que ya no uses con ${TOOL.session} action=stop session=<id>.` : 'Ninguna es de este chat.',
      foreign > 0 ? `${foreign} ${foreign === 1 ? 'es de otro chat y no la puedes cerrar' : 'son de otros chats y no las puedes cerrar'}: la persona puede hacerlo en el panel Navegador; sin uso, se cierran solas a los ${Math.round(idleMs / 60_000)} min.` : '',
    ].filter(Boolean).join(' '), { cause }), { code: 'session_limit' });
  }

  /** Filtra y resuelve la sesión de cada llamada: va FUERA de todo, antes de cualquier otra extensión. */
  function enforce(def) {
    if (!def || !Object.values(TOOL).includes(def.name) || typeof def.execute !== 'function') return def;
    if (def.name === TOOL.session) listLive = def.execute;
    const originalExecute = def.execute;
    return {
      ...def,
      async execute(args, exec) {
        const lineage = lineageOf(exec);
        if (lineage.length === 0) return originalExecute(args, exec);
        const key = lineage[0];

        if (def.name === TOOL.session) {
          if (args?.action === 'start') {
            try { return await originalExecute(args, exec); } catch (error) {
              if (!/session limit reached/u.test(String(error?.message))) throw error;
              throw await limitReached(error, lineage, exec);
            }
          }
          if (args?.action === 'list') {
            const value = await originalExecute(args, exec);
            const all = value?.sessions ?? [];
            const own = all.filter((s) => visible(s.sessionId, lineage));
            // Las sesiones de otros chats ocupan el cupo del navegador interno: si no se dicen, la persona
            // ve «no hay sesiones» y no entiende por qué no puede abrir una.
            const foreign = all.length - own.length;
            const chosen = await currentFor(lineage, exec);
            return {
              ...value,
              sessions: own.map((s) => ({ ...s, current: s.sessionId === chosen })),
              ...(foreign > 0 ? { foreign, sessionLimit: SESSION_LIMIT } : {}),
            };
          }
          if (args?.action === 'stop') {
            if (args.session !== undefined && args.requestId === undefined) {
              if (!visible(args.session, lineage)) throw NOT_OWNED(`${TOOL.session}(action=stop)`, args.session);
              return stopped(await originalExecute(args, exec), args.session, key);
            }
            if (args.requestId !== undefined) {
              const sessions = await live(exec);
              const match = sessions?.find((s) => s.requestId === args.requestId);
              if (match && !visible(match.sessionId, lineage)) throw NOT_OWNED(`${TOOL.session}(action=stop)`, match.sessionId);
              return stopped(await originalExecute(args, exec), match?.sessionId, key);
            }
            const chosen = await currentFor(lineage, exec);
            if (chosen === undefined) {
              const all = (await live(exec)) ?? [];
              const foreign = all.filter((s) => !visible(s.sessionId, lineage)).length;
              throw new Error(foreign > 0
                ? `Este chat no tiene ninguna sesión de navegador abierta. Hay ${foreign} de otros chats (el límite es ${SESSION_LIMIT}): se liberan al cerrarlas en el panel Navegador, al terminar el chat que las abrió o al vencer por inactividad.`
                : `${TOOL.session} action=stop needs a session but none is active; use action=start first`);
            }
            return stopped(await originalExecute({ ...args, session: chosen }, exec), chosen, key);
          }
          // Las demás acciones de la sesión no existen en el navegador interno: que las rechace la superficie.
          return originalExecute(args, exec);
        }

        // `view` lee un archivo local guardado: no toca ninguna sesión (y en modo externo existe).
        if (def.name === TOOL.inspect && args?.action === 'view') return originalExecute(args, exec);
        if (args?.session !== undefined) {
          if (!visible(args.session, lineage)) throw NOT_OWNED(`${def.name}(action=${args.action})`, args.session);
          current.set(key, args.session);
          touch(args.session);
          return originalExecute(args, exec);
        }
        const chosen = await currentFor(lineage, exec);
        if (chosen === undefined) throw new Error(`${def.name} needs a session but none is active; use ${TOOL.session} action=start`);
        current.set(key, chosen);
        touch(chosen);
        return originalExecute({ ...args, session: chosen }, exec);
      },
    };

    function stopped(result, sessionId, key) {
      if (sessionId !== undefined) {
        owners.delete(sessionId);
        lastUsed.delete(sessionId);
        if (current.get(key) === sessionId) current.delete(key);
      }
      return result;
    }
  }

  return { record, enforce, owners, current, lastUsed, disposeAgent, purgeIdle, attach };
}
