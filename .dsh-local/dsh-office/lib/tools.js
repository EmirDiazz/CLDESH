// Herramientas del agente: `word`, `excel` y `powerpoint`. Cada una despacha a las sub-herramientas MCP
// de su motor (`{tool, args}`), así el modelo ve tres esquemas cortos en vez de ~60 (≈6 mil caracteres
// en lugar de ≈38 mil). `help` trae el esquema completo de una sub-herramienta cuando hace falta.
import nodeFs from 'node:fs';
import path from 'node:path';
import { APPS, analyzeCall, normalizeOfficeArgs } from './catalog.js';
export { normalizeOfficeArgs };
import { confine } from './paths.js';
import { withFileWrites } from './write-coordinator.js';
import { accessDeniedHint } from './install.js';

export const MAX_TEXT_CHARS = 40000;
/** Tope del `timeout_ms` de una llamada: exportar un libro grande puede tardar, pero no para siempre. */
export const MAX_TIMEOUT_MS = 600000;

/** `timeout_ms` pedido, acotado al mínimo útil y al máximo: un valor absurdo no rompe ni cuelga. */
function clampTimeout(value, fallback) {
  if (!Number.isInteger(value)) throw new Error('timeout_ms must be a whole number of milliseconds');
  return Math.min(MAX_TIMEOUT_MS, Math.max(1000, value === 0 ? fallback : value));
}
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const ACTION_LABELS = {
  new_document: 'Crear documento', open_document: 'Abrir documento', save_document: 'Guardar documento',
  new_workbook: 'Crear libro', open_workbook: 'Abrir libro', save_workbook: 'Guardar libro',
  new_presentation: 'Crear presentación', open_presentation: 'Abrir presentación', save_presentation: 'Guardar presentación',
  read_range: 'Leer celdas', write_range: 'Escribir celdas', get_cell: 'Consultar celda', set_cell: 'Editar celda',
  evaluate_formula: 'Calcular fórmula', format_range: 'Dar formato', create_table: 'Crear tabla', sort_range: 'Ordenar datos', filter: 'Filtrar datos',
  inspect_document: 'Revisar documento', inspect_workbook: 'Revisar libro', inspect_slide: 'Revisar diapositiva',
  render_page: 'Ver página', render_slide: 'Ver diapositiva', get_text: 'Leer texto', type_text: 'Escribir texto', select_text: 'Seleccionar texto',
  add_slide: 'Añadir diapositiva', go_to_slide: 'Ir a diapositiva', add_shape: 'Añadir forma', add_text_box: 'Añadir cuadro de texto', set_text: 'Cambiar texto',
  insert_picture: 'Insertar imagen', insert_table: 'Insertar tabla', insert_chart: 'Insertar gráfico', export: 'Exportar',
  execute: 'Aplicar comando', execute_command: 'Aplicar comando', run_command: 'Aplicar comando', batch: 'Aplicar lote',
  list_commands: 'Buscar comandos', list_functions: 'Buscar funciones', select: 'Seleccionar', select_tool: 'Elegir herramienta', pointer: 'Mover selección', key: 'Pulsar tecla', undo: 'Deshacer', redo: 'Rehacer', help: 'Consultar ayuda',
};

const IMAGE_VALUE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', required: true },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    name: { type: 'string' },
  },
};

export const OUTPUT = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      text: { type: 'string', required: true },
      images: { type: 'array', items: IMAGE_VALUE },
    },
  },
  render: (_args, value) => [
    { type: 'text', text: String(value?.text ?? '') },
    ...(Array.isArray(value?.images) ? value.images : []).map(image => ({
      type: 'image',
      attachment: {
        attachmentId: image.attachmentId,
        mediaType: image.mediaType,
        bytes: image.bytes,
        width: image.width,
        height: image.height,
        ...(image.name === undefined ? {} : { name: image.name }),
      },
    })),
  ],
};

