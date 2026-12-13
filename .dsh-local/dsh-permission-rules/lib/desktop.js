export const DESKTOP_TOOLS = ['desktop_windows', 'desktop_screenshot', 'desktop_ui_tree', 'desktop_clipboard', 'desktop_window_control', 'desktop_input'];

export function desktopRequiresApproval(name, args) {
  return name === 'desktop_input' || name === 'desktop_window_control'
    || (name === 'desktop_clipboard' && args?.action !== 'read');
}

export function desktopTargets(name, args) {
  if (!DESKTOP_TOOLS.includes(name)) return undefined;
  const action = typeof args.action === 'string' && args.action ? args.action :
    ({ desktop_windows: 'list', desktop_ui_tree: 'read', desktop_screenshot: args.pid || args.title ? 'window' : args.monitor === 'all' ? 'all' : args.monitor === undefined ? 'primary' : 'monitor' })[name] ?? 'unknown';
  const values = [action];
  if (typeof args.title === 'string' && args.title) values.push(`title:${args.title}`);
  if (Number.isSafeInteger(args.pid)) values.push(`pid:${args.pid}`);
  if (Number.isSafeInteger(args.monitor)) values.push(`monitor:${args.monitor}`);
  if (typeof args.process === 'string' && args.process) values.push(`process:${args.process}`);
  return { shell: false, primary: action, targets: values.map(value => ({ value, path: false })) };
}

const checked = new WeakMap();

export function markDesktopGuard(exec) {
  checked.set(exec, structuredClone(exec.arguments ?? {}));
}

export function consumeDesktopGuard(exec, args) {
  const recorded = checked.get(exec);
  checked.delete(exec);
  if (!recorded) return false;
  const equal = (a, b) => Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((value, i) => value === b[i]) : a === b;
  return Object.keys(recorded).length === Object.keys(args).length
    && Object.keys(args).every(key => Object.hasOwn(recorded, key) && equal(recorded[key], args[key]));
}
