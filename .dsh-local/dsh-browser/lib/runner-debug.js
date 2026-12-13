// Comandos `debug` del navegador interno (red, consola y métricas de rendimiento).
import { randomUUID } from 'node:crypto';
import {
  DEBUG_ACTIONS,
  DEBUG_UNSUPPORTED,
  clampInt,
  diagnosticUrl,
  parseFlag,
  redactSecrets,
  limitHeaders,
  SECRET_FIELD,
} from './runner-helpers.js';

const sensitive = (name) => SECRET_FIELD.test(name) || /authorization|cookie|auth|bearer|credential|private.?key/i.test(name);
const levelOf = (entry) => entry.kind === 'exception' ? 'exception' : entry.level === 'warn' ? 'warning' : entry.level;
const failed = (request) => request.state === 'failed' || request.status >= 400;
const safeText = (value, limit = 2000) => redactSecrets(String(value ?? '')).slice(0, limit);

export function diagnosticCounts(tab) {
  const requests = [...(tab.requests?.values() ?? [])];
  return { tabId: tab.tabId,
    consoleErrors: tab.consoleEntries.filter((e) => ['error', 'exception'].includes(levelOf(e))).length,
    consoleWarnings: tab.consoleEntries.filter((e) => levelOf(e) === 'warning').length,
    networkFailed: requests.filter(failed).length, networkPending: requests.filter((r) => r.state === 'pending').length,
    totalConsole: tab.consoleEntries.length, totalNetwork: requests.length };
}

export function inspectorConsole(tab, { level, limit = 50, since } = {}) {
  const entries = tab.consoleEntries.filter((e) => (!level || levelOf(e) === level) && (since === undefined || e.sequence > since));
  const page = since === undefined ? entries.slice(-limit) : entries.slice(0, limit);
  return { entries: page.map((e) => ({ id: e.sequence, level: levelOf(e), text: safeText(e.text), url: diagnosticUrl(e.url), line: e.line ?? null, at: e.timestamp })),
    nextSince: page.at(-1)?.sequence ?? since ?? 0, truncated: entries.length > limit };
}

function networkRow(r) {
  return { requestId: r.id, method: r.method, url: diagnosticUrl(r.url), status: r.status ?? null,
    statusText: safeText(r.status_text, 200), type: r.resource_type, durationMs: r.duration_ms ?? null,
    size: r.encoded_bytes ?? null, failed: failed(r), errorText: safeText(r.error_text, 300) };
}

export function inspectorNetwork(tab, { filter, status, failedOnly, limit = 50 } = {}) {
  const search = filter?.toLowerCase();
  const items = [...(tab.requests?.values() ?? [])].reverse().map(networkRow).filter((r) =>
    (!search || `${r.method} ${r.url} ${r.type}`.toLowerCase().includes(search)) && (status === undefined || status === r.status) && (!failedOnly || r.failed));
  return { requests: items.slice(0, limit), truncated: items.length > limit };
}

const safeHeaders = (headers) => Object.fromEntries(Object.entries(limitHeaders(headers))
  .filter(([key]) => !sensitive(key)).map(([key, value]) => [key, safeText(value, 500)]));

function jsonPreview(text) {
  if (typeof text !== 'string' || text.length > 64_000) return null;
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object') return null;
    const walk = (value, depth) => {
      if (depth >= 8) return '(recortado)';
      if (Array.isArray(value)) return value.slice(0, 20).map((item) => walk(item, depth + 1));
      if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 30)
        .map(([key, item]) => [key.slice(0, 80), sensitive(key) || /^(value|text|input|paste|keystrokes?|localStorage|sessionStorage)$/iu.test(key) ? '(oculto)' : walk(item, depth + 1)]));
      return typeof value === 'string' ? safeText(value, 200) : value;
    };
    const preview = JSON.stringify(walk(parsed, 0));
    return { text: preview.slice(0, 2000), truncated: preview.length > 2000 };
  } catch { return null; }
}

