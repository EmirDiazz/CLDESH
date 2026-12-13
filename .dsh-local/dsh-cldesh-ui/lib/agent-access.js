// Explicit, authenticated handoff of this process's ordinary Web access.
// Register only through connection.fetch: its HTTP carrier owns cookie and origin checks.
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createAccessDescriptorStore } from '../../dsh-agy-bridge/lib/access-descriptor.mjs';

export const AGENT_ACCESS_METHOD = 'dsh-claude-ui/agent-access';
export const AGENT_ACCESS_PATH = `/api/${AGENT_ACCESS_METHOD}`;
export const AGENT_ACCESS_HEADER = 'x-dsh-agent-access';

export function connectionPacket(connection, webServer, { pid = process.pid } = {}) {
  const port = webServer.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Web server unavailable');
  const base = `http://127.0.0.1:${port}`;
  const token = new URL(connection.authenticatedUrl(base)).searchParams.get('token');
  if (!token) throw new Error('Web authentication unavailable');
  return {
    version: 1, base, port, pid, token,
    helper: fileURLToPath(new URL('../../../scripts/dsh-agent.mjs', import.meta.url)),
    scope: 'Acceso de la interfaz autenticada de CLDESH; conserva los permisos y preguntas del host.',
  };
}

export function createAgentAccessFetch(read) {
  const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
  const reject = (status) => new Response('Agent access unavailable', { status, headers });
  return async (request) => {
    if (request.method !== 'POST') return reject(405);
    // A normal cross-origin page cannot send this header without a denied preflight.
    if (request.headers.get(AGENT_ACCESS_HEADER) !== 'show') return reject(403);
    const origin = request.headers.get('origin');
    // The host bridge gives Fetch requests a synthetic dsh.internal URL. Preserve the
    // real authority from Host; the carrier has already checked it and the cookie.
    if (origin) {
      try {
        const source = new URL(origin);
        if (source.protocol !== 'http:' || source.host !== request.headers.get('host') || source.origin !== origin) return reject(403);
      } catch { return reject(403); }
    }
    const site = request.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return reject(403);
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reject(415);
    let body;
    try { body = await request.json(); } catch { return reject(400); }
    if (body?.type !== 'client-request' || typeof body.rpcId !== 'string' || !body.rpcId || body.rpcId.length > 256 || body.method !== AGENT_ACCESS_METHOD) return reject(400);
    let result;
    try { result = { ok: true, value: read() }; }
    catch { result = { ok: false, error: { code: 'AGENT_ACCESS_UNAVAILABLE', message: 'El acceso web todavía no está disponible.' } }; }
    return Response.json({ type: 'server-response', rpcId: body.rpcId, result }, { headers });
  };
}

// Synchronous writes finish before close can clean up; no late async writer can
// republish a disposed instance. The descriptor is a local bootstrap source.
export function createAgentAccessPublisher({ connection, webServer, store = createAccessDescriptorStore(), now = Date.now, pid = process.pid } = {}) {
  const instanceId = randomUUID();
  const createdAt = now();
  const published = new Set();
  let closed = false;
  let nextAt = 0;
  function publish() {
    if (closed) return false;
    try {
      const packet = connectionPacket(connection, webServer, { pid });
      for (const base of [packet.base, `http://localhost:${packet.port}`]) {
        store.publish({ ...packet, base, instanceId, createdAt });
        published.add(base);
      }
      nextAt = now() + 15_000;
      return true;
    } catch { nextAt = now() + 1_000; return false; }
  }
  publish();
  const timer = setInterval(() => { if (now() >= nextAt) publish(); }, 1_000);
  timer.unref?.();
  return {
    publish,
    close() {
      closed = true;
      clearInterval(timer);
      for (const base of published) store.removeOwn({ base, pid, instanceId, createdAt });
      published.clear();
    },
  };
}

export function registerAgentAccess(ctx, { descriptorStore } = {}) {
  ctx.inject(['connection', 'webServer'], (scope) => {
    scope.effect(() => scope.connection.fetch.register({
      path: AGENT_ACCESS_PATH, methods: ['POST'], requestBody: 'buffered',
      fetch: createAgentAccessFetch(() => connectionPacket(scope.connection, scope.webServer)),
    }));
    scope.effect(() => {
      const publisher = createAgentAccessPublisher({ connection: scope.connection, webServer: scope.webServer, ...(descriptorStore ? { store: descriptorStore } : {}) });
      return () => publisher.close();
    });
  });
}
