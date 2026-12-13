// Host (servidor) de dsh-git-worktree: rutas RPC /api/dsh-git-worktree/status y /diff.
// Sólo LEE el repositorio git de la carpeta de la conversación: nunca escribe en el índice
// (GIT_OPTIONAL_LOCKS=0) ni en el árbol de trabajo.
//
// Servicios del host usados:
//   connection.fetch.register({path, methods, requestBody, fetch})  igual que dsh-diff-review
//   sessions.get(id).header.cwd / sessionPersistence.stat(id)       igual que dsh-api-workspace-files
//   (lookup `workspaceFileScope`: carpeta en vivo, si no la guardada, si no la raíz del sandbox)
import { spawn } from 'node:child_process';
import nodeFs from 'node:fs';
import path from 'node:path';

export const name = 'git-worktree';
export const inject = ['connection'];
export const ROUTE_PREFIX = '/api/dsh-git-worktree/';
export const RPC_METHOD_PREFIX = 'dsh-git-worktree/';
export const ENDPOINTS = Object.freeze(['status', 'diff']);
export const MAX_FILES = 1000;
export const MAX_STATUS_BYTES = 8 * 1024 * 1024;
export const MAX_DIFF_BYTES = 512 * 1024;
/** Archivos sin seguimiento cuyas líneas se cuentan (leerlos todos podría tardar en repos grandes). */
export const MAX_COUNTED_UNTRACKED = 300;
export const MAX_COUNTED_BYTES = 512 * 1024;
export const GIT_TIMEOUT_MS = 15000;

const MESSAGES = {
  generic: 'No se pudo leer el repositorio.',
  noSession: 'No se encontró la carpeta de esta conversación.',
  noFolder: 'La carpeta de esta conversación ya no existe.',
  noGit: 'No se encontró git en el sistema.',
  timeout: 'git tardó demasiado en responder.',
  path: 'Ruta de archivo inválida.',
};

class GitTabError extends Error {
  constructor(code, message, issues = []) { super(message); this.code = code; this.issues = issues; }
}
const invalid = (message, issues) => new GitTabError('invalid-request', message, issues);
export function errorResult(error) {
  if (error instanceof GitTabError) return { ok: false, error: { code: error.code, message: error.message, details: { issues: error.issues } } };
  return { ok: false, error: { code: 'internal', message: MESSAGES.generic, details: { issues: [] } } };
}

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const firstLine = text => String(text ?? '').split(/\r?\n/).find(line => line.trim() !== '')?.trim() ?? '';

/** Estado legible a partir de XY de `git status` (X = índice, Y = árbol de trabajo). */
export function kindOf(xy) {
  if (xy === '??') return 'untracked';
  if (/U/.test(xy) || xy === 'AA' || xy === 'DD') return 'conflict';
  if (xy.includes('D')) return 'deleted';
  if (xy.includes('A')) return 'added';
  if (xy.includes('R') || xy.includes('C')) return 'renamed';
  if (xy.includes('T')) return 'typechange';
  return 'modified';
}

/**
 * Lee la salida de `git status --porcelain=v2 --branch -z`.
 * Devuelve la rama (`head`, `oid`, `upstream`, `ahead`, `behind`) y una entrada por archivo.
 * Un registro final incompleto (salida recortada) se descarta.
 */
