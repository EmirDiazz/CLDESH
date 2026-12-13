// Lo que el plugin BrowserSkill no ofrece y Claude Code sí, sumado a sus herramientas sin tocarlo:
// - bsk_assist(emulate) + `colorScheme` y `reducedMotion`;
// - bsk_inspect(observe) + `query` (buscar en la página y quedarse con las refs que coinciden);
// - bsk_inspect(eval) + `expression` (evaluar JavaScript y devolver el valor acotado);
// - bsk_inspect(html) con selector CSS y console/network con `since: "now"`;
// - bsk_interact `upload` con el cerco de DSH (archivos de la carpeta del chat a un <input type="file">);
// - bsk_inspect `cookies` (sin valores) y `pdf` (a la carpeta del chat, con las reglas de `write`);
// - bsk_page `wait-for-text`.
// El plugin arma la línea del ejecutor solo con los parámetros que conoce, así que esto va aparte: por
// el mismo ejecutor serializado y con la sesión que resuelve el propio plugin (sus reglas de dueño).
import nodeFs from 'node:fs';
import path from 'node:path';
import { TOOL } from './tool-names.js';
import { COLOR_SCHEMES, REDUCED_MOTIONS } from './headless-runner.js';
import { checkKnownArgs } from './args.js';
import { decide } from '../../dsh-permission-rules/lib/index.js';
import { extendToolExtras } from './tool-extras.js';

const COLOR_SCHEME_PARAM = Object.freeze({  type: 'string',
  enum: [...COLOR_SCHEMES],
  description: 'For emulate: prefers-color-scheme for the tab (light or dark), to check a site\'s light/dark theme. Alone or with device/width/height; off clears it.',
});

const REDUCED_MOTION_PARAM = Object.freeze({
  type: 'string',
  enum: [...REDUCED_MOTIONS],
  description: 'For emulate: prefers-reduced-motion for the tab (reduce or no-preference). Alone or with the other emulate fields; off clears it.',
});

const EVAL_EXPRESSION_PARAM = Object.freeze({
  type: 'string',
  description: 'JavaScript to evaluate in the active page; the result comes back serialized and bounded.',
});
export const EVAL_MAX_CHARS = Object.freeze({ default: 4000, max: 100000 });
const EVAL_MAX_CHARS_PARAM = Object.freeze({
  type: 'integer',
  description: `Maximum characters of the serialized result, 1..${EVAL_MAX_CHARS.max} (default ${EVAL_MAX_CHARS.default}).`,
});

/** `maxChars` de eval: entero en rango o error; sin valor, el predeterminado. */
export function evalMaxChars(value) {
  if (value === undefined) return EVAL_MAX_CHARS.default;
  if (!Number.isInteger(value) || value < 1 || value > EVAL_MAX_CHARS.max) throw new Error(`maxChars must be an integer from 1 to ${EVAL_MAX_CHARS.max}`);
  return value;
}

/** console/network con `since: "now"`: el cursor y, si ya llegó algo, una línea por entrada. */
export function renderSinceNow(value) {
  const entries = Array.isArray(value?.entries) ? value.entries : [];
  const head = `[session ${value?.session}] ${entries.length} entrada(s) desde ahora; next_since=${value?.nextSince}${value?.truncated ? ' (recortado)' : ''}`;
  if (!entries.length) return `${head}\nPasa next_since en la próxima llamada para ver solo lo nuevo.`;
  const line = (entry) => {
    if (typeof entry?.text === 'string') return `${entry.level ?? entry.type ?? 'log'}: ${entry.text}`;
    if (typeof entry?.url === 'string') return `${entry.method ?? 'GET'} ${entry.status ?? '…'} ${entry.url}`;
    return JSON.stringify(entry);
  };
  return `${head}\n${entries.map(line).join('\n')}`;
}

/** `animations` y `atMs` de screenshot: el valor desconocido se rechaza en vez de sacar una captura sin congelar. */
export function checkScreenshotTiming(args) {
  if (args?.animations !== undefined && !['allow', 'disabled'].includes(args.animations)) throw new Error('animations must be "allow" or "disabled"');
  if (args?.atMs !== undefined && (!Number.isFinite(args.atMs) || args.atMs < 0)) throw new Error('atMs must be a number of milliseconds, 0 or more');
}
const SELECTOR_PARAM = Object.freeze({
  type: 'string',
  description: 'CSS selector for html, alternative to an @eN ref.',
});
const SINCE_PARAM = Object.freeze({
  // El registro de carencias tenía dos fallos «since must be an integer»: alguien pasó el cursor de
  // `observe` (formato «13e45b48:1978»), que no sirve acá. El texto del error lo pone el esquema del
  // host y no se puede cambiar desde el paquete; esta descripción lo evita antes de la llamada.
  description: 'Cursor: un número de secuencia o "now" para saltar todo lo emitido antes de esta llamada. El cursor que devuelve observe (formato «x:y») no sirve como since.',
});
const SCREENSHOT_ANIMATIONS_PARAM = Object.freeze({
  type: 'string',
  enum: ['allow', 'disabled'],
  description: 'For screenshot: disabled pauses CSS and Web animations before the capture and resumes them after, so the image is stable.',
});
const SCREENSHOT_AT_MS_PARAM = Object.freeze({
  type: 'number',
  description: 'For screenshot: capture at this millisecond of the animations (pauses them at that instant instead of the final frame).',
});
const QUERY_PARAM = Object.freeze({
  type: 'string',
  description: 'For observe: only the lines (controls with their @eN refs, and page text) that contain this text, case- and accent-insensitive. Like find-in-page; refs stay valid for click/fill.',
});

const FILES_PARAM = Object.freeze({
  type: 'array',
  items: { type: 'string' },
  description: 'For upload: 1-10 files from the chat folder (relative paths) to put in the <input type="file"> given as target. /deny read rules apply; secrets (.env, keys) are refused.',
});

export const UPLOAD_LIMITS = Object.freeze({ files: 10, bytes: 50 * 1024 * 1024 });
/** Nombres que nunca se suben a una página: variables de entorno, claves y credenciales. */
const SECRET_NAME = /^(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|kdbx)|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|\.?credentials(?:\..*)?|\.npmrc|\.netrc|\.pgpass)$/iu;

