// Cline's official ACP executable is an optional local install. Discovery never sends a prompt,
// selects a model, or exposes the CLI's credentials to DSH.
import { spawn as nodeSpawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, createReadStream } from 'node:fs';
import { mkdtemp, rm, stat as fsStat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Service } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import { discoverAccountModels } from './account-catalog.js';
import { stopChild, parseJsonLine, spawnProblem, waitForClose } from './child-io.js';
import {
  assertConnection,
  assertSource,
  discoverOpencodeModels,
  mapSourceModels,
  resolveOpencodeCommand,
  sourceFailure,
  formatTable,
  splitSourceId,
  summarizeSourceModels,
} from './sources.js';

export const name = 'dsh-external-agents';
export const DEFAULT_ROOT = fileURLToPath(new URL('../../vendor/cline/', import.meta.url));
const PIN = JSON.parse(readFileSync(new URL('../cline.json', import.meta.url), 'utf8'));
const ZED_URL = 'https://zed.dev/docs/ai/external-agents';
const MAX_OUTPUT = 128 * 1024;
// Namespace de ajustes del adaptador de modelos: el mismo que usa el panel de Proveedores para
// descubrir modelos de una ruta ya configurada.
export // En 0.2.x el namespace de ajustes es el id de la fila (`llm-pi-ai-local`); con el viejo, `discoverModels`
// lanzaba NO_DISCOVERY y una ruta ilegible quedaba marcada para siempre como «no se pudo leer».
// Se prueban los dos, en orden: el paquete sigue sirviendo al perfil 0.1.x.
const PROVIDER_SETTINGS_NAMESPACES = Object.freeze(['llm-pi-ai-local', 'llm-pi-ai']);
const MAX_PROFILE_PROVIDERS = 400;
const MAX_PROFILE_MODELS = 5000;
const PROFILE_QUERY_MS = 5_000;

const MAX_TIMEOUT_MS = 20_000;
const ENV_ALLOW = ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH'];

/**
 * A provider catalog read can hang while an HTTP request is already aborted, so each call is
 * raced against the signal and a deadline of its own.
 */
function boundedQuery(call, { signal = undefined, timeoutMs = PROFILE_QUERY_MS, failure = () => new Error('profile query timeout') } = {}) {
  if (signal?.aborted) return Promise.reject(signal.reason ?? failure());
  return new Promise((resolveResult, rejectResult) => {
    let settled = false;
    let timer;
    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      settle(value);
    };
    const onAbort = () => finish(rejectResult, signal?.reason ?? failure());
    timer = setTimeout(() => finish(rejectResult, failure()), Math.max(1, timeoutMs));
    signal?.addEventListener('abort', onAbort, { once: true });
    Promise.resolve().then(call).then((value) => finish(resolveResult, value), (error) => finish(rejectResult, error));
  });
}

/** Catálogos de fuentes: lo que tarda segundos (lanzar un CLI) se reutiliza unos minutos. */
export const SOURCE_CACHE_MS = 5 * 60_000;
/** El catálogo del perfil cambia al configurar un proveedor; se reutiliza poco tiempo. */
export const PROFILE_CACHE_MS = 30_000;
/** Lecturas del catálogo del perfil en vuelo a la vez. */
export const PROFILE_CONCURRENCY = 6;

export const Config = z.object({
  root: z.string().default(DEFAULT_ROOT),
  timeoutMs: z.natural().default(12_000),
  opencodeCommand: z.string().default(''),
  sourceCacheMs: z.natural().default(SOURCE_CACHE_MS),
});

// Why a probe ended `unavailable`, in words the person can act on. Never provider output.
const UNAVAILABLE_NOTES = Object.freeze({
  spawn_blocked: 'El sistema no dejó iniciar Cline (EPERM): un sandbox o los permisos de Windows bloquean procesos hijo. Prueba desde una consola sin sandbox.',
  start_failed: 'No se pudo iniciar Cline; revisa la instalación con scripts/install-cline.ps1.',
  timeout: 'Cline no respondió por ACP a tiempo; vuelve a comprobar o revisa su configuración.',
  protocol: 'Cline respondió algo que no es ACP; revisa la versión instalada.',
  default: 'La conexión ACP no respondió; revisa la instalación o configuración de Cline.',
});

