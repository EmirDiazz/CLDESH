// Cline's official ACP executable is an optional local install. Discovery never sends a prompt,
// selects a model, or exposes the CLI's credentials to DSH.
import { spawn as nodeSpawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, existsSync, createReadStream } from 'node:fs';
import { mkdtemp, rm, stat as fsStat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Service } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import { discoverAccountModels } from './account-catalog.js';
import { killTree, stopChild, parseJsonLine, spawnProblem, waitForClose } from './child-io.js';
import { checkDevinAuth, extractDevinLoginUrl } from './devin-login.js';
import { AGENT_AUTH_TIMEOUT_MS, checkKiroAuth, parseKiroDeviceOutput, spawnAgentPty } from './agent-login.js';
import {
  assertConnection,
  assertSource,
  discoverOpencodeModels,
  mapSourceModels,
  resolveDevinCommand,
  resolveKiroCommand,
  resolveOpencodeCommand,
  sourceFailure,
  formatTable,
  splitSourceId,
  summarizeSourceModels,
} from './sources.js';

export const name = 'dsh-external-agents';
export const DEFAULT_ROOT = fileURLToPath(new URL('../../vendor/cline/', import.meta.url));
export const PIN = JSON.parse(readFileSync(new URL('../cline.json', import.meta.url), 'utf8'));
const ZED_URL = 'https://zed.dev/docs/ai/external-agents';
const KIRO_DOCS_URL = 'https://kiro.dev/docs/cli/acp/';
const DEVIN_DOCS_URL = 'https://docs.devin.ai/cli/reference/commands';
const MAX_OUTPUT = 128 * 1024;
// Namespace de ajustes del adaptador de modelos: el mismo que usa el panel de Proveedores para
// descubrir modelos de una ruta ya configurada.
export // En 0.2.x el namespace de ajustes es el id de la fila (`llm-pi-ai-local`); con el viejo, `discoverModels`
// lanza NO_DISCOVERY y la ruta queda como «no se pudo leer».
// Se prueban los dos, en orden: el paquete sigue sirviendo al perfil 0.1.x.
const PROVIDER_SETTINGS_NAMESPACES = Object.freeze(['llm-pi-ai-local', 'llm-pi-ai']);
const MAX_PROFILE_PROVIDERS = 400;
const MAX_PROFILE_MODELS = 5000;
const PROFILE_QUERY_MS = 5_000;

const MAX_TIMEOUT_MS = 20_000;
// KIRO_API_KEY entra solo para el CLI propio de Kiro: es uno de sus dos métodos de acceso
// documentados y el sondeo no debe decir «falta configurar» a quien ya lo tiene. Nunca sale de aquí.
const ENV_ALLOW = ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH', 'KIRO_API_KEY'];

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
  kiroCommand: z.string().default(''),
  devinCommand: z.string().default(''),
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

const AGENT_LABELS = Object.freeze({ cline: 'Cline', kiro: 'Kiro', devin: 'Devin', zed: 'Zed' });

function entry(id, installed, state, note) {
  return {
    id,
    installed,
    state,
    label: AGENT_LABELS[id] ?? id,
    note,
    docsUrl: id === 'cline' ? PIN.docsUrl : id === 'kiro' ? KIRO_DOCS_URL : id === 'devin' ? DEVIN_DOCS_URL : ZED_URL,
    models: [],
  };
}

/** Añade a la fila los modelos que el agente anunció en su `session/new` (si los hay). */
function withModels(base, last) {
  return last?.models ? { ...base, models: last.models, ...(last.currentModel ? { currentModel: last.currentModel } : {}) } : base;
}

/** Fila de Kiro en catálogo e inventario: sin API HTTP pública, solo CLI por ACP y con su sesión. */
export function kiroStatus(command) {
  return command
    ? entry('kiro', true, 'needs_setup', 'Instalado; pulsa «Conectar Kiro» en Agentes externos (o ejecuta «kiro-cli login» en una terminal, o define KIRO_API_KEY en planes pagos) para conectar su agente por ACP.')
    : entry('kiro', false, 'not_installed', 'Instala Kiro CLI con scripts/install-kiro.ps1 para conectar su agente por ACP.');
}

