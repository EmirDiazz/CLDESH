// Funciones puras del navegador interno (sin estado del runner): lector SNSS de las pestañas del navegador
// personal, ejecutable, lectura de flags del protocolo de bsk, guardas de navegación, observación por páginas,
// redacción de secretos y teclas. Salieron de headless-runner.js, que las reexporta igual que antes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOOL } from './tool-names.js';
import { isBlankTabUrl } from './control.js';

/**
 * Decodifica un archivo binario `Session_*` (formato SNSS de Chromium) y devuelve las pestañas
 * abiertas con su `windowId`, `tabId`, `index`, `url`, `title` y `active`.
 */
export function parseSnssSessionBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return [];
  if (buf.subarray(0, 4).toString('ascii') !== 'SNSS') return [];

  const tabs = new Map();
  const closedWindows = new Set();
  const selectedTabIndexByWindow = new Map();

  const ensureTab = (id) => {
    let tab = tabs.get(id);
    if (!tab) {
      tab = { tabId: id, windowId: 0, index: 0, navs: new Map(), selectedNav: -1, closed: false };
      tabs.set(id, tab);
    }
    return tab;
  };

  let offset = 8;
  while (offset + 2 <= buf.length) {
    let size = buf.readUInt16LE(offset);
    offset += 2;
    if (size === 0xffff) {
      if (offset + 4 > buf.length) break;
      size = buf.readUInt32LE(offset);
      offset += 4;
    }
    if (size === 0 || offset + size > buf.length) break;
    const cmd = buf.readUInt8(offset);
    const payload = buf.subarray(offset + 1, offset + size);
    offset += size;

    if (cmd === 0 && payload.length >= 8) {
      // kCommandSetTabWindow(window_id, tab_id)
      const winId = payload.readInt32LE(0);
      const tabId = payload.readInt32LE(4);
      const t = ensureTab(tabId);
      t.windowId = winId;
      t.closed = false;
      closedWindows.delete(winId);
    } else if (cmd === 2 && payload.length >= 8) {
      // kCommandSetTabIndexInWindow(tab_id, index)
      const tabId = payload.readInt32LE(0);
      const idx = payload.readInt32LE(4);
      ensureTab(tabId).index = idx;
    } else if (cmd === 6 && payload.length >= 16) {
      // kCommandUpdateTabNavigation(pickle: size, tab_id, nav_index, url, title_utf16, ...)
      let p = 4;
      const tabId = payload.readInt32LE(p); p += 4;
      const navIdx = payload.readInt32LE(p); p += 4;
      const urlLen = payload.readUInt32LE(p); p += 4;
      if (urlLen > 65536 || p + urlLen > payload.length) continue;
      const url = payload.subarray(p, p + urlLen).toString('utf8');
      p += Math.ceil(urlLen / 4) * 4;
      let title = '';
      if (p + 4 <= payload.length) {
        const titleChars = payload.readUInt32LE(p); p += 4;
        const titleBytes = titleChars * 2;
        if (titleChars <= 32768 && p + titleBytes <= payload.length) {
          title = payload.subarray(p, p + titleBytes).toString('utf16le');
        }
      }
      const t = ensureTab(tabId);
      t.navs.set(navIdx, { url, title });
      t.closed = false;
    } else if (cmd === 7 && payload.length >= 8) {
      // kCommandSetSelectedNavigationIndex(tab_id, index)
      const tabId = payload.readInt32LE(0);
      const navIdx = payload.readInt32LE(4);
      ensureTab(tabId).selectedNav = navIdx;
    } else if (cmd === 8 && payload.length >= 8) {
      // kCommandSetSelectedTabInIndex(window_id, index)
      const winId = payload.readInt32LE(0);
      const tabIdx = payload.readInt32LE(4);
      selectedTabIndexByWindow.set(winId, tabIdx);
    } else if (cmd === 16 && payload.length >= 4) {
      // kCommandTabClosed(tab_id)
      const tabId = payload.readInt32LE(0);
      ensureTab(tabId).closed = true;
    } else if (cmd === 17 && payload.length >= 4) {
      // kCommandWindowClosed(window_id)
      const winId = payload.readInt32LE(0);
      closedWindows.add(winId);
    }
  }

  const byWindow = new Map();
  for (const t of tabs.values()) {
    if (t.closed || !t.windowId || closedWindows.has(t.windowId) || t.navs.size === 0) continue;
    const navKeys = [...t.navs.keys()].sort((a, b) => a - b);
    const chosenKey = t.navs.has(t.selectedNav) ? t.selectedNav : navKeys.at(-1);
    const nav = t.navs.get(chosenKey);
    if (!nav?.url || isBlankTabUrl(nav.url)) continue;
    if (!byWindow.has(t.windowId)) byWindow.set(t.windowId, []);
    byWindow.get(t.windowId).push({
      tabId: t.tabId,
      windowId: t.windowId,
      index: t.index,
      url: nav.url,
      title: nav.title || nav.url,
      active: false,
      scope: 'user',
    });
  }

  const out = [];
  for (const [winId, winTabs] of byWindow.entries()) {
    winTabs.sort((a, b) => a.index - b.index || a.tabId - b.tabId);
    const activeIdx = selectedTabIndexByWindow.get(winId) ?? 0;
    let marked = false;
    for (let i = 0; i < winTabs.length; i += 1) {
      if (winTabs[i].index === activeIdx && !marked) {
        winTabs[i].active = true;
        marked = true;
      }
      out.push(winTabs[i]);
    }
    if (!marked && winTabs.length > 0) winTabs[0].active = true;
  }
  return out;
}