/**
 * Rutas pedidas → absolutas, dentro de la carpeta del chat (también después de seguir enlaces), archivos
 * comunes y no muy grandes, sin nombres de secretos y permitidas por las reglas de `read`.
 */
export function checkUploads(files, exec, { readRules, fs = nodeFs } = {}) {
  if (!Array.isArray(files) || files.length === 0 || files.some((file) => typeof file !== 'string' || file.trim() === '')) throw new Error('upload requires files: a non-empty list of paths');
  if (files.length > UPLOAD_LIMITS.files) throw new Error(`upload takes at most ${UPLOAD_LIMITS.files} files`);
  const cwd = exec?.agent?.session?.header?.cwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('this chat has no folder, so there is nothing to upload from');
  const root = fs.realpathSync(cwd);
  const inside = (value) => { const rel = path.relative(root, value); return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel); };
  let rules;
  try { rules = readRules?.(); } catch (error) { throw new Error(`permission rules unavailable, upload refused: ${error?.message ?? error}`, { cause: error }); }
  return files.map((file) => {
    const resolved = path.resolve(cwd, file);
    if (!inside(path.resolve(root, path.relative(cwd, resolved)))) throw new Error(`${file} is outside the chat folder`);
    if (SECRET_NAME.test(path.basename(resolved))) throw new Error(`${file} looks like a secret (keys, .env, credentials): not uploading it`);
    const stat = fs.statSync(resolved, { throwIfNoEntry: false });
    if (!stat?.isFile()) throw new Error(`${file} is not a file`);
    if (stat.size > UPLOAD_LIMITS.bytes) throw new Error(`${file} is larger than ${UPLOAD_LIMITS.bytes / 1024 / 1024} MB`);
    const real = fs.realpathSync(resolved);
    if (!inside(real)) throw new Error(`${file} points outside the chat folder`);
    if (SECRET_NAME.test(path.basename(real))) throw new Error(`${file} looks like a secret (keys, .env, credentials): not uploading it`);
    if (rules) {
      const decision = decide(rules, { name: 'read', arguments: { file_path: path.relative(root, real) }, agent: exec.agent });
      if (decision?.kind === 'deny' || decision?.kind === 'ask') throw new Error(`${file}: ${decision.reason} (upload needs read permission)`);
    }
    return real;
  });
}

function abortError() {
  const error = new Error('tool call aborted');
  error.name = 'AbortError';
  return error;
}

/** Respuesta del ejecutor (`{ code, stdout, … }`) → objeto, o el error que informó. */
function parseReply(result, label) {
  if (result?.aborted) throw abortError();
  if (result?.timedOut) throw new Error(`${label}: se agotó el tiempo`);
  let body;
  try { body = JSON.parse(String(result?.stdout ?? '').trim() || 'null'); } catch { body = null; }
  if (result?.code !== 0) throw new Error(`${label}: ${body?.message ?? (String(result?.stderr ?? '').trim() || 'falló')}`);
  return body ?? {};
}

/**
 * Sesión y pestaña activa como las resuelve el plugin (con una lista sin efectos de bsk_tabs): así
 * valen sus reglas de dueño y la «sesión actual» cuando el modelo no pasa `session`.
 */
async function resolveSession(tool, args, exec) {
  const tabs = tool(TOOL.tabs);
  if (!tabs) throw new Error(`${TOOL.tabs} is not available`);
  const listed = await tabs.execute({ action: 'list', scope: 'agent', ...(args.session !== undefined ? { session: args.session } : {}) }, exec);
  // Sin sesión activa no se devuelve tabId: 0 en silencio: el runner recrea una pestaña en blanco y el
  // fallo siguiente parece «sin sesión» o «elemento no encontrado».
  if (!listed?.session) throw new Error('No hay una sesión de navegador activa en este chat: crea una con bsk_session({ action: "start", url }) y verificá con bsk_session({ action: "list" }) antes de inspeccionar o interactuar.');
  const active = (listed?.tabs ?? []).find((tab) => tab.active) ?? listed?.tabs?.[0];
  return { session: listed.session, tabId: active?.tabId ?? 0 };
}

async function runCommand(runner, args, exec, session, label) {
  if (exec?.signal?.aborted) throw abortError();
  return parseReply(await runner.run(args, { signal: exec?.signal, tag: session }), label);
}

const tabFlag = (args) => (args.tabId !== undefined ? ['--tab-id', String(args.tabId)] : []);
function frameFlag({ frame }) {
  if (frame === undefined) return [];
  if (!(Number.isSafeInteger(frame) && frame >= 0) && !(typeof frame === 'string' && frame.trim() && frame.length <= 200 && frame !== '--')) {
    throw new Error('frame necesita un índice no negativo, nombre o frameId de inspect frames');
  }
  return ['--frame', String(frame)];
}

// BrowserSkill exposes JSON Schema; older tool doubles used the host's flat parameter map.
// Keep the existing shape so added fields reach the real model-facing properties as well.
const parameterFields = (parameters) => parameters?.properties ?? parameters ?? {};
function addParameters(parameters, added) {
  return parameters?.properties
    ? { ...parameters, properties: { ...parameters.properties, ...added } }
    : { ...parameters, ...added };
}

/**
 * Acciones propias sobre una herramienta combinada del plugin (cuyo despacho no las conoce), en UNA tabla
 * `{ acción: handler }`. Antes eran seis envoltorios encadenados más un despacho a mano con un `if` por acción:
 * cada acción nueva tocaba dos lugares. `handler`: `{ execute, render?, presentCall?, presentResult?, when? }`.
 * `when(args)` dice si la llamada es propia (por defecto, toda llamada con esa acción); si no, va entera al
 * plugin (ejecución, texto y tarjeta). Sin `render`/`presentCall`/`presentResult`, se usan los del plugin.
 * `listed: false` marca un caso nuevo de una acción que el plugin ya tiene (no se repite en el enum).
 */
