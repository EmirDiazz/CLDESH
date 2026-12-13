// Guarda anti-SSRF del navegador: detecta el puerto propio de CLDESH y bloquea el acceso a su origen.
// Extraído de `control-plane.js` para mantener la lógica pura de URLs/loopback aislada y testeable.

/**
 * Familia de una herramienta del navegador sin importar el prefijo: `browser_session` (BrowserSkill 0.3.x),
 * `bsk_session` (0.4.x) y `session.start` (CLI) dan `session`. Si un tercero cambia de prefijo otra vez, la
 * guarda de origen propio sigue enganchando en lugar de apagarse en silencio.
 * @returns {string | undefined}
 */
export function browserToolFamily(name) {
  if (typeof name !== 'string') return undefined;
  const prefixed = /^(?:browser|bsk)_([a-z]+)$/iu.exec(name);
  if (prefixed) return prefixed[1].toLowerCase();
  const dotted = /^(session|page|inspect|interact|tabs|assist)\.[a-z-]+$/iu.exec(name);
  return dotted ? dotted[1].toLowerCase() : undefined;
}

export function isBrowserToolName(name) {
  if (typeof name !== 'string') return false;
  if (name === 'sidebar_open' || name === 'show_pane') return true;
  return browserToolFamily(name) !== undefined;
}

/**
 * Determine the port DSH is listening on at runtime without hardcoding 3080.
 */
export function resolveDshListeningPort(ctx, overridePort) {
  if (Number.isInteger(overridePort) && overridePort > 0 && overridePort <= 65535) {
    return overridePort;
  }
  const getSvc = (key) => {
    try {
      // Sólo `get`: el acceso por propiedad lanza fuera de inject (aquí el try lo tapaba).
      return ctx?.get?.(key);
    } catch {
      return undefined;
    }
  };
  const webServer = getSvc('webServer');
  const candidates = [
    webServer?.listenedPort,
    typeof webServer?.server?.address === 'function' ? webServer.server.address()?.port : undefined,
    webServer?.config?.port,
    getSvc('webStartup')?.port,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isInteger(n) && n > 0 && n <= 65535) return n;
  }
  if (Array.isArray(process.argv)) {
    for (let i = 0; i < process.argv.length; i++) {
      const arg = String(process.argv[i] ?? '');
      if ((arg === '--port' || arg === '-p') && process.argv[i + 1]) {
        const n = Number(process.argv[i + 1]);
        if (Number.isInteger(n) && n > 0 && n <= 65535) return n;
      }
      const eq = /^--port=(\d+)$/i.exec(arg);
      if (eq) {
        const n = Number(eq[1]);
        if (Number.isInteger(n) && n > 0 && n <= 65535) return n;
      }
    }
  }
  for (const envKey of ['DSH_WEB_PORT', 'PORT']) {
    const n = Number(process.env[envKey]);
    if (Number.isInteger(n) && n > 0 && n <= 65535) return n;
  }
  return 3080;
}

export function isLoopbackHost(rawHostname) {
  if (typeof rawHostname !== 'string' || !rawHostname) return false;
  const host = rawHostname.trim().toLowerCase().replace(/\.+$/, '');
  if (
    host === 'localhost'
    || host.endsWith('.localhost')
    || host === '0.0.0.0'
    || host === '[::1]'
    || host === '::1'
    || host === '[::]'
    || host === '[0:0:0:0:0:0:0:1]'
    || host === '[::ffff:127.0.0.1]'
    || host === '[::ffff:7f00:1]'
  ) {
    return true;
  }
  if (/^127(?:\.\d{1,3}){3}$/.test(host)) {
    return host.split('.').every((octet) => Number(octet) >= 0 && Number(octet) <= 255);
  }
  if (/^\[::ffff:(?:127(?:\.\d{1,3}){3}|7f[0-9a-f]{2}:[0-9a-f]{1,4})\]$/i.test(host)) {
    return true;
  }
  return false;
}

/**
 * Check whether a URL (or scheme-less host:port string) targets DSH's own Web UI origin.
 * Matches localhost / 127.x.y.z / [::1] / 0.0.0.0 (case-insensitive) on `dshPort` only;
 * never blocks other ports on localhost (e.g. a dev server on 5173 or 3000).
 */
export function isDshSelfOriginUrl(rawUrl, dshPort) {
  if (typeof rawUrl !== 'string') return false;
  const targetPort = Number(dshPort);
  if (!Number.isInteger(targetPort) || targetPort <= 0 || targetPort > 65535) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  const tryParse = (input) => {
    try {
      return new URL(input);
    } catch {
      return null;
    }
  };

  let parsed = null;
  if (!/^(?:https?|wss?):\/\//i.test(trimmed) && /^(?:[a-z0-9.-]*localhost\.?|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::)/i.test(trimmed)) {
    parsed = tryParse(`http://${trimmed}`);
  }
  if (!parsed) {
    parsed = tryParse(trimmed);
  }
  if (parsed) {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      return false;
    }
    if (!isLoopbackHost(parsed.hostname)) return false;
    const effectivePort = parsed.port ? Number(parsed.port) : (parsed.protocol === 'https:' || parsed.protocol === 'wss:' ? 443 : 80);
    return effectivePort === targetPort;
  }

  // Also catch embedded URLs inside strings (e.g. JSON or free-form arguments)
  const urlMatches = trimmed.match(/(?:https?|wss?):\/\/[^\s"'<>`]+/gi) ?? [];
  return urlMatches.some((u) => isDshSelfOriginUrl(u, targetPort));
}

export function extractBrowserCandidateUrls(exec) {
  const args = exec?.arguments ?? {};
  const out = [];
  const pushIfString = (v) => {
    if (typeof v === 'string' && v.trim()) out.push(v.trim());
  };
  pushIfString(args.url);
  if (exec?.name === 'sidebar_open') {
    pushIfString(args.target);
  }
  pushIfString(args.expression);
  pushIfString(args.value);
  if (typeof args.replay === 'string' && args.replay.trim()) {
    try {
      const parsed = JSON.parse(args.replay);
      pushIfString(parsed?.url);
    } catch {
      pushIfString(args.replay);
    }
  }
  if (typeof args.rule === 'string' && args.rule.trim()) {
    try {
      const parsed = JSON.parse(args.rule);
      pushIfString(parsed?.match?.url);
      pushIfString(parsed?.effect?.url);
    } catch {
      pushIfString(args.rule);
    }
  }
  if (args.completionCriteria && typeof args.completionCriteria === 'object') {
    for (const list of [args.completionCriteria.any, args.completionCriteria.all]) {
      if (Array.isArray(list)) {
        for (const item of list) {
          pushIfString(item?.urlContains);
          pushIfString(item?.urlMatches);
        }
      }
    }
  }
  return out;
}
