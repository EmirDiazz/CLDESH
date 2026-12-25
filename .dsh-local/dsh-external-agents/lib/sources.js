// Informational model catalogs for external coding CLIs. Nothing here authorizes, selects,
// or creates a DSH route: the output only names what each CLI says it can run.
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { killTree, redactText, spawnProblem, startFailureMessage, waitForClose } from './child-io.js';

export const SOURCE_IDS = Object.freeze(['opencode', 'cline']);
export const CLINE_CONNECTIONS = Object.freeze(['cline', 'cline-pass']);
export const MAX_SOURCE_MODELS = 2000;
const MAX_OUTPUT = 512 * 1024;
/** Cuánto stderr se conserva para clasificar el fallo (saneado; nunca sale crudo de este proceso). */
const STDERR_TAIL = 4096;

/** Textos de los fallos de OpenCode que la persona sí puede resolver, en el orden en que se prueban. */
const OPENCODE_FAILURE_TEXT = Object.freeze({
  AUTH_REQUIRED: 'El CLI de OpenCode necesita que inicies sesión antes de enumerar sus modelos.',
  QUOTA: 'OpenCode rechazó la consulta por cuota o límite de uso.',
  NETWORK_FAILED: 'No se pudo llegar a OpenCode: revisa la conexión y vuelve a intentar.',
});

/**
 * Clasifica la cola de stderr de OpenCode. Un `exit 1` sin motivo reconocible se queda en EXIT_FAILED:
 * adivinar sería peor que decir «terminó con error».
 * @param {string} tail
 * @returns {"AUTH_REQUIRED" | "QUOTA" | "NETWORK_FAILED" | undefined}
 */
export function classifyOpencodeFailure(tail) {
  const clean = redactText(tail ?? '').slice(-STDERR_TAIL);
  if (clean.trim() === '') return undefined;
  if (/\b(401|403)\b|unauthori[sz]ed|forbidden|not logged in|login required|sign in|please authenticate|missing credentials?|no credentials?/iu.test(clean)) return 'AUTH_REQUIRED';
  if (/\b(429)\b|rate[ _-]?limit|quota|too many requests|usage limit|insufficient (?:balance|credits?)/iu.test(clean)) return 'QUOTA';
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|getaddrinfo|socket hang up|network (?:error|is unreachable)|fetch failed/iu.test(clean)) return 'NETWORK_FAILED';
  return undefined;
}
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_TIMEOUT_MS = 60_000;
const DISPOSE_MS = 2_000;
const MAX_PATH_DIRS = 64;

const failure = (code, message) => Object.assign(new Error(message), { code });
/** Every refusal carries a stable code so callers never have to parse a message. */
export const sourceFailure = failure;
// The code stays START_FAILED (callers map it); `blocked` tells a sandbox EPERM from a missing binary.
const startFailure = (error) => Object.assign(failure('START_FAILED', startFailureMessage('el CLI de OpenCode', error)), { blocked: spawnProblem(error).blocked });

// Strict on purpose: a line that does not match never becomes a model identifier.
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:+@~-]*(?:\/[A-Za-z0-9._:+@~-]+)+$/u;
const PROVIDER_ID = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/u;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/gu;
// A CLI that believes it owns a terminal colors its output; the codes are not part of an id.
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-_]/g;
const plain = (value) => String(value ?? '').replace(ANSI, '');

export function assertSource(source) {
  if (!SOURCE_IDS.includes(source)) throw failure('SOURCE_REQUIRED', 'Origen no válido.');
  return source;
}

/** OpenCode has no billing connection of its own; Cline needs the variant chosen explicitly. */
export function assertConnection(source, connection) {
  assertSource(source);
  if (source === 'opencode') {
    if (connection !== undefined) throw failure('CONNECTION_NOT_ALLOWED', '«connection» solo se acepta con Cline.');
    return undefined;
  }
  if (!CLINE_CONNECTIONS.includes(connection)) throw failure('CONNECTION_REQUIRED', 'Indica «cline» o «cline-pass».');
  return connection;
}

export const sanitizeName = (value, max = 160) => (typeof value === 'string'
  ? value.replace(CONTROL, '').trim().slice(0, max)
  : '');

/**
 * `opencode models --standalone` prints one `provider/model` per line. The first column is the
 * identifier and anything after it is presentation, so it is ignored rather than guessed at.
 */
