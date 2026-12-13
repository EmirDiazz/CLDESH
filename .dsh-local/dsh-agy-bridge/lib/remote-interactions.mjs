// Observe native DSH questions and approvals without taking over their answerer.
// The Gateway replays live waterfalls to every newly connected event stream.
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';

const EVENTS = new Set(['user-questions/request', 'approval/request']);

/** @typedef {{ origin: string, headers: Record<string, string> & { cookie?: string } }} RemoteAuth */
/** @typedef {{ authenticate?: (options?: { refresh?: boolean, expectedCookie?: string }) => Promise<RemoteAuth>, fetchImpl?: typeof globalThis.fetch, WebSocketImpl?: typeof WebSocket, retryMs?: number, maxRetryMs?: number, handshakeTimeoutMs?: number }} RemoteInteractionsOptions */

function validateAnswer(pending, value, skipIds) {
  if (pending.kind === 'approval') {
    if (value !== 'allowed-once' && value !== 'rejected') throw new TypeError('La aprobación debe ser allowed-once o rejected.');
    return value;
  }
  const questions = pending.request.questions;
  if (!Array.isArray(questions) || !value || !Array.isArray(value.answers) || value.answers.length !== questions.length) {
    throw new TypeError('La respuesta debe incluir exactamente una entrada por pregunta.');
  }
  const given = new Map();
  if (!Array.isArray(skipIds) || skipIds.some((id) => typeof id !== 'string') || new Set(skipIds).size !== skipIds.length) {
    throw new TypeError('skipIds debe ser una lista de IDs únicos.');
  }
  for (const answer of value.answers) {
    if (!answer || typeof answer.id !== 'string' || given.has(answer.id) || !Array.isArray(answer.selected)
      || answer.selected.some((item) => typeof item !== 'string')
      || (answer.custom !== undefined && (typeof answer.custom !== 'string' || !answer.custom.trim()))) {
      throw new TypeError('Respuesta de pregunta inválida.');
    }
    given.set(answer.id, answer);
  }
  for (const question of questions) {
    const answer = given.get(question.id);
    if (!answer) throw new TypeError(`Falta la respuesta para ${question.id}.`);
    if (answer.selected.length === 0 && !answer.custom && !skipIds.includes(question.id)) {
      throw new TypeError(`La pregunta ${question.id} no tiene respuesta ni omisión explícita.`);
    }
    if (skipIds.includes(question.id) && (answer.selected.length > 0 || answer.custom)) {
      throw new TypeError(`La pregunta ${question.id} no se puede responder y omitir a la vez.`);
    }
    if (question.multiSelect !== true && answer.selected.length > 1) throw new TypeError(`La pregunta ${question.id} admite una sola opción.`);
    const labels = new Set((question.options ?? []).map((option) => option.label));
    if (answer.selected.some((label) => !labels.has(label))) throw new TypeError(`La pregunta ${question.id} contiene una opción desconocida.`);
  }
  if (skipIds.some((id) => !given.has(id))) throw new TypeError('skipIds contiene una pregunta desconocida.');
  return value;
}

function publicPending(pending) {
  const { submitting, ...item } = pending;
  return { ...item, request: structuredClone(item.request) };
}

/**
 * One independent observer of native Gateway waterfalls. `authenticate()`
 * returns `{ origin, headers: { cookie } }`; it is called again on reconnect.
 * A successful HTTP result means submitted, not proven applied: the native
 * Gateway also acknowledges stale event IDs and does not send a cancel frame
 * back to the client whose answer won.
 */