export function subTools(app) {
  return [...app.signatures.map(s => s.slice(0, s.search(/[{ (]/))), 'help'];
}

export function describe(app) {
  const guidance = {
    wordcraft: 'render_page pages are 1-based; check the layout when images are available.',
    gridcraft: 'Edit another sheet with qualified ranges and read it with read_range.sheet; verify values with get_cell/read_range and formulas with read_range{formulas:true}.',
    deckcraft: 'Slide indexes are 0-based (go_to_slide/inspect_slide{index:0}, render_slide{slide:0}); inspect the slide size before placing shapes.',
  };
  return [
    `${app.label} engine (open-source ${app.office} clone) for real ${app.previewExtensions.filter(e => e !== 'deckcraft').map(e => `.${e}`).join('/')} files, without a window.`,
    'Call {tool, args}. One document stays open per chat; changes live in memory until you save with an explicit path (folders are created; paths stay inside the workspace).',
    'Read the file first (read shows it as text); after saving one the user should see, call present with it.',
    'help{tool:"name"} gives exact arguments and list_commands finds command ids: do not guess. Finish one document before opening another in the same app.',
    guidance[app.id],
    `Tools: ${app.signatures.join('; ')}; help{tool}.`,
  ].join(' ');
}

/** Modo y raíz del chat que llama, como los resuelve el sandbox del host. */
export function resolvePolicy(ctx, exec) {
  const session = exec?.agent?.session;
  let policy;
  try { policy = ctx.get?.('sandboxPolicy')?.resolve?.(session ? { session } : {}); } catch { policy = undefined; }
  const mode = typeof policy?.mode === 'string' ? policy.mode : 'workspace-write';
  const root = typeof policy?.workspaceRoot === 'string' ? policy.workspaceRoot : session?.header?.cwd;
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('este chat no tiene carpeta de trabajo (workspace): ábrelo dentro de un proyecto y vuelve a intentarlo');
  return { mode, root };
}

/** Confina una ruta y, si queda fuera, lo explica en español (paths.js conserva el motivo técnico en `cause`). */
function confined(root, target, fs) {
  try {
    confine(root, target, { fs });
  } catch (error) {
    throw new Error(`no puedo usar "${target}": queda fuera del espacio de trabajo del chat (${root}); usa una ruta dentro de esa carpeta`, { cause: error });
  }
}

/** Rechaza antes de ejecutar: comandos bloqueados, guardados sin ruta, índices inválidos, escrituras en solo lectura y rutas fuera del workspace. */
export function checkCall(app, sub, args, policy, { fs = nodeFs } = {}) {
  if (app.id === 'wordcraft' && sub === 'render_page' && args?.page !== undefined) {
    if (!Number.isInteger(args.page) || args.page < 1) {
      throw new Error(`render_page numera las páginas desde 1 (page: 1 es la primera); recibí ${JSON.stringify(args.page)}`);
    }
  }
  if ((app.id === 'wordcraft' || app.id === 'deckcraft') && sub === 'batch') {
    if (!Array.isArray(args?.commands) || args.commands.length === 0) {
      throw new Error(`${sub} necesita args.commands: una lista no vacía de comandos`);
    }
  }
  if (app.id === 'gridcraft' && sub === 'write_range') {
    if (!Array.isArray(args?.values) || !args.values.every(Array.isArray)) {
      throw new Error('write_range necesita args.values como matriz 2D de filas (ej. [["A", 1]])');
    }
  }
  if (app.id === 'deckcraft' && (sub === 'go_to_slide' || sub === 'inspect_slide' || sub === 'render_slide')) {
    const field = sub === 'render_slide' ? 'slide' : 'index';
    const value = args?.[field];
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
      throw new Error(`${sub} numera las diapositivas desde 0 (0 es la primera); recibí ${JSON.stringify(value)}`);
    }
  }
  const { reads, writes, problems } = analyzeCall(app, sub, args);
  // `analyzeCall` ya lo detecta, pero su aviso llega en inglés desde catalog.js: acá se dice en español.
  if (Object.hasOwn(app.saves, sub) && !writes.length) {
    throw new Error(`a ${sub} le falta args.${app.saves[sub]}: la ruta del archivo que hay que escribir, relativa al espacio de trabajo del chat`);
  }
  if (problems.length) throw new Error(problems.join('; '));
  if (writes.length && policy.mode === 'read-only') throw new Error(`este chat está en modo solo lectura, así que ${app.tool} no puede escribir ${writes.join(', ')}; cambia el modo o guarda en otro chat`);
  if (policy.mode !== 'danger-full-access') {
    for (const target of [...reads, ...writes]) confined(policy.root, target, fs);
  }
  return { reads, writes };
}

async function admitImages(ctx, exec) {
  const attachments = ctx.get?.('attachments');
  if (!attachments) throw new Error('este chat no tiene un almacén de adjuntos, así que no puedo guardar la imagen');
  const routed = exec?.agent?.session?.requestHeader?.()?.config;
  const provider = routed?.provider ?? exec?.agent?.options?.provider;
  const model = routed?.model ?? exec?.agent?.options?.model;
  const llm = ctx.get?.('llm');
  if (!provider || !model || !llm) throw new Error('no pude resolver la ruta del modelo actual; elige un modelo en el composer y repite la llamada');
  const info = await llm.resolveModelInfo(provider, model, exec.signal);
  if (!info?.inputModalities?.includes('image')) throw new Error(`el modelo "${model}" no acepta imágenes, así que no puedo adjuntarte la captura; elige un modelo con visión y repite la llamada`);
  return attachments;
}

const CELL_FIRST = ['cell', 'value', 'formula', 'formatted'];

/** Una propiedad de `style` no aporta nada si está vacía, es nula o es falsa por defecto. */
function isEmptyStyleValue(value) {
  if (value === null || value === undefined || value === false) return true;
  if (value === '') return true;
  if (Array.isArray(value) && value.length === 0) return true;
  if (typeof value === 'object' && value !== null && Object.keys(value).length === 0) return true;
  return false;
}

/** Compacta un `style` quitando las propiedades vacías/nulas/falsas; los objetos anidados también se compactan. */
export function compactStyle(style) {
  if (!style || typeof style !== 'object' || Array.isArray(style)) return style;
  const out = {};
  for (const [key, value] of Object.entries(style)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const inner = compactStyle(value);
      if (!inner || typeof inner !== 'object' || Object.keys(inner).length === 0) continue;
      out[key] = inner;
    } else if (!isEmptyStyleValue(value)) {
      out[key] = value;
    }
  }
  return out;
}