/**
 * Busca y lee las pestañas abiertas del navegador principal del usuario desde `Sessions/Session_*`
 * en disco (Comet, Chrome, Edge, Brave), sin abrir ventanas ni requerir extensión.
 */
export function readUserBrowserTabs(options = {}) {
  const localAppData = options.localAppData || process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roots = options.userDataRoots || [
    path.join(localAppData, 'Perplexity', 'Comet', 'User Data'),
    path.join(localAppData, 'Google', 'Chrome', 'User Data'),
    path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data'),
    path.join(localAppData, 'Microsoft', 'Edge', 'User Data'),
  ];

  const tabs = [];
  const sources = new Set();
  const browserNames = /^(comet|chrome|brave-browser|edge)$/iu;
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const family = [path.basename(root), path.basename(path.dirname(root))].find((part) => browserNames.test(part));
    const browser = (family ?? path.basename(root)).toLowerCase().replace(/^brave-browser$/u, 'brave');
    let profiles = ['Default'];
    try {
      const entries = fs.readdirSync(root, { withFileTypes: true });
      profiles = entries
        .filter((e) => e.isDirectory() && (e.name === 'Default' || /^Profile \d+$/u.test(e.name)))
        .map((e) => e.name);
    } catch { /* ignorar */ }

    for (const prof of profiles) {
      const candidates = [];
      const source = JSON.stringify([browser, prof]);
      if (sources.has(source)) continue;
      const sessDir = path.join(root, prof, 'Sessions');
      if (!fs.existsSync(sessDir)) continue;
      let files = [];
      try {
        files = fs.readdirSync(sessDir).filter((f) => f.startsWith('Session_'));
      } catch { continue; }

      for (const f of files) {
        const fullPath = path.join(sessDir, f);
        try {
          const st = fs.statSync(fullPath);
          if (st.isFile()) candidates.push({ fullPath, mtimeMs: st.mtimeMs });
        } catch { /* ignorar */ }
      }
      candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || b.fullPath.localeCompare(a.fullPath));
      if (!candidates.length) continue;
      sources.add(source);
      // El archivo más nuevo puede estar bloqueado por el navegador en marcha (EBUSY en Windows: Comet
      // lo tiene abierto). Antes se leía solo ese y el error se tragaba: el perfil quedaba con cero
      // pestañas en silencio. Si la lectura falla se prueba el siguiente más nuevo; un archivo que sí
      // se lee y decodifica cero pestañas manda (es el estado actual, no un error) y no se resucita nada.
      const readFile = options.readFileSync ?? fs.readFileSync;
      let parsed = [];
      for (const candidate of candidates) {
        try {
          parsed = parseSnssSessionBuffer(readFile(candidate.fullPath));
          break;
        } catch { /* bloqueado o rotado a mitad de lectura: el siguiente candidato */ }
      }
      for (const tab of parsed) tabs.push({ ...tab, browser, profile: prof });
    }
  }
  return tabs;
}

