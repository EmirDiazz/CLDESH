// Control del navegador desde la interfaz: las mismas operaciones que usa el agente (las definiciones
// bsk_* del plugin BrowserSkill, con su cola por sesión, su registro de dueños y su observación),
// más dos cosas que el agente no tiene: hacer clic en un punto de la vista y escribir texto suelto.
// Para eso hace falta `evaluate`, que el plugin no ofrece al modelo; acá solo corre guiones fijos.

import { AsyncLocalStorage } from 'node:async_hooks';
import { PERSONAL_BROWSERS, listInstalledWindowsBrowsers } from './external-browser.js';
import { openUserBrowser, validatePersonalBrowserUrl } from './browser-targets.js';
import { BROWSER_TOOLS, TOOL } from './tool-names.js';

export { BROWSER_TOOLS };

export const CONTROL_PATH = '/api/dsh-browser/control';
export const STREAM_PATH = '/api/dsh-browser/stream';
export const STREAM_CONTENT_TYPE = 'application/vnd.dsh.browser-frames';
export const METHOD_PREFIX = 'dsh-browser/';

const SESSION_RE = /^[A-Za-z0-9_-]{1,64}$/u;
const isIndexPage = (page) => /(?:^|\/)index\.html?$/iu.test(page);
async function projectSnapshot(project, id) {
  if (project.snapshot) return project.snapshot(id);
  return { entries: await project.entries(id), serve: () => project.serve(id) };
}
const CONVERSATION_RE = /^[A-Za-z0-9_-]{1,128}$/u;
const NAMED_KEYS = new Set([
  'Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown', 'Space', 'Insert',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
]);
const MODIFIERS = new Set(['Ctrl', 'Alt', 'Shift', 'Meta']);
export const LIMITS = Object.freeze({ url: 4000, text: 2000, pressText: 24, wheel: 5000, importTabs: 30, inputBatch: 64, pasteText: 20000 });
// Ventana del agente ajustada al panel: Chrome no baja de ~500 px de ancho, y al alto del panel se le
// suma la barra de la ventana para que el área de la página quede del tamaño de la vista.
// Medido en Windows con la ventana de agente: 178 px de alto y ~26 px de ancho no son página.
export const FIT = Object.freeze({ minWidth: 500, maxWidth: 2400, minHeight: 400, maxHeight: 2000, chrome: 170, frame: 16 });

export class ControlError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const panelExecution = new AsyncLocalStorage();
export const helpExecution = new AsyncLocalStorage();

export function helpNote(note) {
  if (note === undefined) return '';
  if (typeof note !== 'string' || note.length > 500) throw new ControlError('invalid', 'La nota debe ser texto de hasta 500 caracteres.');
  return note.trim();
}

const ABORTED = Object.freeze({ code: null, stdout: '', stderr: '', timedOut: false, aborted: true });

/**
 * Sesión de bsk a la que va un comando, o undefined si no se pone en fila. Los comandos `session …`
 * (start/stop/list) nunca esperan: `stop` tiene que poder cortar un comando largo de la misma sesión.
 */
