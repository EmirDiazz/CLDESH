// Acciones del navegador interno que BrowserSkill 0.4.x trae pensadas para su daemon y que acá se cumplen
// con el runner propio:
// - bsk_assist dialog-status | dialog-accept | dialog-dismiss: diálogos nativos (alert, confirm, prompt).
//   El clic que abre un confirm queda esperando y las llamadas de la sesión van en fila, así que no hay
//   `operation-await`: el agente prepara la decisión para el próximo diálogo y repite la acción.
// - bsk_inspect extract: tablas y listas ya cargadas como filas (extract.js).
// - bsk_inspect screenshot + `thumbnail`: la captura queda disponible para que el chat la muestre como
//   miniatura (`/api/dsh-browser/thumbnail?id=…`), aunque el modelo no acepte imágenes.
import { TOOL } from './tool-names.js';
import { helpExecution } from './control.js';
import { checkKnownArgs } from './args.js';
import { withAction, withActions, resolveSession, runCommand, addParameters, tabFlag, frameFlag } from './assist-extras.js';
import { extractFlags, extractSpec, renderExtract, EXTRACT_KINDS, EXTRACT_LIMITS } from './extract.js';
import { DIALOG_POLICY_TTL_MS } from './headless-runner.js';

export const THUMBNAIL_PATH = '/api/dsh-browser/thumbnail';
export const DIALOG_ACTIONS = Object.freeze(['dialog-status', 'dialog-accept', 'dialog-dismiss']);

const DIALOG_PARAMS = Object.freeze({
  dialogId: Object.freeze({ type: 'string', description: 'Optional: id of the dialog that is open right now (from dialog-status). Omit it to prepare the decision for the next dialog.' }),
  text: Object.freeze({ type: 'string', description: 'dialog-accept only: the answer typed into a prompt() (an empty string is valid).' }),
});

const EXTRACT_PARAMS = Object.freeze({
  // `selector` se había recortado con los parámetros del daemon, pero lo usan `extract` (tabla o lista) y
  // `html`: sin él en el esquema el modelo no sabía que podía pedir un contenedor por CSS.
  selector: Object.freeze({ type: 'string', description: 'extract table/list or html: CSS selector of the container (mutually exclusive with ref).' }),
  extractKind: Object.freeze({ type: 'string', enum: EXTRACT_KINDS, description: 'extract: discover (list the visible tables and lists with a unique selector), table, list, or links (text and absolute URL of each distinct link, in selector or the whole page). Default discover.' }),
  itemSelector: Object.freeze({ type: 'string', description: 'extract list: item selector relative to the container (default: its direct children).' }),
  extractFields: Object.freeze({ type: 'string', description: 'extract list: JSON {"fields":[{"key":"title","selector":"h3","read":"text"},{"key":"link","selector":"a","read":"href"}]}. read: text, href or attribute (with "attribute").' }),
  maxRows: Object.freeze({ type: 'integer', description: `extract: maximum rows, 1..${EXTRACT_LIMITS.rows}; default ${EXTRACT_LIMITS.defaultRows}.` }),
  maxColumns: Object.freeze({ type: 'integer', description: `extract table: maximum columns, 1..${EXTRACT_LIMITS.columns}; default ${EXTRACT_LIMITS.defaultColumns}.` }),
});

const seconds = (ms) => Math.max(1, Math.round(ms / 1000));

/** Texto de los diálogos para el modelo. */
export function renderDialog(action, value) {
  const head = `[session ${value.session}]`;
  if (action === 'dialog-status') {
    const pending = value.pending ? `Open now: ${value.pending.type} ${JSON.stringify(value.pending.message)} (dialogId ${value.pending.dialog_id}).` : 'No dialog is open.';
    const prepared = value.prepared ? ` Prepared for the next one: ${value.prepared.accept ? 'accept' : 'dismiss'}${value.prepared.text !== undefined ? ` with text ${JSON.stringify(value.prepared.text)}` : ''} (${seconds(value.prepared.expires_in_ms)} s left).` : '';
    const recent = value.recent?.length
      ? `\nRecent: ${value.recent.map((entry) => `${entry.type} ${JSON.stringify(entry.message)} → ${entry.accepted ? 'accepted' : 'dismissed'} ${entry.by}`).join('; ')}`
      : '';
    return `${head} ${pending}${prepared}${recent}`;
  }
  if (value.answered) return `${head} dialog ${value.answered} ${value.accepted ? 'accepted' : 'dismissed'}. Observe again: the page may have changed.`;
  const verb = value.prepared?.accept ? 'accepted' : 'dismissed';
  return `${head} The next native dialog in this session will be ${verb}${value.prepared?.text !== undefined ? ` with text ${JSON.stringify(value.prepared.text)}` : ''} (valid for ${seconds(value.prepared?.expires_in_ms ?? DIALOG_POLICY_TTL_MS)} s, once). Now repeat the action that opens it, then observe.`;
}