export function parsePorcelainV2(buffer, { complete = true } = {}) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer ?? '');
  const records = text.split('\0');
  if (records.at(-1) === '') records.pop();
  else if (!complete) records.pop();
  const branch = { head: undefined, oid: undefined, upstream: undefined, ahead: 0, behind: 0 };
  const files = [];
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (record.startsWith('# ')) {
      const [key, ...rest] = record.slice(2).split(' ');
      const value = rest.join(' ');
      if (key === 'branch.oid') branch.oid = value;
      else if (key === 'branch.head') branch.head = value;
      else if (key === 'branch.upstream') branch.upstream = value;
      else if (key === 'branch.ab') {
        const match = /^\+(\d+) -(\d+)$/.exec(value);
        if (match) { branch.ahead = Number(match[1]); branch.behind = Number(match[2]); }
      }
      continue;
    }
    const type = record[0];
    if (type === '?') { files.push({ path: record.slice(2), xy: '??', kind: 'untracked' }); continue; }
    if (type === '!') continue;
    if (type === '1') {
      // 1 XY sub mH mI mW hH hI ruta
      const parts = record.split(' ');
      files.push({ path: parts.slice(8).join(' '), xy: parts[1], kind: kindOf(parts[1]) });
    } else if (type === '2') {
      // 2 XY sub mH mI mW hH hI Xscore ruta \0 ruta-original
      const parts = record.split(' ');
      files.push({ path: parts.slice(9).join(' '), xy: parts[1], kind: 'renamed', from: records[++i] });
    } else if (type === 'u') {
      // u XY sub m1 m2 m3 mW h1 h2 h3 ruta
      const parts = record.split(' ');
      files.push({ path: parts.slice(10).join(' '), xy: parts[1], kind: 'conflict' });
    }
  }
  const detached = branch.head === '(detached)';
  const initial = branch.oid === '(initial)';
  return { branch: { ...branch, detached, initial }, files };
}

/** Lee `git diff --numstat -z --no-renames`: `añadidas\tborradas\truta\0`; binarios con `-`. */
export function parseNumstat(buffer) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer ?? '');
  const map = new Map();
  for (const record of text.split('\0')) {
    const match = /^(-|\d+)\t(-|\d+)\t([\s\S]+)$/.exec(record);
    if (!match) continue;
    const binary = match[1] === '-' && match[2] === '-';
    map.set(match[3], { added: binary ? null : Number(match[1]), removed: binary ? null : Number(match[2]), binary });
  }
  return map;
}

/** Líneas de un texto como las cuenta git: la última sin salto también cuenta. */
export function countLines(bytes) {
  if (bytes.length === 0) return 0;
  let lines = 0;
  for (const byte of bytes) if (byte === 10) lines++;
  return bytes[bytes.length - 1] === 10 ? lines : lines + 1;
}

/**
 * Ruta relativa a la raíz del repo, en la forma que la devuelve git (`/`). Rechaza absolutas,
 * `..`, segmentos vacíos y NUL: el cliente sólo puede pedir rutas de dentro del repositorio.
 */
export function normalizeRelative(value) {
  if (typeof value !== 'string' || value === '' || value.length > 4096 || value.includes('\0')) return undefined;
  const slashed = value.replace(/\\/g, '/');
  if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed)) return undefined;
  const parts = slashed.split('/');
  if (parts.some(part => part === '' || part === '.' || part === '..')) return undefined;
  return parts.join('/');
}

export function insideRoot(root, target) {
  const base = path.resolve(root);
  const resolved = path.resolve(base, target);
  const cmpBase = process.platform === 'win32' ? base.toLowerCase() : base;
  const cmpResolved = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const prefix = cmpBase.endsWith(path.sep) ? cmpBase : cmpBase + path.sep;
  return cmpResolved.startsWith(prefix) ? resolved : undefined;
}

