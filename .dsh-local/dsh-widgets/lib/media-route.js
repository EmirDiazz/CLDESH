// Ruta HTTP segura `/api/dsh-widgets/media`: solo sirve imágenes estrictamente dentro del `cwd` de la sesión dueña, con segmentos prohibidos y reglas de permisos antes de tocar el disco.
// Un `.svg` se sirve con CSP que nunca ejecuta scripts (`default-src 'none'`), así que es seguro como imagen.
import fs from 'node:fs';
import path from 'node:path';
import { createPermissionRules } from '../../dsh-permission-rules/lib/index.js';

export const MEDIA_ROUTE = '/api/dsh-widgets/media';
export const MEDIA_METHOD = 'dsh-widgets/media';
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
export const DEFAULT_RULES_PATH = path.resolve(path.dirname(import.meta.filename), '../../dsh-permission-rules/rules.json');

export const MEDIA_TYPES = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
});
export const MEDIA_EXTENSIONS = Object.freeze(Object.keys(MEDIA_TYPES));

const SESSION_ID = /^[A-Za-z0-9_.:-]{1,200}$/u;
/** Segmentos que nunca se sirven, aunque estén dentro del cwd. */
const FORBIDDEN_SEGMENTS = new Set(['.credentials.yaml', 'settings.yaml', '.env', 'storages', 'sessions']);
const FORBIDDEN_EXTENSIONS = new Set(['.pem', '.key']);

function splitPath(value) {
  return String(value).replace(/\\/gu, '/').split('/').filter(Boolean);
}

/** ¿La ruta toca un segmento prohibido (credenciales, estado de DSH, `.env`, claves privadas)? */
export function isForbiddenMediaPath(value) {
  const normalized = String(value).replace(/\\/gu, '/');
  const segments = splitPath(normalized).map((segment) => segment.toLowerCase());
  if (segments.some((segment) => FORBIDDEN_SEGMENTS.has(segment))) return true;
  if (segments.some((segment) => segment.startsWith('.env'))) return true;
  const ext = path.extname(normalized).toLowerCase();
  if (FORBIDDEN_EXTENSIONS.has(ext)) return true;
  return false;
}

/** `file:///C:/...`, `C:\...` y relativas → ruta local tal cual (la contención se comprueba después). */
export function mediaLocalPath(raw) {
  let value = String(raw ?? '').trim();
  if (/^file:/iu.test(value)) {
    try {
      const url = new URL(value);
      let pathname = decodeURIComponent(url.pathname || '');
      if (/^\/[a-zA-Z]:/u.test(pathname)) pathname = pathname.slice(1);
      else if (url.hostname && url.hostname !== 'localhost') pathname = '\\\\' + url.hostname + pathname;
      value = pathname;
    } catch {
      value = value.replace(/^file:\/{0,3}/iu, '');
    }
  }
  return value;
}

function isAbsoluteMediaPath(value) {
  return path.isAbsolute(value) || /^[a-zA-Z]:[\\/]/u.test(value) || /^\\\\/u.test(value);
}