function entry(id, installed, state, note) {
  return {
    id,
    installed,
    state,
    label: id === 'cline' ? 'Cline' : 'Zed',
    note,
    docsUrl: id === 'cline' ? PIN.docsUrl : ZED_URL,
    models: [],
  };
}

/** Fixed-path installation only. A manifest cannot nominate an executable elsewhere. */
export function loadCline({ root = DEFAULT_ROOT, read = readFileSync, exists = existsSync } = {}) {
  try {
    const manifest = JSON.parse(read(join(root, 'installed.json'), 'utf8'));
    if (manifest.package !== PIN.package || manifest.version !== PIN.version || manifest.integrity !== PIN.integrity || manifest.binarySha256 !== PIN.binarySha256) return null;
    const command = resolve(root, `cline-${PIN.version}`, 'bin', 'cline.exe');
    return exists(command) ? { command, version: PIN.version } : null;
  } catch { return null; }
}

/** Hash only on explicit refresh, never while a UI polls catalog(). */
export async function sha256File(path, signal) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * El binario fijado de Cline pesa decenas de MB y cada comprobación lo leía entero. Esta caché
 * guarda el hash por ruta y solo lo reutiliza si tamaño, mtime, ctime e inodo siguen iguales: un
 * reemplazo o una edición cambian al menos uno, así que vuelve a leerse. No protege de alguien con
 * escritura en el disco que restaure los metadatos (tampoco lo hacía leerlo un instante antes).
 */
export function createHashCache({ hash = sha256File, stat = fsStat, max = 16 } = {}) {
  const entries = new Map();
  const fingerprint = (info) => `${info.size}:${info.mtimeMs}:${info.ctimeMs}:${info.ino}`;
  const cached = async (path, signal) => {
    const key = fingerprint(await stat(path));
    const hit = entries.get(path);
    if (hit?.key === key) { cached.hits += 1; return hit.digest; }
    const digest = await hash(path, signal);
    // Cambió mientras se leía: el hash vale para esta llamada pero no se guarda.
    if (fingerprint(await stat(path)) === key) {
      entries.delete(path);
      entries.set(path, { key, digest });
      while (entries.size > max) entries.delete(entries.keys().next().value);
    }
    cached.misses += 1;
    return digest;
  };
  cached.hits = 0;
  cached.misses = 0;
  cached.clear = () => entries.clear();
  return cached;
}

/** Caché compartida por el servicio y el catálogo de cuentas de un mismo proceso. */
export const cachedSha256File = createHashCache();

/**
 * Corre `fn` sobre `items` con a lo sumo `limit` en vuelo y conserva el orden. Una cancelación
 * deja de tomar elementos nuevos; los que ya corren terminan por su propio plazo.
 */
