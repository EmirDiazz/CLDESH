export const DESKTOP_TOOLS = ['desktop_windows', 'desktop_screenshot', 'desktop_ui_tree', 'desktop_clipboard', 'desktop_window_control', 'desktop_input'];

export function desktopRequiresApproval(name, args) {
  return name === 'desktop_input' || name === 'desktop_window_control'
    || (name === 'desktop_clipboard' && args?.action !== 'read');
}

const WINDOW_ID = /^0x([0-9a-f]{1,8})-0x([0-9a-f]{1,16})$/iu;

function windowPid(value) {
  const match = WINDOW_ID.exec(typeof value === 'string' ? value : '');
  return match ? Number.parseInt(match[1], 16) : undefined;
}

// Título y programa de cada windowId según el último desktop_windows. Sin esto, la confirmación mostraba solo
// «0x1a-0x2b» y una regla /deny por título no alcanzaba a quien apuntara por windowId.
const KNOWN_LIMIT = 400;
const known = new Map();

export function rememberDesktopWindows(windows) {
  if (!Array.isArray(windows)) return;
  for (const item of windows) {
    if (typeof item?.windowId !== 'string' || !WINDOW_ID.test(item.windowId)) continue;
    const id = item.windowId.toLowerCase();
    known.delete(id);
    known.set(id, { title: String(item.title ?? ''), process: String(item.process ?? '') });
  }
  while (known.size > KNOWN_LIMIT) known.delete(known.keys().next().value);
}

const knownWindow = (value) => (typeof value === 'string' ? known.get(value.toLowerCase()) : undefined);

export function desktopTargets(name, args) {
  if (!DESKTOP_TOOLS.includes(name)) return undefined;
  const action = typeof args.action === 'string' && args.action ? args.action :
    ({ desktop_windows: 'list', desktop_ui_tree: 'read', desktop_screenshot: args.pid || args.title || args.window ? 'window' : args.monitor === 'all' ? 'all' : args.monitor === undefined ? 'primary' : 'monitor' })[name] ?? 'unknown';
  const actions = Array.isArray(args?.steps)
    ? args.steps.map(step => step && typeof step.action === 'string' && step.action ? step.action : 'unknown')
    : [action];
  const values = [...new Set(actions)];
  if (typeof args.title === 'string' && args.title) values.push(`title:${args.title}`);
  if (typeof args.window === 'string' && args.window) {
    values.push(`window:${args.window.toLowerCase()}`);
    const pid = windowPid(args.window);
    if (pid !== undefined) values.push(`pid:${pid}`);
    const seen = knownWindow(args.window);
    if (seen?.title) values.push(`title:${seen.title}`);
    if (seen?.process) values.push(`process:${seen.process}`);
  }
  if (Number.isSafeInteger(args.pid)) values.push(`pid:${args.pid}`);
  if (Number.isSafeInteger(args.monitor)) values.push(`monitor:${args.monitor}`);
  if (typeof args.process === 'string' && args.process) values.push(`process:${args.process}`);
  return { shell: false, primary: [...new Set(values)].at(0), targets: [...new Set(values)].map(value => ({ value, path: false })) };
}

const checked = new WeakMap();

export function markDesktopGuard(exec) {
  checked.set(exec, structuredClone(exec.arguments ?? {}));
}

export function consumeDesktopGuard(exec, args) {
  const recorded = checked.get(exec);
  checked.delete(exec);
  return recorded !== undefined && sameDesktopArguments(recorded, args);
}

/** Igualdad profunda: lo que se ejecuta tiene que ser exactamente lo que se confirmó. */
export function sameDesktopArguments(first, second) {
  const equal = (a, b) => {
    if (Array.isArray(a) || Array.isArray(b)) {
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => equal(value, b[i]));
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const keys = Object.keys(a);
      return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
    }
    return a === b;
  };
  return equal(first, second);
}

