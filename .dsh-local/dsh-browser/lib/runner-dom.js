// Resolución unificada de elementos DOM (@eN o selector CSS) sobre una pestaña CDP.
// Centraliza validación de sintaxis Playwright, traducción de SyntaxError CSS y errores not_found.
import { invalidSelectorError } from './runner-helpers.js';
import { playwrightSyntaxError } from './selector-syntax.js';

/** Falta el `target` que la acción exige: distinto de «el elemento no está en la página». */
export function missingTargetError() {
  return Object.assign(new Error('Falta el target: pasa un @eN de un observe reciente o un selector CSS'), { code: 'missing_target' });
}

export function* openDomRoots(root, maxDepth = 8) {
  const pending = [[root, 0]];
  for (let i = 0; i < pending.length; i += 1) {
    const [current, depth] = pending[i];
    yield current;
    if (depth < maxDepth) for (const el of current.querySelectorAll('*')) {
      if (el.shadowRoot) pending.push([el.shadowRoot, depth + 1]);
    }
  }
}

export function lookupTarget(raw, roots) {
  const ref = /^@?(e\d+)$/i.exec(raw);
  if (!ref) return document.querySelector(raw);
  const selector = '[data-dsh-ref="' + ref[1].toLowerCase() + '"]';
  for (const root of roots(document)) {
    const match = root.querySelector(selector);
    if (match) return match;
  }
  return null;
}

/** Expresión JS embebible que resuelve `el` a partir de una ref `@eN` o selector CSS. */
export function targetLookupExpr(target) {
  return `const raw = ${JSON.stringify(String(target || '').trim())};
const el = (${lookupTarget})(raw, ${openDomRoots});`;
}

/**
 * Valida sintaxis del selector y evalúa `bodyExpr` (que recibe `el` en ámbito) sobre la pestaña CDP.
 * Si `returnByValue` es false, devuelve el resultado crudo de `Runtime.evaluate`.
 */
export async function evalOnTarget(sendCdp, tab, target, bodyExpr, { returnByValue = true, timeoutMs, signal } = {}) {
  if (typeof target !== 'string' || target.trim() === '') throw missingTargetError();
  const syntax = playwrightSyntaxError(target);
  if (syntax) throw syntax;
  const expression = `(() => {\n${targetLookupExpr(target)}\n${bodyExpr}\n})()`;
  const res = await sendCdp('Runtime.evaluate', { expression, returnByValue }, tab.cdpSessionId, timeoutMs, signal);
  const selectorFail = invalidSelectorError(res?.exceptionDetails, target);
  if (selectorFail) throw selectorFail;
  return returnByValue ? res?.result?.value : res;
}

/** Centro visible de un elemento (tras desplazarlo al centro si `scrollFirst` es true). */
export async function resolveElementCenter(sendCdp, tab, target, scrollFirst = true, signal = undefined) {
  const val = await evalOnTarget(sendCdp, tab, target, `
    if (!el) return null;
    if (${scrollFirst ? 'true' : 'false'}) {
      try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch {}
    }
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      width: Math.round(r.width),
      height: Math.round(r.height),
      tag: (el.tagName || '').toLowerCase(),
    };
  `, { signal });
  if (!val) throw Object.assign(new Error(`Elemento no encontrado en la página: ${target} (observa de nuevo: las refs cambian al navegar)`), { code: 'not_found' });
  return val;
}

/**
 * Recorte de la captura para un elemento: lo centra en la vista y devuelve la parte visible en
 * coordenadas del documento (las que usa `Page.captureScreenshot`).
 */
export async function elementClip(sendCdp, tab, target) {
  const val = await evalOnTarget(sendCdp, tab, target, `
    if (!el) return { missing: true };
    try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); } catch {}
    const r = el.getBoundingClientRect();
    const left = Math.max(0, r.left), top = Math.max(0, r.top);
    const right = Math.min(innerWidth, r.right), bottom = Math.min(innerHeight, r.bottom);
    if (right - left < 1 || bottom - top < 1) return { hidden: true };
    return { x: left + scrollX, y: top + scrollY, width: right - left, height: bottom - top };
  `);
  if (!val || val.missing) throw Object.assign(new Error(`Elemento no encontrado en la página: ${target} (observa de nuevo: las refs cambian al navegar)`), { code: 'not_found' });
  if (val.hidden) throw Object.assign(new Error(`El elemento ${target} no se ve (oculto o de tamaño cero): no hay qué capturar`), { code: 'invalid' });
  return { x: val.x, y: val.y, width: val.width, height: val.height };
}