/** Localiza el ejecutable del navegador del usuario para correrlo con `--headless=new`. */
export function findBrowserExecutable(customPath) {
  if (customPath && fs.existsSync(customPath)) return customPath;
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  const candidates = [
    path.join(localAppData, 'Perplexity', 'Comet', 'Application', 'comet.exe'),
    path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

export function parseFlag(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

export function parseAllFlags(args, flag) {
  const out = [];
  for (let i = 0; i < args.length - 1; i += 1) {
    if (args[i] === flag) out.push(args[i + 1]);
  }
  return out;
}

// Flags con valor que BrowserSkill 0.4.x agrega a cualquier comando (contexto de observación, condiciones):
// no son posicionales aunque el comando no las conozca.
export const GLOBAL_VALUE_FLAGS = new Set(['--context', '--depends-on', '--observation', '--observation-id', '--expect']);

export const DRAG_FLAGS = new Set(['--session', '--tab-id', '--to', '--delta-x', '--delta-y', '--dx', '--dy', '--steps', '--modifiers', '--timeout', '--mode', '--duration', '--hold', '--from-offset-x', '--from-offset-y', '--to-offset-x', '--to-offset-y', '--button']);

export function parsePositionalAfter(args, startIndex, flagsWithValue = new Set()) {
  const out = [];
  for (let i = startIndex; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--') {
      out.push(...args.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      if (flagsWithValue.has(token) || GLOBAL_VALUE_FLAGS.has(token)) i += 1;
      continue;
    }
    out.push(token);
  }
  return out;
}

export function pngDimensions(buf) {
  if (Buffer.isBuffer(buf) && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  return { width: 960, height: 800 };
}

/**
 * A qué puede navegar el navegador interno por pedido (agente o panel): solo http/https y la página en
 * blanco. `file:` dejaba leer cualquier archivo local con observe, por fuera de las reglas de lectura del
 * perfil, `chrome:`/`view-source:` mostraban datos internos y `data:`/`javascript:` corrían HTML o
 * código propio en una pestaña. Las páginas web ya no pueden navegar a esos esquemas por su cuenta
 * (Chrome lo impide), así que alcanza con cuidar los pedidos.
 */
export function navigationBlock(url) {
  const text = String(url ?? '').trim();
  if (text === '' || text === 'about:blank') return null;
  let parsed;
  try { parsed = new URL(text); } catch {
    return 'la dirección no es válida. Pasa una URL http o https completa. Si hay que buscar, abre https://www.google.com/search?q= y el texto codificado. Para verlo en el navegador de la persona, usa bsk_session start con target "user" y esa URL.';
  }
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return null;
  // El rechazo dice qué hacer en su lugar: para un archivo local, el visor de la barra lateral
  // (`sidebar_open`) o servirlo con un servidor local (carencia del 06/11/2026: «pediste «file:»»).
  return `el navegador interno solo abre direcciones http o https (pediste «${parsed.protocol}»): no lee archivos locales ni páginas internas del navegador. `
    + 'Para ver un archivo local, ábrelo con el visor de la barra lateral (sidebar_open) o sírvelo con un servidor local (por ejemplo pwsh: python -m http.server) y navega a http://127.0.0.1:<puerto>/<archivo>';
}

export function assertNavigable(url) {
  const reason = navigationBlock(url);
  if (reason) throw Object.assign(new Error(reason), { code: 'url_blocked' });
}

/** Tope del texto de Ctrl+F. Más largo no aporta y el resultado viaja en cada tecla de «Siguiente». */
export const FIND_QUERY_MAX = 200;

/**
 * Busca en la página activa como la barra de un navegador: cuenta el texto visible (no el de
 * `script`/`style`), selecciona la coincidencia con `window.find` y no reescribe el DOM.
 * `direction`: `start` (desde el principio), `next`, `previous`.
 */
export function findPageExpression(query, direction) {
  const text = String(query ?? '').slice(0, FIND_QUERY_MAX);
  const way = direction === 'previous' ? 'previous' : direction === 'start' ? 'start' : 'next';
  return `(() => {
    const q = ${JSON.stringify(text)};
    const way = ${JSON.stringify(way)};
    const empty = { found: false, total: 0 };
    if (!q) return empty;
    const root = document.body || document.documentElement;
    if (!root || typeof document.createTreeWalker !== 'function') return empty;
    const needle = q.toLocaleLowerCase();
    let total = 0;
    let counted = false;
    // Siguiente y anterior no recorren el documento: el recuento ya se hizo al empezar.
    if (way === 'start') {
      counted = true;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const tag = parent.localName;
          if (tag === 'script' || tag === 'style' || tag === 'noscript') return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let node = walker.nextNode();
      while (node) {
        const hay = String(node.nodeValue || '').toLocaleLowerCase();
        let at = 0;
        while (at <= hay.length - needle.length) {
          const hit = hay.indexOf(needle, at);
          if (hit < 0) break;
          total += 1;
          at = hit + needle.length;
        }
        node = walker.nextNode();
      }
    }
    if (way === 'start' && typeof window.getSelection === 'function') {
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        try {
          const range = document.createRange();
          range.setStart(root, 0);
          range.collapse(true);
          sel.addRange(range);
        } catch { /* sin rango, find sigue desde la selección actual */ }
      }
    }
    const found = typeof window.find === 'function' && window.find(q, false, way === 'previous', true);
    return counted ? { found: Boolean(found), total, counted: true } : { found: Boolean(found), counted: false };
  })()`;
}

// Las pestañas personales (leídas de las sesiones del navegador de la persona) no se le muestran al
// agente: solo las ve la persona en el panel («Importar pestañas»), que decide cuáles traer.
export const USER_TABS_PRIVATE = 'las pestañas personales de tu navegador no se comparten con el agente; la persona puede traerlas desde el panel Navegador (Importar pestañas)';

/** Espera a que `promise` termine (bien o mal), como mucho `ms`. */
export function settleWithin(promise, ms) {
  let timer;
  const limit = new Promise((resolve) => { timer = setTimeout(resolve, ms); });
  return Promise.race([promise.then(() => {}, () => {}), limit]).finally(() => clearTimeout(timer));
}

// Límites del área de página (píxeles CSS) y de la densidad de píxeles del panel.
export const VIEWPORT = Object.freeze({ minWidth: 240, maxWidth: 2400, minHeight: 200, maxHeight: 2000, maxDpr: 3 });
/** Área de página (px CSS, vertical) de los equipos que ofrece `bsk_assist(action=emulate)`. */
export const DEVICE_SIZES = Object.freeze({
  'iphone-14': { width: 390, height: 844 },
  'iphone-14-pro-max': { width: 430, height: 932 },
  'iphone-se': { width: 375, height: 667 },
  'pixel-7': { width: 412, height: 915 },
  'galaxy-s23': { width: 360, height: 780 },
  'ipad-mini': { width: 768, height: 1024 },
  'galaxy-tab-s8': { width: 800, height: 1280 },
});
/** `prefers-color-scheme` que se puede emular, para probar el tema claro u oscuro de un sitio. */
export const COLOR_SCHEMES = Object.freeze(['light', 'dark']);
/** Valores de `prefers-reduced-motion` que acepta `emulate`. */
export const REDUCED_MOTIONS = Object.freeze(['reduce', 'no-preference']);
/** Tope por página de `observe`/`snapshot` sin --max-tokens; el resto sigue con `nextCursor`. */
export const OBSERVE_PAGE_CHARS = 40000;
/** Lo que hace `bsk_inspect debug` en el navegador interno, y lo que no (cambia tráfico o exporta). */
export const DEBUG_ACTIONS = Object.freeze(['capabilities', 'start', 'stop', 'status', 'requests', 'request', 'console', 'performance']);
export const DEBUG_UNSUPPORTED = Object.freeze(['aggregate', 'duplicates', 'activity', 'wait', 'pin', 'unpin', 'operations', 'operation', 'pages', 'export', 'rules', 'rule_add', 'rule_enable', 'rule_disable', 'rule_remove', 'replay']);
/** Flags de arranque que le ahorran trabajo al navegador interno (medido: ver r154 en reportes). */
export const LEAN_BROWSER_FLAGS = Object.freeze([
  '--disable-extensions',
  '--disable-component-update',
  '--disable-background-networking',
  '--disable-sync',
  '--disable-default-apps',
  '--no-pings',
  '--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,AutofillServerCommunication,InterestFeedContentSuggestions',
]);
/** Errores de red pasajeros: una navegación cortada por uno de estos se reintenta una vez. */
export const TRANSIENT_NAV_ERRORS = /net::ERR_(?:NETWORK_CHANGED|CONNECTION_RESET|CONNECTION_CLOSED|CONNECTION_REFUSED|EMPTY_RESPONSE|HTTP2_PROTOCOL_ERROR|QUIC_PROTOCOL_ERROR|NETWORK_IO_SUSPENDED|SOCKET_NOT_CONNECTED)\b/u;
/** Fases de `--wait-until` → evento de ciclo de vida de CDP (Page.lifecycleEvent). */
export const LIFECYCLE_EVENTS = Object.freeze({ load: 'load', domcontentloaded: 'DOMContentLoaded', networkidle: 'networkIdle' });
/** Silencio de red que cuenta como «networkidle» cuando el navegador no manda el evento (como Playwright). */
export const NETWORK_IDLE_MS = 500;
/** Tope de cuadros por segundo de la vista en vivo (el acuse se demora; el navegador no codifica de más). */
export const STREAM_MAX_FPS = 30;
/** Vida de una captura para clicar por coordenadas sobre ella (como en el plugin). */
export const CAPTURE_TTL_MS = 2 * 60 * 1000;
/** Lo que se lee de la página en una observación (después se reparte en páginas). */
export const OBSERVE_MAX_REFS = 1000;
export const OBSERVE_MAX_BODY = 200000;
/** Diálogos recordados por pestaña y vigencia de una decisión preparada por el agente. */
export const DIALOG_LOG_MAX = 10;
export const DIALOG_POLICY_TTL_MS = 60 * 1000;
/** Miniaturas de capturas para el chat: cuántas se guardan y su ancho máximo en px CSS. */
export const THUMB_MAX = 40;
export const THUMB_WIDTH = 320;

/**
 * Aviso de observe con los diálogos que la página abrió desde la observación anterior (`seenSeq`): el
 * agente se entera de un confirm cancelado solo y de cómo aceptarlo la próxima vez.
 */
export function dialogNote(log, seenSeq = 0) {
  const fresh = (Array.isArray(log) ? log : []).filter((entry) => entry.seq > seenSeq);
  if (!fresh.length) return '';
  const lines = fresh.map((entry) => `- ${entry.type} ${JSON.stringify(entry.message)} → ${entry.accepted ? 'aceptado' : 'cancelado'} ${entry.by}`);
  const cancelled = fresh.some((entry) => !entry.accepted && (entry.type === 'confirm' || entry.type === 'prompt'));
  const hint = cancelled ? `\nPara aceptar el próximo: ${TOOL.assist}({ action: "dialog-accept" }) (con text para un prompt) y repite la acción.` : '';
  return `Diálogos nativos desde la última observación:\n${lines.join('\n')}${hint}\n\n`;
}

/**
 * Aviso de observe con las pestañas que la página abrió (window.open, target=_blank) desde la observación
 * anterior: la emergente pasa a ser la activa, y sin esto el agente veía «otra página» sin saber por qué.
 */
export function popupNote(log, seenSeq = 0) {
  const fresh = (Array.isArray(log) ? log : []).filter((entry) => entry.seq > seenSeq);
  if (!fresh.length) return '';
  const lines = fresh.map((entry) => `- pestaña ${entry.tabId}: ${String(entry.url || 'about:blank').slice(0, 300)}`);
  return `La página abrió pestañas nuevas (la última es la activa; ${TOOL.tabs}({ action: "select", tabId }) vuelve a otra):\n${lines.join('\n')}\n\n`;
}

const CONTROL_LINE = /^@e\d+ \[[^\]]*\] (".*")$/u;
/**
 * Achica el texto de una observación sin perder nada que no esté ya en ella: en el contenido, une los
 * renglones en blanco seguidos, quita espacios del final y omite los renglones que repiten exactamente la
 * etiqueta de un control ya listado arriba (menús, pies de página, títulos). Devuelve el texto y cuántos
 * renglones se omitieron.
 */
export function compactObservation(text) {
  const raw = String(text ?? '');
  const marker = raw.indexOf('\n--- Content ---\n');
  if (marker < 0) return { text: raw, omitted: 0 };
  const head = raw.slice(0, marker);
  const body = raw.slice(marker + '\n--- Content ---\n'.length);
  const labels = new Set();
  for (const line of head.split('\n')) {
    const match = CONTROL_LINE.exec(line);
    if (!match) continue;
    try {
      const label = JSON.parse(match[1]);
      if (typeof label === 'string' && label.length >= 2) labels.add(label);
    } catch { /* etiqueta rara: no cuenta */ }
  }
  const out = [];
  let omitted = 0;
  let blank = false;
  for (const line of body.split('\n')) {
    const trimmed = line.replace(/\s+$/u, '');
    if (trimmed.trim() === '') {
      if (!blank && out.length) out.push('');
      blank = true;
      continue;
    }
    if (labels.has(trimmed.trim().replace(/\s+/gu, ' '))) { omitted += 1; continue; }
    blank = false;
    out.push(trimmed);
  }
  while (out.length && out.at(-1) === '') out.pop();
  const note = omitted ? `\n(${omitted} ${omitted === 1 ? 'renglón repetía' : 'renglones repetían'} un control de arriba y no se repite${omitted === 1 ? '' : 'n'})` : '';
  return { text: `${head}\n--- Content ---\n${out.join('\n')}${note}`, omitted };
}

/**
 * Expresión que busca un texto visible en la página (sin distinguir mayúsculas ni acentos), también en los
 * marcos del mismo origen. Devuelve { found }.
 */
export function textWaitProbe(text) {
  return `(() => {
    const fold = (value) => String(value || '').normalize('NFD').replace(/\\p{M}/gu, '').toLowerCase().replace(/\\s+/g, ' ');
    const needle = fold(${JSON.stringify(String(text ?? ''))}).trim();
    const docs = [document];
    for (const frame of document.querySelectorAll('iframe')) { try { if (frame.contentDocument) docs.push(frame.contentDocument); } catch {} }
    return { found: docs.some((doc) => fold(doc.body ? doc.body.innerText : '').includes(needle)) };
  })()`;
}

/** Cookies de CDP → lista sin valores (solo su largo): el agente ve qué hay, no las credenciales. */
export function cookieSummary(cookies, limit = 50) {
  const list = Array.isArray(cookies) ? cookies : [];
  return {
    total: list.length,
    cookies: list.slice(0, limit).map((cookie) => ({
      name: String(cookie?.name ?? '').slice(0, 200),
      domain: String(cookie?.domain ?? ''),
      path: String(cookie?.path ?? '/'),
      value: `(oculto, ${String(cookie?.value ?? '').length} caracteres)`,
      http_only: Boolean(cookie?.httpOnly),
      secure: Boolean(cookie?.secure),
      same_site: cookie?.sameSite ?? 'None',
      ...(cookie?.session || !(Number(cookie?.expires) > 0) ? { session: true } : { expires: new Date(Number(cookie.expires) * 1000).toISOString() }),
    })),
    truncated: list.length > limit,
  };
}

/** Opciones de PDF (flags del runner) → parámetros de `Page.printToPDF`; error legible si algo no vale. */
export function pdfOptions({ paper, landscape, background, scale, ranges } = {}) {
  const PAPERS = { a4: [8.27, 11.69], letter: [8.5, 11], legal: [8.5, 14] };
  const size = PAPERS[String(paper ?? 'a4').toLowerCase()];
  if (!size) throw Object.assign(new Error('paper debe ser a4, letter o legal'), { code: 'invalid' });
  const n = scale === undefined ? 1 : Number(scale);
  if (!Number.isFinite(n) || n < 0.1 || n > 2) throw Object.assign(new Error('scale debe ir de 0.1 a 2'), { code: 'invalid' });
  if (ranges !== undefined && !/^\s*\d+(?:\s*-\s*\d+)?(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*\s*$/u.test(String(ranges))) {
    throw Object.assign(new Error('pageRanges debe ser como «1-3,5»'), { code: 'invalid' });
  }
  return {
    landscape: landscape === true || landscape === 'true',
    printBackground: background !== false && background !== 'false',
    paperWidth: size[0],
    paperHeight: size[1],
    scale: n,
    ...(ranges !== undefined ? { pageRanges: String(ranges).replace(/\s+/gu, '') } : {}),
  };
}

/**
 * Una página de una observación guardada ({ id, text }): corta en un salto de línea cerca del tope
 * y devuelve el cursor de la siguiente (`<id>:<desde>`), o undefined si no queda nada.
 */
export function observationPage(observation, start, limit) {
  const text = observation.text;
  let end = Math.min(text.length, start + limit);
  if (end < text.length) {
    const newline = text.lastIndexOf('\n', end - 1);
    if (newline >= start + limit / 2) end = newline + 1;
  }
  return { text: text.slice(start, end), next: end < text.length ? `${observation.id}:${end}` : undefined };
}

/**
 * Respuesta de observe/snapshot para una página. El plugin no le muestra `nextCursor` al modelo (solo el
 * texto), así que el texto termina diciendo cómo seguir. `snapshot` no acepta cursor en el plugin: ahí
 * no hay cursor y el plugin agrega «re-run with looser caps» (pedir más maxTokens).
 */
export function observeReply(tab, cmd, observation, page) {
  const next = cmd === 'observe' ? page.next : undefined;
  const hint = next ? `\n(continúa: ${TOOL.inspect}({ action: "observe", cursor: "${next}" }), mismas refs)` : '';
  return {
    tab_id: tab.tabId,
    text: page.text + hint,
    ref_count: observation.refCount,
    truncated: page.next !== undefined,
    ...(next ? { next_cursor: next } : {}),
  };
}

/**
 * Búsqueda en una observación: el encabezado (página y dirección) y los renglones que contienen el texto
 * (sin distinguir mayúsculas ni acentos), los largos recortados alrededor de la coincidencia.
 */
export function filterObservation(text, query) {
  const fold = (value) => String(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const needle = fold(String(query ?? '').trim());
  const lines = String(text ?? '').split('\n');
  const header = lines.filter((line) => /^(Page|URL): /u.test(line));
  if (!needle) return [...header, '', '(búsqueda vacía: pasa un texto en query)'].join('\n');
  const hits = [];
  for (const line of lines) {
    if (/^(Page|URL): /u.test(line) || line === '--- Content ---') continue;
    const at = fold(line).indexOf(needle);
    if (at < 0) continue;
    hits.push(line.length > 300 ? `…${line.slice(Math.max(0, at - 120), at + needle.length + 160)}…` : line);
  }
  const summary = hits.length === 0
    ? `Sin coincidencias de «${query}» (observa sin query para ver toda la página).`
    : `${hits.length} ${hits.length === 1 ? 'coincidencia' : 'coincidencias'} de «${query}» (las refs @eN sirven para clicar):`;
  return [...header, '', summary, ...hits].join('\n');
}

/** «<id>:<desde>» → { id, start }; null si no tiene esa forma. */
export function parseObserveCursor(cursor) {
  const match = /^([A-Za-z0-9-]{1,64}):(\d{1,9})$/u.exec(String(cursor ?? ''));
  return match ? { id: match[1], start: Number(match[2]) } : null;
}
export const clampInt = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};
export const clampDpr = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.min(VIEWPORT.maxDpr, Math.round(n * 100) / 100) : 1;
};

// Máscara de modificadores de CDP (Input.dispatch*Event): Alt=1, Ctrl=2, Meta=4, Shift=8.
export const MODIFIER_BITS = Object.freeze({ Alt: 1, Ctrl: 2, Control: 2, Meta: 4, Shift: 8 });

/** Pila de CDP (`stackTrace.callFrames`) → marcos del plugin, los primeros 12. */
export function stackFrames(stackTrace) {
  const frames = Array.isArray(stackTrace?.callFrames) ? stackTrace.callFrames : [];
  return frames.slice(0, 12).map((frame) => ({
    ...(frame.functionName ? { function_name: String(frame.functionName).slice(0, 200) } : {}),
    ...(frame.url ? { url: String(frame.url).slice(0, 500) } : {}),
    // CDP numera desde 0; los navegadores muestran desde 1.
    ...(Number.isInteger(frame.lineNumber) ? { line: frame.lineNumber + 1 } : {}),
    ...(Number.isInteger(frame.columnNumber) ? { column: frame.columnNumber + 1 } : {}),
  }));
}

/**
 * `exceptionDetails` de CDP → texto de una línea para el agente; undefined si no hubo excepción.
 * Sin esto, un `Runtime.evaluate` que lanza volvía con `value: null` y el modelo creía que la expresión
 * había dado null.
 */
export function pageExceptionText(details, max = 500) {
  if (!details || typeof details !== 'object') return undefined;
  const candidates = [details.exception?.description, details.exception?.value, details.text];
  const raw = candidates.find((value) => typeof value === 'string' && value.trim() !== '') ?? 'the page threw an exception';
  const clean = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, ' ').replace(/\s+/gu, ' ').trim();
  const text = clean === '' ? 'the page threw an exception' : clean;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Lo que dice Chrome cuando `querySelector` recibió CSS que no compila. */
const INVALID_SELECTOR_TEXT = /not a valid selector/iu;

/**
 * `exceptionDetails` de CDP → error «selector CSS inválido» cuando lo que falló fue el `querySelector`.
 *
 * Por qué existe: `fill`, `select`, `focus`, `press`, `upload` y `click` buscaban el objetivo con
 * `document.querySelector(raw)`; con CSS roto (`#1a`, `div:foo`) la página lanzaba SyntaxError, la
 * evaluación volvía sin valor y el error decía «no encontrado». El modelo concluía que el elemento no
 * existía y reintentaba. Devuelve `null` si la excepción no fue del selector (entonces manda el error
 * propio del comando).
 * @param {unknown} details - `exceptionDetails` de la respuesta de CDP.
 * @param {unknown} target - objetivo tal como lo pidió el agente.
 * @returns {Error & { code: string } | null}
 */
export function invalidSelectorError(details, target) {
  const text = pageExceptionText(details, 400);
  if (!text || !INVALID_SELECTOR_TEXT.test(text)) return null;
  const raw = String(target ?? '').trim();
  const err = new Error(
    `selector CSS inválido: «${raw}». No compila como CSS: usa un @eN que devuelva bsk_inspect(observe) o corrige la sintaxis (por ejemplo button[aria-label="Cerrar"]).`,
  );
  err.code = 'invalid_selector';
  return err;
}

/**
 * Espera a que el proceso salga, como mucho `timeoutMs`. Devuelve `true` si ganó el tiempo límite.
 * Quita el escucha de `exit` al terminar, gane quien gane: uno que quedaba atado al proceso se
 * acumulaba en cada `resetProfile` y se disparaba con el cierre siguiente.
 * @param {import('node:child_process').ChildProcess | null} proc
 * @param {number} timeoutMs
 * @returns {Promise<boolean>} `true` si venció el tiempo límite.
 */
export function waitForProcessExit(proc, timeoutMs = 5000) {
  if (!proc || proc.exitCode !== null) return Promise.resolve(false);
  return new Promise((resolve) => {
    let finished = false;
    const settle = (timedOut) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      proc.removeListener('exit', onExit);
      resolve(timedOut);
    };
    const onExit = () => settle(false);
    const timer = setTimeout(() => settle(true), timeoutMs);
    proc.once('exit', onExit);
  });
}

export function consoleArgument(arg) {
  if (Object.hasOwn(arg, 'value')) return redactSecrets(String(arg.value));
  const properties = arg.preview?.properties;
  if (!Array.isArray(properties)) return redactSecrets(String(arg.description ?? ''));
  const preview = Object.fromEntries(properties.slice(0, 12).map(({ name, value, type, subtype }) => [
    String(name).slice(0, 100), SECRET_FIELD.test(name) ? '(oculto)' : redactSecrets(String(value ?? subtype ?? type ?? '')).slice(0, 240),
  ]));
  return compactConsoleText(JSON.stringify(preview)) + (arg.preview.overflow || properties.length > 12 ? ' …' : '');
}

export function compactConsoleText(value) {
  const redacted = redactSecrets(value);
  try { return JSON.stringify(JSON.parse(redacted)); } catch { return redacted; }
}

export function diagnosticUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return url.protocol === 'about:' ? url.href.split(/[?#]/u, 1)[0] : url.protocol;
    url.username = '';
    url.password = '';
    for (const key of new Set(url.searchParams.keys())) {
      if (SECRET_FIELD.test(key)) url.searchParams.set(key, '(oculto)');
    }
    url.hash = '';
    return url.href;
  } catch { return redactSecrets(value); }
}

export const SECRET_FIELD = /pass(?:word|wd)?|pwd|secret|token|api[_-]?key|otp|cvv|cvc|card[_-]?number|pin$|session[_-]?id|credential/iu;

/**
 * Oculta valores sensibles de un cuerpo (JSON, formulario o texto «clave=valor»): contraseñas, tokens,
 * claves, códigos. Lo que lee el agente al depurar no debe traer credenciales.
 */
export function redactSecrets(text) {
  const raw = String(text ?? '');
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const walk = (value) => {
        if (Array.isArray(value)) return value.map(walk);
        if (!value || typeof value !== 'object') return value;
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, SECRET_FIELD.test(key) && (typeof inner === 'string' || typeof inner === 'number') ? '(oculto)' : walk(inner)]));
      };
      return JSON.stringify(walk(parsed), null, 2);
    }
  } catch { /* no es JSON */ }
  return raw
    .replace(/("([^"\\]{1,80})"\s*:\s*)"(?:[^"\\]|\\.)*"/gu, (all, head, key) => (SECRET_FIELD.test(key) ? `${head}"(oculto)"` : all))
    .replace(/(^|[&?\s])([A-Za-z0-9_.\-[\]]{1,80})=([^&\s]*)/gu, (all, lead, key) => (SECRET_FIELD.test(key) ? `${lead}${key}=(oculto)` : all));
}

