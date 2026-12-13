// `bsk_inspect extract` para el navegador interno: lee tablas y listas ya cargadas como filas.
// No desplaza ni pagina: lo que no está en el DOM no sale, y la respuesta lo dice (`total_rows`, `truncated`).
// La lectura corre en la página con `extractInPage` (solo lee el DOM; no hace clics ni pedidos de red).
import { checkKnownArgs } from './args.js';

export const EXTRACT_KINDS = Object.freeze(['discover', 'table', 'list', 'links', 'forms', 'meta']);
export const EXTRACT_LIMITS = Object.freeze({ rows: 5000, defaultRows: 500, columns: 200, defaultColumns: 100, fields: 30, cellChars: 2000, bytes: 4194304, defaultBytes: 262144 });
const READS = Object.freeze(['text', 'href', 'attribute']);

const intIn = (value, min, max, fallback, name) => {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return value;
};

/** Valida los argumentos del modelo y arma el pedido para la página. Lanza con un mensaje accionable. */
export function extractSpec(args = {}) {
  checkKnownArgs(args, ['action', 'session', 'tabId', 'frame', 'extractKind', 'selector', 'ref', 'itemSelector', 'extractFields', 'maxRows', 'maxColumns', 'maxBytes'], 'extract');
  const kind = args.extractKind ?? 'discover';
  if (!EXTRACT_KINDS.includes(kind)) throw new Error(`extractKind must be ${EXTRACT_KINDS.join(', ')}`);
  if (args.selector !== undefined && args.ref !== undefined) throw new Error('selector and ref are mutually exclusive');
  for (const key of ['selector', 'ref', 'itemSelector']) {
    if (args[key] !== undefined && (typeof args[key] !== 'string' || args[key].trim() === '')) throw new Error(`${key} must be a non-empty string`);
  }
  if (kind === 'meta' && (args.selector !== undefined || args.ref !== undefined)) throw new Error('meta describe el documento completo; no acepta selector ni ref');
  if ((kind === 'table' || kind === 'list') && args.selector === undefined && args.ref === undefined) {
    throw new Error(`extract ${kind} needs selector or ref; run extractKind "discover" first to list the tables and lists of the page`);
  }
  if (kind !== 'list' && (args.itemSelector !== undefined || args.extractFields !== undefined)) throw new Error('itemSelector and extractFields are only valid for extractKind "list"');
  let fields;
  if (args.extractFields !== undefined) {
    let parsed = args.extractFields;
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed); } catch { throw new Error('extractFields must be JSON: {"fields":[{"key":"title","selector":"h3","read":"text"}]}'); }
    }
    const list = Array.isArray(parsed) ? parsed : parsed?.fields;
    if (!Array.isArray(list) || list.length === 0 || list.length > EXTRACT_LIMITS.fields) throw new Error(`extractFields needs a fields array with 1 to ${EXTRACT_LIMITS.fields} entries`);
    fields = list.map((field, index) => {
      if (!field || typeof field.key !== 'string' || field.key.trim() === '') throw new Error(`extractFields.fields[${index}].key must be a non-empty string`);
      const read = field.read ?? 'text';
      if (!READS.includes(read)) throw new Error(`extractFields.fields[${index}].read must be ${READS.join(', ')}`);
      if (read === 'attribute' && (typeof field.attribute !== 'string' || field.attribute === '')) throw new Error(`extractFields.fields[${index}] reads an attribute: add "attribute"`);
      if (field.selector !== undefined && (typeof field.selector !== 'string' || field.selector.trim() === '')) throw new Error(`extractFields.fields[${index}].selector must be a non-empty string`);
      return { key: field.key.trim(), ...(field.name ? { name: String(field.name) } : {}), ...(field.selector ? { selector: field.selector } : {}), read, ...(read === 'attribute' ? { attribute: field.attribute } : {}) };
    });
  }
  return {
    kind,
    ...(args.selector !== undefined ? { selector: args.selector } : {}),
    ...(args.ref !== undefined ? { ref: args.ref } : {}),
    ...(args.itemSelector !== undefined ? { itemSelector: args.itemSelector } : {}),
    ...(fields ? { fields } : {}),
    maxRows: intIn(args.maxRows, 1, EXTRACT_LIMITS.rows, EXTRACT_LIMITS.defaultRows, 'maxRows'),
    maxColumns: intIn(args.maxColumns, 1, EXTRACT_LIMITS.columns, EXTRACT_LIMITS.defaultColumns, 'maxColumns'),
    // Presupuesto del texto devuelto: `html` ya lo respeta y el modelo tiene derecho a esperar lo mismo acá.
    maxBytes: intIn(args.maxBytes, 1024, EXTRACT_LIMITS.bytes, EXTRACT_LIMITS.defaultBytes, 'maxBytes'),
  };
}

