// Un proceso `<app>-cli mcp` por chat y por app: el motor guarda el documento abierto entre llamadas.
// Se arranca con la primera llamada, se cierra al cerrarse el chat, y se reinicia si cambia el modo de
// sandbox (las raíces del confinamiento se fijan al arrancar).
import { McpConnection } from './mcp.js';
import { craftEnv } from './install.js';

/**
 * Argumentos de `<app>-cli mcp` según el modo de sandbox del chat.
 * @param {any} app
 * @param {any} policy
 * @param {{ author?: string }} [options]
 */
export function mcpArgs(app, policy, { author } = {}) {
  const args = ['mcp'];
  if (app.id === 'wordcraft' && author) args.push('--author', author);
  if (!app.supportsRoots || policy.mode === 'danger-full-access') return args;
  args.push('--automation-read-root', policy.root);
  if (policy.mode !== 'read-only') args.push('--automation-write-root', policy.root);
  return args;
}

export function policyKey(policy) {
  return `${policy.mode}\u0000${policy.root}`;
}

export class OfficePool {
  /**
   * @param {{ install: { apps: object }, author?: string, maxProcesses?: number, idleMs?: number,
   *   connect?: (options: object) => McpConnection, now?: () => number }} options
   */
  constructor({ install, author = 'DSH', maxProcesses = 9, idleMs = 60 * 60 * 1000, connect = options => new McpConnection(options), now = Date.now }) {
    this.install = install;
    this.author = author;
    this.maxProcesses = maxProcesses;
    this.idleMs = idleMs;
    this.connect = connect;
    this.now = now;
    /** @type {Map<object, Map<string, { conn: McpConnection, key: string, lastUsed: number }>>} */
    this.byOwner = new Map();
    // La limpieza puede quitar una entrada antes de que el mismo chat vuelva a usar esa app.
    // WeakMap conserva el motivo para ese próximo get sin retener chats cerrados.
    this.pendingNotices = new WeakMap();
    // Cierres pedidos por `reapIdle`, `evict` o un reinicio: `closeAll` espera a que terminen.
    /** @type {Set<Promise<void>>} */
    this.closing = new Set();
    /** @type {ReturnType<typeof setInterval> | null} */
    this.reapTimer = null;
  }