export async function mapLimit(items, limit, fn, signal) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      signal?.throwIfAborted();
      const index = next;
      next += 1;
      results[index] = await fn(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

/**
 * Espera una lectura compartida `{promise, controller, waiters}`. Cada espera cuenta, y cuando se va
 * la última el trabajo se cancela: un pedido que se va no le corta la lectura a los demás.
 */
async function waitShared(shared, signal, failure) {
  if (signal?.aborted) throw failure();
  shared.waiters += 1;
  let waiting = true;
  const leave = () => { if (waiting) { waiting = false; shared.waiters -= 1; } };
  let onAbort;
  try {
    return await new Promise((resolveValue, rejectValue) => {
      // Sincrónico a propósito: la ejecución compartida ve la cancelación en el mismo instante.
      onAbort = () => {
        leave();
        if (shared.waiters === 0) shared.controller.abort(failure());
        rejectValue(failure());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      shared.promise.then(resolveValue, rejectValue);
      // La señal pudo abortarse entre el chequeo de arriba y el alta del oyente, que no dispara
      // para una señal ya abortada.
      if (signal?.aborted) onAbort();
    });
  } finally {
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    leave();
  }
}

function reasonOf(error) {
  const message = String(error?.message ?? '');
  return /auth|login|sign.in|credential|api.key|unauthorized|unauthenticated/i.test(message)
    ? 'needs_setup' : 'unavailable';
}

/** Explicitly omit API keys and harness credentials from the discovery child. */
export function probeEnv(base = process.env) {
  const env = { NO_COLOR: '1' };
  for (const key of ENV_ALLOW) if (typeof base[key] === 'string') env[key] = base[key];
  return env;
}

/**
 * One explicit ACP handshake. Only initialize and session/new are sent; no prompt, model change,
 * credential, or permission approval can leave this process. Child output is parsed and discarded.
 */
export async function probeAcp({ command, signal, timeoutMs = 12_000, disposeMs = 2_000, spawn = nodeSpawn, env = process.env, makeTemp = mkdtemp, removeTemp = rm } = {}) {
  if (signal?.aborted) throw signal.reason ?? new Error('aborted');
  const cwd = await makeTemp(join(tmpdir(), 'dsh-cline-probe-'));
  // The same validated directory is used for the child and recursive cleanup.
  if (dirname(resolve(cwd)) !== resolve(tmpdir()) || !basename(cwd).startsWith('dsh-cline-probe-')) {
    throw new Error('ACP probe temporary workspace is outside the expected directory');
  }
  let child;
  let closed = false;
  // A spawn that emitted `error` never ran; waiting for its `close` would only turn a clear
  // "blocked" result into a teardown failure.
  let spawnFailed = false;
  let abortListener;
  let timer;
  try {
    // Cancellation can arrive while the temporary workspace is being created.
    if (signal?.aborted) throw signal.reason ?? new Error('aborted');
    const result = await new Promise((resolveResult, rejectResult) => {
      let settled = false;
      let bytes = 0;
      let stderrBytes = 0;
      let buffered = '';
      let stage = 'initialize';
      const finish = (value, error) => {
        if (settled) return;
        settled = true;
        if (error) rejectResult(error);
        else resolveResult(value);
      };
      const send = (id, method, params) => {
        try { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); }
        catch { finish({ state: 'unavailable' }); }
      };
      // A blocked spawn (sandbox EPERM) is not a broken install: keep that apart for the note.
      const startFailed = (error) => { spawnFailed = true; finish({ state: 'unavailable', reason: spawnProblem(error).blocked ? 'spawn_blocked' : 'start_failed' }); };
      try {
        child = spawn(command, ['--acp'], {
          cwd, windowsHide: true, shell: false,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: probeEnv(env),
        });
      } catch (error) { startFailed(error); return; }
      child.on('error', startFailed);
      child.on('close', () => { closed = true; finish({ state: 'unavailable' }); });
      child.stdin.on('error', () => finish({ state: 'unavailable' }));
      child.stdout.on('error', () => finish({ state: 'unavailable' }));
      child.stderr.on('data', (chunk) => {
        stderrBytes += Buffer.byteLength(chunk);
        if (stderrBytes > MAX_OUTPUT) finish({ state: 'unavailable' });
      });
      child.stderr.on('error', () => { /* never log or return raw provider output */ });
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_OUTPUT) { finish({ state: 'unavailable' }); return; }
        buffered += chunk;
        while (!settled) {
          const newline = buffered.indexOf('\n');
          if (newline < 0) break;
          const line = buffered.slice(0, newline);
          buffered = buffered.slice(newline + 1);
          const parsed = parseJsonLine(line);
          if (parsed.skip) continue;
          if (parsed.invalid) { finish({ state: 'unavailable', reason: 'protocol' }); break; }
          const { message } = parsed;
          if (message?.id === 1 && stage === 'initialize') {
            if (message.error || !message.result) { finish({ state: reasonOf(message.error) }); break; }
            stage = 'session/new';
            send(2, 'session/new', { cwd, mcpServers: [] });
          } else if (message?.id === 2 && stage === 'session/new') {
            if (typeof message.result?.sessionId === 'string') finish({ state: 'ready' });
            else finish({ state: reasonOf(message.error) });
          } else if (typeof message?.id === 'number' && typeof message.method === 'string') {
            // No agent-initiated request is authorized during discovery.
            try { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unavailable during discovery' } })}\n`); }
            catch { finish({ state: 'unavailable' }); }
          }
        }
      });
      abortListener = () => finish(undefined, signal.reason ?? new Error('aborted'));
      signal?.addEventListener('abort', abortListener, { once: true });
      timer = setTimeout(() => finish({ state: 'unavailable', reason: 'timeout' }), Math.min(Math.max(1, timeoutMs), MAX_TIMEOUT_MS));
      send(1, 'initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} });
      if (signal?.aborted) abortListener();
    });
    return result;
  } finally {
    clearTimeout(timer);
    if (abortListener) signal?.removeEventListener('abort', abortListener);
    let cleanupFailure = false;
    if (child && !closed && !spawnFailed) {
      await stopChild(child, { isClosed: () => closed });
      if (!(await waitForClose(child, disposeMs, () => closed))) cleanupFailure = true;
    }
    await removeTemp(cwd, { recursive: true, force: true }).catch(() => {});
    if (cleanupFailure) throw Object.assign(new Error('ACP probe teardown incomplete'), { code: 'ACP_PROBE_TEARDOWN' });
  }
}

