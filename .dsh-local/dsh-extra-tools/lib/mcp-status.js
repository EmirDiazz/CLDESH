// Estado de los servidores MCP en palabras, para /mcp, tool_search y los errores de recursos MCP.
// El host solo dice «server is disconnected»; con eso los agentes culpaban al chat y pedían abrir otro.
// La lista de herramientas se arma en cada paso del modelo: al conectar un servidor, el chat abierto ya las recibe.

const MCP_ROW = /dsh-mcp-client|deferred-mcp|dsh-mcp-manager\/server/u;
const RESOURCE_TOOLS = new Set(['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']);
/** `FiberState.FAILED` de Cordis. */
const FIBER_FAILED = 3;

const AUTH_REASONS = {
  missing: 'nunca se autorizó',
  expired: 'la autorización venció',
  binding: 'la configuración cambió desde que se autorizó',
  rejected: 'el servidor rechazó la autorización',
  scope: 'al permiso le falta alcance',
};
const AUTH_RUNNING = new Set(['starting', 'waiting-browser', 'exchanging', 'committing']);
const SAME_CHAT = 'Al conectar, sus herramientas aparecen en este mismo chat desde el mensaje siguiente: no hace falta un chat nuevo ni reiniciar.';

const service = (ctx, name) => { try { return ctx?.get?.(name); } catch { return undefined; } };
const oneLine = (value, max = 160) => {
  const flat = String(value ?? '').replace(/\s+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};
const toolCount = (count) => (count === 1 ? '1 herramienta' : `${count} herramientas`);

/** Servidores del administrador MCP (`mcpManager`), con su estado real. */
export function managedServers(ctx) {
  try { return service(ctx, 'mcpManager')?.list?.() ?? []; } catch { return []; }
}

/**
 * Qué pasa con un servidor y qué hacer. `action` falta cuando no hay nada que hacer.
 * @param {{ name: string, status?: any, authorization?: any }} server
 * @returns {{ connected: boolean, state: string, action?: string }}
 */
export function describeServer({ name, status, authorization }) {
  const where = `Plugins → Conectores → ${name}`;
  switch (status?.state) {
    case 'connected': return { connected: true, state: `conectado, ${toolCount(status.toolCount)}` };
    case 'waiting-authorization': {
      if (AUTH_RUNNING.has(authorization?.phase)) {
        return { connected: false, state: 'falta autorizar: hay una autorización en curso', action: `La persona la termina en el navegador (${where}). ${SAME_CHAT}` };
      }
      const failed = authorization?.phase === 'failed' ? '; el último intento falló' : '';
      return {
        connected: false,
        state: `falta autorizar (${AUTH_REASONS[status.reason] ?? 'sin autorización válida'}${failed})`,
        action: `Lo hace la persona en ${where}, con el botón «Conectar». ${SAME_CHAT}`,
      };
    }
    case 'waiting-credentials': return { connected: false, state: 'falta una credencial guardada', action: `La persona la carga en ${where}. ${SAME_CHAT}` };
    case 'connecting': return { connected: false, state: 'conectando', action: 'Prueba de nuevo en unos segundos.' };
    case 'reconnecting': return { connected: false, state: `reconectando (intento ${status.attempt} de ${status.maxAttempts}): ${oneLine(status.lastError)}`, action: 'Se reintenta solo.' };
    case 'disabled': return { connected: false, state: 'apagado', action: `La persona lo enciende en ${where}.` };
    case 'closed': return { connected: false, state: 'cerrado', action: `La persona lo reintenta en ${where}.` };
    case 'failed': {
      const detail = oneLine(status.lastError ?? status.result?.cleanupError);
      return { connected: false, state: `falló${detail ? `: ${detail}` : ''}`, action: status.reason === 'cleanup' || status.reason === 'unclosed-generation' ? 'Hace falta reiniciar CLDESH.' : `La persona lo reintenta en ${where}.` };
    }
    default: return { connected: false, state: 'estado desconocido' };
  }
}

function sentence(server) {
  const { state, action } = describeServer(server);
  return `Servidor MCP «${server.name}»: ${state}.${action ? ` ${action}` : ''}`;
}

/** Aviso sobre los servidores sin conectar que nombra `text` (una búsqueda o un nombre de herramienta). */
export function disconnectedNote(ctx, text) {
  const wanted = String(text ?? '').toLowerCase();
  const words = new Set(wanted.split(/[^a-z0-9_-]+/u));
  return managedServers(ctx)
    .filter(({ name }) => words.has(name.toLowerCase()) || wanted.includes(`mcp__${name.toLowerCase()}__`))
    .filter((server) => !describeServer(server).connected)
    .map(sentence)
    .join('\n');
}

/** Endpoint sin consulta ni usuario: ahí puede ir un token. */
function endpoint(config) {
  if (config.url) {
    try { const url = new URL(config.url); return url.origin + url.pathname; } catch { return ''; }
  }
  return [config.command, ...(Array.isArray(config.args) ? config.args : [])].filter(Boolean).join(' ');
}

/**
 * Líneas de `/mcp`: las filas del perfil y los servidores que registró un plugin.
 * @param {any} ctx
 * @param {unknown} [scope] ámbito del agente, para contar las herramientas de las filas sin administrador.
 * @returns {string[] | undefined} `undefined` si el host no deja consultar el inventario.
 */
export function mcpInventory(ctx, scope) {
  let entries;
  try {
    const loader = service(ctx, 'loader');
    entries = typeof loader?.entries === 'function' ? [...loader.entries()] : undefined;
  } catch { entries = undefined; }
  const managed = new Map(managedServers(ctx).map((server) => [server.name, server]));
  if (entries === undefined && managed.size === 0) return undefined;
  let toolNames;
  try { toolNames = service(ctx, 'tools')?.getAll?.(scope)?.map((tool) => tool.name); } catch { toolNames = undefined; }

  const lines = [];
  const add = (on, name, parts, detail) => {
    lines.push(`- ${[`${on ? 'ON' : 'off'} ${name}`, ...parts].filter(Boolean).join(' · ')}`);
    if (detail) lines.push(`  ${detail}`);
  };
  for (const entry of entries ?? []) {
    if (entry?.options?.group || !MCP_ROW.test(String(entry?.options?.name ?? ''))) continue;
    const config = entry.options.config ?? {};
    const name = config.serverName ?? String(entry.options.id ?? '');
    const parts = [config.transport ?? 'stdio', endpoint(config)];
    if (entry.disabled === true) { add(false, name, parts); continue; }
    const server = managed.get(name);
    if (server) {
      managed.delete(name);
      const { state, action } = describeServer(server);
      add(true, name, [...parts, state], action);
    } else if (entry.fiber?.state === FIBER_FAILED) {
      add(true, name, [...parts, 'no arrancó'], 'Su configuración no es válida o falló al cargar: el motivo está en el registro de arranque (dsh.err.log).');
    } else if (toolNames) {
      const count = toolNames.filter((tool) => tool.startsWith(`mcp__${name}__`)).length;
      add(true, name, [...parts, count ? toolCount(count) : 'sin herramientas publicadas (conectando o sin conexión)']);
    } else add(true, name, parts);
  }
  for (const server of managed.values()) {
    const { state, action } = describeServer(server);
    add(server.status?.state !== 'disabled', server.name, [state], action);
  }
  return lines;
}

/** Suma el estado real a los errores de recursos MCP y de herramientas `mcp__*`. */
export function installMcpHints(ctx) {
  const touched = new WeakSet();
  return ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    try {
      if (result?.isError !== true || touched.has(exec)) return decision;
      // Otra capa ya bloqueó o reescribió el resultado: no se pisa.
      if (decision?.kind !== undefined && (decision.kind !== 'accept' || decision.content !== undefined)) return decision;
      const tool = String(exec?.name ?? '');
      if (!RESOURCE_TOOLS.has(tool) && !tool.startsWith('mcp__')) return decision;
      const note = disconnectedNote(ctx, RESOURCE_TOOLS.has(tool) ? exec.arguments?.server : tool);
      if (!note) return decision;
      touched.add(exec);
      return { kind: 'accept', content: [{ type: 'text', text: `Error: ${String(result.error?.message ?? '')}\n${note}` }] };
    } catch {
      return decision;
    }
  });
}