/** Deja primero `cell`, `value`, `formula` y `formatted`; el resto va después y `style` al final, compactado. */
function reorderCellObject(obj) {
  const out = {};
  for (const key of CELL_FIRST) {
    if (!Object.hasOwn(obj, key)) continue;
    let value = obj[key];
    if (key === 'cell' && value && typeof value === 'object' && !Array.isArray(value) && ('style' in value || CELL_FIRST.some(k => k in value))) {
      value = reorderCellObject(value);
    }
    out[key] = value;
  }
  for (const [key, value] of Object.entries(obj)) {
    if (CELL_FIRST.includes(key) || key === 'style') continue;
    out[key] = value;
  }
  if (Object.hasOwn(obj, 'style')) out.style = compactStyle(obj.style);
  return out;
}

/** Si `text` es un JSON con objeto de celda que trae `style`, lo reformatea con valor primero y estilo compactado. */
export function compactCellText(text) {
  if (typeof text !== 'string' || !text.trim().startsWith('{')) return text;
  let parsed;
  try { parsed = JSON.parse(text); } catch { return text; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return text;
  const hasStyle = 'style' in parsed || (parsed.cell && typeof parsed.cell === 'object' && !Array.isArray(parsed.cell) && 'style' in parsed.cell);
  if (!hasStyle) return text;
  try {
    return JSON.stringify(reorderCellObject(parsed), null, 2);
  } catch { return text; }
}

/** Resultado MCP → { text, images? }; las imágenes se guardan como adjuntos durables. */
export async function projectResult(ctx, exec, app, sub, result, { maxText = MAX_TEXT_CHARS } = {}) {
  const content = Array.isArray(result?.content) ? result.content : [];
  const texts = [];
  const images = [];
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') texts.push(block.text);
    else if (block?.type === 'image') images.push(block);
    else texts.push(`[contenido de tipo "${block?.type ?? 'desconocido'}" omitido: solo se muestra texto e imágenes]`);
  }
  if (!content.length && result?.structuredContent !== undefined) texts.push(JSON.stringify(result.structuredContent, null, 1));
  let text = texts.join('\n');
  if (result?.isError) {
    let message = text || `${app.label}: la acción ${sub} falló; revisa los argumentos con help{tool:"name"}`;
    if (/no (?:active |open )?(?:document|workbook|presentation)/iu.test(message)) {
      const opener = Object.keys(app.opens)[0];
      const creator = opener === 'open_document' ? 'new_document' : opener === 'open_workbook' ? 'new_workbook' : 'new_presentation';
      message += ` (abre uno con ${opener} o crea uno con ${creator})`;
    }
    throw new Error(message);
  }
  // `get_cell` de GridCraft trae el estilo completo y tapa el valor: se reordena con el valor primero.
  if (app?.id === 'gridcraft' && sub === 'get_cell') text = compactCellText(text);
  if (text.length > maxText) {
    text = `${text.slice(0, maxText)}\n[texto recortado: faltan ${text.length - maxText} caracteres; pide un rango, una hoja o una diapositiva más pequeños]`;
  }
  const refs = [];
  if (images.length) {
    try {
      const attachments = await admitImages(ctx, exec);
      for (const [index, block] of images.entries()) {
        if (!IMAGE_TYPES.has(block.mimeType) || typeof block.data !== 'string' || !BASE64.test(block.data)) throw new Error('los datos de la imagen no son válidos: se esperaba base64 de PNG, JPEG, WebP o GIF');
        const ref = await attachments.saveImage({ data: Buffer.from(block.data, 'base64'), mediaType: block.mimeType, name: `${app.id}-${sub}-${index + 1}.${block.mimeType.split('/')[1]}` });
        refs.push({
          attachmentId: String(ref.attachmentId), mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height,
          ...(ref.name === undefined ? {} : { name: ref.name }),
        });
      }
    } catch (error) {
      refs.length = 0;
      text += `${text ? '\n' : ''}[imagen no adjuntada: ${error.message}]`;
    }
  }
  return refs.length ? { text, images: refs } : { text };
}

