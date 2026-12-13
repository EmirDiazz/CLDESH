// bsk_session start + `init_scripts`: archivos .js del repo que corren en cada documento de la sesión
// antes que los de la página (datos de prueba, un Supabase simulado). Sin esto el agente solo podía abrir
// páginas estáticas: las pantallas reales necesitan sus datos y no hay `evaluate` para el modelo.
// Solo el navegador interno del agente, solo archivos de la carpeta del chat y con las reglas de `read`.
import nodeFs from 'node:fs';
import path from 'node:path';
import { TOOL } from './tool-names.js';
import { decide } from '../../dsh-permission-rules/lib/index.js';

export const INIT_SCRIPT_LIMITS = Object.freeze({ files: 5, bytes: 256 * 1024 });
const SCRIPT_FILE = /\.(?:m?js|cjs)$/iu;

const INIT_SCRIPTS_PARAM = Object.freeze({
  type: 'array',
  items: { type: 'string' },
  description: `start only, internal browser: 1-${INIT_SCRIPT_LIMITS.files} .js files from the chat folder (relative paths) that run in every page of this session before the page's own scripts, e.g. a fixture that fakes Supabase or seeds test data. Each at most ${INIT_SCRIPT_LIMITS.bytes / 1024} KB; /deny read rules apply.`,
});

/** Rutas pedidas → contenido de cada script, o un error que dice qué arreglar. */
export function readInitScripts(files, exec, { readRules, fs = nodeFs } = {}) {
  if (!Array.isArray(files) || files.length === 0 || files.some((file) => typeof file !== 'string' || file.trim() === '')) throw new Error('init_scripts must be a non-empty list of .js paths from the chat folder');
  if (files.length > INIT_SCRIPT_LIMITS.files) throw new Error(`init_scripts takes at most ${INIT_SCRIPT_LIMITS.files} files; merge the fixtures into fewer files`);
  const cwd = exec?.agent?.session?.header?.cwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('this chat has no folder, so init_scripts has nowhere to read from');
  const root = fs.realpathSync(cwd);
  const inside = (value) => { const rel = path.relative(root, value); return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel); };
  let rules;
  try { rules = readRules?.(); } catch (error) { throw new Error(`permission rules unavailable, init_scripts refused: ${error?.message ?? error}`, { cause: error }); }
  return files.map((file) => {
    if (!SCRIPT_FILE.test(file)) throw new Error(`${file}: init_scripts takes .js, .mjs or .cjs files`);
    const resolved = path.resolve(cwd, file);
    const stat = fs.statSync(resolved, { throwIfNoEntry: false });
    if (!stat?.isFile()) throw new Error(`${file} is not a file in the chat folder`);
    const real = fs.realpathSync(resolved);
    if (!inside(real)) throw new Error(`${file} is outside the chat folder`);
    if (!SCRIPT_FILE.test(real)) throw new Error(`${file}: init_scripts takes .js, .mjs or .cjs files`);
    if (stat.size > INIT_SCRIPT_LIMITS.bytes) throw new Error(`${file} is larger than ${INIT_SCRIPT_LIMITS.bytes / 1024} KB`);
    if (rules) {
      const decision = decide(rules, { name: 'read', arguments: { file_path: path.relative(root, real) }, agent: exec.agent });
      if (decision?.kind === 'deny' || decision?.kind === 'ask') throw new Error(`${file}: ${decision.reason} (init_scripts needs read permission)`);
    }
    return fs.readFileSync(real, 'utf8');
  });
}

/** Agrega `init_scripts` a la definición capturada de bsk_session; las demás quedan igual. */
export function extendSessionInitScripts(def, { runner, tool, readRules, fs } = {}) {
  if (!def || def.name !== TOOL.session) return def;
  const originalExecute = def.execute;
  const parameters = def.parameters?.properties
    ? { ...def.parameters, properties: { ...def.parameters.properties, init_scripts: INIT_SCRIPTS_PARAM } }
    : { ...def.parameters, init_scripts: INIT_SCRIPTS_PARAM };
  return {
    ...def,
    description: `${def.description ?? ''} start accepts init_scripts: repo .js fixtures that run before each page's scripts in this session.`,
    parameters,
    async execute(args, exec) {
      if (args?.init_scripts === undefined) return originalExecute(args, exec);
      if (args.action !== 'start') throw new Error(`init_scripts only applies to ${TOOL.session} action=start`);
      if (args.target === 'user') throw new Error('init_scripts only works in the internal browser (target=agent): the personal browser cannot be controlled');
      const sources = readInitScripts(args.init_scripts, exec, { readRules, fs });
      // Se abre en blanco, se registran los scripts y recién después se navega: así corren en la primera carga.
      const { init_scripts: _scripts, url, ...startArgs } = args;
      const started = await originalExecute(startArgs, exec);
      const sessionId = started?.sessionId;
      if (typeof sessionId !== 'string') throw new Error(`${TOOL.session} start returned no session id; init_scripts were not applied`);
      const reply = await runner.run(['init-scripts', '--session', sessionId, '--sources', JSON.stringify(sources)], { signal: exec?.signal, timeoutMs: 15000 });
      if (reply?.code !== 0) throw new Error(`init_scripts not applied: ${String(reply?.stderr ?? '').trim() || 'the browser refused them'}; the session ${sessionId} is open without them`);
      if (url !== undefined) {
        const page = tool?.(TOOL.page);
        if (!page) throw new Error(`session ${sessionId} is open with init_scripts but ${TOOL.page} is unavailable to navigate to ${url}`);
        await page.execute({ action: 'navigate', session: sessionId, url }, exec);
      }
      return { ...started, ...(url !== undefined ? { url } : {}), initScripts: args.init_scripts.length };
    },
  };
}
