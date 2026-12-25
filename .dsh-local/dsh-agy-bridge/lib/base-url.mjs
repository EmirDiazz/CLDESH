import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { createAccessDescriptorStore } from './access-descriptor.mjs';

export const DEFAULT_BASE = 'http://127.0.0.1:3080';
// web-next usa 3090; 3080 es el puerto del perfil anterior. Las vistas previas usan otros puertos.
const PREFERRED_PORTS = [3090, 3080];
const LOG_SCAN_TAIL_BYTES = 262_144;

/** @typedef {{ profileRoot?: string, dir?: string, now?: () => number, store?: { tokens?: Function, discoverOrigin?: Function, directory?: string }, logFiles?: string[] }} DiscoveryOptions */

/** @param {DiscoveryOptions} [options] */
export function descriptorDirectory({ profileRoot, dir } = {}) {
  if (typeof dir === 'string' && dir !== '') return dir;
  return createAccessDescriptorStore({ profileRoot: profileRoot || undefined }).directory;
}

/** Descubre el origen desde los logs de arranque locales cuando el emisor de descriptores aún no escribió.
 * @param {{ logFiles?: string[], preferredPorts?: number[] }} [options]
 */
export function discoverOriginFromLogs({ logFiles = [], preferredPorts = PREFERRED_PORTS } = {}) {
  if (!Array.isArray(logFiles) || logFiles.length === 0) return undefined;
  const byPort = new Map();
  for (const file of logFiles) {
    let text;
    let mtime = 0;
    try {
      const stat = statSync(file);
      mtime = stat.mtimeMs;
      if (stat.size <= LOG_SCAN_TAIL_BYTES) text = readFileSync(file, 'utf8');
      else {
        const fd = openSync(file, 'r');
        try {
          const buf = Buffer.alloc(LOG_SCAN_TAIL_BYTES);
          const n = readSync(fd, buf, 0, LOG_SCAN_TAIL_BYTES, stat.size - LOG_SCAN_TAIL_BYTES);
          text = buf.subarray(0, n).toString('utf8');
        } finally { closeSync(fd); }
      }
    } catch { continue; }
    for (const m of text.matchAll(/https?:\/\/[^\s"'<>]+/gu)) {
      try {
        const candidate = new URL(m[0].replace(/[),.;]+$/u, ''));
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(candidate.hostname) || candidate.pathname !== '/') continue;
        const token = candidate.searchParams.get('token');
        if (!token || !/^[A-Za-z0-9_-]+$/u.test(token)) continue;
        const port = Number(candidate.port || (candidate.protocol === 'https:' ? 443 : 80));
        if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
        const prev = byPort.get(port);
        const ipv4 = candidate.origin === `http://127.0.0.1:${port}` || candidate.origin === 'http://127.0.0.1';
        if (!prev || mtime > prev.mtime || (mtime === prev.mtime && (m.index > prev.index || ipv4))) {
          byPort.set(port, { origin: candidate.origin, mtime, index: m.index });
        }
      } catch { /* ignorar líneas parciales */ }
    }
  }
  for (const port of preferredPorts) {
    if (byPort.has(port)) return byPort.get(port).origin;
  }
  let latest;
  for (const entry of byPort.values()) {
    if (!latest || entry.mtime > latest.mtime) latest = entry;
  }
  return latest?.origin;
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
export function resolveDshBase({ env = process.env, profileRoot, dir, now, store, logFiles } = {}) {
  const explicit = typeof env?.DSH_WEB_URL === 'string' ? env.DSH_WEB_URL.trim() : '';
  return explicit || discoverLiveOrigin({ profileRoot, dir, now, store }) || discoverOriginFromLogs({ logFiles }) || DEFAULT_BASE;
}
