const names = { navigate: 'navegó', history: 'usó el historial', tab: 'gestionó una pestaña', 'import-tabs': 'importó pestañas',
  click: 'hizo clic', scroll: 'desplazó la página', dialog: 'respondió un diálogo', 'open-user': 'abrió en su navegador' };
const operations = { back: 'atrás', forward: 'adelante', reload: 'recarga', stop: 'detención', create: 'creación', select: 'selección', close: 'cierre' };

export function recordActivity(session, kind, detail, at = Date.now()) {
  if (!session || !Object.hasOwn(names, kind)) return;
  if (kind === 'click' || kind === 'scroll') {
    const last = session.userActivityAt[kind];
    if (last !== undefined && at - last < 1500) return;
    session.userActivityAt[kind] = at;
  }
  let host;
  if (kind === 'navigate' || kind === 'open-user') {
    try { const url = new URL(detail); if (['http:', 'https:'].includes(url.protocol)) host = url.hostname.slice(0, 120); } catch {}
  }
  const operation = kind === 'history' && ['back', 'forward', 'reload', 'stop'].includes(detail) ? detail
    : kind === 'tab' && ['create', 'select', 'close'].includes(detail) ? detail : undefined;
  const count = kind === 'import-tabs' && Number.isSafeInteger(detail) && detail > 0 ? detail : undefined;
  session.userActivityLog.push({ sequence: ++session.userActivitySequence, at, kind,
    ...(host ? { host } : {}), ...(operation ? { operation } : {}), ...(count ? { count } : {}) });
  if (session.userActivityLog.length > 15) session.userActivityLog.shift();
}

export function userActivityNote(session) {
  const recent = session.userActivityLog.filter((entry) => entry.sequence > session.userActivitySeen);
  if (!recent.length) return '';
  session.userActivitySeen = recent.at(-1).sequence;
  return `Actividad reciente de la persona: ${recent.map(({ kind, host, operation, count }) =>
    [names[kind], host, operations[operation], count].filter(Boolean).join(' ')).join('; ')}.\n\n`;
}
