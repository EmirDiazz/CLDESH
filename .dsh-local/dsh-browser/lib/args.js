// Contrato común de argumentos: una clave que la acción no documenta es un error, no un silencio.
// Antes `bsk_page { action: "reload", url }` recargaba lo que había y descartaba `url` sin avisar.
import { TOOL } from './tool-names.js';

export function checkKnownArgs(args, allowed, label) {
  const unknown = Object.keys(args ?? {}).filter((key) => !allowed.includes(key));
  if (!unknown.length) return;
  const error = new Error(`${label}: unknown parameter${unknown.length > 1 ? 's' : ''} ${unknown.map((key) => `"${key}"`).join(', ')}; allowed: ${allowed.join(', ')}`);
  error.code = 'unknown-parameter';
  throw error;
}

/** Parámetros aceptados por acción de `bsk_page`. */
export const PAGE_ALLOWED = Object.freeze({
  navigate: ['action', 'url', 'waitUntil', 'timeoutMs', 'tabId', 'session'],
  back: ['action', 'waitUntil', 'timeoutMs', 'tabId', 'session'],
  forward: ['action', 'waitUntil', 'timeoutMs', 'tabId', 'session'],
  reload: ['action', 'hard', 'waitUntil', 'timeoutMs', 'tabId', 'session'],
  wait: ['action', 'waitUntil', 'timeoutMs', 'tabId', 'session'],
  'wait-for-element': ['action', 'target', 'state', 'pollMs', 'timeoutMs', 'tabId', 'session'],
  'wait-for-text': ['action', 'text', 'gone', 'pollMs', 'timeoutMs', 'tabId', 'session'],
  'stop-loading': ['action', 'tabId', 'session'],
});

export function checkPageArgs(args) {
  if (typeof args?.action !== 'string') return;
  const allowed = PAGE_ALLOWED[args.action];
  if (allowed) checkKnownArgs(args, allowed, `${TOOL.page} ${args.action}`);
}