function withActions(def, table) {
  // `listed: false`: la acción ya es del plugin (se le agrega un caso) y no se suma al enum.
  const names = Object.keys(table).filter((name) => table[name].listed !== false);
  const handlerFor = (args) => {
    const handler = typeof args?.action === 'string' && Object.hasOwn(table, args.action) ? table[args.action] : undefined;
    return handler && (handler.when ? handler.when(args) : true) ? handler : undefined;
  };
  const action = parameterFields(def.parameters).action ?? { type: 'string' };
  return {
    ...def,
    parameters: addParameters(def.parameters, { action: { ...action, enum: [...new Set([...(action.enum ?? []), ...names])] } }),
    isConcurrencySafe: (args) => (handlerFor(args) ? false : def.isConcurrencySafe?.(args) ?? false),
    async execute(args, exec) {
      const handler = handlerFor(args);
      return handler ? handler.execute(args, exec) : def.execute(args, exec);
    },
    output: {
      ...def.output,
      render(args, value) {
        const handler = handlerFor(args);
        return handler?.render ? handler.render(args, value) : def.output.render(args, value);
      },
    },
    presentCall(args) {
      const handler = handlerFor(args);
      return handler?.presentCall ? handler.presentCall(args) : def.presentCall?.(args);
    },
    presentResult(args, result) {
      const handler = handlerFor(args);
      return handler?.presentResult ? handler.presentResult(args, result) : def.presentResult?.(args, result);
    },
  };
}

/** Una sola acción propia (atajo de `withActions`). */
function withAction(def, name, handler) {
  return withActions(def, { [name]: handler });
}

/**
 * Ruta de salida (PDF) pedida → absoluta dentro de la carpeta del chat, con la extensión pedida, sin nombre de
 * secreto, sin pisar un archivo salvo `overwrite`, y permitida por las reglas de `write`.
 */
export function checkOutputPath(file, exec, { readRules, fs = nodeFs, extension = '.pdf', overwrite = false } = {}) {
  if (typeof file !== 'string' || file.trim() === '') throw new Error(`output must be a path ending in ${extension}`);
  if (path.extname(file).toLowerCase() !== extension) throw new Error(`output must end in ${extension}`);
  const cwd = exec?.agent?.session?.header?.cwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('this chat has no folder, so there is nowhere to save the file');
  const root = fs.realpathSync(cwd);
  const inside = (value) => { const rel = path.relative(root, value); return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel); };
  const resolved = path.resolve(root, path.relative(cwd, path.resolve(cwd, file)));
  if (!inside(resolved)) throw new Error(`${file} is outside the chat folder`);
  if (SECRET_NAME.test(path.basename(resolved))) throw new Error(`${file} looks like a secret file name`);
  // La carpeta más cercana que exista no puede salir de la del chat por un enlace.
  let parent = path.dirname(resolved);
  while (!fs.existsSync(parent) && parent !== root) parent = path.dirname(parent);
  const realParent = fs.realpathSync(parent);
  if (realParent !== root && !inside(realParent)) throw new Error(`${file} points outside the chat folder`);
  const stat = fs.lstatSync(resolved, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error(`${file} is a link; pick another name`);
  if (stat && !stat.isFile()) throw new Error(`${file} exists and is not a file`);
  if (stat && !overwrite) throw new Error(`${file} already exists; pass overwrite: true to replace it`);
  let rules;
  try { rules = readRules?.(); } catch (error) { throw new Error(`permission rules unavailable, not writing: ${error?.message ?? error}`, { cause: error }); }
  if (rules) {
    const decision = decide(rules, { name: 'write', arguments: { file_path: path.relative(root, resolved) }, agent: exec.agent });
    if (decision?.kind === 'deny' || decision?.kind === 'ask') throw new Error(`${file}: ${decision.reason} (saving needs write permission)`);
  }
  return { absolute: resolved, relative: path.relative(root, resolved) };
}

/** bsk_assist: `colorScheme` y `reducedMotion` en emulate. */
export function extendAssist(def, { runner, tool }) {
  if (def?.name !== TOOL.assist || typeof def.execute !== 'function') return def;
  const wants = (args) => args?.action === 'emulate' && (args.colorScheme !== undefined || args.reducedMotion !== undefined);
  return {
    ...def,
    description: `${def.description} emulate also takes colorScheme (light/dark) and reducedMotion (reduce/no-preference) to test a site's theme and motion preferences.`,
    parameters: addParameters(def.parameters, { colorScheme: COLOR_SCHEME_PARAM, reducedMotion: REDUCED_MOTION_PARAM }),
    async execute(args, exec) {
      if (!wants(args)) return def.execute(args, exec);
      const { colorScheme, reducedMotion, ...rest } = args;
      if (colorScheme !== undefined && !COLOR_SCHEMES.includes(colorScheme)) throw new Error(`colorScheme must be ${COLOR_SCHEMES.join(' or ')}`);
      if (reducedMotion !== undefined && !REDUCED_MOTIONS.includes(reducedMotion)) throw new Error(`reducedMotion must be ${REDUCED_MOTIONS.join(' or ')}`);
      if (rest.off === true) throw new Error('off is mutually exclusive with colorScheme and reducedMotion (off already clears them)');
      const sized = rest.device !== undefined || rest.width !== undefined || rest.height !== undefined || rest.mobile !== undefined;
      const value = sized
        ? await def.execute(rest, exec)
        : { ...(await resolveSession(tool, rest, exec)), cleared: false };
      const flags = [];
      if (colorScheme !== undefined) flags.push('--color-scheme', colorScheme);
      if (reducedMotion !== undefined) flags.push('--reduced-motion', reducedMotion);
      const reply = await runCommand(runner, ['emulate', '--session', value.session, ...tabFlag(rest), ...flags], exec, value.session, 'emulate');
      return {
        ...value,
        tabId: reply.tab_id ?? value.tabId,
        ...(colorScheme !== undefined ? { colorScheme } : {}),
        ...(reducedMotion !== undefined ? { reducedMotion } : {}),
      };
    },
    output: {
      ...def.output,
      render(args, value) {
        const blocks = def.output.render(args, value);
        if (!wants(args) || !Array.isArray(blocks)) return blocks;
        const notes = [];
        if (value?.colorScheme) notes.push(`prefers-color-scheme: ${value.colorScheme}`);
        if (value?.reducedMotion) notes.push(`prefers-reduced-motion: ${value.reducedMotion}`);
        if (!notes.length) return blocks;
        const suffix = notes.join(' · ');
        const index = blocks.findIndex((block) => block?.type === 'text');
        if (index < 0) return [...blocks, { type: 'text', text: suffix }];
        return blocks.map((block, i) => (i === index ? { ...block, text: `${block.text} (${suffix})` } : block));
      },
    },
    presentCall(args) {
      const card = def.presentCall?.(args);
      if (!wants(args) || !card || typeof card.title !== 'string') return card;
      const extra = [args.colorScheme ? `--color-scheme ${args.colorScheme}` : '', args.reducedMotion ? `--reduced-motion ${args.reducedMotion}` : ''].filter(Boolean).join(' ');
      return { ...card, title: `${card.title} ${extra}`.trim() };
    },
  };
}