/** Fila de Devin: API REST propia, pero CLDESH usa su CLI por ACP con sesión propia. */
export function devinStatus(command) {
  return command
    ? entry('devin', true, 'needs_setup', 'Instalado; inicia sesión con «devin auth login» (o WINDSURF_API_KEY) para conectar su agente por ACP («devin acp»).')
    : entry('devin', false, 'not_installed', 'Instala Devin CLI con scripts/install-devin.ps1 para conectar su agente por ACP.');
}

const DEVIN_AUTH_ENV_KEYS = Object.freeze(['WINDSURF_API_KEY']);
const DEVIN_READY_NOTE = 'Conexión ACP comprobada y sesión de Devin iniciada. No se envió ningún prompt: no se ha verificado un modelo utilizable.';
const devinEnvKeyPresent = (env) => typeof env?.WINDSURF_API_KEY === 'string' && env.WINDSURF_API_KEY.trim() !== '';
/** La sesión de Devin está lista si el CLI la confirma o si la identidad viene de WINDSURF_API_KEY. */
export function devinSessionReady(auth, env = process.env) {
  return auth?.connected === true || devinEnvKeyPresent(env);
}

/** La sesión de Kiro está lista si `kiro-cli whoami` la confirma o si viene de KIRO_API_KEY. */
export function kiroSessionReady(auth, env = process.env) {
  return auth?.connected === true || (typeof env?.KIRO_API_KEY === 'string' && env.KIRO_API_KEY.trim() !== '');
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

/**
 * Modelos que el agente anuncia en `session/new`. Devin no usa `models.availableModels`: los trae en
 * `configOptions`, en la opción de categoría `model` (con `currentValue` y `options[].value`). Solo
 * se devuelven identificadores y nombres; nada de la salida cruda ni del resto de la sesión.
 */
export function acpModelChoices(result) {
  const options = Array.isArray(result?.configOptions) ? result.configOptions : [];
  const model = options.find((option) => option && typeof option.id === 'string'
    && (option.category === 'model' || option.id === 'model') && Array.isArray(option.options));
  if (!model) return undefined;
  const models = model.options.filter((option) => typeof option?.value === 'string' && option.value && option.value.length <= 160)
    .slice(0, 100)
    .map((option) => ({ id: option.value, name: typeof option.name === 'string' && option.name.trim() ? option.name.trim().slice(0, 100) : option.value }));
  if (!models.length) return undefined;
  const current = typeof model.currentValue === 'string' && models.some((item) => item.id === model.currentValue) ? model.currentValue : undefined;
  return { models, ...(current ? { currentModel: current } : {}) };
}

/** Explicitly omit API keys and harness credentials from the discovery child. */
export function probeEnv(base = process.env, extraKeys = []) {
  const env = { NO_COLOR: '1' };
  for (const key of ENV_ALLOW) if (typeof base[key] === 'string') env[key] = base[key];
  for (const key of extraKeys) if (typeof base[key] === 'string') env[key] = base[key];
  return env;
}

/**
 * One explicit ACP handshake. Only initialize and session/new are sent; no prompt, model change,
 * credential, or permission approval can leave this process. Child output is parsed and discarded.
 */
export async function probeAcp({ command, args = ['--acp'], probePrefix = 'dsh-cline-probe-', signal, timeoutMs = 12_000, disposeMs = 2_000, spawn = nodeSpawn, env = process.env, extraEnvKeys = [], makeTemp = mkdtemp, removeTemp = rm } = {}) {
  if (signal?.aborted) throw signal.reason ?? new Error('aborted');
  const cwd = await makeTemp(join(tmpdir(), probePrefix));
  // The same validated directory is used for the child and recursive cleanup.
  if (dirname(resolve(cwd)) !== resolve(tmpdir()) || !basename(cwd).startsWith(probePrefix)) {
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
        child = spawn(command, args, {
          cwd, windowsHide: true, shell: false,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: probeEnv(env, extraEnvKeys),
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
            if (typeof message.result?.sessionId === 'string') finish({ state: 'ready', ...(acpModelChoices(message.result) ?? {}) });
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
export async function inspectInventory({ root = DEFAULT_ROOT, env = process.env, opencodeCommand = '', kiroCommand = '', devinCommand = '', verifyHash = false, hash = cachedSha256File, last = null, signal } = {}) {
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
  const kiro = kiroCommand || resolveKiroCommand({ env });
  rows.push(kiro
    ? { id: 'kiro', label: 'Kiro', installed: true, hash: 'unpinned', state: 'needs_setup', blocked: false, note: 'Encontrado; su agente responde por ACP y pide su propia sesión («kiro-cli login» o KIRO_API_KEY).' }
    : { id: 'kiro', label: 'Kiro', installed: false, hash: 'n/a', state: 'not_installed', blocked: false, note: 'No se encontró el CLI (DSH_KIRO_BIN, %LOCALAPPDATA%\\Kiro-Cli o PATH). Instálalo con scripts/install-kiro.ps1.' });
  const devin = devinCommand || resolveDevinCommand({ env });
  rows.push(devin
    ? { id: 'devin', label: 'Devin', installed: true, hash: 'unpinned', state: 'needs_setup', blocked: false, note: 'Encontrado; su agente responde por ACP («devin acp») y pide su propia sesión («devin auth login» o WINDSURF_API_KEY).' }
    : { id: 'devin', label: 'Devin', installed: false, hash: 'n/a', state: 'not_installed', blocked: false, note: 'No se encontró el CLI (DSH_DEVIN_BIN, %LOCALAPPDATA%\\devin\\cli\\bin o PATH). Instálalo con scripts/install-devin.ps1.' });
  rows.push({ id: 'zed', label: 'Zed', installed: false, hash: 'n/a', state: 'unsupported', blocked: false, note: 'Sin API pública documentada para conectar sus modelos alojados.' });
  return { rows };
}

const HASH_LABELS = Object.freeze({ ok: 'ok', mismatch: 'NO coincide', unreadable: 'ilegible', unchecked: 'sin verificar', unpinned: 'no fijado', 'n/a': '—' });

/** Tabla legible del inventario. */
export function formatInventory({ rows }) {
  return formatTable(['Agente', 'Instalado', 'Versión', 'Hash', 'Estado', 'Nota'], rows.map((row) => [
    row.label, row.installed ? 'sí' : 'no', row.version ?? '—', HASH_LABELS[row.hash] ?? row.hash, INVENTORY_STATES[row.state] ?? row.state, row.note,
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
    kiroCommand = '',
    devinCommand = '',
    profileQueryMs = PROFILE_QUERY_MS,
    spawn = nodeSpawn,
    env = process.env,
    now = () => Date.now(),
    makeTemp = mkdtemp,
    removeTemp = rm,
    discoverOpencode = discoverOpencodeModels,
    discoverCline = discoverAccountModels,
    devinAuth = checkDevinAuth,
    kiroAuth = checkKiroAuth,
    spawnPty = spawnAgentPty,
    getLlm = () => { try { return ctx.get?.('llm'); } catch { return undefined; } },
  } = {}) {
    super(ctx, 'externalAgents');
    this.root = root;
    this.timeoutMs = timeoutMs;
    this.probe = probe;
    this.hash = hash;
    this.opencodeCommand = opencodeCommand;
    this.kiroCommand = kiroCommand;
    this.devinCommand = devinCommand;
    this.profileQueryMs = profileQueryMs;
    this.spawn = spawn;
    this.env = env;
    this.now = now;
    this.makeTemp = makeTemp;
    this.removeTemp = removeTemp;
    this.discoverOpencode = discoverOpencode;
    this.discoverCline = discoverCline;
    this.devinAuth = devinAuth;
    this.kiroAuth = kiroAuth;
    this.spawnPty = spawnPty;
    this.agentLogin = null;
    this.getLlm = getLlm;
    this.sourceCacheMs = sourceCacheMs;
    this.profileCacheMs = profileCacheMs;
    this.last = null;
    this.lastKiro = null;
    this.lastDevin = null;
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
        ? withModels({ ...entry('cline', true, this.last.state, this.last.note), version: install.version, ...(this.last.blocked ? { blocked: true } : {}), ...(this.last.hashOk === undefined ? {} : { hashOk: this.last.hashOk }) }, this.last)
        : { ...entry('cline', true, 'needs_setup', 'Instalado; comprueba la conexión ACP y configura Cline con su propio inicio de sesión.'), version: install.version };
    const kiroCmd = this.kiroCommand || resolveKiroCommand({ env: this.env });
    const kiro = this.lastKiro?.command === kiroCmd && kiroCmd
      ? withModels({ ...entry('kiro', true, this.lastKiro.state, this.lastKiro.note), ...(this.lastKiro.blocked ? { blocked: true } : {}) }, this.lastKiro)
      : kiroStatus(kiroCmd);
    const devinCmd = this.devinCommand || resolveDevinCommand({ env: this.env });
    const devin = this.lastDevin?.command === devinCmd && devinCmd
      ? withModels({ ...entry('devin', true, this.lastDevin.state, this.lastDevin.note), ...(this.lastDevin.blocked ? { blocked: true } : {}) }, this.lastDevin)
      : devinStatus(devinCmd);
    return { entries: [cline, kiro, devin, entry('zed', false, 'unsupported', 'Zed ejecuta agentes ACP externos. No encontramos una API pública documentada para conectar sus modelos alojados a CLDESH.')] };
  }

  /** Inventario sin ejecutar agentes; `verifyHash` lee el binario de Cline (con caché). */
  inventory({ verifyHash = false, signal } = {}) {
    return inspectInventory({ root: this.root, env: this.env, opencodeCommand: this.opencodeCommand, kiroCommand: this.kiroCommand, devinCommand: this.devinCommand, verifyHash, hash: this.hash, last: this.last, signal });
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

  /** Vista pública del inicio de sesión de un agente externo: fase, URL oficial, código y texto fijo. */
  publicAgentLogin(login) {
    if (!login) return null;
    const view = { id: login.agent, flowId: login.flowId, phase: login.phase };
    if (login.authUrl) view.authUrl = login.authUrl;
    if (login.deviceCode) view.deviceCode = login.deviceCode;
    if (login.message) view.message = login.message;
    return view;
  }

  /** Detiene el proceso del inicio de sesión en curso; la fase terminal la fija quien llama. */
  stopAgentLoginProcess(login) {
    if (!login) return;
    if (login.timer) clearTimeout(login.timer);
    login.timer = null;
    if (login.stop) { try { login.stop(); } catch { /* ya terminó */ } login.stop = null; }
    if (login.child && !login.closed) {
      try { login.child.stdin?.end?.(); } catch { /* ignore */ }
      void killTree(login.child).catch(() => {});
    }
  }

  /** Comprobación de sesión acotada; nunca agrega ni devuelve la salida cruda del CLI. */
  async probeAgentSession(check, { command, env = [] }) {
    try {
      return await check({ command, env: probeEnv(this.env, env), spawn: this.spawn, timeoutMs: this.timeoutMs }) ?? { connected: false, state: 'unknown' };
    } catch {
      return { connected: false, state: 'unknown' };
    }
  }

  /**
   * Inicia la sesión de un agente externo desde el panel. Devin usa su TUI de token manual sobre una
   * PTY real (por una tubería imprime la URL pero ignora el código); Kiro usa su código de
   * dispositivo, que se confirma en la página oficial. El CLI oficial guarda su credencial:
   * CLDESH no la guarda ni devuelve la salida cruda del proceso.
   */
  async startAgentLogin(agent) {
    if (agent !== 'devin' && agent !== 'kiro') throw sourceFailure('AGENT_REQUIRED', 'Agente externo no válido para iniciar sesión.');
    this.cancelAgentLogin();
    const login = {
      agent, flowId: randomUUID(), phase: 'starting',
      authUrl: undefined, deviceCode: undefined, message: '', output: '',
      child: null, closed: false, timer: null, stop: null, write: null,
    };
    this.agentLogin = login;
    if (agent === 'devin') await this.startDevinLogin(login);
    else await this.startKiroLogin(login);
    return this.publicAgentLogin(this.agentLogin);
  }

  /** Devin: `devin auth login --force-manual-token-flow` en una PTY; la URL se captura y el código va a la consola. */
  async startDevinLogin(login) {
    const command = this.devinCommand || resolveDevinCommand({ env: this.env });
    if (!command) throw sourceFailure('NOT_INSTALLED', 'No se encontró Devin CLI; instálalo con scripts/install-devin.ps1.');
    const auth = await this.probeAgentSession(this.devinAuth, { command, env: DEVIN_AUTH_ENV_KEYS });
    if (this.agentLogin !== login) return;
    if (devinSessionReady(auth, this.env)) {
      login.phase = 'authenticated';
      login.message = 'La sesión de Devin ya está iniciada.';
      this.lastDevin = { command, state: 'ready', note: DEVIN_READY_NOTE };
      return;
    }
    let pty;
    try {
      pty = this.spawnPty({ command, args: ['auth', 'login', '--force-manual-token-flow'], cwd: tmpdir(), env: probeEnv(this.env, DEVIN_AUTH_ENV_KEYS) });
    } catch (error) {
      login.phase = 'failed';
      login.message = error?.code === 'NO_PTY'
        ? 'No se pudo abrir la terminal del inicio de sesión: falta el módulo node-pty en este perfil.'
        : spawnProblem(error).blocked
          ? 'El sistema no dejó iniciar Devin CLI (EPERM): un sandbox o los permisos de Windows bloquean procesos hijo.'
          : 'No se pudo iniciar Devin CLI. Revisa la instalación con scripts/install-devin.ps1.';
      return;
    }
    login.write = (text) => pty.write(text);
    login.stop = () => pty.kill();
    pty.onData((chunk) => {
      if (this.agentLogin !== login || !chunk) return;
      if (login.output.length < MAX_OUTPUT) login.output += String(chunk);
      if (!login.authUrl) {
        const url = extractDevinLoginUrl(login.output);
        if (url) { login.authUrl = url; if (login.phase === 'starting') login.phase = 'waiting_input'; }
      }
    });
    login.timer = setTimeout(() => {
      if (this.agentLogin !== login || ['authenticated', 'failed', 'cancelled'].includes(login.phase)) return;
      login.phase = 'failed';
      login.message = 'El inicio de sesión de Devin caducó; vuelve a intentarlo.';
      try { pty.kill(); } catch { /* ignore */ }
    }, AGENT_AUTH_TIMEOUT_MS);
    login.timer.unref?.();
    pty.onExit((code) => {
      login.closed = true;
      void (async () => {
        if (this.agentLogin !== login || ['authenticated', 'failed', 'cancelled'].includes(login.phase)) return;
        clearTimeout(login.timer);
        login.timer = null;
        login.phase = 'verifying';
        login.message = '';
        const check = await this.probeAgentSession(this.devinAuth, { command, env: DEVIN_AUTH_ENV_KEYS });
        if (this.agentLogin !== login) return;
        if (devinSessionReady(check, this.env)) {
          login.phase = 'authenticated';
          login.message = 'Sesión de Devin iniciada.';
          this.lastDevin = { command, state: 'ready', note: DEVIN_READY_NOTE };
        } else {
          login.phase = 'failed';
          login.message = code === 0
            ? 'Devin terminó sin confirmar la sesión. Vuelve a intentarlo.'
            : 'No se pudo iniciar sesión en Devin. Revisa el código e inténtalo de nuevo.';
        }
      })();
    });
    await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  }

  /** Kiro: `kiro-cli login --use-device-flow --license free` imprime código y URL y queda sondeando. */
  async startKiroLogin(login) {
    const command = this.kiroCommand || resolveKiroCommand({ env: this.env });
    if (!command) throw sourceFailure('NOT_INSTALLED', 'No se encontró Kiro CLI; instálalo con scripts/install-kiro.ps1.');
    const auth = await this.probeAgentSession(this.kiroAuth, { command, env: ['KIRO_API_KEY'] });
    if (this.agentLogin !== login) return;
    if (kiroSessionReady(auth, this.env)) {
      login.phase = 'authenticated';
      login.message = 'La sesión de Kiro ya está iniciada.';
      return;
    }
    let child;
    try {
      child = this.spawn(command, ['login', '--use-device-flow', '--license', 'free'], {
        cwd: tmpdir(), windowsHide: true, shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: probeEnv(this.env, ['KIRO_API_KEY']),
      });
    } catch (error) {
      login.phase = 'failed';
      login.message = spawnProblem(error).blocked
        ? 'El sistema no dejó iniciar Kiro CLI (EPERM): un sandbox o los permisos de Windows bloquean procesos hijo.'
        : 'No se pudo iniciar Kiro CLI. Revisa la instalación con scripts/install-kiro.ps1.';
      return;
    }
    login.child = child;
    const absorb = (chunk) => {
      if (this.agentLogin !== login || !chunk) return;
      if (login.output.length < MAX_OUTPUT) login.output += String(chunk);
      const parsed = parseKiroDeviceOutput(login.output);
      if (!login.authUrl && parsed.url) login.authUrl = parsed.url;
      if (!login.deviceCode && parsed.code) login.deviceCode = parsed.code;
      if (login.authUrl && login.deviceCode && login.phase === 'starting') login.phase = 'waiting_device';
    };
    child.stdout?.on('data', absorb);
    child.stderr?.on('data', absorb);
    child.stdin?.on('error', () => {});
    login.stop = () => { try { child.kill(); } catch { /* ignore */ } };
    login.timer = setTimeout(() => {
      if (this.agentLogin !== login || ['authenticated', 'failed', 'cancelled'].includes(login.phase)) return;
      login.phase = 'failed';
      login.message = 'El inicio de sesión de Kiro caducó; vuelve a intentarlo.';
      try { killTree(child); } catch { /* ignore */ }
    }, AGENT_AUTH_TIMEOUT_MS);
    login.timer.unref?.();
    child.on('error', () => {
      if (this.agentLogin !== login || ['authenticated', 'failed', 'cancelled'].includes(login.phase)) return;
      clearTimeout(login.timer);
      login.timer = null;
      login.phase = 'failed';
      login.message = 'No se pudo iniciar Kiro CLI.';
    });
    child.on('close', (code) => {
      login.closed = true;
      void (async () => {
        if (this.agentLogin !== login || ['authenticated', 'failed', 'cancelled'].includes(login.phase)) return;
        clearTimeout(login.timer);
        login.timer = null;
        login.phase = 'verifying';
        login.message = '';
        const check = await this.probeAgentSession(this.kiroAuth, { command, env: ['KIRO_API_KEY'] });
        if (this.agentLogin !== login) return;
        if (check?.connected === true) {
          login.phase = 'authenticated';
          login.message = 'Sesión de Kiro iniciada.';
        } else {
          login.phase = 'failed';
          login.message = code === 0
            ? 'Kiro terminó sin confirmar la sesión. Vuelve a intentarlo.'
            : 'No se pudo iniciar sesión en Kiro. Vuelve a intentarlo.';
        }
      })();
    });
    await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  }

  agentLoginStatus() {
    return this.publicAgentLogin(this.agentLogin);
  }

  /** Reenvía el código al CLI (solo Devin espera uno); no se guarda, no se registra y no se devuelve. */
  submitAgentLogin(code) {
    const login = this.agentLogin;
    if (!login || ['authenticated', 'failed', 'cancelled'].includes(login.phase)) throw sourceFailure('NO_LOGIN', 'No hay un inicio de sesión de agente esperando un código. Pulsa «Conectar» primero.');
    if (login.phase !== 'waiting_input' || typeof login.write !== 'function') throw sourceFailure('NO_INPUT', 'Este inicio de sesión no espera un código: sigue las instrucciones de la página oficial.');
    const value = typeof code === 'string' ? code.trim() : '';
    if (!value || value.length > 4096 || /[\x00-\x1f\x7f]/u.test(value)) throw sourceFailure('INVALID_CODE', 'Pega el código que muestra la página de inicio de sesión.');
    try {
      login.write(`${value}\r`);
    } catch {
      throw sourceFailure('LOGIN_FAILED', 'No se pudo enviar el código al CLI de ' + login.agent + '.');
    }
    login.phase = 'verifying';
    login.message = '';
    return this.publicAgentLogin(login);
  }

  cancelAgentLogin() {
    const login = this.agentLogin;
    if (!login || ['authenticated', 'failed', 'cancelled'].includes(login.phase)) return { cancelled: false, flow: this.publicAgentLogin(login) };
    login.phase = 'cancelled';
    login.message = 'Inicio de sesión cancelado.';
    this.stopAgentLoginProcess(login);
    return { cancelled: true, flow: this.publicAgentLogin(login) };
  }

  async refresh({ signal } = {}) {
    if (this.refreshing) throw sourceFailure('REFRESH_BUSY', 'Ya hay una comprobación de agentes externos en curso; espera a que termine.');
    this.refreshing = true;
    try {
      const install = loadCline({ root: this.root });
      if (!install) this.last = null;
      else {
        let actualHash;
        let hashFailed = false;
        try { actualHash = await this.hash(install.command, signal); }
        catch (error) {
          if (signal?.aborted) throw error;
          hashFailed = true;
          this.last = { command: install.command, state: 'unavailable', hashOk: false, note: 'No se pudo verificar la integridad del binario de Cline.' };
        }
        if (!hashFailed) {
          if (signal?.aborted) throw signal.reason ?? new Error('aborted');
          if (actualHash !== PIN.binarySha256) {
            this.last = { command: install.command, state: 'unavailable', hashOk: false, note: 'La integridad del binario de Cline no coincide con la versión fijada.' };
          } else {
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
            this.last = { command: install.command, state, note, hashOk: true, ...(result?.reason === 'spawn_blocked' ? { blocked: true } : {}), ...(result?.models ? { models: result.models, ...(result.currentModel ? { currentModel: result.currentModel } : {}) } : {}) };
          }
        }
      }
      // Kiro: mismo sondeo ACP (initialize + session/new, sin prompts) con sus argumentos. A
      // diferencia de Cline, Kiro no crea la sesión sin autenticación, así que un `ready` sí
      // prueba sesión válida; un modelo utilizable sigue sin verificarse (no se gasta crédito).
      const kiroCmd = this.kiroCommand || resolveKiroCommand({ env: this.env });
      if (!kiroCmd) this.lastKiro = null;
      else {
        let result;
        try { result = await this.probe({ command: kiroCmd, args: ['acp'], probePrefix: 'dsh-kiro-probe-', signal, timeoutMs: this.timeoutMs, env: this.env, spawn: this.spawn, makeTemp: this.makeTemp, removeTemp: this.removeTemp }); }
        catch (error) {
          if (signal?.aborted || error?.code === 'ACP_PROBE_TEARDOWN') throw error;
          result = { state: 'unavailable' };
        }
        const state = result?.state === 'ready' ? 'ready' : result?.state === 'needs_setup' ? 'needs_setup' : 'unavailable';
        const note = result?.state === 'ready'
          ? 'Conexión ACP comprobada y sesión creada con tu sesión de Kiro. No se envió ningún prompt: el modelo disponible depende de tu plan.'
          : state === 'needs_setup'
            ? 'Kiro pide su propia sesión: pulsa «Conectar Kiro» en Agentes externos (o ejecuta «kiro-cli login» en una terminal o define KIRO_API_KEY en un plan pago) y vuelve a comprobar.'
            : result?.reason === 'spawn_blocked'
              ? 'El sistema no dejó iniciar Kiro CLI (EPERM): un sandbox o los permisos de Windows bloquean procesos hijo.'
              : 'La conexión ACP de Kiro no respondió como se esperaba; revisa la instalación con scripts/install-kiro.ps1.';
        this.lastKiro = { command: kiroCmd, state, note, ...(result?.reason === 'spawn_blocked' ? { blocked: true } : {}), ...(result?.models ? { models: result.models, ...(result.currentModel ? { currentModel: result.currentModel } : {}) } : {}) };
      }
      // Devin: su CLI habla ACP por stdio con `devin acp`. Como Cline, crea la sesión aunque no
      // haya login, así que un `ready` solo prueba el protocolo; la sesión y el modelo quedan pendientes.
      const devinCmd = this.devinCommand || resolveDevinCommand({ env: this.env });
      if (!devinCmd) this.lastDevin = null;
      else {
        let result;
        try {
          result = await this.probe({
            command: devinCmd,
            args: ['acp'],
            probePrefix: 'dsh-devin-probe-',
            signal,
            timeoutMs: this.timeoutMs,
            env: this.env,
            extraEnvKeys: ['WINDSURF_API_KEY'],
            spawn: this.spawn,
            makeTemp: this.makeTemp,
            removeTemp: this.removeTemp,
          });
        } catch (error) {
          if (signal?.aborted || error?.code === 'ACP_PROBE_TEARDOWN') throw error;
          result = { state: 'unavailable' };
        }
        let auth;
        try {
          auth = await this.devinAuth({ command: devinCmd, env: probeEnv(this.env, DEVIN_AUTH_ENV_KEYS), spawn: this.spawn, timeoutMs: this.timeoutMs, signal });
        } catch (error) {
          if (signal?.aborted) throw error;
          auth = { connected: false, state: 'unknown' };
        }
        if (signal?.aborted) throw signal.reason ?? new Error('aborted');
        const protocolOk = result?.state === 'ready' || result?.state === 'needs_setup';
        const state = protocolOk ? (devinSessionReady(auth, this.env) ? 'ready' : 'needs_setup') : 'unavailable';
        const note = state === 'ready'
          ? DEVIN_READY_NOTE
          : protocolOk
            ? 'Devin requiere iniciar sesión: pulsa «Conectar Devin» en Agentes externos, o ejecuta «devin auth login» en una terminal (o define WINDSURF_API_KEY).'
            : result?.reason === 'spawn_blocked'
              ? 'El sistema no dejó iniciar Devin CLI (EPERM): un sandbox o los permisos de Windows bloquean procesos hijo.'
              : 'La conexión ACP de Devin no respondió como se esperaba; revisa la instalación con scripts/install-devin.ps1.';
        this.lastDevin = { command: devinCmd, state, note, ...(result?.reason === 'spawn_blocked' ? { blocked: true } : {}), ...(result?.models ? { models: result.models, ...(result.currentModel ? { currentModel: result.currentModel } : {}) } : {}) };
      }
      return this.catalog();
    } finally { this.refreshing = false; }
  }
}

export function apply(ctx, config = {}) {
  return new ExternalAgents(ctx, config);
}