function stepText(step, lang) {
  const es = lang === 'es';
  const at = value => {
    const place = `(${value.x}, ${value.y})`;
    if (value.relative) return es ? `${place} relativo a la captura de la ventana` : `${place} relative to the window screenshot`;
    return es ? `${place} del escritorio` : `${place} on the desktop`;
  };
  switch (step.action) {
    case 'click': return es ? `clic en ${at(step)}` : `click at ${at(step)}`;
    case 'double_click': return es ? `doble clic en ${at(step)}` : `double-click at ${at(step)}`;
    case 'right_click': return es ? `clic derecho en ${at(step)}` : `right-click at ${at(step)}`;
    case 'middle_click': return es ? `clic central en ${at(step)}` : `middle-click at ${at(step)}`;
    case 'move': return es ? `mover el puntero a ${at(step)}` : `move the pointer to ${at(step)}`;
    case 'scroll': return es ? `rueda (${step.delta ?? 0} vertical, ${step.dx ?? 0} horizontal) en ${at(step)}` : `wheel (${step.delta ?? 0} vertical, ${step.dx ?? 0} horizontal) at ${at(step)}`;
    case 'drag': return es
      ? `arrastrar de (${step.from_x}, ${step.from_y}) a (${step.to_x}, ${step.to_y})${step.relative ? ' relativo a la captura' : ''}`
      : `drag from (${step.from_x}, ${step.from_y}) to (${step.to_x}, ${step.to_y})${step.relative ? ' relative to the screenshot' : ''}`;
    case 'type': {
      const text = String(step.text ?? '').replace(/\r\n/gu, '\n');
      return es ? `escribir ${text.length} caracteres: ${JSON.stringify(text)}` : `type ${text.length} characters: ${JSON.stringify(text)}`;
    }
    case 'hotkey': {
      const keys = Array.isArray(step.keys) ? step.keys.join(' + ') : '';
      return es ? `pulsar ${keys}` : `press ${keys}`;
    }
    case 'wait': return es ? `esperar ${step.ms} ms` : `wait ${step.ms} ms`;
    default: return es ? `acción ${step.action}` : `action ${step.action}`;
  }
}

const CONTROL_VERBS = { focus: 'traer al frente', minimize: 'minimizar', maximize: 'maximizar', restore: 'restaurar', close: 'pedir que se cierre' };

/** Texto de afuera (títulos, lo que se va a escribir) como código: que no se lea como formato ni como enlace. */
function literal(value) {
  const clean = String(value).replace(/\r?\n/gu, ' ⏎ ').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ');
  const fence = '`'.repeat(Math.max(0, ...[...clean.matchAll(/`+/gu)].map(([run]) => run.length)) + 1);
  return `${fence} ${clean} ${fence}`;
}

function targetText(args) {
  if (args.window) {
    const id = String(args.window).toLowerCase();
    const seen = knownWindow(id);
    return seen ? `${JSON.stringify(seen.title)} [${seen.process}] (windowId ${id})` : `windowId ${id}`;
  }
  if (args.title && args.pid) return `"${args.title}" (PID ${args.pid})`;
  if (args.title) return `"${args.title}"`;
  if (args.pid) return `PID ${args.pid}`;
  return 'sin ventana';
}

/**
 * Lo que ve la persona antes de aceptar: cada paso y el texto completo que se va a escribir. `es` y `en` son
 * para la tarjeta de aprobación del host; `detail` es el markdown de la pregunta del chat (desktop-confirm.js).
 * @returns {{ es: string, en: string, detail: string } | undefined}
 */
export function desktopApprovalDisplay(name, args) {
  if (!desktopRequiresApproval(name, args)) return undefined;
  const target = targetText(args);
  if (name === 'desktop_input') {
    const steps = Array.isArray(args.steps) ? args.steps : [args];
    const es = `Escritorio: ${steps.length} paso(s) sobre ${target}: ${steps.map((step, i) => `${i + 1}) ${stepText(step, 'es')}`).join('; ')}.`;
    const en = `Desktop: ${steps.length} step(s) on ${target}: ${steps.map((step, i) => `${i + 1}) ${stepText(step, 'en')}`).join('; ')}.`;
    return { es, en, detail: [`**Ventana:** ${literal(target)}`, '', ...steps.map((step, i) => `${i + 1}. ${literal(stepText(step, 'es'))}`)].join('\n') };
  }
  if (name === 'desktop_window_control') {
    const verb = CONTROL_VERBS[args.action] ?? String(args.action);
    return {
      es: `Escritorio: ${verb} la ventana ${target}.`,
      en: `Desktop: ${args.action} on window ${target}.`,
      detail: `**Ventana:** ${literal(target)}\n\n1. ${verb}`,
    };
  }
  const text = String(args?.text ?? '');
  return {
    es: `Escritorio: reemplazar el portapapeles con ${text.length} caracteres: ${JSON.stringify(text)}.`,
    en: `Desktop: replace the clipboard with ${text.length} characters: ${JSON.stringify(text)}.`,
    detail: `Reemplazar el portapapeles con ${text.length} caracteres:\n\n${literal(text)}`,
  };
}
