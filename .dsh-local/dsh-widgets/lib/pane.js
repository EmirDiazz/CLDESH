// Herramienta `show_pane`, de CLDESH: le muestra a la persona un panel del costado (un archivo en una línea, los cambios, el árbol, las shells o el Navegador).
// Acá se valida; lo abre el cliente (lib/client.js) cuando la llamada termina con el chat a la vista.
import nodeFs from 'node:fs';
import path from 'node:path';

const outside = (relative) => relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);

function sensitivePath(relative) {
  return relative.split(/[\\/]/u).some((part) => {
    const name = part.toLowerCase().replace(/[. ]+$/u, '');
    return name.includes(':') || name === '.env' || name.startsWith('.env.')
      || /\.(?:pem|key|pfx|p12)$/u.test(name)
      || /^(?:\.?(?:credentials|secrets|netrc|npmrc|ssh)|id_(?:rsa|dsa|ecdsa|ed25519))(?:\.|$)/u.test(name);
  });
}

export const PANES = Object.freeze(['file', 'changes', 'worktree', 'jobs', 'browser']);

export const PANE_DESCRIPTION = [
  'Show the user one of the side panels, beside the chat. pane "file" opens path (relative to the chat folder) scrolled to line;',
  '"changes" opens the review of the changes made in this chat; "worktree" the git branch and working tree; "jobs" the Shells y trabajos panel (running shells and background jobs, where the user can see their output or stop them); "browser" the Navegador, at url if given.',
  'Show "jobs" when the user asks what is running or wants to see or stop a shell or a background job.',
  'Prefer showing over describing: after a set of edits show the changes, and when pointing the user at code open the file at the line.',
  'It only changes what is on screen; it reads and changes nothing.',
  'The result means the request was accepted. The panel opens only while this chat is on screen. If it is not, the person uses the Abrir button on the tool row. Do not tell them it is already open.',
].join(' ');

/** Argumentos → lo que el cliente tiene que abrir, o un error claro.
 * @param {any} input
 * @param {any} exec
 * @param {{ fs?: typeof nodeFs, resolveCwd?: (exec: any) => string | undefined }} [options]
 */
export function checkPane(input, exec, { fs = nodeFs, resolveCwd } = {}) {
  const pane = input?.pane;
  if (!PANES.includes(pane)) throw new Error(`pane must be one of: ${PANES.join(', ')}`);
  if (pane === 'file') {
    const requested = typeof input.path === 'string' ? input.path.trim() : '';
    if (!requested) throw new Error('pane "file" requires path');
    // El directorio vigente (lo que cambia `working_directory`) es la base del path relativo, no la
    // carpeta de apertura del chat: con `cd sub`, `show_pane { path: 'README.md' }` abría el de la raíz
    // o decía que estaba fuera. La frontera de seguridad sigue siendo la carpeta del chat, y lo que se
    // devuelve va relativo a ella porque así lo resuelve el cliente.
    const root = exec?.agent?.session?.header?.cwd;
    if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('this chat has no folder to show files from');
    const projected = typeof resolveCwd === 'function' ? resolveCwd(exec) : undefined;
    const base = typeof projected === 'string' && path.isAbsolute(projected) ? projected : root;
    const resolved = path.resolve(base, requested);
    const relative = path.relative(root, resolved);
    if (relative === '') throw new Error('path must name a file inside the chat folder, not the folder itself');
    if (outside(relative)) throw new Error(`${requested} is outside the chat folder`);
    if (sensitivePath(relative)) throw new Error('path contains a sensitive file or folder');
    const realpath = fs.realpathSync.native ?? fs.realpathSync;
    let realRelative;
    let realFile;
    try {
      const realRoot = realpath(root);
      realFile = realpath(resolved);
      realRelative = path.relative(realRoot, realFile);
    } catch {
      throw new Error(`${requested} is not a file`);
    }
    if (outside(realRelative)) throw new Error(`${requested} is outside the chat folder`);
    if (sensitivePath(realRelative)) throw new Error('path contains a sensitive file or folder');
    if (!realRelative || !fs.statSync(realFile, { throwIfNoEntry: false })?.isFile()) throw new Error(`${requested} is not a file`);
    const line = input.line === undefined ? undefined : Number(input.line);
    if (line !== undefined && (!Number.isInteger(line) || line < 1)) throw new Error('line must be a positive integer');
    return { pane, path: realRelative.replace(/\\/gu, '/'), ...(line !== undefined ? { line } : {}) };
  }
  if (pane === 'browser' && input.url !== undefined) {
    let url;
    try { url = new URL(String(input.url)); } catch { throw new Error('url must be an http(s) address'); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('url must be an http(s) address');
    return { pane, url: url.href };
  }
  return { pane };
}

function paneTarget(value) {
  if (value.pane === 'file') return `${value.path}${value.line ? `:${value.line}` : ''}`;
  if (value.pane === 'browser') return `the Navegador${value.url ? ` at ${value.url}` : ''}`;
  if (value.pane === 'changes') return 'the changes review';
  if (value.pane === 'jobs') return 'the shells and background jobs';
  return 'the working tree';
}

const OUTPUT = Object.freeze({
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      pane: { type: 'string', required: true },
      path: { type: 'string' },
      line: { type: 'integer' },
      url: { type: 'string' },
    },
  },
  render: (_args, value) => [{
    type: 'text',
    text: `Asked to open ${paneTarget(value)} beside this chat. It opens only while this chat is on screen. The tool row has Abrir if it did not. Do not tell the person it is already open.`,
  }, ...(value.pane === 'file' ? [{ type: 'text', text: `show_pane:file ${JSON.stringify({ path: value.path, line: value.line })}` }] : [])],
});

export function buildPaneTool({ define, fs = nodeFs, resolveCwd }) {
  return define({
    name: 'show_pane',
    description: PANE_DESCRIPTION,
    parameters: {
      pane: { type: 'string', required: true, enum: [...PANES], description: 'Which panel to show.' },
      path: { type: 'string', description: 'For file: path relative to the chat folder.' },
      line: { type: 'integer', description: 'For file: 1-based line to scroll to.' },
      url: { type: 'string', description: 'For browser: http(s) address to open.' },
    },
    output: OUTPUT,
    isConcurrencySafe: () => true,
    async execute(input, exec) {
      return checkPane(input, exec, { fs, resolveCwd });
    },
    presentCall(input) {
      const target = input?.pane === 'file' && typeof input.path === 'string' ? ` · ${input.path}${input.line ? `:${input.line}` : ''}` : '';
      return { card: 'generic', title: `Mostrar panel${target}`, kind: 'other' };
    },
  });
}
