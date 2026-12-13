// Pantalla de carga CLDESH y transición fluida al montar la app.
// Se inyecta en <head> mediante `webserver/index-inject`: corre antes de cualquier plugin cliente,
// respeta el tema (claro/oscuro), `prefers-reduced-motion` y el contrato de fallo de `dsh-safe-mode`.

export const BOOT_STYLE_ID = 'cldesh-boot-style';

export function bootScreenStyle() {
  return [
    ':root{--cldesh-boot-bg:#FAF9F5;--cldesh-boot-fg:#141413;--cldesh-boot-muted:#5C5B55;--cldesh-boot-accent:#B54F2F;--cldesh-boot-track:#E8E5DC;--cldesh-boot-btn-bg:#FFFFFF;--cldesh-boot-btn-border:#D6D2C7}',
    'body[data-ds-dark-theme]{--cldesh-boot-bg:#1F1E1D;--cldesh-boot-fg:#F5F4ED;--cldesh-boot-muted:#B5B2A8;--cldesh-boot-accent:#E5937A;--cldesh-boot-track:#383633;--cldesh-boot-btn-bg:#2C2B29;--cldesh-boot-btn-border:#4A4844}',
    '@media (prefers-color-scheme:dark){:root:not([data-ds-light-theme]){--cldesh-boot-bg:#1F1E1D;--cldesh-boot-fg:#F5F4ED;--cldesh-boot-muted:#B5B2A8;--cldesh-boot-accent:#E5937A;--cldesh-boot-track:#383633;--cldesh-boot-btn-bg:#2C2B29;--cldesh-boot-btn-border:#4A4844}}',
    'html,body{background:var(--dsw-alias-bg-base,var(--cldesh-boot-bg))}',
    '[data-dsh-boot]{background:var(--dsw-alias-bg-base,var(--cldesh-boot-bg)) !important;color:var(--cldesh-boot-fg);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px;box-sizing:border-box}',
    '[data-dsh-boot] > div{gap:14px !important;max-width:min(360px,100%);text-align:center}',
    '[data-dsh-boot] [data-cldesh-boot-brand]{display:inline-flex;align-items:center;gap:10px;font-size:20px;line-height:26px;font-weight:600;letter-spacing:-.015em;color:var(--cldesh-boot-fg)}',
    '[data-dsh-boot] [data-cldesh-boot-glyph]{display:inline-flex;align-items:center;justify-content:center;width:1em;height:1em;font-size:24px;line-height:1;color:var(--cldesh-boot-accent);transform-origin:50% 50%;animation:cldesh-boot-mark 2.4s linear infinite}',
    '@keyframes cldesh-boot-mark{0%{opacity:.6;transform:rotate(0) scale(.94)}50%{opacity:1;transform:rotate(180deg) scale(1)}100%{opacity:.6;transform:rotate(360deg) scale(.94)}}',
    '[data-dsh-boot] [data-dsh-boot-spinner]{display:none !important}',
    '[data-dsh-boot] [data-cldesh-boot-rail]{width:min(220px,72vw);height:3px;border-radius:999px;background:var(--cldesh-boot-track);overflow:hidden}',
    '[data-dsh-boot] [data-cldesh-boot-fill]{display:block;width:100%;height:100%;border-radius:inherit;background:var(--cldesh-boot-accent);transform-origin:0 50%;transform:scaleX(var(--cldesh-boot-progress,.14));transition:transform 220ms cubic-bezier(.2,0,0,1)}',
    '[data-dsh-boot] [data-cldesh-boot-hint]{font-size:13px;line-height:19px;color:var(--cldesh-boot-muted);min-height:19px}',
    '[data-dsh-boot] [data-cldesh-boot-retry]{margin-top:4px;min-height:44px;padding:0 16px;border-radius:8px;border:1px solid var(--cldesh-boot-btn-border);background:var(--cldesh-boot-btn-bg);color:var(--cldesh-boot-fg);font:500 13px/1 inherit;cursor:pointer;transition:opacity 150ms ease,transform 80ms linear}',
    '[data-dsh-boot] [data-cldesh-boot-retry]:hover{opacity:.9}',
    '[data-dsh-boot] [data-cldesh-boot-retry]:active{transform:translateY(1px)}',
    '[data-dsh-boot] [data-cldesh-boot-retry]:focus-visible{outline:2px solid var(--cldesh-boot-accent);outline-offset:2px}',
    'html[data-cldesh-boot-enter="1"] #root > :first-child:not([data-dsh-boot]){animation:cldesh-app-reveal 180ms cubic-bezier(.2,0,0,1) both}',
    '@keyframes cldesh-app-reveal{from{opacity:0}to{opacity:1}}',
    '@media (prefers-reduced-motion:reduce){[data-dsh-boot] [data-cldesh-boot-glyph]{animation:none !important;opacity:1;transform:none}[data-dsh-boot] [data-cldesh-boot-fill]{transition:none !important}[data-dsh-boot] [data-cldesh-boot-retry]:active{transform:none !important}html[data-cldesh-boot-enter="1"] #root > :first-child:not([data-dsh-boot]){animation:none !important}}',
    '@media (forced-colors:active){[data-dsh-boot] [data-cldesh-boot-rail]{border:1px solid CanvasText}[data-dsh-boot] [data-cldesh-boot-fill]{background:Highlight}}',
  ].join('');
}