/** Cabeceras de CDP → objeto acotado (50 cabeceras, 1000 caracteres cada valor); las de sesión, ocultas. */
export function limitHeaders(headers) {
  const out = {};
  if (!headers || typeof headers !== 'object') return out;
  for (const [name, value] of Object.entries(headers).slice(0, 50)) {
    out[name] = /^(cookie|set-cookie|authorization|proxy-authorization|x-api-key|x-auth-token)$/iu.test(name) ? '(oculto)' : String(value).slice(0, 1000);
  }
  return out;
}

/** `--completion-criteria` (JSON del plugin) → objeto; undefined si no viene o no se entiende. */
export function parseCriteria(value) {
  if (typeof value !== 'string' || value === '') return undefined;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** «1500ms», «2s» o «1500» → milisegundos; `fallback` si no se entiende. */
export function parseMs(value, fallback) {
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s)?$/iu.exec(String(value ?? '').trim());
  if (!match) return fallback;
  const n = Number(match[1]) * (match[2]?.toLowerCase() === 's' ? 1000 : 1);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

/** «ctrl,shift» (como los manda el plugin) → máscara de CDP. Antes `--modifiers` se ignoraba. */
export function flagModifiers(value) {
  const names = String(value ?? '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean);
  return modifierMask(names.map((name) => name.charAt(0).toUpperCase() + name.slice(1)));
}
export function modifierMask(modifiers) {
  if (typeof modifiers === 'number' && Number.isInteger(modifiers)) return modifiers & 15;
  let mask = 0;
  for (const name of Array.isArray(modifiers) ? modifiers : []) mask |= MODIFIER_BITS[name] ?? 0;
  return mask;
}

export const KEY_DEFS = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  Home: { key: 'Home', code: 'Home', keyCode: 36 },
  End: { key: 'End', code: 'End', keyCode: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  Insert: { key: 'Insert', code: 'Insert', keyCode: 45 },
};
// Teclas virtuales de Windows de la puntuación de un teclado estadounidense (las páginas leen keyCode).
export const PUNCTUATION_KEYCODES = { ';': 186, '=': 187, ',': 188, '-': 189, '.': 190, '/': 191, '`': 192, '[': 219, '\\': 220, ']': 221, "'": 222 };

/**
 * Definición de tecla para `Input.dispatchKeyEvent`: «Enter», «F5», un carácter («a», «Ñ», «.») o una
 * combinación «Ctrl+Shift+a». Con Ctrl, Alt o Meta no hay `text` (es un atajo, no escribe).
 * Devuelve { key, code, keyCode, text?, modifiers }.
 */
export function keyDefinition(spec) {
  const raw = String(spec ?? '');
  const match = /^((?:(?:Ctrl|Control|Alt|Shift|Meta)\+)*)([\s\S]+)$/u.exec(raw);
  const name = match ? match[2] : raw;
  const modifiers = modifierMask(match && match[1] ? match[1].slice(0, -1).split('+') : []);
  let def;
  if (KEY_DEFS[name]) def = { ...KEY_DEFS[name] };
  else if (/^F([1-9]|1[0-2])$/u.test(name)) def = { key: name, code: name, keyCode: 111 + Number(name.slice(1)) };
  else if ([...name].length === 1) {
    const upper = name.toUpperCase();
    if (/^[a-z]$/iu.test(name)) def = { key: name, code: `Key${upper}`, keyCode: upper.charCodeAt(0), text: name };
    else if (/^[0-9]$/u.test(name)) def = { key: name, code: `Digit${name}`, keyCode: name.charCodeAt(0), text: name };
    else if (name === ' ') def = { ...KEY_DEFS.Space };
    else def = { key: name, code: '', keyCode: PUNCTUATION_KEYCODES[name] ?? 0, text: name };
  } else def = { key: name, code: name, keyCode: 0 };
  // Shift con una letra suelta la escribe en mayúscula; con Ctrl/Alt/Meta es un atajo y no escribe.
  if (def.text && (modifiers & 8) && /^[a-z]$/u.test(def.text)) def = { ...def, key: def.text.toUpperCase(), text: def.text.toUpperCase() };
  if (modifiers & 7) delete def.text;
  return { ...def, modifiers };
}

/**
 * Perfil del navegador interno. Con un `DSH_HOME` propio (instancias de prueba, homes temporales) va adentro:
 * antes iba siempre a `~/.dsh/…` y una instancia de prueba compartía el perfil (y los inicios de sesión) de la
 * instancia real; dos Chrome con el mismo --user-data-dir se pisan. Sin `DSH_HOME`, el lugar de siempre.
 */
export function defaultProfileDir(env = process.env, home = os.homedir()) {
  const own = typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME : null;
  return own ? path.join(own, 'dsh-browser-headless-profile') : path.join(home, '.dsh', 'dsh-browser-headless-profile');
}