/** Estado de cada agente en palabras de la persona (inventario y tabla). */
export const INVENTORY_STATES = Object.freeze({
  ready: 'listo',
  needs_setup: 'falta configurar',
  unavailable: 'no disponible',
  blocked: 'bloqueado por sandbox',
  not_installed: 'no instalado',
  unsupported: 'sin integración',
  catalog_only: 'solo catálogo',
});

/**
 * Inventario de agentes externos SIN ejecutar ninguno: Cline por su manifiesto fijado (y, si se
 * pide, el hash del binario), OpenCode por ruta encontrada y Zed como integración sin API. `last` es
 * el resultado del último sondeo ACP explícito, si lo hubo. Nada aquí prueba cuenta, modelo ni cuota.
 * @returns {Promise<{ rows: Array<{ id: string, label: string, installed: boolean, version?: string, hash: 'ok' | 'mismatch' | 'unreadable' | 'unchecked' | 'unpinned' | 'n/a', state: string, blocked: boolean, note: string }> }>}
 */
export async function inspectInventory({ root = DEFAULT_ROOT, env = process.env, opencodeCommand = '', verifyHash = false, hash = cachedSha256File, last = null, signal } = {}) {
  const rows = [];
  const install = loadCline({ root });
  if (!install) {
    rows.push({ id: 'cline', label: 'Cline', installed: false, hash: 'n/a', state: 'not_installed', blocked: false, note: 'Instálalo con scripts/install-cline.ps1 (versión y hashes fijados).' });
  } else {
    let hashState = last?.command === install.command && last.hashOk !== undefined ? (last.hashOk ? 'ok' : 'mismatch') : 'unchecked';
    if (verifyHash) {
      try { hashState = (await hash(install.command, signal)) === PIN.binarySha256 ? 'ok' : 'mismatch'; }
      catch { signal?.throwIfAborted(); hashState = 'unreadable'; }
    }
    const probed = last?.command === install.command ? last : null;
    const state = hashState === 'mismatch' ? 'unavailable' : probed?.blocked ? 'blocked' : probed?.state ?? 'needs_setup';
    const note = hashState === 'mismatch' ? 'El binario no coincide con el hash fijado; reinstala con scripts/install-cline.ps1.'
      : hashState === 'unreadable' ? 'No se pudo leer el binario para verificar su hash.'
        : probed?.note ?? 'Instalado; comprueba la conexión ACP desde Proveedores.';
    rows.push({ id: 'cline', label: 'Cline', installed: true, version: install.version, hash: hashState, state, blocked: probed?.blocked === true, note });
  }
  const opencode = opencodeCommand || resolveOpencodeCommand({ env });
  rows.push(opencode
    ? { id: 'opencode', label: 'OpenCode', installed: true, hash: 'unpinned', state: 'catalog_only', blocked: false, note: 'Encontrado; solo se enumera su catálogo cuando lo pides (no se fija versión ni hash).' }
    : { id: 'opencode', label: 'OpenCode', installed: false, hash: 'n/a', state: 'not_installed', blocked: false, note: 'No se encontró el CLI (DSH_OPENCODE_BIN, npm global o PATH).' });
  rows.push({ id: 'zed', label: 'Zed', installed: false, hash: 'n/a', state: 'unsupported', blocked: false, note: 'Sin API pública documentada para conectar sus modelos alojados.' });
  return { rows };
}

const HASH_LABELS = Object.freeze({ ok: 'ok', mismatch: 'NO coincide', unreadable: 'ilegible', unchecked: 'sin verificar', unpinned: 'no fijado', 'n/a': '-' });

