// Herramienta `show_widget`: valida y confirma. El SVG o HTML viaja en los argumentos de la llamada y lo
// dibuja el cliente (lib/client.js) en un iframe aislado; acá no se ejecuta nada.

export const MAX_WIDGET_CHARS = 200000;
export const MAX_TITLE_CHARS = 120;
/** Únicos orígenes de scripts y estilos externos que acepta el iframe (orígenes CDN permitidos en los widgets de CLDESH). */
export const SCRIPT_HOSTS = Object.freeze(['https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net', 'https://unpkg.com']);

export const WIDGET_LAYOUTS = Object.freeze(['single', '2up']);

export const DESCRIPTION = [
  'Show a visual inline in the chat: a chart, diagram, table, small calculator or interactive explainer, or a UI mockup.',
  'widget_code is either an SVG (starting with <svg) or an HTML fragment (no <!DOCTYPE>, <html>, <head> or <body>), self-contained,',
  'rendered in a sandboxed iframe as wide as the chat column; its height follows the content.',
  `Inline <style> and <script> work; external scripts and styles only from ${SCRIPT_HOSTS.map((host) => host.replace('https://', '')).join(', ')} (pin exact versions).`,
  'There is no network access (no fetch, no external images: use data: URIs) and no access to the app, its files or cookies.',
  'Theme variables available to the fragment (all 12, kept in sync with the light and dark chat themes): --w-fg, --w-muted, --w-subtle, --w-border, --w-surface, --w-hover, --w-accent, --w-on-accent, --w-danger, --w-link, --w-font and --w-mono.',
  'Keep the background transparent and use var(--w-*) instead of hard-coded colors so the widget fits both themes.',
  'Ready-made utility classes for HTML fragments: .w-grid-2 (two cards or charts side by side, collapsing to one column at <=560px), .w-grid-3, .w-card, .w-kpi, .w-kpi-value, .w-kpi-label and .w-caption.',
  'Inside .w-card use .w-eyebrow for a small category label (plain text, never an accent-bordered capsule that looks like a fake button), .w-title for the heading, .w-actions at the foot to pin buttons (with .w-btn-primary for the one real primary action, terracotta with white text) so side by side cards stay the same height.',
  'Optional layout: "single" (default, one full-width visual) or "2up" (the fragment root is wrapped in .w-grid-2 so two cards or charts sit side by side, for comparisons).',
  'sendPrompt(text) puts text in the user\'s message box for them to send (it never sends by itself).',
  'setWidgetContext(value) reports the widget\'s current state (any JSON value, up to 8000 characters serialized): call it whenever the user changes a control, and read it later with read_widget_context.',
  'Prefer it over long text when data is clearer as a chart or diagram. The user sees the rendered widget: do not repeat its content in your reply.',
  'Conversational rhythm: write a paragraph, call show_widget for one wide visual, continue writing, then a layout:"2up" show_widget with two comparative charts or cards in .w-grid-2, write the takeaway paragraph, and close. The paragraphs before and after stay visible in the chat: text, visual, text, visual.',
].join(' ');

/** «svg» si el código es un SVG; si no, «html». */
export function widgetKind(code) {
  // Comentarios y declaración XML delante del <svg> no lo vuelven HTML.
  return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/iu.test(String(code ?? '')) ? 'svg' : 'html';
}

/** Argumentos de la herramienta → { title, code, kind, layout }, o un error claro para el modelo. */
export function checkWidget(input, maxChars = MAX_WIDGET_CHARS) {
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const code = typeof input?.widget_code === 'string' ? input.widget_code : '';
  const layout = input?.layout === undefined || input?.layout === null ? 'single' : input.layout;
  if (!title) throw new Error('title must be a short non-empty name for the widget');
  if (title.length > MAX_TITLE_CHARS) throw new Error(`title is too long (max ${MAX_TITLE_CHARS} characters)`);
  if (!code.trim()) throw new Error('widget_code must be a non-empty SVG or HTML fragment');
  if (code.length > maxChars) throw new Error(`widget_code is too long (${code.length} characters, max ${maxChars}); simplify it or move data into a script loop`);
  if (/^\s*<!doctype|^\s*<html[\s>]|<(?:head|body)[\s>]/iu.test(code)) throw new Error('widget_code must be a fragment: drop <!DOCTYPE>, <html>, <head> and <body>');
  if (!WIDGET_LAYOUTS.includes(layout)) throw new Error(`layout must be one of: ${WIDGET_LAYOUTS.join(', ')}`);
  return { title, code, kind: widgetKind(code), layout };
}

export const OUTPUT = Object.freeze({
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: { type: 'string', required: true },
      kind: { type: 'string', required: true },
      layout: { type: 'string', required: true },
      chars: { type: 'integer', required: true },
    },
  },
  render: (_args, value) => [{
    type: 'text',
    text: `Widget «${value.title}» accepted (${value.kind}, ${value.chars} characters). It renders in the chat if the fragment draws. An unclosed <script> or <style> swallows everything after it, so close every tag. If it stays blank or shows an error, fix the markup: the widget reports the cause and the line of the fragment. Do not tell the user it is already visible, and do not repeat its content as text.`,
  }],
});

/** La definición de `show_widget` (con el `defineTool` del host). */
export function buildWidgetTool({ define, maxChars = MAX_WIDGET_CHARS }) {
  return define({
    name: 'show_widget',
    description: DESCRIPTION,
    parameters: {
      title: { type: 'string', required: true, description: 'Short name for the widget, shown above it (e.g. "Ventas por trimestre").' },
      widget_code: { type: 'string', required: true, description: 'SVG (starting with <svg) or HTML fragment to render.' },
      layout: { type: 'string', enum: ['single', '2up'], description: 'Optional: "single" (default, one wide visual) or "2up" (root wrapped in .w-grid-2 for two comparative cards or charts).' },
    },
    output: OUTPUT,
    isConcurrencySafe: () => true,
    async execute(input) {
      const widget = checkWidget(input, maxChars);
      return { title: widget.title, kind: widget.kind, layout: widget.layout, chars: widget.code.length };
    },
    presentCall(input) {
      const title = typeof input?.title === 'string' && input.title.trim() ? input.title.trim().slice(0, MAX_TITLE_CHARS) : 'visualización';
      return { card: 'generic', title: `Visualización · ${title}`, kind: 'other' };
    },
  });
}
