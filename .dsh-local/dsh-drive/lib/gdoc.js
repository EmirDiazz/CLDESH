// Archivos nativos de Google (.gdoc, .gsheet, .gslides…): en el disco son un JSON chico con el id o la URL
// del documento, NO su contenido. Se leen solo para decir eso y dar el enlace.
import path from 'node:path';

export const SHORTCUT_KINDS = Object.freeze({
  '.gdoc': { label: 'Google Docs', url: (id) => `https://docs.google.com/document/d/${id}/edit` },
  '.gsheet': { label: 'Google Sheets', url: (id) => `https://docs.google.com/spreadsheets/d/${id}/edit` },
  '.gslides': { label: 'Google Slides', url: (id) => `https://docs.google.com/presentation/d/${id}/edit` },
  '.gdraw': { label: 'Google Drawings', url: (id) => `https://docs.google.com/drawings/d/${id}/edit` },
  '.gform': { label: 'Google Forms', url: (id) => `https://docs.google.com/forms/d/${id}/edit` },
  '.gjam': { label: 'Jamboard', url: (id) => `https://jamboard.google.com/d/${id}/edit` },
  '.gmap': { label: 'Google My Maps', url: (id) => `https://www.google.com/maps/d/edit?mid=${id}` },
  '.gsite': { label: 'Google Sites', url: () => undefined },
  '.gscript': { label: 'Apps Script', url: (id) => `https://script.google.com/d/${id}/edit` },
  '.glink': { label: 'Google link', url: () => undefined },
});
/** Un acceso directo de Google nunca pesa más que esto; uno más grande no se interpreta. */
export const MAX_SHORTCUT_BYTES = 64 * 1024;

export function shortcutKindOf(filePath) {
  return SHORTCUT_KINDS[path.extname(String(filePath ?? '')).toLowerCase()];
}

const ID = /^[A-Za-z0-9_-]{10,200}$/u;

/**
 * Texto del acceso directo → { kind, url?, id? }. No devuelve otros campos (el JSON trae el correo de la
 * cuenta y datos internos de Drive que no hacen falta).
 */
export function parseShortcut(filePath, text) {
  const kind = shortcutKindOf(filePath);
  if (!kind) return undefined;
  let data;
  try { data = JSON.parse(String(text ?? '').replace(/^﻿/u, '')); } catch { data = undefined; }
  const id = [data?.doc_id, data?.resource_id?.split?.(':').pop()].find((value) => typeof value === 'string' && ID.test(value));
  let url = typeof data?.url === 'string' && /^https:\/\/[a-z0-9.-]*google\.com\//iu.test(data.url) ? data.url : undefined;
  if (!url && id) url = kind.url(id);
  return { kind: kind.label, ...(id ? { id } : {}), ...(url ? { url } : {}) };
}

export function shortcutNotice(filePath, info) {
  const where = info?.url ? ` Open it in the browser: ${info.url}` : ' The file does not include a usable link.';
  return `${path.basename(filePath)} is a ${info?.kind ?? 'Google'} shortcut created by Google Drive for desktop: on disk it only holds a pointer to the online document, not its content, so it cannot be read as text here.${where} To work with the content, export it from Google (File > Download) into a .docx/.xlsx/.pdf inside Drive and read that file.`;
}