/** Tabla legible del inventario. */
export function formatInventory({ rows }) {
  return formatTable(['Agente', 'Instalado', 'Versión', 'Hash', 'Estado', 'Nota'], rows.map((row) => [
    row.label, row.installed ? 'sí' : 'no', row.version ?? '-', HASH_LABELS[row.hash] ?? row.hash, INVENTORY_STATES[row.state] ?? row.state, row.note,
  ]));
}

export class ExternalAgents extends Service {
  constructor(ctx, {
    root = DEFAULT_ROOT,
    timeoutMs = 12_000,
    probe = probeAcp,
    hash = cachedSha256File,
    sourceCacheMs = SOURCE_CACHE_MS,
    profileCacheMs = PROFILE_CACHE_MS,
    opencodeCommand = '',
    profileQueryMs = PROFILE_QUERY_MS,
    spawn = nodeSpawn,
    env = process.env,
    now = () => Date.now(),
    makeTemp = mkdtemp,
    removeTemp = rm,
    discoverOpencode = discoverOpencodeModels,
    discoverCline = discoverAccountModels,
    getLlm = () => { try { return ctx.get?.('llm'); } catch { return undefined; } },
  } = {}) {
    super(ctx, 'externalAgents');
    this.root = root;
    this.timeoutMs = timeoutMs;
    this.probe = probe;
    this.hash = hash;
    this.opencodeCommand = opencodeCommand;
    this.profileQueryMs = profileQueryMs;
    this.spawn = spawn;
    this.env = env;
    this.now = now;
    this.makeTemp = makeTemp;
    this.removeTemp = removeTemp;
    this.discoverOpencode = discoverOpencode;
    this.discoverCline = discoverCline;
    this.getLlm = getLlm;
    this.sourceCacheMs = sourceCacheMs;
    this.profileCacheMs = profileCacheMs;
    this.last = null;
    this.refreshing = false;
    /** @type {Map<string, { at: number, value: object }>} */
    this.sourceCache = new Map();
    this.sourcesEpoch = 0;
    /** @type {Map<string, { promise: Promise<object>, controller: AbortController, waiters: number, freshProfile: boolean }>} */
    this.sourceRuns = new Map();
    this.profileCache = null;
    /** @type {{ promise: Promise<object>, controller: AbortController, waiters: number } | null} */
    this.profileRun = null;
  }

  catalog() {
    const install = loadCline({ root: this.root });
    const cline = !install
      ? entry('cline', false, 'not_installed', 'Instala Cline CLI para conectar su agente por ACP.')
      : this.last?.command === install.command
        ? { ...entry('cline', true, this.last.state, this.last.note), version: install.version, ...(this.last.blocked ? { blocked: true } : {}), ...(this.last.hashOk === undefined ? {} : { hashOk: this.last.hashOk }) }
        : { ...entry('cline', true, 'needs_setup', 'Instalado; comprueba la conexión ACP y configura Cline con su propio inicio de sesión.'), version: install.version };
    return { entries: [cline, entry('zed', false, 'unsupported', 'Zed ejecuta agentes ACP externos. No encontramos una API pública documentada para conectar sus modelos alojados a CLDESH.')] };
  }

  /** Inventario sin ejecutar agentes; `verifyHash` lee el binario de Cline (con caché). */
  inventory({ verifyHash = false, signal } = {}) {
    return inspectInventory({ root: this.root, env: this.env, opencodeCommand: this.opencodeCommand, verifyHash, hash: this.hash, last: this.last, signal });
  }

