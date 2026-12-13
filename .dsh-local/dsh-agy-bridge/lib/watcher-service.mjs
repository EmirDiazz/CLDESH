import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, unlinkSync, rmdirSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDshClient, DEFAULT_BASE } from './dsh-client.mjs';
import { RemoteInteractions } from './remote-interactions.mjs';
import { createNoticeJournal, createNotificationMonitor } from './notifications.mjs';

const normalize = (value) => path.resolve(value).replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const defaultStateDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.state');

/** @typedef {{ cwd?: string, base?: string, stateDir?: string, now?: () => number, isAlive?: (pid: number) => boolean }} InspectProjectWatcherOptions */
/** @typedef {{ cwd?: string, base?: string, stateDir?: string, nonce?: string }} RequestWatcherStopOptions */
/** @typedef {{ cwd?: string, base?: string, stateDir?: string, pollMs?: number, createClient?: (options: { base?: string }) => ReturnType<typeof createDshClient>, createRemote?: (client: ReturnType<typeof createDshClient>) => RemoteInteractions, createJournal?: typeof createNoticeJournal, createMonitor?: typeof createNotificationMonitor, setIntervalImpl?: typeof setInterval, clearIntervalImpl?: typeof clearInterval, now?: () => string, isAlive?: (pid: number) => boolean, recoverDeadOwner?: boolean }} StartProjectWatcherOptions */

function identity(cwd, base) {
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new TypeError('base debe ser un origen DSH local sin credenciales.');
  const origin = url.origin;
  const project = normalize(cwd);
  const key = createHash('sha256').update(`${origin}\n${project}`).digest('hex');
  return { origin, project, key };
}
function writeJson(file, value) {
  // A single synchronous write keeps the small record within one event-loop
  // turn. If interrupted mid-write, readers treat the record as unknown.
  writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
}
function readOwner(dir) {
  try { return JSON.parse(readFileSync(path.join(dir, 'owner.json'), 'utf8')); } catch { return undefined; }
}
function pidAlive(pid, kill = process.kill) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try { kill(pid, 0); return true; } catch (error) { return error?.code !== 'ESRCH'; }
}

/** Read-only lifecycle view. A live stale owner is deliberately never reclaimed. */
/** @param {InspectProjectWatcherOptions} options */
export function inspectProjectWatcher({ cwd, base = DEFAULT_BASE, stateDir = defaultStateDir, now = Date.now, isAlive = pidAlive } = {}) {
  const { origin, project, key } = identity(/** @type {string} */ (cwd), base);
  const lockDir = path.join(stateDir, `watcher-${key}.lock`);
  const owner = readOwner(lockDir);
  if (!existsSync(lockDir)) return { status: 'stopped' };
  if (!owner || owner.origin !== origin || owner.project !== project || !owner.nonce) return { status: 'unverified' };
  let beat;
  try { beat = JSON.parse(readFileSync(path.join(lockDir, 'heartbeat.json'), 'utf8')); } catch { return { status: 'unverified', pid: owner.pid }; }
  if (beat.nonce !== owner.nonce) return { status: 'unverified', pid: owner.pid };
  const heartbeatMs = Date.parse(beat.heartbeatAt);
  const fresh = Number.isFinite(heartbeatMs) && now() - heartbeatMs <= 8000;
  const alive = isAlive(owner.pid);
  return { status: alive && fresh ? 'running' : alive ? 'unverified' : 'stopped', pid: owner.pid,
    heartbeatAt: Number.isFinite(heartbeatMs) ? new Date(heartbeatMs).toISOString() : undefined,
    health: { connected: beat.health?.connected === true, complete: beat.health?.complete === true, scanning: beat.health?.scanning === true },
    pendingCount: Number.isSafeInteger(beat.pendingCount) && beat.pendingCount >= 0 ? beat.pendingCount : undefined };
}

function acquire({ lockDir, cwd, origin, project, recoverDeadOwner, isAlive }) {
  mkdirSync(path.dirname(lockDir), { recursive: true });
  try { mkdirSync(lockDir); }
  catch (error) {
    if (error?.code !== 'EEXIST' || !recoverDeadOwner) throw new Error('Watcher already owned or recovery disabled.');
    let recoveryDir;
    try { recoveryDir = `${lockDir}.recovery`; mkdirSync(recoveryDir); }
    catch { throw new Error('Watcher recovery is already in progress.'); }
    try {
      const first = readOwner(lockDir);
      if (!first || first.origin !== origin || first.project !== project || isAlive(first.pid)) throw new Error('Watcher owner is live or unverifiable.');
      const second = readOwner(lockDir);
      if (!second || second.nonce !== first.nonce || isAlive(second.pid)) throw new Error('Watcher ownership changed during recovery.');
      const allowed = new Set(['owner.json', 'heartbeat.json', 'control.json']);
      if (readdirSync(lockDir).some((name) => !allowed.has(name))) throw new Error('Watcher directory contains unknown files.');
      for (const name of ['owner.json', 'heartbeat.json', 'control.json']) {
        try { unlinkSync(path.join(lockDir, name)); } catch (e) { if (e?.code !== 'ENOENT') throw e; }
      }
      rmdirSync(lockDir);
    } catch (recoveryError) {
      try { rmdirSync(recoveryDir); } catch { /* another process may still own the guard */ }
      throw recoveryError;
    }
    rmdirSync(recoveryDir);
    mkdirSync(lockDir);
  }
  const owner = { version: 1, pid: process.pid, nonce: randomUUID(), cwd: project, project, origin, startedAt: new Date().toISOString() };
  writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify(owner), { mode: 0o600, flag: 'wx' });
  return owner;
}