  #ensureReapTimer() {
    if (this.reapTimer !== null || !Number.isFinite(this.idleMs) || this.idleMs <= 0) return;
    const every = Math.max(1000, Math.min(this.idleMs, 5 * 60 * 1000));
    this.reapTimer = setInterval(() => {
      this.reapIdle();
      if (this.count() === 0) this.#stopReapTimer();
    }, every);
    this.reapTimer.unref?.();
  }

  #stopReapTimer() {
    if (this.reapTimer === null) return;
    clearInterval(this.reapTimer);
    this.reapTimer = null;
  }

  /**
   * Conexión viva para (dueño, app). `notice` avisa al modelo cuando hubo que arrancar un proceso
   * nuevo en lugar del que tenía su documento abierto.
   * @returns {{ conn: McpConnection, notice?: string }}
   */
  get(owner, app, policy) {
    const installed = this.install.apps[app.id];
    if (!installed) throw new Error(`${app.label} no está instalado. Instálalo con scripts/install-craft.ps1 desde el perfil web de CLDESH.`);
    this.reapIdle();
    this.#ensureReapTimer();
    let entries = this.byOwner.get(owner);
    if (!entries) { entries = new Map(); this.byOwner.set(owner, entries); }
    const key = policyKey(policy);
    const current = entries.get(app.id);
    let notice = this.#takeNotice(owner, app.id);
    if (current && current.conn.exit === undefined && current.key === key) {
      current.lastUsed = this.now();
      return { conn: current.conn, notice };
    }
    if (current) {
      notice = current.key !== key
        ? `${app.label} se reinició porque cambió el modo de sandbox o la carpeta de trabajo; el documento abierto se cerró, vuelve a abrirlo.`
        : `${app.label} se reinició porque el proceso se detuvo (${current.conn.exit?.reason ?? 'motivo desconocido'}); el documento abierto se perdió, vuelve a abrirlo.`;
      this.#closeLater(current.conn);
    }
    const conn = this.connect({
      command: installed.cli,
      args: mcpArgs(app, policy, { author: this.author }),
      cwd: policy.root,
      env: craftEnv(),
      label: app.label,
    });
    entries.set(app.id, { conn, key, lastUsed: this.now() });
    this.evict(conn);
    return { conn, notice };
  }

  /** Cierra los procesos de un chat (al cerrarse su agente); se cumple cuando terminaron. */
  closeOwner(owner) {
    const entries = this.byOwner.get(owner);
    this.pendingNotices.delete(owner);
    if (!entries) return Promise.resolve();
    this.byOwner.delete(owner);
    return Promise.all([...entries.values()].map(({ conn }) => conn.close())).then(() => undefined);
  }

  /** Cierra todo y se cumple cuando no queda ningún proceso cerrándose. */
  async closeAll() {
    this.#stopReapTimer();
    await Promise.all([...this.byOwner.keys()].map(owner => this.closeOwner(owner)));
    // Los cierres por inactividad, por tope de procesos o por reinicio empezaron antes: si no se
    // esperan, quien llama a closeAll cree que ya puede borrar o mover cosas que el motor aún usa.
    while (this.closing.size) await Promise.all([...this.closing]);
  }

  count() {
    let n = 0;
    for (const entries of this.byOwner.values()) n += entries.size;
    return n;
  }

  /** Cierra los inactivos. Un proceso muerto se queda hasta que `get` lo reemplace y avise al modelo. */
  reapIdle() {
    const limit = this.now() - this.idleMs;
    for (const [owner, entries] of this.byOwner) {
      for (const [id, entry] of entries) {
        if (entry.lastUsed < limit && !entry.conn.busy) {
          this.#rememberNotice(owner, id, `${entry.conn.options?.label ?? 'Office'} se cerró por estar inactivo; los cambios sin guardar de su documento abierto se perdieron. Vuelve a abrir el documento antes de continuar.`);
          this.#closeLater(entry.conn);
          entries.delete(id);
        }
      }
      if (!entries.size) this.byOwner.delete(owner);
    }
  }

  /** Por encima del tope cierra el proceso inactivo usado hace más tiempo. */
  evict(protectedConn) {
    while (this.count() > this.maxProcesses) {
      let oldest;
      for (const [owner, entries] of this.byOwner) {
        for (const [id, entry] of entries) {
          if (entry.conn !== protectedConn && !entry.conn.busy && (!oldest || entry.lastUsed < oldest.entry.lastUsed)) oldest = { owner, id, entry };
        }
      }
      // Las conexiones ocupadas pueden superar temporalmente el límite. La siguiente alta
      // volverá a ejecutar evict y podrá retirar una conexión que ya haya quedado libre.
      if (!oldest) return;
      this.#rememberNotice(oldest.owner, oldest.id, `${oldest.entry.conn.options?.label ?? 'Office'} se cerró para liberar un lugar entre los procesos de Office; los cambios sin guardar de su documento abierto se perdieron. Vuelve a abrir el documento antes de continuar.`);
      this.#closeLater(oldest.entry.conn);
      const entries = this.byOwner.get(oldest.owner);
      entries.delete(oldest.id);
      if (!entries.size) this.byOwner.delete(oldest.owner);
    }
  }

  /**
   * Cierra en el acto y guarda la promesa para que `closeAll` espere. Un fallo al cerrar no se
   * propaga: nadie lo está mirando y la conexión ya quedó fuera del mapa.
   */
  #closeLater(conn) {
    let closing;
    try {
      closing = Promise.resolve(conn.close());
    } catch {
      closing = Promise.resolve();
    }
    const tracked = closing.catch(() => undefined).finally(() => this.closing.delete(tracked));
    this.closing.add(tracked);
    return tracked;
  }

  #rememberNotice(owner, id, notice) {
    let notices = this.pendingNotices.get(owner);
    if (!notices) { notices = new Map(); this.pendingNotices.set(owner, notices); }
    notices.set(id, notice);
  }

  #takeNotice(owner, id) {
    const notices = this.pendingNotices.get(owner);
    if (!notices) return undefined;
    const notice = notices.get(id);
    notices.delete(id);
    return notice;
  }
}