/** Banderas del runner para un pedido ya validado. */
export function extractFlags(spec) {
  return [
    '--kind', spec.kind,
    ...(spec.selector !== undefined ? ['--selector', spec.selector] : []),
    ...(spec.ref !== undefined ? ['--ref', spec.ref] : []),
    ...(spec.itemSelector !== undefined ? ['--item-selector', spec.itemSelector] : []),
    ...(spec.fields ? ['--fields', JSON.stringify(spec.fields)] : []),
    '--max-rows', String(spec.maxRows),
    '--max-columns', String(spec.maxColumns),
    '--max-bytes', String(spec.maxBytes),
  ];
}

/**
 * Corre EN LA PÁGINA (se pasa como texto a Runtime.evaluate): no puede usar nada de este módulo.
 * Devuelve { ok, ... } o { error, code }.
 */
export function extractInPage(spec, secretField, openRoots) {
  const CELL = 2000;
  const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, CELL);
  const cssPath = (el) => {
    if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) return '#' + CSS.escape(el.id);
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      if (node.id && document.querySelectorAll('#' + CSS.escape(node.id)).length === 1) { parts.unshift('#' + CSS.escape(node.id)); break; }
      const tag = node.tagName.toLowerCase();
      const parent = node.parentElement;
      const same = parent ? [...parent.children].filter((child) => child.tagName === node.tagName) : [];
      parts.unshift(same.length > 1 ? tag + ':nth-of-type(' + (same.indexOf(node) + 1) + ')' : tag);
      node = parent;
    }
    return parts.join(' > ');
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const resolve = () => {
    if (spec.ref) {
      const match = /^@?(e\d+)$/i.exec(spec.ref.trim());
      if (!match) return { error: 'ref must look like @e12 (from the latest observe)', code: 'invalid' };
      const selector = '[data-dsh-ref="' + match[1].toLowerCase() + '"]';
      let el;
      for (const root of openRoots?.(document) ?? [document]) {
        el = root.querySelector(selector);
        if (el) break;
      }
      return el ? { el } : { error: 'ref ' + spec.ref + ' is not on the page anymore; observe again', code: 'not_found' };
    }
    if (spec.selector) {
      let list;
      try { list = document.querySelectorAll(spec.selector); } catch (_) { return { error: 'invalid CSS selector: ' + spec.selector, code: 'invalid' }; }
      if (list.length === 0) return { error: 'no element matches selector ' + spec.selector, code: 'not_found' };
      if (list.length > 1) return { error: 'selector ' + spec.selector + ' matches ' + list.length + ' elements; make it unique (discover returns unique selectors)', code: 'invalid' };
      return { el: list[0] };
    }
    return { el: document.body };
  };
  const rowsOfTable = (table) => [...table.rows].filter((row) => row.closest('table') === table);
  const cellsOf = (row, limit) => {
    const values = [];
    for (const cell of row.cells) {
      const remaining = limit - values.length;
      if (!remaining) return { values, truncated: true };
      const span = Math.max(1, Number(cell.colSpan) || 1);
      const text = clean(cell.innerText);
      for (let i = 0; i < Math.min(span, remaining); i += 1) values.push(text);
      if (span > remaining) return { values, truncated: true };
    }
    return { values, truncated: false };
  };
  const headerOf = (table, rows) => table.tHead?.rows[0]
    || (rows[0]?.cells.length && [...rows[0].cells].every((c) => c.tagName === 'TH') ? rows[0] : null);
  const listItems = (container) => {
    if (spec.itemSelector) {
      try { return [...container.querySelectorAll(spec.itemSelector)]; } catch (_) { return null; }
    }
    return [...container.children].filter((child) => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(child.tagName));
  };
  const found = resolve();
  if (found.error) return found;
  const container = found.el;

  if (spec.kind === 'forms') {
    const forms = (container?.matches('form') ? [container] : [...(spec.selector || spec.ref ? container : document).querySelectorAll('form')])
      .filter((form) => visible(form) && (form.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? getComputedStyle(form).visibility === 'visible'));
    const short = (text) => clean(text).slice(0, 240);
    let truncated = forms.length > Math.min(spec.maxRows, 50);
    const rows = forms.slice(0, Math.min(spec.maxRows, 50)).map((form) => {
      const fields = [];
      const controls = form.elements;
      const capped = Math.min(controls.length, 80);
      truncated ||= capped < controls.length;
      for (let i = 0; i < capped; i += 1) {
        const el = controls[i];
        if (el.tagName === 'FIELDSET') continue;
        const type = el.type || el.localName;
        const name = short(el.name);
        const sensitive = type === 'password' || secretField?.test(el.name || '') || secretField?.test(el.id || '');
        const label = sensitive ? '(oculto)' : short(el.getAttribute('aria-label') || [...(el.labels ?? [])].slice(0, 4).map((item) => item.innerText).join(' '));
        fields.push({ label, type, name, required: Boolean(el.required), disabled: el.matches(':disabled'),
          valid: el.validity?.valid ?? null, validationMessage: sensitive ? (el.validationMessage ? '(oculto)' : '') : short(el.validationMessage),
          ...(sensitive ? { redacted: true } : {}) });
      }
      return { action: String(form.action).slice(0, CELL), method: form.method, fields };
    });
    return { ok: true, kind: 'forms', rows, total_rows: forms.length, truncated };
  }

  if (spec.kind === 'meta') {
    const short = (text) => clean(text).slice(0, 300);
    const limit = Math.min(spec.maxRows, 100);
    const headings = document.querySelectorAll('h1,h2,h3,h4,h5,h6');
    const images = [...document.images].filter((img) => !img.hasAttribute('alt') || (img.complete && img.naturalWidth === 0));
    const og = [...document.querySelectorAll('meta[property]')].filter((tag) => tag.getAttribute('property').startsWith('og:'));
    const scrolling = document.scrollingElement ?? document.documentElement;
    return { ok: true, kind: 'meta', truncated: headings.length > limit || images.length > limit || og.length > 24, meta: {
      title: short(document.title), lang: short(document.documentElement.lang),
      canonical: document.querySelector('link[rel~="canonical"]')?.href.slice(0, CELL) ?? null,
      description: short(document.querySelector('meta[name="description" i]')?.content),
      og: Object.fromEntries(og.slice(0, 24).map((tag) => [short(tag.getAttribute('property')), short(tag.content)])),
      outline: Array.from(headings).slice(0, limit).map((h) => ({ level: Number(h.localName[1]), text: short(h.innerText), id: short(h.id) })),
      images: images.slice(0, limit).map((img) => ({ src: short(img.currentSrc || img.src), missingAlt: !img.hasAttribute('alt'), broken: img.complete && img.naturalWidth === 0 })),
      width: scrolling.scrollWidth, height: scrolling.scrollHeight,
      viewportWidth: document.documentElement.clientWidth, viewportHeight: document.documentElement.clientHeight,
      horizontalOverflow: scrolling.scrollWidth > document.documentElement.clientWidth,
    } };
  }

  if (spec.kind === 'discover') {
    const out = [];
    const scope = container === document.body ? document : container;
    for (const table of scope.querySelectorAll('table')) {
      if (!visible(table)) continue;
      const tableRows = rowsOfTable(table);
      const head = headerOf(table, tableRows);
      const columns = head ? cellsOf(head, 12).values : [];
      const rows = tableRows.filter((row) => row !== head && row.parentElement?.tagName !== 'THEAD').length;
      const caption = clean(table.caption ? table.caption.innerText : table.getAttribute('aria-label') || '');
      out.push({ kind: 'table', selector: cssPath(table), rows, columns, ...(caption ? { label: caption.slice(0, 120) } : {}) });
      if (out.length >= 30) break;
    }
    for (const list of scope.querySelectorAll('ul, ol, [role="list"], [role="listbox"], [role="feed"]')) {
      if (out.length >= 30) break;
      if (!visible(list)) continue;
      const items = [...list.children].filter((child) => child.tagName === 'LI' || /^(listitem|option|article)$/.test(child.getAttribute('role') || ''));
      if (items.length < 2) continue;
      if (list.closest('nav') && items.length < 4) continue;
      const label = clean(list.getAttribute('aria-label') || '');
      out.push({ kind: 'list', selector: cssPath(list), items: items.length, sample: clean(items[0].innerText).slice(0, 80), ...(label ? { label: label.slice(0, 120) } : {}) });
    }
    return { ok: true, kind: 'discover', containers: out, note: out.length ? 'Pass one selector to extractKind "table" or "list".' : 'No visible tables or lists; for repeated cards use extractKind "list" with selector (the container) and itemSelector.' };
  }

  if (spec.kind === 'table') {
    const table = container.tagName === 'TABLE' ? container : container.querySelector('table');
    if (!table) return { error: 'the element is not a table and has no table inside; use extractKind "list" for cards or divs', code: 'invalid' };
    const tableRows = rowsOfTable(table);
    const head = headerOf(table, tableRows);
    const headings = head ? cellsOf(head, spec.maxColumns) : { values: [], truncated: false };
    const columns = headings.values;
    const body = tableRows.filter((row) => row !== head && row.parentElement?.tagName !== 'THEAD');
    let truncated = headings.truncated || body.length > spec.maxRows;
    const rows = body.slice(0, spec.maxRows).map((row) => {
      const { values, truncated: clipped } = cellsOf(row, spec.maxColumns);
      truncated ||= clipped;
      return values;
    });
    const width = Math.max(columns.length, ...rows.map((row) => row.length));
    return {
      ok: true,
      kind: 'table',
      selector: cssPath(table),
      columns: (columns.length ? columns : Array.from({ length: width }, (_, i) => 'col' + (i + 1))).slice(0, spec.maxColumns),
      rows,
      total_rows: body.length,
      truncated,
    };
  }

  // Enlaces (texto y dirección absoluta), sin repetir la misma dirección: el menú de un sitio, los
  // resultados de una búsqueda, los archivos de un índice.
  if (spec.kind === 'links') {
    const seen = new Map();
    for (const a of container.querySelectorAll('a[href]')) {
      const href = String(a.href || '').slice(0, CELL);
      if (!/^(https?:|mailto:)/i.test(href)) continue;
      const text = clean(a.innerText || a.getAttribute('aria-label') || a.title || '');
      const prev = seen.get(href);
      if (prev) { if (!prev.text && text) prev.text = text; prev.count += 1; continue; }
      seen.set(href, { text, href, count: 1, visible: visible(a) });
    }
    const all = [...seen.values()];
    const rows = all.slice(0, spec.maxRows).map(({ text, href, count, visible: shown }) => ({ text, href, ...(count > 1 ? { repeated: count } : {}), ...(shown ? {} : { hidden: true }) }));
    return { ok: true, kind: 'links', selector: container === document.body ? 'body' : cssPath(container), fields: ['text', 'href'], rows, total_rows: all.length, truncated: all.length > rows.length };
  }

  const items = listItems(container);
  if (items === null) return { error: 'invalid itemSelector: ' + spec.itemSelector, code: 'invalid' };
  const fields = spec.fields || [{ key: 'text', read: 'text' }];
  const read = (item, field) => {
    let el = item;
    if (field.selector) {
      try { el = item.querySelector(field.selector); } catch (_) { return null; }
    }
    if (!el) return null;
    if (field.read === 'href') return el.href ? String(el.href).slice(0, CELL) : el.getAttribute('href');
    if (field.read === 'attribute') return el.getAttribute(field.attribute);
    return clean(el.innerText);
  };
  const rows = items.slice(0, spec.maxRows).map((item) => {
    const row = {};
    for (const field of fields) row[field.key] = read(item, field);
    return row;
  });
  const empty = fields.filter((field) => rows.length && rows.every((row) => row[field.key] === null || row[field.key] === '')).map((field) => field.key);
  return {
    ok: true,
    kind: 'list',
    selector: cssPath(container),
    fields: fields.map((field) => field.key),
    rows,
    total_rows: items.length,
    truncated: items.length > rows.length,
    ...(empty.length ? { warnings: ['no item has a value for: ' + empty.join(', ') + ' (check the field selectors)'] } : {}),
  };
}