  /**
   * Provider → verified model identifiers. `null` marks a provider the profile can configure but
   * has not registered, and `unreadable` keeps the ones whose list failed: neither is reported as
   * a missing model. Reading that list is the only thing that can turn into an error.
   */
  async profileCatalog(signal) {
    const missing = sourceFailure('PROFILE_CATALOG_UNAVAILABLE', 'No se pudo leer la lista de proveedores del perfil.');
    const llm = this.getLlm();
    if (!llm || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') throw missing;
    const bounded = (call, code, message) => boundedQuery(call, { signal, timeoutMs: this.profileQueryMs, failure: () => sourceFailure(code, message) });
    let providers;
    try { providers = await bounded(() => llm.listProviders(), 'PROFILE_QUERY_TIMEOUT', 'El catálogo de proveedores del perfil no respondió a tiempo.'); }
    catch (error) {
      if (signal?.aborted) throw sourceFailure('ABORTED', 'Consulta cancelada.');
      throw error?.code ? error : missing;
    }
    const catalog = new Map();
    const unreadable = new Set();
    const listed = (Array.isArray(providers) ? providers : [])
      .filter((provider) => typeof provider?.id === 'string' && provider.id.length > 0)
      .slice(0, MAX_PROFILE_PROVIDERS);
    // A bounded pool: a cancelled request stops taking providers instead of draining all of them,
    // and each read keeps its own deadline. The map keeps the provider order of the list.
    signal?.throwIfAborted();
    const lists = await mapLimit(listed, PROFILE_CONCURRENCY, async (provider) => {
      try { return { models: await bounded(() => llm.listModels(provider.id), 'PROFILE_QUERY_TIMEOUT', 'El catálogo del perfil no respondió a tiempo.') }; }
      catch (error) {
        if (error?.code === 'ABORTED' || error?.name === 'AbortError' || signal?.aborted) throw error;
        return { failed: true };
      }
    }, signal);
    listed.forEach((provider, index) => {
      if (lists[index].failed) { unreadable.add(provider.id); return; }
      const ids = new Set();
      const { models } = lists[index];
      for (const model of Array.isArray(models) ? models.slice(0, MAX_PROFILE_MODELS) : []) if (typeof model?.id === 'string' && model.id) ids.add(model.id);
      catalog.set(provider.id, ids);
    });
    // The directory includes providers without a registered route, so a name the profile knows
    // is never reported as a provider that does not exist.
    if (typeof llm.listConfigurableProviders === 'function') {
      let directory = [];
      try { directory = await bounded(() => llm.listConfigurableProviders(), 'PROFILE_QUERY_TIMEOUT', 'El catálogo del perfil no respondió a tiempo.'); }
      catch (error) {
        if (error?.code === 'ABORTED' || error?.name === 'AbortError' || signal?.aborted) throw error;
        directory = [];
      }
      for (const item of Array.isArray(directory) ? directory.slice(0, MAX_PROFILE_PROVIDERS) : []) {
        const id = item?.provider;
        if (typeof id === 'string' && id.length > 0 && !catalog.has(id) && !unreadable.has(id)) catalog.set(id, null);
      }
    }
    return { catalog, unreadable };
  }

  /**
   * Explicit catalog read for one source. It sends no prompt, reads no credential file, and
   * returns names only: a match means the profile lists that exact pair, nothing about access.
   */
  /**
   * Second pass for the providers a source actually names: one that failed `listModels` may still
   * resolve through `discoverModels`, the same call the panel makes to refresh a route. It runs
   * after the source is read, so a hung or cancelled profile still stops before any CLI starts.
   * Every failure stays `unreadable`: nothing here turns into "this model is missing".
   */
  async verifyUnreadable(profile, interested, signal) {
    const llm = this.getLlm();
    if (!llm || typeof llm.discoverModels !== 'function') return profile;
    const pending = [...(profile?.unreadable ?? [])].filter((id) => interested.has(id));
    if (pending.length === 0) return profile;
    const catalog = new Map(profile.catalog);
    const unreadable = new Set(profile.unreadable);
    let found;
    try {
      found = await mapLimit(pending, PROFILE_CONCURRENCY, async (id) => {
        try {
          // El namespace es el id de la fila: se prueba el de esta versión y, si no existe, el histórico.
          let lastError;
          for (const namespace of PROVIDER_SETTINGS_NAMESPACES) {
            try {
              return await boundedQuery(() => llm.discoverModels(namespace, { provider: id }), {
                signal, timeoutMs: this.profileQueryMs, failure: () => sourceFailure('PROFILE_QUERY_TIMEOUT', 'El catálogo del perfil no respondió a tiempo.'),
              });
            } catch (error) {
              lastError = error;
              if (error?.code === 'ABORTED' || signal?.aborted) throw error;
            }
          }
          throw lastError;
        } catch (error) {
          if (error?.code === 'ABORTED' || signal?.aborted) throw sourceFailure('ABORTED', 'Consulta cancelada.');
          return undefined;
        }
      }, signal);
    } catch (error) { throw signal?.aborted ? sourceFailure('ABORTED', 'Consulta cancelada.') : error; }
    pending.forEach((id, index) => {
      const ids = new Set();
      const models = found[index];
      for (const model of Array.isArray(models) ? models.slice(0, MAX_PROFILE_MODELS) : []) if (typeof model?.id === 'string' && model.id) ids.add(model.id);
      if (ids.size === 0) return;
      catalog.set(id, ids);
      unreadable.delete(id);
    });
    return { catalog, unreadable };
  }

  hasFreshProfileCache() {
    return Boolean(this.profileCache && this.now() - this.profileCache.at < this.profileCacheMs);
  }

  /** Comparte las lecturas en vuelo y, salvo que se pida fresh, reutiliza el resultado reciente. */
  async cachedProfileCatalog(signal, fresh = false) {
    if (signal?.aborted) throw sourceFailure('ABORTED', 'Consulta cancelada.');
    if (!fresh && this.hasFreshProfileCache()) return this.profileCache.value;
    let run = this.profileRun;
    if (!run) {
      const controller = new AbortController();
      const created = { controller, waiters: 0, promise: undefined };
      const epoch = this.sourcesEpoch;
      created.promise = this.profileCatalog(controller.signal)
        .then((value) => {
          if (epoch === this.sourcesEpoch && !controller.signal.aborted) this.profileCache = { at: this.now(), value };
          return value;
        })
        .finally(() => { if (this.profileRun === created) this.profileRun = undefined; });
      created.promise.catch(() => {});
      this.profileRun = created;
      run = created;
    }
    return waitShared(run, signal, () => sourceFailure('ABORTED', 'Consulta cancelada.'));
  }

  /** Olvida los catálogos guardados (p. ej., después de configurar un proveedor). */
  invalidateSources() {
    this.sourcesEpoch += 1;
    this.sourceCache.clear();
    this.sourceRuns.clear();
    this.profileCache = null;
    this.profileRun = null;
  }

  /**
   * Catálogo de una fuente con caché por (fuente, conexión). Un resultado de menos de
   * `sourceCacheMs` se devuelve sin lanzar el CLI (`cached: true`, con su `observedAt` original), y
   * dos pedidos simultáneos comparten una sola ejecución. Los errores nunca se guardan; `fresh: true`
   * salta ambos valores guardados y puede compartir una lectura en curso si esta lee el perfil en vivo.
   * Si todos los que esperan cancelan, la ejecución se cancela.
   */
  async sourcesModels({ source, connection, signal, fresh = false } = {}) {
    assertSource(source);
    const selected = assertConnection(source, connection);
    if (signal?.aborted) throw sourceFailure('ABORTED', 'Consulta cancelada.');
    const key = `${source}:${selected ?? ''}`;
    const hit = this.sourceCache.get(key);
    if (!fresh && hit && this.now() - hit.at < this.sourceCacheMs) return { ...hit.value, cached: true };
    // Un pedido fresh puede compartir una lectura en vivo, salvo si esta usó el perfil guardado.
    let run = this.sourceRuns.get(key);
    if (!run || (fresh && !run.freshProfile)) {
      const controller = new AbortController();
      const epoch = this.sourcesEpoch;
      const created = { controller, waiters: 0, promise: undefined, freshProfile: fresh || !this.hasFreshProfileCache() };
      created.promise = this.readSource({ source, selected, signal: controller.signal, fresh: created.freshProfile })
        .then((value) => {
          if (epoch === this.sourcesEpoch && this.sourceRuns.get(key) === created && !controller.signal.aborted) {
            this.sourceCache.set(key, { at: this.now(), value });
          }
          return value;
        })
        .finally(() => { if (this.sourceRuns.get(key) === created) this.sourceRuns.delete(key); });
      created.promise.catch(() => {});
      this.sourceRuns.set(key, created);
      run = created;
    }
    return waitShared(run, signal, () => sourceFailure('ABORTED', 'Consulta cancelada.'));
  }

  async readSource({ source, selected, signal, fresh }) {
    const profile = await this.cachedProfileCatalog(signal, fresh);
    signal?.throwIfAborted();
    if (source === 'cline') {
      const discovered = await this.discoverCline({
        root: this.root,
        provider: selected,
        signal,
        timeoutMs: this.timeoutMs,
        hash: this.hash,
        spawn: this.spawn,
        env: this.env,
      });
      const models = mapSourceModels({ source, entries: discovered?.models, ...profile });
      return {
        source,
        connection: selected,
        observedAt: new Date(this.now()).toISOString(),
        models,
        summary: summarizeSourceModels(models),
        note: 'Catálogo de la conexión elegida en Cline, leído por ACP. No prueba conexión, sesión ni cuota.',
      };
    }
    const command = this.opencodeCommand || resolveOpencodeCommand({ env: this.env });
    if (!command) throw sourceFailure('NOT_INSTALLED', 'No encontramos el CLI de OpenCode en este equipo.');
    const discovered = await this.discoverOpencode({
      command,
      env: probeEnv(this.env),
      signal,
      timeoutMs: this.timeoutMs,
      spawn: this.spawn,
      makeTemp: this.makeTemp,
      removeTemp: this.removeTemp,
    });
    const interested = new Set();
    for (const entry of Array.isArray(discovered?.models) ? discovered.models : []) {
      const pair = splitSourceId(entry?.id);
      if (pair) interested.add(pair.provider);
    }
    const verified = await this.verifyUnreadable(profile, interested, signal);
    signal?.throwIfAborted();
    const notes = ['Catálogo del CLI de OpenCode (models --standalone). Solo identifica nombres: no prueba conexión, sesión ni cuota. El CLI puede escribir su propia caché o sus registros al enumerar.'];
    if (discovered?.unrecognized > 0) notes.push(`Se ignoraron ${discovered.unrecognized} líneas no reconocidas.`);
    if (discovered?.duplicates > 0) notes.push(`Se informaron ${discovered.duplicates} identificadores repetidos una sola vez.`);
    const models = mapSourceModels({ source, entries: discovered?.models, ...verified });
    return {
      source,
      observedAt: new Date(this.now()).toISOString(),
      models,
      summary: summarizeSourceModels(models),
      note: notes.join(' '),
    };
  }

  async refresh({ signal } = {}) {
    if (this.refreshing) throw sourceFailure('REFRESH_BUSY', 'Ya hay una comprobación de Cline en curso; espera a que termine.');
    this.refreshing = true;
    try {
      const install = loadCline({ root: this.root });
      if (!install) { this.last = null; return this.catalog(); }
      let actualHash;
      try { actualHash = await this.hash(install.command, signal); }
      catch (error) {
        if (signal?.aborted) throw error;
        this.last = { command: install.command, state: 'unavailable', hashOk: false, note: 'No se pudo verificar la integridad del binario de Cline.' };
        return this.catalog();
      }
      if (signal?.aborted) throw signal.reason ?? new Error('aborted');
      if (actualHash !== PIN.binarySha256) {
        this.last = { command: install.command, state: 'unavailable', hashOk: false, note: 'La integridad del binario de Cline no coincide con la versión fijada.' };
        return this.catalog();
      }
      let result;
      try { result = await this.probe({ command: install.command, signal, timeoutMs: this.timeoutMs, env: this.env, spawn: this.spawn, makeTemp: this.makeTemp, removeTemp: this.removeTemp }); }
      catch (error) {
        if (signal?.aborted || error?.code === 'ACP_PROBE_TEARDOWN') throw error;
        result = { state: 'unavailable' };
      }
      // A successful session/new proves the protocol only. Cline can create a session before
      // authentication; claiming an executable model here would be misleading.
      const state = result?.state === 'ready' || result?.state === 'needs_setup' ? 'needs_setup' : 'unavailable';
      const note = result?.state === 'ready'
        ? 'Conexión ACP comprobada. Configura la autenticación y el modelo en Cline CLI; CLDESH no ha verificado un modelo utilizable.'
        : state === 'needs_setup'
          ? 'Cline requiere configurar su propia autenticación o proveedor antes de usar ACP.'
          : UNAVAILABLE_NOTES[result?.reason] ?? UNAVAILABLE_NOTES.default;
      this.last = { command: install.command, state, note, hashOk: true, ...(result?.reason === 'spawn_blocked' ? { blocked: true } : {}) };
      return this.catalog();
    } finally { this.refreshing = false; }
  }
}

export function apply(ctx, config = {}) {
  return new ExternalAgents(ctx, config);
}
