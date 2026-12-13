// Detección de sintaxis de selector que NO es CSS (`text=…`, `button:has-text(…)`, `xpath=…`, `a >> b`).
//
// Por qué existe: el registro de carencias de herramientas (pestaña «Carencias») acumuló siete fallos de
// `bsk_interact` con esas formas. El runner solo entiende `@eN` (refs de `bsk_inspect observe`) o CSS, y
// `document.querySelector('text=Gestionar')` simplemente no encuentra nada: el error decía «Elemento no
// encontrado en la página», así que el modelo concluía que el elemento no existía y reintentaba igual.
// Nombrar la sintaxis correcta corta el bucle en el primer intento.

/** Prefijos de localizador de Playwright que no son CSS válido. */
const PLAYWRIGHT_PREFIX = /^(text|id|xpath|css|role|nth)=/i;
/** Seudoclases, operadores y métodos que solo existen en Playwright (`getByRole(…)`, `.locator(…)`). */
const PLAYWRIGHT_INNER = />>|:has-text\(|:text\(|:nth-match\(|:visible\b|getBy[A-Za-z]+\(|\.locator\(/;

/**
 * Devuelve un error listo para lanzar si `target` parece sintaxis de Playwright, o `null` si es CSS o `@eN`.
 * @param {unknown} target - valor recibido en el argumento `target`.
 * @returns {Error & { code: string } | null}
 */
export function playwrightSyntaxError(target) {
  const raw = String(target ?? '').trim();
  if (raw === '') return null;
  if (!PLAYWRIGHT_PREFIX.test(raw) && !PLAYWRIGHT_INNER.test(raw)) return null;
  const err = new Error(
    `Sintaxis no soportada en target: «${raw}». No es un selector CSS: usa un @eN que devuelva bsk_inspect(observe) o un selector CSS con atributos (por ejemplo button[aria-label="Cerrar"]).`,
  );
  err.code = 'unsupported_selector';
  return err;
}
