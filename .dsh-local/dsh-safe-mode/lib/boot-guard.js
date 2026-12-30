// Modo seguro del arranque web de CLDESH. `bootGuard` se serializa con toString() y corre en <head>, antes del
// arranque de DSH: no puede usar imports ni nada de afuera de la función.
//
// - Envuelve `window.__ModuleLoader__.create` para quitar de `manifest.plugins` los plugins desactivados.
// - Mira la pantalla de carga (`[data-dsh-boot]`): si muestra «Failed to load plugins», anota qué plugin
//   falló (texto del error contra los ids del manifiesto), recarga sin él y muestra un aviso.
// - El estado vive en localStorage atado al `rev` del grafo: si el grafo cambia (reinicio, parche,
//   código nuevo), se vuelve a probar el arranque normal.

export const STORAGE_KEY = 'dsh-safe-mode';
export const FAILURE_TEXT = 'Failed to load plugins';

export function bootGuard(win, opts) {
  const KEY = opts.storageKey;
  const MAX_ROUNDS = opts.maxRounds;
  const doc = win.document;
  const storage = (() => { try { return win.localStorage; } catch { return null; } })();

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }
  // Mantiene `dsh.workspace.view.v5` compatible entre 0.1.5 y 0.2.x cuando comparten origen en el navegador.
  function sanitizeStorage() {
    if (!storage) return;
    const viewKey = 'dsh.workspace.view.v5';
    try {
      const raw = storage.getItem(viewKey);
      if (raw === null || raw === undefined) return;
      let parsed;
      try { parsed = JSON.parse(raw); } catch { storage.removeItem(viewKey); return; }
      if (!isPlainObject(parsed)) { storage.removeItem(viewKey); return; }
      let repaired = false;
      for (const field of ['groupExpansion', 'sessionOrderByAccount', 'sessionUpdatedAtByAccount']) {
        if (!isPlainObject(parsed[field])) {
          parsed[field] = {};
          repaired = true;
        }
      }
      if (repaired) storage.setItem(viewKey, JSON.stringify(parsed));
    } catch { /* sin almacenamiento: no bloquea el arranque */ }
  }
  sanitizeStorage();

  function readState() {
    try {
      const value = JSON.parse(storage.getItem(KEY) || 'null');
      return value && typeof value === 'object' && Array.isArray(value.disabled) ? value : null;
    } catch { return null; }
  }
  function writeState(value) {
    try {
      if (value) storage.setItem(KEY, JSON.stringify(value));
      else storage.removeItem(KEY);
      return true;
    } catch { return false; }
  }

  function isIdChar(ch) { return /[\w@/.-]/u.test(ch); }
  function mentions(text, id) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(id, from);
      if (at < 0) return false;
      const before = at === 0 ? '' : text[at - 1];
      const after = text[at + id.length] ?? '';
      if ((before === '' || !isIdChar(before)) && (after === '' || !isIdChar(after) || after === '.' && !isIdChar(text[at + id.length + 1] ?? ''))) return true;
      from = at + 1;
    }
  }
  // El que falló al aplicarse se nombra entre paréntesis («loader entry 85a76c87 (<id>)»); los demás
  // mensajes («<id>: pending …», la lista de fallidos) los nombran sueltos.
  function findCulprits(text, ids) {
    const applied = /loader entry \S+ \(([^)\s]+)\)/u.exec(text);
    if (applied && ids.includes(applied[1])) return [applied[1]];
    // En 0.2.x aparecen filas pending para plugins vecinos que esperan un servicio.
    // No deben tratarse como causa: solo cuentan menciones en líneas de fallo explícito.
    const failures = String(text).split('\n').filter((line) =>
      /(?:\b(?:failed|failure|error|did not activate|could not activate|unable to load|load failed)\b|fall(?:o|ó)(?=\s|:|$))/iu.test(line)
      && !/\b(?:pending|waiting for (?:service|dependency)|blocked by)\b/iu.test(line));
    return ids.filter((id) => failures.some((line) => mentions(line, id)));
  }
  function reasonFor(text, id) {
    const line = text.split('\n').map((l) => l.trim()).find((l) => l.includes(id) && l !== id) || text.trim();
    return line.length > 300 ? line.slice(0, 300) + '…' : line;
  }

  let state = readState();
  const boot = { rev: null, ids: [], excluded: [] };

  function applyManifest(system) {
    const manifest = system && system.manifest;
    if (!manifest || !Array.isArray(manifest.plugins)) return;
    boot.rev = manifest.rev;
    boot.ids = manifest.plugins.map((p) => p.id);
    if (state && state.rev !== manifest.rev) { state = null; writeState(null); }
    if (!state) return;
    const disabled = new Set(state.disabled.map((d) => d.id));
    boot.excluded = state.disabled.filter((d) => boot.ids.includes(d.id));
    if (boot.excluded.length === 0) { state = null; writeState(null); return; }
    manifest.plugins = manifest.plugins.filter((p) => !disabled.has(p.id));
    try { win.console.warn('[dsh-safe-mode] arranque sin: ' + boot.excluded.map((d) => d.id).join(', ')); } catch { /* */ }
  }

  function wrapLoader(loader) {
    if (!loader || typeof loader !== 'object' || loader.__dshSafeMode || typeof loader.create !== 'function') return;
    const original = loader.create;
    loader.create = function create(options) {
      const system = original.call(this, options);
      try { applyManifest(system); } catch (error) { try { win.console.error(error); } catch { /* */ } }
      return system;
    };
    loader.__dshSafeMode = true;
  }

  if (win.__ModuleLoader__ !== undefined) wrapLoader(win.__ModuleLoader__);
  else {
    let current;
    Object.defineProperty(win, '__ModuleLoader__', {
      configurable: true,
      enumerable: true,
      get() { return current; },
      set(value) { current = value; wrapLoader(value); },
    });
  }

  function el(tag, attrs, text) {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const darkCss = (root) => root + '{background:#2b2410;color:#f3e3b5;border-color:#6b5520}'
    + root + ' p{color:#d9c690}'
    + root + ' button{background:#1f1a0b;color:#f3e3b5;border-color:#6b5520}'
    + root + ' button:hover{background:#2f2712}';
  const STYLE = '[data-dsh-safe-mode]{position:fixed;z-index:1350;right:16px;top:12px;max-width:min(440px,calc(100vw - 32px));max-height:min(38vh,320px);overflow:auto;box-sizing:border-box;padding:12px 14px;border-radius:10px;font:13px/1.45 system-ui,sans-serif;background:#fff8e6;color:#3d2c00;border:1px solid #e3c170;box-shadow:0 6px 24px rgba(0,0,0,.18);pointer-events:auto}'
    + '[data-dsh-safe-mode] button:hover{background:#fff1cc}'
    + '@media (prefers-reduced-motion:no-preference){[data-dsh-safe-mode]{animation:dsh-safe-mode-in .24s cubic-bezier(.2,0,0,1) backwards}[data-dsh-safe-mode] button{transition:background-color .12s ease,translate .08s linear}[data-dsh-safe-mode] button:active{translate:0 1px}}'
    + '@keyframes dsh-safe-mode-in{from{opacity:0;translate:0 -8px}}'
    + '[data-dsh-safe-mode] b{display:block;margin-bottom:4px;font-size:14px}'
    + '[data-dsh-safe-mode] code{font:12px ui-monospace,monospace;overflow-wrap:anywhere}'
    + '[data-dsh-safe-mode] p{margin:4px 0;color:#5c4705;overflow-wrap:anywhere}'
    + '[data-dsh-safe-mode] [data-actions]{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}'
    + '[data-dsh-safe-mode] button{font:inherit;min-height:44px;padding:0 14px;border-radius:8px;border:1px solid #c9a24a;background:#fff;color:#3d2c00;cursor:pointer}'
    + '[data-dsh-safe-mode] button:focus-visible{outline:2px solid #b5651d;outline-offset:2px}'
    + darkCss('[data-ds-dark-theme] [data-dsh-safe-mode]')
    + '@media (prefers-color-scheme: dark){' + darkCss('html:has([data-dsh-boot]) [data-dsh-safe-mode]') + '}';

  // Qué hacer cuando el modo seguro no alcanza: lo puede seguir cualquiera, sin abrir la consola.
  const logFolder = opts.logFolder === 'dsh-web-next' ? 'dsh-web-next' : 'dsh-web';
  const WHAT_TO_DO = 'Qué hacer: cierra CLDESH desde la bandeja (Cerrar CLDESH…) y vuelve a abrirlo. Si sigue igual, «Copiar el detalle» y pégalo al pedir ayuda. Si lo abriste desde el lanzador, revisa %LOCALAPPDATA%\\' + logFolder + '\\dsh.err.log.';


  function detailText(title, items, note) {
    const lines = [title];
    for (const item of items) lines.push('- ' + item.id + (item.reason ? ': ' + item.reason : ''));
    if (note) lines.push(note);
    try { lines.push('Página: ' + win.location.href.replace(/([?&]token=)[^&#]*/u, '$1…')); } catch { /* */ }
    return lines.join('\n');
  }
  function copyDetail(button, text) {
    const done = (ok) => {
      button.textContent = ok ? 'Detalle copiado' : 'No se pudo copiar';
      win.setTimeout(() => { button.textContent = 'Copiar el detalle'; }, 2500);
    };
    try { win.navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); } catch { done(false); }
  }

  function retryNormal() { writeState(null); win.location.reload(); }

  // «Ocultar» funde el aviso antes de quitarlo; sin WAAPI o con movimiento reducido se quita ya.
  function leave(box) {
    const still = typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || typeof box.animate !== 'function') { box.remove(); return; }
    box.inert = true;
    let gone = false;
    const drop = () => { if (!gone) { gone = true; box.remove(); } };
    box.animate([{ opacity: 1 }, { opacity: 0, translate: '0 -8px' }], { duration: 140, easing: 'ease-in', fill: 'forwards' }).onfinish = drop;
    win.setTimeout(drop, 400);
  }

  function showNotice(title, items, note, closable, urgent) {
    if (!doc.body) return;
    const old = doc.querySelector('[data-dsh-safe-mode]');
    if (old) old.remove();
    const box = el('div', { 'data-dsh-safe-mode': '', role: urgent ? 'alert' : 'status' });
    box.append(el('style', {}, STYLE), el('b', {}, title));
    for (const item of items) {
      const p = el('p');
      p.append(el('code', {}, item.id));
      if (item.reason) p.append(doc.createTextNode(': ' + item.reason));
      box.append(p);
    }
    if (note) box.append(el('p', {}, note));
    const actions = el('div', { 'data-actions': '' });
    const retry = el('button', { type: 'button' }, 'Probar el arranque normal');
    retry.addEventListener('click', retryNormal);
    actions.append(retry);
    const copy = el('button', { type: 'button' }, 'Copiar el detalle');
    copy.addEventListener('click', () => copyDetail(copy, detailText(title, items, note)));
    actions.append(copy);
    if (closable) {
      const hide = () => {
        const current = readState();
        if (current && current.rev === boot.rev) {
          current.hidden = true;
          writeState(current);
          state = current;
        }
        if (typeof win.removeEventListener === 'function') win.removeEventListener('keydown', onKey);
        leave(box);
      };
      const onKey = (event) => {
        if (!event || event.key !== 'Escape') return;
        if (typeof event.preventDefault === 'function') event.preventDefault();
        hide();
      };
      if (typeof win.addEventListener === 'function') win.addEventListener('keydown', onKey);
      const close = el('button', { type: 'button' }, 'Ocultar');
      close.addEventListener('click', hide);
      actions.append(close);
    }
    box.append(actions);
    doc.body.append(box);
  }

  function onFailure(text) {
    const pending = boot.ids.filter((id) => !boot.excluded.some((d) => d.id === id));
    const culprits = findCulprits(text, pending);
    const rounds = state && state.rev === boot.rev ? state.rounds || 0 : 0;
    if (boot.rev === null || culprits.length === 0 || rounds >= MAX_ROUNDS) {
      const cause = boot.rev === null
        ? 'El error es anterior a la carga de complementos: el modo seguro no puede saltearlo.'
        : culprits.length === 0
          ? 'No pude saber qué complemento falló, así que no desactivé ninguno.'
          : 'Ya desactivé ' + boot.excluded.length + ' y el arranque sigue fallando; paré para no seguir apagando complementos.';
      showNotice('CLDESH no pudo arrancar la interfaz', boot.excluded, cause + ' ' + WHAT_TO_DO, false, true);
      return;
    }
    const next = {
      rev: boot.rev,
      rounds: rounds + 1,
      at: new Date().toISOString(),
      disabled: [...boot.excluded, ...culprits.map((id) => ({ id, reason: reasonFor(text, id) }))],
    };
    if (!writeState(next)) {
      showNotice('CLDESH no pudo arrancar la interfaz', [...boot.excluded, ...culprits.map((id) => ({ id }))],
        'No se pudo guardar la exclusión en este navegador. No recargué la página para evitar un bucle. ' + WHAT_TO_DO, false, true);
      return;
    }
    win.location.reload();
  }

  // En 0.3 un complemento no esencial que falla ya no rompe el arranque: el host sigue sin él y solo lo
  // anota en la consola («web boot: warning: …»). Se recogen esas líneas para avisar cuál quedó afuera.
  // Las «pending» (esperan un servicio) no son un fallo y no se cuentan.
  const skipped = [];
  const consoleWarn = win.console && typeof win.console.warn === 'function' ? win.console.warn : null;
  function watchWarn(...args) {
    consoleWarn.apply(win.console, args);
    const text = typeof args[0] === 'string' ? args[0] : '';
    if (!text.startsWith('web boot: warning:')) return;
    for (const line of text.split('\n').slice(1)) {
      const match = /^(\S+): ((?:failed|import failed)\b.*)$/u.exec(line.trim());
      if (match && !skipped.some((item) => item.id === match[1])) skipped.push({ id: match[1], reason: match[2].slice(0, 300) });
    }
  }
  if (consoleWarn) win.console.warn = watchWarn;

  // Solo la pantalla de carga: al montar la app desaparece y dejamos de mirar (el chat puede contener
  // el mismo texto sin que sea un fallo).
  let seenBoot = false;
  let settle = null;
  let done = false;
  let observer = null;
  let watch = null;
  function stop() {
    done = true;
    if (consoleWarn && win.console.warn === watchWarn) win.console.warn = consoleWarn;
    observer?.disconnect();
    observer = null;
    if (settle !== null) win.clearTimeout(settle);
    if (watch !== null) win.clearTimeout(watch);
    settle = watch = null;
  }
  function check() {
    if (done) return;
    const card = doc.querySelector('[data-dsh-boot]');
    if (!card) {
      if (seenBoot) {
        stop();
        if (boot.excluded.length > 0) {
          if (state && state.rev === boot.rev && state.hidden === true) return;
          const one = boot.excluded.length === 1;
          showNotice('Modo seguro: CLDESH arrancó sin ' + (one ? 'un complemento' : boot.excluded.length + ' complementos'),
            boot.excluded, 'Lo que dependa de ' + (one ? 'ese complemento' : 'esos complementos') + ' no va a estar en esta ventana. Al reiniciar CLDESH o cambiar un complemento se vuelve a probar el arranque normal; también puedes probarlo ahora.', true, false);
        } else if (skipped.length > 0) {
          const one = skipped.length === 1;
          showNotice('CLDESH arrancó sin ' + (one ? 'un complemento que falló' : skipped.length + ' complementos que fallaron'),
            skipped, 'Lo que dependa de ' + (one ? 'él' : 'ellos') + ' no va a estar en esta ventana. Al recargar o reiniciar CLDESH se vuelve a intentar.', true, false);
        }
      }
      return;
    }
    seenBoot = true;
    if (!card.textContent?.includes(opts.failureText)) return;
    // El texto renderizado separa las filas del error; solo se lee después de estabilizarse.
    if (settle !== null) win.clearTimeout(settle);
    settle = win.setTimeout(() => {
      settle = null;
      if (done) return;
      const live = doc.querySelector('[data-dsh-boot]');
      if (!live?.textContent?.includes(opts.failureText)) return;
      const text = live.innerText || live.textContent;
      if (!text.includes(opts.failureText)) return;
      stop();
      onFailure(text);
    }, opts.settleMs);
  }
  function start() {
    observer = new win.MutationObserver(check);
    observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
    check();
    watch = win.setTimeout(stop, opts.watchMs);
  }
  if (doc.documentElement) start();

  return { findCulprits, mentions, applyManifest, wrapLoader, check, onFailure, boot, readState };
}

/** Texto del <script> que se inyecta en el HTML de arranque. */
export function bootGuardScript(options = {}) {
  const opts = {
    storageKey: STORAGE_KEY,
    failureText: FAILURE_TEXT,
    maxRounds: 4,
    settleMs: 600,
    watchMs: 180000,
    ...options,
  };
  return `(${bootGuard.toString()})(window,${JSON.stringify(opts).replaceAll('<', '\\u003c')});`;
}