export function parseOpencodeModels(text) {
  const models = [];
  const seen = new Set();
  let ignored = 0;
  let duplicates = 0;
  let unrecognized = 0;
  for (const raw of plain(text).split(/\r?\n/u)) {
    const line = raw.replace(CONTROL, '').trim();
    if (!line) continue;
    if (!line.includes('/')) { ignored += 1; continue; }
    const id = line.split(/\s+/u)[0];
    if (!MODEL_ID.test(id) || id.length > 240) { unrecognized += 1; continue; }
    if (seen.has(id)) { duplicates += 1; continue; }
    if (models.length >= MAX_SOURCE_MODELS) throw failure('CATALOG_TOO_LARGE', 'El CLI devolvió demasiados modelos.');
    seen.add(id);
    models.push({ id });
  }
  return { models, ignored, duplicates, unrecognized };
}

/**
 * Locate the CLI without running it. An explicit `DSH_OPENCODE_BIN` wins; otherwise the npm
 * global layout and PATH are checked for a file that exists. Batch wrappers are rejected: on
 * Windows they need a shell, and this transport never turns `shell` on.
 */
export function resolveOpencodeCommand({ env = process.env, exists = existsSync, platform = process.platform } = {}) {
  // POSIX has no extension convention, so only a Windows install must point at an `.exe`.
  const usable = (candidate) => !/\.(?:cmd|bat|ps1)$/iu.test(candidate)
    && (platform !== 'win32' || /\.exe$/iu.test(candidate));
  const override = env?.DSH_OPENCODE_BIN;
  if (typeof override === 'string' && override.trim() && isAbsolute(override.trim()) && usable(override.trim()) && exists(override.trim())) return override.trim();
  const names = platform === 'win32' ? ['opencode.exe'] : ['opencode'];
  const candidates = [];
  if (typeof env?.APPDATA === 'string' && env.APPDATA) {
    for (const name of names) candidates.push(join(env.APPDATA, 'npm', 'node_modules', '@opencode', 'cli', 'bin', name));
  }
  const dirs = String(env?.PATH ?? env?.Path ?? '').split(platform === 'win32' ? ';' : ':').filter(Boolean).slice(0, MAX_PATH_DIRS);
  for (const dir of dirs) for (const name of names) candidates.push(join(dir, name));
  for (const candidate of candidates) if (exists(candidate)) return candidate;
  return undefined;
}

/**
 * Locate the Kiro CLI without running it. Kiro has no public HTTP model API: its models are only
 * reachable through its own CLI (headless or ACP), authenticated with `kiro-cli login` or, on paid
 * plans, `KIRO_API_KEY`. Windows installs land in `%LOCALAPPDATA%\Kiro-Cli\kiro-cli.exe` (that is
 * where the official MSI puts it and the dir it adds to PATH); an explicit `DSH_KIRO_BIN` wins.
 */
export function resolveKiroCommand({ env = process.env, exists = existsSync, platform = process.platform } = {}) {
  const usable = (candidate) => !/\.(?:cmd|bat|ps1)$/iu.test(candidate)
    && (platform !== 'win32' || /\.exe$/iu.test(candidate));
  const override = env?.DSH_KIRO_BIN;
  if (typeof override === 'string' && override.trim() && isAbsolute(override.trim()) && usable(override.trim()) && exists(override.trim())) return override.trim();
  const names = platform === 'win32' ? ['kiro-cli.exe'] : ['kiro-cli'];
  const candidates = [];
  if (platform === 'win32' && typeof env?.LOCALAPPDATA === 'string' && env.LOCALAPPDATA) {
    for (const name of names) candidates.push(join(env.LOCALAPPDATA, 'Kiro-Cli', name));
  }
  if (typeof env?.HOME === 'string' && env.HOME) {
    for (const name of names) candidates.push(join(env.HOME, '.local', 'bin', name));
  }
  const dirs = String(env?.PATH ?? env?.Path ?? '').split(platform === 'win32' ? ';' : ':').filter(Boolean).slice(0, MAX_PATH_DIRS);
  for (const dir of dirs) for (const name of names) candidates.push(join(dir, name));
  for (const candidate of candidates) if (exists(candidate)) return candidate;
  return undefined;
}

/**
 * Locate the Devin CLI without running it. Devin has a public REST API and a cloud ACP
 * WebSocket, but CLDESH drives its local stdio ACP server (`devin acp`), authenticated with
 * `devin auth login` or `WINDSURF_API_KEY`. Windows installs land in
 * %LOCALAPPDATA%\devin\cli\bin\devin.exe (scripts/install-devin.ps1); an explicit DSH_DEVIN_BIN wins.
 */
