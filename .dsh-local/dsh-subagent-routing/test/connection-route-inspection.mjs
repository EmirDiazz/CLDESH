/**
 * Narrow, checked access to HostConnectionService's private route map for ownership lifecycle tests.
 * Public HTTP/fetch behavior remains covered separately through createSharedFetchHandler.
 * @param {object} connection
 */
export function routeRegistry(connection) {
  const value = /** @type {unknown} */ (Reflect.get(connection, 'fetchRoutes'));
  if (!(value instanceof Map)) throw new Error('HostConnectionService.fetchRoutes no es un Map');
  return /** @type {Map<string, unknown>} */ (value);
}

/** @param {object} connection @param {string} path */
export function registeredRoute(connection, path) {
  const value = routeRegistry(connection).get(path);
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null
    || !('methods' in value) || !(value.methods instanceof Set)
    || !('requestBody' in value) || typeof value.requestBody !== 'string'
    || !('fetch' in value) || typeof value.fetch !== 'function') {
    throw new Error(`La ruta ${path} no tiene la forma Fetch esperada`);
  }
  return /** @type {{methods: Set<string>, requestBody: string, fetch: (request: Request) => Promise<Response>}} */ (value);
}

/** @param {object} connection @param {string} path */
export function hasRegisteredRoute(connection, path) {
  return routeRegistry(connection).has(path);
}

/**
 * Local authorization stub for real HostConnectionService tests. These tests exercise Fetch routing;
 * they deliberately bypass browser authentication and never create or load a credential.
 * @returns {ConstructorParameters<typeof import('@deepseek-ai/dsh-client-connection').HostConnectionService>[2]}
 */
export function browserAuthForTest() {
  const auth = {
    isAuthenticated: () => true,
    authorizeIndex: () => true,
    authenticatedUrl: (url) => url,
  };
  if (typeof auth.isAuthenticated !== 'function' || typeof auth.authorizeIndex !== 'function' || typeof auth.authenticatedUrl !== 'function') {
    throw new Error('BrowserAuth de prueba incompleto');
  }
  return /** @type {ConstructorParameters<typeof import('@deepseek-ai/dsh-client-connection').HostConnectionService>[2]} */ (/** @type {unknown} */ (auth));
}

/**
 * En 0.2.x el handler compartido exige el Peer que lo invoca (`fetch(request, peer)`): se usa el Peer
 * del navegador (principal `owner`), que es el mismo que admite la app web tras autenticar.
 * @param {any} connection @param {Request} request
 */
export function sharedFetch(connection, request) {
  return connection.createSharedFetchHandler('/api').fetch(request, connection.browserPeer);
}