export class RemoteInteractions {
  /** @param {RemoteInteractionsOptions} [options] */
  constructor({ authenticate, fetchImpl = globalThis.fetch, WebSocketImpl = WebSocket,
    retryMs = 300, maxRetryMs = 5000, handshakeTimeoutMs = 8000 } = {}) {
    if (typeof authenticate !== 'function') throw new TypeError('Falta authenticate().');
    this.authenticate = authenticate;
    this.fetchImpl = fetchImpl;
    this.WebSocketImpl = WebSocketImpl;
    this.retryMs = retryMs;
    this.maxRetryMs = maxRetryMs;
    this.handshakeTimeoutMs = handshakeTimeoutMs;
    this.pending = new Map();
    this.listeners = new Set();
    this.closed = false;
    this.ready = false;
    this.generation = 0;
    this.retryDelay = retryMs;
    this.connecting = null;
    this.socket = null;
    this.timer = null;
    this.clientId = null;
    this.auth = null;
    this.refreshAuth = false;
    this.expectedCookie = null;
    // The native protocol has no end-of-backlog marker. Even a WS pong is not
    // a server-side event-stream cursor, so this must remain conservative.
    this.snapshotComplete = false;
    this.barrierObserved = false;
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('El listener debe ser una función.');
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event) {
    for (const listener of this.listeners) {
      try { listener(event); } catch { /* A consumer must not stop the stream. */ }
    }
  }

  list() { return [...this.pending.values()].map(publicPending); }

  async connect() {
    if (this.closed) throw new Error('El observador está cerrado.');
    if (this.ready) return;
    if (this.connecting) return this.connecting;
    const promise = this.open();
    this.connecting = promise;
    try { await promise; }
    catch (error) {
      this.scheduleReconnect();
      throw error;
    } finally { if (this.connecting === promise) this.connecting = null; }
  }