/** ¿`file` está estrictamente dentro de `root` (sin `..`, sin ser la raíz misma)? */
export function isStrictlyInside(file, root) {
  const relative = path.relative(root, file);
  return Boolean(relative) && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function agentsOf(deps) {
  if (!deps || typeof deps !== 'object') return undefined;
  if (deps.agents && typeof deps.agents === 'object') return deps.agents;
  if (typeof deps.roots === 'function' || typeof deps.get === 'function') return deps;
  return undefined;
}

function getOf(deps) {
  if (!deps || typeof deps !== 'object') return undefined;
  if (typeof deps.get === 'function') return deps.get;
  if (typeof deps.getService === 'function') return deps.getService;
  return undefined;
}

function permissionServiceOf(deps) {
  if (!deps || typeof deps !== 'object') return undefined;
  if (deps.permissionRules && typeof deps.permissionRules === 'object') return deps.permissionRules;
  if (deps.permission_rules && typeof deps.permission_rules === 'object') return deps.permission_rules;
  const get = getOf(deps);
  if (typeof get === 'function') {
    for (const name of ['permissionRules', 'permission-rules', 'permissions']) {
      try {
        const service = get(name);
        if (service && typeof service === 'object') return service;
      } catch { /* siguiente nombre */ }
    }
  }
  return undefined;
}

function cwdOfAgent(agent) {
  if (typeof agent === 'string') return agent;
  const cwd = agent?.session?.header?.cwd ?? agent?.session?.cwd ?? agent?.cwd;
  return typeof cwd === 'string' && cwd ? cwd : undefined;
}

function rootsFor(deps, sessionId) {
  const agents = agentsOf(deps);
  const get = getOf(deps);
  if (sessionId) {
    let agent;
    try { agent = agents && typeof agents.get === 'function' ? agents.get(sessionId) : undefined; } catch { agent = undefined; }
    if (!agent && agents && typeof agents.roots === 'function') {
      try {
        agent = (agents.roots() || []).find((entry) => entry?.session?.id === sessionId || entry?.sessionId === sessionId || entry?.id === sessionId);
      } catch { agent = undefined; }
    }
    const cwd = cwdOfAgent(agent);
    if (cwd) return [cwd];
    for (const name of ['sessions', 'session']) {
      try {
        const session = get?.(name)?.get?.(sessionId);
        const sessionCwd = session?.header?.cwd ?? session?.cwd;
        if (typeof sessionCwd === 'string' && sessionCwd) return [sessionCwd];
      } catch { /* sin servicio de sesiones */ }
    }
    return [];
  }
  try {
    const roots = agents && typeof agents.roots === 'function' ? agents.roots() : [];
    return (Array.isArray(roots) ? roots.map(cwdOfAgent) : []).filter(Boolean);
  } catch {
    return [];
  }
}

function decisionKind(result) {
  if (result === false) return 'deny';
  if (typeof result === 'string') return result;
  return result?.kind ?? result?.effect ?? result?.decision ?? result?.verdict;
}

/** ¿Las reglas de permisos deniegan (o piden preguntar) esta lectura? Solo sondea `read`. */
async function deniedByRules(service, resolvedPath, cwd) {
  if (!service || typeof service !== 'object') return false;
  const exec = {
    name: 'read',
    tool: 'read',
    input: { file_path: resolvedPath },
    arguments: { file_path: resolvedPath },
    agent: { session: { header: { cwd } } },
  };
  if (typeof service.decide === 'function') {
    try {
      const kind = decisionKind(await service.decide({ tool: 'read', input: { file_path: resolvedPath }, cwd }));
      return kind === 'deny' || kind === 'ask';
    } catch {
      return true;
    }
  }
  if (typeof service.preExecute === 'function') {
    try {
      const verdict = await service.preExecute(exec, async () => ({ kind: 'allow' }));
      const kind = decisionKind(verdict);
      return kind === 'deny' || kind === 'ask';
    } catch {
      return true;
    }
  }
  if (typeof service.guard === 'function') {
    try {
      const verdict = service.guard(exec);
      return typeof verdict === 'string' && verdict.length > 0;
    } catch {
      return true;
    }
  }
  return false;
}

function fail(status, message) {
  return new Response(message, { status, headers: { 'X-Content-Type-Options': 'nosniff' } });
}

/**
 * Ruta GET de imágenes locales. `deps` acepta el `ctx` del plugin (con `agents` y `get`) o piezas
 * sueltas (`agents`, `get`, `permissionRules`, `fs`) para probarla sin host.
 */
export function createMediaRoute(deps = {}) {
  const fileSystem = deps?.fs?.promises ?? fs.promises;
  let fallbackRules;
  const resolveRulesService = () => {
    const explicit = permissionServiceOf(deps);
    if (explicit) return explicit;
    if (typeof deps?.rulesPath === 'string' && deps.rulesPath) {
      fallbackRules ??= createPermissionRules({ rulesPath: deps.rulesPath });
      return fallbackRules;
    }
    const homeCandidate = process.env.DSH_HOME ? path.join(process.env.DSH_HOME, 'permission-rules.json') : '';
    const targetPath = homeCandidate && fs.existsSync(homeCandidate) ? homeCandidate : DEFAULT_RULES_PATH;
    if (!fallbackRules || fallbackRules.path !== targetPath) {
      fallbackRules = createPermissionRules({ rulesPath: targetPath });
    }
    return fallbackRules;
  };
  return {
    path: MEDIA_ROUTE,
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      let url;
      try { url = new URL(request.url); } catch { return fail(400, 'invalid URL'); }
      const rawPath = url.searchParams.get('path');
      if (!rawPath || !String(rawPath).trim()) return fail(400, 'missing path');
      const sessionId = url.searchParams.get('sessionId') || undefined;
      if (sessionId && !SESSION_ID.test(sessionId)) return fail(400, 'invalid sessionId');
      if (String(rawPath).includes('\0')) return fail(400, 'invalid path');

      const roots = rootsFor(deps, sessionId);
      if (!roots.length) return fail(403, 'no workspace for this session');

      const local = mediaLocalPath(rawPath);
      if (isForbiddenMediaPath(local)) return fail(403, 'forbidden path');
      const candidates = isAbsoluteMediaPath(local) ? [local] : roots.map((root) => path.resolve(root, local));
      if (candidates.some((candidate) => isForbiddenMediaPath(candidate))) return fail(403, 'forbidden path');

      const service = resolveRulesService();
      let lastStatus = 403;
      for (const candidate of candidates) {
        // Con ruta absoluta hay que hallar su raíz; con relativa, cada candidata ya cuelga de la suya.
        const owningRoot = isAbsoluteMediaPath(local)
          ? roots.find((entry) => { try { return isStrictlyInside(path.resolve(candidate), path.resolve(entry)); } catch { return false; } })
          : roots[candidates.indexOf(candidate)];
        if (!owningRoot) continue;
        // Contención léxica primero: un `..` que escapa da 403 aunque el archivo no exista.
        try {
          if (!isStrictlyInside(path.resolve(candidate), path.resolve(owningRoot))) return fail(403, 'outside workspace');
        } catch { return fail(403, 'outside workspace'); }
        let realFile;
        let realRoot;
        try {
          [realFile, realRoot] = await Promise.all([fileSystem.realpath(candidate), fileSystem.realpath(owningRoot)]);
        } catch {
          lastStatus = 404;
          continue;
        }
        if (!isStrictlyInside(realFile, realRoot)) return fail(403, 'outside workspace');
        if (isForbiddenMediaPath(realFile)) return fail(403, 'forbidden path');
        let stat;
        try { stat = await fileSystem.stat(realFile); } catch { lastStatus = 404; continue; }
        if (!stat || typeof stat.isFile !== 'function' || !stat.isFile()) return fail(404, 'not a file');
        const ext = path.extname(realFile).toLowerCase();
        const type = MEDIA_TYPES[ext];
        if (!type) return fail(400, 'unsupported image type');
        if (stat.size > MAX_MEDIA_BYTES) return fail(413, 'image too large');
        if (await deniedByRules(service, realFile, realRoot)) return fail(403, 'denied by permission rules');
        let bytes;
        try { bytes = await fileSystem.readFile(realFile); } catch { return fail(404, 'not a file'); }
        if (bytes.length > MAX_MEDIA_BYTES) return fail(413, 'image too large');
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': type,
            'Content-Length': String(bytes.length),
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, max-age=60',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          },
        });
      }
      return fail(lastStatus, lastStatus === 404 ? 'not found' : 'forbidden');
    },
  };
}
