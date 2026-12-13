// Local bootstrap credentials for this installed profile. No packet/env path input.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ACCESS_PROFILE_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const ACCESS_TTL_MS = 90_000;
/** A descriptor expired for this long belongs to an instance that is gone; publish() prunes it. */
export const ACCESS_STALE_MS = 24 * 60 * 60 * 1000;
const DESCRIPTOR_NAME = /^access-\d{1,5}-[a-f0-9]{16}-\d{16}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/u;
const uuid = (value) => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(value);
const normalized = (value) => {
  const absolute = path.resolve(value);
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
};
function localOrigin(base) {
  const value = new URL(base);
  if (value.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(value.hostname) || value.username || value.password || value.search || value.hash || value.pathname !== '/') throw new Error('ACCESS_DESCRIPTOR_INVALID');
  const port = Number(value.port || 80);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ACCESS_DESCRIPTOR_INVALID');
  return { origin: value.origin, port };
}
function noLinksTo(value) {
  const absolute = path.resolve(value);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); } catch (error) { if (error.code === 'ENOENT') break; throw new Error('ACCESS_DESCRIPTOR_UNAVAILABLE'); }
    if (stat.isSymbolicLink()) throw new Error('ACCESS_DESCRIPTOR_UNAVAILABLE');
  }
}