  async open() {
    const auth = await this.authenticate(this.refreshAuth
      ? { refresh: true, expectedCookie: this.expectedCookie } : {});
    if (!auth || typeof auth.origin !== 'string' || !auth.headers?.cookie) throw new Error('Autenticación DSH inválida.');
    this.refreshAuth = false;
    this.expectedCookie = null;
    if (this.closed) return;
    const url = new URL('/api/remote.mux', auth.origin);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Solo se admite un DSH local.');
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const generation = ++this.generation;
    const streamId = randomUUID();
    const socket = new this.WebSocketImpl(url.href, { headers: { ...auth.headers, Origin: auth.origin } });
    this.socket = socket;
    this.auth = auth;
    return new Promise((resolve, reject) => {
      let opened = false;
      let settled = false;
      let barrierNonce = null;
      const timeout = setTimeout(() => {
        failInitial(new Error('DSH no confirmó el flujo de eventos a tiempo.'));
        socket.terminate?.();
      }, this.handshakeTimeoutMs);
      timeout.unref?.();
      const failInitial = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        reject(error instanceof Error ? error : new Error(String(error)));
      };
      socket.on('open', () => {
        opened = true;
        socket.send(JSON.stringify({ type: 'open', streamId, endpoint: '$events', payload: { args: {} } }));
      });
      socket.on('message', (data) => {
        if (generation !== this.generation) return;
        let frame;
        try { frame = JSON.parse(data.toString()); } catch { socket.close(); return; }
        if (frame.streamId !== streamId) return;
        if (frame.type === 'error' || frame.type === 'end') {
          failInitial(new Error(frame.error?.message ?? 'Terminó el flujo de eventos DSH.'));
          socket.close();
          return;
        }
        if (frame.type !== 'item') return;
        const item = frame.value;
        if (item?.type === 'ready' && typeof item.clientId === 'string') {
          this.clientId = item.clientId;
          this.ready = true;
          this.barrierObserved = false;
          this.retryDelay = this.retryMs;
          this.emit({ type: 'state', state: 'ready', snapshotComplete: false });
          if (typeof socket.ping === 'function') {
            barrierNonce = randomUUID();
            socket.ping(barrierNonce);
          } else if (!settled) {
            settled = true;
            clearTimeout(timeout);
            resolve();
          }
          return;
        }
        if (!this.ready) return;
        if (item?.type === 'emit' && item.event === 'api-session/activity' && Array.isArray(item.args)) {
          this.emit({ type: 'activity', args: structuredClone(item.args) });
          return;
        }
        if (item?.type === 'cancel' && typeof item.eventId === 'string') {
          const old = this.pending.get(item.eventId);
          if (old) {
            this.pending.delete(item.eventId);
            this.emit({ type: 'retired', pending: publicPending(old), reason: 'native-cancel' });
          }
          return;
        }
        if (item?.type !== 'waterfall' || !EVENTS.has(item.event) || typeof item.eventId !== 'string'
          || typeof item.agentId !== 'string' || !item.request || typeof item.request !== 'object') return;
        const pending = {
          eventId: item.eventId,
          agentId: item.agentId,
          sessionId: item.agentId, // DSH Agent and Session share the identity axis.
          kind: item.event === 'approval/request' ? 'approval' : 'question',
          request: item.request,
          generation,
        };
        this.pending.set(item.eventId, pending);
        this.emit({ type: 'pending', pending: publicPending(pending) });
      });
      socket.on('pong', (data) => {
        if (generation !== this.generation || !barrierNonce || data.toString() !== barrierNonce) return;
        barrierNonce = null;
        this.barrierObserved = true;
        this.emit({ type: 'state', state: 'barrier', snapshotComplete: false });
        if (!settled) { settled = true; clearTimeout(timeout); resolve(); }
      });
      socket.on('unexpected-response', (_request, response) => {
        if (response.statusCode === 401) {
          this.refreshAuth = true;
          this.expectedCookie = auth.headers.cookie;
        }
        failInitial(new Error(`DSH rechazó el flujo de eventos: HTTP ${response.statusCode}.`));
        socket.terminate?.();
      });
      socket.on('error', (error) => {
        if (!settled) failInitial(new Error('No se pudo abrir el flujo de eventos DSH.'));
      });
      socket.on('close', () => {
        if (generation !== this.generation) return;
        failInitial(new Error(opened ? 'Se cerró el flujo de eventos DSH.' : 'No se pudo abrir el flujo de eventos DSH.'));
        this.ready = false;
        this.barrierObserved = false;
        this.clientId = null;
        for (const pending of this.pending.values()) this.emit({ type: 'retired', pending: publicPending(pending), reason: 'disconnected' });
        this.pending.clear();
        this.emit({ type: 'state', state: 'disconnected' });
        if (!this.closed) this.scheduleReconnect();
      });
    });
  }

  scheduleReconnect() {
    if (this.timer || this.closed) return;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(this.maxRetryMs, Math.max(this.retryMs, delay * 2));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect().catch(() => this.scheduleReconnect());
    }, delay);
    this.timer.unref?.();
  }

  async respond({ eventId, sessionId, value, skipIds = [] }) {
    const pending = this.pending.get(eventId);
    if (!this.ready || !pending || pending.sessionId !== sessionId || pending.generation !== this.generation) {
      return { submitted: false, applied: 'unconfirmed', reason: 'not-pending' };
    }
    if (pending.submitting) return { submitted: false, applied: 'unconfirmed', reason: 'already-submitting' };
    validateAnswer(pending, value, skipIds);
    pending.submitting = true;
    const clientId = this.clientId;
    const generation = this.generation;
    const auth = this.auth;
    try {
      const response = await this.fetchImpl(new URL('/api/$events/result', auth.origin), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth.headers },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method: '$events/result',
          payload: { args: { clientId, eventId, outcome: { kind: 'result', value } } } }),
      });
      if (response.status === 401) { this.refreshAuth = true; this.expectedCookie = auth.headers.cookie; this.socket?.close(); }
      if (!response.ok) throw new Error(`DSH rechazó el envío: HTTP ${response.status}. Consulta el pedido vigente antes de reintentar.`);
      const body = await response.json();
      if (!body || typeof body !== 'object' || !('result' in body)
        || !body.result || typeof body.result !== 'object' || !('ok' in body.result) || body.result.ok !== true) {
        throw new Error('DSH rechazó el envío de la respuesta.');
      }
      if (this.generation === generation && this.pending.get(eventId) === pending) {
        this.pending.delete(eventId);
        this.emit({ type: 'retired', pending: publicPending(pending), reason: 'submitted' });
      }
      return { submitted: true, applied: 'unconfirmed' };
    } finally {
      pending.submitting = false;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.socket?.close();
  }
}
