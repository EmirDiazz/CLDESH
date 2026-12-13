import { createAccessDescriptorStore } from './access-descriptor.mjs';

export const DEFAULT_BASE = 'http://127.0.0.1:3080';
// web-next usa 3090; 3080 es el puerto del perfil anterior. Las vistas previas usan otros puertos.
const PREFERRED_PORTS = [3090, 3080];

/** @typedef {{ profileRoot?: string, dir?: string, now?: () => number, store?: { tokens?: Function, discoverOrigin?: Function, directory?: string } }} DiscoveryOptions */

/** @param {DiscoveryOptions} [options] */
export function descriptorDirectory({ profileRoot, dir } = {}) {
  if (typeof dir === 'string' && dir !== '') return dir;
  return createAccessDescriptorStore({ profileRoot: profileRoot || undefined }).directory;
}

/** Descubre el origen por su descriptor vigente, sin sondear la red.
 * @param {DiscoveryOptions} [options]
 */
export function discoverLiveOrigin({ profileRoot, dir, now, store } = {}) {
  const activeStore = store ?? createAccessDescriptorStore({ profileRoot: profileRoot || undefined, now });
  if (typeof activeStore?.discoverOrigin !== 'function') return undefined;
  return activeStore.discoverOrigin({ directory: dir || activeStore.directory, preferredPorts: PREFERRED_PORTS });
}

/** @param {DiscoveryOptions & { env?: Record<string, string | undefined> }} [options] */
export function resolveDshBase({ env = process.env, profileRoot, dir, now, store } = {}) {
  const explicit = typeof env?.DSH_WEB_URL === 'string' ? env.DSH_WEB_URL.trim() : '';
  return explicit || discoverLiveOrigin({ profileRoot, dir, now, store }) || DEFAULT_BASE;
}
