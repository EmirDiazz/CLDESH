// Fixed, read-only probe. It queries permission states only; it never requests or uses a capability.
export const DOCUMENT_PERMISSIONS = Object.freeze([
  'geolocation', 'camera', 'microphone', 'notifications', 'clipboard-read', 'clipboard-write', 'display-capture',
]);

export const DOCUMENT_PERMISSIONS_EXPRESSION = `(() => {
  const names = ${JSON.stringify(DOCUMENT_PERMISSIONS)};
  const safeState = (value) => ['granted', 'denied', 'prompt'].includes(value) ? value : 'unsupported';
  const apiNames = ['permissions', 'geolocation', 'mediaDevices', 'Notification', 'clipboard'];
  const query = async (name) => {
    try {
      if (!navigator.permissions || typeof navigator.permissions.query !== 'function') return { name, state: 'unsupported' };
      const status = await navigator.permissions.query({ name });
      return { name, state: safeState(status?.state) };
    } catch {
      return { name, state: 'unsupported' };
    }
  };
  return Promise.all(names.map(query)).then((permissions) => ({
    url: String(location.href),
    origin: String(location.origin).slice(0, 512),
    secure_context: Boolean(globalThis.isSecureContext),
    apis: Object.fromEntries(apiNames.map((name) => [name, name in navigator || (name === 'Notification' && 'Notification' in globalThis)])),
    permissions,
  }));
})()`;

export function sanitizeDocumentPermissions(value) {
  const byName = new Map(Array.isArray(value?.permissions) ? value.permissions.map((entry) => [entry?.name, entry?.state]) : []);
  const permissions = DOCUMENT_PERMISSIONS.map((name) => ({
    name,
    state: ['granted', 'denied', 'prompt'].includes(byName.get(name)) ? byName.get(name) : 'unsupported',
  }));
  const cleanUrl = (raw) => {
    try {
      const url = new URL(String(raw));
      return url.href;
    } catch { return 'unknown'; }
  };
  const apiNames = ['permissions', 'geolocation', 'mediaDevices', 'Notification', 'clipboard'];
  const apis = Object.fromEntries(apiNames.map((name) => [name, value?.apis?.[name] === true]));
  return {
    url: cleanUrl(value?.url),
    origin: (() => { try { return new URL(String(value?.origin)).origin; } catch { return 'null'; } })(),
    secure_context: value?.secure_context === true,
    apis,
    permissions,
  };
}
