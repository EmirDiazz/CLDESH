// Comandos «/»: dsh_commands (lista) y dsh_command (ejecuta). dsh_session_send usa el mismo corredor
// cuando el mensaje empieza con «/», para que un comando no llegue al modelo como texto.
import { DEFAULT_COMMAND_TIMEOUT_S, MAX_COMMAND_TIMEOUT_S, describeCatalog, executeLine, readCommandCatalog, runSlash } from '../slash-commands.mjs';
import { BridgeError, fail, ok } from '../mcp-result.mjs';
import { createSender } from './sessions.mjs';

const ATTENTION_POLL_MS = 250;
/** Cuánto se guarda el desenlace de un comando que terminó después de agotarse la espera. */
const SETTLED_TTL_MS = 600_000;

/** @param {import('./deps.mjs').BridgeDeps} deps */
export function createCommandRunner({ client, monitor, pickCwd, log }, { now = Date.now } = {}) {
  // Un comando puede superar la espera (/compact) o quedar esperando un formulario (/restart). Cortar la
  // conexión lo cancelaría en DSH, así que sigue en curso y la misma llamada se reengancha.
  const running = new Map();
  const pendingOf = (watcher, sessionId) => (watcher?.pendingFor?.(sessionId) ?? watcher?.pending?.() ?? []);

  function launch(key, sessionId, line, watcher) {
    const entry = { settledAt: undefined, seen: new Set(pendingOf(watcher, sessionId).map((item) => item.eventId)), outcome: undefined };
    entry.outcome = executeLine({ client, sessionId, line, timeoutMs: MAX_COMMAND_TIMEOUT_S * 1000 })
      .then((value) => ({ value }), (error) => ({ error }))
      .finally(() => { entry.settledAt = now(); });
    running.set(key, entry);
    log(`comando ${line.split(/\s/u, 1)[0]} en ${sessionId}`);
    return entry;
  }

  async function execute(sessionId, line, watcher, timeoutS) {
    for (const [key, entry] of running) if (entry.settledAt !== undefined && now() - entry.settledAt > SETTLED_TTL_MS) running.delete(key);
    try { await watcher?.start?.({ waitForHistory: false }); } catch { /* sin canal de preguntas el comando corre igual */ }
    const key = `${sessionId}\n${line}`;
    const previous = running.get(key);
    const entry = previous ?? launch(key, sessionId, line, watcher);
    const command = line.split(/\s/u, 1)[0];
    const deadline = now() + timeoutS * 1000;
    for (;;) {
      let timer;
      const tick = new Promise((resolve) => { timer = setTimeout(resolve, Math.max(1, Math.min(ATTENTION_POLL_MS, deadline - now()))); });
      const settled = await Promise.race([entry.outcome, tick]);
      clearTimeout(timer);
      if (settled) {
        running.delete(key);
        if (settled.error) throw settled.error;
        return { ...settled.value, ...(previous ? { resumed: true } : {}) };
      }
      const pending = pendingOf(watcher, sessionId).filter((item) => !entry.seen.has(item.eventId));
      if (pending.length) return { ok: true, status: 'needs_attention', pending, text: `${command} espera una respuesta en DSH. Contesta con dsh_respond solo si la decisión entra en tu autorización; si no, consúltala con la persona. Después repite esta misma llamada para recibir el resultado: no se ejecuta dos veces.` };
      if (now() >= deadline) return { ok: true, status: 'running', text: `${command} sigue en curso en DSH. Repite esta misma llamada para esperar el resultado: no se ejecuta dos veces.` };
    }
  }

  /**
   * @param {any} args
   * @param {string} sessionId
   * @param {string} text
   * @param {{ authorized?: boolean, timeoutS?: number, sendSkill: (line: string) => Promise<{ requestId: string }> }} options
   * @returns {Promise<object>} resultado MCP
   */
  return async function run(args, sessionId, text, { authorized = false, timeoutS = DEFAULT_COMMAND_TIMEOUT_S, sendSkill }) {
    const watcher = monitor(pickCwd(args));
    // La misma frontera que un mensaje: el chat tiene que ser del proyecto de esta llamada.
    await watcher?.address?.(sessionId);
    const { ok: done, text: message, ...rest } = await runSlash({
      client, sessionId, text, authorized, sendSkill,
      execute: (line) => execute(sessionId, line, watcher, timeoutS),
    });
    return (done ? ok : fail)(message, { sessionId, ...rest });
  };
}

/** @param {import('./deps.mjs').BridgeDeps} deps */
export function commandHandlers(deps) {
  const { client, sessions, pickCwd, monitor, runCommand } = deps;
  const send = createSender(deps);

  async function targetSession(args) {
    const given = typeof args.session_id === 'string' ? args.session_id.trim() : '';
    if (given) return given;
    let bound;
    try { bound = await sessions.read?.(pickCwd(args)); } catch { bound = undefined; }
    if (!bound) throw new BridgeError('Esta carpeta no tiene un chat principal fijado; no se ejecutó nada.', 'session-required');
    return bound;
  }

  return {
    async dsh_commands(args) {
      const sessionId = await targetSession(args);
      await monitor(pickCwd(args))?.address?.(sessionId);
      const { text, structured } = describeCatalog(await readCommandCatalog({ client, sessionId }));
      return ok(text, { sessionId, ...structured });
    },
    async dsh_command(args) {
      const sessionId = await targetSession(args);
      const text = args.command.trim();
      return runCommand(args, sessionId, text.startsWith('/') ? text : `/${text}`, {
        authorized: args.person_authorized === true, timeoutS: args.timeout_seconds,
        sendSkill: (line) => send(args, sessionId, line),
      });
    },
  };
}