function firstSentence(text) {
  const clean = String(text ?? '').replace(/\s+/gu, ' ').trim();
  const end = clean.search(/[.!?](?:\s|$)/u);
  const sentence = end >= 0 ? clean.slice(0, end + 1) : clean;
  return sentence.length > 200 ? `${sentence.slice(0, 199)}…` : sentence;
}

/**
 * Catálogo de herramientas de un motor, una vez por conexión (es fijo mientras el proceso vive). Antes,
 * cada `help` pedía `tools/list` al motor otra vez. Un fallo no queda guardado.
 */
const toolLists = new WeakMap();
export function cachedListTools(conn, options) {
  if (conn === null || typeof conn !== 'object') return conn.listTools(options);
  let pending = toolLists.get(conn);
  if (!pending) {
    pending = Promise.resolve(conn.listTools(options));
    toolLists.set(conn, pending);
    pending.catch(() => { if (toolLists.get(conn) === pending) toolLists.delete(conn); });
  }
  return pending;
}

async function help(conn, app, args, exec) {
  const tools = (await cachedListTools(conn, { signal: exec?.signal, timeoutMs: 30000 })).filter(t => subTools(app).includes(t.name));
  const name = typeof args?.tool === 'string' ? args.tool : undefined;
  // Sin `tool`: una línea por herramienta; las descripciones enteras juntas pasaban de 38 000 caracteres.
  if (!name) return { text: `${tools.map(t => `${t.name}: ${firstSentence(t.description)}`).join('\n')}\nhelp with tool: "<name>" shows its full description and parameters.` };
  const found = tools.find(t => t.name === name);
  if (!found) throw new Error(`${app.label} no tiene la herramienta "${name}"; disponibles: ${tools.map(t => t.name).join(', ')}`);
  return { text: JSON.stringify({ name: found.name, description: found.description, inputSchema: found.inputSchema }, null, 1) };
}