function extendAssistDialogs(def, { runner, tool }) {
  const table = {};
  for (const action of DIALOG_ACTIONS) {
    const verb = action.slice('dialog-'.length);
    table[action] = {
      async execute(args, exec) {
        checkKnownArgs(args, ['action', 'session', 'tabId', ...(verb === 'status' ? [] : ['dialogId']), ...(verb === 'accept' ? ['text'] : [])], action);
        if (args.dialogId !== undefined && (typeof args.dialogId !== 'string' || args.dialogId === '')) throw new Error('dialogId must be the id returned by dialog-status');
        if (args.text !== undefined && typeof args.text !== 'string') throw new Error('text must be a string');
        const { session } = await resolveSession(tool, args, exec);
        const reply = await runCommand(runner, [
          'dialog', verb, '--session', session, ...tabFlag(args),
          ...(args.dialogId !== undefined ? ['--dialog-id', args.dialogId] : []),
          ...(args.text !== undefined ? ['--text', args.text] : []),
        ], exec, session, action);
        return { session, ...reply };
      },
      render: (_args, value) => [{ type: 'text', text: renderDialog(action, value) }],
      presentCall: (args) => ({ card: 'terminal', title: `${action} · ${args.session ?? 'sesión actual'}`, description: verb === 'status' ? 'Diálogos nativos de la página' : `${verb === 'accept' ? 'Aceptar' : 'Cancelar'} el próximo diálogo de la página` }),
    };
  }
  const next = withActions(def, table);
  return {
    ...next,
    description: `${def.description} dialog-status lists the open and recent native dialogs (alert, confirm, prompt). Without a decision, alerts are accepted and confirm/prompt are dismissed automatically; to answer one, call dialog-accept (text for a prompt) or dialog-dismiss BEFORE the action that opens it, then repeat that action.`,
    parameters: addParameters(next.parameters, DIALOG_PARAMS),
  };
}

async function attachFullPage(getService, exec, shot, data) {
  if (!data || !getService) return undefined;
  try {
    const attachments = getService('attachments');
    const limits = attachments?.imageLimits;
    if (!limits?.mediaTypes.includes('image/png') || data.length > Math.min(limits.maxImageBytes, limits.maxMessageImageBytes)) return undefined;
    const agent = exec?.agent;
    const config = agent?.session?.requestHeader?.()?.config;
    const provider = config?.provider ?? agent?.options?.provider;
    const model = config?.model ?? agent?.options?.model;
    if (!provider || !model || exec?.signal?.aborted) return undefined;
    const info = await getService('llm')?.resolveModelInfo(provider, model, exec?.signal);
    if (!info?.inputModalities?.includes('image') || exec?.signal?.aborted) return undefined;
    const ref = await attachments.saveImage({ data, mediaType: 'image/png', name: `captura-completa-${shot.session}.png` });
    return { type: 'image', attachment: { attachmentId: String(ref.attachmentId), mediaType: ref.mediaType,
      bytes: ref.bytes, width: ref.width, height: ref.height, ...(ref.name ? { name: ref.name } : {}) } };
  } catch { return undefined; }
}

function extendInspectExtras(def, { runner, tool, getService }) {
  const extracting = withAction(def, 'extract', {
    async execute(args, exec) {
      const spec = extractSpec(args);
      const frame = frameFlag(args);
      const { session } = await resolveSession(tool, args, exec);
      const reply = await runCommand(runner, ['extract', '--session', session, ...tabFlag(args), ...frame, ...extractFlags(spec)], exec, session, 'extract');
      return { session, tabId: reply.tab_id, ...reply };
    },
    render: (_args, value) => [{ type: 'text', text: renderExtract(value) }],
    presentCall: (args) => ({ card: 'terminal', title: `extract ${args.extractKind ?? 'discover'}${args.selector ? ` ${args.selector}` : args.ref ? ` ${args.ref}` : ''}`, description: 'Datos cargados en el documento' }),
  });
  return {
    ...extracting,
    description: `${def.description} extract reads loaded tables and lists as rows: start with extractKind "discover", then "table" or "list" with the returned selector; "links" lists distinct links, "forms" lists visible forms without values, and "meta" reads document metadata, headings, image issues and overflow. It does not scroll or paginate.`,
    parameters: addParameters(extracting.parameters, EXTRACT_PARAMS),
    output: {
      ...extracting.output,
      render(args, value) {
        const blocks = extracting.output.render(args, value);
        if (args?.action !== 'screenshot') return blocks;
        return value.fullPageImage ? [...blocks, value.fullPageImage] : withThumbnailNote(blocks, value);
      },
    },
    async execute(args, exec) {
      const value = await extracting.execute(args, exec);
      if (args?.action !== 'screenshot' || !value || typeof value !== 'object') return value;
      const thumb = args.fullPage && value.thumbnail_id
        ? { id: value.thumbnail_id, mediaType: 'image/png', width: value.width, height: value.height }
        : runner?.native?.thumbnailFor?.(value.path);
      if (!thumb) return value;
      const fullPageImage = args.fullPage ? await attachFullPage(getService, exec, value, runner?.native?.thumbnail?.(thumb.id)?.data) : undefined;
      return {
        ...value,
        ...(fullPageImage ? { fullPageImage } : {}),
        thumbnail: {
          url: `${THUMBNAIL_PATH}?id=${thumb.id}`,
          mediaType: thumb.mediaType,
          width: thumb.width,
          height: thumb.height,
          alt: `Captura del navegador interno (${thumb.width}×${thumb.height} px)`,
        },
      };
    },
  };
}

