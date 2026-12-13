// Cliente MCP mínimo para `<app>-cli mcp`: JSON-RPC 2.0 por líneas sobre stdin/stdout. Una llamada
// por vez (el motor tiene un documento activo y no conviene intercalar), con cancelación y timeout.
import { spawn as nodeSpawn } from 'node:child_process';

const PROTOCOL = '2025-06-18';
const STDERR_TAIL = 4000;
/** Tras cancelar, cuánto se espera la respuesta tardía antes de matar el proceso. */
const ABANDON_GRACE_MS = 15000;

export class McpError extends Error {}

export class McpConnection {
  /**
   * @param {{ command: string, args: string[], cwd?: string, env?: object, spawn?: Function,
   *   label?: string, startTimeoutMs?: number, abandonGraceMs?: number }} options
   */
  constructor({ command, args, cwd, env, spawn = nodeSpawn, label = command, startTimeoutMs = 30000, abandonGraceMs = ABANDON_GRACE_MS }) {
    this.options = { command, args, cwd, env, spawn, label, startTimeoutMs, abandonGraceMs };
    this.child = undefined;
    this.pending = new Map();
    this.nextId = 1;
    this.buffer = '';
    this.stderr = '';
    this.exit = undefined;
    this.tail = Promise.resolve();
    // Incluye pedidos en cola y pedidos cancelados que el servidor aún no terminó de contestar.
    this.activeRequests = 0;
    this.tools = undefined;
    this.started = undefined;
    /** Se cumple cuando el proceso termina de verdad (Windows no deja borrar su carpeta antes). */
    this.exited = new Promise(resolve => { this.markExited = resolve; });
  }

  get alive() {
    return this.child !== undefined && this.exit === undefined;
  }

  get busy() {
    return this.activeRequests > 0;
  }