const PDF_PAPERS = Object.freeze(['a4', 'letter', 'legal']);
const PDF_PARAMS = Object.freeze({
  output: Object.freeze({ type: 'string', description: 'pdf: path inside the chat folder, ending in .pdf. /deny write rules apply.' }),
  overwrite: Object.freeze({ type: 'boolean', description: 'pdf: replace output if it already exists (default false).' }),
  paper: Object.freeze({ type: 'string', enum: PDF_PAPERS, description: 'pdf: paper size (default a4).' }),
  landscape: Object.freeze({ type: 'boolean', description: 'pdf: landscape orientation.' }),
  printBackground: Object.freeze({ type: 'boolean', description: 'pdf: include background colors and images (default true).' }),
  scale: Object.freeze({ type: 'number', description: 'pdf: 0.1..2 (default 1).' }),
  pageRanges: Object.freeze({ type: 'string', description: 'pdf: pages to keep, like "1-3,5".' }),
});
const WAIT_TEXT_PARAMS = Object.freeze({
  text: Object.freeze({ type: 'string', description: 'wait-for-text: visible text to wait for (case- and accent-insensitive), at most 500 characters.' }),
  gone: Object.freeze({ type: 'boolean', description: 'wait-for-text: wait until the text is no longer on the page.' }),
});

/** Selector CSS pedido para html (en `selector`, o en `ref` cuando no es una ref @eN), o undefined. */
const htmlSelector = (args) => (typeof args?.selector === 'string'
  ? args.selector
  : (typeof args?.ref === 'string' && !args.ref.startsWith('@') ? args.ref : undefined));

/** Texto para el modelo de `cookies` (sin valores). */
export function renderCookies(value) {
  const list = Array.isArray(value?.cookies) ? value.cookies : [];
  const head = `[session ${value?.session}] ${value?.total ?? list.length} cookie(s) de ${value?.url ?? 'la página'} (valores ocultos; solo su largo)${value?.truncated ? `; se muestran ${list.length}` : ''}`;
  if (!list.length) return `${head}\nNinguna cookie para esta dirección.`;
  const flags = (c) => [c.http_only ? 'HttpOnly' : '', c.secure ? 'Secure' : '', `SameSite=${c.same_site}`].filter(Boolean).join(' ');
  return `${head}\n${list.map((c) => `- ${c.name} · ${c.domain}${c.path} · ${flags(c)} · ${c.session ? 'de sesión' : `vence ${c.expires}`} · ${c.value}`).join('\n')}`;
}

