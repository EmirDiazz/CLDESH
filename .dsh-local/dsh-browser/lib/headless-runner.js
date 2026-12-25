// Ejecutor interno headless (CDP) y lector directo de sesiones SNSS del navegador principal.
// - Ejecuta el navegador del sistema (Comet, Chrome, Edge o Brave) con `--headless=new`, sin abrir
//   jamás una ventana en el escritorio ni en la barra de tareas.
// - Lee las pestañas abiertas del navegador principal (`scope: 'user'`) directamente desde los
//   archivos `Sessions/Session_*` (formato binario SNSS de Chromium) sin tocar ni interrumpir las
//   ventanas personales del usuario.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { helpExecution, helpNote, isBlankTabUrl, panelExecution } from './control.js';
import { recordActivity, userActivityNote } from './user-activity.js';
import { TOOL } from './tool-names.js';
import { DOCUMENT_PERMISSIONS_EXPRESSION, sanitizeDocumentPermissions } from './permissions.js';
import { extractInPage } from './extract.js';
import { playwrightSyntaxError } from './selector-syntax.js';
import { createCdpTransport } from './cdp-transport.js';
import { diagnosticCounts, executeDebugCommand, inspectorConsole, inspectorNetwork, inspectorNetworkDetail } from './runner-debug.js';
import { elementClip as elementClipOnTab, evalOnTarget, lookupTarget, missingTargetError, openDomRoots, resolveElementCenter as resolveElementCenterOnTab } from './runner-dom.js';
import { inspectElement, inspectFrames, inspectPageInfo, inspectPoint, inspectStorage, selectFrame } from './runner-inspection.js';

import {
  parseSnssSessionBuffer,
  readUserBrowserTabs,
  findBrowserExecutable,
  parseFlag,
  parseAllFlags,
  GLOBAL_VALUE_FLAGS,
  DRAG_FLAGS,
  parsePositionalAfter,
  pngDimensions,
  navigationBlock,
  assertNavigable,
  findPageExpression,
  USER_TABS_PRIVATE,
  settleWithin,
  VIEWPORT,
  DEVICE_SIZES,
  COLOR_SCHEMES,
  REDUCED_MOTIONS,
  OBSERVE_PAGE_CHARS,
  DEBUG_ACTIONS,
  DEBUG_UNSUPPORTED,
  CAPTURE_TTL_MS,
  OBSERVE_MAX_REFS,
  OBSERVE_MAX_BODY,
  DIALOG_LOG_MAX,
  DIALOG_POLICY_TTL_MS,
  THUMB_MAX,
  THUMB_WIDTH,
  dialogNote,
  observationPage,
  observeReply,
  filterObservation,
  parseObserveCursor,
  clampInt,
  clampDpr,
  MODIFIER_BITS,
  stackFrames,
  consoleArgument,
  compactConsoleText,
  diagnosticUrl,
  SECRET_FIELD,
  pageExceptionText,
  invalidSelectorError,
  waitForProcessExit,
  redactSecrets,
  limitHeaders,
  parseCriteria,
  parseMs,
  flagModifiers,
  modifierMask,
  KEY_DEFS,
  PUNCTUATION_KEYCODES,
  keyDefinition,
  defaultProfileDir,
  LEAN_BROWSER_FLAGS,
  TRANSIENT_NAV_ERRORS,
  LIFECYCLE_EVENTS,
  NETWORK_IDLE_MS,
  STREAM_MAX_FPS,
  compactObservation,
  popupNote,
  textWaitProbe,
  cookieSummary,
  pdfOptions,
} from './runner-helpers.js';
import { captureScreenshot } from './screenshot-retry.js';
import { stopPageLoad } from './stop-load.js';

const DIAGNOSTIC_EVENTS = new Set(['Runtime.consoleAPICalled', 'Runtime.exceptionThrown', 'Log.entryAdded', 'Network.requestWillBeSent', 'Network.responseReceived', 'Network.loadingFinished', 'Network.loadingFailed']);

export {
  LEAN_BROWSER_FLAGS,
  TRANSIENT_NAV_ERRORS,
  compactObservation,
  popupNote,
  cookieSummary,
  pdfOptions,
  parseSnssSessionBuffer,
  readUserBrowserTabs,
  findBrowserExecutable,
  navigationBlock,
  VIEWPORT,
  DEVICE_SIZES,
  COLOR_SCHEMES,
  REDUCED_MOTIONS,
  OBSERVE_PAGE_CHARS,
  DEBUG_ACTIONS,
  DEBUG_UNSUPPORTED,
  DIALOG_POLICY_TTL_MS,
  dialogNote,
  observationPage,
  observeReply,
  filterObservation,
  parseObserveCursor,
  stackFrames,
  pageExceptionText,
  invalidSelectorError,
  waitForProcessExit,
  redactSecrets,
  limitHeaders,
  parseCriteria,
  parseMs,
  flagModifiers,
  modifierMask,
  keyDefinition,
  defaultProfileDir,
} from './runner-helpers.js';

/** Valores de `cursor` CSS que el panel puede aplicar tal cual (allowlist segura). */
export const CURSOR_ALLOWLIST = Object.freeze(new Set(['auto', 'default', 'none', 'pointer', 'text', 'vertical-text', 'crosshair', 'move', 'grab', 'grabbing', 'wait', 'progress', 'help', 'not-allowed', 'no-drop', 'col-resize', 'row-resize', 'ew-resize', 'ns-resize', 'nesw-resize', 'nwse-resize', 'zoom-in', 'zoom-out', 'cell', 'copy', 'alias', 'context-menu']));

/**
 * Normaliza el `cursor` computado de la página a un valor seguro para el panel. `url(...)` cae a
 * `pointer` si el elemento es interactivo (enlace/botón/…) y a `auto` si no. Lo desconocido cae a `auto`.
 */
export function normalizeCursor(raw, interactive = false) {
  const text = String(raw ?? '').trim().toLowerCase();
  if (!text) return 'auto';
  let hasUrl = false;
  for (const token of text.split(',')) {
    const value = token.trim();
    if (CURSOR_ALLOWLIST.has(value)) return value;
    if (value.startsWith('url(')) hasUrl = true;
  }
  return hasUrl ? (interactive ? 'pointer' : 'auto') : 'auto';
}

/** ¿Merece la pena preguntar el cursor en (x, y)? Solo si se movió >4 px CSS o pasaron >=90 ms. */
export function shouldProbeCursor(lastPoint, lastAt, x, y, now) {
  if (!lastPoint) return true;
  const dx = Number(x) - Number(lastPoint.x);
  const dy = Number(y) - Number(lastPoint.y);
  if (Math.hypot(dx, dy) > 4) return true;
  return Number(now) - Number(lastAt ?? 0) >= 90;
}

/**
 * Compara dos frames JPEG base64 evitando recorrer toda la cadena cuando difieren: primero longitud,
 * luego 5 muestras distribuidas (inicio, cuartos, medio y fin), y solo si coinciden igualdad exacta
 * para evitar falsos skips si un byte difiere en el interior.
 */
export function isSameFrameData(prevData, nextData) {
  if (typeof prevData !== 'string' || typeof nextData !== 'string') return false;
  const len = prevData.length;
  if (len !== nextData.length) return false;
  if (len === 0) return true;
  const mid = len >> 1;
  const q1 = len >> 2;
  const q3 = mid + q1;
  if (
    prevData.charCodeAt(0) !== nextData.charCodeAt(0) ||
    prevData.charCodeAt(q1) !== nextData.charCodeAt(q1) ||
    prevData.charCodeAt(mid) !== nextData.charCodeAt(mid) ||
    prevData.charCodeAt(q3) !== nextData.charCodeAt(q3) ||
    prevData.charCodeAt(len - 1) !== nextData.charCodeAt(len - 1)
  ) return false;
  return prevData === nextData;
}

/**
 * Acusa el frame respetando `frameMinMs`: actualiza `nextFrameAckAt` al agendar y deduplica el timer
 * pendiente conservando el `sessionId` más reciente.
 */
export function scheduleFrameAck(tab, sessionId, {
  frameMinMs,
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  sendAck,
  isLive = () => true,
}) {
  const dispatch = (ackSessionId) => {
    const sentAt = now();
    tab.lastFrameAckAt = sentAt;
    tab.nextFrameAckAt = sentAt + frameMinMs;
    sendAck(ackSessionId);
  };
  tab.pendingAckSessionId = sessionId;
  const targetAt = Math.max(tab.nextFrameAckAt ?? 0, (tab.lastFrameAckAt ?? 0) + frameMinMs);
  const wait = targetAt - now();
  if (wait > 0) {
    if (!tab.pendingAckTimer) {
      tab.nextFrameAckAt = targetAt;
      const timer = setTimer(() => {
        tab.pendingAckTimer = null;
        const latestSessionId = tab.pendingAckSessionId;
        tab.pendingAckSessionId = undefined;
        if (!isLive() || latestSessionId === undefined) return;
        dispatch(latestSessionId);
      }, wait);
      timer?.unref?.();
      tab.pendingAckTimer = timer;
    }
    return 'deferred';
  }
  if (tab.pendingAckTimer) {
    clearTimer(tab.pendingAckTimer);
    tab.pendingAckTimer = null;
  }
  tab.pendingAckSessionId = undefined;
  dispatch(sessionId);
  return 'sent';
}

/**
 * Crea un runner compatible con el protocolo CLI de `bsk`, pero ejecutado 100 % adentro del harness
 * mediante una instancia headless (`--headless=new`) controlada por CDP.
 */
