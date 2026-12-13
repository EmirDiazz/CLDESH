export function pointInPage(fx, fy, secretField) {
  const clamp = (value) => Math.min(1, Math.max(0, value));
  const width = innerWidth, height = innerHeight;
  let x = Math.min(width - 0.01, fx * width), y = Math.min(height - 0.01, fy * height);
  let ox = 0, oy = 0, sx = 1, sy = 1, shadowDepth = 0;
  let root = document, result = null;
  const frame = [];
  const clip = (s) => String(s ?? '').trim().replace(/\s+/gu, ' ').slice(0, 160);
  const overlay = (node) => {
    for (let current = node; current; current = current.parentElement ?? current.getRootNode().host) {
      if (current.localName === 'browser-skill-overlay') return true;
    }
    return false;
  };
  const selectorOf = (node) => {
    const parts = [];
    for (let el = node; el && parts.length < 24; el = el.parentElement) {
      if (el.id && !secretField.test(el.id) && el.getRootNode().querySelectorAll('#' + CSS.escape(el.id)).length === 1) {
        parts.unshift('#' + CSS.escape(el.id)); break;
      }
      const index = Array.prototype.indexOf.call(el.parentNode.children, el);
      parts.unshift(`${CSS.escape(el.localName)}:nth-child(${index + 1})`);
    }
    return parts.join(' > ');
  };
  const shadowSelector = (node) => {
    const parts = [selectorOf(node)];
    for (let host = node.getRootNode().host; host; host = host.getRootNode().host) parts.unshift(selectorOf(host));
    return parts.join(' >>> ');
  };
  for (let depth = 0; depth < 24; depth += 1) {
    const hit = root.elementsFromPoint(x, y).find((node) => node !== result && node.getRootNode() === root && !overlay(node));
    if (!hit) break;
    result = hit;
    if (hit.shadowRoot && shadowDepth < 8) { root = hit.shadowRoot; shadowDepth += 1; continue; }
    if (!['iframe', 'frame'].includes(hit.localName)) break;
    const doc = hit.contentDocument;
    if (!doc?.defaultView || !hit.offsetWidth || !hit.offsetHeight) break;
    const box = hit.getBoundingClientRect();
    const ax = box.width / hit.offsetWidth, ay = box.height / hit.offsetHeight;
    if (!(ax > 0 && ay > 0)) break;
    const left = box.left + hit.clientLeft * ax, top = box.top + hit.clientTop * ay;
    const cx = (x - left) / ax, cy = (y - top) / ay;
    if (cx < 0 || cy < 0 || cx >= doc.defaultView.innerWidth || cy >= doc.defaultView.innerHeight) break;
    ox += sx * left; oy += sy * top; sx *= ax; sy *= ay;
    x = cx; y = cy;
    frame.push(shadowSelector(hit));
    root = doc;
    result = null;
  }
  if (!result) return null;
  const tag = result.localName;
  const sensitive = result.type === 'password' || secretField.test(result.name ?? '') || secretField.test(result.id ?? '');
  const editable = result.isContentEditable || ['input', 'textarea', 'select'].includes(tag);
  const attributes = Object.fromEntries(['id', 'class', 'type', 'name', 'role', 'aria-label', 'aria-expanded', 'aria-checked', 'aria-disabled', 'alt', 'title']
    .filter((key) => result.hasAttribute(key) && (!(sensitive || editable) || ['type', 'role'].includes(key)))
    .map((key) => [key, clip(result.getAttribute(key))]));
  const box = result.getBoundingClientRect();
  const left = clamp((ox + box.left * sx) / width), top = clamp((oy + box.top * sy) / height);
  const right = clamp((ox + box.right * sx) / width), bottom = clamp((oy + box.bottom * sy) / height);
  const ref = result.getAttribute('data-dsh-ref');
  const href = !sensitive && !editable ? result.closest('a[href]')?.href : undefined;
  let text = '';
  if (!editable && !sensitive && !['html', 'body'].includes(tag)) {
    const walker = result.ownerDocument.createTreeWalker(result, 4);
    for (let i = 0, node; i < 80 && text.length < 160 && (node = walker.nextNode()); i += 1) {
      if (!node.parentElement?.closest('input,textarea,select,[contenteditable],script,style,browser-skill-overlay')) text += node.nodeValue.slice(0, 160);
    }
  }
  return { selector: sensitive ? tag : shadowSelector(result), ref: /^e\d+$/u.test(ref ?? '') ? '@' + ref : null, tag,
    role: sensitive ? 'textbox' : attributes.role || ({ a: href ? 'link' : null, button: 'button', textarea: 'textbox', select: 'combobox' }[tag] ?? null),
    text: clip(text), rect: { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) },
    href: typeof href === 'string' && /^https?:\/\//iu.test(href) ? href : null, frame: frame.length ? frame : null, attributes };
}
