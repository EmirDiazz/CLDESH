// Precios propios que la persona carga con `/prices` (los guarda dsh-cldesh-ui en su Config).
// Host 0.1.x: `settings.get('claude-ui').prices`. Host 0.2.x no tiene `get`: la Config viva de cada
// entrada del perfil sale de `settings.describe()`, como `{ ns, value }`.

export const CLAUDE_UI_NS = 'claude-ui';

export function readCustomPrices(ctx) {
  let settings;
  try { settings = ctx?.get?.('settings'); } catch { return undefined; }
  if (!settings) return undefined;
  try {
    if (typeof settings.get === 'function') return settings.get(CLAUDE_UI_NS)?.prices;
    if (typeof settings.describe === 'function') {
      const form = settings.describe().find((entry) => entry?.ns === CLAUDE_UI_NS);
      const prices = form?.value?.prices;
      return prices && typeof prices === 'object' ? prices : undefined;
    }
  } catch {
    // Un servicio de ajustes caído no debe tumbar /cost ni wait_agent: sin precios, el costo queda «sin precio».
  }
  return undefined;
}