/** Marca que la tarjeta del chat busca en el texto de una captura (contrato con la interfaz). */
export const THUMBNAIL_NOTE = 'miniatura para la persona: ';
export const THUMBNAIL_RE = /\/api\/dsh-browser\/thumbnail\?id=([0-9a-f]{32})/u;

/**
 * El chat solo recibe los bloques que ve el modelo. Con un modelo que acepta imágenes la captura ya va como
 * bloque `image`; sin eso, la tarjeta necesita la dirección de la miniatura en el texto (una línea corta).
 */
export function withThumbnailNote(blocks, value) {
  if (!Array.isArray(blocks) || !value?.thumbnail?.url || blocks.some((block) => block?.type === 'image')) return blocks;
  const index = blocks.findIndex((block) => block?.type === 'text');
  const line = `\n(${THUMBNAIL_NOTE}${value.thumbnail.url})`;
  if (index < 0) return [...blocks, { type: 'text', text: line.trim() }];
  return blocks.map((block, i) => (i === index ? { ...block, text: `${block.text}${line}` } : block));
}

/** Agrega diálogos y extract al registro de bsk_assist y bsk_inspect; el resto pasa igual. */
export function extendToolExtras(def, deps) {
  if (typeof def?.execute !== 'function') return def;
  if (def.name === TOOL.assist) {
    const assist = extendAssistDialogs(def, deps);
    return {
      ...assist,
      async execute(args, exec) {
        if (args?.action !== 'request-help') return assist.execute(args, exec);
        let reply;
        const value = await helpExecution.run((result) => { reply = result; }, () => assist.execute(args, exec));
        if (!reply || !Object.hasOwn(reply, 'active_tab_id')) return value;
        const { final_url, final_title, active_tab_id, tab_changed, user_note } = reply;
        return { ...value, final_url, final_title, active_tab_id, tab_changed, ...(user_note ? { user_note } : {}) };
      },
      output: { ...assist.output, render(args, value) {
        if (args?.action !== 'request-help' || !Object.hasOwn(value ?? {}, 'active_tab_id')) return assist.output.render(args, value);
        const state = value.tab_changed ? 'Cambió de pestaña' : 'Sigue en la misma pestaña';
        return [{ type: 'text', text: `${value.outcome === 'continued' ? 'La persona terminó el paso.' : 'La persona no pudo hacer el paso.'} ${state} (${value.active_tab_id ?? 'sin pestaña'}): ${value.final_title || 'sin título'}${value.final_url ? `, ${value.final_url}` : ''}.${value.user_note ? `\nNota de la persona: ${value.user_note}` : ''}\nVuelve a observar antes de usar refs.` }];
      } },
    };
  }
  if (def.name === TOOL.inspect) return extendInspectExtras(def, deps);
  return def;
}

/**
 * GET /api/dsh-browser/thumbnail?id=<id>: la imagen de una captura del agente. El id es aleatorio de 128 bits
 * y solo lo conoce quien vio el resultado de la herramienta; la ruta va detrás de la autorización de DSH.
 */
export function createThumbnailFetch(native) {
  return async (request) => {
    let id = '';
    try { id = new URL(request.url, 'http://localhost').searchParams.get('id') ?? ''; } catch { id = ''; }
    const thumb = /^[0-9a-f]{32}$/u.test(id) ? native?.thumbnail?.(id) : null;
    if (!thumb) return new Response('captura no disponible (vencida o borrada)', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    return new Response(thumb.data, {
      status: 200,
      headers: {
        'content-type': thumb.mediaType,
        'content-length': String(thumb.data.length),
        'cache-control': 'private, max-age=86400, immutable',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'",
      },
    });
  };
}