/** @param {RequestWatcherStopOptions} options */
export function requestWatcherStop({ cwd, base = DEFAULT_BASE, stateDir = defaultStateDir, nonce } = {}) {
  const { origin, project, key } = identity(/** @type {string} */ (cwd), base);
  const lockDir = path.join(stateDir, `watcher-${key}.lock`);
  const owner = readOwner(lockDir);
  if (!owner || owner.origin !== origin || owner.project !== project || !nonce || owner.nonce !== nonce) return false;
  writeJson(path.join(lockDir, 'control.json'), { action: 'stop', nonce });
  return true;
}

/** @param {StartProjectWatcherOptions} options */
export function startProjectWatcher({ cwd, base = DEFAULT_BASE, stateDir = defaultStateDir, pollMs = 2000,
  createClient = (options) => createDshClient(options), createRemote = (client) => new RemoteInteractions({ authenticate: (options) => client.authentication(options) }),
  createJournal = createNoticeJournal, createMonitor = createNotificationMonitor,
  setIntervalImpl = setInterval, clearIntervalImpl = clearInterval, now = () => new Date().toISOString(), isAlive = pidAlive,
  recoverDeadOwner = true } = {}) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new TypeError('cwd debe ser una ruta absoluta.');
  if (!Number.isSafeInteger(pollMs) || pollMs < 1) throw new TypeError('pollMs debe ser un entero positivo.');
  const { origin, project, key } = identity(cwd, base);
  const lockDir = path.join(stateDir, `watcher-${key}.lock`);
  const owner = acquire({ lockDir, cwd, origin, project, recoverDeadOwner, isAlive });
  const controlFile = path.join(lockDir, 'control.json');
  let closed = false;
  let monitor;
  let journal;
  let remote;
  let client;
  let busy = false;
  let heartbeatTimer;
  let loopTimer;
  let closePromise;
  // Diferido armado a mano en vez de `Promise.withResolvers()`: esa función pide `lib` es2024+ y la
  // revisión de tipos de este perfil usa es2023 + esnext.promise (la misma razón que lifecycle.js).
  let resolveFinished;
  const finished = new Promise((resolve) => { resolveFinished = resolve; });
  const beat = () => {
    const current = readOwner(lockDir);
    if (closed || current?.nonce !== owner.nonce) return;
    try {
      const command = JSON.parse(readFileSync(controlFile, 'utf8'));
      if (command.action === 'stop' && command.nonce === owner.nonce) { void handle.close(); return; }
    } catch { /* no matching stop request */ }
    const state = monitor?.health?.() ?? {};
    let pendingCount = 0;
    try { pendingCount = monitor?.pending?.().length ?? 0; } catch { /* omit unknown pending state */ }
    try { writeJson(path.join(lockDir, 'heartbeat.json'), { nonce: owner.nonce, heartbeatAt: now(),
      health: { connected: state.connected === true, complete: state.complete === true, scanning: state.scanning === true }, pendingCount }); } catch { /* stale heartbeat becomes unverified */ }
  };
  const tick = async () => {
    if (closed || busy) return;
    busy = true;
    try {
      const command = JSON.parse(readFileSync(controlFile, 'utf8'));
      if (command.action === 'stop' && command.nonce === owner.nonce) { await handle.close(); return; }
    } catch { /* no matching stop request */ }
    try { await monitor.refresh(); } catch { /* generic health is maintained by the monitor */ }
    finally { busy = false; }
  };
  const handle = {
    owner: { pid: owner.pid }, finished,
    close() {
      if (closePromise) return closePromise;
      closed = true;
      clearIntervalImpl(heartbeatTimer);
      clearIntervalImpl(loopTimer);
      closePromise = (async () => { try { await monitor?.close(); } finally { try {
        const current = readOwner(lockDir);
        if (current?.nonce === owner.nonce) {
          for (const name of ['owner.json', 'heartbeat.json', 'control.json']) { try { unlinkSync(path.join(lockDir, name)); } catch (e) { if (e?.code !== 'ENOENT') throw e; } }
          try { rmdirSync(lockDir); } catch { /* retain lock if unknown files remain */ }
        }
      } finally { resolveFinished(); } } })();
      return closePromise;
    },
  };
  try {
    client = createClient({ base });
    remote = createRemote(client);
    journal = createJournal({ cwd: project, base, stateDir });
    monitor = createMonitor({ client, remote, cwd: project, journal, pollMs });
    beat();
    heartbeatTimer = setIntervalImpl(beat, 2000);
    loopTimer = setIntervalImpl(() => { void tick(); }, pollMs);
    void monitor.start({ waitForHistory: false }).catch(() => {});
  } catch (error) {
    void handle.close().catch(() => {});
    if (!monitor) { try { journal?.close?.(); } catch {} try { remote?.close?.(); } catch {} }
    throw error;
  }
  return handle;
}