/**
 * @param {{ ctx: any, pool: import('./pool.js').OfficePool, define: Function, timeoutMs?: number, fs?: any }} deps
 */
export function buildOfficeTools({ ctx, pool, define, timeoutMs = 120000, fs = nodeFs }) {
  return Object.values(APPS).map(app => {
    const allowed = subTools(app);
    return define({
      name: app.tool,
      description: describe(app),
      parameters: {
        tool: { type: 'string', required: true, enum: allowed },
        args: { type: 'object', additionalProperties: true, description: 'Its arguments (see Tools, or help).' },
        // Sin esto, exportar un PDF de 60 diapositivas chocaba siempre con los 120 s fijos y repetir la
        // misma llamada volvía a chocar con el mismo muro.
        timeout_ms: { type: 'integer', description: `Cap for this call in ms (default ${timeoutMs}, max ${MAX_TIMEOUT_MS}).` },
      },
      output: OUTPUT,
      async execute(input, exec) {
        const sub = input?.tool;
        if (!allowed.includes(sub)) throw new Error(`la herramienta ${app.tool} no tiene la acción "${sub}"; usa una de: ${allowed.join(', ')}`);
        if (input?.args !== undefined && (input.args === null || typeof input.args !== 'object' || Array.isArray(input.args))) throw new Error('args debe ser un objeto: mira el esquema con help{tool:"name"}');
        if (exec?.signal?.aborted) throw exec.signal.reason instanceof Error ? exec.signal.reason : new Error('se canceló la llamada de Office');
        const limit = input?.timeout_ms === undefined
          ? timeoutMs
          : clampTimeout(input.timeout_ms, timeoutMs);
        const args = normalizeOfficeArgs(app, sub, input?.args ?? {});
        const owner = exec?.agent ?? exec;
        const policy = resolvePolicy(ctx, exec);
        const writes = sub === 'help' ? [] : checkCall(app, sub, args, policy, { fs }).writes;
        const run = async () => {
          if (sub !== 'help') checkCall(app, sub, args, policy, { fs });
          // Como `write`: las carpetas que faltan se crean (los motores fallan con «no se encuentra la ruta»).
          for (const target of writes) fs.mkdirSync(path.dirname(path.resolve(policy.root, target)), { recursive: true });
          const { conn, notice } = pool.get(owner, app, policy);
          try {
            const value = sub === 'help'
              ? await help(conn, app, args, exec)
              : await projectResult(ctx, exec, app, sub, await conn.callTool(sub, args, { signal: exec?.signal, timeoutMs: limit }));
            return notice ? { ...value, text: `[${notice}]\n${value.text}` } : value;
          } catch (error) {
            // The restart notice matters especially when a command now fails because its open
            // document disappeared; otherwise the model only sees "no document" and loses the cause.
            const message = error?.message ?? String(error);
            const hint = await accessDeniedHint(pool.install?.apps?.[app.id]?.cli, message);
            if (!notice && !hint) throw error;
            throw new Error(`${notice ? `[${notice}]\n` : ''}${message}${hint}`, { cause: error });
          } finally {
            if (writes.length) await conn.whenIdle?.();
          }
        };
        return withFileWrites(writes.map(target => path.resolve(policy.root, target)), run, { signal: exec?.signal });
      },
      presentCall(input) {
        const sub = typeof input?.tool === 'string' ? input.tool : '?';
        const target = input?.args?.path;
        const writes = Object.hasOwn(app.saves, sub);
        const detail = typeof target === 'string' ? target : (input?.args?.range ?? input?.args?.cell ?? '');
        return {
          card: 'generic',
          title: `${app.office} · ${ACTION_LABELS[sub] ?? sub}${typeof detail === 'string' && detail ? ` ${detail}` : ''}`,
          kind: writes ? 'edit' : (Object.hasOwn(app.opens, sub) || sub.startsWith('read') || sub.startsWith('inspect') || sub.startsWith('get') || sub.startsWith('render') || sub.startsWith('list') || sub === 'help' || sub === 'evaluate_formula') ? 'read' : 'other',
          ...(typeof target === 'string' ? { locations: [{ path: target }] } : {}),
        };
      },
    });
  });
}
