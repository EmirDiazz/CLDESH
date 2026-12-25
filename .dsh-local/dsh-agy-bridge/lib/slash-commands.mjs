// Comandos «/» para el agente externo, con el mismo reparto que hace el chat: los del host corren por
// commands/execute, las skills viajan como mensaje (el host las reconoce en el texto) y los de la
// interfaz solo existen en el navegador. Por session/prompt un «/comando» llega al modelo como texto.

/** Espera por defecto de un comando: /compact usa un modelo y supera los 15 s de una llamada normal. */
export const DEFAULT_COMMAND_TIMEOUT_S = 300;
export const MAX_COMMAND_TIMEOUT_S = 1800;

/**
 * Comandos que el perfil registra en el navegador, con lo que puede usar un agente en su lugar.
 * test/slash-commands.test.mjs compara esta lista con los registros reales de los client.js.
 */
export const INTERFACE_COMMANDS = Object.freeze({
  'agent-access': 'Ya tienes el acceso; si venció, pide a la persona que lo copie otra vez.',
  ajustes: 'Pídeselo a la persona.',
  browser: 'Pide en un mensaje lo que haya que hacer en el navegador.',
  btw: 'Pídeselo a la persona.',
  clear: 'Un chat nuevo se crea con dsh_delegate y new_session:true (create en el helper), solo si la persona lo pidió.',
  config: 'Pídeselo a la persona.',
  connect: 'Las cuentas las conecta la persona.',
  espacio: 'Pídeselo a la persona.',
  fast: 'Pídeselo a la persona.',
  help: 'La lista de comandos está en dsh_commands (commands en el helper).',
  keybindings: 'Pídeselo a la persona.',
  model: 'Usa dsh_model (model en el helper).',
  models: 'Usa dsh_model con action catalog (catalog en el helper).',
  new: 'Un chat nuevo se crea con dsh_delegate y new_session:true (create en el helper), solo si la persona lo pidió.',
  notify: 'Pídeselo a la persona.',
  novedades: 'Pídeselo a la persona.',
  'output-style': 'Pídeselo a la persona.',
  papelera: 'Pídeselo a la persona.',
  resume: 'Lista los chats con dsh_project_sessions (list en el helper) y usa su session_id.',
  statusline: 'Pídeselo a la persona.',
});

/**
 * Comandos que amplían permisos, cortan o deshacen trabajo, o sacan datos de la máquina. `free` son los
 * argumentos que solo consultan. No es una barrera de seguridad (el acceso ya equivale a la interfaz):
 * evita que un «/restart» escrito en un mensaje se ejecute sin que nadie lo haya decidido.
 */
const PERSON_COMMANDS = new Map([
  ['restart', { why: 'reinicia CLDESH y corta todos los chats', free: /^(?:--)?(?:simular|dry-run)$/iu }],
  ['allow', { why: 'amplía los permisos del agente' }],
  ['unrule', { why: 'quita una regla de permisos' }],
  ['permission', { why: 'cambia los permisos del chat', free: /^$/u }],
  ['accept-edits', { why: 'permite ediciones sin preguntar', free: /^(?:status|estado|off|desactivar)$/iu }],
  ['nested-subagents', { why: 'cambia qué pueden delegar los subagentes', free: /^(?:|status|ask|deny)$/iu }],
  ['undo', { why: 'revierte archivos' }],
  ['rewind', { why: 'revierte archivos', free: /^(?:|(?:ver|preview|mostrar)\s+\S+)$/iu }],
  ['archive', { why: 'saca un chat de las listas', free: /^(?:|list|lista)$/iu }],
  ['agents', { why: 'borra subagentes', free: /^(?:|list|lista|status|estado|tree)$/iu }],
  ['agy', { why: 'abre otro programa en el equipo de la persona' }],
  ['feedback', { why: 'envía datos fuera del equipo' }],
]);

/** Motivo por el que la persona tiene que haber autorizado este comando, o undefined si no hace falta. */
export function personReason(name, args = '') {
  const rule = PERSON_COMMANDS.get(name);
  return rule === undefined || rule.free?.test(args.trim()) ? undefined : rule.why;
}

/** «/nombre argumentos» al principio de un texto, con la gramática del host; undefined si no es un comando. */
export function parseSlash(text) {
  const match = /^[\s\uFEFF]*\/([a-z][a-z0-9_-]*)(?=$|\s)/iu.exec(String(text ?? ''));
  return match ? { name: match[1].toLowerCase(), args: String(text).slice(match[0].length).trim() } : undefined;
}