/** bsk_inspect: acciones propias en una tabla (security, permissions, eval, html con selector, since "now", observe con query, screenshot congelado, cookies y pdf). */
export function extendInspect(def, { runner, tool, readRules, fs = nodeFs }) {
  if (def?.name !== TOOL.inspect || typeof def.execute !== 'function') return def;
  const plugin = {
    render: (args, value) => def.output.render(args, value),
    presentCall: (args) => def.presentCall?.(args),
    presentResult: (args, result) => def.presentResult?.(args, result),
  };
  const sinceNow = (args) => args?.since === 'now';
  const invalidSince = (args) => args?.since !== undefined && args?.since !== 'now' && !Number.isInteger(args?.since);
  const streamingSince = {
    when: (args) => sinceNow(args) || invalidSince(args),
    async execute(args, exec) {
      if (invalidSince(args)) throw new Error('since tiene que ser un entero (secuencia de next_since) o "now"; el cursor de observe ("x:y") no sirve acá. Pasa next_since de la llamada anterior o desde "now".');
      checkKnownArgs(args, ['action', 'session', 'tabId', 'since', 'limit', 'maxTextChars', 'includeStack'], args.action);
      const { session } = await resolveSession(tool, args, exec);
      const reply = await runCommand(runner, [
        args.action, '--session', session, ...tabFlag(args), '--since', 'now',
        ...(args.limit !== undefined ? ['--limit', String(args.limit)] : []),
        ...(args.maxTextChars !== undefined ? ['--max-text-chars', String(args.maxTextChars)] : []),
        ...(args.includeStack === true ? ['--include-stack'] : []),
      ], exec, session, args.action);
      return { session, tabId: reply.tab_id, entries: reply.entries ?? [], nextSince: reply.next_since ?? 0, truncated: reply.truncated === true };
    },
    // Antes solo decía cuántas entradas había: si llegaba alguna, el modelo no la veía nunca.
    render: (_args, value) => [{ type: 'text', text: renderSinceNow(value) }],
    presentCall: (args) => ({ card: 'terminal', title: `${args.action} · desde ahora`, description: 'Solo lo emitido después de esta llamada' }),
  };
  const freeze = (at) => `(() => { const list = document.getAnimations(); for (const a of list) { try { a.pause(); a.currentTime = ${at}; } catch {} } return list.length; })()`;
  const thaw = '(() => { for (const a of document.getAnimations()) { try { a.play(); } catch {} } })()';
  const diagnostics = Object.fromEntries(['frames', 'storage', 'element'].map((action) => [action, {
    async execute(args, exec) {
      checkKnownArgs(args, ['action', 'session', 'tabId', ...(action === 'element' ? ['target'] : [])], action);
      if (action === 'element' && (typeof args.target !== 'string' || args.target.trim() === '' || args.target.length > 2000)) {
        throw new Error('element necesita target: @eN o selector CSS de hasta 2000 caracteres');
      }
      const { session } = await resolveSession(tool, args, exec);
      const reply = await runCommand(runner, [action, '--session', session, ...tabFlag(args), ...(action === 'element' ? ['--target', args.target] : [])], exec, session, action);
      return { session, ...reply };
    },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  }]));
  const table = {
    security: {
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        if (typeof runner?.native?.security !== 'function') throw new Error('Certificate diagnostics require the internal CLDESH browser');
        // Resolve via the plugin first: an arbitrary session id must still respect chat ownership.
        const { session } = await resolveSession(tool, args, exec);
        return { session, security: await runner.native.security(session, args.tabId) };
      },
      render: (_args, value) => [{ type: 'text', text: `[session ${value.session}] ${JSON.stringify(value.security)}\nCertificate validation is enabled. Google may separately block automated sign-in; use ${TOOL.session}(start, target=user, url=...) only when the person requests their personal browser.` }],
      presentCall: (args) => ({ card: 'terminal', title: `Seguridad de la conexión · ${args.session ?? 'sesión actual'}`, description: 'Certificado y estado verificados por el navegador de CLDESH' }),
    },
    permissions: {
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        if (typeof runner?.native?.permissions !== 'function') throw new Error('Permission diagnostics require the internal CLDESH browser');
        const { session } = await resolveSession(tool, args, exec);
        return { session, permissions: await runner.native.permissions(session, args.tabId) };
      },
      render: (_args, value) => [{ type: 'text', text: `[session ${value.session}] ${JSON.stringify(value.permissions)}\nRead-only status query; this does not request or grant permissions.` }],
      presentCall: (args) => ({ card: 'terminal', title: `Permisos del documento · ${args.session ?? 'sesión actual'}`, description: 'Estados consultados en la página activa del navegador de CLDESH' }),
    },
    eval: {
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        if (typeof args.expression !== 'string' || args.expression.trim() === '') throw new Error('eval necesita expression (JavaScript para ejecutar en la página)');
        checkKnownArgs(args, ['action', 'session', 'tabId', 'expression', 'maxChars', 'timeoutMs', 'frame'], 'eval');
        const frame = frameFlag(args);
        if (args.timeoutMs !== undefined && (!Number.isInteger(args.timeoutMs) || args.timeoutMs < 1000 || args.timeoutMs > 120000)) throw new Error('timeoutMs tiene que ser un entero de 1000 a 120000');
        // Las acciones propias no pasan por la validación de esquema del plugin: un maxChars de 0, negativo o
        // en texto caía en silencio a 4000, y uno enorme volcaba la página entera al contexto.
        const max = evalMaxChars(args.maxChars);
        const { session } = await resolveSession(tool, args, exec);
        const reply = await runCommand(runner, ['evaluate', '--session', session, ...tabFlag(args), ...frame, ...(args.timeoutMs !== undefined ? ['--timeout', `${args.timeoutMs}ms`] : []), ...(args.expression.startsWith('-') ? ['--'] : []), args.expression], exec, session, 'evaluate');
        // El runner marca `ok: false` cuando la expresión lanzó en la página: sin esto el modelo recibía
        // «null» y creía que la expresión había devuelto null.
        if (reply.ok === false) {
          const why = typeof reply.error === 'string' && reply.error.trim() !== '' ? reply.error.trim() : 'la página no dio un motivo';
          throw new Error(`eval falló en la página: ${why}. Revisa la expresión: si tiene un error de sintaxis, corrígelo; si el elemento no existe, observa de nuevo con bsk_inspect({ action: "observe" }) y usa una ref @eN fresca.`);
        }
        const raw = typeof reply.value === 'string' ? reply.value : JSON.stringify(reply.value ?? null);
        const text = raw ?? 'null';
        const truncated = text.length > max;
        return {
          session,
          tabId: reply.tab_id,
          ok: true,
          value: truncated ? text.slice(0, max) : text,
          truncated,
          chars: text.length,
        };
      },
      render: (_args, value) => [{
        type: 'text',
        text: `[session ${value.session}] ${value.value}${value.truncated ? `\n(recortado: ${value.chars} caracteres; sube maxChars o devuelve menos)` : ''}`,
      }],
      presentCall: (args) => ({
        card: 'terminal',
        title: `eval · ${String(args.expression ?? '').slice(0, 80)}`,
        description: 'JavaScript ejecutado en la página activa',
      }),
    },
    // Un @eN o el documento completo siguen siendo del plugin.
    html: {
      when: (args) => htmlSelector(args) !== undefined,
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        const asSelector = htmlSelector(args);
        if (asSelector.trim() === '') throw new Error('ref must be a CSS selector or an @eN ref');
        checkKnownArgs(args, ['action', 'session', 'tabId', 'ref', 'selector', 'maxBytes'], 'html');
        const { session } = await resolveSession(tool, args, exec);
        const reply = await runCommand(runner, [
          'get-html', '--session', session, ...tabFlag(args), '--selector', asSelector,
          ...(args.maxBytes !== undefined ? ['--max-bytes', String(args.maxBytes)] : []),
        ], exec, session, 'get-html --selector');
        if (reply.html === '') throw new Error(`no element matches selector ${JSON.stringify(asSelector)}`);
        return {
          session,
          tabId: reply.tab_id,
          html: reply.html ?? '',
          truncated: reply.truncated ?? false,
          byteSize: reply.byte_size ?? 0,
          selector: asSelector,
        };
      },
      render: (_args, value) => [{ type: 'text', text: value.html }],
      presentCall: (args) => ({ card: 'terminal', title: `html · ${args.selector ?? args.ref}`, description: 'HTML del elemento seleccionado' }),
    },
    // Antes `network` con since "now" se iba al plugin: solo `console` estaba en el despacho propio.
    console: streamingSince,
    network: { ...streamingSince, listed: false },
    observe: {
      listed: false,
      when: (args) => args?.query !== undefined || args?.frame !== undefined,
      async execute(args, exec) {
        checkKnownArgs(args, ['action', 'session', 'tabId', 'frame', 'query', 'cursor', 'maxTokens'], 'observe');
        if (args.query !== undefined && typeof args.query !== 'string') throw new Error('query must be text to find on the page');
        if (args.query?.trim() === '') throw new Error('query must be a non-empty string');
        if (args.cursor !== undefined) throw new Error('query or frame starts a new observation; continue it with cursor alone');
        const frame = frameFlag(args);
        const { session, tabId } = await resolveSession(tool, args, exec);
        const reply = await runCommand(runner, [
          'observe', '--session', session, ...tabFlag(args), ...frame,
          ...(args.query !== undefined ? ['--query', args.query] : []),
          ...(args.maxTokens !== undefined ? ['--max-tokens', String(args.maxTokens)] : []),
        ], exec, session, 'observe --query');
        return {
          session,
          tabId: reply.tab_id ?? tabId,
          text: reply.text ?? '',
          refCount: reply.ref_count ?? 0,
          truncated: reply.truncated ?? false,
          ...(reply.next_cursor ? { nextCursor: reply.next_cursor } : {}),
        };
      },
      render: plugin.render,
      presentCall(args) {
        const card = def.presentCall?.(args);
        if (typeof args.query !== 'string' || !card || typeof card.title !== 'string') return card;
        return { ...card, title: `${card.title} --query ${JSON.stringify(args.query)}`, description: 'Find in page' };
      },
      presentResult: plugin.presentResult,
    },
    // `animations`/`atMs`: se validan siempre; congelar solo con disabled o un instante pedido.
    screenshot: {
      listed: false,
      when: (args) => args?.animations !== undefined || args?.atMs !== undefined || args?.fullPage !== undefined,
      async execute(args, exec) {
        checkScreenshotTiming(args);
        if (args.fullPage !== undefined && typeof args.fullPage !== 'boolean') throw new Error('fullPage debe ser true o false');
        if (args.fullPage) checkKnownArgs(args, ['action', 'session', 'tabId', 'fullPage', 'animations', 'atMs'], 'screenshot fullPage');
        const { fullPage, ...originalArgs } = args;
        const frozen = args.animations === 'disabled' || args.atMs !== undefined;
        if (!fullPage && !frozen) return def.execute(originalArgs, exec);
        const { session } = await resolveSession(tool, args, exec);
        const at = Number.isFinite(args.atMs) ? Math.max(0, Math.floor(args.atMs)) : 0;
        if (frozen) await runCommand(runner, ['evaluate', '--session', session, ...tabFlag(args), freeze(at)], exec, session, 'evaluate');
        try {
          if (fullPage) {
            const reply = await runCommand(runner, ['screenshot', '--session', session, ...tabFlag(args), '--full-page'], exec, session, 'screenshot');
            return { session, ...reply };
          }
          const { animations, atMs, ...rest } = originalArgs;
          return await def.execute(rest, exec);
        } finally {
          if (frozen) await runCommand(runner, ['evaluate', '--session', session, ...tabFlag(args), thaw], exec, session, 'evaluate').catch(() => {});
        }
      },
      ...plugin,
      render(args, value) {
        if (!args.fullPage) return plugin.render(args, value);
        return [{ type: 'text', text: `Captura de página completa: ${value.width} × ${value.height} px.${value.note ? ` ${value.note}` : ''}` }];
      },
    },
    cookies: {
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        checkKnownArgs(args, ['action', 'session', 'tabId', 'limit'], 'cookies');
        if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 200)) throw new Error('limit must be an integer from 1 to 200');
        const { session } = await resolveSession(tool, args, exec);
        const reply = await runCommand(runner, ['cookies', '--session', session, ...tabFlag(args), ...(args.limit !== undefined ? ['--limit', String(args.limit)] : [])], exec, session, 'cookies');
        return { session, tabId: reply.tab_id, url: reply.url, total: reply.total ?? 0, cookies: reply.cookies ?? [], truncated: reply.truncated === true };
      },
      render: (_args, value) => [{ type: 'text', text: renderCookies(value) }],
      presentCall: (args) => ({ card: 'terminal', title: `cookies · ${args.session ?? 'sesión actual'}`, description: 'Cookies de la página activa, sin sus valores' }),
    },
    pdf: {
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        checkKnownArgs(args, ['action', 'session', 'tabId', 'output', 'overwrite', 'paper', 'landscape', 'printBackground', 'scale', 'pageRanges'], 'pdf');
        if (args.overwrite !== undefined && typeof args.overwrite !== 'boolean') throw new Error('overwrite must be true or false');
        if (args.paper !== undefined && !PDF_PAPERS.includes(args.paper)) throw new Error(`paper must be ${PDF_PAPERS.join(', ')}`);
        if (args.scale !== undefined && (!Number.isFinite(args.scale) || args.scale < 0.1 || args.scale > 2)) throw new Error('scale must be a number from 0.1 to 2');
        const target = checkOutputPath(args.output, exec, { readRules, fs, extension: '.pdf', overwrite: args.overwrite === true });
        const { session } = await resolveSession(tool, args, exec);
        const reply = await runCommand(runner, [
          'pdf', '--session', session, ...tabFlag(args), '--out', target.absolute,
          ...(args.paper !== undefined ? ['--paper', args.paper] : []),
          ...(args.landscape === true ? ['--landscape'] : []),
          ...(args.printBackground === false ? ['--no-background'] : []),
          ...(args.scale !== undefined ? ['--scale', String(args.scale)] : []),
          ...(args.pageRanges !== undefined ? ['--page-ranges', String(args.pageRanges)] : []),
          ...(args.overwrite === true ? ['--overwrite'] : []),
        ], exec, session, 'pdf');
        return { session, tabId: reply.tab_id, url: reply.url, path: target.relative, byteSize: reply.byte_size ?? 0 };
      },
      render: (_args, value) => [{ type: 'text', text: `[session ${value.session}] PDF de ${value.url} guardado en ${value.path} (${Math.max(1, Math.round(value.byteSize / 1024))} KB).` }],
      presentCall: (args) => ({ card: 'terminal', title: `pdf · ${args.output ?? ''}`, description: 'Guardar la página como PDF en la carpeta del chat' }),
    },
  };
  const consoleLevels = ['error', 'warning', 'info', 'log', 'exception'];
  const debugConsole = {
    listed: false,
    when: (args) => args.debugAction === 'console' && (args.level !== undefined || args.text !== undefined),
    async execute(args, exec) {
      checkKnownArgs(args, ['action', 'debugAction', 'session', 'tabId', 'runId', 'level', 'text', 'since', 'limit'], 'debug console');
      if (args.level !== undefined && !consoleLevels.includes(args.level)) throw new Error('Nivel de consola inválido');
      if (args.text !== undefined && (typeof args.text !== 'string' || args.text.length > 500)) throw new Error('text debe tener hasta 500 caracteres');
      if (args.runId !== undefined && (typeof args.runId !== 'string' || !/^[a-f0-9]{8}$/u.test(args.runId))) throw new Error('runId debe venir de debug start');
      if (args.since !== undefined && (!Number.isSafeInteger(args.since) || args.since < 0)) throw new Error('since debe ser una secuencia no negativa');
      if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 100)) throw new Error('limit debe estar entre 1 y 100');
      const { session } = await resolveSession(tool, args, exec);
      const flags = [['runId', 'run-id'], ['level', 'level'], ['text', 'text'], ['since', 'since'], ['limit', 'limit']]
        .flatMap(([key, flag]) => args[key] === undefined ? [] : [`--${flag}`, String(args[key])]);
      return { session, ...await runCommand(runner, ['debug', 'console', '--session', session, ...tabFlag(args), ...flags], exec, session, 'debug console') };
    },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  };
  const extended = withActions(def, { ...table, ...diagnostics, debug: debugConsole });
  return {
    ...extended,
    description: `${def.description} eval takes expression and returns its serialized value (maxChars, default 4000). html accepts a CSS selector in ref (or selector) as well as an @eN ref. console and network accept since: "now" to skip everything emitted before the call. observe also takes query to keep only matching lines and refs (find in page). security reports the active document's actual TLS/certificate state. permissions reports read-only permission states for the active document; it never requests or grants access. cookies lists the active page's cookies (name, domain, flags, expiry) without their values. pdf saves the page as a PDF in the chat folder (output, required; paper, landscape, printBackground, scale, pageRanges, overwrite).`,
    parameters: addParameters(extended.parameters, { query: QUERY_PARAM, expression: EVAL_EXPRESSION_PARAM, maxChars: EVAL_MAX_CHARS_PARAM, selector: SELECTOR_PARAM, since: SINCE_PARAM, animations: SCREENSHOT_ANIMATIONS_PARAM, atMs: SCREENSHOT_AT_MS_PARAM,
      fullPage: { type: 'boolean', description: 'Solo screenshot: captura el documento desde arriba (sin ref); recorta a un máximo de 12 000 px de alto o 20 MB.' },
      frame: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }], description: 'Para observe, extract y eval: índice desde 0, nombre o frameId de frames; solo mismo origen. Para seguir la observación, usa solo cursor.' },
      target: { type: 'string', description: 'Para element: ref @eN reciente o selector CSS en el documento principal.' },
      level: { type: 'string', enum: consoleLevels, description: 'Filtro de nivel para debug console.' },
      text: { type: 'string', description: 'Subcadena sin distinción de mayúsculas para debug console (máx. 500 caracteres).' }, ...PDF_PARAMS }),
  };
}