export function resolveDevinCommand({ env = process.env, exists = existsSync, platform = process.platform } = {}) {
  const usable = (candidate) => !/\.(?:cmd|bat|ps1)$/iu.test(candidate)
    && (platform !== 'win32' || /\.exe$/iu.test(candidate));
  const override = env?.DSH_DEVIN_BIN;
  if (typeof override === 'string' && override.trim() && isAbsolute(override.trim()) && usable(override.trim()) && exists(override.trim())) return override.trim();
  const names = platform === 'win32' ? ['devin.exe'] : ['devin'];
  const candidates = [];
  if (platform === 'win32' && typeof env?.LOCALAPPDATA === 'string' && env.LOCALAPPDATA) {
    for (const name of names) {
      candidates.push(join(env.LOCALAPPDATA, 'devin', 'cli', 'bin', name));
      candidates.push(join(env.LOCALAPPDATA, 'devin', 'bin', name));
    }
  }
  if (typeof env?.HOME === 'string' && env.HOME) {
    for (const name of names) candidates.push(join(env.HOME, '.local', 'bin', name));
  }
  const dirs = String(env?.PATH ?? env?.Path ?? '').split(platform === 'win32' ? ';' : ':').filter(Boolean).slice(0, MAX_PATH_DIRS);
  for (const dir of dirs) for (const name of names) candidates.push(join(dir, name));
  for (const candidate of candidates) if (exists(candidate)) return candidate;
  return undefined;
}

/** Split only at the first slash; every later slash stays part of the model identifier. */
export function splitSourceId(id) {
  if (typeof id !== 'string' || id.length === 0 || id.length > 240 || !MODEL_ID.test(id)) return undefined;
  const slash = id.indexOf('/');
  if (slash <= 0 || slash === id.length - 1) return undefined;
  const provider = id.slice(0, slash);
  const model = id.slice(slash + 1);
  return PROVIDER_ID.test(provider) ? { provider, model } : undefined;
}

function declaredUpstream(entry) {
  const provider = entry?.upstream?.provider;
  const model = entry?.upstream?.model;
  if (typeof provider !== 'string' || typeof model !== 'string') return undefined;
  if (!PROVIDER_ID.test(provider) || model.length === 0 || model.length > 240) return undefined;
  return { provider, model };
}

function mapOne(entry, source, index) {
  const name = sanitizeName(entry?.name);
  const base = { id: entry.id, ...(name ? { name } : {}) };
  // Cline's ACP catalog names models with Cline's own identifiers and declares no upstream
  // provider, so an unverified split would invent a connection that does not exist.
  const pair = source === 'opencode' ? splitSourceId(entry.id) : declaredUpstream(entry);
  if (!pair) {
    return {
      ...base,
      state: 'unmapped',
      reason: source === 'opencode' ? 'no_provider_in_id' : 'upstream_undeclared',
      note: source === 'opencode'
        ? 'El identificador no declara proveedor y modelo separados por «/».'
        : 'Cline no declara el proveedor de origen de este modelo; CLDESH no lo deduce.',
    };
  }
  const withSource = { ...base, sourceProvider: pair.provider, state: 'unmapped' };
  const known = sanitizeName(pair.provider, 120);
  const { catalog, unreadable } = index;
  if (unreadable.has(pair.provider)) {
    return { ...withSource, reason: 'provider_unreadable', note: `No se pudieron leer los modelos del proveedor «${known}» en este perfil; no se afirma que falte.` };
  }
  if (!catalog.has(pair.provider)) {
    return { ...withSource, reason: 'provider_absent', note: `El perfil no ofrece un proveedor «${known}» que se pueda configurar.` };
  }
  const listed = catalog.get(pair.provider);
  if (listed === null) {
    return { ...withSource, reason: 'provider_unverified', note: `El perfil conoce el proveedor «${known}» pero no tiene sus modelos verificados.` };
  }
  if (!listed.has(pair.model)) {
    return { ...withSource, reason: 'model_not_listed', note: `El proveedor «${known}» del perfil no lista ese modelo.` };
  }
  return {
    ...withSource,
    state: 'matched',
    reason: 'exact',
    directProvider: pair.provider,
    directModel: pair.model,
    note: 'Coincidencia exacta de identificadores; no prueba conexión, sesión ni cuota.',
  };
}