/** profileRoot is a trusted construction seam for isolated tests, never an RPC/packet field. */
export function createAccessDescriptorStore({ profileRoot = ACCESS_PROFILE_ROOT, now = Date.now } = {}) {
  const profile = normalized(profileRoot);
  const profileId = createHash('sha256').update(profile).digest('hex');
  const dir = path.join(path.resolve(profileRoot), '.dsh-local', 'dsh-agy-bridge', '.state', 'access');
  const prefixFor = ({ origin, port }) => `access-${port}-${createHash('sha256').update(origin).digest('hex').slice(0, 16)}-`;
  const nameFor = (value) => `${prefixFor(value)}${String(value.createdAt).padStart(16, '0')}-${value.instanceId}.json`;
  function valid(value, expected, { allowExpired = false } = {}) {
    const time = now();
    return value?.version === 1 && value.profileId === profileId && value.origin === expected.origin && value.port === expected.port
      && uuid(value.instanceId) && Number.isSafeInteger(value.pid) && value.pid > 0 && value.pid <= 2_147_483_647
      && typeof value.token === 'string' && /^[A-Za-z0-9_-]{1,4096}$/u.test(value.token)
      && [value.createdAt, value.updatedAt, value.expiresAt].every(Number.isSafeInteger)
      && value.createdAt > 0 && value.createdAt <= value.updatedAt && value.updatedAt <= time + 5_000
      && value.expiresAt > value.updatedAt && value.expiresAt - value.updatedAt <= ACCESS_TTL_MS
      && (allowExpired || value.expiresAt > time);
  }
  function readFile(name, directory = dir) {
    const file = path.join(directory, name);
    noLinksTo(file);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 16_384) throw new Error('ACCESS_DESCRIPTOR_INVALID');
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const opened = fs.fstatSync(fd);
      if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size > 16_384) throw new Error('ACCESS_DESCRIPTOR_INVALID');
      return JSON.parse(fs.readFileSync(fd, 'utf8'));
    } finally { fs.closeSync(fd); }
  }
  /**
   * Crashed instances never call removeOwn, so their descriptors (with the old bootstrap token)
   * stayed on disk forever. A live owner refreshes within ACCESS_TTL_MS; one expired for a whole
   * ACCESS_STALE_MS is gone or hung, and if it comes back it simply writes a new file. Only
   * well-formed descriptors of this profile are touched, and any doubt keeps the file.
   */
  function pruneStale() {
    let removed = 0;
    try {
      noLinksTo(dir);
      const limit = now() - ACCESS_STALE_MS;
      for (const name of fs.readdirSync(dir)) {
        if (!DESCRIPTOR_NAME.test(name)) continue;
        try {
          const value = readFile(name);
          if (value?.version !== 1 || value.profileId !== profileId || !Number.isSafeInteger(value.expiresAt) || value.expiresAt >= limit) continue;
          fs.unlinkSync(path.join(dir, name));
          removed += 1;
        } catch { /* Unreadable or racing files are left alone. */ }
      }
    } catch { /* Pruning is best effort and never fails a publish. */ }
    return removed;
  }
  function publish({ base, token, port, pid, instanceId, createdAt }) {
    let temp;
    try {
      const expected = localOrigin(base);
      const timestamp = now();
      const value = { version: 1, profileId, ...expected, pid, instanceId, createdAt, updatedAt: timestamp, expiresAt: timestamp + ACCESS_TTL_MS, token };
      if (port !== expected.port || !valid(value, expected)) throw new Error('ACCESS_DESCRIPTOR_INVALID');
      noLinksTo(dir);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      noLinksTo(dir);
      const name = nameFor(value);
      const target = path.join(dir, name);
      if (fs.existsSync(target)) {
        const previous = readFile(name);
        if (!valid(previous, expected, { allowExpired: true }) || previous.instanceId !== instanceId || previous.pid !== pid || previous.createdAt !== createdAt) throw new Error('ACCESS_DESCRIPTOR_INVALID');
      }
      temp = `${target}.${randomUUID()}.tmp`;
      const fd = fs.openSync(temp, 'wx', 0o600);
      try { fs.writeFileSync(fd, JSON.stringify(value), 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      noLinksTo(dir);
      fs.renameSync(temp, target);
      temp = undefined;
      pruneStale();
      return true;
    } catch { throw new Error('ACCESS_DESCRIPTOR_UNAVAILABLE'); }
    finally { if (temp) { try { fs.unlinkSync(temp); } catch { /* Never remove a shared destination on failure. */ } } }
  }
  /** Lee descriptores no vencidos en `directory` que pasan `selectNames` y `validate`. */
  function scanFreshDescriptors(directory, selectNames, validate) {
    let names;
    try {
      noLinksTo(directory);
      names = selectNames(fs.readdirSync(directory));
    } catch { return []; }
    const freshAfter = now() - ACCESS_TTL_MS - 5_000;
    const found = [];
    for (const name of names) {
      try {
        const stat = fs.lstatSync(path.join(directory, name));
        if (!stat.isFile() || stat.mtimeMs < freshAfter) continue;
        const value = readFile(name, directory);
        if (validate(value, name)) found.push(value);
      } catch { /* Missing, partial, foreign or malformed descriptors are ignored. */ }
    }
    return found;
  }
  /** Tokens vigentes para `base`, el más reciente primero. */
  function tokens(base) {
    try {
      const expected = localOrigin(base);
      const prefix = prefixFor(expected);
      const candidates = scanFreshDescriptors(
        dir,
        (entries) => entries.filter((name) => {
          if (!name.startsWith(prefix)) return false;
          const suffix = name.slice(prefix.length);
          if (!/^\d{16}-[a-f0-9-]{36}\.json$/u.test(suffix)) return false;
          const createdAt = Number(suffix.slice(0, 16));
          return Number.isSafeInteger(createdAt) && createdAt > 0 && createdAt <= now() + 5_000;
        }).sort((a, b) => b.localeCompare(a)).slice(0, 256),
        (value, name) => valid(value, expected) && name === nameFor(value),
      );
      candidates.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
      return [...new Set(candidates.map((value) => value.token))];
    } catch { return []; }
  }
  function removeOwn({ base, pid, instanceId, createdAt }) {
    try {
      if (!uuid(instanceId)) return false;
      const expected = localOrigin(base);
      const name = nameFor({ ...expected, instanceId, createdAt });
      const value = readFile(name);
      if (!valid(value, expected, { allowExpired: true }) || value.instanceId !== instanceId || value.pid !== pid || value.createdAt !== createdAt) return false;
      fs.unlinkSync(path.join(dir, name));
      return true;
    } catch { return false; }
  }
  function discoverOrigin({ directory = dir, preferredPorts = [] } = {}) {
    const validEntries = scanFreshDescriptors(
      directory,
      (entries) => entries.filter((name) => DESCRIPTOR_NAME.test(name)),
      (value, name) => {
        const expected = localOrigin(value.origin);
        return valid(value, expected) && name === nameFor(value);
      },
    );
    const byPort = new Map();
    for (const value of validEntries) {
      const previous = byPort.get(value.port);
      const ipv4 = value.origin === `http://127.0.0.1:${value.port}` || value.origin === 'http://127.0.0.1';
      byPort.set(value.port, {
        origin: ipv4 || !previous ? value.origin : previous.origin,
        updatedAt: Math.max(value.updatedAt, previous?.updatedAt ?? 0),
      });
    }
    for (const port of preferredPorts) {
      if (byPort.has(port)) return byPort.get(port).origin;
    }
    let latest;
    for (const value of byPort.values()) {
      if (!latest || value.updatedAt > latest.updatedAt) latest = value;
    }
    return latest?.origin;
  }
  return { publish, tokens, removeOwn, pruneStale, discoverOrigin, directory: dir, namePattern: DESCRIPTOR_NAME };
}