/**
 * Mejora la pantalla de carga del host en tiempo real sin romper la detección de fallos de `dsh-safe-mode`.
 * Se serializa con `toString()` para ejecutarse inline en `<head>` (sin imports externos).
 */
export function bootScreenEnhance(win, opts) {
  const doc = win && win.document;
  if (!doc || !doc.documentElement) return { stop: () => {} };
  try {
    if (!doc.documentElement.lang || doc.documentElement.lang.toLowerCase() === 'en') {
      doc.documentElement.lang = 'es';
    }
    if (!doc.title || doc.title === 'DeepSeek Harness') {
      doc.title = 'CLDESH';
    }
  } catch { /* sin bloqueo */ }

  let seenBoot = false;
  let finished = false;
  let slowTimer = null;
  let retryTimer = null;
  let revealTimer = null;
  let observer = null;
  let lastPercent = -1;

  function parsePercent(spinner) {
    if (!spinner || !spinner.style || typeof spinner.style.getPropertyValue !== 'function') return 0;
    const raw = spinner.style.getPropertyValue('--dsh-boot-arc');
    const deg = Number.parseFloat(raw);
    if (!Number.isFinite(deg)) return 0;
    // El host mueve `--dsh-boot-arc` de 72deg (0%) a 288deg (100%).
    return Math.max(0, Math.min(100, Math.round(((deg - 72) / 216) * 100)));
  }

  function statusLabel(percent, slow) {
    if (slow) return 'Tardando un poco más de lo habitual…';
    if (percent >= 88) return 'Preparando la interfaz…';
    if (percent > 0) return `Cargando módulos (${percent} %)…`;
    return 'Iniciando CLDESH…';
  }

  function clearTimers() {
    if (slowTimer !== null) { win.clearTimeout(slowTimer); slowTimer = null; }
    if (retryTimer !== null) { win.clearTimeout(retryTimer); retryTimer = null; }
  }

  function stop() {
    if (finished) return;
    finished = true;
    clearTimers();
    if (observer) { try { observer.disconnect(); } catch { /* nada */ } observer = null; }
  }

  let slow = false;
  let showRetry = false;

  function ensureRetryButton(card) {
    if (!card || card.querySelector('[data-cldesh-boot-retry]')) return;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-cldesh-boot-retry', '');
    btn.textContent = 'Recargar';
    btn.addEventListener('click', () => { try { win.location.reload(); } catch { /* nada */ } });
    card.appendChild(btn);
  }

  function updateBoot(boot) {
    // Si el host entró en pantalla de fallo, no tocamos el contenido: `dsh-safe-mode` lo lee tal cual.
    if (boot.textContent && boot.textContent.includes(opts.failureText)) {
      const rail = boot.querySelector('[data-cldesh-boot-rail]');
      if (rail) rail.remove();
      const retry = boot.querySelector('[data-cldesh-boot-retry]');
      if (retry) retry.remove();
      clearTimers();
      return;
    }
    const card = boot.firstElementChild;
    if (!card) return;
    const spinner = boot.querySelector('[data-dsh-boot-spinner]');
    const children = Array.from(card.children);
    const wordmark = children.find((node) => node !== spinner && !node.hasAttribute('data-cldesh-boot-rail') && !node.hasAttribute('data-cldesh-boot-retry') && !node.hasAttribute('data-cldesh-boot-hint') && (node.textContent === 'HARNESS' || node.hasAttribute('data-cldesh-boot-brand')));
    if (wordmark && !wordmark.hasAttribute('data-cldesh-boot-brand')) {
      wordmark.setAttribute('data-cldesh-boot-brand', '');
      const glyph = doc.createElement('span');
      glyph.setAttribute('data-cldesh-boot-glyph', '');
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = '✻';
      const label = doc.createElement('span');
      label.textContent = 'CLDESH';
      wordmark.replaceChildren(glyph, label);
    }

    let rail = card.querySelector('[data-cldesh-boot-rail]');
    if (!rail) {
      rail = doc.createElement('div');
      rail.setAttribute('data-cldesh-boot-rail', '');
      rail.setAttribute('role', 'progressbar');
      rail.setAttribute('aria-label', 'Progreso de carga de CLDESH');
      rail.setAttribute('aria-valuemin', '0');
      rail.setAttribute('aria-valuemax', '100');
      const fill = doc.createElement('span');
      fill.setAttribute('data-cldesh-boot-fill', '');
      rail.appendChild(fill);
      if (spinner && spinner.parentNode === card) card.insertBefore(rail, spinner.nextSibling);
      else card.appendChild(rail);
    }

    const percent = parsePercent(spinner);
    if (percent !== lastPercent) {
      lastPercent = percent;
      rail.setAttribute('aria-valuenow', String(percent));
      const ratio = Math.max(0.14, percent / 100);
      rail.style.setProperty('--cldesh-boot-progress', ratio.toFixed(3));
    }

    const hint = children.find((node) => node.hasAttribute('data-cldesh-boot-hint'))
      || children.find((node) => node !== wordmark && node !== spinner && node !== rail && !node.hasAttribute('data-cldesh-boot-retry'));
    if (hint) {
      if (!hint.hasAttribute('data-cldesh-boot-hint')) {
        hint.setAttribute('data-cldesh-boot-hint', '');
        hint.setAttribute('role', 'status');
        hint.setAttribute('aria-live', 'polite');
      }
      const nextText = statusLabel(percent, slow);
      if (hint.textContent !== nextText) hint.textContent = nextText;
    }

    if (showRetry) ensureRetryButton(card);
  }

  function triggerReveal() {
    doc.documentElement.setAttribute('data-cldesh-boot-enter', '1');
    if (revealTimer !== null) win.clearTimeout(revealTimer);
    revealTimer = win.setTimeout(() => {
      revealTimer = null;
      doc.documentElement.removeAttribute('data-cldesh-boot-enter');
    }, opts.revealMs);
  }

  function armSlowTimers() {
    if (slowTimer === null) {
      slowTimer = win.setTimeout(() => {
        slowTimer = null;
        slow = true;
        const boot = doc.querySelector('[data-dsh-boot]');
        if (boot) updateBoot(boot);
      }, opts.slowMs);
    }
    if (retryTimer === null) {
      retryTimer = win.setTimeout(() => {
        retryTimer = null;
        showRetry = true;
        const boot = doc.querySelector('[data-dsh-boot]');
        if (boot) updateBoot(boot);
      }, opts.retryMs);
    }
  }

  function sync() {
    if (finished) return;
    const boot = doc.querySelector('[data-dsh-boot]');
    if (!boot) {
      if (seenBoot) {
        stop();
        triggerReveal();
      }
      return;
    }
    if (!seenBoot) {
      seenBoot = true;
      armSlowTimers();
    }
    updateBoot(boot);
  }

  if (typeof win.MutationObserver === 'function') {
    observer = new win.MutationObserver(sync);
    observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style'],
    });
  }
  sync();
  return { sync, stop };
}

export function bootScreenScript(options = {}) {
  const opts = {
    failureText: 'Failed to load plugins',
    slowMs: 8000,
    retryMs: 14000,
    revealMs: 260,
    ...options,
  };
  return `(${bootScreenEnhance.toString()})(window,${JSON.stringify(opts).replaceAll('<', '\\u003c')});`;
}

export function bootScreenInjections(options = {}) {
  return [
    { kind: 'style', text: bootScreenStyle() },
    { kind: 'script', placement: 'head', text: bootScreenScript(options) },
  ];
}
