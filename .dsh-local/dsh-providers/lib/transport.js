// Transporte HTTP: una ruta POST por operación con el sobre RPC `client-request` de DSH.
import { ENDPOINTS, ROUTE_PREFIX, RPC_METHOD_PREFIX, errorResult } from './helpers.js';
import { MAX_BODY_BYTES as SHARED_MAX_BODY_BYTES, createRouteFetch as createSharedRouteFetch, readJsonBody as readSharedJsonBody, registerRoutes as registerSharedRoutes, validateRequestEnvelope as validateSharedRequestEnvelope } from '../../dsh-rpc-shared/transport.js';

/** Tope del cuerpo y lectura: los del módulo compartido (una sola implementación). */
export const MAX_BODY_BYTES = SHARED_MAX_BODY_BYTES;
export const readJsonBody = readSharedJsonBody;
// El sobre se valida con el esquema del host cuando está; el módulo compartido hace lo mismo que esta copia.
export const validateRequestEnvelope = validateSharedRequestEnvelope;


/**
 * Handler de una ruta (exportado para las pruebas). El `handle` recibe `{ signal }` como tercer
 * argumento: las rutas de OAuth y de catálogo lo usan.
 * @param {string} endpoint
 * @param {(endpoint: string, payload: any, context?: { signal?: AbortSignal }) => any} handle
 * @param {{ logger?: { warn?: (...args: any[]) => void } }} [options]
 */
export function createRouteFetch(endpoint, handle, options = {}) {
  return createSharedRouteFetch(endpoint, (name, payload, context) => handle(name, payload, context), {
    ...options,
    methodPrefix: RPC_METHOD_PREFIX,
    name: 'dsh-providers',
    // Misma decisión de siempre: la interfaz recibe un error genérico y la causa queda en el registro.
    internalError: () => errorResult(new Error('internal')),
  });
}

export function registerRoutes(connection, handle, options = {}) {
  return registerSharedRoutes(connection, {
    ...options,
    endpoints: ENDPOINTS,
    routePrefix: ROUTE_PREFIX,
    methodPrefix: RPC_METHOD_PREFIX,
    handle,
    name: 'dsh-providers',
    internalError: () => errorResult(new Error('internal')),
  });
}