const lineOf = ({ name, args }) => `/${name}${args ? ` ${args}` : ''}`;

/** Comandos y skills que ofrece un chat raíz. `skills` queda undefined si el host no las informó. */
export async function readCommandCatalog({ client, sessionId }) {
  const [commands, skills] = await Promise.all([
    client.call('commands/list', { agentId: sessionId }),
    client.call('skills/list', { request: { sessionId } }).then((value) => value?.skills, () => undefined),
  ]);
  return { commands: Array.isArray(commands) ? commands : [], skills: Array.isArray(skills) ? skills : undefined };
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

function suggestions(name, catalog) {
  const names = [...catalog.commands, ...(catalog.skills ?? [])].map((entry) => entry.name);
  return names.map((candidate) => ({ candidate, score: candidate.startsWith(name) || name.startsWith(candidate) ? 0 : distance(name, candidate) }))
    .filter(({ score }) => score <= Math.min(2, Math.floor(name.length / 3))).sort((a, b) => a.score - b.score || a.candidate.localeCompare(b.candidate)).slice(0, 3).map(({ candidate }) => candidate);
}

/**
 * Qué es un «/nombre» en este chat: command, skill, interface o unknown. «/security review x» vale por
 * «/security-review x» cuando solo existe el nombre con guion.
 */
export function classifySlash(parsed, catalog) {
  const kindOf = (name) => catalog.commands.some((entry) => entry.name === name) ? 'command'
    : catalog.skills?.some((entry) => entry.name === name) ? 'skill'
    : Object.hasOwn(INTERFACE_COMMANDS, name) ? 'interface' : undefined;
  const exact = kindOf(parsed.name);
  if (exact) return { kind: exact, ...parsed };
  const [, word, rest] = /^(\S+)\s*([\s\S]*)$/u.exec(parsed.args) ?? [];
  const joined = word && `${parsed.name}-${word.toLowerCase()}`;
  const kind = joined && kindOf(joined);
  if (kind) return { kind, name: joined, args: rest };
  return { kind: 'unknown', ...parsed, suggestions: suggestions(parsed.name, catalog) };
}

/** Código de sesión del host → explicación para el agente. */
const EXECUTION_ERRORS = {
  'session/agent-busy': 'Los comandos corren en el chat principal, no en una subsesión: usa el session_id del principal. Para enviar ese texto a la subsesión, escribe algo antes de la barra.',
  'session/not-found': 'Ese chat no existe. Comprueba el session_id con dsh_project_sessions (list en el helper).',
};

/**
 * Ejecuta una línea ya comprobada. No se reenvía si se corta la conexión: el comando pudo correr.
 * El host lo registra como comando de la persona, no distingue al agente externo.
 * @param {{ client: { call: (method: string, args?: object, options?: object) => Promise<any> }, sessionId: string, line: string, timeoutMs?: number }} options
 * @returns {Promise<{ ok: boolean, status: 'done' | 'not-mounted' | 'unavailable' | 'unconfirmed', text: string, commandId?: string }>}
 */
export async function executeLine({ client, sessionId, line, timeoutMs }) {
  let execution;
  try {
    execution = await client.call('commands/execute', { agentId: sessionId, line, submittedAttachments: [] }, { resend: false, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
  } catch (error) {
    if (Object.hasOwn(EXECUTION_ERRORS, error?.code)) return { ok: false, status: 'unavailable', text: EXECUTION_ERRORS[error.code] };
    const command = line.split(/\s/u, 1)[0];
    if (error?.code === 'timeout') return { ok: false, status: 'unconfirmed', text: `${command} no terminó dentro del plazo y DSH canceló la espera. Pudo quedar a medias: revisa el chat antes de repetirlo.` };
    if (error?.code === 'offline' && !error.unsent) return { ok: false, status: 'unconfirmed', text: `Se cortó la conexión con DSH durante ${command}. No se sabe si terminó: revisa el chat antes de repetirlo.` };
    throw error;
  }
  if (execution === undefined || execution === null) return { ok: false, status: 'not-mounted', text: `El chat no tiene ${line.split(/\s/u, 1)[0]} montado (¿es un chat sin el preset multi-agent?).` };
  const ok = execution.result?.kind === 'success';
  const text = execution.result?.text;
  return { ok, status: 'done', text: typeof text === 'string' && text ? text : ok ? 'Hecho.' : 'DSH rechazó el comando sin explicar el motivo.', commandId: execution.commandId };
}

const refusal = (route, reason, text, extra = {}) => ({ ok: false, status: 'rejected', reason, submitted: false, ...(route.name ? { command: route.name } : {}), text, ...extra });

/** Por qué no se puede correr lo que clasificó `classifySlash`; undefined si se puede. */
export function refusalFor(route, { authorized = false, how = 'dsh_command con person_authorized:true' } = {}) {
  if (route.kind === 'interface') return refusal(route, 'interface-only', `/${route.name} solo existe en la interfaz de CLDESH. ${INTERFACE_COMMANDS[route.name]} No se ejecutó ni se envió nada.`);
  if (route.kind === 'unknown') {
    const near = route.suggestions.length ? ` Parecidos: ${route.suggestions.map((name) => `/${name}`).join(', ')}.` : '';
    return refusal(route, 'unknown-command', `Comando desconocido: /${route.name}.${near} dsh_commands (commands en el helper) da la lista. Para enviarlo como texto, escribe algo antes de la barra. No se ejecutó ni se envió nada.`, { suggestions: route.suggestions });
  }
  const why = route.kind === 'command' && !authorized ? personReason(route.name, route.args) : undefined;
  return why && refusal(route, 'person-authorization-required', `/${route.name} ${why}: hace falta que la persona lo haya pedido o autorizado de forma expresa. Si ya lo hizo, repítelo con ${how}. No se ejecutó nada.`);
}

/**
 * Corre «/comando» como lo haría el chat: `execute(línea)` para los del host y `sendSkill(línea)` para
 * las skills, que viajan como mensaje y devuelven su requestId.
 * @param {{ client: any, sessionId: string, text: string, authorized?: boolean, how?: string, execute: (line: string) => Promise<any>, sendSkill: (line: string) => Promise<{ requestId: string }> }} options
 */
export async function runSlash({ client, sessionId, text, authorized, how, execute, sendSkill }) {
  const parsed = parseSlash(text);
  if (!parsed) return refusal({}, 'invalid-command', 'Escribe el comando como «/nombre argumentos». No se ejecutó nada.');
  let catalog;
  try { catalog = await readCommandCatalog({ client, sessionId }); }
  catch (error) {
    if (Object.hasOwn(EXECUTION_ERRORS, error?.code)) return refusal(parsed, 'unavailable', `${EXECUTION_ERRORS[error.code]} No se ejecutó nada.`);
    throw error;
  }
  const route = classifySlash(parsed, catalog);
  const refused = refusalFor(route, { authorized, how });
  if (refused) return refused;
  const line = lineOf(route);
  if (route.kind === 'skill') {
    return { ok: true, status: 'accepted', kind: 'skill', command: route.name, submitted: true, text: `La skill /${route.name} se envió al chat. Consulta el resultado con su requestId; admitida no significa terminada.`, ...await sendSkill(line) };
  }
  return { kind: 'command', command: route.name, submitted: true, ...await execute(line) };
}

/** Lista para el agente: comandos del chat, skills y los que solo están en la interfaz. */
export function describeCatalog(catalog) {
  const commands = catalog.commands.map(({ name, description, input }) => {
    const reason = PERSON_COMMANDS.get(name)?.why;
    return { name, description, ...(input?.hint ? { input: input.hint } : {}), ...(reason ? { needsPersonAuthorization: reason } : {}) };
  });
  const skills = catalog.skills?.map(({ name, description }) => ({ name, description }));
  const text = [
    `Comandos (${commands.length}):`,
    ...commands.map((c) => `- /${c.name}${c.input ? ` ${c.input}` : ''}: ${c.description}${c.needsPersonAuthorization ? ` [con autorización de la persona si ${c.needsPersonAuthorization}]` : ''}`),
    skills === undefined ? 'DSH no informó las skills de este chat.' : `Skills (${skills.length}): ${skills.map((s) => `/${s.name}`).join(', ') || 'ninguna'}`,
    `Solo en la interfaz: ${Object.keys(INTERFACE_COMMANDS).map((name) => `/${name}`).join(', ')}`,
  ].join('\n');
  return { text, structured: { commands, skills: skills ?? null, interfaceOnly: Object.keys(INTERFACE_COMMANDS) } };
}