export function createHeadlessRunner(options = {}) {
  let nextTabId = 1000;
  let nextWindowId = 1;
  let nextSeq = 1;

  const sessions = new Map(); // sessionId -> { sessionId, windowId, width, height, dpr, buttons, activeTabId, tabs: Map<tabId, tab> }
  const requests = new Map(); // requestId -> { requestId, sessionId, state }
  const tabByTargetId = new Map();
  const tabByCdpSession = new Map();
  // Último targetInfo de páginas aún no adjuntas; `attachTab` lo aplica al registrarlas.
  const unattachedInfo = new Map();
  const UNATTACHED_INFO_MAX = 50;
  // Vista en vivo por sesión: quién mira, en qué pestaña corre el screencast y el último cuadro.
  const streams = new Map();
  // Última vez que el panel adquirió vista (en vivo o por captura), usado por `request-help`.
  const panelSeenAt = new Map();
  const panelSeenWindowMs = clampInt(options.panelSeenWindowMs, 1000, 30 * 60 * 1000, 5 * 60 * 1000);
  const markPanelSeen = (sessionId) => { if (typeof sessionId === 'string' && sessionId) panelSeenAt.set(sessionId, Date.now()); };
  const panelVisible = (sessionId) => {
    const live = (streams.get(sessionId)?.listeners.size ?? 0) > 0;
    if (live) return { live: true, via: 'vista_en_vivo' };
    const seen = panelSeenAt.get(sessionId) ?? 0;
    if (seen && Date.now() - seen <= panelSeenWindowMs) return { live: false, via: 'capturas' };
    return { live: false, via: null };
  };
  // Comandos en curso por etiqueta (la sesión de bsk u `observation:<sesión>`), para `killFor`.
  const running = new Map();

  const profileDir = options.profileDir || defaultProfileDir();
  const streamQuality = clampInt(options.streamQuality, 30, 95, 82);
  const streamMaxFps = clampInt(options.streamMaxFps, 5, 60, STREAM_MAX_FPS);
  const frameMinMs = Math.round(1000 / streamMaxFps);
  // Menos que el límite de 20 s de CDP: el clic que abrió el diálogo no vuelve hasta cerrarlo.
  const dialogWaitMs = clampInt(options.dialogWaitMs, 0, 18000, 15000);
  const browserIdleMs = options.browserIdleMs === undefined ? 10 * 60 * 1000 : Math.max(0, Number(options.browserIdleMs) || 0);
  let idleClose = null;
  let cookieBaseline = null;
  const clearIdleClose = () => {
    if (idleClose) clearTimeout(idleClose);
    idleClose = null;
  };

  const cdp = createCdpTransport({
    executablePath: options.executablePath,
    profileDir,
    onDisconnected: () => {
      clearIdleClose();
      cookieBaseline = null;
      for (const tab of tabByCdpSession.values()) {
        if (tab.pendingAckTimer) { clearTimeout(tab.pendingAckTimer); tab.pendingAckTimer = null; }
        tab.pendingAckSessionId = undefined;
      }
      for (const session of sessions.values()) {
        session.help?.finish('cancelled', 'se cerró el navegador interno');
        emit(session.sessionId, { type: 'closed', reason: 'browser' });
      }
      sessions.clear();
      streams.clear();
      panelSeenAt.clear();
      tabByTargetId.clear();
      tabByCdpSession.clear();
    },
  });
  const { cdpEventListeners, sendCdp, ensureBrowser, shutdownBrowser, closeGracefully } = cdp;

  const abortError = () => Object.assign(new Error('comando cancelado'), { name: 'AbortError', code: 'aborted' });
  const mutationStates = new WeakMap();
  function guardAction(signal) {
    if (signal?.aborted) throw abortError();
  }
  function markAction(signal) {
    const state = signal ? mutationStates.get(signal) : undefined;
    if (state) state.applied = true;
  }
  /** Soltar una tecla o un botón no obedece a la cancelación: si no, quedan apretados en la página. */
  const releaseInput = (tab, method, params) => sendCdp(method, params, tab.cdpSessionId, 2000).catch(() => {});
  function sendAction(signal, method, params, sessionId, timeoutMs = 20000) {
    guardAction(signal);
    markAction(signal);
    return sendCdp(method, params, sessionId, timeoutMs, signal);
  }
  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const onAbort = () => { clearTimeout(timer); reject(abortError()); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

  function emit(sessionId, event) {
    const stream = streams.get(sessionId);
    if (!stream) return;
    for (const listener of [...stream.listeners]) {
      try { listener(event); } catch { /* un suscriptor roto no frena a los demás */ }
    }
  }

  function tabsOf(session) {
    return [...session.tabs.values()].map((t) => ({
      tabId: t.tabId,
      title: t.title || t.url || 'about:blank',
      url: t.url || 'about:blank',
      active: t.tabId === session.activeTabId,
      loading: Boolean(t.loading),
      canGoBack: Boolean(t.history?.canGoBack),
      canGoForward: Boolean(t.history?.canGoForward),
    }));
  }

  function publishDiagnostics(session, immediate = false) {
    if (!streams.get(session.sessionId)?.listeners.size) return;
    const publish = () => {
      session.diagnosticTimer = null;
      if (sessions.get(session.sessionId) !== session) return;
      const tab = session.tabs.get(session.activeTabId);
      if (tab) emit(session.sessionId, { type: 'diagnostics', ...diagnosticCounts(tab) });
    };
    if (immediate) { clearTimeout(session.diagnosticTimer); publish(); }
    else if (!session.diagnosticTimer) {
      session.diagnosticTimer = setTimeout(publish, 300);
      session.diagnosticTimer.unref?.();
    }
  }

  function emitTabs(sessionId) {
    const session = sessions.get(sessionId);
    if (session && streams.has(sessionId)) {
      emit(sessionId, { type: 'tabs', tabs: tabsOf(session) });
      publishDiagnostics(session);
    }
  }

  function publishFrame(stream, tab, data, { fromIdle = false } = {}) {
    const session = sessions.get(tab.sessionId);
    if (!session) return;
    stream.frames += 1;
    const frame = { type: 'frame', tabId: tab.tabId, data, width: session.width, height: session.height, dpr: session.dpr, at: Date.now() };
    stream.lastFrame = frame;
    for (const listener of [...stream.listeners]) {
      try { listener(frame); } catch { /* nada */ }
    }
    if (!fromIdle) scheduleIdleFrame(session, tab);
  }

  /**
   * Frame final nítido tras reposo: ~300 ms después del último frame (o de una carga/entrada sin
   * cuadros nuevos), una captura puntual JPEG quality 92, emitida una sola vez. Sin bucle: el frame
   * de reposo no reprograma. Si la sesión se cerró o ya no hay suscriptores, no se emite nada.
   */
  function scheduleIdleFrame(session, tab) {
    const stream = streams.get(session.sessionId);
    if (!stream || !stream.listeners.size || !tab) return;
    if (stream.idleTimer) clearTimeout(stream.idleTimer);
    stream.idleTimer = setTimeout(() => {
      stream.idleTimer = null;
      if (streams.get(session.sessionId) !== stream || !stream.listeners.size || stream.tab !== tab) return;
      if (!sessions.has(session.sessionId) || tabByCdpSession.get(tab.cdpSessionId) !== tab) return;
      sendCdp('Page.captureScreenshot', { format: 'jpeg', quality: 92 }, tab.cdpSessionId)
        .then((shot) => {
          if (streams.get(session.sessionId) !== stream || stream.tab !== tab || !shot?.data) return;
          publishFrame(stream, tab, shot.data, { fromIdle: true });
        }, () => {});
    }, 300);
    stream.idleTimer.unref?.();
  }

  /** Al cambiar de pestaña o navegar, el cursor vuelve a `auto` (el de la página anterior ya no vale). */
  function resetCursor(session) {
    if (!session) return;
    session.lastCursorPoint = null;
    session.lastCursorAt = 0;
    if (session.lastCursor && session.lastCursor !== 'auto') {
      session.lastCursor = 'auto';
      emit(session.sessionId, { type: 'cursor', cursor: 'auto' });
    } else {
      session.lastCursor = 'auto';
    }
  }

  /** Elemento en (x, y) entrando en shadowRoot/iframe same-origin, y su cursor computado. */
  async function probeCursor(tab, x, y) {
    const res = await sendCdp('Runtime.evaluate', {
      expression: `(() => {
        let el = document.elementFromPoint(${Number(x)}, ${Number(y)});
        let depth = 0;
        while (el && depth < 8) {
          if (el.shadowRoot) { const hit = el.shadowRoot.elementFromPoint(${Number(x)}, ${Number(y)}); if (!hit || hit === el) break; el = hit; depth += 1; continue; }
          if (el.tagName === 'IFRAME') {
            let doc = null;
            try { doc = el.contentDocument; } catch { doc = null; }
            if (!doc) break;
            const r = el.getBoundingClientRect();
            const hit = doc.elementFromPoint(${Number(x)} - r.left, ${Number(y)} - r.top);
            if (!hit || hit === el) break;
            el = hit; depth += 1; continue;
          }
          break;
        }
        if (!el) return { cursor: 'auto', interactive: false };
        const interactive = Boolean(el.closest && el.closest('a[href],button,input,textarea,select,label,summary,[role="button"],[role="link"],[contenteditable]'));
        return { cursor: getComputedStyle(el).cursor || 'auto', interactive };
      })()`,
      returnByValue: true,
    }, tab.cdpSessionId);
    const value = res?.result?.value;
    return { cursor: normalizeCursor(value?.cursor, value?.interactive === true) };
  }

  function onFrame(tab, params) {
    // El navegador manda el próximo cuadro recién con el acuse: se acusa siempre y enseguida. Quien mira
    // lento no frena al navegador; la ruta se queda solo con el último cuadro.
    // Con una animación el navegador mandaba ~90 cuadros por segundo (medido): el acuse se demora hasta
    // completar 1/streamMaxFps desde el anterior, así no codifica cuadros que nadie llega a ver.
    scheduleFrameAck(tab, params.sessionId, {
      frameMinMs,
      isLive: () => tabByCdpSession.get(tab.cdpSessionId) === tab,
      sendAck: (ackSessionId) => {
        sendCdp('Page.screencastFrameAck', { sessionId: ackSessionId }, tab.cdpSessionId).catch(() => {});
      },
    });
    const stream = streams.get(tab.sessionId);
    if (!stream || stream.tab !== tab || typeof params.data !== 'string') return;
    // Un cuadro idéntico al anterior (repintado sin cambios) no se vuelve a mandar al panel.
    if (stream.lastFrame?.tabId === tab.tabId && isSameFrameData(stream.lastFrame.data, params.data)) return;
    stream.pendingFrame = { tab, data: params.data };
    if (stream.pendingTimer) return;
    const flush = () => {
      stream.pendingTimer = null;
      const pending = stream.pendingFrame;
      if (streams.get(tab.sessionId) !== stream || !pending || stream.tab !== pending.tab) {
        stream.pendingFrame = null;
        return;
      }
      const now = performance.now();
      const delay = (stream.lastPublishAt ?? -Infinity) + frameMinMs - now;
      if (delay > 0) {
        stream.pendingTimer = setTimeout(flush, Math.ceil(delay));
        stream.pendingTimer.unref?.();
        return;
      }
      stream.pendingFrame = null;
      stream.lastPublishAt = now;
      publishFrame(stream, pending.tab, pending.data);
    };
    flush();
  }

  /**
   * El screencast corre solo en la pestaña activa y solo mientras alguien mira. `restart` lo vuelve a
   * pedir con el tamaño nuevo. Las llamadas se encadenan por sesión para no cruzarse.
   */
  function syncScreencast(session, { restart = false } = {}) {
    const stream = streams.get(session.sessionId);
    if (!stream) return Promise.resolve();
    stream.chain = stream.chain.then(async () => {
      if (streams.get(session.sessionId) !== stream) return;
      const want = stream.listeners.size ? session.tabs.get(session.activeTabId) ?? null : null;
      if (stream.tab === want && !restart) return;
      const previous = stream.tab;
      stream.tab = want;
      if (previous && tabByCdpSession.has(previous.cdpSessionId)) await sendCdp('Page.stopScreencast', {}, previous.cdpSessionId).catch(() => {});
      if (!want) return;
      const before = stream.frames;
      await sendCdp('Page.startScreencast', {
        format: 'jpeg',
        quality: streamQuality,
        maxWidth: Math.round(session.width * session.dpr),
        maxHeight: Math.round(session.height * session.dpr),
        // Siempre 1: con 2, una página quieta no mandaba nunca su primer cuadro (hace falta un segundo
        // repintado). El tope de cuadros va por el acuse demorado y por el envío al panel (onFrame).
        everyNthFrame: 1,
      }, want.cdpSessionId).catch(() => {});
      // Una página quieta puede tardar en mandar el primer cuadro: si no llega pronto, una captura.
      setTimeout(() => {
        if (streams.get(session.sessionId) !== stream || stream.tab !== want || stream.frames !== before) return;
        sendCdp('Page.captureScreenshot', { format: 'jpeg', quality: streamQuality }, want.cdpSessionId)
          .then((shot) => { if (stream.tab === want && stream.frames === before && shot?.data) publishFrame(stream, want, shot.data); }, () => {});
      }, 350).unref?.();
    }).catch(() => {});
    return stream.chain;
  }

  function subscribe(sessionId, listener) {
    const session = getSession(sessionId);
    if (typeof listener !== 'function') throw new TypeError('listener');
    markPanelSeen(sessionId);
    let stream = streams.get(sessionId);
    if (!stream) {
      stream = { listeners: new Set(), tab: null, lastFrame: null, frames: 0, chain: Promise.resolve() };
      streams.set(sessionId, stream);
    }
    stream.listeners.add(listener);
    try { listener({ type: 'tabs', tabs: tabsOf(session) }); } catch { /* nada */ }
    if (stream.lastFrame && stream.lastFrame.tabId === session.activeTabId) {
      try { listener(stream.lastFrame); } catch { /* nada */ }
    }
    for (const current of session.tabs.values()) {
      try { listener({ type: 'security', tabId: current.tabId, security: { tab_id: current.tabId, url: current.url, ...current.security } }); } catch { /* nada */ }
    }
    const tab = session.tabs.get(session.activeTabId);
    if (tab?.dialog) {
      try { listener({ type: 'dialog', tabId: tab.tabId, ...tab.dialog.info }); } catch { /* nada */ }
    }
    // Un pedido de ayuda abierto también le llega a quien abre el Navegador después.
    if (session.help) {
      try { listener(session.help.event); } catch { /* nada */ }
    }
    if (tab) {
      try { listener({ type: 'diagnostics', ...diagnosticCounts(tab) }); } catch { /* nada */ }
    }
    syncScreencast(session);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      stream.listeners.delete(listener);
      if (!stream.listeners.size && stream.idleTimer) { clearTimeout(stream.idleTimer); stream.idleTimer = null; }
      if (stream.listeners.size || streams.get(sessionId) !== stream) return;
      const live = sessions.get(sessionId);
      if (live) syncScreencast(live).finally(() => { if (!stream.listeners.size && streams.get(sessionId) === stream) streams.delete(sessionId); });
      else streams.delete(sessionId);
    };
  }

  function applyMetrics(session, tab) {
    tab.emulatedDpr = undefined;
    return Promise.all([
      sendCdp('Emulation.setDeviceMetricsOverride', { width: session.width, height: session.height, deviceScaleFactor: session.dpr, mobile: false }, tab.cdpSessionId),
      // Sin barras de desplazamiento (como un navegador de teléfono): en un panel angosto la barra le
      // quitaba 15 px a la página.
      sendCdp('Emulation.setScrollbarsHidden', { hidden: true }, tab.cdpSessionId).catch(() => {}),
    ]);
  }

  async function attachTab(session, targetId, makeActive, url = 'about:blank') {
    const { sessionId: cdpSessionId } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
    const tab = {
      tabId: ++nextTabId,
      targetId,
      cdpSessionId,
      sessionId: session.sessionId,
      windowId: session.windowId,
      url,
      title: url,
      loading: false,
      dialog: null,
      consoleEntries: [],
      networkEntries: [],
      frameContexts: new Map(),
      emulatedMedia: {},
      security: { state: 'unknown', url },
      // Documento actual según Page.lifecycleEvent: `gen` sube con cada documento nuevo ('init').
      lifecycle: { gen: 0, loaderId: '', events: new Set() },
      // Sube cada vez que el marco principal empieza a cargar (para saber si un clic navegó).
      navSeq: 0,
      history: { canGoBack: false, canGoForward: false },
    };
    const early = unattachedInfo.get(targetId);
    if (early) {
      unattachedInfo.delete(targetId);
      if (typeof early.url === 'string' && early.url) tab.url = early.url;
      if (typeof early.title === 'string' && early.title) tab.title = early.title;
    }
    tabByTargetId.set(targetId, tab);
    tabByCdpSession.set(cdpSessionId, tab);
    session.tabs.set(tab.tabId, tab);
    if (makeActive || !session.activeTabId) session.activeTabId = tab.tabId;
    await Promise.all([
      sendCdp('Page.enable', {}, cdpSessionId),
      // DOMContentLoaded, load y networkIdle llegan como eventos: la espera ya no sondea la página.
      sendCdp('Page.setLifecycleEventsEnabled', { enabled: true }, cdpSessionId).catch(() => {}),
      sendCdp('Runtime.enable', {}, cdpSessionId),
      sendCdp('Network.enable', {}, cdpSessionId),
      sendCdp('Security.enable', {}, cdpSessionId).catch(() => {}),
      sendCdp('Log.enable', {}, cdpSessionId),
      applyMetrics(session, tab),
    ]);
    // Antes de la primera navegación de la pestaña: así los datos de prueba están cuando corre la página.
    for (const source of session.initScripts ?? []) await addInitScript(tab, source);
    return tab;
  }

  /** Script del repo que corre en cada documento nuevo de la pestaña, antes que los de la página. */
  function addInitScript(tab, source) {
    return sendCdp('Page.addScriptToEvaluateOnNewDocument', { source, runImmediately: true }, tab.cdpSessionId);
  }

  async function createTabInSession(session, initialUrl = 'about:blank', makeActive = true, signal = undefined) {
    await ensureBrowser();
    const { targetId } = await sendAction(signal, 'Target.createTarget', { url: 'about:blank' }, undefined);
    const tab = await attachTab(session, targetId, makeActive);
    if (cookieBaseline === null) {
      try {
        const found = await sendCdp('Storage.getCookies', {}, tab.cdpSessionId, 5000);
        cookieBaseline = new Set((found?.cookies ?? []).filter((cookie) => cookie.session === true).map((cookie) => `${cookie.domain}\n${cookie.path}\n${cookie.name}`));
      } catch { /* se reintenta al crear otra pestaña */ }
    }
    syncScreencast(session);
    emitTabs(session.sessionId);
    if (initialUrl && initialUrl !== 'about:blank') {
      await navigateTab(tab, initialUrl, 'domcontentloaded', 15000, signal);
    }
    return tab;
  }

  // Una ventana emergente de la página (window.open, target=_blank) pasa a ser una pestaña activa más
  // de la misma sesión: sin esto se abría en el navegador interno y nadie la veía.
  async function adoptPopup(session, targetId, url) {
    const tab = await attachTab(session, targetId, true, url || 'about:blank');
    // Para el aviso de la próxima observación (popupNote).
    session.popupLog ??= [];
    session.popupLog.push({ seq: nextSeq++, tabId: tab.tabId, url: tab.url });
    if (session.popupLog.length > 10) session.popupLog.shift();
    syncScreencast(session);
    emitTabs(session.sessionId);
    return tab;
  }

  // Quita una pestaña cerrada (por un comando o por la página con window.close()). Idempotente.
  async function forgetTab(tab) {
    if (tab.pendingAckTimer) { clearTimeout(tab.pendingAckTimer); tab.pendingAckTimer = null; }
    tab.pendingAckSessionId = undefined;
    const session = sessions.get(tab.sessionId);
    tabByTargetId.delete(tab.targetId);
    tabByCdpSession.delete(tab.cdpSessionId);
    if (!session || !session.tabs.has(tab.tabId)) return;
    session.tabs.delete(tab.tabId);
    if (session.activeTabId === tab.tabId) session.activeTabId = [...session.tabs.keys()].at(-1) || 0;
    if (session.tabs.size === 0) {
      await createTabInSession(session, 'about:blank', true).catch(() => {});
    } else {
      syncScreencast(session);
      emitTabs(session.sessionId);
    }
  }

  /** Últimos diálogos de la pestaña (para `dialog status` y el aviso de `observe`). */
  function recordDialog(tab, entry) {
    tab.dialogLog ??= [];
    tab.dialogLog.push({ ...entry, at: Date.now(), seq: nextSeq++ });
    if (tab.dialogLog.length > DIALOG_LOG_MAX) tab.dialogLog.shift();
  }

  /** La decisión preparada por el agente, si sigue vigente; se consume al usarla. */
  function takeDialogPolicy(session) {
    const policy = session?.dialogPolicy;
    if (!policy) return null;
    session.dialogPolicy = null;
    return Date.now() <= policy.expiresAt ? policy : null;
  }

  // Un diálogo (alert, confirm, prompt, beforeunload) congela la página y en un navegador sin ventana
  // nadie lo vería. Avisos y salidas se aceptan solos. Un confirm/prompt se le muestra a quien mira la
  // vista (hasta `dialogWaitMs`); sin nadie mirando, o si no contesta, se cancela. Queda anotado en la
  // consola de la pestaña para que el agente lo lea.
  function onDialog(tab, params) {
    const type = params?.type || 'alert';
    const message = String(params?.message || '').slice(0, 500);
    const info = { dialog: type, message, defaultPrompt: String(params?.defaultPrompt || '').slice(0, 500) };
    const dialogId = randomUUID().slice(0, 8);
    const settle = (accept, text, by) => {
      if (tab.dialog !== pending) return false;
      tab.dialog = null;
      clearTimeout(pending.timer);
      sendCdp('Page.handleJavaScriptDialog', { accept, ...(type === 'prompt' && accept ? { promptText: String(text ?? info.defaultPrompt) } : {}) }, tab.cdpSessionId).catch(() => {});
      tab.consoleEntries.push({ sequence: nextSeq++, kind: 'dialog', level: 'warning', text: `[diálogo ${type}] ${message} → ${accept ? 'aceptado' : 'cancelado'} ${by}`, timestamp: Date.now(), stack_trace: [], truncated: false });
      if (tab.consoleEntries.length > 200) tab.consoleEntries.shift();
      recordDialog(tab, { dialog_id: dialogId, type, message, accepted: accept, by });
      const owner = sessions.get(tab.sessionId);
      if (owner) publishDiagnostics(owner);
      emit(tab.sessionId, { type: 'dialog-closed', tabId: tab.tabId, accepted: accept });
      return true;
    };
    const pending = { info: { ...info, dialogId }, settle, timer: null };
    tab.dialog = pending;
    // Decisión que el agente dejó preparada con `bsk_assist dialog-accept|dialog-dismiss` (una sola vez).
    const session = sessions.get(tab.sessionId);
    const policy = takeDialogPolicy(session);
    if (policy) {
      settle(policy.accept, policy.text, 'por el agente');
      return;
    }
    const watched = (streams.get(tab.sessionId)?.listeners.size ?? 0) > 0;
    if (type === 'alert' || type === 'beforeunload' || !watched || dialogWaitMs === 0) {
      settle(type === 'alert' || type === 'beforeunload', undefined, 'automáticamente');
      return;
    }
    pending.timer = setTimeout(() => settle(false, undefined, 'automáticamente (sin respuesta)'), dialogWaitMs);
    pending.timer.unref?.();
    emit(tab.sessionId, { type: 'dialog', tabId: tab.tabId, ...pending.info });
  }

  function onBrowserEvent(msg) {
    const info = msg.params?.targetInfo;
    if (msg.method === 'Target.targetInfoChanged' && info) {
      const tab = tabByTargetId.get(info.targetId);
      if (!tab) {
        if (info.type === 'page') {
          unattachedInfo.delete(info.targetId);
          unattachedInfo.set(info.targetId, info);
          if (unattachedInfo.size > UNATTACHED_INFO_MAX) unattachedInfo.delete(unattachedInfo.keys().next().value);
        }
        return;
      }
      const title = typeof info.title === 'string' && info.title ? info.title : tab.title;
      const url = typeof info.url === 'string' && info.url ? info.url : tab.url;
      if (title === tab.title && url === tab.url) return;
      tab.title = title;
      tab.url = url;
      emitTabs(tab.sessionId);
    } else if (msg.method === 'Target.targetCreated' && info?.type === 'page' && info.openerId) {
      const opener = tabByTargetId.get(info.openerId);
      const session = opener && sessions.get(opener.sessionId);
      if (session && !tabByTargetId.has(info.targetId)) {
        const adopted = adoptPopup(session, info.targetId, info.url).catch(() => {});
        opener.onPopup?.(adopted);
      }
    } else if (msg.method === 'Target.targetDestroyed') {
      unattachedInfo.delete(msg.params?.targetId);
      const tab = tabByTargetId.get(msg.params?.targetId);
      if (tab) forgetTab(tab).catch(() => {});
    } else if (msg.method === 'Browser.downloadWillBegin') {
      // El marco principal de una pestaña tiene el id de su target.
      const tab = tabByTargetId.get(msg.params?.frameId);
      if (!tab) return;
      const file = String(msg.params?.suggestedFilename || 'archivo').slice(0, 200);
      const url = String(msg.params?.url || '').slice(0, 500);
      tab.recentDownload = { file, url, at: Date.now() };
      tab.consoleEntries.push({ sequence: nextSeq++, kind: 'download', level: 'warning', text: `[descarga bloqueada] ${file} ${url}. No se guardó: si la persona quiere el archivo, ábrelo con bsk_session start y target "user".`, timestamp: Date.now(), stack_trace: [], truncated: false });
      if (tab.consoleEntries.length > 200) tab.consoleEntries.shift();
      emit(tab.sessionId, { type: 'download', tabId: tab.tabId, file, url });
    }
  }

  cdpEventListeners.add((msg) => {
    if (!msg.sessionId) {
      onBrowserEvent(msg);
      return;
    }
    const targetTab = tabByCdpSession.get(msg.sessionId);
    if (!targetTab) return;
    if (DIAGNOSTIC_EVENTS.has(msg.method)) {
      const session = sessions.get(targetTab.sessionId);
      if (session?.activeTabId === targetTab.tabId) publishDiagnostics(session);
    }

    if (msg.method === 'Runtime.executionContextCreated') {
      const context = msg.params?.context;
      if (context?.auxData?.isDefault && context.auxData.frameId) targetTab.frameContexts.set(context.auxData.frameId, context);
    } else if (msg.method === 'Runtime.executionContextDestroyed') {
      const { executionContextId, executionContextUniqueId } = msg.params ?? {};
      for (const [frameId, context] of targetTab.frameContexts) {
        if (executionContextUniqueId ? context.uniqueId === executionContextUniqueId : context.id === executionContextId) targetTab.frameContexts.delete(frameId);
      }
    } else if (msg.method === 'Runtime.executionContextsCleared') {
      targetTab.frameContexts.clear();
    } else if (msg.method === 'Page.screencastFrame') {
      onFrame(targetTab, msg.params || {});
    } else if (msg.method === 'Security.securityStateChanged' || msg.method === 'Security.visibleSecurityStateChanged') {
      const p = msg.params || {};
      const visible = p.visibleSecurityState || p;
      const cert = visible.certificateSecurityState || {};
      targetTab.security = {
        ...targetTab.security,
        state: String(visible.securityState || 'unknown'),
        scheme_is_cryptographic: Boolean(visible.schemeIsCryptographic ?? cert.protocol),
        ...(Array.isArray(p.explanations) ? { explanations: p.explanations.slice(0, 8).map((x) => String(x?.description || '').slice(0, 300)) } : {}),
        ...(visible.securityState === 'insecure-broken' ? { certificate_error: true } : { certificate_error: false }),
        ...(cert.protocol ? { protocol: String(cert.protocol).slice(0, 80) } : {}),
        ...(cert.subjectName ? { subject: String(cert.subjectName).slice(0, 300) } : {}),
        ...(cert.issuer ? { issuer: String(cert.issuer).slice(0, 300) } : {}),
        ...(Number.isFinite(cert.validFrom) ? { valid_from: cert.validFrom } : {}),
        ...(Number.isFinite(cert.validTo) ? { valid_to: cert.validTo } : {}),
      };
      emit(targetTab.sessionId, { type: 'security', tabId: targetTab.tabId, security: targetTab.security });
    } else if (msg.method === 'Page.lifecycleEvent' && msg.params?.frameId === targetTab.targetId) {
      const { name, loaderId } = msg.params;
      const life = targetTab.lifecycle;
      if (name === 'init') targetTab.lifecycle = { gen: life.gen + 1, loaderId: String(loaderId ?? ''), events: new Set() };
      else if (!life.loaderId || life.loaderId === loaderId) life.events.add(String(name));
    } else if ((msg.method === 'Page.frameNavigated' && !msg.params?.frame?.parentId) || (msg.method === 'Page.navigatedWithinDocument' && msg.params?.frameId === targetTab.targetId)) {
      const nextUrl = msg.params?.frame?.url ?? msg.params?.url;
      if (nextUrl && nextUrl !== targetTab.url) {
        targetTab.url = nextUrl;
        emitTabs(targetTab.sessionId);
      }
      refreshHistory(targetTab);
    } else if ((msg.method === 'Page.frameStartedLoading' || msg.method === 'Page.frameStoppedLoading') && msg.params?.frameId === targetTab.targetId) {
      // En Chrome el marco principal de una pestaña tiene el mismo id que su target.
      targetTab.loading = msg.method === 'Page.frameStartedLoading';
      if (targetTab.loading) targetTab.navSeq += 1;
      emit(targetTab.sessionId, { type: 'loading', tabId: targetTab.tabId, loading: targetTab.loading });
    } else if (msg.method === 'Page.javascriptDialogOpening') {
      onDialog(targetTab, msg.params);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = compactConsoleText((msg.params?.args || []).slice(0, 40).map(consoleArgument).join(' '));
      const stack = stackFrames(msg.params?.stackTrace);
      targetTab.consoleEntries.push({
        sequence: nextSeq++,
        kind: 'console',
        level: msg.params?.type || 'log',
        text: text.slice(0, 2000),
        ...(stack[0]?.url ? { url: stack[0].url, line: stack[0].line, column: stack[0].column } : {}),
        timestamp: Date.now(),
        stack_trace: stack,
        truncated: text.length > 2000 || (msg.params?.args?.length ?? 0) > 40,
      });
      if (targetTab.consoleEntries.length > 200) targetTab.consoleEntries.shift();
    } else if (msg.method === 'Runtime.exceptionThrown') {
      // Los errores de JavaScript sin capturar también van a la consola del agente.
      const details = msg.params?.exceptionDetails || {};
      const text = String(details.exception?.description || details.text || 'Uncaught error');
      const stack = stackFrames(details.stackTrace);
      targetTab.consoleEntries.push({
        sequence: nextSeq++,
        kind: 'exception',
        level: 'error',
        text: text.slice(0, 2000),
        ...(details.url ? { url: details.url, line: details.lineNumber, column: details.columnNumber } : stack[0]?.url ? { url: stack[0].url, line: stack[0].line, column: stack[0].column } : {}),
        timestamp: Date.now(),
        stack_trace: stack,
        truncated: text.length > 2000,
      });
      if (targetTab.consoleEntries.length > 200) targetTab.consoleEntries.shift();
    } else if (msg.method === 'Network.requestWillBeSent') {
      // Registro por pedido (método, dirección, cabeceras, cuerpo enviado, estado): las fallas de red
      // llegaban sin URL y `debug requests`/`request` necesitan el pedido entero.
      targetTab.requests ??= new Map();
      const req = msg.params?.request || {};
      // Links, reload and redirects also navigate, without going through navigateTab. Clear the old
      // document's certificate immediately, including reloads whose address stays identical.
      if (msg.params?.type === 'Document' && msg.params?.frameId === targetTab.targetId) {
        targetTab.security = { state: 'unknown', url: String(req.url || '').slice(0, 2000) };
        emit(targetTab.sessionId, { type: 'security', tabId: targetTab.tabId, security: { tab_id: targetTab.tabId, ...targetTab.security } });
      }
      const id = msg.params?.requestId;
      const previous = targetTab.requests.get(id);
      targetTab.requests.delete(id);
      targetTab.requests.set(id, {
        id,
        sequence: previous?.sequence ?? nextSeq++,
        method: req.method,
        url: String(req.url || '').slice(0, 4000),
        resource_type: msg.params?.type || 'Other',
        request_headers: limitHeaders(req.headers),
        ...(typeof req.postData === 'string' ? { post_data: req.postData.slice(0, 262144), post_data_truncated: req.postData.length > 262144 } : req.hasPostData ? { post_data_omitted: true } : {}),
        ...(previous ? { redirected_from: previous.url } : {}),
        started: Date.now(),
        state: 'pending',
      });
      if (targetTab.requests.size > 500) targetTab.requests.delete(targetTab.requests.keys().next().value);
    } else if (msg.method === 'Network.loadingFinished') {
      const request = targetTab.requests?.get(msg.params?.requestId);
      if (request) Object.assign(request, { state: 'finished', encoded_bytes: Number(msg.params?.encodedDataLength) || 0, duration_ms: Date.now() - request.started });
    } else if (msg.method === 'Log.entryAdded') {
      const entry = msg.params?.entry || {};
      targetTab.consoleEntries.push({
        sequence: nextSeq++,
        kind: entry.source || 'log',
        level: entry.level || 'info',
        text: String(entry.text || '').slice(0, 2000),
        url: entry.url,
        line: entry.lineNumber,
        timestamp: Date.now(),
        stack_trace: [],
        truncated: false,
      });
      if (targetTab.consoleEntries.length > 200) targetTab.consoleEntries.shift();
    } else if (msg.method === 'Network.responseReceived') {
      const resp = msg.params?.response || {};
      const request = targetTab.requests?.get(msg.params?.requestId);
      if (request) Object.assign(request, { status: Number(resp.status) || 0, status_text: resp.statusText || '', mime_type: resp.mimeType || '', response_headers: limitHeaders(resp.headers), ...(resp.remoteIPAddress ? { remote: `${resp.remoteIPAddress}:${resp.remotePort ?? ''}` } : {}) });
      targetTab.networkEntries.push({
        sequence: nextSeq++,
        kind: 'response',
        ...(request?.method ? { method: request.method } : {}),
        url: String(resp.url || '').slice(0, 2000),
        status: Number(resp.status) || 200,
        status_text: resp.statusText || '',
        mime_type: resp.mimeType || '',
        resource_type: msg.params?.type || 'Other',
        timestamp: Date.now(),
        truncated: false,
      });
      if (targetTab.networkEntries.length > 200) targetTab.networkEntries.shift();
      if (msg.params?.type === 'Document' && msg.params?.frameId === targetTab.targetId && String(resp.url || '').startsWith('https:')) {
        const d = resp.securityDetails || {};
        targetTab.security = {
          ...targetTab.security,
          url: String(resp.url).slice(0, 2000),
          ...(d.protocol ? { protocol: String(d.protocol).slice(0, 80) } : {}),
          ...(d.subjectName ? { subject: String(d.subjectName).slice(0, 300) } : {}),
          ...(d.issuer ? { issuer: String(d.issuer).slice(0, 300) } : {}),
          ...(Number.isFinite(d.validFrom) ? { valid_from: d.validFrom } : {}),
          ...(Number.isFinite(d.validTo) ? { valid_to: d.validTo } : {}),
          ...(d.certificateTransparencyCompliance ? { certificate_transparency: String(d.certificateTransparencyCompliance).slice(0, 80) } : {}),
        };
        emit(targetTab.sessionId, { type: 'security', tabId: targetTab.tabId, security: targetTab.security });
      }
    } else if (msg.method === 'Network.loadingFailed') {
      const request = targetTab.requests?.get(msg.params?.requestId);
      if (request) Object.assign(request, { state: 'failed', error_text: msg.params?.errorText || 'failed', ...(msg.params?.blockedReason ? { blocked_reason: msg.params.blockedReason } : {}), duration_ms: Date.now() - request.started });
      targetTab.networkEntries.push({
        sequence: nextSeq++,
        kind: 'failure',
        ...(request ? { method: request.method, url: request.url } : {}),
        error_text: msg.params?.errorText || 'failed',
        resource_type: msg.params?.type || 'Other',
        timestamp: Date.now(),
        truncated: false,
      });
      if (targetTab.networkEntries.length > 200) targetTab.networkEntries.shift();
    }
  });

  async function refreshTabMeta(tab, timeoutMs) {
    try {
      const res = await sendCdp('Runtime.evaluate', {
        expression: '({ url: String(location.href || ""), title: String(document.title || "") })',
        returnByValue: true,
      }, tab.cdpSessionId, timeoutMs);
      const val = res?.result?.value;
      if (val && typeof val === 'object') {
        const before = `${tab.url}\n${tab.title}`;
        if (val.url) tab.url = val.url;
        tab.title = val.title || val.url || 'about:blank';
        // Si esto se adelantó al evento del target, el evento ya no ve cambio: se avisa desde acá.
        if (`${tab.url}\n${tab.title}` !== before) emitTabs(tab.sessionId);
      }
    } catch { /* ignorar */ }
  }

  /** Atrás/adelante posibles (para el panel): se lee del historial al cambiar de documento o de URL. */
  function refreshHistory(tab) {
    sendCdp('Page.getNavigationHistory', {}, tab.cdpSessionId).then((hist) => {
      const index = Number(hist?.currentIndex ?? 0);
      const next = { canGoBack: index > 0, canGoForward: index < (hist?.entries?.length ?? 0) - 1 };
      if (next.canGoBack === tab.history.canGoBack && next.canGoForward === tab.history.canGoForward) return;
      tab.history = next;
      emitTabs(tab.sessionId);
    }, () => {});
  }

  /** Pedidos de la pestaña que siguen en curso (para «networkidle» cuando no llega el evento). */
  function pendingRequests(tab) {
    let count = 0;
    for (const request of tab.requests?.values() ?? []) if (request.state === 'pending') count += 1;
    return count;
  }

  /**
   * Espera una fase de carga. Con `afterGen` (el `gen` del documento antes de navegar) mira los eventos de
   * ciclo de vida del documento nuevo: sin sondear la página y sin la pausa fija de 100 ms de antes. Si el
   * navegador no manda esos eventos (o la navegación quedó en el mismo documento), sondea `readyState`
   * como siempre. `networkidle` es el evento de Chrome o, si no llega, 500 ms sin pedidos en curso.
   */
  async function waitForReadyState(tab, waitUntil = 'load', timeoutMs = 12000, signal = undefined, afterGen = undefined) {
    if (waitUntil === 'commit') {
      await sleep(60, signal);
      await refreshTabMeta(tab);
      return 'commit';
    }
    const started = Date.now();
    const deadline = started + Math.min(Math.max(timeoutMs, 500), 30000);
    const wanted = LIFECYCLE_EVENTS[waitUntil] ?? 'load';
    const targetStates = waitUntil === 'domcontentloaded' ? ['interactive', 'complete'] : ['complete'];
    // Sin eventos del documento nuevo, se empieza a sondear después de un rato: justo después de pedir
    // la navegación todavía se leería el documento viejo.
    const pollAfter = afterGen === undefined ? 0 : 1000;
    let lastPoll = -Infinity;
    let quietSince = null;
    let ready = false;
    while (Date.now() < deadline) {
      // La página se cerró sola (window.close()) mientras se esperaba: forgetTab ya la quitó y CDP solo
      // va a fallar; no confundirlo con «contexto recreándose», que esperaría hasta el tiempo límite.
      if (tabByTargetId.get(tab.targetId) !== tab) return 'closed';
      const life = tab.lifecycle;
      const fresh = afterGen === undefined || life.gen > afterGen;
      if (fresh && life.events.has(wanted)) ready = true;
      if (!ready && fresh && Date.now() - started >= pollAfter && Date.now() - lastPoll >= 100) {
        lastPoll = Date.now();
        try {
          const remaining = Math.max(1, deadline - Date.now());
          const res = await sendCdp('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, tab.cdpSessionId, Math.min(20000, remaining), signal);
          if (targetStates.includes(res?.result?.value) && waitUntil !== 'networkidle') ready = true;
          if (res?.result?.value === 'complete' && waitUntil === 'networkidle') {
            // Respaldo de networkidle: la página cargó y no hay pedidos en curso hace NETWORK_IDLE_MS.
            if (pendingRequests(tab) === 0) quietSince ??= Date.now();
            else quietSince = null;
            if (quietSince !== null && Date.now() - quietSince >= NETWORK_IDLE_MS) ready = true;
          }
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
          /* durante navegación el contexto puede recrearse */
        }
      }
      if (ready) {
        await refreshTabMeta(tab);
        return waitUntil;
      }
      await sleep(15, signal);
    }
    if (tabByTargetId.get(tab.targetId) !== tab) return 'closed';
    await refreshTabMeta(tab);
    return 'timeout';
  }

  async function waitForHistoryEntry(tab, entry, waitUntil, timeoutMs, signal, before) {
    const deadline = Date.now() + Math.min(Math.max(Number(timeoutMs) || 0, 1), 30000);
    while (Date.now() < deadline) {
      if (tabByTargetId.get(tab.targetId) !== tab) return 'closed';
      if (tab.lifecycle.gen > before.gen) {
        return waitForReadyState(tab, waitUntil, Math.max(1, deadline - Date.now()), signal, before.gen);
      }
      if (tab.url === entry.url && tab.lifecycle.gen === before.gen) {
        let res;
        try {
          res = await sendCdp('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, tab.cdpSessionId, Math.max(1, Math.min(20000, deadline - Date.now())), signal);
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
        }
        const state = res?.result?.value;
        if (tab.lifecycle.gen === before.gen && (waitUntil === 'commit' || (waitUntil === 'domcontentloaded' ? ['interactive', 'complete'] : ['complete']).includes(state))) {
          await refreshTabMeta(tab);
          return 'same-document';
        }
      }
      await sleep(20, signal);
    }
    await refreshTabMeta(tab);
    return 'timeout';
  }

  async function navigateTab(tab, url, waitUntil = 'load', timeoutMs = 15000, signal = undefined) {
    assertNavigable(url);
    resetCursor(sessions.get(tab.sessionId));
    tab.recentDownload = null;
    tab.security = { state: 'unknown', url };
    emit(tab.sessionId, { type: 'security', tabId: tab.tabId, security: { tab_id: tab.tabId, url, ...tab.security } });
    // Page.navigate vuelve cuando el sitio empieza a responder: su límite es el de la navegación pedida
    // (al menos 20 s), y vencido se dice en criollo en vez de «CDP timeout en Page.navigate».
    const navigateLimit = Math.max(20000, Math.min(Number(timeoutMs) || 0, 60000));
    let res;
    let gen;
    let retried = 0;
    for (;;) {
      gen = tab.lifecycle.gen;
      try {
        res = await sendAction(signal, 'Page.navigate', { url }, tab.cdpSessionId, navigateLimit);
      } catch (error) {
        if (error?.code !== 'cdp_timeout') throw error;
        await sendCdp('Page.stopLoading', {}, tab.cdpSessionId).catch(() => {});
        throw Object.assign(new Error(`no se pudo abrir ${url}: el sitio no respondió en ${Math.round(navigateLimit / 1000)} s`), { code: 'navigation_failed' });
      }
      // Una conexión cortada a mitad de camino (red que cambia, servidor que se reinicia) se reintenta una vez.
      if (retried === 0 && res?.errorText && TRANSIENT_NAV_ERRORS.test(String(res.errorText))) {
        retried = 1;
        await sleep(300, signal);
        continue;
      }
      break;
    }
    // Un error de red (dominio inexistente, sin conexión, certificado) vuelve en `errorText`: ignorarlo
    // hace creer al agente que la página abrió.
    const netError = res?.errorText ? String(res.errorText) : '';
    let replaced = false;
    if (netError === 'net::ERR_ABORTED') {
      for (let i = 0; i < 20 && !tab.recentDownload && tab.lifecycle.gen === gen; i += 1) await sleep(25, signal);
      if (tab.recentDownload) {
        throw Object.assign(new Error(`no se pudo abrir ${url}: descarga bloqueada (${tab.recentDownload.file}); no se guardó. Si la persona quiere el archivo, abre la URL con bsk_session start con target "user" y no la inspecciones.`), { code: 'download_blocked' });
      }
      replaced = tab.lifecycle.gen > gen;
    }
    if (netError && !replaced) {
      if (netError === 'net::ERR_ABORTED') {
        throw Object.assign(new Error(`no se pudo abrir ${url}: ${netError} (navegación cancelada sin documento nuevo)`), { code: 'navigation_failed' });
      }
      const certError = /ERR_CERT_[A-Z0-9_]+/u.exec(netError)?.[0];
      const error = new Error(`no se pudo abrir ${url}: ${netError}`);
      error.code = certError ? 'certificate_error' : 'navigation_failed';
      if (certError) {
        error.net_error = certError;
        tab.security = { state: 'insecure-broken', scheme_is_cryptographic: true, certificate_error: true, url };
        emit(tab.sessionId, { type: 'security', tabId: tab.tabId, security: { tab_id: tab.tabId, url, ...tab.security } });
      }
      throw error;
    }
    tab.url = url;
    let reached;
    try {
      // Sin loaderId la navegación quedó en el mismo documento (#ancla): no hay documento nuevo que esperar.
      reached = await waitForReadyState(tab, waitUntil, timeoutMs, signal, (res?.loaderId && !res?.errorText) || replaced ? gen : undefined);
    } catch (error) {
      if (error?.name === 'AbortError') await sendCdp('Page.stopLoading', {}, tab.cdpSessionId).catch(() => {});
      throw error;
    }
    const navSession = sessions.get(tab.sessionId);
    if (navSession) scheduleIdleFrame(navSession, tab);
    return {
      tab_id: tab.tabId,
      url,
      final_url: tab.url,
      reached,
      ...(retried ? { retried } : {}),
    };
  }

  function getSession(sessionId) {
    const s = sessions.get(sessionId);
    if (!s) {
      const err = new Error(`session "${sessionId}" not found`);
      err.code = 'session_not_found';
      throw err;
    }
    return s;
  }

  /** Ids de pestaña de la sesión, para nombrarlos cuando el pedido no coincide con ninguno. */
  const tabIdsOf = (session) => [...session.tabs.keys()].join(', ') || 'ninguna';

  /**
   * Pestaña pedida, o la activa si no se pidió ninguna. Un `--tab-id` no numérico o inexistente no
   * cae a otra pestaña: el agente actuaría sobre otra página creyendo haber acertado.
   */
  function getTab(session, explicitTabId) {
    if (explicitTabId === undefined) {
      const active = session.tabs.get(session.activeTabId);
      if (!active) throw new Error(`No active tab in session "${session.sessionId}"`);
      return active;
    }
    const raw = String(explicitTabId).trim();
    const id = Number(raw);
    if (!/^\d+$/u.test(raw) || !Number.isSafeInteger(id)) {
      throw Object.assign(
        new Error(`tab-id inválido: «${raw.slice(0, 40)}». Tiene que ser un entero; las pestañas de la sesión "${session.sessionId}" son: ${tabIdsOf(session)}`),
        { code: 'invalid_tab_id' },
      );
    }
    const tab = session.tabs.get(id);
    if (!tab) {
      throw Object.assign(
        new Error(`No existe la pestaña ${id} en la sesión "${session.sessionId}". Pestañas disponibles: ${tabIdsOf(session)}`),
        { code: 'tab_not_found' },
      );
    }
    return tab;
  }

  const resolveElementCenter = (tab, target, scrollFirst = true, signal = undefined) => resolveElementCenterOnTab(sendCdp, tab, target, scrollFirst, signal);

  /**
   * Depuración de sitios (subconjunto de `bsk_inspect debug` de BrowserSkill): el navegador interno
   * ya graba red y consola de cada pestaña; acá se leen con filtros y con los cuerpos de los pedidos. Lo
   * que cambia tráfico (rule_*, replay) o exporta no está: se dice, en vez de fingir.
   */
  async function debugCommand(tab, sub, id, args) {
    return executeDebugCommand({ tab, sub, id, args, nextSeq, sendCdp });
  }

  /**
   * Arrastre con el mouse de un punto a otro (deslizadores, lienzos, listas que se reordenan). Si la
   * página usa arrastrar y soltar de HTML5, Chrome lo intercepta y se completa con los eventos de
   * arrastre; si no, es presionar, mover en pasos y soltar.
   */
  async function dragBetween(tab, from, to, { steps = 12, modifiers = 0, holdMs = 0, signal } = {}) {
    let dragData = null;
    const listener = (msg) => {
      if (msg.sessionId === tab.cdpSessionId && msg.method === 'Input.dragIntercepted') dragData = msg.params?.data ?? null;
    };
    cdpEventListeners.add(listener);
    let held = false;
    const intercepting = await sendCdp('Input.setInterceptDrags', { enabled: true }, tab.cdpSessionId).then(() => true, () => false);
    try {
      const mouse = (type, point, extra = {}) => sendAction(signal, 'Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: 'left', modifiers, ...extra }, tab.cdpSessionId);
      await mouse('mouseMoved', from, { button: 'none', buttons: 0 });
      held = true;
      await mouse('mousePressed', from, { buttons: 1, clickCount: 1 });
      if (holdMs > 0) await sleep(holdMs, signal);
      for (let i = 1; i <= steps; i += 1) {
        const point = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
        await mouse('mouseMoved', point, { buttons: 1 });
        await sleep(16, signal);
        if (dragData) break;
      }
      if (dragData) {
        for (const type of ['dragEnter', 'dragOver', 'drop']) {
          await sendAction(signal, 'Input.dispatchDragEvent', { type, x: to.x, y: to.y, data: dragData, modifiers }, tab.cdpSessionId);
        }
      }
      await mouse('mouseReleased', to, { buttons: 0, clickCount: 1 });
      held = false;
      return { html5: Boolean(dragData) };
    } finally {
      // Cortado a mitad de camino: se vuelve al origen y se suelta ahí, para no dejar el botón apretado ni soltar en cualquier lado.
      if (held) {
        await releaseInput(tab, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y, button: 'left', buttons: 1, modifiers });
        await releaseInput(tab, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x, y: from.y, button: 'left', buttons: 0, clickCount: 1, modifiers });
      }
      cdpEventListeners.delete(listener);
      if (intercepting) await sendCdp('Input.setInterceptDrags', { enabled: false }, tab.cdpSessionId).catch(() => {});
    }
  }

  /**
   * Guarda qué parte del documento muestra una captura (origen y escala imagen→px CSS) para poder
   * clicar sobre ella por coordenadas. Como en el plugin: de un solo uso, 2 minutos, y vence si la
   * página cambia. Las últimas 5 por pestaña.
   */
  // Miniaturas para el chat: la misma imagen que vio el agente, guardada en memoria con un id al azar
  // (sirve de llave para `/api/dsh-browser/thumbnail`). Se recuerda por la ruta que pidió el plugin,
  // porque su respuesta al modelo no trae nada propio del runner.
  const thumbnails = new Map();
  const thumbnailByPath = new Map();
  function rememberThumbnail(session, tab, data, dims, outPath) {
    if (!data?.length || !(dims.width > 0)) return undefined;
    const id = randomUUID().replace(/-/gu, '');
    thumbnails.set(id, { data, mediaType: 'image/png', width: dims.width, height: dims.height, sessionId: session.sessionId, tabId: tab.tabId, url: tab.url, title: tab.title, at: Date.now() });
    if (outPath) {
      thumbnailByPath.set(path.resolve(outPath), id);
      if (thumbnailByPath.size > THUMB_MAX) thumbnailByPath.delete(thumbnailByPath.keys().next().value);
    }
    while (thumbnails.size > THUMB_MAX) thumbnails.delete(thumbnails.keys().next().value);
    return id;
  }

  async function captureFullPage(tab) {
    const maxHeight = 12000;
    const maxBytes = 20_000_000;
    const metrics = await sendCdp('Page.getLayoutMetrics', {}, tab.cdpSessionId);
    const content = metrics.cssContentSize;
    if (!content || !Number.isFinite(content.width) || !Number.isFinite(content.height) || content.width < 1 || content.height < 1) {
      throw Object.assign(new Error('No se pudo medir la página completa'), { code: 'invalid' });
    }
    const dpr = tab.emulatedDpr ?? getSession(tab.sessionId).dpr;
    const width = Math.min(Math.ceil(content.width), maxHeight);
    let height = Math.min(Math.ceil(content.height), maxHeight, Math.floor(4_500_000 / width));
    while (height > 0) {
      const shot = await captureScreenshot(sendCdp, { format: 'png', fromSurface: true, captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale: 1 / dpr } }, tab.cdpSessionId);
      const buffer = Buffer.from(shot.data ?? '', 'base64');
      const dims = pngDimensions(buffer);
      if (dims.width > 0 && dims.height > 0 && dims.height <= maxHeight && buffer.length <= maxBytes) {
        return { buffer, dims, truncated: height < Math.ceil(content.height) || width < Math.ceil(content.width) };
      }
      height = Math.floor(height / 2);
    }
    throw Object.assign(new Error('No se pudo capturar la página dentro del límite de tamaño'), { code: 'invalid' });
  }

  function rememberCapture(tab, area, dims) {
    if (!area || !(area.width > 0) || !(area.height > 0) || !(dims.width > 0) || !(dims.height > 0)) return undefined;
    const id = randomUUID().slice(0, 12);
    tab.captures ??= new Map();
    tab.captures.set(id, {
      originX: area.x,
      originY: area.y,
      scaleX: area.width / dims.width,
      scaleY: area.height / dims.height,
      width: dims.width,
      height: dims.height,
      url: tab.url,
      expires: Date.now() + CAPTURE_TTL_MS,
    });
    while (tab.captures.size > 5) tab.captures.delete(tab.captures.keys().next().value);
    return id;
  }

  /** Punto de la imagen de una captura → punto de la vista (desplazando la página si quedó afuera). */
  async function capturePoint(tab, captureId, imageX, imageY) {
    const capture = tab.captures?.get(captureId);
    tab.captures?.delete(captureId);
    if (!capture || capture.expires < Date.now() || capture.url !== tab.url) {
      throw Object.assign(new Error('captura vencida o desconocida: saca otra captura (son de un solo uso, duran 2 minutos y vencen si la página cambia)'), { code: 'capture_expired' });
    }
    if (!Number.isFinite(imageX) || !Number.isFinite(imageY) || imageX < 0 || imageY < 0 || imageX > capture.width || imageY > capture.height) {
      throw Object.assign(new Error(`el punto (${imageX}, ${imageY}) está fuera de la captura de ${capture.width}×${capture.height}`), { code: 'invalid' });
    }
    const docX = capture.originX + imageX * capture.scaleX;
    const docY = capture.originY + imageY * capture.scaleY;
    const res = await sendCdp('Runtime.evaluate', {
      expression: `(() => {
        const x = ${JSON.stringify(docX)}, y = ${JSON.stringify(docY)};
        if (x < scrollX || x >= scrollX + innerWidth || y < scrollY || y >= scrollY + innerHeight) scrollTo(x - innerWidth / 2, y - innerHeight / 2);
        return { x: x - scrollX, y: y - scrollY };
      })()`,
      returnByValue: true,
    }, tab.cdpSessionId);
    const point = res?.result?.value;
    if (!point) throw Object.assign(new Error('no se pudo ubicar el punto en la página'), { code: 'invalid' });
    return { x: Math.round(point.x), y: Math.round(point.y), width: 0, height: 0 };
  }

  /**
   * Recorte de la captura para un elemento: lo centra en la vista y devuelve la parte visible en
   * coordenadas del documento (las que usa `Page.captureScreenshot`). Uno más alto que la vista sale
   * recortado a ella, sin agrandar la ventana (la vista en vivo no salta).
   */
  const elementClip = (tab, target) => elementClipOnTab(sendCdp, tab, target);

  /**
   * Tira los pedidos cuya sesión ya no existe (se cerró, se reinició el navegador). Sin esto, cada
   * `session request --prepare/--claim` dejaba una entrada para siempre y el mapa crecía sin tope.
   * Los que no tienen sesión todavía (preparado/claim de otro chat) no se tocan.
   */
  function pruneClosedRequests() {
    let removed = 0;
    for (const [id, rec] of requests) {
      if (!rec?.sessionId || sessions.has(rec.sessionId)) continue;
      requests.delete(id);
      removed += 1;
    }
    return removed;
  }

  const agentActions = new Set(['click', 'hover', 'fill', 'select', 'drag', 'scroll-to', 'screenshot', 'extract']);
  const actionFlags = new Set(['--session', '--tab-id', '--button', '--click-count', '--capture', '--image-x', '--image-y', '--modifiers', '--settle', '--timeout', '--value']);
  async function reportAgentAction(action, args) {
    const session = sessions.get(parseFlag(args, '--session'));
    if (!session || !streams.get(session.sessionId)?.listeners.size) return;
    const tab = getTab(session, parseFlag(args, '--tab-id'));
    const target = action === 'extract' ? parseFlag(args, '--ref') ?? parseFlag(args, '--selector')
      : action === 'screenshot' ? parseFlag(args, '--ref')
      : parsePositionalAfter(args, 1, action === 'drag' ? DRAG_FLAGS : actionFlags)[0];
    const box = target ? await evalOnTarget(sendCdp, tab, target, `
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const clamp = (v) => Math.max(0, Math.min(1, v));
      const x = clamp(box.left / innerWidth), y = clamp(box.top / innerHeight);
      return { x, y, width: clamp(box.right / innerWidth) - x, height: clamp(box.bottom / innerHeight) - y };
    `, { timeoutMs: 300 }).catch(() => null) : null;
    emit(session.sessionId, { type: 'agent-action', tabId: tab.tabId, action, x: box?.x ?? null, y: box?.y ?? null,
      width: box?.width ?? null, height: box?.height ?? null, label: action, at: Date.now() });
  }

  async function executeCommand(args, signal) {
    const cmd = args[0];
    if (!panelExecution.getStore() && agentActions.has(cmd)) await reportAgentAction(cmd, args).catch(() => {});
    if (!cmd || cmd === '--version' || cmd === '-V') {
      return { version: '0.3.3' };
    }

    if (cmd === 'session') {
      const sub = args[1];
      if (sub === 'request') {
        const reqId = args[2];
        if (args.includes('--prepare')) {
          pruneClosedRequests();
          requests.set(reqId, { requestId: reqId, state: 'prepared' });
          return { state: 'prepared', request_id: reqId };
        }
        if (args.includes('--claim')) {
          pruneClosedRequests();
          const rec = requests.get(reqId) || { requestId: reqId };
          rec.state = 'active';
          requests.set(reqId, rec);
          return { state: 'active', request_id: reqId };
        }
        if (args.includes('--cancel')) {
          const rec = requests.get(reqId);
          if (rec?.sessionId && sessions.has(rec.sessionId)) {
            await closeSession(rec.sessionId);
          }
          requests.set(reqId, { requestId: reqId, state: 'closed' });
          return { state: 'closed', request_id: reqId };
        }
        return { state: requests.get(reqId)?.state || 'closed', request_id: reqId };
      }

      if (sub === 'start') {
        clearIdleClose();
        const reqId = parseFlag(args, '--request-id');
        const width = Number(parseFlag(args, '--width')) || 680;
        const height = Number(parseFlag(args, '--height')) || 780;
        const url = parseFlag(args, '--url') || 'about:blank';
        assertNavigable(url);
        const sessionId = randomUUID().replace(/-/gu, '').slice(0, 6);
        const windowId = nextWindowId++;
        const session = {
          sessionId,
          windowId,
          width: clampInt(width, VIEWPORT.minWidth, VIEWPORT.maxWidth, 680),
          height: clampInt(height, VIEWPORT.minHeight, VIEWPORT.maxHeight, 780),
          dpr: 1,
          buttons: 0,
          activeTabId: 0,
          userActivityLog: [], userActivitySequence: 0, userActivitySeen: 0, userActivityAt: {},
          tabs: new Map(),
          initScripts: [],
          lastCursor: 'auto',
          lastCursorPoint: null,
          lastCursorAt: 0,
        };
        sessions.set(sessionId, session);
        if (reqId) requests.set(reqId, { requestId: reqId, sessionId, state: 'starting' });
        // La sesión vale aunque la primera dirección falle: el agente lo ve al observar la página.
        let navigationError;
        const tab = await createTabInSession(session, 'about:blank', true);
        if (url !== 'about:blank') {
          try {
            await navigateTab(tab, url, 'domcontentloaded', 15000, signal);
          } catch (error) {
            if (error?.name === 'AbortError') throw error;
            navigationError = error instanceof Error ? error.message : String(error);
          }
        }
        return {
          session_id: sessionId,
          browser_instance_id: 'dsh-internal',
          agent_window_id: windowId,
          ...(navigationError ? { navigation_error: navigationError } : {}),
        };
      }

      if (sub === 'stop') {
        const sid = args[2] && !args[2].startsWith('--') ? args[2] : parseFlag(args, '--session');
        if (sid) await closeSession(sid);
        return { stopped: sid || 'all', state: 'closed' };
      }

      if (sub === 'list') {
        return {
          sessions: [...sessions.values()].map((s) => ({
            session_id: s.sessionId,
            browser_instance_id: 'dsh-internal',
            agent_window_id: s.windowId,
          })),
        };
      }
    }

    // Scripts de arranque de la sesión (dsh-browser/lib/init-scripts.js ya los validó y leyó del repo).
    if (cmd === 'init-scripts') {
      const session = getSession(parseFlag(args, '--session'));
      let sources;
      try { sources = JSON.parse(parseFlag(args, '--sources') || '[]'); } catch { sources = null; }
      if (!Array.isArray(sources) || sources.some((source) => typeof source !== 'string')) throw new Error('init-scripts needs --sources as a JSON list of strings');
      for (const source of sources) {
        session.initScripts.push(source);
        for (const tab of session.tabs.values()) await addInitScript(tab, source);
      }
      return { session_id: session.sessionId, init_scripts: session.initScripts.length };
    }

    // Diálogos nativos para el agente. Un confirm/prompt deja el clic que lo abrió esperando y las llamadas de
    // la sesión van en fila, así que no se contesta «desde afuera»: el agente deja la decisión preparada
    // para el próximo diálogo (dura DIALOG_POLICY_TTL_MS) y repite la acción. Si uno está abierto (el panel
    // lo está mostrando), se contesta ese.
    if (cmd === 'dialog') {
      const sub = args[1];
      const session = getSession(parseFlag(args, '--session'));
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const policyView = () => (session.dialogPolicy && Date.now() <= session.dialogPolicy.expiresAt
        ? { accept: session.dialogPolicy.accept, ...(session.dialogPolicy.text !== undefined ? { text: session.dialogPolicy.text } : {}), expires_in_ms: session.dialogPolicy.expiresAt - Date.now() }
        : null);
      if (sub === 'status') {
        return {
          tab_id: tab.tabId,
          pending: tab.dialog ? { dialog_id: tab.dialog.info.dialogId, type: tab.dialog.info.dialog, message: tab.dialog.info.message } : null,
          prepared: policyView(),
          recent: (tab.dialogLog ?? []).slice(-5).map(({ seq, ...entry }) => entry),
        };
      }
      if (sub === 'accept' || sub === 'dismiss') {
        const accept = sub === 'accept';
        const text = parseFlag(args, '--text');
        if (text !== undefined && !accept) throw Object.assign(new Error('text solo vale con dialog-accept'), { code: 'invalid' });
        const wanted = parseFlag(args, '--dialog-id');
        if (tab.dialog && (wanted === undefined || wanted === tab.dialog.info.dialogId)) {
          guardAction(signal);
          markAction(signal);
          const id = tab.dialog.info.dialogId;
          tab.dialog.settle(accept, text, 'por el agente');
          return { tab_id: tab.tabId, answered: id, accepted: accept };
        }
        if (wanted !== undefined) throw Object.assign(new Error(`no hay un diálogo abierto con id ${wanted}; mira ${TOOL.assist}({ action: "dialog-status" })`), { code: 'not_found' });
        session.dialogPolicy = { accept, ...(text !== undefined ? { text: String(text).slice(0, 2000) } : {}), expiresAt: Date.now() + DIALOG_POLICY_TTL_MS };
        return { tab_id: tab.tabId, prepared: policyView() };
      }
      throw Object.assign(new Error('dialog necesita status, accept o dismiss'), { code: 'invalid' });
    }

    if (['frames', 'storage', 'element'].includes(cmd)) {
      const tab = getTab(getSession(parseFlag(args, '--session')), parseFlag(args, '--tab-id'));
      if (cmd === 'frames') return { tab_id: tab.tabId, ...await inspectFrames(sendCdp, tab) };
      if (cmd === 'storage') return { tab_id: tab.tabId, storage: await inspectStorage(sendCdp, tab) };
      const resolved = await evalOnTarget(sendCdp, tab, parseFlag(args, '--target'), 'return el;', { returnByValue: false });
      return { tab_id: tab.tabId, element: await inspectElement(sendCdp, tab, resolved) };
    }

    if (cmd === 'extract') {
      const session = getSession(parseFlag(args, '--session'));
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      let fields;
      try { fields = parseFlag(args, '--fields') !== undefined ? JSON.parse(parseFlag(args, '--fields')) : undefined; } catch { throw Object.assign(new Error('--fields debe ser JSON'), { code: 'invalid' }); }
      const spec = {
        kind: parseFlag(args, '--kind') || 'discover',
        selector: parseFlag(args, '--selector'),
        ref: parseFlag(args, '--ref'),
        itemSelector: parseFlag(args, '--item-selector'),
        fields,
        maxRows: clampInt(parseFlag(args, '--max-rows'), 1, 5000, 500),
        maxColumns: clampInt(parseFlag(args, '--max-columns'), 1, 200, 100),
        maxBytes: clampInt(parseFlag(args, '--max-bytes'), 1024, 4194304, 262144),
      };
      const frame = await selectFrame(sendCdp, tab, parseFlag(args, '--frame'));
      const res = await sendCdp('Runtime.evaluate', {
        expression: `(${extractInPage})(${JSON.stringify(spec)}, ${SECRET_FIELD}, ${openDomRoots})`, returnByValue: true,
        ...(frame ? { uniqueContextId: frame.uniqueContextId } : {}),
      }, tab.cdpSessionId);
      if (res?.exceptionDetails) throw Object.assign(new Error(`extract falló en la página: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'error'}`.slice(0, 500)), { code: 'invalid' });
      const value = res?.result?.value;
      if (!value || value.error) throw Object.assign(new Error(value?.error ?? 'extract no devolvió datos'), { code: value?.code ?? 'internal_browser_error' });
      // Presupuesto de bytes: se van quitando filas del final hasta que el JSON entre, y se dice.
      const byteBudget = Number.isInteger(spec.maxBytes) ? spec.maxBytes : 262144;
      if (value.kind === 'forms') for (const row of value.rows) {
        row.action = diagnosticUrl(row.action);
        for (const field of row.fields) {
          field.label = redactSecrets(field.label);
          field.validationMessage = redactSecrets(field.validationMessage);
        }
      }
      if (value.kind === 'meta') {
        if (value.meta.canonical) value.meta.canonical = diagnosticUrl(value.meta.canonical);
        for (const img of value.meta.images) img.src = diagnosticUrl(img.src);
      }
      const fitted = fitExtractBytes(value, byteBudget);
      const { ok, ...rest } = fitted;
      return { tab_id: tab.tabId, url: frame?.url ?? tab.url, ...rest };
    }

    if (cmd === 'navigate') {
      const sid = parseFlag(args, '--session');
      const waitUntil = parseFlag(args, '--wait-until') || 'load';
      const timeoutStr = parseFlag(args, '--timeout');
      const timeoutMs = timeoutStr ? parseInt(timeoutStr, 10) : 15000;
      const pos = parsePositionalAfter(args, 1, new Set(['--session', '--wait-until', '--timeout', '--tab-id']));
      const url = pos[0] || parseFlag(args, '--url');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      return await navigateTab(tab, url, waitUntil, timeoutMs, signal);
    }

    if (cmd === 'navigate-back' || cmd === 'navigate-forward') {
      const sid = parseFlag(args, '--session');
      const waitUntil = parseFlag(args, '--wait-until') || 'commit';
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const previousUrl = tab.url;
      const hist = await sendCdp('Page.getNavigationHistory', {}, tab.cdpSessionId);
      const delta = cmd === 'navigate-back' ? -1 : 1;
      const targetIdx = (hist.currentIndex ?? 0) + delta;
      const entry = (hist.entries || [])[targetIdx];
      // Sin entrada no hay a dónde ir: devolver `reached: load` haría creer que volvió o avanzó.
      if (!entry) {
        const way = cmd === 'navigate-back' ? 'anterior' : 'siguiente';
        throw Object.assign(new Error(`No hay una página ${way} en esta pestaña.`), { code: 'history_empty' });
      }
      const before = { gen: tab.lifecycle.gen };
      await sendAction(signal, 'Page.navigateToHistoryEntry', { entryId: entry.id }, tab.cdpSessionId);
      const reached = await waitForHistoryEntry(tab, entry, waitUntil, parseMs(parseFlag(args, '--timeout'), 8000), signal, before);
      refreshHistory(tab);
      return {
        tab_id: tab.tabId,
        previous_url: previousUrl,
        final_url: tab.url,
        moved: true,
        reached,
      };
    }

    if (cmd === 'reload') {
      const sid = parseFlag(args, '--session');
      const waitUntil = parseFlag(args, '--wait-until') || 'load';
      const ignoreCache = args.includes('--hard');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const previousUrl = tab.url;
      const gen = tab.lifecycle.gen;
      await sendAction(signal, 'Page.reload', { ignoreCache }, tab.cdpSessionId);
      const reached = await waitForReadyState(tab, waitUntil, parseMs(parseFlag(args, '--timeout'), 12000), signal, gen);
      // `clean-origin` desactiva la caché para el reload inicial: se reactiva acá, no queda apagada para siempre.
      let cacheReenabled;
      if (tab.cacheDisabled) {
        tab.cacheDisabled = false;
        await sendCdp('Network.setCacheDisabled', { cacheDisabled: false }, tab.cdpSessionId).catch(() => {});
        cacheReenabled = true;
      }
      return {
        tab_id: tab.tabId,
        previous_url: previousUrl,
        final_url: tab.url,
        reached,
        ...(cacheReenabled ? { cache_disabled: false } : {}),
      };
    }

    if (cmd === 'wait-for-navigation') {
      const sid = parseFlag(args, '--session');
      const waitUntil = parseFlag(args, '--wait-until') || 'load';
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const reached = await waitForReadyState(tab, waitUntil, parseMs(parseFlag(args, '--timeout'), 10000), signal);
      return { tab_id: tab.tabId, reached };
    }

    if (cmd === 'clean-origin') {
      const sid = parseFlag(args, '--session');
      const target = parseFlag(args, '--url');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      let origin;
      try { origin = new URL(String(target)).origin; } catch { throw Object.assign(new Error('clean-origin needs an absolute URL'), { code: 'invalid' }); }
      // Contexto "como alguien nuevo", limpiado desde la propia página: es la única vía que funciona
      // con el navegador por tubería (Storage.clearDataForOrigin devuelve "Internal error" en la raíz).
      const CLEAN_EXPRESSION = `(async () => {
        const out = { local: 0, sesion: 0, dbs: 0, caches: 0, sw: 0, cookies: 0 };
        try { out.local = localStorage.length; localStorage.clear(); } catch {}
        try { out.sesion = sessionStorage.length; sessionStorage.clear(); } catch {}
        try {
          const dbs = await indexedDB.databases();
          out.dbs = dbs.length;
          await Promise.all(dbs.map((db) => db.name ? new Promise((done) => { const req = indexedDB.deleteDatabase(db.name); req.onsuccess = req.onerror = req.onblocked = () => done(); }) : null));
        } catch {}
        try {
          const keys = await caches.keys();
          out.caches = keys.length;
          await Promise.all(keys.map((key) => caches.delete(key)));
        } catch {}
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          out.sw = regs.length;
          await Promise.all(regs.map((reg) => reg.unregister()));
        } catch {}
        try {
          const names = document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter(Boolean);
          out.cookies = names.length;
          for (const name of names) document.cookie = name + '=; Max-Age=0; path=/';
        } catch {}
        return out;
      })()`;
      const res = await sendAction(signal, 'Runtime.evaluate', { expression: CLEAN_EXPRESSION, returnByValue: true, awaitPromise: true }, tab.cdpSessionId);
      // El guion borra solo `document.cookie`: las HttpOnly (la cookie de sesión típica) siguen vivas y el
      // sitio queda logueado. Se borran por CDP, que sí las ve.
      const cdpCookies = await sendCdp('Network.getCookies', { urls: [origin + '/', target] }, tab.cdpSessionId, 20000, signal).catch(() => ({ cookies: [] }));
      let removedCookies = 0;
      for (const cookie of Array.isArray(cdpCookies?.cookies) ? cdpCookies.cookies : []) {
        guardAction(signal);
        if (typeof cookie?.name !== 'string' || cookie.name === '') continue;
        const cleared = await sendCdp('Network.deleteCookies', {
          name: cookie.name,
          ...(typeof cookie.domain === 'string' ? { domain: cookie.domain } : {}),
          ...(typeof cookie.path === 'string' ? { path: cookie.path } : {}),
        }, tab.cdpSessionId, 20000, signal).then(() => true, () => false);
        if (cleared) removedCookies += 1;
      }
      // Solo para el reload inicial de `fresh`: el próximo `reload` lo vuelve a false (no es opt-in permanente).
      tab.cacheDisabled = true;
      await sendCdp('Network.setCacheDisabled', { cacheDisabled: true }, tab.cdpSessionId, 20000, signal).catch(() => {});
      const removed = { ...(res?.result?.value ?? {}), cookies: removedCookies };
      return { tab_id: tab.tabId, origin, cleared: true, cache_disabled: true, note: 'Caché desactivada hasta el próximo reload, que la reactiva', removed };
    }

    if (cmd === 'screenshot') {
      const sid = parseFlag(args, '--session');
      const outPath = parseFlag(args, '--out');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const ref = parseFlag(args, '--ref');
      const fullPage = args.includes('--full-page');
      if (fullPage && ref !== undefined) throw Object.assign(new Error('fullPage y ref son mutuamente excluyentes'), { code: 'invalid' });
      if (fullPage) {
        const captured = await captureFullPage(tab);
        if (tab.tabId === session.activeTabId) syncScreencast(session, { restart: true });
        const { buffer, dims, truncated } = captured;
        const thumbnailId = rememberThumbnail(session, tab, buffer, dims);
        return { tab_id: tab.tabId, ...dims, byte_size: buffer.length, format: 'png', thumbnail_id: thumbnailId, truncated,
          ...(truncated ? { note: 'Captura recortada al límite de tamaño.' } : {}) };
      }
      // Con la vista a la densidad del monitor (dpr > 1) la captura para el agente igual sale en píxeles
      // CSS: el mismo tamaño de siempre y no más tokens de imagen.
      let shot;
      // Qué parte del documento cubre la imagen (px CSS), para el clic por coordenadas sobre ella.
      let area = null;
      if (ref !== undefined) {
        // Con `--ref` se recorta al elemento, no la vista entera.
        const clip = await elementClip(tab, ref);
        area = clip;
        shot = await captureScreenshot(sendCdp, {
          format: 'png',
          clip: { ...clip, scale: session.dpr > 1 ? 1 / session.dpr : 1 },
        }, tab.cdpSessionId);
      } else if (session.dpr > 1) {
        const metrics = await sendCdp('Page.getLayoutMetrics', {}, tab.cdpSessionId).catch(() => null);
        const view = metrics?.cssVisualViewport;
        if (view && view.clientWidth > 0 && view.clientHeight > 0) {
          area = { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight };
          shot = await captureScreenshot(sendCdp, {
            format: 'png',
            clip: { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight, scale: 1 / session.dpr },
          }, tab.cdpSessionId).catch(() => null);
        }
      }
      const clipped = shot != null;
      if (!clipped) {
        // La medida de la vista y la captura van juntas (antes, una después de la otra). `optimizeForSpeed`
        // se probó y se descartó: la misma captura pesaba un 44 % más.
        const [metrics, full] = await Promise.all([
          sendCdp('Page.getLayoutMetrics', {}, tab.cdpSessionId).catch(() => null),
          captureScreenshot(sendCdp, { format: 'png', fromSurface: true }, tab.cdpSessionId),
        ]);
        const view = metrics?.cssVisualViewport;
        area = view ? { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight } : null;
        shot = full;
      }
      // Para recortar, Chrome cambia el tamaño de la vista un instante y el screencast manda ese cuadro;
      // en una página quieta no llega otro y el panel quedaba mostrando el recorte agrandado. Un cuadro nuevo.
      if (clipped && tab.tabId === session.activeTabId) syncScreencast(session, { restart: true });
      const buf = Buffer.from(shot.data || '', 'base64');
      if (outPath) {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, buf);
      }
      const dims = pngDimensions(buf);
      const captureId = rememberCapture(tab, area, dims);
      rememberThumbnail(session, tab, buf, dims, outPath);
      return {
        tab_id: tab.tabId,
        path: outPath || '',
        width: dims.width,
        height: dims.height,
        byte_size: buf.length,
        format: 'png',
        ...(captureId ? { capture_id: captureId } : { capture_unavailable: 'no se pudo medir la vista' }),
      };
    }

    if (cmd === 'window' && args[1] === 'resize') {
      const session = getSession(parseFlag(args, '--session'));
      await resizeSession(session, { width: parseFlag(args, '--width'), height: parseFlag(args, '--height') });
      return {
        window_id: session.windowId,
        width: session.width,
        height: session.height,
      };
    }

    if (cmd === 'emulate') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const off = args.includes('--off');
      if (off) {
        await applyMetrics(session, tab);
        // «off» limpia todo: también el tema y el tacto, no solo el tamaño.
        await sendCdp('Emulation.setEmulatedMedia', { media: '', features: [] }, tab.cdpSessionId);
        tab.emulatedMedia = {};
        await sendCdp('Emulation.setTouchEmulationEnabled', { enabled: false }, tab.cdpSessionId).catch(() => {});
        return { tab_id: tab.tabId, cleared: true };
      }
      const scheme = parseFlag(args, '--color-scheme');
      if (scheme !== undefined && !COLOR_SCHEMES.includes(scheme)) {
        throw Object.assign(new Error(`--color-scheme debe ser ${COLOR_SCHEMES.join(' o ')}`), { code: 'invalid' });
      }
      const reduced = parseFlag(args, '--reduced-motion');
      if (reduced !== undefined && !REDUCED_MOTIONS.includes(reduced)) {
        throw Object.assign(new Error(`--reduced-motion debe ser ${REDUCED_MOTIONS.join(' o ')}`), { code: 'invalid' });
      }
      const preset = Object.hasOwn(DEVICE_SIZES, parseFlag(args, '--device') ?? '') ? DEVICE_SIZES[parseFlag(args, '--device')] : undefined;
      const sized = preset !== undefined || parseFlag(args, '--width') !== undefined || args.includes('--mobile');
      if (!sized && scheme === undefined && reduced === undefined) throw Object.assign(new Error('nada que emular: pasa --device, --width y --height, --color-scheme, --reduced-motion o --off'), { code: 'invalid' });
      const reply = { tab_id: tab.tabId, cleared: false };
      if (sized) {
        const width = clampInt(parseFlag(args, '--width'), VIEWPORT.minWidth, VIEWPORT.maxWidth, preset?.width ?? 390);
        const height = clampInt(parseFlag(args, '--height'), VIEWPORT.minHeight, VIEWPORT.maxHeight, preset?.height ?? 844);
        const mobile = args.includes('--mobile') || preset !== undefined;
        await sendCdp('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: mobile ? 2 : 1,
          mobile,
        }, tab.cdpSessionId);
        tab.emulatedDpr = mobile ? 2 : 1;
        await sendCdp('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false }, tab.cdpSessionId).catch(() => {});
        Object.assign(reply, { width, height, mobile });
      }
      if (scheme !== undefined || reduced !== undefined) {
        const colorScheme = scheme ?? tab.emulatedMedia.colorScheme;
        const reducedMotion = reduced ?? tab.emulatedMedia.reducedMotion;
        const features = [];
        if (colorScheme !== undefined) features.push({ name: 'prefers-color-scheme', value: colorScheme });
        if (reducedMotion !== undefined) features.push({ name: 'prefers-reduced-motion', value: reducedMotion });
        await sendCdp('Emulation.setEmulatedMedia', { features }, tab.cdpSessionId);
        tab.emulatedMedia = { colorScheme, reducedMotion };
        if (colorScheme !== undefined) reply.color_scheme = colorScheme;
        if (reducedMotion !== undefined) reply.reduced_motion = reducedMotion;
      }
      return reply;
    }

    if (cmd === 'tab') {
      const sub = args[1];
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);

      if (sub === 'list') {
        const scope = parseFlag(args, '--scope') || 'all';
        // Dirección y título vienen al día por los eventos de los targets: no se evalúa en cada pestaña
        // (una página ocupada colgaba la lista hasta el tiempo límite de CDP).
        const agentTabs = [];
        for (const t of session.tabs.values()) {
          agentTabs.push({
            tab_id: t.tabId,
            window_id: session.windowId,
            title: t.title || t.url || 'about:blank',
            url: t.url || 'about:blank',
            active: t.tabId === session.activeTabId,
            scope: 'agent',
          });
        }
        // Por esta vía (la del agente) nunca salen las pestañas personales: sus títulos y
        // direcciones (todo lo que la persona tiene abierto) no van al modelo.
        if (scope === 'user') return { tabs: [], note: USER_TABS_PRIVATE };
        return { tabs: agentTabs };
      }

      if (sub === 'create') {
        const url = parseFlag(args, '--url') || 'about:blank';
        assertNavigable(url);
        const makeActive = !args.includes('--no-active');
        const tab = await createTabInSession(session, url, makeActive, signal);
        return {
          tab_id: tab.tabId,
          window_id: session.windowId,
          url: tab.url,
        };
      }

      if (sub === 'select') {
        const pos = parsePositionalAfter(args, 2, new Set(['--session']));
        // El id va tal cual a getTab: pasar `Number(...)` convertía «abc» en NaN y elegía otra pestaña.
        const wanted = pos[0] ?? parseFlag(args, '--tab-id');
        if (wanted === undefined) {
          throw Object.assign(new Error(`tab select necesita el id de la pestaña. Pestañas disponibles: ${tabIdsOf(session)}`), { code: 'invalid_tab_id' });
        }
        const tab = getTab(session, wanted);
        session.activeTabId = tab.tabId;
        resetCursor(session);
        await sendCdp('Page.bringToFront', {}, tab.cdpSessionId).catch(() => {});
        syncScreencast(session);
        emitTabs(session.sessionId);
        return {
          tab_id: tab.tabId,
          window_id: session.windowId,
        };
      }

      if (sub === 'close') {
        const pos = parsePositionalAfter(args, 2, new Set(['--session']));
        // Como `select`: el id va tal cual a getTab. Number(...) convertía «abc» en NaN y devolvía éxito sin cerrar nada.
        const wanted = pos[0] ?? parseFlag(args, '--tab-id');
        if (wanted === undefined) {
          throw Object.assign(new Error(`tab close necesita el id de la pestaña. Pestañas disponibles: ${tabIdsOf(session)}`), { code: 'invalid_tab_id' });
        }
        const tab = getTab(session, wanted);
        const wasLast = session.tabs.size === 1;
        const closedId = tab.tabId;
        await sendCdp('Target.closeTarget', { targetId: tab.targetId }).catch(() => {});
        await forgetTab(tab);
        if (wasLast) {
          const replacement = session.tabs.get(session.activeTabId);
          if (replacement) {
            return { tab_id: closedId, closed_last: true, recreated: 'about:blank', new_tab_id: replacement.tabId, note: `Era la última pestaña: quedó recreada about:blank (pestaña ${replacement.tabId})` };
          }
          return { tab_id: closedId, closed_last: true, recreated: null, note: 'Era la última pestaña: no hay pestaña activa (No active tab)' };
        }
        return { tab_id: closedId };
      }

      if (sub === 'borrow') {
        throw Object.assign(new Error(USER_TABS_PRIVATE), { code: 'user_tabs_private' });
      }

      if (sub === 'return') {
        // No hay pestañas prestadas que devolver: fallar en vez de inventar un éxito.
        throw Object.assign(new Error(USER_TABS_PRIVATE), { code: 'user_tabs_private' });
      }
    }

    if (cmd === 'evaluate') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const pos = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--timeout', '--frame']));
      const expression = pos[0] || '';
      const frame = await selectFrame(sendCdp, tab, parseFlag(args.slice(0, args.indexOf('--') === -1 ? args.length : args.indexOf('--')), '--frame'));
      const res = await sendAction(signal, 'Runtime.evaluate', {
        expression,
        ...(frame ? { uniqueContextId: frame.uniqueContextId } : {}),
        returnByValue: true,
        awaitPromise: true,
      }, tab.cdpSessionId, parseMs(parseFlag(args, '--timeout'), 20000));
      const failed = pageExceptionText(res?.exceptionDetails);
      await refreshTabMeta(tab);
      // Una excepción de la página no es un resultado (no `ok: true, value: null`).
      if (failed !== undefined) return { tab_id: tab.tabId, ok: false, error: failed };
      const val = res?.result?.value ?? null;
      return { tab_id: tab.tabId, ok: true, value: val, result: val };
    }

    if (cmd === 'observe' || cmd === 'snapshot') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const maxTokens = Number(parseFlag(args, '--max-tokens'));
      // ~4 caracteres por token. Sin tope pedido, 40 000 por página (como web_fetch); el resto, con cursor.
      const limit = Number.isFinite(maxTokens) && maxTokens > 0 ? Math.max(400, Math.round(maxTokens * 4)) : OBSERVE_PAGE_CHARS;
      const cursorArg = parseFlag(args, '--cursor');
      const frameArg = parseFlag(args, '--frame');
      if (cursorArg !== undefined) {
        if (frameArg !== undefined) throw Object.assign(new Error('continúa la observación con cursor sin frame'), { code: 'invalid' });
        // La continuación usa la misma captura (las mismas refs): no se vuelve a leer la página.
        const cursor = parseObserveCursor(cursorArg);
        const saved = tab.observation;
        if (!cursor || !saved || saved.id !== cursor.id || saved.url !== tab.url || cursor.start > saved.text.length
          || (saved.frameId && tab.frameContexts.get(saved.frameId)?.uniqueId !== saved.uniqueContextId)) {
          throw Object.assign(new Error('cursor vencido: la página cambió o hubo otra observación; observa de nuevo sin cursor'), { code: 'invalid' });
        }
        return observeReply(tab, cmd, saved, observationPage(saved, cursor.start, limit));
      }
      const frame = await selectFrame(sendCdp, tab, frameArg);
      tab.observation = undefined;
      const res = await sendCdp('Runtime.evaluate', {
        ...(frame ? { uniqueContextId: frame.uniqueContextId } : {}),
        expression: `(() => {
          const rootsOf = ${openDomRoots};
          const roots = [...rootsOf(document)];
          const pending = [window.top];
          for (let i = 0; i < pending.length; i += 1) {
            try {
              const view = pending[i];
              const doc = view.document;
              for (const root of doc === document ? roots : rootsOf(doc)) {
                for (const el of root.querySelectorAll('[data-dsh-ref]')) el.removeAttribute('data-dsh-ref');
              }
              for (let j = 0; j < view.frames.length; j += 1) pending.push(view.frames[j]);
            } catch { /* Marco de otro origen. */ }
          }
          const lines = [];
          lines.push('Page: ' + (document.title || '(untitled)'));
          lines.push('URL: ' + location.href);
          lines.push('');
          let refCount = 0;
          // Los marcos también: su contenido no entra en la observación y sin esto el agente no sabía que
          // había uno (un pago, un mapa, un formulario incrustado).
          const nodes = (function* () {
            for (const root of roots) yield* root.querySelectorAll('a[href], button, input, textarea, select, summary, [role="button"], [role="link"], [contenteditable="true"], h1, h2, h3, h4, iframe');
          })();
          const secretField = ${SECRET_FIELD};
          for (const el of nodes) {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) continue;
            const style = getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none') continue;
            refCount += 1;
            const ref = 'e' + refCount;
            el.setAttribute('data-dsh-ref', ref);
            const tag = el.tagName.toLowerCase();
            const type = tag === 'input' ? el.type : '';
            const sensitive = type === 'password' || secretField.test(el.name || '');
            const role = el.getAttribute('role') || tag;
            if (tag === 'iframe') {
              let same = false;
              try { same = Boolean(el.contentDocument); } catch {}
              const src = String(el.src || el.getAttribute('srcdoc') && 'srcdoc' || '').slice(0, 200);
              lines.push('@' + ref + ' [iframe' + (same ? ' same-origin' : '') + '] ' + JSON.stringify(String(el.title || el.name || '').trim().slice(0, 120)) + (src ? ' src=' + src : ''));
            } else {
              const label = sensitive ? '(oculto)' : String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().replace(/\\s+/g, ' ').slice(0, 120);
              const state = [];
              if (type && type !== 'text') state.push('type=' + type);
              if (el.disabled || el.getAttribute('aria-disabled') === 'true') state.push('disabled');
              if ((type === 'checkbox' || type === 'radio') ? el.checked : el.getAttribute('aria-checked') === 'true') state.push('checked');
              if (el.getAttribute('aria-expanded') === 'true') state.push('expanded');
              if (el.getAttribute('aria-pressed') === 'true') state.push('pressed');
              if (el.required) state.push('required');
              if (el.readOnly && (tag === 'input' || tag === 'textarea')) state.push('readonly');
              if (el.willValidate && el.validity && !el.validity.valid) state.push('invalid');
              if (el === el.getRootNode().activeElement) state.push('focused');
              if (!sensitive && tag === 'select' && el.selectedOptions?.length) state.push('value=' + JSON.stringify(String(el.selectedOptions[0].textContent || '').trim().slice(0, 60)));
              lines.push('@' + ref + ' [' + role + (state.length ? ' ' + state.join(' ') : '') + '] ' + JSON.stringify(label));
            }
            if (refCount >= ${OBSERVE_MAX_REFS}) {
              lines.push('(hay más controles: se numeraron los primeros ${OBSERVE_MAX_REFS})');
              break;
            }
          }
          const fullText = (document.body?.innerText || '').trim();
          const bodyText = fullText.slice(0, ${OBSERVE_MAX_BODY});
          if (bodyText) {
            lines.push('');
            lines.push('--- Content ---');
            lines.push(bodyText);
            if (fullText.length > bodyText.length) lines.push('(texto recortado a ${OBSERVE_MAX_BODY} de ' + fullText.length + ' caracteres)');
          }
          return { text: lines.join('\\n'), refCount };
        })()`,
        returnByValue: true,
      }, tab.cdpSessionId);
      // Una excepción en el guion (una página que rompe `getBoundingClientRect`, por ejemplo) devolvía una
      // observación vacía y el agente creía que la página no tenía nada. Igual que `evaluate` y `extract`.
      const observeFailed = pageExceptionText(res?.exceptionDetails);
      if (observeFailed !== undefined) {
        throw Object.assign(new Error(`no se pudo observar la página: lanzó una excepción al leer el DOM (${observeFailed}); mira ${TOOL.inspect}({ action: "console" })`), { code: 'internal_browser_error' });
      }
      const val = res?.result?.value || { text: '', refCount: 0 };
      // Antes: 150 controles y 4000 caracteres, con `truncated: false` aunque cortara. Ahora la captura se
      // guarda y se entrega por páginas; `truncated` dice la verdad y `next_cursor` sigue.
      const query = parseFlag(args, '--query');
      // Con --query, solo los renglones que lo contienen (como buscar en la página); las refs son las de la
      // observación completa, así que siguen sirviendo para clicar.
      // Sin los renglones del contenido que repiten un control de arriba (menús, pies) ni blancos seguidos.
      const compact = compactObservation(String(val.text || '')).text;
      const found = query !== undefined ? filterObservation(compact, query) : compact;
      const note = dialogNote(tab.dialogLog, tab.dialogSeenSeq ?? 0);
      if (tab.dialogLog?.length) tab.dialogSeenSeq = tab.dialogLog.at(-1).seq;
      const popups = popupNote((session.popupLog ?? []).map((entry) => ({ ...entry, url: session.tabs.get(entry.tabId)?.url ?? entry.url })), session.popupSeenSeq ?? 0);
      if (session.popupLog?.length) session.popupSeenSeq = session.popupLog.at(-1).seq;
      const text = userActivityNote(session) + popups + note + found;
      tab.observation = { id: randomUUID().slice(0, 8), text, refCount: val.refCount || 0, url: tab.url,
        ...(frame ? { frameId: frame.frameId, uniqueContextId: frame.uniqueContextId } : {}) };
      return observeReply(tab, cmd, tab.observation, observationPage(tab.observation, 0, limit));
    }

    if (cmd === 'debug') {
      // bsk_inspect(action=debug)
      const sub = args[1];
      const session = getSession(parseFlag(args, '--session'));
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const id = args[2] && !args[2].startsWith('--') ? args[2] : undefined;
      return debugCommand(tab, sub, id, args);
    }

    if (cmd === 'upload') {
      // Archivos a un <input type="file"> (como file_upload). Las rutas ya vienen absolutas y revisadas
      // por el envoltorio (carpeta del chat, reglas de lectura); acá solo se valida el campo.
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const target = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--file', '--timeout']))[0];
      const uploadSyntax = playwrightSyntaxError(target);
      if (uploadSyntax) throw uploadSyntax;
      const files = parseAllFlags(args, '--file');
      if (!target) throw missingTargetError();
      if (files.length === 0) throw Object.assign(new Error('upload necesita al menos un --file'), { code: 'invalid' });
      for (const file of files) {
        if (!path.isAbsolute(file) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw Object.assign(new Error(`no es un archivo: ${file}`), { code: 'invalid' });
      }
      const res = await evalOnTarget(sendCdp, tab, target, 'return el;', { returnByValue: false, signal });
      const objectId = res?.result?.objectId;
      if (!objectId) throw Object.assign(new Error(`Elemento no encontrado en la página: ${target}`), { code: 'not_found' });
      try {
        const kind = await sendCdp('Runtime.callFunctionOn', {
          objectId,
          functionDeclaration: 'function () { return { file: this.tagName === "INPUT" && this.type === "file", multiple: Boolean(this.multiple), disabled: Boolean(this.disabled) }; }',
          returnByValue: true,
        }, tab.cdpSessionId, 20000, signal);
        const field = kind?.result?.value;
        if (!field?.file) throw Object.assign(new Error(`${target} no es un campo de archivo (<input type="file">)`), { code: 'invalid' });
        if (field.disabled) throw Object.assign(new Error(`${target} está deshabilitado`), { code: 'invalid' });
        if (!field.multiple && files.length > 1) throw Object.assign(new Error(`${target} acepta un solo archivo`), { code: 'invalid' });
        await sendAction(signal, 'DOM.setFileInputFiles', { files, objectId }, tab.cdpSessionId);
      } finally {
        sendCdp('Runtime.releaseObject', { objectId }, tab.cdpSessionId).catch(() => {});
      }
      return { tab_id: tab.tabId, files: files.map((file) => path.basename(file)) };
    }

    if (cmd === 'drag') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const target = parsePositionalAfter(args, 1, DRAG_FLAGS)[0];
      const toTarget = parseFlag(args, '--to');
      const deltaX = Number(parseFlag(args, '--dx') ?? parseFlag(args, '--delta-x')) || 0;
      const deltaY = Number(parseFlag(args, '--dy') ?? parseFlag(args, '--delta-y')) || 0;
      const mode = parseFlag(args, '--mode');
      if (mode !== undefined && mode !== 'press-move-release') throw Object.assign(new Error(`drag --mode ${mode} no está disponible en el navegador interno (solo press-move-release)`), { code: 'invalid' });
      if (!target) throw missingTargetError();
      if (toTarget === undefined && deltaX === 0 && deltaY === 0) throw Object.assign(new Error('drag necesita destino: --to <elemento> o --dx/--dy'), { code: 'invalid' });
      const offset = (flag) => Number(parseFlag(args, flag)) || 0;
      const origin = await resolveElementCenter(tab, target, true, signal);
      const from = { ...origin, x: origin.x + offset('--from-offset-x'), y: origin.y + offset('--from-offset-y') };
      const destination = toTarget !== undefined ? await resolveElementCenter(tab, toTarget, false, signal) : { x: from.x + deltaX, y: from.y + deltaY };
      const to = { ...destination, x: destination.x + offset('--to-offset-x'), y: destination.y + offset('--to-offset-y') };
      // Duración pedida → cantidad de pasos (≈16 ms cada uno); sin ella, 12 pasos como siempre.
      const durationMs = parseMs(parseFlag(args, '--duration'), 0);
      const holdMs = Math.min(parseMs(parseFlag(args, '--hold'), 0), 5000);
      const result = await dragBetween(tab, from, to, {
        holdMs,
        steps: parseFlag(args, '--steps') !== undefined || durationMs <= 0 ? clampInt(parseFlag(args, '--steps'), 1, 50, 12) : clampInt(Math.round(durationMs / 16), 1, 50, 12),
        modifiers: flagModifiers(parseFlag(args, '--modifiers')),
        signal,
      });
      await refreshTabMeta(tab);
      return { tab_id: tab.tabId, x: from.x, y: from.y, to_x: Math.round(to.x), to_y: Math.round(to.y), html5: result.html5 };
    }

    if (cmd === 'click' || cmd === 'hover' || cmd === 'scroll-to') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const pos = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--button', '--click-count', '--capture', '--image-x', '--image-y', '--modifiers', '--settle', '--timeout']));
      const target = pos[0];
      const captureId = cmd === 'click' ? parseFlag(args, '--capture') : undefined;
      // Clic por coordenadas sobre una captura (como el clic en un punto de la pantalla): el punto de la
      // imagen se pasa a la página.
      const box = captureId !== undefined
        ? await capturePoint(tab, captureId, Number(parseFlag(args, '--image-x')), Number(parseFlag(args, '--image-y')))
        : await resolveElementCenter(tab, target, true, signal);
      if (cmd === 'scroll-to') {
        return { tab_id: tab.tabId, x: box.x, y: box.y, width: box.width, height: box.height };
      }
      const modifiers = flagModifiers(parseFlag(args, '--modifiers'));
      await sendAction(signal, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, modifiers }, tab.cdpSessionId);
      if (cmd === 'click') {
        const button = parseFlag(args, '--button') || 'left';
        const modNames = String(parseFlag(args, '--modifiers') ?? '').split(',').map((name) => {
          const key = name.trim().toLowerCase();
          if (key === 'ctrl' || key === 'control') return 'Ctrl';
          if (key === 'meta') return 'Meta';
          if (key === 'alt') return 'Alt';
          if (key === 'shift') return 'Shift';
          return '';
        }).filter(Boolean);
        const gesture = newTabGesture({ modifiers: modNames }, button);
        if (gesture && target) {
          const href = await linkHrefOfTarget(tab, target);
          if (href) {
            const opened = await createTabInSession(session, href, gesture.foreground);
            return { tab_id: tab.tabId, x: box.x, y: box.y, opened_tab_id: opened.tabId, url: href, foreground: gesture.foreground };
          }
        }
        const expectDownload = target ? await downloadExpectation(tab, target) : null;
        tab.recentDownload = null;
        tab.recentDialog = null;
        const dialogMark = Date.now();
        const clickCount = Number(parseFlag(args, '--click-count')) || 1;
        const navBefore = tab.navSeq;
        const genBefore = tab.lifecycle.gen;
        const release = { type: 'mouseReleased', x: box.x, y: box.y, button, clickCount, modifiers };
        try {
          await sendAction(signal, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button, clickCount, modifiers }, tab.cdpSessionId);
        } catch (error) {
          if (error?.name === 'AbortError') await releaseInput(tab, 'Input.dispatchMouseEvent', release);
          throw error;
        }
        // Si el clic abre una pestaña, la de origen queda oculta y Chrome tarda más de 2 s en confirmar que se
        // soltó el botón: alcanza con que la pestaña nueva ya esté adoptada.
        const popup = new Promise((resolve) => { tab.onPopup = resolve; });
        const released = sendCdp('Input.dispatchMouseEvent', release, tab.cdpSessionId);
        let opened;
        try {
          opened = await Promise.race([released.then(() => undefined), popup]);
        } finally {
          tab.onPopup = undefined;
          released.catch(() => {});
        }
        // Antes: 120 ms fijos y listo, aunque el clic abriera otra página (la observación siguiente podía
        // leer la vieja). Ahora 40 ms y, si el marco empezó a cargar, se espera su DOMContentLoaded.
        await sleep(40, signal);
        if (tab.navSeq !== navBefore && !tab.recentDownload && tabByTargetId.get(tab.targetId) === tab && tab.lifecycle.gen === genBefore) {
          for (let i = 0; i < 40 && !tab.recentDownload && tab.lifecycle.gen === genBefore; i += 1) await sleep(25, signal);
        }
        if (tab.navSeq !== navBefore && !tab.recentDownload && tabByTargetId.get(tab.targetId) === tab) {
          const reached = await waitForReadyState(tab, 'domcontentloaded', 10000, signal, genBefore);
          return clickReply(tab, box, { navigated: true, reached, url: tab.url }, signal, expectDownload, dialogMark);
        }
        if (opened) return clickReply(tab, box, { opened_tab_id: opened.tabId }, signal, expectDownload, dialogMark);
        await refreshTabMeta(tab);
        return clickReply(tab, box, {}, signal, expectDownload, dialogMark);
      } else {
        // hover: lo que se despliega al pasar el puntero (menús) necesita un momento antes de observar.
        await sleep(Math.min(parseMs(parseFlag(args, '--settle'), 200), 5000), signal);
      }
      return { tab_id: tab.tabId, x: box.x, y: box.y };
    }

    if (cmd === 'wheel') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const deltaX = Number(parseFlag(args, '--delta-x')) || 0;
      const deltaY = Number(parseFlag(args, '--delta-y')) || 0;
      // Con objetivo, la rueda va sobre él (una lista o un panel con su propio desplazamiento); antes
      // siempre iba al centro de la vista y un contenedor interno no se podía desplazar.
      const target = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--delta-x', '--delta-y', '--modifiers', '--timeout']))[0];
      const point = target !== undefined ? await resolveElementCenter(tab, target, true) : { x: Math.round(session.width / 2), y: Math.round(session.height / 2) };
      const { x, y } = point;
      // La rueda de CDP ya desplaza la página (o el elemento bajo el puntero): sumar un
      // `scrollBy` movería el doble.
      await sendAction(signal, 'Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX,
        deltaY,
        modifiers: flagModifiers(parseFlag(args, '--modifiers')),
      }, tab.cdpSessionId);
      return { tab_id: tab.tabId, x, y, delta_x: deltaX, delta_y: deltaY };
    }

    if (cmd === 'focus' || cmd === 'blur') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const pos = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--timeout']));
      const target = pos[0];
      if (!target) throw missingTargetError();
      // Sin esto, un `text=…` de Playwright se buscaba como CSS y salía «Elemento no encontrado».
      guardAction(signal);
      markAction(signal);
      const val = await evalOnTarget(sendCdp, tab, target, `
        if (!el) return null;
        const wasFocused = document.activeElement === el;
        if (${cmd === 'focus' ? 'true' : 'false'}) el.focus();
        else el.blur();
        return { focused: document.activeElement === el, was_focused: wasFocused };
      `, { signal });
      if (!val) throw Object.assign(new Error(`Elemento no encontrado en la página: ${target}`), { code: 'not_found' });
      return { tab_id: tab.tabId, ...val };
    }

    if (cmd === 'fill') {
      const sid = parseFlag(args, '--session');
      const value = parseFlag(args, '--value') ?? '';
      const noClear = args.includes('--no-clear');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const pos = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--value', '--timeout']));
      const target = pos[0];
      // Primero, escribir de verdad (como teclear: beforeinput/input del navegador), que es lo que esperan
      // los editores enriquecidos y los campos que reaccionan a cada letra. Pisar `value` o
      // `textContent` borraría la estructura de un editor contenteditable.
      guardAction(signal);
      markAction(signal);
      const prepared = await evalOnTarget(sendCdp, tab, target, `
        const noClear = ${noClear ? 'true' : 'false'};
        if (!el) return null;
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        const typable = el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && ['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(type));
        el.focus();
        if (!typable) return { typable: false };
        if (el.isContentEditable) {
          const range = document.createRange();
          range.selectNodeContents(el);
          if (noClear) range.collapse(false);
          const selection = getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        } else if (noClear) {
          try { el.setSelectionRange(el.value.length, el.value.length); } catch {}
        } else {
          el.select();
        }
        return { typable: true, before: el.isContentEditable ? el.textContent : el.value };
      `, { signal });
      if (!prepared) throw Object.assign(new Error(`Campo no encontrado en la página: ${target}`), { code: 'not_found' });
      if (prepared.typable) {
        if (value !== '') await sendAction(signal, 'Input.insertText', { text: value }, tab.cdpSessionId);
        else if (!noClear) await dispatchKey(tab, keyDefinition('Delete'), 0, signal);
        const after = await sendCdp('Runtime.evaluate', {
          expression: `(() => { const el = document.activeElement; return el ? (el.isContentEditable ? el.textContent : el.value) : null; })()`,
          returnByValue: true,
        }, tab.cdpSessionId, 20000, signal).catch((error) => {
          if (error?.name === 'AbortError') throw error;
          return null;
        });
        const now = after?.result?.value;
        const expected = noClear ? String(prepared.before ?? '') + value : value;
        // Quedó escrito (o cambió y el campo lo ajustó: maxlength, formato): listo.
        if (typeof now === 'string' && (now === expected || now !== prepared.before || expected === prepared.before)) {
          return { tab_id: tab.tabId, value_length: value.length };
        }
      }
      // Respaldo: fecha, color, rango… o un campo que no tomó la escritura.
      guardAction(signal);
      markAction(signal);
      const backupVal = await evalOnTarget(sendCdp, tab, target, `
        const val = ${JSON.stringify(String(value))};
        const noClear = ${noClear ? 'true' : 'false'};
        if (!el) return null;
        el.focus();
        if (el.isContentEditable) {
          el.textContent = noClear ? (el.textContent || '') + val : val;
        } else {
          const next = noClear ? String(el.value || '') + val : val;
          const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const desc = Object.getOwnPropertyDescriptor(proto, 'value');
          if (desc?.set) desc.set.call(el, next);
          else el.value = next;
        }
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: val, inputType: 'insertText' }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, length: val.length };
      `, { signal });
      if (!backupVal?.ok) throw Object.assign(new Error(`Campo no encontrado en la página: ${target}`), { code: 'not_found' });
      return { tab_id: tab.tabId, value_length: value.length };
    }

    if (cmd === 'select') {
      const sid = parseFlag(args, '--session');
      const values = parseAllFlags(args, '--value');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const pos = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--value', '--timeout']));
      const target = pos[0];
      guardAction(signal);
      markAction(signal);
      const val = await evalOnTarget(sendCdp, tab, target, `
        const vals = new Set(${JSON.stringify(values)});
        if (!el || el.tagName !== 'SELECT') return null;
        const selectedValues = [];
        const selectedLabels = [];
        for (const opt of el.options) {
          opt.selected = vals.has(opt.value);
          if (opt.selected) {
            selectedValues.push(opt.value);
            selectedLabels.push((opt.label || opt.text || '').trim());
          }
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { multiple: Boolean(el.multiple), selected_values: selectedValues, selected_labels: selectedLabels };
      `, { signal });
      if (!val) throw Object.assign(new Error(`Elemento <select> no encontrado en la página: ${target}`), { code: 'not_found' });
      return { tab_id: tab.tabId, ...val };
    }

    if (cmd === 'press') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const refTarget = parseFlag(args, '--ref') || parseFlag(args, '--selector');
      if (refTarget) {
        // La tecla va al elemento pedido: se enfoca antes (resolverlo sin enfocarlo no basta).
        guardAction(signal);
        markAction(signal);
        const found = await evalOnTarget(sendCdp, tab, refTarget, `
          if (el && typeof el.focus === 'function') el.focus();
          return Boolean(el);
        `, { signal });
        if (!found) throw Object.assign(new Error(`Elemento no encontrado en la página: ${refTarget} (observa de nuevo: las refs cambian al navegar)`), { code: 'not_found' });
      }
      const pos = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--ref', '--selector', '--hold-ms', '--timeout']));
      const keySpec = pos[0] || 'Enter';
      // --hold-ms: la tecla queda apretada ese tiempo.
      await dispatchKey(tab, keyDefinition(keySpec), Math.min(parseMs(parseFlag(args, '--hold-ms'), 0), 10000), signal);
      return { tab_id: tab.tabId, key: keySpec };
    }

    if (cmd === 'get-html') {
      const sid = parseFlag(args, '--session');
      // Validar: con `Number(...) || 524288` un -5 pasa y `slice(0, -5)` mutila el HTML sin aviso.
      const rawMax = parseFlag(args, '--max-bytes');
      let maxBytes = 524288;
      if (rawMax !== undefined) {
        const raw = String(rawMax).trim();
        const parsed = Number(raw);
        if (!/^\d+$/u.test(raw) || !Number.isSafeInteger(parsed) || parsed <= 0) {
          throw Object.assign(
            new Error(`--max-bytes tiene que ser un entero positivo (bytes): llegó «${raw.slice(0, 40)}»`),
            { code: 'invalid' },
          );
        }
        maxBytes = parsed;
      }
      const ref = parseFlag(args, '--ref');
      // Un selector CSS sirve igual que un ref: es lo que ya hace screenshot.
      const selector = parseFlag(args, '--selector');
      const htmlSyntax = playwrightSyntaxError(selector);
      if (htmlSyntax) throw htmlSyntax;
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const res = await sendCdp('Runtime.evaluate', {
        expression: `(() => {
          const selector = ${JSON.stringify(selector ?? '')};
          const ref = ${JSON.stringify(ref ? ref.replace(/^@/u, '').toLowerCase() : '')};
          if (selector) return document.querySelector(selector)?.outerHTML ?? '';
          const el = ref ? (${lookupTarget})('@' + ref, ${openDomRoots}) : document.documentElement;
          return el ? el.outerHTML : '';
        })()`,
        returnByValue: true,
      }, tab.cdpSessionId);
      const fullHtml = String(res?.result?.value || '');
      const byteSize = Buffer.byteLength(fullHtml, 'utf8');
      let html = fullHtml;
      if (byteSize > maxBytes) {
        const bytes = Buffer.from(fullHtml, 'utf8');
        let end = Math.min(maxBytes, bytes.length);
        while (end > 0 && (bytes[end] & 0xc0) === 0x80) end -= 1;
        html = bytes.subarray(0, end).toString('utf8');
      }
      return {
        tab_id: tab.tabId,
        html,
        truncated: byteSize > maxBytes,
        byte_size: byteSize,
      };
    }

      if (cmd === 'console') {
      const sid = parseFlag(args, '--session');
      const limit = Number(parseFlag(args, '--limit')) || 50;
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      // `--since now` arranca en la última entrada: lo emitido antes de la llamada no cuenta.
      const sinceRaw = parseFlag(args, '--since');
      const since = sinceRaw === 'now' ? (tab.consoleEntries.at(-1)?.sequence ?? 0) : (Number(sinceRaw) || 0);
      const filtered = tab.consoleEntries.filter((e) => e.sequence > since);
      // La pila solo con --include-stack y el texto al tope pedido.
      const withStack = args.includes('--include-stack');
      const maxChars = Number(parseFlag(args, '--max-text-chars')) || 0;
      const entries = filtered.slice(0, limit).map((entry) => ({
        ...entry,
        stack_trace: withStack ? entry.stack_trace ?? [] : [],
        ...(maxChars > 0 && entry.text.length > maxChars ? { text: entry.text.slice(0, maxChars), truncated: true } : {}),
      }));
      const nextSince = entries.length > 0 ? entries.at(-1).sequence : since;
      return {
        tab_id: tab.tabId,
        entries,
        next_since: nextSince,
        truncated: filtered.length > limit,
      };
    }

    if (cmd === 'network') {
      const sid = parseFlag(args, '--session');
      const limit = Number(parseFlag(args, '--limit')) || 50;
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      // Igual que en console: `--since now` deja fuera lo anterior a la llamada.
      const sinceRaw = parseFlag(args, '--since');
      const since = sinceRaw === 'now' ? (tab.networkEntries.at(-1)?.sequence ?? 0) : (Number(sinceRaw) || 0);
      const filtered = tab.networkEntries.filter((e) => e.sequence > since);
      // Igual que console: el tope de texto pedido se aplica (una
      // redirección OAuth con code y state llenaría el contexto).
      const maxChars = Number(parseFlag(args, '--max-text-chars')) || 0;
      const clip = (value) => (typeof value === 'string' && maxChars > 0 && value.length > maxChars ? value.slice(0, maxChars) : value);
      const entries = filtered.slice(0, limit).map((entry) => {
        if (maxChars <= 0) return entry;
        const url = clip(entry.url);
        const errorText = clip(entry.error_text);
        return {
          ...entry,
          ...(url !== entry.url ? { url, url_truncated: true } : {}),
          ...(errorText !== entry.error_text ? { error_text: errorText, error_truncated: true } : {}),
        };
      });
      const nextSince = entries.length > 0 ? entries.at(-1).sequence : since;
      return {
        tab_id: tab.tabId,
        entries,
        next_since: nextSince,
        truncated: filtered.length > limit,
      };
    }

    // Esperar a que un texto aparezca (o desaparezca con --gone) en la página: «Guardado», «3 resultados»…
    if (cmd === 'wait-for-text') {
      const session = getSession(parseFlag(args, '--session'));
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const text = String(parseFlag(args, '--text') ?? '').trim();
      if (!text) throw Object.assign(new Error('wait-for-text necesita --text'), { code: 'invalid' });
      if (text.length > 500) throw Object.assign(new Error('el texto a esperar tiene más de 500 caracteres'), { code: 'invalid' });
      const gone = args.includes('--gone');
      const timeoutMs = clampInt(parseMs(parseFlag(args, '--timeout'), 10000), 1, 300000, 10000);
      const pollMs = clampInt(parseFlag(args, '--poll-ms'), 16, 2000, 100);
      const probe = textWaitProbe(text);
      const started = Date.now();
      let found = false;
      let known = false;
      const closed = () => Object.assign(new Error('la pestaña se cerró mientras esperaba el texto; abre u observa otra pestaña y repite la espera si corresponde'), { code: 'tab_closed' });
      for (;;) {
        if (tabByTargetId.get(tab.targetId) !== tab) throw closed();
        let res;
        try {
          const remaining = Math.max(1, timeoutMs - (Date.now() - started));
          res = await sendCdp('Runtime.evaluate', { expression: probe, returnByValue: true }, tab.cdpSessionId, remaining, signal);
        } catch (error) {
          if (error?.name === 'AbortError' || signal?.aborted) throw error;
          if (tabByTargetId.get(tab.targetId) !== tab) throw closed();
        }
        if (typeof res?.result?.value?.found === 'boolean') {
          found = res.result.value.found;
          known = true;
        }
        if (known && found !== gone) break;
        if (Date.now() - started >= timeoutMs) break;
        await sleep(Math.min(pollMs, Math.max(1, timeoutMs - (Date.now() - started))), signal);
      }
      return { tab_id: tab.tabId, text, state: gone ? 'gone' : 'visible', satisfied: known && found !== gone, found, elapsed_ms: Date.now() - started };
    }

    // Cookies de la página activa sin sus valores (solo nombre, dominio, banderas, vencimiento y largo).
    if (cmd === 'cookies') {
      const session = getSession(parseFlag(args, '--session'));
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      if (!/^https?:/iu.test(tab.url || '')) return { tab_id: tab.tabId, url: tab.url, total: 0, cookies: [], truncated: false };
      const res = await sendCdp('Network.getCookies', { urls: [tab.url] }, tab.cdpSessionId);
      return { tab_id: tab.tabId, url: tab.url, ...cookieSummary(res?.cookies, clampInt(parseFlag(args, '--limit'), 1, 200, 50)) };
    }

    // PDF de la página (como Imprimir → Guardar como PDF). La ruta ya viene revisada por el envoltorio.
    if (cmd === 'pdf') {
      const session = getSession(parseFlag(args, '--session'));
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const outPath = parseFlag(args, '--out');
      if (!outPath || !path.isAbsolute(outPath) || !/\.pdf$/iu.test(outPath)) throw Object.assign(new Error('pdf necesita --out con una ruta absoluta terminada en .pdf'), { code: 'invalid' });
      if (!/^https?:/iu.test(tab.url || '')) throw Object.assign(new Error('no hay una página abierta para guardar en PDF'), { code: 'invalid' });
      const params = pdfOptions({
        paper: parseFlag(args, '--paper'),
        landscape: args.includes('--landscape'),
        background: !args.includes('--no-background'),
        scale: parseFlag(args, '--scale'),
        ranges: parseFlag(args, '--page-ranges'),
      });
      const res = await sendCdp('Page.printToPDF', params, tab.cdpSessionId, 60000);
      const buf = Buffer.from(String(res?.data ?? ''), 'base64');
      if (!buf.length) throw Object.assign(new Error('el navegador no devolvió el PDF'), { code: 'internal_browser_error' });
      if (buf.length > 50 * 1024 * 1024) throw Object.assign(new Error('el PDF pasa de 50 MB; pide menos páginas con pageRanges'), { code: 'invalid' });
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, buf, { flag: args.includes('--overwrite') ? 'w' : 'wx' });
      return { tab_id: tab.tabId, url: tab.url, path: outPath, byte_size: buf.length, paper: String(parseFlag(args, '--paper') ?? 'a4').toLowerCase(), landscape: params.landscape };
    }

    if (cmd === 'wait-for-element') {
      const session = getSession(parseFlag(args, '--session'));
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      const target = parsePositionalAfter(args, 1, new Set(['--session', '--tab-id', '--state', '--timeout', '--poll-ms']))[0];
      if (!target) throw missingTargetError();
      const state = parseFlag(args, '--state') ?? 'visible';
      if (!['visible', 'hidden', 'attached', 'detached'].includes(state)) throw Object.assign(new Error(`--state debe ser visible, hidden, attached o detached (llegó ${state})`), { code: 'invalid' });
      const timeoutMs = clampInt(parseMs(parseFlag(args, '--timeout'), 10000), 1, 300000, 10000);
      const pollMs = clampInt(parseFlag(args, '--poll-ms'), 16, 2000, 100);
      const probe = `(() => {
        const raw = ${JSON.stringify(String(target).trim())};
        let el;
        try { el = (${lookupTarget})(raw, ${openDomRoots}); } catch { return { invalid: true }; }
        if (!el) return { attached: false, visible: false };
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return { attached: el.isConnected, visible: r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' };
      })()`;
      const met = (value) => (state === 'visible' ? value.visible : state === 'hidden' ? !value.visible : state === 'attached' ? value.attached : !value.attached);
      const started = Date.now();
      let last = { attached: false, visible: false };
      const closed = () => Object.assign(new Error('la pestaña se cerró mientras esperaba el elemento; abre u observa otra pestaña y repite la espera si corresponde'), { code: 'tab_closed' });
      for (;;) {
        if (tabByTargetId.get(tab.targetId) !== tab) throw closed();
        let res;
        try {
          res = await sendCdp('Runtime.evaluate', { expression: probe, returnByValue: true }, tab.cdpSessionId, Math.max(1, timeoutMs - (Date.now() - started)), signal);
        } catch (error) {
          if (error?.name === 'AbortError' || signal?.aborted) throw error;
          if (tabByTargetId.get(tab.targetId) !== tab) throw closed();
          if (error?.code === 'cdp_timeout') break;
          throw error;
        }
        last = res?.result?.value ?? last;
        if (last.invalid) throw Object.assign(new Error(`selector no válido: ${target}`), { code: 'invalid' });
        if (met(last) || Date.now() - started >= timeoutMs) break;
        await sleep(Math.min(pollMs, Math.max(1, timeoutMs - (Date.now() - started))), signal);
      }
      return { tab_id: tab.tabId, target, state, satisfied: met(last), attached: last.attached, visible: last.visible, elapsed_ms: Date.now() - started };
    }

    if (cmd === 'request-help') {
      const sid = parseFlag(args, '--session');
      const session = getSession(sid);
      const tab = getTab(session, parseFlag(args, '--tab-id'));
      // Se pide en el Navegador y se espera la respuesta: contestar «continued» sin más haría creer al
      // agente que la persona ya inició sesión.
      return requestHelp(session, tab, {
        prompt: String(parseFlag(args, '--prompt') ?? '').slice(0, 2000),
        title: parseFlag(args, '--title')?.slice(0, 200),
        targets: parseAllFlags(args, '--target').slice(0, 10),
        criteria: parseCriteria(parseFlag(args, '--completion-criteria')),
        timeoutMs: Math.min(parseMs(parseFlag(args, '--timeout'), 300000), 30 * 60 * 1000),
      }, signal);
    }

    throw new Error(`Comando interno de navegador no soportado: ${args.join(' ')}`);
  }

  const panelWatching = () => [...streams.values()].some((stream) => stream.listeners.size > 0);

  async function closeIdleBrowser() {
    if (sessions.size || panelWatching()) {
      if (!sessions.size) armIdleClose();
      return;
    }
    let probeTarget;
    let cookies = null;
    try {
      const { targetId } = await sendCdp('Target.createTarget', { url: 'about:blank' }, undefined, 5000);
      probeTarget = targetId;
      const { sessionId } = await sendCdp('Target.attachToTarget', { targetId: probeTarget, flatten: true }, undefined, 5000);
      cookies = await sendCdp('Storage.getCookies', {}, sessionId, 5000);
    } catch {
      // Sin lectura de cookies no se cierra: podría haber un inicio de sesión manual.
    } finally {
      if (probeTarget) await sendCdp('Target.closeTarget', { targetId: probeTarget }, undefined, 5000).catch(() => {});
    }
    if (!cookies || cookieBaseline === null) {
      // Un Chromium lento no puede quedar abierto para siempre: se vuelve a intentar en el próximo plazo.
      if (!sessions.size) armIdleClose();
      return;
    }
    if (sessions.size || panelWatching()) {
      if (!sessions.size) armIdleClose();
      return;
    }
    if ((cookies.cookies ?? []).some((cookie) => cookie.session === true && !cookieBaseline.has(`${cookie.domain}\n${cookie.path}\n${cookie.name}`))) return;
    await closeGracefully().catch(() => {});
  }

  function armIdleClose() {
    clearIdleClose();
    if (!browserIdleMs || sessions.size) return;
    idleClose = setTimeout(() => {
      idleClose = null;
      void closeIdleBrowser();
    }, browserIdleMs);
    idleClose.unref?.();
  }

  async function closeSession(sessionId) {
    const session = sessions.get(sessionId);
    if (!session) return;
    sessions.delete(sessionId);
    session.help?.finish('cancelled', 'se cerró el navegador');
    emit(sessionId, { type: 'closed', reason: 'stopped' });
    const closingStream = streams.get(sessionId);
    if (closingStream?.idleTimer) clearTimeout(closingStream.idleTimer);
    streams.delete(sessionId);
    const closingTabs = [...session.tabs.values()];
    for (const tab of closingTabs) {
      tabByTargetId.delete(tab.targetId);
      tabByCdpSession.delete(tab.cdpSessionId);
      if (tab.dialog) clearTimeout(tab.dialog.timer);
    }
    await Promise.allSettled(closingTabs.map((tab) => sendCdp('Target.closeTarget', { targetId: tab.targetId })));
    armIdleClose();
  }

  /** Cambia el área de página de todas las pestañas de la sesión (y la densidad, si viene). */
  async function resizeSession(session, { width, height, dpr } = {}) {
    session.width = clampInt(width, VIEWPORT.minWidth, VIEWPORT.maxWidth, session.width);
    session.height = clampInt(height, VIEWPORT.minHeight, VIEWPORT.maxHeight, session.height);
    if (dpr !== undefined) session.dpr = clampDpr(dpr);
    await Promise.all([...session.tabs.values()].map((tab) => applyMetrics(session, tab).catch(() => {})));
    await syncScreencast(session, { restart: true });
    return { width: session.width, height: session.height, dpr: session.dpr };
  }

  async function dispatchKey(tab, def, holdMs = 0, signal = undefined) {
    const base = { key: def.key, code: def.code, windowsVirtualKeyCode: def.keyCode, nativeVirtualKeyCode: def.keyCode, modifiers: def.modifiers || 0 };
    await sendAction(signal, 'Input.dispatchKeyEvent', {
      ...base,
      type: def.text ? 'keyDown' : 'rawKeyDown',
      ...(def.text ? { text: def.text, unmodifiedText: def.text } : {}),
    }, tab.cdpSessionId);
    try {
      if (holdMs > 0) await sleep(holdMs, signal);
    } finally {
      await releaseInput(tab, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    }
  }

  const BUTTON_BITS = Object.freeze({ left: 1, right: 2, middle: 4 });
  const fractionOf = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 1) throw Object.assign(new Error('punto fuera de la vista'), { code: 'invalid' });
    return n;
  };

  /**
   * El clic de un enlace que parece archivo (atributo download o extensión conocida) espera el aviso
   * de descarga. Un clic cualquiera no espera: si el aviso ya llegó en los 40 ms, igual se informa.
   */
  async function downloadExpectation(tab, target) {
    const raw = String(target || '').trim();
    if (!raw) return null;
    const value = await evalOnTarget(sendCdp, tab, raw, `
      const link = el && el.closest && el.closest('a[href]');
      if (!link) return null;
      let href = '';
      try { href = new URL(link.href, location.href).href; } catch { return null; }
      const named = link.hasAttribute('download');
      let path = '';
      try { path = new URL(href).pathname; } catch { path = ''; }
      const file = /\\.(zip|pdf|exe|dmg|msi|7z|rar|gz|tgz|tar|iso|apk|csv|docx?|xlsx?|pptx?|mp[34]|wav|png|jpe?g|gif|webp|torrent)$/i.test(path);
      return { href, expect: named || file };
    `);
    if (!value || value.expect !== true) return null;
    return { href: typeof value.href === 'string' ? value.href : '' };
  }

  async function clickReply(tab, box, extra, signal, expectDownload, dialogMark) {
    const blocked = await waitForBlockedDownload(tab, signal, expectDownload);
    const dialog = dialogFromClick(tab, dialogMark);
    if (dialog) tab.recentDialog = dialog;
    return {
      tab_id: tab.tabId,
      x: box.x,
      y: box.y,
      ...extra,
      ...(blocked ? { download_blocked: blocked } : {}),
      ...(dialog ? { dialog } : {}),
    };
  }

  /** Diálogo que este clic abrió: sigue abierto, o ya se contestó durante el clic. */
  function dialogFromClick(tab, since) {
    const pending = tab.dialog;
    if (pending?.info) {
      return { type: pending.info.dialog, message: pending.info.message, pending: true };
    }
    const last = (tab.dialogLog ?? []).findLast((entry) => entry.at >= since);
    if (!last) return null;
    return { type: last.type, message: last.message, accepted: last.accepted === true, by: last.by, pending: false };
  }

  async function waitForBlockedDownload(tab, signal, expectDownload) {
    const limit = expectDownload ? 1200 : 0;
    const start = Date.now();
    while (!tab.recentDownload) {
      if (Date.now() - start >= limit) return null;
      await sleep(40, signal);
    }
    return { file: tab.recentDownload.file, url: tab.recentDownload.url };
  }

  /** Enlace http(s) del elemento (o del enlace que lo contiene). `javascript:` y `file:` no cuentan. */
  async function linkHrefOfTarget(tab, target) {
    const raw = String(target || '').trim();
    if (!raw) return null;
    const href = await evalOnTarget(sendCdp, tab, raw, `
      const link = el && el.closest && el.closest('a[href]');
      if (!link) return null;
      try { return new URL(link.href, location.href).href; } catch { return null; }
    `);
    if (typeof href !== 'string' || navigationBlock(href)) return null;
    return href;
  }

  /** Enlace http(s) bajo un punto de la página, o null. `javascript:` y `file:` no cuentan. */
  async function httpLinkAt(tab, x, y) {
    const res = await sendCdp('Runtime.evaluate', {
      expression: `(() => {
        const el = document.elementFromPoint(${x}, ${y});
        const link = el && el.closest && el.closest('a[href]');
        if (!link) return null;
        try { return new URL(link.href, location.href).href; } catch { return null; }
      })()`,
      returnByValue: true,
    }, tab.cdpSessionId);
    const href = res?.result?.value;
    if (typeof href !== 'string' || navigationBlock(href)) return null;
    return href;
  }

  /**
   * Clic del medio, Ctrl+clic y Ctrl+Mayús+clic. En una ventana de Chrome eso lo hace la barra de
   * pestañas; aquí no hay barra, así que lo abre esta sesión. Mayús deja la pestaña nueva delante.
   */
  function newTabGesture(event, button) {
    const mask = modifierMask(event?.modifiers);
    const ctrl = (mask & (MODIFIER_BITS.Ctrl | MODIFIER_BITS.Meta)) !== 0;
    const alt = (mask & MODIFIER_BITS.Alt) !== 0;
    const shift = (mask & MODIFIER_BITS.Shift) !== 0;
    if (alt) return null;
    if (button === 'middle' || (button === 'left' && ctrl)) return { foreground: shift };
    return null;
  }

  /**
   * Entrada directa desde la vista, como la de un navegador de verdad: el punto es una fracción del
   * área de página y va tal cual a `Input.dispatch*`, sin buscar elementos ni pasar por las herramientas.
   * La excepción es el clic que abre un enlace en otra pestaña (medio, Ctrl, Ctrl+Mayús): eso no lo
   * hace la página, y sin la barra de Chrome no ocurriría.
   * - mouse: { action: 'down'|'up'|'move', x, y, button?, clickCount?, modifiers? }
   * - wheel: { x, y, dx, dy, modifiers? }
   * - key: { key: 'Enter' | 'a' | 'Ctrl+a' … }
   * - text: { text } (insertado de una vez, como un pegado o lo que escribe un IME)
   */
  async function input(sessionId, event) {
    const session = getSession(sessionId);
    const tab = getTab(session);
    const type = event?.type;
    if (type === 'mouse') {
      const x = fractionOf(event.x) * session.width;
      const y = fractionOf(event.y) * session.height;
      const button = Object.hasOwn(BUTTON_BITS, event.button) ? event.button : 'left';
      const action = event.action;
      if (action !== 'down' && action !== 'up' && action !== 'move') throw Object.assign(new Error('acción de mouse inválida'), { code: 'invalid' });
      if (action === 'down') session.buttons |= BUTTON_BITS[button];
      if (action === 'up') session.buttons &= ~BUTTON_BITS[button];
      const gesture = newTabGesture(event, button);
      if (action === 'down' && gesture) {
        const href = await httpLinkAt(tab, x, y);
        if (href) {
          session.newTabGesture = { href, button, foreground: gesture.foreground };
          return { newTab: 'down' };
        }
      }
      if (action === 'up' && session.newTabGesture?.button === button) {
        const pending = session.newTabGesture;
        session.newTabGesture = null;
        const href = await httpLinkAt(tab, x, y);
        if (href && href === pending.href) {
          await createTabInSession(session, href, pending.foreground);
          recordActivity(session, 'click');
          recordActivity(session, 'tab', 'create');
          return { newTab: pending.foreground ? 'foreground' : 'background', url: href };
        }
        return { newTab: 'cancelled' };
      }
      const pressed = Object.keys(BUTTON_BITS).find((name) => session.buttons & BUTTON_BITS[name]);
      if (button === 'right' && action === 'down') {
        await sendCdp('Runtime.evaluate', {
          expression: `(() => { window.__dshCtxFired = false; window.addEventListener('contextmenu', () => { window.__dshCtxFired = true; }, { capture: true, once: true }); return true; })()`,
          returnByValue: true,
        }, tab.cdpSessionId).catch(() => {});
      }
      await sendAction(undefined, 'Input.dispatchMouseEvent', {
        type: action === 'down' ? 'mousePressed' : action === 'up' ? 'mouseReleased' : 'mouseMoved',
        x,
        y,
        modifiers: modifierMask(event.modifiers),
        button: action === 'move' ? (pressed ?? 'none') : button,
        buttons: session.buttons,
        clickCount: action === 'move' ? 0 : clampInt(event.clickCount, 1, 3, 1),
      }, tab.cdpSessionId);
      // Clic derecho real: si `Input.dispatchMouseEvent` no disparó `contextmenu` nativo tras soltar, se emite uno sintético sin duplicar.
      if (button === 'right' && action === 'up') {
        await sendCdp('Runtime.evaluate', {
          expression: `(() => {
            if (window.__dshCtxFired) return false;
            const el = document.elementFromPoint(${Number(x)}, ${Number(y)});
            if (el && typeof el.dispatchEvent === 'function') {
              el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${Number(x)}, clientY: ${Number(y)}, button: 2 }));
            }
            return true;
          })()`,
          returnByValue: true,
        }, tab.cdpSessionId).catch(() => {});
      }
      // Cursor CSS real en vivo: probe liviano y throttled tras el movimiento, solo si cambió el valor.
      if (action === 'move') {
        const now = Date.now();
        if (shouldProbeCursor(session.lastCursorPoint, session.lastCursorAt, x, y, now)) {
          session.lastCursorPoint = { x, y };
          session.lastCursorAt = now;
          probeCursor(tab, x, y).then(({ cursor }) => {
            if (session.lastCursor !== cursor) {
              session.lastCursor = cursor;
              emit(sessionId, { type: 'cursor', cursor });
            }
          }).catch(() => {});
        }
      }
      if (action === 'up') recordActivity(session, 'click');
      scheduleIdleFrame(session, tab);
      return {};
    }
    if (type === 'wheel') {
      const clampDelta = (value) => clampInt(value, -5000, 5000, 0);
      await sendAction(undefined, 'Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: fractionOf(event.x) * session.width,
        y: fractionOf(event.y) * session.height,
        deltaX: clampDelta(event.dx),
        deltaY: clampDelta(event.dy),
        modifiers: modifierMask(event.modifiers),
      }, tab.cdpSessionId);
      recordActivity(session, 'scroll');
      return {};
    }
    if (type === 'key') {
      if (typeof event.key !== 'string' || event.key === '' || event.key.length > 40) throw Object.assign(new Error('tecla inválida'), { code: 'invalid' });
      await dispatchKey(tab, keyDefinition(event.key));
      return {};
    }
    if (type === 'text') {
      if (typeof event.text !== 'string' || event.text === '') return {};
      await sendAction(undefined, 'Input.insertText', { text: event.text.slice(0, 20000) }, tab.cdpSessionId);
      return {};
    }
    throw Object.assign(new Error('entrada inválida'), { code: 'invalid' });
  }

  /** Texto seleccionado en la pestaña activa (un campo con selección o la selección del documento). */
  async function selection(sessionId) {
    const tab = getTab(getSession(sessionId));
    const res = await sendCdp('Runtime.evaluate', {
      expression: `(() => {
        const el = document.activeElement;
        if (el && typeof el.value === 'string' && typeof el.selectionStart === 'number' && el.selectionEnd > el.selectionStart) return el.value.slice(el.selectionStart, el.selectionEnd);
        return String(getSelection() || '');
      })()`,
      returnByValue: true,
    }, tab.cdpSessionId);
    return String(res?.result?.value ?? '').slice(0, 100000);
  }

  /** «Detener» de la barra y de `bsk_page` `stop-loading`: corta la carga y avisa a la vista. */
  async function stopLoading(sessionId, tabId) {
    const tab = getTab(getSession(sessionId), tabId);
    await stopPageLoad(() => sendCdp('Page.stopLoading', {}, tab.cdpSessionId));
    if (tab.loading) {
      tab.loading = false;
      emit(tab.sessionId, { type: 'loading', tabId: tab.tabId, loading: false });
    }
  }

  /**
   * «Borrar datos de navegación»: cierra el navegador interno (todas sus sesiones) y borra su perfil
   * (cookies, inicios de sesión, historial, caché). El próximo uso arranca uno limpio. Solo borra una
   * carpeta que parezca un perfil de navegador (nunca la raíz ni el home por un ajuste mal puesto).
   */
  async function resetProfile() {
    const resolved = path.resolve(profileDir);
    const base = path.basename(resolved).toLowerCase();
    if (!/profile|perfil/u.test(base) || resolved === path.resolve(os.homedir()) || resolved === path.parse(resolved).root) {
      throw Object.assign(new Error(`no borro «${resolved}»: no parece un perfil del navegador interno`), { code: 'invalid' });
    }
    const closed = [...sessions.keys()];
    thumbnails.clear();
    thumbnailByPath.clear();
    for (const set of running.values()) for (const controller of set) controller.abort();
    await cdp.closeGracefully(5000);
    // Windows suelta los archivos un instante después; `rm` reintenta EBUSY/EPERM con espera creciente (~12 s).
    try {
      await fs.promises.rm(resolved, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 });
      return { cleared: true, sessions: closed };
    } catch (error) {
      throw Object.assign(new Error(`no se pudo borrar el perfil del navegador: ${error?.code ?? error}`), { code: 'busy' });
    }
  }

  /**
   * Pedido de ayuda a la persona (iniciar sesión, captcha, código): se muestra en el Navegador y se espera
   * a que conteste («Listo» / «No puedo»), a que se cumplan las condiciones de completado o al tiempo
   * límite. Sin nadie mirando el Navegador no hay a quién pedirle: «disabled», como dice la skill.
   */
  async function requestHelp(session, tab, { prompt, title, targets, criteria, timeoutMs }, signal) {
    const seen = panelVisible(session.sessionId);
    const watched = seen.live || seen.via === 'capturas';
    if (!watched) {
      return {
        tab_id: tab.tabId,
        outcome: 'disabled',
        note: 'Nadie tiene abierto el Navegador de CLDESH. Abre el panel con show_pane({ pane: "browser" }), activa la vista en vivo y repite el pedido.',
      };
    }
    const viaCapture = seen.via === 'capturas';
    if (session.help) await session.help.finish('cancelled', 'reemplazado por otro pedido');
    const highlight = targets.length ? await highlightTargets(tab, targets).catch(() => null) : null;
    if (signal?.aborted) {
      await highlight?.restore();
      throw Object.assign(new Error('tool call aborted'), { name: 'AbortError' });
    }
    const requestId = randomUUID().slice(0, 8);
    return new Promise((resolve) => {
      let timer = null;
      let poll = null;
      const finish = async (outcome, note, completedBy, userNote) => {
        if (session.help !== help) return;
        session.help = null;
        clearTimeout(timer);
        if (typeof poll?.cancel === 'function') poll.cancel(); else clearInterval(poll);
        signal?.removeEventListener('abort', onAbort);
        emit(session.sessionId, { type: 'help', active: false, requestId });
        emit(session.sessionId, { type: 'help-closed', requestId, outcome });
        if (highlight) await highlight.restore();
        const active = session.tabs.get(session.activeTabId);
        if (completedBy === 'user' && active && !active.dialog) await refreshTabMeta(active, 1000);
        resolve({
          tab_id: tab.tabId,
          outcome,
          ...(viaCapture ? { panel_visible_en_capturas: true } : {}),
          ...(completedBy ? { completed_by: completedBy } : {}),
          ...(completedBy === 'user' ? {
            final_url: diagnosticUrl(active?.url), final_title: redactSecrets(active?.title ?? '').slice(0, 300),
            active_tab_id: active?.tabId ?? null, tab_changed: Boolean(active && active.tabId !== tab.tabId),
            ...(userNote ? { user_note: redactSecrets(userNote) } : {}),
          } : {}),
          ...(note ? { note } : {}),
          ...(targets.length ? { resolved_targets: highlight?.resolved ?? [] } : {}),
        });
      };
      const onAbort = () => {
        if (session.help !== help) return;
        void finish('cancelled', 'el agente cortó el pedido');
      };
      const event = { type: 'help', active: true, requestId, reason: prompt, tabId: tab.tabId, prompt,
        hasCriteria: Boolean(criteria), timeoutMs, startedAt: Date.now(), targetCount: targets.length,
        ...(viaCapture ? { via: 'capturas' } : {}), ...(title ? { title } : {}) };
      const help = { requestId, tabId: tab.tabId, event, finish };
      session.help = help;
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => finish('timed_out', 'la persona no contestó a tiempo'), timeoutMs);
      timer.unref?.();
      if (criteria) {
        let since = null;
        // `ececuta` una vuelta a la vez: con `setInterval` y una página lenta se apilaban evaluaciones
        // concurrentes sobre la misma sesión CDP. Y un criterio que no se puede evaluar no es «todavía
        // no se cumple»: termina con `criteria_error` en vez de agotar los cinco minutos.
        let evaluating = false;
        let pollTimer;
        const tick = async () => {
          if (session.help !== help || evaluating) return;
          evaluating = true;
          let met;
          let failure;
          try {
            met = await criteriaMet(tab, criteria);
          } catch (error) {
            failure = error instanceof Error ? error.message : String(error);
            met = false;
          } finally {
            evaluating = false;
          }
          if (session.help !== help) return;
          if (failure !== undefined) {
            finish('criteria_error', `no se pudo evaluar las condiciones de completado: ${failure}`);
            return;
          }
          if (!met) { since = null; pollTimer = setTimeout(tick, 500); pollTimer.unref?.(); return; }
          since ??= Date.now();
          if (Date.now() - since >= (criteria.stable_for_ms ?? 0)) { finish('completed', 'se cumplieron las condiciones de completado', 'criteria'); return; }
          pollTimer = setTimeout(tick, 500);
          pollTimer.unref?.();
        };
        poll = { cancel() { clearTimeout(pollTimer); } };
        pollTimer = setTimeout(tick, 500);
        pollTimer.unref?.();
      }
      emit(session.sessionId, event);
    });
  }

  /** «Listo» o «No puedo» desde el panel. */
  function answerHelp(sessionId, { requestId, done, note } = {}) {
    const userNote = helpNote(note);
    const session = getSession(sessionId);
    const help = session.help;
    if (!help || (requestId !== undefined && requestId !== help.requestId)) return false;
    help.finish(done ? 'continued' : 'cancelled', done ? 'la persona dijo que terminó el paso' : 'la persona dijo que no puede hacerlo', 'user', userNote);
    return true;
  }

  async function highlightTargets(tab, targets) {
    const res = await sendCdp('Runtime.evaluate', {
      expression: `(() => {
        const saved = new Map();
        const keys = ['outline-width', 'outline-style', 'outline-color', 'outline-offset'];
        const lookup = ${lookupTarget};
        const roots = ${openDomRoots};
        const results = ${JSON.stringify(targets)}.map((raw) => {
          const refMatch = /^@?(e\\d+)$/i.exec(raw.trim());
          let el;
          try { el = lookup(raw.trim(), roots); } catch {}
          if (el?.style && !saved.has(el)) {
            saved.set(el, keys.map((key) => [key, el.style.getPropertyValue(key), el.style.getPropertyPriority(key)]));
            try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch {}
            el.style.setProperty('outline', '3px solid #2F8A57', 'important');
            el.style.setProperty('outline-offset', '2px', 'important');
          }
          return refMatch ? { matched: Boolean(el), ref: '@' + refMatch[1].toLowerCase() } : { matched: Boolean(el), selector: raw };
        });
        return {
          results,
          restore() {
            for (const [el, previous] of saved) for (const [key, value, priority] of previous) {
              if (value) el.style.setProperty(key, value, priority);
              else el.style.removeProperty(key);
            }
            saved.clear();
          },
        };
      })()`,
    }, tab.cdpSessionId);
    const objectId = res?.result?.objectId;
    if (!objectId) return null;
    const call = (functionDeclaration, returnByValue = false) => sendCdp('Runtime.callFunctionOn', { objectId, functionDeclaration, returnByValue }, tab.cdpSessionId);
    const restore = async () => {
      await call('function () { this.restore(); }').catch(() => {});
      await sendCdp('Runtime.releaseObject', { objectId }, tab.cdpSessionId).catch(() => {});
    };
    try {
      const report = await call('function () { return this.results; }', true);
      return { resolved: report.result?.value ?? [], restore };
    } catch (error) {
      await restore();
      throw error;
    }
  }

  /** Condiciones de completado del plugin (url_contains, selector_exists, text_missing…). */
  async function criteriaMet(tab, criteria) {
    const res = await sendCdp('Runtime.evaluate', {
      expression: `(() => {
        // Un selector o una expresión mal escritos no son «todavía no se cumple»: se lanzan para que el
        // agente reciba criteria_error en vez de esperar el tiempo máximo a que algo pase solo.
        const bad = (what) => { throw new Error(what); };
        const one = (c) => {
          const text = document.body ? document.body.innerText : '';
          const has = (sel) => {
            try { return Boolean(document.querySelector(sel)); }
            catch (error) { if (error && error.name === 'SyntaxError') return bad('selector inválido: ' + sel); return false; }
          };
          const checks = [];
          if (c.url_contains !== undefined) checks.push(location.href.includes(c.url_contains));
          if (c.url_matches !== undefined) { try { checks.push(new RegExp(c.url_matches).test(location.href)); } catch { return bad('url_matches inválido: ' + c.url_matches); } }
          if (c.selector_exists !== undefined) checks.push(has(c.selector_exists));
          if (c.selector_missing !== undefined) checks.push(!has(c.selector_missing));
          if (c.text_exists !== undefined) checks.push(text.includes(c.text_exists));
          if (c.text_missing !== undefined) checks.push(!text.includes(c.text_missing));
          return checks.length > 0 && checks.every(Boolean);
        };
        const criteria = ${JSON.stringify(criteria)};
        const any = Array.isArray(criteria.any) && criteria.any.length ? criteria.any.some(one) : null;
        const all = Array.isArray(criteria.all) && criteria.all.length ? criteria.all.every(one) : null;
        if (any === null && all === null) return false;
        return (any ?? true) && (all ?? true);
      })()`,
      returnByValue: true,
    }, tab.cdpSessionId);
    const failure = res?.exceptionDetails;
    if (failure !== undefined) {
      const text = failure.exception?.description ?? failure.text ?? 'la condición no se pudo evaluar';
      throw new Error(String(text).split('\n')[0]);
    }
    return res?.result?.value === true;
  }

  /** Respuesta de la persona a un confirm/prompt que la página está esperando. */
  function answerDialog(sessionId, { accept, text } = {}) {
    const session = getSession(sessionId);
    const tab = getTab(session);
    if (!tab.dialog) return false;
    const answered = tab.dialog.settle(Boolean(accept), text, 'desde el panel');
    if (answered) recordActivity(session, 'dialog');
    return answered;
  }

  return {
    async run(args, opts = {}) {
      if (opts.signal?.aborted) {
        return { code: null, stdout: '', stderr: '', timedOut: false, aborted: true };
      }
      // Cada comando se puede cortar: por la señal del plugin, por `killFor(etiqueta)` (Interrumpir o
      // una herramienta que le gana a la captura) o por su tiempo límite; sin esto una
      // navegación lenta sigue hasta su propio límite.
      const controller = new AbortController();
      const mutation = { applied: false };
      mutationStates.set(controller.signal, mutation);
      let timedOut = false;
      const onAbort = () => controller.abort();
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      const limit = Number(opts.timeoutMs);
      const timer = limit > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, limit) : null;
      timer?.unref?.();
      const tag = opts.tag;
      if (tag !== undefined) {
        let set = running.get(tag);
        if (!set) running.set(tag, (set = new Set()));
        set.add(controller);
      }
      const work = executeCommand(args, controller.signal);
      const aborted = new Promise((resolve) => {
        if (controller.signal.aborted) resolve(true);
        else controller.signal.addEventListener('abort', () => resolve(true), { once: true });
      });
      work.catch(() => {});
      const abortedReply = () => {
        if (timedOut && mutation.applied) {
          const message = 'Se agotó el tiempo: la acción pudo haberse aplicado; comprobá antes de repetir.';
          return { code: 1, stdout: JSON.stringify({ code: 'action_maybe_applied', message }), stderr: message, timedOut: false, aborted: false, action_maybe_applied: true };
        }
        return { code: null, stdout: '', stderr: timedOut ? 'timeout' : 'aborted', timedOut, aborted: !timedOut };
      };
      try {
        const winner = await Promise.race([work.then((payload) => ({ payload })), aborted.then(() => null)]);
        if (winner === null) {
          // Antes de contestar, el comando cortado termina su limpieza (p. ej. `Page.stopLoading`): si salía
          // después, con la máquina cargada cancelaba la navegación siguiente, que se informaba «cargada».
          await settleWithin(work, 2000);
          return abortedReply();
        }
        if (args[0] === 'request-help') helpExecution.getStore()?.(winner.payload);
        return {
          code: 0,
          stdout: JSON.stringify(winner.payload),
          stderr: '',
          timedOut: false,
          aborted: false,
        };
      } catch (error) {
        if (controller.signal.aborted) return abortedReply();
        return {
          code: 1,
          stdout: JSON.stringify({
            code: error?.code || 'internal_browser_error',
            message: error instanceof Error ? error.message : String(error),
            ...(error?.net_error ? { net_error: error.net_error } : {}),
          }),
          stderr: error instanceof Error ? error.message : String(error),
          timedOut: false,
          aborted: false,
        };
      } finally {
        if (timer) clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        if (tag !== undefined) {
          const set = running.get(tag);
          set?.delete(controller);
          if (set && set.size === 0) running.delete(tag);
        }
      }
    },
    killFor(tag) {
      const set = running.get(tag);
      if (!set) return 0;
      let killed = 0;
      for (const controller of set) {
        if (!controller.signal.aborted) {
          controller.abort();
          killed += 1;
        }
      }
      return killed;
    },
    killAll() {
      clearIdleClose();
      for (const set of running.values()) for (const controller of set) controller.abort();
      // Igual que en onDisconnect: nadie va a contestar un pedido de ayuda de un navegador que se cierra.
      for (const session of sessions.values()) session.help?.finish('cancelled', 'se cerró el navegador interno');
      sessions.clear();
      shutdownBrowser();
    },
    /** Lo que el panel usa directo, sin pasar por las herramientas del agente (ver control.js). */
    native: {
      closeBrowser: () => closeGracefully(),
      subscribe,
      input,
      selection,
      recordUserActivity: (id, kind, detail) => recordActivity(sessions.get(id), kind, detail),
      isAwaitingHelp: (id) => Boolean(sessions.get(id)?.help),
      elementAt: (id, point) => inspectPoint(sendCdp, getTab(getSession(id)), point),
      inspectorSummary: async (id, { tabId }) => {
        const tab = getTab(getSession(id), tabId);
        const { url, title, viewport, readyState } = await inspectPageInfo(sendCdp, tab);
        return { ...diagnosticCounts(tab), url, title, viewport, readyState };
      },
      inspectorConsole: (id, options) => inspectorConsole(getTab(getSession(id)), options),
      clearConsole: (id) => {
        const session = getSession(id);
        const tab = getTab(session);
        const cleared = tab.consoleEntries.length;
        tab.consoleEntries.length = 0;
        publishDiagnostics(session, true);
        return { tabId: tab.tabId, cleared };
      },
      inspectorNetwork: (id, options) => inspectorNetwork(getTab(getSession(id)), options),
      networkDetail: (id, options) => inspectorNetworkDetail(sendCdp, getTab(getSession(id)), options),
      inspectorStorage: async (id, { tabId, frame }) => {
        const tab = getTab(getSession(id), tabId);
        const selected = await selectFrame(sendCdp, tab, frame === undefined ? undefined : String(frame));
        const storage = await inspectStorage(sendCdp, tab, selected?.frameId);
        const url = selected?.url ?? tab.url;
        const result = /^https?:\/\//iu.test(url) ? await sendCdp('Network.getCookies', { urls: [url] }, tab.cdpSessionId).catch(() => null) : null;
        const { cookies, total, truncated } = cookieSummary(result?.cookies, 50);
        return { ...storage, cookies: { entries: cookies.map(({ value, ...metadata }) => metadata), total, truncated } };
      },
      pageInfo: async (id, { tabId }) => {
        const tab = getTab(getSession(id), tabId);
        const [page, frames] = await Promise.all([inspectPageInfo(sendCdp, tab), inspectFrames(sendCdp, tab)]);
        return { tabId: tab.tabId, ...page, frames: frames.frames, framesTruncated: frames.truncated };
      },
      linkAt: async (sessionId, point) => {
        const session = getSession(sessionId);
        const tab = getTab(session);
        const url = await httpLinkAt(tab, fractionOf(point?.x) * session.width, fractionOf(point?.y) * session.height);
        return { url };
      },
      find: async (sessionId, { query, direction } = {}) => {
        const tab = getTab(getSession(sessionId));
        const res = await sendCdp('Runtime.evaluate', {
          expression: findPageExpression(query, direction),
          returnByValue: true,
        }, tab.cdpSessionId);
        const failed = pageExceptionText(res?.exceptionDetails);
        if (failed !== undefined) throw Object.assign(new Error(failed), { code: 'invalid' });
        const value = res?.result?.value;
        const total = Number.isInteger(value?.total) && value.total >= 0 ? value.total : 0;
        return { found: value?.found === true, total };
      },
      answerDialog,
      answerHelp,
      stopLoading,
      /** Descarga bloqueada en los últimos 5 s, para que el texto del clic se la diga al agente. */
      /** Diálogo que abrió el último clic, para el texto que ve el agente. */
      recentDialog(sessionId) {
        try {
          return getTab(getSession(sessionId)).recentDialog ?? null;
        } catch {
          return null;
        }
      },
      recentDownload(sessionId) {
        try {
          const note = getTab(getSession(sessionId)).recentDownload;
          if (!note || Date.now() - note.at > 5000) return null;
          return { file: note.file, url: note.url };
        } catch {
          return null;
        }
      },
      resetProfile,
      has: (sessionId) => sessions.has(sessionId),
      /** Miniatura guardada por id (bytes y metadatos), o null. */
      thumbnail: (id) => (typeof id === 'string' && thumbnails.get(id)) || null,
      /** Id y tamaño de la miniatura de la captura que se escribió en `outPath`, o null. */
      thumbnailFor: (outPath) => {
        if (typeof outPath !== 'string' || outPath === '') return null;
        const id = thumbnailByPath.get(path.resolve(outPath));
        const thumb = id && thumbnails.get(id);
        return thumb ? { id, width: thumb.width, height: thumb.height, mediaType: thumb.mediaType } : null;
      },
      /** Captura de la vista activa para el botón del panel (PNG en base64). */
      markPanelViewed: (sessionId) => markPanelSeen(sessionId),
      panelVisible: (sessionId) => panelVisible(sessionId),
      capture: async (sessionId) => {
        const session = getSession(sessionId);
        const tab = getTab(session);
        markPanelSeen(sessionId);
        const shot = await sendCdp('Page.captureScreenshot', { format: 'png', fromSurface: true }, tab.cdpSessionId);
        const buf = Buffer.from(shot?.data || '', 'base64');
        const dims = pngDimensions(buf);
        return { data: shot?.data || '', width: dims.width, height: dims.height, url: tab.url, title: tab.title };
      },
      /** Sesiones abiertas (de cualquier chat): las cierra un reinicio de DSH. */
      openSessions: () => sessions.size,
      /** Pedidos registrados por `session request`: sirve para ver que la poda no deja basura. */
      openRequests: () => requests.size,
      /** Estado TLS de la pestaña activa, confirmado por CDP para el documento real. */
      security: (sessionId, tabId = undefined) => {
        const session = getSession(sessionId);
        const tab = getTab(session, tabId);
        return { tab_id: tab.tabId, url: tab.url, ...tab.security };
      },
      /** Consulta estados Permissions API en el documento principal, sin pedir acceso. */
      permissions: async (sessionId, tabId = undefined) => {
        const session = getSession(sessionId);
        const tab = tabId === undefined ? getTab(session) : session.tabs.get(Number(tabId));
        if (!tab) throw new Error(`Tab "${String(tabId).slice(0, 40)}" is not open in session "${session.sessionId}"`);
        const readIdentity = async () => {
          const tree = await sendCdp('Page.getFrameTree', {}, tab.cdpSessionId);
          const frame = tree?.frameTree?.frame;
          if (!frame?.id) throw new Error('Could not identify the active document');
          return { frameId: String(frame.id), loaderId: String(frame.loaderId ?? ''), url: String(frame.url ?? '') };
        };
        const before = await readIdentity();
        let evaluated;
        let evaluationFailed = false;
        try {
          const isolated = await sendCdp('Page.createIsolatedWorld', {
            frameId: before.frameId,
            worldName: 'dsh-readonly-permissions',
            grantUniveralAccess: false,
          }, tab.cdpSessionId);
          if (!Number.isInteger(isolated?.executionContextId)) throw new Error('isolated world unavailable');
          evaluated = await sendCdp('Runtime.evaluate', {
            expression: DOCUMENT_PERMISSIONS_EXPRESSION,
            contextId: isolated.executionContextId,
            awaitPromise: true,
            returnByValue: true,
            userGesture: false,
          }, tab.cdpSessionId);
        } catch {
          // Still inspect document identity below; a context destroyed by navigation gets a useful error.
          evaluationFailed = true;
        }
        const after = await readIdentity();
        if (before.frameId !== after.frameId || before.loaderId !== after.loaderId || before.url !== after.url) {
          throw new Error('The document changed while permission states were being read; retry on the current page');
        }
        if (evaluationFailed || evaluated?.exceptionDetails || !evaluated?.result || !('value' in evaluated.result)) {
          throw new Error('Could not read permission states from the active document');
        }
        const safe = sanitizeDocumentPermissions(evaluated.result.value);
        let runtimeUrl;
        let frameUrl;
        try {
          runtimeUrl = new URL(safe.url);
          frameUrl = new URL(after.url);
        } catch { throw new Error('Could not verify the active document URL'); }
        runtimeUrl.hash = '';
        frameUrl.hash = '';
        if (runtimeUrl.href !== frameUrl.href) throw new Error('The document URL did not match the active CDP frame');
        return {
          tab_id: tab.tabId,
          url: safe.url,
          origin: safe.origin,
          secure_context: safe.secure_context,
          apis: safe.apis,
          permissions: safe.permissions,
          policy: { downloads: 'blocked', personal_profile: 'separate' },
        };
      },
      // Solo para el panel (la persona elige qué traer); el agente no ve estas pestañas.
      userTabs: () => readUserBrowserTabs(options).map((t) => ({ tabId: t.tabId, windowId: t.windowId, title: t.title, url: t.url, active: Boolean(t.active), browser: t.browser, profile: t.profile, scope: 'user' })),
      resize: (sessionId, size) => resizeSession(getSession(sessionId), size),
      size: (sessionId) => {
        const session = getSession(sessionId);
        return { width: session.width, height: session.height, dpr: session.dpr };
      },
    },
  };
}

