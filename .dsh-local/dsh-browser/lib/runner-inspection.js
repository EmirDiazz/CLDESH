import { randomUUID } from 'node:crypto';
import { diagnosticUrl, pageExceptionText, redactSecrets, SECRET_FIELD } from './runner-helpers.js';
import { openDomRoots } from './runner-dom.js';
import { pointInPage } from './runner-point.js';

const MAX_FRAMES = 100;
const error = (message, code = 'invalid') => Object.assign(new Error(message), { code });

export async function inspectFrames(send, tab) {
  const command = (session) => (method, params = {}) => send(method, params, session);
  const main = command(tab.cdpSessionId);
  const { frameTree } = await main('Page.getFrameTree');
  if (!frameTree?.frame) throw error('No se pudo leer el árbol de marcos', 'internal_browser_error');
  const viewport = (await main('Page.getLayoutMetrics').catch(() => null))?.cssLayoutViewport;
  const queue = [{ node: frameTree, parentId: null, session: tab.cdpSessionId,
    rect: viewport ? { x: 0, y: 0, width: viewport.clientWidth, height: viewport.clientHeight } : null }];
  const frames = [];
  const accessible = new Set();
  const attached = [];
  let incomplete = false;
  try {
    for (let index = 0; index < queue.length && index < MAX_FRAMES; index += 1) {
      const { node, parentId, owner, remote, rect, session } = queue[index];
      const frame = node.frame;
      let activeSession = session;
      let tree = node;
      if (remote) {
        const got = await send('Target.attachToTarget', { targetId: frame.id, flatten: true }).catch(() => null);
        if (got?.sessionId) {
          activeSession = got.sessionId;
          attached.push(activeSession);
          const reply = await command(activeSession)('Page.getFrameTree').catch(() => null);
          if (reply?.frameTree?.frame?.id === frame.id) tree = reply.frameTree;
          else incomplete = true;
        } else incomplete = true;
      }
      const sameOrigin = !parentId || (!remote && Boolean(accessible.has(parentId) && owner?.accessible));
      if (sameOrigin) accessible.add(frame.id);
      frames.push({ index, frameId: frame.id, parentId, name: String(tree.frame.name || owner?.name || '').slice(0, 200),
        url: diagnosticUrl(tree.frame.url || owner?.url).slice(0, 1000), sameOrigin, rect: owner?.rect ?? rect ?? null });
      const call = command(activeSession);
      const world = await call('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'dsh-inspect' }).catch(() => null);
      const owners = world?.executionContextId === undefined ? [] : await ownedFrames(call, world.executionContextId).catch(() => { incomplete = true; return []; });
      if (!world) incomplete = true;
      const known = new Set((tree.childFrames ?? []).map((child) => child.frame.id));
      const byId = new Map(owners.map((item) => [item.id, item]));
      for (const child of tree.childFrames ?? []) queue.push({ node: child, parentId: frame.id, owner: byId.get(child.frame.id), session: activeSession });
      // Page.getFrameTree omite marcos en otro proceso; solo se adjuntan ids identificados en este DOM.
      for (const item of owners) {
        if (known.has(item.id)) continue;
        const target = (await call('Target.getTargetInfo', { targetId: item.id }).catch(() => null))?.targetInfo;
        queue.push({ node: { frame: { id: item.id, url: target?.url || item.url } }, parentId: frame.id,
          owner: item, remote: target?.type === 'iframe', session: activeSession });
      }
    }
    return { frames, truncated: queue.length > MAX_FRAMES || incomplete };
  } finally {
    await Promise.all(attached.map((sessionId) => send('Target.detachFromTarget', { sessionId }).catch(() => {})));
  }
}

async function ownedFrames(call, contextId) {
  const objectGroup = `dsh-frames-${randomUUID()}`;
  try {
    const array = await call('Runtime.evaluate', { contextId, objectGroup,
      expression: `(() => {
        const matches = [];
        for (const root of (${openDomRoots})(document)) for (const el of root.querySelectorAll('iframe,frame')) {
          if (matches.length >= ${MAX_FRAMES}) return matches;
          matches.push(el);
        }
        return matches;
      })()`,
    });
    const objectId = array.result?.objectId;
    if (!objectId) return [];
    const { result } = await call('Runtime.getProperties', { objectId, ownProperties: true });
    const frames = await Promise.all(result.filter((prop) => /^\d+$/u.test(prop.name) && prop.value?.objectId).map(async (prop) => {
      const elementId = prop.value.objectId;
      const [described, measured] = await Promise.all([
        call('DOM.describeNode', { objectId: elementId, depth: 0 }),
        call('Runtime.callFunctionOn', { objectId: elementId, returnByValue: true, functionDeclaration: `function () {
          const { x, y, width, height } = this.getBoundingClientRect();
          return { accessible: Boolean(this.contentDocument), name: this.name, url: this.src, rect: { x, y, width, height } };
        }` }),
      ]).catch(() => []);
      const id = described?.node?.frameId;
      return id && measured?.result?.value ? { id, ...measured.result.value } : null;
    }));
    return frames.filter(Boolean);
  } finally { await call('Runtime.releaseObjectGroup', { objectGroup }).catch(() => {}); }
}

export async function selectFrame(send, tab, selector) {
  if (selector === undefined) return null;
  const contexts = new Map(tab.frameContexts);
  const { frames } = await inspectFrames(send, tab);
  const exactId = frames.find((frame) => frame.frameId === selector);
  const matches = exactId ? [exactId] : /^\d+$/u.test(selector)
    ? frames.filter((frame) => frame.index === Number(selector))
    : frames.filter((frame) => frame.name === selector);
  if (matches.length === 0) throw error('Marco no encontrado; consulta inspect frames para ver sus índices e ids', 'not_found');
  if (matches.length > 1) throw error('El nombre del marco es ambiguo; usa el frameId de inspect frames');
  const frame = matches[0];
  if (!frame.sameOrigin) throw error('Marco cross-origin o inaccesible; solo se admiten marcos same-origin', 'cross_origin_frame');
  const context = contexts.get(frame.frameId);
  if (!context?.uniqueId || tab.frameContexts.get(frame.frameId) !== context) {
    throw error('El marco cambió o aún no tiene documento; vuelve a consultar inspect frames', 'frame_unavailable');
  }
  return { ...frame, uniqueContextId: context.uniqueId };
}

async function inInspectorWorld(send, tab, expression, frameId) {
  if (!frameId) frameId = (await send('Page.getFrameTree', {}, tab.cdpSessionId)).frameTree?.frame?.id;
  if (!frameId) throw error('No se pudo identificar el documento activo');
  const { executionContextId } = await send('Page.createIsolatedWorld', { frameId, worldName: 'dsh-inspect' }, tab.cdpSessionId);
  const res = await send('Runtime.evaluate', {
    contextId: executionContextId, expression, returnByValue: true, awaitPromise: true,
  }, tab.cdpSessionId);
  if (res.exceptionDetails || !res.result || !Object.hasOwn(res.result, 'value')) throw error('No se pudo consultar el documento', 'internal_browser_error');
  return res.result.value;
}

export async function inspectStorage(send, tab, frameId) {
  const data = await inInspectorWorld(send, tab, `(${storageInPage})()`, frameId);
  if (!data) throw error('El marco cambió a otro origen; vuelve a seleccionarlo', 'cross_origin_frame');
  for (const registration of data.serviceWorker.entries ?? []) registration.scope = diagnosticUrl(registration.scope);
  return data;
}

async function storageInPage() {
  try { if (!window.top.document) return null; } catch { return null; }
  const max = 60;
  const clip = (text) => String(text ?? '').slice(0, 200);
  const list = (items, format) => ({ entries: items.slice(0, max).map(format), total: items.length, truncated: items.length > max });
  const attempt = async (read) => {
    try { return await read(); } catch { return { entries: [], unavailable: true }; }
  };
  const web = (storage) => {
    const total = storage.length;
    const entries = [];
    for (let i = 0; i < Math.min(max, total); i += 1) {
      const key = storage.key(i);
      if (key !== null) entries.push({ key: clip(key), length: storage.getItem(key)?.length ?? null });
    }
    return { entries, total, truncated: total > max };
  };
  const [localStorage, sessionStorage, indexedDB, cacheStorage, serviceWorker] = await Promise.all([
    attempt(() => web(window.localStorage)),
    attempt(() => web(window.sessionStorage)),
    attempt(async () => list(await window.indexedDB.databases(), (db) => clip(db.name))),
    attempt(async () => list(await window.caches.keys(), clip)),
    attempt(async () => ({
      ...list(await navigator.serviceWorker.getRegistrations(), (reg) => ({ scope: clip(reg.scope), state: (reg.active ?? reg.waiting ?? reg.installing)?.state ?? null })),
      controlled: Boolean(navigator.serviceWorker.controller),
    })),
  ]);
  return { origin: location.origin, localStorage, sessionStorage, indexedDB, cacheStorage, serviceWorker };
}

export async function inspectPoint(send, tab, { x, y }) {
  const result = await inInspectorWorld(send, tab, `(${pointInPage})(${JSON.stringify(x)}, ${JSON.stringify(y)}, ${SECRET_FIELD})`);
  if (!result) return null;
  const safe = (text) => redactSecrets(text).slice(0, 300);
  return { ...result, text: safe(result.text), href: result.href ? diagnosticUrl(result.href) : null,
    attributes: Object.fromEntries(Object.entries(result.attributes).map(([name, value]) => [name, safe(value)])) };
}

export async function inspectPageInfo(send, tab) {
  const page = await inInspectorWorld(send, tab, `(() => {
    const root = document.documentElement;
    const scroll = document.scrollingElement || root;
    const nav = performance.getEntriesByType('navigation')[0];
    return { url: location.href, title: document.title.slice(0, 300), viewport: { width: innerWidth, height: innerHeight },
      scrollWidth: scroll.scrollWidth, scrollHeight: scroll.scrollHeight, overflowX: scroll.scrollWidth > root.clientWidth,
      overflowY: scroll.scrollHeight > root.clientHeight, readyState: document.readyState, domNodes: document.getElementsByTagName('*').length,
      performance: { resources: performance.getEntriesByType('resource').length, loadMs: nav ? Math.round(nav.loadEventEnd) : null,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null } };
  })()`);
  return { ...page, url: diagnosticUrl(page.url), title: redactSecrets(page.title) };
}

export function elementInPage(el, secretField) {
  if (!el) return null;
  const view = el.ownerDocument.defaultView;
  const style = view.getComputedStyle(el);
  const rectOf = (node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x, y, width, height };
  };
  const clip = (text) => String(text ?? '').trim().replace(/\s+/g, ' ').slice(0, 240);
  const rect = rectOf(el);
  const sensitive = el.type === 'password' || secretField.test(el.name ?? '');
  const aria = Object.fromEntries(el.getAttributeNames().filter((name) => name.startsWith('aria-')).slice(0, 30)
    .map((name) => [name.slice(0, 100), sensitive ? '(oculto)' : clip(el.getAttribute(name))]));
  const role = clip(el.getAttribute('role')) || null;
  const clippingAncestors = [];
  let shown = rect.width > 0 && rect.height > 0 && (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? (style.display !== 'none' && style.visibility === 'visible'));
  let left = rect.x, right = rect.x + rect.width, top = rect.y, bottom = rect.y + rect.height;
  const parent = (node) => node.assignedSlot ?? node.parentElement ?? node.getRootNode()?.host;
  for (let ancestor = parent(el); ancestor; ancestor = parent(ancestor)) {
    const { overflowX, overflowY, display, opacity } = view.getComputedStyle(ancestor);
    if (opacity === '0' || display === 'none') shown = false;
    if (ancestor === el.ownerDocument.scrollingElement || (overflowX === 'visible' && overflowY === 'visible')) continue;
    const box = rectOf(ancestor);
    const x = box.x + ancestor.clientLeft, y = box.y + ancestor.clientTop;
    const maxX = x + ancestor.clientWidth, maxY = y + ancestor.clientHeight;
    const clipsX = overflowX !== 'visible' && (left < x || right > maxX);
    const clipsY = overflowY !== 'visible' && (top < y || bottom > maxY);
    if ((clipsX || clipsY) && clippingAncestors.length < 16) clippingAncestors.push({ tag: ancestor.localName, id: clip(ancestor.id), rect: box, overflowX, overflowY, clipsX, clipsY });
    if (overflowX !== 'visible') { left = Math.max(left, x); right = Math.min(right, maxX); }
    if (overflowY !== 'visible') { top = Math.max(top, y); bottom = Math.min(bottom, maxY); }
  }
  const styles = Object.fromEntries(['display', 'position', 'zIndex', 'overflow', 'opacity', 'color', 'backgroundColor', 'fontSize', 'fontFamily'].map((key) => [key, clip(style[key])]));
  return { rect, visible: shown,
    inViewport: shown && Math.min(right, view.innerWidth) > Math.max(left, 0) && Math.min(bottom, view.innerHeight) > Math.max(top, 0),
    scrollWidth: el.scrollWidth, scrollHeight: el.scrollHeight, clientWidth: el.clientWidth, clientHeight: el.clientHeight,
    styles, aria, role, clippingAncestors, sensitive };
}

