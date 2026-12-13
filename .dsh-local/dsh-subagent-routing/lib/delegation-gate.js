// Cola de delegaciones con límite de hijos simultáneos por chat (opt-in) y la clasificación de
// trabajos de shell que el borrado masivo no debe cortar. Sin estado global: lo crea wait-agent.js.

/** Tipos de trabajo de shell del host (`dsh-tool-pwsh`, `-bash`, `-terminal`): no son subagentes. */
export const SHELL_JOB_KINDS = Object.freeze(['pwsh', 'bash', 'terminal']);
/** ¿Es una shell? Por `kind` y, si falta, por el prefijo del id (`<kind>-<hex>`). @param {{id?: string, kind?: string}} job */
export function isShellJob(job) {
  const kind = typeof job?.kind === 'string' ? job.kind : String(job?.id ?? '').split('-')[0];
  return SHELL_JOB_KINDS.includes(kind);
}

/** Espera por defecto de una delegación en cola antes de rechazarla (ms). */
export const DEFAULT_QUEUE_WAIT_MS = 120_000;

/**
 * Límite de subagentes simultáneos por chat, opt-in: `DSH_SUBAGENT_MAX_CONCURRENT` (1 a 64) y
 * `DSH_SUBAGENT_QUEUE_WAIT_MS` (1000 a 600000; por defecto 120000). Sin la variable no hay límite.
 * @param {Record<string, string | undefined>} [env]
 * @returns {{maxConcurrent: number, waitMs: number}}
 */
export function delegationLimitsFromEnv(env = process.env) {
  const max = Number(String(env.DSH_SUBAGENT_MAX_CONCURRENT ?? '').trim() || 0);
  const wait = Number(String(env.DSH_SUBAGENT_QUEUE_WAIT_MS ?? '').trim() || DEFAULT_QUEUE_WAIT_MS);
  return {
    maxConcurrent: Number.isInteger(max) && max >= 1 && max <= 64 ? max : 0,
    waitMs: Number.isFinite(wait) ? Math.min(600_000, Math.max(1000, Math.floor(wait))) : DEFAULT_QUEUE_WAIT_MS,
  };
}

/**
 * Cola de delegaciones por chat padre (E22). Una llamada a `subagent*` espera ANTES de ejecutarse
 * hasta que el padre tenga menos de `maxConcurrent` hijos activos (más los que están arrancando); en
 * orden de llegada, cancelable con la señal de la llamada y con un tope de espera. No hay sondeo: se
 * despierta con `notify(parentId)` (fin o borrado de un hijo).
 * @param {{maxConcurrent: number, waitMs?: number, countActive: (parentId: string) => number}} options
 */
export function createDelegationGate({ maxConcurrent, waitMs = DEFAULT_QUEUE_WAIT_MS, countActive }) {
  /** @type {Map<string, {starting: number, waiters: Array<{wake: () => void}>}>} */
  const byParent = new Map();
  const stateOf = (parentId) => {
    let state = byParent.get(parentId);
    if (!state) { state = { starting: 0, waiters: [] }; byParent.set(parentId, state); }
    return state;
  };
  const busy = (parentId) => (Number(countActive(parentId)) || 0) + stateOf(parentId).starting;
  const take = (parentId) => {
    const state = stateOf(parentId);
    state.starting += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      state.starting = Math.max(0, state.starting - 1);
      notify(parentId);
    };
  };
  function notify(parentId) {
    const state = byParent.get(parentId);
    if (!state) return;
    // El despertado no suma a `starting` hasta que su promesa resuelve (microtask), así que sin contarlo
    // el bucle despertaba más de los que caben y todos tomaban lugar a la vez.
    let woken = 0;
    while (state.waiters.length > 0 && busy(parentId) + woken < maxConcurrent) {
      state.waiters.shift().wake();
      woken += 1;
    }
    if (state.waiters.length === 0 && state.starting === 0 && woken === 0) byParent.delete(parentId);
  }
  /**
   * @param {string} parentId @param {AbortSignal} [signal]
   * @returns {Promise<{ok: true, release: () => void, waitedMs: number, queued: boolean} | {ok: false, reason: string}>}
   */
  async function acquire(parentId, signal) {
    if (!(maxConcurrent >= 1) || typeof parentId !== 'string' || !parentId) return { ok: true, release: () => {}, waitedMs: 0, queued: false };
    const state = stateOf(parentId);
    if (state.waiters.length === 0 && busy(parentId) < maxConcurrent) return { ok: true, release: take(parentId), waitedMs: 0, queued: false };
    const started = Date.now();
    const outcome = await new Promise((resolve) => {
      let timer;
      const waiter = {
        wake: () => { cleanup(); resolve('ready'); },
      };
      const onAbort = () => { cleanup(); resolve('aborted'); };
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', onAbort);
        const index = state.waiters.indexOf(waiter);
        if (index !== -1) state.waiters.splice(index, 1);
      };
      if (signal?.aborted) { resolve('aborted'); return; }
      state.waiters.push(waiter);
      signal?.addEventListener?.('abort', onAbort, { once: true });
      timer = setTimeout(() => { cleanup(); resolve('timeout'); }, waitMs);
    });
    if (outcome === 'ready') return { ok: true, release: take(parentId), waitedMs: Date.now() - started, queued: true };
    notify(parentId);
    if (outcome === 'aborted') return { ok: false, reason: 'Delegación cancelada mientras esperaba lugar en la cola de subagentes.' };
    return {
      ok: false,
      reason: `Límite de ${maxConcurrent} subagente${maxConcurrent === 1 ? '' : 's'} simultáneo${maxConcurrent === 1 ? '' : 's'} en este chat: no se liberó un lugar en ${Math.round(waitMs / 1000)} s. Espera con wait_agent a que termine alguno y vuelve a intentarlo.`,
    };
  }
  return {
    acquire,
    notify,
    /** Tras un borrado sin padre conocido: revisa todas las colas. */
    notifyAll: () => { for (const parentId of [...byParent.keys()]) notify(parentId); },
    /** @param {string} parentId */
    status: (parentId) => ({ maxConcurrent, active: Number(countActive(parentId)) || 0, starting: byParent.get(parentId)?.starting ?? 0, queued: byParent.get(parentId)?.waiters.length ?? 0 }),
  };
}