/**
 * Compare model identifiers with the profile's own catalog. Exact pairs only, never fuzzy.
 * `catalog` values are the verified model ids, or `null` for a provider the profile knows but
 * whose models could not be verified; `unreadable` names providers whose list failed.
 */
export function mapSourceModels({ source, entries, catalog, unreadable } = {}) {
  assertSource(source);
  const index = {
    catalog: catalog instanceof Map ? catalog : new Map(),
    unreadable: unreadable instanceof Set ? unreadable : new Set(),
  };
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry?.id !== 'string' || entry.id.length === 0 || entry.id.length > 240) continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(mapOne(entry, source, index));
  }
  return out;
}

/**
 * Qué significa cada `reason` de la comparación, en palabras de la persona. El orden es el de la
 * tabla: primero lo que coincide, luego lo que el perfil podría resolver configurando algo, y al
 * final lo que CLDESH no puede comparar.
 */
export const COMPARISON_REASONS = Object.freeze({
  exact: 'Coincide exacto con el perfil',
  model_not_listed: 'El proveedor existe, pero no lista ese modelo',
  provider_unverified: 'Proveedor conocido, modelos sin verificar',
  provider_unreadable: 'No se pudo leer el proveedor del perfil',
  provider_absent: 'El perfil no tiene ese proveedor',
  no_provider_in_id: 'El id no separa proveedor/modelo',
  upstream_undeclared: 'Cline no declara el proveedor de origen',
});

/**
 * Resumen de una comparación: cuántos coinciden y por qué no el resto, y los proveedores de la
 * fuente agrupados. Solo cuenta lo que ya trae cada fila; no vuelve a comparar nada.
 */
export function summarizeSourceModels(models) {
  const reasons = Object.fromEntries(Object.keys(COMPARISON_REASONS).map((key) => [key, 0]));
  const providers = new Map();
  let matched = 0;
  const list = Array.isArray(models) ? models : [];
  for (const model of list) {
    if (model?.state === 'matched') matched += 1;
    if (model?.reason in reasons) reasons[model.reason] += 1;
    const provider = typeof model?.sourceProvider === 'string' ? model.sourceProvider : '';
    if (!provider) continue;
    const row = providers.get(provider) ?? { provider, total: 0, matched: 0 };
    row.total += 1;
    if (model.state === 'matched') row.matched += 1;
    providers.set(provider, row);
  }
  return {
    total: list.length,
    matched,
    unmapped: list.length - matched,
    reasons,
    providers: [...providers.values()].sort((a, b) => b.total - a.total || a.provider.localeCompare(b.provider)),
  };
}

const pad = (value, width) => {
  const text = String(value);
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
};

/** Tabla de texto plano (sin colores) para la consola o un informe. */
export function formatTable(headers, rows) {
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => String(row[index] ?? '').length)));
  const line = (cells) => cells.map((cell, index) => pad(cell ?? '', widths[index])).join('  ').trimEnd();
  return [line(headers), line(widths.map((width) => '-'.repeat(width))), ...rows.map(line)].join('\n');
}

/** Comparación legible de un resultado de `sourcesModels`: resumen, motivos y proveedores. */
export function formatSourceComparison(result, { maxProviders = 15 } = {}) {
  const summary = result?.summary ?? summarizeSourceModels(result?.models);
  const label = result?.source === 'cline' ? `Cline (${result.connection ?? 'sin conexión'})` : 'OpenCode';
  const lines = [`${label}: ${summary.total} modelos, ${summary.matched} coinciden con el perfil, ${summary.unmapped} no.`];
  const reasonRows = Object.entries(COMPARISON_REASONS).filter(([key]) => summary.reasons[key] > 0).map(([key, text]) => [text, summary.reasons[key]]);
  if (reasonRows.length) lines.push('', formatTable(['Motivo', 'Modelos'], reasonRows));
  if (summary.providers.length) {
    const shown = summary.providers.slice(0, maxProviders);
    lines.push('', formatTable(['Proveedor', 'Modelos', 'Coinciden'], shown.map((row) => [row.provider, row.total, row.matched])));
    if (summary.providers.length > shown.length) lines.push(`… y ${summary.providers.length - shown.length} proveedores más.`);
  }
  lines.push('', 'Coincidir es comparar nombres exactos: no prueba conexión, sesión ni cuota.');
  return lines.join('\n');
}