export async function inspectElement(send, tab, resolved) {
  const { result, exceptionDetails } = resolved ?? {};
  if (exceptionDetails) throw error(pageExceptionText(exceptionDetails));
  if (!result?.objectId) throw error('Elemento no encontrado; observa de nuevo antes de usar una ref', 'not_found');
  const objectId = result.objectId;
  const call = (method, params) => send(method, params, tab.cdpSessionId);
  try {
    const measured = await call('Runtime.callFunctionOn', {
      objectId, returnByValue: true,
      functionDeclaration: `function () { return (${elementInPage})(this, ${SECRET_EXPRESSION}); }`,
    });
    const value = measured.result?.value;
    if (!value) throw error('No se pudo medir el elemento');
    const { sensitive, ...element } = value;
    element.accessibleName = null;
    if (!sensitive) {
      const ax = await call('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false }).catch(() => null);
      const name = ax?.nodes?.[0]?.name?.value;
      if (typeof name === 'string') element.accessibleName = redactSecrets(name).slice(0, 240);
    }
    for (const name of Object.keys(element.aria)) element.aria[name] = redactSecrets(element.aria[name]);
    return element;
  } finally { await call('Runtime.releaseObject', { objectId }).catch(() => {}); }
}

const SECRET_EXPRESSION = SECRET_FIELD.toString();