/** Texto para el modelo: compacto, con lo que falta dicho al final. */
export function renderExtract(value) {
  const head = `[session ${value.session}] extract ${value.kind}`;
  if (value.kind === 'meta' || value.kind === 'forms') {
    return `${head}\n${JSON.stringify(value.meta ?? value.rows)}${value.truncated ? '\n(resultado recortado)' : ''}`;
  }
  if (value.kind === 'discover') {
    if (!value.containers?.length) return `${head}: ${value.note}`;
    const lines = value.containers.map((c) => `- ${c.kind} ${JSON.stringify(c.selector)} ${c.kind === 'table' ? `${c.rows} filas; columnas ${JSON.stringify(c.columns)}` : `${c.items} ítems; ej. ${JSON.stringify(c.sample)}`}${c.label ? ` (${c.label})` : ''}`);
    return `${head}: ${value.containers.length} contenedor(es)\n${lines.join('\n')}\n${value.note}`;
  }
  const more = value.truncated ? `\n(recortado: ${value.rows.length} de ${value.total_rows} filas; sube maxRows/maxColumns o acota el selector)` : '';
  const warn = value.warnings?.length ? `\nAvisos: ${value.warnings.join('; ')}` : '';
  const data = value.kind === 'table' ? { columns: value.columns, rows: value.rows } : { fields: value.fields, rows: value.rows };
  return `${head} ${JSON.stringify(value.selector)}: ${value.rows.length} fila(s)\n${JSON.stringify(data)}${more}${warn}`;
}