/** bsk_page: `wait-for-text` (esperar a que un texto aparezca o desaparezca). */
export function extendPage(def, { runner, tool }) {
  if (def?.name !== TOOL.page || typeof def.execute !== 'function') return def;
  const extended = withActions(def, {
    'wait-for-text': {
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        if (typeof args.text !== 'string' || args.text.trim() === '') throw new Error('wait-for-text requires text');
        if (args.text.length > 500) throw new Error('text must be at most 500 characters');
        if (args.gone !== undefined && typeof args.gone !== 'boolean') throw new Error('gone must be true or false');
        if (args.timeoutMs !== undefined && (!Number.isInteger(args.timeoutMs) || args.timeoutMs < 1 || args.timeoutMs > 300000)) throw new Error('timeoutMs must be an integer from 1 to 300000');
        if (args.pollMs !== undefined && (!Number.isInteger(args.pollMs) || args.pollMs < 16 || args.pollMs > 2000)) throw new Error('pollMs must be an integer from 16 to 2000');
        const { session } = await resolveSession(tool, args, exec);
        const reply = await runCommand(runner, [
          'wait-for-text', '--session', session, ...tabFlag(args), '--text', args.text,
          ...(args.gone === true ? ['--gone'] : []),
          ...(args.timeoutMs !== undefined ? ['--timeout', `${args.timeoutMs}ms`] : []),
          ...(args.pollMs !== undefined ? ['--poll-ms', String(args.pollMs)] : []),
        ], exec, session, 'wait-for-text');
        return { session, tabId: reply.tab_id, text: reply.text, state: reply.state, satisfied: reply.satisfied === true, elapsedMs: reply.elapsed_ms ?? 0 };
      },
      render: (_args, value) => [{ type: 'text', text: `[session ${value.session}] ${JSON.stringify(value.text)} ${value.state === 'gone' ? 'ya no está' : 'está'} en la página: ${value.satisfied ? 'sí' : 'no (se agotó el tiempo)'} · ${value.elapsedMs} ms` }],
      presentCall: (args) => ({ card: 'terminal', title: `wait-for-text ${JSON.stringify(String(args.text ?? '').slice(0, 60))}${args.gone ? ' --gone' : ''}`, description: args.gone ? 'Esperar a que el texto desaparezca' : 'Esperar a que el texto aparezca' }),
    },
    'stop-loading': {
      async execute(args, exec) {
        if (exec?.signal?.aborted) throw abortError();
        checkKnownArgs(args, ['action', 'session', 'tabId'], 'stop-loading');
        if (args.tabId !== undefined && (!Number.isInteger(args.tabId) || args.tabId < 0)) throw new Error('tabId must be a non-negative integer');
        if (typeof runner?.native?.stopLoading !== 'function') throw new Error('this browser cannot stop a page load');
        const { session } = await resolveSession(tool, args, exec);
        await runner.native.stopLoading(session, args.tabId);
        return { session, ...(args.tabId !== undefined ? { tabId: args.tabId } : {}), stopped: true };
      },
      render: (_args, value) => [{ type: 'text', text: `[session ${value.session}] stopped the page load${value.tabId !== undefined ? ` on tab ${value.tabId}` : ''}. The page may be incomplete. Observe again before reusing refs.` }],
      presentCall: () => ({ card: 'terminal', title: 'stop loading', description: 'Detener la carga de la página' }),
    },
  });
  return {
    ...extended,
    description: `${def.description} wait-for-text waits until text (case- and accent-insensitive, also in same-origin frames) appears, or disappears with gone: true; satisfied: false means it timed out. stop-loading cuts the active tab's load, like the panel Stop button, and does not close the browser. wait with waitUntil "networkidle" waits for 500 ms without network requests.`,
    parameters: addParameters(extended.parameters, WAIT_TEXT_PARAMS),
  };
}