/** Une el estado y el numstat en la lista final, ordenada por ruta, con totales. */
export function mergeEntries(statusFiles, numstat, untrackedCounts = new Map(), { maxFiles = MAX_FILES } = {}) {
  const seen = new Set();
  const files = [];
  for (const entry of statusFiles) {
    if (seen.has(entry.path)) continue;
    seen.add(entry.path);
    const stat = entry.kind === 'untracked' ? untrackedCounts.get(entry.path) : numstat.get(entry.path);
    files.push({
      path: entry.path,
      kind: entry.kind,
      xy: entry.xy,
      ...(entry.from ? { from: entry.from } : {}),
      added: stat?.added ?? null,
      removed: stat?.removed ?? null,
      binary: stat?.binary === true,
    });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  let added = 0;
  let removed = 0;
  for (const file of files) { added += file.added ?? 0; removed += file.removed ?? 0; }
  return { files: files.slice(0, maxFiles), totals: { files: files.length, added, removed }, truncated: files.length > maxFiles };
}

/**
 * Ejecuta git sin shell. Nunca escribe en el repo: sin bloqueos opcionales, sin monitores de
 * archivos ni diffs externos de la configuración del repo, sin preguntas por la terminal.
 * Con `maxBytes` superado corta el proceso y devuelve lo leído con `truncated: true`.
 */
export function createGitRunner({ gitPath = 'git', timeoutMs = GIT_TIMEOUT_MS, spawnImpl = spawn, env = process.env } = {}) {
  return function runGit(args, { cwd, allowExit = [0], maxBytes = MAX_STATUS_BYTES } = {}) {
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = spawnImpl(gitPath, ['-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-c', 'color.ui=false', ...args], {
          cwd,
          env: { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat' },
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (error) {
        reject(new GitTabError('no-git', MESSAGES.noGit));
        return;
      }
      const chunks = [];
      let size = 0;
      let truncated = false;
      let stderr = '';
      let settled = false;
      const finish = (fn, value) => { if (settled) return; settled = true; clearTimeout(timer); fn(value); };
      const timer = setTimeout(() => { try { child.kill(); } catch { /* ya terminó */ } finish(reject, new GitTabError('timeout', MESSAGES.timeout)); }, timeoutMs);
      timer.unref?.();
      child.stdin?.end();
      child.stdout?.on('data', chunk => {
        if (truncated) return;
        if (size + chunk.length > maxBytes) {
          chunks.push(chunk.subarray(0, maxBytes - size));
          size = maxBytes;
          truncated = true;
          try { child.kill(); } catch { /* ya terminó */ }
          return;
        }
        chunks.push(chunk);
        size += chunk.length;
      });
      child.stderr?.on('data', chunk => { if (stderr.length < 8192) stderr += chunk.toString('utf8'); });
      child.on('error', error => finish(reject, error?.code === 'ENOENT' ? new GitTabError('no-git', MESSAGES.noGit) : new GitTabError('git', firstLine(error?.message) || MESSAGES.generic)));
      child.on('close', code => {
        const stdout = Buffer.concat(chunks);
        if (truncated || allowExit.includes(code)) finish(resolve, { stdout, stderr, code, truncated });
        else finish(reject, Object.assign(new GitTabError('git', firstLine(stderr) || MESSAGES.generic), { stderr }));
      });
    });
  };
}

/**
 * @param {object} options
 * @param {(sessionId: string) => Promise<string|undefined>} options.resolveCwd carpeta de la conversación.
 * @param {Function} [options.runGit] ejecutor de git (por defecto `createGitRunner()`).
 */
export function createGitWorktree({ resolveCwd, runGit = createGitRunner(), fs = nodeFs.promises, logger } = {}) {
  if (typeof resolveCwd !== 'function') throw new Error('dsh-git-worktree necesita resolveCwd.');
  const inflight = new Map();

  function sessionIdOf(payload) {
    if (!isObject(payload) || !identifier(payload.sessionId)) throw invalid('Falta "sessionId".', ['sessionId']);
    return payload.sessionId;
  }

  /** Carpeta de la conversación y raíz del repo; `root` queda sin definir si no es un repositorio. */
  async function locate(sessionId) {
    let cwd;
    try { cwd = await resolveCwd(sessionId); } catch { cwd = undefined; }
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new GitTabError('not-found', MESSAGES.noSession);
    try { if (!(await fs.stat(cwd)).isDirectory()) throw new Error('no es carpeta'); }
    catch { throw new GitTabError('not-found', MESSAGES.noFolder); }
    try {
      const { stdout } = await runGit(['rev-parse', '--show-toplevel'], { cwd, maxBytes: 64 * 1024 });
      const top = stdout.toString('utf8').trim();
      return { cwd, root: top ? path.resolve(top) : undefined };
    } catch (error) {
      // «not a git repository» no es un error: la conversación simplemente no tiene repo.
      if (error instanceof GitTabError && error.code === 'git' && /not a git repository/i.test(error.message)) return { cwd, root: undefined };
      throw error;
    }
  }

  /**
   * `HEAD`, o el árbol vacío en un repositorio sin commits (todo cuenta como agregado). Con la rama
   * ya leída de `git status` no hace falta preguntar.
   */
  async function baseOf(root, branch) {
    if (branch) { if (!branch.initial) return 'HEAD'; }
    else if ((await runGit(['rev-parse', '--verify', '-q', 'HEAD^{commit}'], { cwd: root, allowExit: [0, 1], maxBytes: 1024 })).code === 0) return 'HEAD';
    const { stdout } = await runGit(['hash-object', '-t', 'tree', '--stdin'], { cwd: root, maxBytes: 1024 });
    return stdout.toString('utf8').trim();
  }

  // Conteos de archivos sin seguimiento por ruta+tamaño+fecha: el panel consulta cada pocos segundos.
  const counted = new Map();
  async function countUntracked(root, files) {
    const counts = new Map();
    let budget = MAX_COUNTED_UNTRACKED;
    if (counted.size > 5000) counted.clear();
    for (const file of files) {
      if (file.kind !== 'untracked') continue;
      if (budget-- <= 0) break;
      const target = insideRoot(root, file.path);
      if (!target) continue;
      try {
        const stat = await fs.lstat(target);
        if (!stat.isFile() || stat.size > MAX_COUNTED_BYTES) continue;
        const key = `${target}|${stat.size}|${stat.mtimeMs}`;
        if (!counted.has(key)) {
          const bytes = await fs.readFile(target);
          counted.set(key, bytes.includes(0) ? { added: null, removed: null, binary: true } : { added: countLines(bytes), removed: 0, binary: false });
        }
        counts.set(file.path, counted.get(key));
      } catch { /* desapareció o no se puede leer: queda sin conteo */ }
    }
    return counts;
  }

  async function readStatus(sessionId) {
    const { cwd, root } = await locate(sessionId);
    if (!root) return { ok: true, value: { repo: false, cwd } };
    const statusOut = await runGit(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--no-renames'], { cwd: root, maxBytes: MAX_STATUS_BYTES });
    const parsed = parsePorcelainV2(statusOut.stdout, { complete: !statusOut.truncated });
    const base = await baseOf(root, parsed.branch);
    const numstatOut = await runGit(['diff', base, '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv'], { cwd: root, maxBytes: MAX_STATUS_BYTES });
    const merged = mergeEntries(parsed.files, parseNumstat(numstatOut.stdout), await countUntracked(root, parsed.files));
    return {
      ok: true,
      value: {
        repo: true,
        cwd,
        root,
        branch: parsed.branch,
        files: merged.files,
        totals: merged.totals,
        truncated: merged.truncated || statusOut.truncated,
      },
    };
  }

  async function status(payload) {
    const sessionId = sessionIdOf(payload);
    // El panel consulta seguido: dos pedidos simultáneos de la misma conversación comparten el resultado.
    if (inflight.has(sessionId)) return inflight.get(sessionId);
    const promise = readStatus(sessionId).finally(() => inflight.delete(sessionId));
    inflight.set(sessionId, promise);
    return promise;
  }

  async function diff(payload) {
    const sessionId = sessionIdOf(payload);
    const relative = normalizeRelative(payload.path);
    if (!relative) throw invalid(MESSAGES.path, ['path']);
    const { root } = await locate(sessionId);
    if (!root) throw new GitTabError('not-repo', 'Esta carpeta no es un repositorio git.');
    if (!insideRoot(root, relative)) throw invalid(MESSAGES.path, ['path']);
    const base = await baseOf(root);
    // `:(literal)` para que la ruta no se interprete como patrón (`*`, `[`, `:` iniciales).
    let out = await runGit(['diff', base, '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '-U3', '--', `:(literal)${relative}`], { cwd: root, maxBytes: MAX_DIFF_BYTES });
    let untracked = false;
    if (out.stdout.length === 0) {
      const listed = await runGit(['ls-files', '--others', '--exclude-standard', '-z', '--', `:(literal)${relative}`], { cwd: root, maxBytes: 64 * 1024 });
      untracked = listed.stdout.toString('utf8').split('\0').includes(relative);
      if (untracked) out = await runGit(['diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '-U3', '--', '/dev/null', relative], { cwd: root, allowExit: [0, 1], maxBytes: MAX_DIFF_BYTES });
    }
    const text = out.stdout.toString('utf8');
    const binary = /^Binary files .* differ$/m.test(text) || text.includes('GIT binary patch');
    return { ok: true, value: { path: relative, untracked, binary, truncated: out.truncated, diff: binary ? '' : text } };
  }

  async function handle(endpoint, payload) {
    try {
      if (endpoint === 'status') return await status(payload);
      if (endpoint === 'diff') return await diff(payload);
      throw invalid('Endpoint desconocido.');
    } catch (error) {
      if (!(error instanceof GitTabError)) { try { logger?.warn?.('git-worktree: %s', error?.message); } catch { /* ignorar */ } }
      return errorResult(error);
    }
  }
  return { status, diff, handle, locate };
}

// Transporte (mismo sobre RPC que dsh-diff-review)
// Transporte RPC: módulo compartido por los paneles (`../../dsh-rpc-shared/transport.js`).
// Antes cada paquete tenía su copia y ya habían divergido: tope de cuerpo, content-type sin
// normalizar y fallos internos sin registro.
import {
  MAX_BODY_BYTES as SHARED_MAX_BODY_BYTES,
  createRouteFetch as createSharedRouteFetch,
  parseEnvelope as parseSharedEnvelope,
  readJsonBody as readSharedJsonBody,
  registerRoutes as registerSharedRoutes,
  validateRequestEnvelope as validateSharedRequestEnvelope,
} from '../../dsh-rpc-shared/transport.js';

export const MAX_BODY_BYTES = SHARED_MAX_BODY_BYTES;
export const parseEnvelope = parseSharedEnvelope;
export const validateRequestEnvelope = validateSharedRequestEnvelope;
export const readJsonBody = readSharedJsonBody;

/** `createRouteFetch(endpoint, handle, { logger })`: mismo contrato, una sola implementación. */
export function createRouteFetch(endpoint, handle, options = {}) {
  return createSharedRouteFetch(endpoint, handle, {
    ...options,
    methodPrefix: RPC_METHOD_PREFIX,
    internalError: () => errorResult(new Error('internal')),
    name: 'git-worktree',
  });
}

/** `registerRoutes(connection, handle, options)`: registra todos los endpoints del paquete. */
export function registerRoutes(connection, handle, options = {}) {
  return registerSharedRoutes(connection, {
    ...options,
    endpoints: ENDPOINTS,
    routePrefix: ROUTE_PREFIX,
    methodPrefix: RPC_METHOD_PREFIX,
    handle,
    name: 'git-worktree',
    internalError: () => errorResult(new Error('internal')),
  });
}


/**
 * Carpeta vigente de la conversación: la que fija `working_directory cd` (proyector
 * `workingDirectory` del host), si no la cabecera en vivo, si no la guardada; sin `cwd` en la
 * cabecera, la raíz del sandbox. La cabecera es solo el directorio con el que se abrió el chat:
 * usarla a secas servía la carpeta vieja después de un `cd` y «Vista del proyecto» abría páginas de
 * otro lado en vez del index del proyecto en el que se trabaja.
 */
export function createCwdResolver(get) {
  return async function resolveCwd(sessionId) {
    const service = name => { try { return get(name); } catch { return undefined; } };
    let session;
    try { session = service('sessions')?.get?.(sessionId); } catch { session = undefined; }
    let header = session?.header;
    if (header === undefined) {
      try { session = service('agents')?.get?.(sessionId)?.session; header = session?.header; } catch { header = undefined; }
    }
    if (header === undefined) {
      try { header = (await service('sessionPersistence')?.stat?.(sessionId))?.header; } catch { header = undefined; }
    }
    if (header === undefined) return undefined;
    try {
      const current = session === undefined ? undefined : service('workingDirectory')?.get?.(session);
      if (typeof current === 'string' && current !== '') return current;
    } catch { /* sin proyector: sigue la cabecera */ }
    return header.cwd ?? service('sandboxPolicy')?.workspaceRoot;
  };
}

export function apply(ctx, config = {}, overrides = {}) {
  const service = createGitWorktree({
    resolveCwd: createCwdResolver(name => ctx.get?.(name)),
    runGit: createGitRunner({ gitPath: typeof config?.gitPath === 'string' && config.gitPath ? config.gitPath : 'git' }),
    logger: ctx.logger,
    ...overrides,
  });
  ctx.inject(['connection'], connectionContext => connectionContext.effect(
    () => registerRoutes(connectionContext.connection, service.handle, { logger: ctx.logger }),
    'dsh-git-worktree: status and diff RPC',
  ));
  return service;
}