/**
 * One bounded run of `models --standalone` from an empty temporary directory. That directory only
 * keeps the CLI away from the project: it is not a sandbox, and the CLI may still write its own
 * cache or logs where it keeps them. The child gets a whitelisted environment, and only its
 * stdout is read. Cancellation, timeout and output limits always close it before cleanup.
 */
export async function discoverOpencodeModels({
  command,
  env,
  signal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  spawn = nodeSpawn,
  makeTemp = mkdtemp,
  removeTemp = rm,
} = {}) {
  if (typeof command !== 'string' || command.length === 0) throw failure('NOT_INSTALLED', 'No encontramos el CLI de OpenCode.');
  signal?.throwIfAborted();
  const cwd = await makeTemp(join(tmpdir(), 'dsh-opencode-models-'));
  if (dirname(resolve(cwd)) !== resolve(tmpdir()) || !basename(cwd).startsWith('dsh-opencode-models-')) {
    throw failure('TEMP_OUTSIDE_ROOT', 'El directorio temporal no está donde corresponde.');
  }
  let child;
  let closed = false;
  let stdout = '';
  let bytes = 0;
  let stderrBytes = 0;
  let stderr = '';
  let timer;
  let onAbort;
  let outcome;
  try {
    // Cancellation can arrive while the temporary directory is being created.
    if (signal?.aborted) throw signal.reason ?? failure('ABORTED', 'Consulta cancelada.');
    try {
      child = spawn(command, ['models', '--standalone'], {
        cwd, env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) { throw startFailure(error); }
    outcome = await new Promise((settle) => {
      let settled = false;
      const once = (value) => { if (settled) return; settled = true; settle(value); };
      child.on('error', (error) => once({ failure: 'START_FAILED', error }));
      child.on('close', (code) => { closed = true; once({ code }); });
      child.stdout?.on('error', () => once({ failure: 'TRANSPORT_FAILED' }));
      child.stderr?.on('error', () => once({ failure: 'TRANSPORT_FAILED' }));
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_OUTPUT) { once({ failure: 'OUTPUT_LIMIT' }); return; }
        if (stdout.length < MAX_OUTPUT) stdout += chunk;
      });
      // El stderr no sale crudo de este proceso, pero se guarda su cola saneada: es lo único que permite
      // distinguir «falta iniciar sesión» de «sin red» de «sin cuota» en vez de un genérico «falló».
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk) => {
        stderrBytes += Buffer.byteLength(chunk);
        if (stderrBytes > MAX_OUTPUT) once({ failure: 'OUTPUT_LIMIT' });
        stderr = (stderr + chunk).slice(-STDERR_TAIL);
      });
      onAbort = () => once({ failure: 'ABORTED' });
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
      timer = setTimeout(() => once({ failure: 'TIMEOUT' }), Math.min(MAX_TIMEOUT_MS, Math.max(1, timeoutMs)));
    });
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    let incomplete = false;
    // A spawn that failed with `error` never ran: there is no process to wait for.
    if (child && !closed && outcome?.failure !== 'START_FAILED') {
      await killTree(child);
      incomplete = !(await waitForClose(child, DISPOSE_MS, () => closed));
    }
    await removeTemp(cwd, { recursive: true, force: true }).catch(() => {});
    if (incomplete) throw failure('TEARDOWN_INCOMPLETE', 'El CLI de OpenCode no terminó a tiempo.');
  }
  if (outcome?.failure === 'START_FAILED') throw startFailure(outcome.error);
  if (outcome?.failure === 'ABORTED') throw failure('ABORTED', 'Consulta cancelada.');
  if (outcome?.failure === 'TIMEOUT') throw failure('TIMEOUT', 'El CLI de OpenCode no respondió a tiempo.');
  if (outcome?.failure) throw failure(outcome.failure, 'No se pudo leer la lista de modelos de OpenCode.');
  if (outcome?.code !== 0) {
    const reason = classifyOpencodeFailure(stderr);
    if (reason) throw failure(reason, OPENCODE_FAILURE_TEXT[reason]);
    throw failure('EXIT_FAILED', 'El CLI de OpenCode terminó con error.');
  }
  const parsed = parseOpencodeModels(stdout);
  // An empty list is not a successful discovery: say so instead of reporting a false catalog.
  if (parsed.models.length === 0) throw failure('CATALOG_EMPTY', 'El CLI de OpenCode no devolvió ningún modelo.');
  return parsed;
}