export function sessionOfArgs(args) {
  if (!Array.isArray(args) || args[0] === 'session') return undefined;
  const index = args.indexOf('--session');
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Envuelve el runner de bsk para que los comandos de una misma sesión corran de a uno, vengan del
 * plugin (herramientas y capturas) o del panel. El daemon rechaza un segundo comando mientras hay otro
 * en curso (`session_busy`) y el plugin solo reintenta una sola vez. `killFor` también cancela los que
 * esperan en fila, así interrumpir sigue funcionando. `session start` agrega `--no-focus` para que la
 * ventana del agente quede en segundo plano y el navegador opere de forma interna en el panel de DSH.
 */
export function createSerializedRunner(inner) {
  const tails = new Map();
  const waiting = new Set();
  return {
    run(args, options = {}) {
      const starting = Array.isArray(args) && args[0] === 'session' && args[1] === 'start';
      const effectiveArgs = starting && !args.includes('--focus') && !args.includes('--no-focus')
        ? [...args, '--no-focus']
        : args;
      const key = sessionOfArgs(effectiveArgs);
      if (key === undefined) return inner.run(effectiveArgs, options);
      let cancelWaiting;
      const cancelled = new Promise((resolve) => { cancelWaiting = resolve; });
      const ticket = {
        tag: options.tag,
        cancelled: false,
        cancel() {
          if (ticket.cancelled) return false;
          ticket.cancelled = true;
          cancelWaiting({ ...ABORTED });
          return true;
        },
      };
      const lane = panelExecution.getStore() && inner.native?.isAwaitingHelp?.(key) ? `panel:${key}` : key;
      const previous = tails.get(lane) ?? Promise.resolve();
      const { promise: tail, resolve: done } = Promise.withResolvers();
      tails.set(lane, tail);
      waiting.add(ticket);
      const signal = options.signal;
      const onAbort = () => ticket.cancel();
      if (signal) {
        if (signal.aborted) ticket.cancel();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      const turn = previous.then(() => {
        signal?.removeEventListener('abort', onAbort);
        waiting.delete(ticket);
        if (ticket.cancelled || options.signal?.aborted) return { ...ABORTED };
        return inner.run(effectiveArgs, options);
      });
      const release = () => {
        done();
        if (tails.get(lane) === tail) tails.delete(lane);
      };
      turn.then(release, release);
      return Promise.race([turn, cancelled]);
    },
    killFor(tag) {
      let killed = inner.killFor(tag);
      for (const ticket of waiting) {
        if (ticket.tag === tag && ticket.cancel()) killed += 1;
      }
      return killed;
    },
    killAll() {
      for (const ticket of waiting) ticket.cancel();
      inner.killAll();
    },
    // La vista en vivo y la entrada directa del panel no pasan por la fila: no esperan a un comando
    // largo del agente (ver createHeadlessRunner).
    native: inner.native,
  };
}

/** Dominio limpio (`alibaba.com`) de una URL http/https, o cadena vacía si no es navegable. */
export function extractHost(url) {
  try {
    const parsed = new URL(String(url ?? ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.hostname.replace(/^www\./iu, '').toLowerCase();
  } catch {
    return '';
  }
}

/** True cuando la URL inicial de una pestaña está en blanco o es una página interna del navegador. */
export function isBlankTabUrl(url) {
  const text = String(url ?? '').trim();
  return text === '' || text === 'about:blank' || /^(chrome|edge|about):/iu.test(text);
}

/**
 * Agrupa las pestañas personales del navegador principal (`scope: 'user'`) en carpetas por ventana
 * (`mode = 'window'`, por defecto) o por dominio (`mode = 'domain'`). Conserva el orden de aparición
 * y resume los dominios principales de cada carpeta.
 */
export function groupUserTabs(rawTabs, mode = 'window') {
  if (!Array.isArray(rawTabs)) return [];
  const normalized = [];
  for (const raw of rawTabs) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.scope !== undefined && raw.scope !== 'user') continue;
    const tabId = raw.tabId ?? raw.tab_id;
    if (!Number.isSafeInteger(tabId)) continue;
    const url = typeof raw.url === 'string' ? raw.url.trim() : '';
    const host = extractHost(url);
    if (!host) continue;
    const windowId = Number.isSafeInteger(raw.windowId ?? raw.window_id) ? (raw.windowId ?? raw.window_id) : 0;
    const title = typeof raw.title === 'string' && raw.title.trim() !== '' ? raw.title.trim() : host;
    const browser = typeof raw.browser === 'string' ? raw.browser : undefined;
    const profile = typeof raw.profile === 'string' ? raw.profile : undefined;
    normalized.push({ tabId, title, url, host, active: raw.active === true, windowId, ...(browser ? { browser } : {}), ...(profile ? { profile } : {}) });
  }
  const sourceOf = (tab) => tab.browser || tab.profile ? JSON.stringify([tab.browser ?? '', tab.profile ?? '']) : '';
  const sourceFields = ({ browser, profile }) => ({ ...(browser ? { browser } : {}), ...(profile ? { profile } : {}) });
  const groupId = (kind, key, tab) => sourceOf(tab) ? `${kind}-${encodeURIComponent(sourceOf(tab))}-${key}` : `${kind}-${key}`;
  if (mode === 'domain') {
    const byDomain = new Map();
    for (const tab of normalized) {
      const key = groupId('dom', tab.host, tab);
      let list = byDomain.get(key);
      if (!list) {
        list = [];
        byDomain.set(key, list);
      }
      list.push(tab);
    }
    return [...byDomain.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([folderId, tabs]) => ({
        folderId,
        ...sourceFields(tabs[0]),
        windowId: null,
        name: tabs[0].host,
        subtitle: [tabs[0].browser, tabs[0].profile, `${tabs.length} ${tabs.length === 1 ? 'pestaña' : 'pestañas'}`].filter(Boolean).join(' · '),
        label: `${tabs[0].host} (${tabs.length})`,
        domains: [tabs[0].host],
        count: tabs.length,
        tabs,
      }));
  }
  const byWindow = new Map();
  for (const tab of normalized) {
    const key = groupId('win', tab.windowId, tab);
    let group = byWindow.get(key);
    if (!group) {
      group = { windowId: tab.windowId, tabs: [], domainCounts: new Map() };
      byWindow.set(key, group);
    }
    group.tabs.push(tab);
    group.domainCounts.set(tab.host, (group.domainCounts.get(tab.host) ?? 0) + 1);
  }
  const folders = [];
  let index = 0;
  for (const group of byWindow.values()) {
    index += 1;
    const domains = [...group.domainCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([domain]) => domain);
    const name = `Ventana ${index}`;
    const source = group.tabs[0];
    const subtitle = [source.browser, source.profile, domains.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
    const label = subtitle ? `${name} · ${subtitle}` : name;
    folders.push({
      folderId: groupId('win', group.windowId || index, source),
      ...sourceFields(source),
      windowId: group.windowId,
      name,
      subtitle,
      label,
      domains,
      count: group.tabs.length,
      tabs: group.tabs,
    });
  }
  return folders;
}

/**
 * Lo que se escribe en la barra de dirección: una URL (con o sin esquema) o una búsqueda. Solo
 * http/https; `javascript:`, `file:`, `data:` y similares se rechazan.
 * Etiqueta tolera letras Unicode (IDN) además de ASCII.
 */
const HOST_LABEL = '[\\p{L}\\p{N}][\\p{L}\\p{N}-]*';
const HOST_LIKE = new RegExp(`^(localhost|\\d{1,3}(\\.\\d{1,3}){3}|\\[[0-9a-f:]+\\]|(${HOST_LABEL}\\.)+[\\p{L}]{2,})(:\\d{1,5})?([/?#]\\S*)?$`, 'iu');
const BLOCKED_SCHEME = /^(javascript|data|file|vbscript|blob|about|chrome|edge|view-source):/iu;

/** Host pelado de lo escrito (sin `[..]`, sin puerto, sin ruta), en minúsculas, o '' si no hay. */
function hostOf(text) {
  const raw = String(text ?? '').trim();
  const bracket = /^\[([^\]]+)\]/.exec(raw)?.[1];
  if (bracket !== undefined) return bracket.toLowerCase();
  const head = raw.split(/[/?#]/u, 1)[0];
  return String(head).split(':', 1)[0].toLowerCase();
}

/** Si se escribe en la barra es un equipo LAN, no un sitio público: se abre por http, sin forzar https. */
export function isPrivateOrLocalHost(text) {
  const host = hostOf(text);
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.lan')) return true;
  // Un host de una sola etiqueta sin TLD (nas, router, printer) es LAN/intranet; un IDN con TLD público usa HTTPS.
  if (!host.includes('.')) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host);
  if (ipv4) {
    const [, a, b] = ipv4.map(Number);
    if (a === 10 || a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true; // link-local
    return false;
  }
  if (host.includes(':')) { // IPv6 pelada
    const v6 = host.toLowerCase();
    return v6 === '::1' || v6.startsWith('fe80:') || v6.startsWith('fe8') || v6.startsWith('fc') || v6.startsWith('fd');
  }
  return false;
}

/** ¿Lo escrito se lee como dirección host (con puerto/ruta para la etiqueta sola) y no como búsqueda? */
function looksLikeHost(text) {
  const raw = String(text ?? '').trim();
  if (HOST_LIKE.test(raw)) return true;
  // Etiqueta sola sin TLD (nas:8080, router/admin): solo host si trae puerto o ruta; palabras sueltas buscan.
  const labelOnly = new RegExp(`^${HOST_LABEL}(?::\\d{1,5})?(?:[/?#]\\S+)?$`, 'iu');
  if (labelOnly.test(raw) && (/:\d/.test(raw) || /[/?#]/u.test(raw))) return true;
  return false;
}

export function normalizeAddress(input) {
  const text = String(input ?? '').trim();
  if (text === '') return { error: 'escribe una dirección' };
  if (text.length > LIMITS.url) return { error: 'la dirección es demasiado larga' };
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//iu.exec(text)?.[1]?.toLowerCase();
  if (scheme !== undefined || BLOCKED_SCHEME.test(text)) {
    if (scheme !== 'http' && scheme !== 'https') return { error: 'solo se abren direcciones http o https' };
    try { return { url: new URL(text).href }; } catch { return { error: 'la dirección no es válida' }; }
  }
  if (looksLikeHost(text)) {
    const local = isPrivateOrLocalHost(text);
    try { return { url: new URL(`${local ? 'http' : 'https'}://${text}`).href }; } catch { /* va como búsqueda */ }
  }
  return { url: `https://www.google.com/search?q=${encodeURIComponent(text)}` };
}

/** Tecla para `press`: un carácter, o una tecla con nombre, con modificadores opcionales («Ctrl+A»). */
export function normalizeKey(input) {
  const text = String(input ?? '');
  if (text.length === 1) return text;
  const parts = text.split('+');
  const key = parts.pop();
  if (!parts.every((part) => MODIFIERS.has(part))) return undefined;
  if (key === undefined || !(key.length === 1 || NAMED_KEYS.has(key))) return undefined;
  return parts.length ? `${parts.join('+')}+${key}` : key;
}

const fraction = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined);

// La extensión de BrowserSkill dibuja su propia capa (`<browser-skill-overlay>`) sobre la página de la
// ventana del agente; el punto se busca debajo de ella.
const PAGE_HIT = `const pageHit = (x, y) => (document.elementsFromPoint(x, y) || []).find((el) => !/^browser-skill/i.test(el.localName) && !(el.closest && el.closest('[id^="browser-skill"],browser-skill-overlay'))) || null;`;

/**
 * Guion que busca qué hay en un punto de la vista (fracciones del ancho y alto) y devuelve un
 * selector CSS único hacia ese elemento, o hacia su control más cercano (enlace, botón, campo…).
 */
export function pointProbeScript(fx, fy) {
  return `(() => {
  ${PAGE_HIT}
  const x = Math.round(innerWidth * ${JSON.stringify(fx)}), y = Math.round(innerHeight * ${JSON.stringify(fy)});
  const hit = pageHit(x, y);
  if (!hit) return null;
  const control = hit.closest('a[href],button,input,textarea,select,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[contenteditable=""],[contenteditable=true]');
  const target = control || hit;
  const path = [];
  for (let node = target; node && node.nodeType === 1 && node !== document.documentElement; node = node.parentElement) {
    if (node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1) { path.unshift('#' + CSS.escape(node.id)); break; }
    let index = 1;
    for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) if (sibling.localName === node.localName) index++;
    path.unshift(node.localName + ':nth-of-type(' + index + ')');
  }
  if (path.length === 0) return null;
  if (!path[0].startsWith('#')) path.unshift('html');
  const box = target.getBoundingClientRect();
  return { selector: path.join(' > '), x, y, tag: target.localName, control: Boolean(control), editable: Boolean(target.isContentEditable || /^(input|textarea|select)$/.test(target.localName)), big: box.width > 240 || box.height > 160, frame: target.localName === 'iframe' };
})()`;
}

/** Clic sintético exactamente en el punto (para superficies grandes sin control, p. ej. un lienzo). */
export function pointClickScript(x, y) {
  return `(() => {
  ${PAGE_HIT}
  const x = ${JSON.stringify(x)}, y = ${JSON.stringify(y)};
  const el = pageHit(x, y);
  if (!el) return false;
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view: window };
  for (const type of ['pointerdown', 'mousedown']) el.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init));
  if (typeof el.focus === 'function') el.focus({ preventScroll: true });
  for (const type of ['pointerup', 'mouseup', 'click']) el.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init));
  return true;
})()`;
}

/** Inserta texto donde está el foco de la página (como pegar), con eventos `input` normales. */
export function insertTextScript(text) {
  return `(() => {
  const text = ${JSON.stringify(text)};
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return { ok: false, reason: 'no-focus' };
  if (document.execCommand && document.execCommand('insertText', false, text)) return { ok: true };
  if ('value' in el && typeof el.setRangeText === 'function') {
    el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return { ok: true };
  }
  return { ok: false, reason: 'not-editable' };
})()`;
}

/** Valor de una respuesta JSON de `bsk evaluate` (o error con la primera línea del motivo). */
export function evaluateValue(result) {
  if (result?.aborted) throw new ControlError('aborted', 'la acción se canceló');
  let body;
  try { body = JSON.parse(result?.stdout ?? ''); } catch { body = undefined; }
  if (result?.code !== 0 || body?.ok === false) {
    const detail = body?.message ?? body?.error?.message ?? (typeof body?.error === 'string' ? body.error : undefined) ?? String(result?.stderr ?? '').split('\n')[0];
    throw new ControlError('page', `la página no respondió${detail ? `: ${detail}` : ''}`);
  }
  return body?.value;
}

function firstLine(error) {
  return String(error?.message ?? error).split('\n')[0];
}

function requireSession(value) {
  if (typeof value !== 'string' || !SESSION_RE.test(value)) throw new ControlError('invalid', 'sesión de navegador inválida');
  return value;
}

/**
 * Operaciones del panel. `defs` son las definiciones bsk_* capturadas al registrarse; `reveal`
 * intenta registrarlas si el plugin todavía las tenía en modo diferido.
 */
export function createControl({ defs, runner, reveal = () => false, newId = () => `dsh-browser-${Date.now().toString(36)}`, servers, project, openUser = openUserBrowser, personalBrowsers = () => process.platform === 'win32' ? listInstalledWindowsBrowsers() : ['default'] }) {
  const native = runner?.native;
  // Entrada y tamaño directos (navegador interno headless): sin él, el panel usa capturas y herramientas.
  const direct = (session, signal) => {
    if (!native) throw new ControlError('unsupported', 'este navegador no admite la vista en vivo');
    if (signal?.aborted) throw new ControlError('aborted', 'la acción se canceló');
    const id = requireSession(session);
    if (!native.has(id)) throw new ControlError('gone', 'el navegador se cerró');
    return id;
  };
  const nativeCall = async (work) => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof ControlError) throw error;
      throw new ControlError(error?.code === 'invalid' ? 'invalid' : 'browser', firstLine(error));
    }
  };
  const tool = async (name, args, { owner, signal } = {}) => {
    if (!defs.has(name) && !reveal()) throw new ControlError('not-ready', 'el navegador todavía no está activo');
    const def = defs.get(name);
    if (!def) throw new ControlError('not-ready', 'el navegador todavía no está activo');
    try {
      return await def.execute(args, { name, arguments: args, callId: newId(), signal: signal ?? new AbortController().signal, ...(owner ? { agent: { id: owner } } : {}) });
    } catch (error) {
      if (error instanceof ControlError) throw error;
      throw new ControlError(error?.name === 'AbortError' ? 'aborted' : 'browser', firstLine(error));
    }
  };
  const evaluate = async (session, script, signal) => evaluateValue(await runner.run(['evaluate', '--session', session, script], { timeoutMs: 10000, tag: session, ...(signal ? { signal } : {}) }));
  const agentTabs = async (session, signal) => {
    const value = await tool(TOOL.tabs, { action: 'list', session, scope: 'agent' }, { signal });
    // Solo las pestañas de la ventana del agente: `list` sin `scope` también devuelve las personales.
    return (Array.isArray(value?.tabs) ? value.tabs : []).filter((tab) => tab.scope === undefined || tab.scope === 'agent')
      .map(({ tabId, title, url, active }) => ({ tabId, title: title ?? '', url: url ?? '', active: active === true }));
  };
  const ensureSession = async ({ session, conversationId }, signal) => {
    if (session !== undefined && session !== '') return { id: requireSession(session), created: false };
    if (typeof conversationId !== 'string' || !CONVERSATION_RE.test(conversationId)) throw new ControlError('invalid', 'conversación inválida');
    const started = await tool(TOOL.session, { action: 'start' }, { owner: conversationId, signal });
    return { id: requireSession(started?.sessionId), created: true };
  };

  const activity = (id, kind, detail) => native?.recordUserActivity?.(id, kind, detail);
  const inspector = (method, fields) => async (payload, signal) => {
    const id = direct(payload.session, signal);
    for (const [name, value] of Object.entries(payload)) {
      if (name !== 'session' && (!Object.hasOwn(fields, name) || !fields[name](value))) throw new ControlError('invalid', `Parámetro inválido: ${name}`);
    }
    if (method === 'elementAt' && (payload.x === undefined || payload.y === undefined)) throw new ControlError('invalid', 'Se requieren x e y.');
    if (method === 'networkDetail' && payload.requestId === undefined) throw new ControlError('invalid', 'Se requiere requestId.');
    if (typeof native[method] !== 'function') throw new ControlError('unsupported', 'Inspector no disponible.');
    const { session, ...options } = payload;
    return nativeCall(() => native[method](id, options));
  };
  const integer = (min, max) => (n) => Number.isSafeInteger(n) && n >= min && n <= max;
  const short = (max) => (value) => typeof value === 'string' && value.trim() !== '' && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value);
  const tabId = integer(0, Number.MAX_SAFE_INTEGER);
  const limit = integer(1, 100);
  const unit = (value) => Number.isFinite(value) && value >= 0 && value <= 1;
  const handlers = {
    async status() {
      return { ready: defs.has(TOOL.session) || reveal(), live: Boolean(native), personalBrowsers: personalBrowsers() };
    },
    async 'personal-browsers'() { return { personalBrowsers: personalBrowsers() }; },
    'element-at': inspector('elementAt', { x: unit, y: unit }),
    'inspector-summary': inspector('inspectorSummary', { tabId }),
    console: inspector('inspectorConsole', { level: (v) => ['error', 'warning', 'info', 'log', 'exception', 'debug'].includes(v), limit, since: tabId }),
    'console-clear': inspector('clearConsole', {}),
    network: inspector('inspectorNetwork', { filter: short(300), status: integer(100, 599), failedOnly: (v) => typeof v === 'boolean', limit }),
    'network-detail': inspector('networkDetail', { requestId: short(128) }),
    storage: inspector('inspectorStorage', { tabId, frame: (v) => tabId(v) || short(200)(v) }),
    'page-info': inspector('pageInfo', { tabId }),
    async security({ session, tabId }, signal) {
      const id = direct(session, signal);
      if (typeof native.security !== 'function') throw new ControlError('unsupported', 'diagnóstico de certificado no disponible');
      return nativeCall(() => native.security(id, tabId));
    },
    async permissions({ session, tabId }, signal) {
      const id = direct(session, signal);
      if (typeof native.permissions !== 'function') throw new ControlError('unsupported', 'diagnóstico de permisos no disponible');
      return nativeCall(() => native.permissions(id, tabId));
    },
    async ['open-user']({ url, browser, session }, signal) {
      if (browser !== undefined && !PERSONAL_BROWSERS.includes(browser)) throw new ControlError('invalid', 'Navegador personal desconocido.');
      const id = session === undefined ? undefined : requireSession(session);
      if (signal?.aborted) throw new ControlError('aborted', 'La apertura se canceló.');
      let target;
      try { target = validatePersonalBrowserUrl(url); }
      catch { throw new ControlError('invalid', 'Indica una URL http:// o https:// completa y sin credenciales.'); }
      try {
        const result = browser === undefined ? await openUser(target) : await openUser(target, { browser });
        if (id) activity(id, 'open-user', target);
        return { ...result, controllable: false };
      } catch (error) { throw new ControlError('browser', firstLine(error)); }
    },
    /**
     * Entrada directa del panel, en orden: mouse (down/up/move), rueda, teclas y texto con el punto como
     * fracción de la vista. Un lote por pedido (los movimientos se agrupan en el cliente).
     */
    async input({ session, events }, signal) {
      const id = direct(session, signal);
      if (!Array.isArray(events) || events.length === 0) return {};
      if (events.length > LIMITS.inputBatch) throw new ControlError('invalid', `máximo ${LIMITS.inputBatch} eventos por pedido`);
      for (const event of events) {
        if (!event || typeof event !== 'object') throw new ControlError('invalid', 'entrada inválida');
        if (event.type === 'text' && typeof event.text === 'string' && event.text.length > LIMITS.pasteText) {
          throw new ControlError('invalid', `el texto supera ${LIMITS.pasteText} caracteres`);
        }
        if (signal?.aborted) break;
        await nativeCall(() => native.input(id, event));
      }
      return {};
    },
    /** Área de página = la vista del panel (en píxeles CSS) y la densidad del monitor. */
    async viewport({ session, width, height, dpr }, signal) {
      const id = direct(session, signal);
      const w = Number(width);
      const hgt = Number(height);
      if (!Number.isFinite(w) || !Number.isFinite(hgt) || w <= 0 || hgt <= 0) throw new ControlError('invalid', 'tamaño inválido');
      return nativeCall(() => native.resize(id, { width: w, height: hgt, ...(dpr !== undefined ? { dpr } : {}) }));
    },
    /** Servidores locales que levantó el agente en esta conversación (para abrirlos con un clic). */
    async servers({ conversationId }) {
      if (typeof conversationId !== 'string' || !CONVERSATION_RE.test(conversationId)) throw new ControlError('invalid', 'conversación inválida');
      const found = servers ? await servers.find(conversationId) : [];
      // Las páginas del proyecto (index.html primero), para abrirlas sin servidor propio.
      const view = project ? await projectSnapshot(project, conversationId).catch(() => null) : null;
      const pages = view?.entries.slice(0, 20) ?? [];
      return {
        servers: found.map(({ url, port, label, jobId, mine }) => ({ url, port, ...(label ? { label: String(label).slice(0, 120) } : {}), ...(jobId ? { jobId } : {}), ...(mine ? { mine: true } : {}) })),
        ...(pages.some(isIndexPage) ? { project: { entries: pages, id: view.id, origin: view.origin } } : {}),
      };
    },
    /**
     * «Vista del proyecto»: sirve la carpeta de la conversación por HTTP local (127.0.0.1, solo lectura,
     * con recarga en vivo) y devuelve la dirección de la página. Solo páginas que el propio escaneo
     * encontró: nunca una ruta arbitraria que mande el cliente.
     */
    async 'project-open'({ conversationId, entry, projectId }) {
      if (typeof conversationId !== 'string' || !CONVERSATION_RE.test(conversationId)) throw new ControlError('invalid', 'conversación inválida');
      if (!project) throw new ControlError('unsupported', 'esta instalación no sirve proyectos');
      const view = await projectSnapshot(project, conversationId);
      if (projectId !== undefined && projectId !== view.id) throw new ControlError('invalid', 'Cambió la carpeta del chat. Vuelve a abrir la vista del proyecto.');
      const page = entry === undefined ? view.entries.find(isIndexPage) : view.entries.find((candidate) => candidate === entry);
      if (!page) throw new ControlError('not_found', 'el proyecto no tiene esa página HTML');
      const origin = await view.serve();
      return { url: `${origin}/${page.split('/').map(encodeURIComponent).join('/')}`, entry: page };
    },
    /**
     * «Borrar datos de navegación»: cierra el navegador interno y borra su perfil (cookies, inicios de
     * sesión, historial, caché). Pide `confirm: true` explícito: corta lo que el agente esté haciendo.
     */
    async 'reset-data'({ confirm }) {
      if (!native?.resetProfile) throw new ControlError('unsupported', 'este navegador no permite borrar sus datos desde el panel');
      if (confirm !== true) throw new ControlError('invalid', 'falta confirmar el borrado');
      const result = await nativeCall(() => native.resetProfile());
      // El plugin todavía cree vivas esas sesiones (las olvida recién cuando un comando le contesta que no
      // existen): se cierran también ahí, así el panel y el agente dejan de verlas.
      for (const id of Array.isArray(result?.sessions) ? result.sessions : []) {
        await tool(TOOL.session, { action: 'stop', session: id }).catch(() => {});
      }
      return { cleared: true, closed: Array.isArray(result?.sessions) ? result.sessions.length : 0 };
    },
    /** Enlace http(s) bajo un punto de la vista, para el menú del clic derecho. */
    async 'link-at'({ session, x, y }, signal) {
      const id = direct(session, signal);
      if (typeof native.linkAt !== 'function') throw new ControlError('unsupported', 'este navegador no identifica enlaces');
      const fx = fraction(x);
      const fy = fraction(y);
      if (fx === undefined || fy === undefined) throw new ControlError('invalid', 'punto fuera de la vista');
      return nativeCall(() => native.linkAt(id, { x: fx, y: fy }));
    },
    /** Ctrl+F del panel: busca en la página activa y selecciona la coincidencia. */
    async find({ session, query, direction }, signal) {
      const id = direct(session, signal);
      if (typeof native.find !== 'function') throw new ControlError('unsupported', 'este navegador no busca en la página');
      if (typeof query !== 'string' || query.length > 200) throw new ControlError('invalid', 'texto de búsqueda inválido');
      const way = direction === 'previous' || direction === 'start' ? direction : 'next';
      return nativeCall(() => native.find(id, { query, direction: way }));
    },
    /** Lo seleccionado en la página, para Ctrl+C en la vista. */
    async copy({ session }, signal) {
      const id = direct(session, signal);
      return { text: await nativeCall(() => native.selection(id)) };
    },
    /** Botón «Captura» del panel: la vista activa en PNG (base64), sin pasar por el agente ni guardar archivos. */
    async capture({ session }, signal) {
      const id = direct(session, signal);
      if (typeof native.capture !== 'function') throw new ControlError('unsupported', 'este navegador no hace capturas desde el panel');
      const shot = await nativeCall(() => native.capture(id));
      if (!shot?.data) throw new ControlError('empty', 'la página no devolvió imagen; prueba de nuevo cuando termine de cargar');
      return { data: shot.data, mediaType: 'image/png', width: shot.width, height: shot.height, url: shot.url, title: shot.title };
    },
    /** Respuesta a un confirm/prompt que la página está esperando. */
    async dialog({ session, accept, text }, signal) {
      const id = direct(session, signal);
      if (text !== undefined && (typeof text !== 'string' || text.length > LIMITS.text)) throw new ControlError('invalid', 'respuesta inválida');
      return { answered: await nativeCall(() => native.answerDialog(id, { accept: accept === true, text })) };
    },
    /** «Listo» o «No puedo» a un pedido de ayuda del agente (bsk_assist request-help). */
    async help({ session, requestId, done, note }, signal) {
      const userNote = helpNote(note);
      const id = direct(session, signal);
      if (requestId !== undefined && (typeof requestId !== 'string' || !SESSION_RE.test(requestId))) throw new ControlError('invalid', 'pedido inválido');
      if (typeof native.answerHelp !== 'function') throw new ControlError('unsupported', 'este navegador no recibe pedidos de ayuda');
      return { answered: await nativeCall(() => native.answerHelp(id, { requestId, done: done === true, ...(userNote ? { note: userNote } : {}) })) };
    },
    async start({ conversationId, url }, signal) {
      if (typeof conversationId !== 'string' || !CONVERSATION_RE.test(conversationId)) throw new ControlError('invalid', 'conversación inválida');
      let address;
      if (url !== undefined && url !== '') {
        const normalized = normalizeAddress(url);
        if (normalized.error) throw new ControlError('invalid', normalized.error);
        address = normalized.url;
      }
      const value = await tool(TOOL.session, { action: 'start', ...(address ? { url: address } : {}) }, { owner: conversationId, signal });
      return { session: value?.sessionId, url: value?.url ?? address };
    },
    async navigate({ session, url }, signal) {
      const normalized = normalizeAddress(url);
      if (normalized.error) throw new ControlError('invalid', normalized.error);
      // Alcanza con el DOM: la vista se actualiza sola con las capturas siguientes.
      const value = await tool(TOOL.page, { action: 'navigate', session: requireSession(session), url: normalized.url, waitUntil: 'domcontentloaded', timeoutMs: 30000 }, { signal });
      const finalUrl = value?.url ?? value?.finalUrl ?? normalized.url;
      activity(session, 'navigate', finalUrl);
      return { url: finalUrl };
    },
    async history({ session, step, hard }, signal) {
      if (step === 'stop') {
        // «Detener» va directo: si esperara en la fila, quedaría detrás de la misma carga que quiere cortar.
        const id = direct(session, signal);
        await nativeCall(() => native.stopLoading(id));
        activity(id, 'history', step);
        return {};
      }
      if (!['back', 'forward', 'reload'].includes(step)) throw new ControlError('invalid', 'paso de historial inválido');
      // `commit`: una página que vuelve de la caché de historial no dispara `load` y la espera colgaba 30 s.
      // `hard` solo en recargar: Mayús+F5 y Ctrl+Mayús+R saltan la caché, como en un navegador.
      await tool(TOOL.page, {
        action: step,
        session: requireSession(session),
        waitUntil: 'commit',
        timeoutMs: 15000,
        ...(step === 'reload' && hard === true ? { hard: true } : {}),
      }, { signal });
      activity(session, 'history', step);
      return {};
    },
    async click({ session, x, y, double, button, modifiers }, signal) {
      const id = requireSession(session);
      const fx = fraction(x);
      const fy = fraction(y);
      if (fx === undefined || fy === undefined) throw new ControlError('invalid', 'punto fuera de la vista');
      const hit = await evaluate(id, pointProbeScript(fx, fy), signal);
      if (!hit || typeof hit.selector !== 'string') throw new ControlError('empty', 'no hay nada en ese punto');
      const mouseButton = button === 'middle' || button === 'right' ? button : 'left';
      const mods = Array.isArray(modifiers) ? modifiers.filter((name) => name === 'alt' || name === 'ctrl' || name === 'meta' || name === 'shift') : [];
      // Un control (enlace, botón, campo) recibe un clic real; una superficie grande sin control, un clic
      // sintético en el punto exacto (el real caería en su centro). El clic del medio o con Ctrl va siempre
      // al clic real: así un enlace se abre en otra pestaña, igual que en la vista en vivo.
      if (hit.control || !hit.big || hit.editable || mouseButton !== 'left' || mods.length > 0) {
        await tool(TOOL.interact, {
          action: 'click',
          session: id,
          target: hit.selector,
          ...(double ? { clickCount: 2 } : {}),
          ...(mouseButton !== 'left' ? { button: mouseButton } : {}),
          ...(mods.length ? { modifiers: mods } : {}),
        }, { signal });
      } else {
        await evaluate(id, pointClickScript(hit.x, hit.y), signal);
        await agentTabs(id, signal);
      }
      activity(id, 'click');
      return { tag: hit.tag, editable: hit.editable, frame: hit.frame };
    },
    async wheel({ session, dx = 0, dy = 0 }, signal) {
      const clamp = (value) => Math.max(-LIMITS.wheel, Math.min(LIMITS.wheel, Number(value) || 0));
      const deltaX = clamp(dx);
      const deltaY = clamp(dy);
      if (deltaX === 0 && deltaY === 0) return {};
      await tool(TOOL.interact, { action: 'wheel', session: requireSession(session), deltaX, deltaY }, { signal });
      activity(session, 'scroll');
      return {};
    },
    async key({ session, key }, signal) {
      const normalized = normalizeKey(key);
      if (!normalized) throw new ControlError('invalid', 'tecla no admitida');
      await tool(TOOL.interact, { action: 'press', session: requireSession(session), key: normalized }, { signal });
      return {};
    },
    async text({ session, text }, signal) {
      const id = requireSession(session);
      if (typeof text !== 'string' || text === '') return {};
      if (text.length > LIMITS.text) throw new ControlError('invalid', `el texto supera ${LIMITS.text} caracteres`);
      // Lo corto se teclea de verdad (eventos de teclado reales); lo largo se inserta como un pegado.
      if (text.length <= LIMITS.pressText && !/[\r\n\t]/u.test(text)) {
        for (const char of text) await tool(TOOL.interact, { action: 'press', session: id, key: char }, { signal });
        return { typed: text.length };
      }
      const inserted = await evaluate(id, insertTextScript(text), signal);
      if (!inserted?.ok) throw new ControlError('no-focus', 'haz clic en un campo de la página antes de escribir');
      await agentTabs(id, signal); // refresca la vista enseguida
      return { typed: text.length };
    },
    async tabs({ session }, signal) {
      return { tabs: await agentTabs(requireSession(session), signal) };
    },
    async 'user-tabs'({ session, conversationId, groupBy }, signal) {
      // Solo el panel recibe las pestañas personales; la lectura SNSS no necesita Chromium.
      const id = native?.userTabs ? session : (await ensureSession({ session, conversationId }, signal)).id;
      const value = native?.userTabs
        ? { tabs: await nativeCall(async () => native.userTabs()) }
        : await tool(TOOL.tabs, { action: 'list', session: id, scope: 'user' }, { signal });
      const folders = groupUserTabs(value?.tabs, groupBy === 'domain' ? 'domain' : 'window');
      const total = folders.reduce((sum, folder) => sum + folder.count, 0);
      return { ...(id !== undefined ? { session: id } : {}), folders, total };
    },
    async 'import-tabs'({ session, conversationId, items, mode = 'copy', folderName }, signal) {
      if (mode !== 'copy' && mode !== 'borrow' && mode !== 'folder') throw new ControlError('invalid', 'modo de importación inválido');
      if (!Array.isArray(items) || items.length === 0) throw new ControlError('invalid', 'selecciona al menos una pestaña para importar');
      if (items.length > LIMITS.importTabs) throw new ControlError('invalid', `máximo ${LIMITS.importTabs} pestañas por importación`);
      const defaultFolder = typeof folderName === 'string' && folderName.trim() !== '' ? folderName.trim() : null;
      const prepared = items.map((item) => {
        if (!item || typeof item !== 'object') throw new ControlError('invalid', 'pestaña inválida');
        const rawFolder = typeof item.folderName === 'string' && item.folderName.trim() !== ''
          ? item.folderName.trim()
          : (typeof item.folder === 'string' && item.folder.trim() !== '' ? item.folder.trim() : defaultFolder);
        const title = typeof item.title === 'string' ? item.title.trim() : '';
        if (mode === 'borrow') {
          if (!Number.isSafeInteger(item.tabId)) throw new ControlError('invalid', 'pestaña inválida para traer');
          const url = typeof item.url === 'string' ? item.url.trim() : '';
          return { tabId: item.tabId, url, title, folder: rawFolder };
        }
        const rawUrl = String(item.url ?? '').trim();
        const normalized = normalizeAddress(rawUrl);
        if (normalized.error || !/^https?:\/\//iu.test(rawUrl)) {
          throw new ControlError('invalid', normalized.error || 'solo se importan direcciones http o https');
        }
        return {
          ...(Number.isSafeInteger(item.tabId) ? { tabId: item.tabId } : {}),
          url: normalized.url,
          title,
          folder: rawFolder,
        };
      });
      const { id } = await ensureSession({ session, conversationId }, signal);
      if (mode === 'folder') {
        const initialItem = prepared.find((p) => extractHost(p.url) !== 'web.whatsapp.com') || prepared[0];
        const before = await agentTabs(id, signal);
        if (before.length === 0) {
          await tool(TOOL.tabs, { action: 'create', session: id, url: initialItem.url, active: true }, { signal });
        } else {
          await tool(TOOL.page, { action: 'navigate', session: id, url: initialItem.url, waitUntil: 'domcontentloaded', timeoutMs: 30000 }, { signal });
        }
        const after = await agentTabs(id, signal);
        const activeAgentTab = after.find((t) => t.active) || after[0];
        const imported = prepared.map((entry, idx) => ({
          tabId: entry === initialItem && activeAgentTab ? activeAgentTab.tabId : (entry.tabId ?? -(idx + 1)),
          url: entry.url,
          title: entry.title || entry.url,
          folder: entry.folder,
          folderName: entry.folder,
          active: entry === initialItem,
          virtual: entry !== initialItem,
        }));
        activity(id, 'import-tabs', imported.length);
        return { session: id, imported, folderName: defaultFolder, tabs: after };
      }
      const before = await agentTabs(id, signal);
      const blankTabId = before.length === 1 && isBlankTabUrl(before[0].url) ? before[0].tabId : undefined;
      const imported = [];
      for (let i = 0; i < prepared.length; i += 1) {
        const entry = prepared[i];
        if (mode === 'borrow' && native) {
          // El navegador interno no puede llevarse una pestaña de otro navegador: la abre con su dirección.
          const normalized = normalizeAddress(entry.url);
          if (normalized.error) throw new ControlError('invalid', normalized.error);
          const res = await tool(TOOL.tabs, { action: 'create', session: id, url: normalized.url, active: i === 0 }, { signal });
          imported.push({ ...(Number.isSafeInteger(res?.tabId) ? { tabId: res.tabId } : {}), url: res?.url ?? normalized.url, title: entry.title, folder: entry.folder, folderName: entry.folder, borrowed: true });
        } else if (mode === 'borrow') {
          const res = await tool(TOOL.tabs, { action: 'borrow', session: id, tabId: entry.tabId }, { signal });
          imported.push({ tabId: res?.tabId ?? entry.tabId, url: entry.url, title: entry.title, folder: entry.folder, folderName: entry.folder, borrowed: true });
        } else {
          const res = await tool(TOOL.tabs, { action: 'create', session: id, url: entry.url, active: i === 0 }, { signal });
          imported.push({ ...(Number.isSafeInteger(res?.tabId) ? { tabId: res.tabId } : {}), url: res?.url ?? entry.url, title: entry.title, folder: entry.folder, folderName: entry.folder });
        }
      }
      if (mode === 'borrow' && imported.length > 0 && Number.isSafeInteger(imported[0].tabId)) {
        await tool(TOOL.tabs, { action: 'select', session: id, tabId: imported[0].tabId }, { signal }).catch(() => {});
      }
      if (blankTabId !== undefined && imported.length > 0 && !imported.some((entry) => entry.tabId === blankTabId)) {
        await tool(TOOL.tabs, { action: 'close', session: id, tabId: blankTabId }, { signal }).catch(() => {});
      }
      activity(id, 'import-tabs', imported.length);
      return { session: id, imported, folderName: defaultFolder, tabs: await agentTabs(id, signal) };
    },
    async tab({ session, op, tabId, url }, signal) {
      const id = requireSession(session);
      if (op === 'create') {
        let address;
        if (url !== undefined && url !== '') {
          const normalized = normalizeAddress(url);
          if (normalized.error) throw new ControlError('invalid', normalized.error);
          address = normalized.url;
        }
        await tool(TOOL.tabs, { action: 'create', session: id, active: true, ...(address ? { url: address } : {}) }, { signal });
      } else if (op === 'select' || op === 'close' || op === 'borrow' || op === 'return') {
        if (!Number.isSafeInteger(tabId)) throw new ControlError('invalid', 'pestaña inválida');
        await tool(TOOL.tabs, { action: op, session: id, tabId }, { signal });
      } else {
        throw new ControlError('invalid', 'operación de pestaña inválida');
      }
      activity(id, 'tab', op);
      return { tabs: await agentTabs(id, signal) };
    },
    async fit({ session, width, height }, signal) {
      const id = requireSession(session);
      const w = Number(width);
      const hgt = Number(height);
      if (!Number.isFinite(w) || !Number.isFinite(hgt) || w <= 0 || hgt <= 0) throw new ControlError('invalid', 'tamaño inválido');
      // El navegador interno no tiene ventana: el área de página es exactamente la pedida.
      if (native && native.has(id)) return nativeCall(() => native.resize(id, { width: w, height: hgt }));
      const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
      // Medido en Windows: la captura (área de página) sale ~26 px más angosta que la ventana pedida.
      const size = { width: clamp(w + FIT.frame, FIT.minWidth, FIT.maxWidth), height: clamp(hgt + FIT.chrome, FIT.minHeight, FIT.maxHeight) };
      await tool(TOOL.assist, { action: 'resize', session: id, ...size }, { signal });
      await agentTabs(id, signal); // refresca la vista con el tamaño nuevo
      return size;
    },
    async stop({ session }, signal) {
      await tool(TOOL.session, { action: 'stop', session: requireSession(session) }, { signal });
      return {};
    },
  };

  return {
    methods: Object.keys(handlers),
    async handle(method, payload = {}, signal) {
      const name = typeof method === 'string' && method.startsWith(METHOD_PREFIX) ? method.slice(METHOD_PREFIX.length) : undefined;
      const handler = name !== undefined && Object.hasOwn(handlers, name) ? handlers[name] : undefined;
      if (!handler) throw new ControlError('unknown', 'operación desconocida');
      return panelExecution.run(true, () => handler(payload && typeof payload === 'object' ? payload : {}, signal));
    },
  };
}

/** Ruta HTTP con el mismo sobre RPC que las demás rutas del perfil (`client-request` → `server-response`). */
export function createControlFetch(control) {
  return async (request) => {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response('Expected JSON', { status: 415 });
    let body;
    try { body = await request.json(); } catch { return new Response('Invalid JSON', { status: 400 }); }
    if (body?.type !== 'client-request' || typeof body.rpcId !== 'string' || typeof body.method !== 'string') return new Response('Invalid RPC envelope', { status: 400 });
    let result;
    try {
      result = { ok: true, value: await control.handle(body.method, body.payload, request.signal) };
    } catch (error) {
      result = { ok: false, error: { code: error?.code ?? 'error', message: firstLine(error) } };
    }
    return Response.json({ type: 'server-response', rpcId: body.rpcId, result });
  };
}

/**
 * Un mensaje de la vista en vivo: [u32 largo del encabezado][encabezado JSON][u32 largo de datos][datos].
 * Los cuadros llevan el JPEG en binario (sin base64 ni JSON gigante); el resto de los eventos, sin datos.
 */
export function encodeStreamMessage(header, data) {
  const head = Buffer.from(JSON.stringify(header), 'utf8');
  const payload = data ? Buffer.from(data) : Buffer.alloc(0);
  const out = Buffer.allocUnsafe(8 + head.length + payload.length);
  out.writeUInt32BE(head.length, 0);
  head.copy(out, 4);
  out.writeUInt32BE(payload.length, 4 + head.length);
  payload.copy(out, 8 + head.length);
  return new Uint8Array(out.buffer, out.byteOffset, out.length);
}

/**
 * GET /api/dsh-browser/stream?session=<id>: la pestaña activa en vivo (screencast de CDP) más pestañas,
 * carga y diálogos. Con contrapresión: el host lee el próximo mensaje cuando el anterior salió, y
 * mientras tanto se guarda solo el último cuadro; así una conexión lenta salta cuadros en vez de
 * acumular retraso. Se corta cuando el panel se va o la sesión se cierra.
 */
export function createStreamFetch(native, { heartbeatMs = 15000 } = {}) {
  return async (request) => {
    if (!native) return new Response('este navegador no transmite en vivo', { status: 404 });
    const session = new URL(request.url).searchParams.get('session') ?? '';
    if (!SESSION_RE.test(session)) return new Response('sesión inválida', { status: 400 });
    if (!native.has(session)) return new Response('el navegador se cerró', { status: 410 });
    const events = [];
    let frame = null;
    let wake = null;
    let finished = false;
    let unsubscribe;
    let heartbeat;
    const notify = () => {
      const resume = wake;
      wake = null;
      resume?.();
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      clearInterval(heartbeat);
      try { unsubscribe?.(); } catch { /* nada */ }
      notify();
    };
    const body = new ReadableStream({
      start(controller) {
        try {
          unsubscribe = native.subscribe(session, (event) => {
            if (finished) return;
            if (event?.type === 'frame') frame = event;
            else events.push(event);
            notify();
          });
        } catch (error) {
          finished = true;
          controller.error(error);
          return;
        }
        heartbeat = setInterval(() => { events.push({ type: 'ping' }); notify(); }, heartbeatMs);
        heartbeat.unref?.();
        request.signal?.addEventListener('abort', finish, { once: true });
      },
      async pull(controller) {
        while (!finished && events.length === 0 && frame === null) await new Promise((resolve) => { wake = resolve; });
        if (events.length) {
          const event = events.shift();
          controller.enqueue(encodeStreamMessage(event));
          if (event?.type === 'closed') {
            finish();
            controller.close();
          }
          return;
        }
        if (frame) {
          const { data, ...header } = frame;
          frame = null;
          controller.enqueue(encodeStreamMessage(header, Buffer.from(String(data ?? ''), 'base64')));
          return;
        }
        controller.close();
      },
      cancel: finish,
    }, { highWaterMark: 0 });
    // Sin compresión: el servidor web de DSH comprime con gzip todo lo que `compressible` acepta (también
    // application/octet-stream), y gzip retiene los mensajes chicos en su búfer y traba la contrapresión.
    // `no-transform` lo excluye; el tipo propio tampoco figura como comprimible.
    return new Response(body, {
      status: 200,
      headers: { 'content-type': STREAM_CONTENT_TYPE, 'cache-control': 'no-store, no-transform', 'x-content-type-options': 'nosniff' },
    });
  };
}

/** Ruta del WebSocket de la vista en vivo (la que usa el panel; el stream de arriba queda de respaldo). */
export const LIVE_SOCKET_PATH = '/api/dsh-browser/live';

/**
 * Vista en vivo por WebSocket, con los mismos mensajes que el stream. Un `fetch` que no termina ocupa una
 * de las 6 conexiones por servidor que el navegador permite en HTTP/1.1; con las que DSH ya tiene abiertas
 * (eventos, recarga en caliente, observación) eran las 6, y todas las demás peticiones quedaban en cola:
 * con el Navegador abierto la interfaz entera se congelaba (en vivo, 3080). Un WebSocket no usa ese cupo.
 * Si el cliente se atrasa, solo se guarda el último cuadro; los demás eventos no se pierden.
 * @param {object} native la vía nativa del runner (`subscribe`, `has`).
 * @param {{ WebSocketServer: any, heartbeatMs?: number }} options
 */
export function createLiveSocket(native, { WebSocketServer, heartbeatMs = 15000 }) {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
  const sockets = new Set();
  const serve = (ws, session) => {
    sockets.add(ws);
    let frame = null;
    let sending = false;
    let unsubscribe;
    let heartbeat;
    const sendFrame = () => {
      if (sending || frame === null || ws.readyState !== 1) return;
      const { data, ...header } = frame;
      frame = null;
      sending = true;
      ws.send(encodeStreamMessage(header, Buffer.from(String(data ?? ''), 'base64')), () => { sending = false; sendFrame(); });
    };
    const finish = () => {
      clearInterval(heartbeat);
      try { unsubscribe?.(); } catch { /* nada */ }
      unsubscribe = undefined;
      sockets.delete(ws);
    };
    ws.on('close', finish);
    ws.on('error', finish);
    try {
      unsubscribe = native.subscribe(session, (event) => {
        if (ws.readyState !== 1) return;
        if (event?.type === 'frame') {
          frame = event;
          sendFrame();
          return;
        }
        ws.send(encodeStreamMessage(event));
        if (event?.type === 'closed') ws.close(1000, 'closed');
      });
    } catch {
      ws.close(1011, 'subscribe');
      return;
    }
    heartbeat = setInterval(() => { if (ws.readyState === 1) ws.ping(); }, heartbeatMs);
    heartbeat.unref?.();
  };
  return {
    /** Atiende un upgrade ya autorizado por DSH (sesión de la persona y mismo origen). */
    handleUpgrade(req, socket, head) {
      const session = new URL(req.url ?? '/', 'http://x').searchParams.get('session') ?? '';
      const status = !native ? 404 : !SESSION_RE.test(session) ? 400 : !native.has(session) ? 410 : 0;
      if (status) {
        rejectUpgrade(socket, status);
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => serve(ws, session));
    },
    close() {
      for (const ws of sockets) ws.terminate();
      sockets.clear();
      wss.close();
    },
  };
}

/** Contesta un upgrade rechazado con su estado HTTP y cierra el socket. */
export function rejectUpgrade(socket, status) {
  const text = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 410: 'Gone' }[status] ?? 'Error';
  try { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch { /* nada */ }
  socket.destroy();
}