/**
 * bsk_interact: `upload` con el cerco de DSH. BrowserSkill 0.4.x ya trae `drag` (`to`, `deltaX/deltaY`, offsets): lo
 * ejecuta el runner interno tal cual (ver `drag` en headless-runner.js), así que acá no hay un `drag` propio.
 * `upload` sí se intercepta: el del plugin acepta cualquier ruta local y 20 archivos; este solo admite archivos de la
 * carpeta del chat, sin nombres de secretos y con las reglas de `read`.
 */
export function extendInteract(def, { runner, tool, readRules, fs = nodeFs }) {
  if (def?.name !== TOOL.interact || typeof def.execute !== 'function') return def;
  const uploading = withAction(def, 'upload', {
    async execute(args, exec) {
      if (typeof args.target !== 'string' || args.target.trim() === '') throw new Error('upload requires target (the <input type="file">)');
      checkKnownArgs(args, ['action', 'session', 'tabId', 'target', 'files', 'timeoutMs'], 'upload');
      const files = checkUploads(args.files, exec, { readRules, fs });
      const { session } = await resolveSession(tool, args, exec);
      const reply = await runCommand(runner, ['upload', '--session', session, ...tabFlag(args), ...files.flatMap((file) => ['--file', file]), ...(args.target.startsWith('-') ? ['--'] : []), args.target], exec, session, 'upload');
      return { session, tabId: reply.tab_id, files: Array.isArray(reply.files) ? reply.files : [] };
    },
    render: (_args, value) => [{ type: 'text', text: `[session ${value.session}] put ${value.files.join(', ')} in the file field on tab ${value.tabId}; submit the form if needed and observe` }],
    presentCall: (args) => ({ card: 'terminal', title: `bsk upload --session ${args.session ?? '(current)'} ${args.target ?? ''} ${Array.isArray(args.files) ? args.files.join(' ') : ''}`.trim(), description: 'Upload files to the page' }),
  });
  const previousRender = uploading.output?.render;
  return {
    ...uploading,
    description: `${def.description} upload puts files from the chat folder (at most ${UPLOAD_LIMITS.files}) into the <input type="file"> target.`,
    parameters: addParameters(uploading.parameters, { files: FILES_PARAM }),
    output: uploading.output ? {
      ...uploading.output,
      render(args, value) {
        const blocks = typeof previousRender === 'function' ? previousRender(args, value) : [];
        if (!blocks[0] || blocks[0].type !== 'text') return blocks;
        let text = blocks[0].text;
        const blocked = args?.action === 'click' && value?.session && typeof runner?.native?.recentDownload === 'function'
          ? runner.native.recentDownload(value.session)
          : null;
        if (blocked && blocked.file && blocked.url) {
          text += `\nDownload blocked (${blocked.file}). The file was not saved. If the person wants it, open ${blocked.url} with bsk_session start and target "user". Do not inspect that window.`;
        }
        const dialog = args?.action === 'click' && value?.session && typeof runner?.native?.recentDialog === 'function'
          ? runner.native.recentDialog(value.session)
          : null;
        if (dialog && dialog.type) {
          const message = JSON.stringify(String(dialog.message || '').slice(0, 200));
          text += dialog.pending
            ? `\nA ${dialog.type} dialog is open: ${message}. The page is waiting. The person answers it in the Navegador panel. Do not assume it was accepted.`
            : `\nA ${dialog.type} dialog (${message}) was ${dialog.accepted ? 'accepted' : 'cancelled'} (${dialog.by}). Do not assume the click confirmed it. To choose next time, call bsk_assist dialog-accept or dialog-dismiss before the click, and observe again.`;
        }
        const modifiers = Array.isArray(args?.modifiers) ? args.modifiers : [];
        const opensTab = args?.action === 'click' && (args.button === 'middle' || modifiers.includes('ctrl') || modifiers.includes('meta'));
        if (opensTab) text += '\nIf the target was a link, it opened in another tab and this page was not activated. List tabs with bsk_tabs before assuming nothing happened.';
        return text === blocks[0].text ? blocks : [{ ...blocks[0], text }];
      },
    } : uploading.output,
  };
}

/** Piezas compartidas con `tool-extras.js` (diálogos, extract y miniaturas). */
export { withAction, withActions, resolveSession, runCommand, addParameters, tabFlag, frameFlag, abortError, parseReply };

/** Todas las extensiones, en el registro de cada definición bsk_*. */
export function extendBrowserTools(def, deps) {
  return extendToolExtras(extendPage(extendInteract(extendInspect(extendAssist(def, deps), deps), deps), deps), deps);
}