/**
 * Recorta las filas de una extracción hasta que su JSON entre en el presupuesto de bytes pedido.
 * Se quitan filas del final (las primeras son las que el modelo ve arriba) y se informa.
 * @param {{ rows?: any[], truncated?: boolean, [key: string]: any }} value
 * @param {number} maxBytes
 */
export function fitExtractBytes(value, maxBytes) {
  const size = (data) => Buffer.byteLength(JSON.stringify(data));
  const limit = Number(maxBytes);
  if (!Number.isFinite(limit) || limit <= 0 || size(value) <= limit) return value;
  const marked = (data) => ({ ...data, truncated: true, bytes_truncated: true, max_bytes: limit });

  if (value?.kind === 'meta' && value.meta && typeof value.meta === 'object') {
    const meta = {
      ...value.meta,
      outline: Array.isArray(value.meta.outline) ? [...value.meta.outline] : [],
      images: Array.isArray(value.meta.images) ? [...value.meta.images] : [],
      og: value.meta.og && typeof value.meta.og === 'object' ? { ...value.meta.og } : {},
    };
    const fitted = marked({ ...value, meta });
    const og = Object.keys(meta.og);
    while (size(fitted) > limit) {
      if (meta.images.length > meta.outline.length) meta.images.pop();
      else if (meta.outline.length) meta.outline.pop();
      else if (og.length) delete meta.og[og.pop()];
      else if (meta.canonical !== null) meta.canonical = null;
      else if (meta.description) meta.description = '';
      else if (meta.title) meta.title = '';
      else if (meta.lang) meta.lang = '';
      else break;
    }
    if (size(fitted) <= limit) return fitted;
    const minimalMeta = {
      title: '', lang: '', canonical: null, description: '', og: {}, outline: [], images: [],
      width: Number.isFinite(meta.width) ? meta.width : 0,
      height: Number.isFinite(meta.height) ? meta.height : 0,
      viewportWidth: Number.isFinite(meta.viewportWidth) ? meta.viewportWidth : 0,
      viewportHeight: Number.isFinite(meta.viewportHeight) ? meta.viewportHeight : 0,
      horizontalOverflow: meta.horizontalOverflow === true,
    };
    const minimal = marked({ ...value, meta: minimalMeta });
    if (size(minimal) <= limit) return minimal;
  }

  if (Array.isArray(value?.rows)) {
    let keep = value.rows.length;
    while (keep > 0 && size(marked({ ...value, rows: value.rows.slice(0, keep) })) > limit) {
      // Baja rápido y después de a uno: una tabla de 500 filas no cuesta 500 serializaciones.
      keep = keep > 32 ? Math.floor(keep / 2) : keep - 1;
    }
    let fitted = marked({ ...value, rows: value.rows.slice(0, keep) });
    if (size(fitted) <= limit) return fitted;
    const compact = { ...fitted };
    if (typeof compact.selector === 'string') compact.selector = compact.selector.slice(0, 120);
    if (Array.isArray(compact.columns)) compact.columns = compact.columns.slice(0, 40).map((column) => String(column).slice(0, 80));
    if (Array.isArray(compact.fields)) compact.fields = compact.fields.slice(0, 30).map((field) => typeof field === 'string' ? field.slice(0, 80) : field);
    if (Array.isArray(compact.warnings)) compact.warnings = compact.warnings.slice(0, 3).map((warning) => String(warning).slice(0, 160));
    if (size(compact) <= limit) return compact;
    if (Array.isArray(compact.columns)) compact.columns = [];
    if (Array.isArray(compact.fields)) compact.fields = [];
    compact.selector = '';
    if (size(compact) <= limit) return compact;
    const minimal = marked({
      kind: typeof value.kind === 'string' ? value.kind.slice(0, 32) : 'result',
      rows: [],
      ...(Array.isArray(value.columns) ? { columns: [] } : {}),
      ...(Array.isArray(value.fields) ? { fields: [] } : {}),
      ...(Number.isFinite(value.total_rows) ? { total_rows: value.total_rows } : {}),
    });
    if (size(minimal) <= limit) return minimal;
  } else if (value?.kind === 'discover' && Array.isArray(value.containers)) {
    const compact = marked({
      ...value,
      containers: value.containers.slice(0, 10).map((item) => ({
        ...item,
        ...(typeof item?.selector === 'string' ? { selector: item.selector.slice(0, 120) } : {}),
        ...(typeof item?.label === 'string' ? { label: item.label.slice(0, 120) } : {}),
        ...(typeof item?.sample === 'string' ? { sample: item.sample.slice(0, 80) } : {}),
      })),
      ...(typeof value.note === 'string' ? { note: value.note.slice(0, 200) } : {}),
    });
    if (size(compact) <= limit) return compact;
    const minimal = marked({ kind: 'discover', containers: [], ...(typeof value.note === 'string' ? { note: value.note.slice(0, 120) } : {}) });
    if (size(minimal) <= limit) return minimal;
  }
  return value;
}