  /** Arranca el proceso y hace el saludo MCP (una sola vez). */
  start() {
    this.started ??= this.#start().catch(error => {
      // Un error de spawn/inicialización deja esta instancia inutilizable. Márcala como muerta y
      // termina el proceso para que el pool pueda reemplazarla en la próxima llamada.
      if (this.exit === undefined) {
        if (this.child) {
          try { this.child.stdin.end(); } catch { /* nada */ }
          try { this.child.kill(); } catch { /* nada */ }
        }
        this.#onExit(null, error);
        if (!this.child) this.markExited();
      }
      throw error;
    });
    return this.started;
  }

  async #start() {
    const { command, args, cwd, env, spawn, startTimeoutMs } = this.options;
    const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => this.#onData(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { this.stderr = (this.stderr + chunk).slice(-STDERR_TAIL); });
    child.on('error', error => { this.#onExit(null, error); this.markExited(); });
    child.on('exit', (code, signal) => { this.#onExit(code ?? signal); this.markExited(); });
    child.stdin.on('error', () => { /* el cierre se informa por 'exit' */ });
    await this.#request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'dsh-office', version: '0.1.0' } }, { timeoutMs: startTimeoutMs }).outcome;
    this.#send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  #describeExit() {
    const tail = this.stderr.trim().split(/\r?\n/).slice(-3).join(' | ');
    return `${this.options.label} stopped (${this.exit?.reason ?? 'exit'})${tail ? `: ${tail}` : ''}`;
  }

  #onExit(code, error) {
    if (this.exit !== undefined) return;
    this.exit = { reason: error ? error.message : `code ${code}` };
    const failure = new McpError(this.#describeExit());
    for (const { reject } of this.pending.values()) reject(failure);
    this.pending.clear();
  }

  #onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      this.#onMessage(message);
    }
  }

  #onMessage(message) {
    // Pedido del servidor (ping, roots/list…): solo ping tiene respuesta útil.
    if (message.method !== undefined && message.id !== undefined) {
      if (message.method === 'ping') this.#send({ jsonrpc: '2.0', id: message.id, result: {} });
      else this.#send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `${message.method} is not supported by dsh-office` } });
      return;
    }
    if (message.id === undefined) return;
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);
    if (message.error) entry.reject(new McpError(message.error.message ?? JSON.stringify(message.error)));
    else entry.resolve(message.result);
  }

  #send(message) {
    if (!this.alive) throw new McpError(this.exit ? this.#describeExit() : `${this.options.label} is not running`);
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  /**
   * @param {string} method
   * @param {Record<string, any>} params
   * @param {{ signal?: AbortSignal, timeoutMs?: number }} [options]
   * @returns {{ outcome: Promise<any>, settled: Promise<void> }}
   */
  #request(method, params, { signal, timeoutMs } = {}) {
    const failed = error => ({ outcome: Promise.reject(error), settled: Promise.resolve() });
    if (signal?.aborted) return failed(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    const id = this.nextId++;
    /** @type {() => void} */
    let settle = () => {};
    // `settled` cierra cuando el servidor contesta o muere para evitar respuestas intercaladas.
    const settled = new Promise(resolve => { settle = () => resolve(undefined); });
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: value => { settle(); resolve(value); },
        reject: error => { settle(); reject(error); },
      });
    });
    let timer;
    let onAbort;
    const finish = () => { clearTimeout(timer); if (onAbort) signal?.removeEventListener('abort', onAbort); };
    const outcome = new Promise((resolve, reject) => {
      promise.then(value => { finish(); resolve(value); }, error => { finish(); reject(error); });
      const abandon = (error) => {
        finish();
        reject(error);
        try { this.#send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: error.message } }); } catch { /* ya cerrado */ }
        const grace = setTimeout(() => { if (this.pending.has(id)) this.close(); }, this.options.abandonGraceMs);
        grace.unref?.();
      };
      if (timeoutMs) {
        timer = setTimeout(() => abandon(new McpError(`${this.options.label}: ${method} took longer than ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
        timer.unref?.();
      }
      if (signal) {
        onAbort = () => abandon(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
    try {
      this.#send({ jsonrpc: '2.0', id, method, params });
    } catch (error) {
      this.pending.delete(id);
      settle();
      finish();
      outcome.catch(() => {});
      return failed(error);
    }
    return { outcome, settled };
  }

  /** Encola un pedido detrás del anterior; devuelve el `result` JSON-RPC. */
  request(method, params, options = {}) {
    const aborted = () => options.signal?.reason instanceof Error ? options.signal.reason : new Error('aborted');
    if (options.signal?.aborted) return Promise.reject(aborted());
    const run = async () => {
      // La señal puede cancelarse mientras el pedido espera detrás de otra llamada.
      if (options.signal?.aborted) throw aborted();
      await this.start();
      if (options.signal?.aborted) throw aborted();
      return this.#request(method, params, options);
    };
    this.activeRequests++;
    const ticket = this.tail.then(run, run);
    this.tail = ticket.then(p => p.settled, () => undefined);
    ticket.then(({ settled }) => settled.finally(() => { this.activeRequests--; }), () => { this.activeRequests--; });
    return ticket.then(p => p.outcome);
  }

  callTool(name, args, options) {
    return this.request('tools/call', { name, arguments: args ?? {} }, options);
  }

  /** Includes late replies after cancellation, so a file writer keeps its lease until it is done. */
  whenIdle() {
    return this.tail;
  }

  async listTools(options) {
    this.tools ??= this.request('tools/list', {}, options).then(result => result?.tools ?? []);
    try { return await this.tools; } catch (error) { this.tools = undefined; throw error; }
  }

  /** Cierra el proceso; la promesa se cumple cuando terminó. */
  close() {
    if (!this.child) { this.markExited(); return this.exited; }
    if (this.exit === undefined) {
      try { this.child.stdin.end(); } catch { /* nada */ }
      try { this.child.kill(); } catch { /* nada */ }
      this.#onExit(null, new Error('closed by dsh-office'));
    }
    return this.exited;
  }
}
