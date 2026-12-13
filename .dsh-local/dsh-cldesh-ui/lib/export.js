// `/transcript`: la conversación como Markdown legible dentro del espacio de trabajo. El host ya exporta los
// registros crudos (ZIP con JSONL) para respaldo; esto es para leer, compartir o adjuntar.
import fs from 'node:fs';
import path from 'node:path';

const TOOL_ARGS_PREVIEW = 160;
const TOOL_ERROR_PREVIEW = 300;

function blocksText(content) {
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => (block && block.type === 'text' && typeof block.text === 'string' ? block.text : ''))
    .filter((text) => text.trim() !== '')
    .join('\n\n')
    .trim();
}

function oneLine(text, max) {
  const flat = String(text ?? '').replace(/\s+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Resumen corto de los argumentos de una herramienta: la ruta o el comando si los hay, si no el JSON. */
function toolArgsPreview(raw) {
  let args = raw;
  if (typeof raw === 'string') {
    try { args = JSON.parse(raw); } catch { return oneLine(raw, TOOL_ARGS_PREVIEW); }
  }
  if (args && typeof args === 'object') {
    for (const key of ['file_path', 'path', 'command', 'pattern', 'url', 'query', 'description', 'recap']) {
      if (typeof args[key] === 'string' && args[key].trim() !== '') return oneLine(args[key], TOOL_ARGS_PREVIEW);
    }
  }
  return oneLine(JSON.stringify(args ?? {}), TOOL_ARGS_PREVIEW);
}

const fence = (text) => {
  // Un bloque de código dentro del mensaje no puede cerrar la cita: se usa una cerca más larga.
  const longest = Math.max(2, ...[...String(text).matchAll(/`+/gu)].map((m) => m[0].length));
  return '`'.repeat(longest + 1);
};

/**
 * Markdown de una conversación a partir de sus eventos. Pura: no lee ni escribe archivos.
 * Omite el contexto que inyectan los plugins (cualquier `source.kind` distinto de `user`: en el formato v4 el
 * productor es el propio `kind`) y el razonamiento.
 */
export function renderTranscriptMarkdown(events, { title = 'Conversación', sessionId = '', exportedAt = new Date() } = {}) {
  const out = [`# ${oneLine(title, 200) || 'Conversación'}`, ''];
  out.push(`> Exportado el ${exportedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC${sessionId ? ` · sesión \`${sessionId}\`` : ''}`, '');
  let tools = [];
  const flushTools = () => {
    if (tools.length === 0) return;
    out.push(...tools.map((line) => `- ${line}`), '');
    tools = [];
  };
  for (const event of Array.isArray(events) ? events : []) {
    const data = event?.data;
    switch (event?.type) {
      case 'user/message': {
        if (data?.source && data.source.kind && data.source.kind !== 'user') break;
        const text = blocksText(data?.content);
        if (!text) break;
        flushTools();
        out.push('## Tú', '', text, '');
        break;
      }
      case 'assistant/message': {
        const text = blocksText(data?.message?.content);
        if (!text) break;
        flushTools();
        out.push('## Agente', '', text, '');
        break;
      }
      case 'tool/call':
        if (typeof data?.name === 'string') tools.push(`🔧 \`${data.name}\` ${toolArgsPreview(data.arguments)}`.trimEnd());
        break;
      case 'tool/result':
        if (data?.error) tools.push(`⚠️ error: ${oneLine(data.error.message ?? data.error.code ?? data.error.name ?? 'sin detalle', TOOL_ERROR_PREVIEW)}`);
        break;
      case 'turn/end':
        if (data?.reason?.kind === 'error') {
          flushTools();
          const message = oneLine(data.reason.error?.message ?? 'error', TOOL_ERROR_PREVIEW);
          const f = fence(message);
          out.push(`> **El turno falló:**`, '>', `> ${f}`, `> ${message}`, `> ${f}`, '');
        } else if (data?.reason?.kind === 'aborted' || data?.reason?.kind === 'interrupted') {
          flushTools();
          out.push('> _Turno interrumpido._', '');
        }
        break;
      default:
        break;
    }
  }
  flushTools();
  return `${out.join('\n').replace(/\n{3,}/gu, '\n\n').trimEnd()}\n`;
}

/** Nombre de archivo seguro a partir del título: minúsculas, sin acentos ni caracteres reservados. */
export function exportFileName(title, date = new Date()) {
  const slug = String(title ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 60) || 'conversacion';
  const stamp = date.toISOString().slice(0, 16).replace(/[-:]/gu, '').replace('T', '-');
  return `${stamp}-${slug}.md`;
}

/**
 * Resuelve el destino dentro del espacio de trabajo. Sin argumento: `.dsh-exports/<fecha>-<título>.md`.
 * Rechaza rutas fuera del workspace y extensiones que no sean .md; nunca sobrescribe.
 */
export function resolveExportPath(cwd, requested, title, date = new Date()) {
  if (typeof cwd !== 'string' || cwd.trim() === '') throw new Error('No sé en qué carpeta está esta sesión.');
  const root = path.resolve(cwd);
  const raw = String(requested ?? '').trim();
  const target = raw === '' ? path.join(root, '.dsh-exports', exportFileName(title, date)) : path.resolve(root, raw);
  const rel = path.relative(root, target);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('El archivo tiene que quedar dentro del espacio de trabajo.');
  if (path.extname(target).toLowerCase() !== '.md') throw new Error('Usa un nombre terminado en .md (por ejemplo: /transcript notas/charla.md).');
  return target;
}

/** Escribe el archivo sin pisar uno existente (`wx`). Devuelve la ruta escrita. */
export function writeExport(target, markdown, fsModule = fs) {
  fsModule.mkdirSync(path.dirname(target), { recursive: true });
  fsModule.writeFileSync(target, markdown, { encoding: 'utf8', flag: 'wx' });
  return target;
}