export async function inspectorNetworkDetail(send, tab, { requestId }) {
  const request = tab.requests?.get(requestId);
  if (!request) throw Object.assign(new Error('Solicitud no encontrada en la pestaña activa.'), { code: 'not_found' });
  const json = /(?:\/|\+)json\b/iu.test(request.mime_type ?? '');
  const response = json && request.state === 'finished' && (request.encoded_bytes ?? Infinity) <= 64_000
    ? await send('Network.getResponseBody', { requestId }, tab.cdpSessionId, 2000).catch(() => null) : null;
  return { ...networkRow(request), requestHeaders: safeHeaders(request.request_headers), responseHeaders: safeHeaders(request.response_headers),
    requestBody: request.post_data_truncated ? null : jsonPreview(request.post_data),
    responseBody: response?.base64Encoded ? null : jsonPreview(response?.body) };
}

export async function executeDebugCommand({ tab, sub, id, args, nextSeq, sendCdp }) {
  const limit = clampInt(parseFlag(args, '--limit'), 1, 100, 30);
  const since = Number(parseFlag(args, '--since')) || 0;
  const records = () => [...(tab.requests?.values() ?? [])];
  const run = tab.debugRun ?? null;
  const runId = parseFlag(args, '--run-id');
  const selectedRun = runId && run?.run_id === runId ? run : null;
  const inRange = ({ sequence }) => sequence > since && sequence >= (selectedRun?.since ?? 0) && sequence < (selectedRun?.until ?? Infinity);
  const summary = (r) => ({
    id: r.id, sequence: r.sequence, method: r.method, url: r.url, resource_type: r.resource_type, state: r.state,
    ...(r.status !== undefined ? { status: r.status } : {}),
    ...(r.mime_type ? { mime_type: r.mime_type } : {}),
    ...(r.duration_ms !== undefined ? { duration_ms: r.duration_ms } : {}),
    ...(r.encoded_bytes !== undefined ? { encoded_bytes: r.encoded_bytes } : {}),
    ...(r.error_text ? { error_text: r.error_text } : {}),
  });

  if (sub === 'capabilities') {
    return {
      backend: 'dsh-internal',
      actions: DEBUG_ACTIONS,
      unsupported: DEBUG_UNSUPPORTED,
      note: 'Red y consola se graban siempre (los últimos 500 pedidos y 200 mensajes por pestaña); start marca desde dónde mira una corrida.',
      filters: ['url', 'method', 'status', 'resource-type', 'state', 'kind=business', 'run-id', 'since', 'limit'],
      console_filters: ['run-id', 'level', 'text', 'since', 'limit'],
    };
  }
  if (sub === 'start') {
    tab.debugRun = {
      run_id: randomUUID().slice(0, 8),
      name: parseFlag(args, '--name')?.slice(0, 200) ?? '',
      state: 'capturing',
      started_at: Date.now(),
      since: nextSeq,
    };
    return { run: tab.debugRun, note: 'Grabando. Reproduce el problema y lee requests / request / console de esta corrida (run_id).' };
  }
  if (sub === 'stop') {
    if (!run) return { run: null, note: 'No había una corrida: requests igual muestra lo último que pasó.' };
    Object.assign(run, { state: 'stopped', stopped_at: Date.now(), until: nextSeq });
    return { run };
  }
  if (sub === 'status') {
    const list = records();
    return {
      run,
      requests: list.length,
      pending: list.filter((r) => r.state === 'pending').length,
      failed: list.filter((r) => r.state === 'failed').length,
      console: tab.consoleEntries.length,
    };
  }
  if (sub === 'requests') {
    const url = parseFlag(args, '--url');
    const method = parseFlag(args, '--method')?.toUpperCase();
    const status = parseFlag(args, '--status');
    const type = parseFlag(args, '--resource-type')?.toLowerCase();
    const state = parseFlag(args, '--state');
    const business = parseFlag(args, '--kind') === 'business';
    const urlMatch = url
      ? (url.includes('*') ? new RegExp('^' + url.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&')).join('.*') + '$', 'u') : null)
      : null;
    const matches = records().filter((r) => inRange(r)
      && (!url || (urlMatch ? urlMatch.test(r.url) : r.url.includes(url)))
      && (!method || r.method === method)
      && (!status || (/^\dxx$/u.test(status) ? String(r.status ?? '').startsWith(status[0]) : String(r.status) === status))
      && (!type || String(r.resource_type).toLowerCase() === type)
      && (!state || r.state === state)
      && (!business || ['xhr', 'fetch', 'document', 'eventsource', 'websocket'].includes(String(r.resource_type).toLowerCase())));
    const page = matches.slice(0, limit);
    return { ...(run ? { run_id: run.run_id } : {}), requests: page.map(summary), total: matches.length, next_since: page.length ? page.at(-1).sequence : since };
  }
  if (sub === 'request') {
    const record = tab.requests?.get(id) ?? records().find((r) => String(r.sequence) === String(id));
    if (!record) throw Object.assign(new Error(`pedido desconocido: ${id} (los ids salen de debug requests)`), { code: 'not_found' });
    const part = parseFlag(args, '--part');
    const offset = Math.max(0, Number(parseFlag(args, '--offset')) || 0);
    const maxChars = clampInt(parseFlag(args, '--max-chars'), 100, 200000, 20000);
    const slice = (text) => ({ body: text.slice(offset, offset + maxChars), body_length: text.length, ...(offset + maxChars < text.length ? { next_offset: offset + maxChars } : {}) });
    if (part === 'request') {
      if (record.post_data === undefined) {
        return { id: record.id, part, body: '', body_length: 0, note: record.post_data_omitted ? 'el cuerpo no quedó guardado (muy grande o binario)' : 'el pedido no tenía cuerpo' };
      }
      return { id: record.id, part, request_headers: record.request_headers, ...slice(redactSecrets(record.post_data)), ...(record.post_data_truncated ? { truncated_at: 262144 } : {}), redacted: 'contraseñas, tokens y claves se muestran como (oculto)' };
    }
    if (part === 'response') {
      if (record.state !== 'finished') {
        return { id: record.id, part, state: record.state, note: record.state === 'pending' ? 'la respuesta todavía no terminó' : `el pedido falló: ${record.error_text ?? ''}` };
      }
      const got = await sendCdp('Network.getResponseBody', { requestId: record.id }, tab.cdpSessionId).catch((error) => ({ error }));
      if (got?.error) return { id: record.id, part, note: `el navegador ya no tiene el cuerpo (${got.error?.message ?? got.error})` };
      if (got?.base64Encoded) return { id: record.id, part, mime_type: record.mime_type, binary: true, body_length: Math.floor(String(got.body ?? '').length * 3 / 4), note: 'cuerpo binario: no se muestra como texto' };
      return { id: record.id, part, mime_type: record.mime_type, response_headers: record.response_headers, ...slice(redactSecrets(String(got?.body ?? ''))), redacted: 'contraseñas, tokens y claves se muestran como (oculto)' };
    }
    return {
      request: {
        ...summary(record),
        request_headers: record.request_headers,
        response_headers: record.response_headers ?? {},
        ...(record.redirected_from ? { redirected_from: record.redirected_from } : {}),
        ...(record.remote ? { remote: record.remote } : {}),
        has_request_body: record.post_data !== undefined,
      },
    };
  }
  if (sub === 'console') {
    if (runId && !selectedRun) throw Object.assign(new Error(`corrida desconocida: ${runId}`), { code: 'not_found' });
    const level = parseFlag(args, '--level');
    if (level && !['error', 'warning', 'info', 'log', 'exception'].includes(level)) throw Object.assign(new Error('level debe ser error, warning, info, log o exception'), { code: 'invalid' });
    const text = parseFlag(args, '--text')?.toLowerCase();
    const matches = tab.consoleEntries.filter((entry) => {
      const entryLevel = entry.kind === 'exception' ? 'exception' : entry.level === 'warn' ? 'warning' : entry.level;
      return inRange(entry) && (!level || entryLevel === level) && (!text || entry.text.toLowerCase().includes(text));
    });
    const entries = matches.slice(0, limit);
    return { entries, total: matches.length, ...(selectedRun ? { run_id: selectedRun.run_id } : {}), next_since: entries.length ? entries.at(-1).sequence : since };
  }
  if (sub === 'performance') {
    const res = await sendCdp('Runtime.evaluate', {
      expression: `(async () => {
        const nav = performance.getEntriesByType('navigation')[0];
        const paints = Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]));
        const resources = performance.getEntriesByType('resource');
        let lcp = null, cls = 0;
        let longTasks = 0;
        const observers = [];
        const sample = (type, accept) => {
          try {
            const observer = new PerformanceObserver((list) => accept(list.getEntries()));
            observers.push(observer);
            observer.observe({ type, buffered: true });
          } catch {}
        };
        try {
          sample('largest-contentful-paint', (entries) => { for (const e of entries) lcp = Math.round(e.startTime); });
          sample('layout-shift', (entries) => { for (const e of entries) if (!e.hadRecentInput) cls += e.value; });
          sample('longtask', (entries) => { longTasks += entries.length; });
          await new Promise((resolve) => setTimeout(resolve, 50));
        } finally {
          for (const observer of observers) observer.disconnect();
        }
        const root = document.scrollingElement ?? document.documentElement;
        const viewport = { width: innerWidth, height: innerHeight };
        const scroll = { width: root.scrollWidth, height: root.scrollHeight };
        return {
          url: location.href,
          navigation: nav ? { ttfb_ms: Math.round(nav.responseStart), dom_content_loaded_ms: Math.round(nav.domContentLoadedEventEnd), load_ms: Math.round(nav.loadEventEnd), transfer_bytes: nav.transferSize, type: nav.type } : null,
          first_paint_ms: paints['first-paint'] ?? null,
          first_contentful_paint_ms: paints['first-contentful-paint'] ?? null,
          largest_contentful_paint_ms: lcp,
          cumulative_layout_shift: Math.round(cls * 1000) / 1000,
          long_tasks: longTasks,
          resources: { count: resources.length, transfer_bytes: resources.reduce((n, r) => n + (r.transferSize || 0), 0) },
          visibility: document.visibilityState,
          dom_nodes: document.getElementsByTagName('*').length,
          viewport, scroll_size: scroll, horizontal_overflow: scroll.width > root.clientWidth,
          ...(Number.isFinite(performance.memory?.usedJSHeapSize) ? { js_heap_mb: Math.round(performance.memory.usedJSHeapSize / 10485.76) / 100 } : {}),
          slowest_resources: resources.sort((a, b) => b.duration - a.duration || b.transferSize - a.transferSize).slice(0, 5)
            .map((r) => ({ url: r.name.slice(0, 1000), duration_ms: Math.round(r.duration), transfer_bytes: r.transferSize })),
        };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    }, tab.cdpSessionId);
    const measured = res?.result?.value;
    if (measured) {
      measured.url = diagnosticUrl(measured.url);
      for (const resource of measured.slowest_resources ?? []) resource.url = diagnosticUrl(resource.url);
    }
    return { performance: measured ?? null, note: 'Métricas del documento principal; el navegador interno corre sin ventana, así que pintado y tareas largas pueden diferir de una pantalla real.' };
  }
  throw Object.assign(new Error(`debug ${sub ?? ''} no está en el navegador interno de CLDESH; sí: ${DEBUG_ACTIONS.join(', ')}`), { code: 'unsupported' });
}
