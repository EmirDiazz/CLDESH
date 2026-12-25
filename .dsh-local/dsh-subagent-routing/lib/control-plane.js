import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { scopeOf } from '@deepseek-ai/dsh-scope';
import { foldSubagentDescriptor } from '@deepseek-ai/dsh-subagent';
import { globToRegExp } from '../../dsh-permission-rules/lib/index.js';
import { sanitizeDiagnostic } from './lifecycle.js';
import { sessionCwd } from './session-cwd.js';
import { FILE_MUTATION_TOOLS, resolveMutationPath } from './file-mutation.js';
import {
  browserToolFamily,
  extractBrowserCandidateUrls,
  isBrowserToolName,
  isDshSelfOriginUrl,
  resolveDshListeningPort,
} from './browser-origin-guard.js';

export { browserToolFamily, isBrowserToolName, resolveDshListeningPort, isDshSelfOriginUrl };

const DELEGATION_EXACT_TOOLS = new Set(['subagent', 'subagent_fork', 'authorized_subagent']);
const READ_ONLY_TOOLS = new Set(['read', 'grep', 'glob', 'web_fetch', 'web_search']);
const descriptorCache = new WeakMap();
export const READ_ONLY_SCOPE_DENIAL = 'regla: herramienta fuera del alcance de solo lectura del subagente';
export const DSH_SELF_ORIGIN_DENIAL = 'No se permite que el agente controle la interfaz de DSH. No abras este puerto con el navegador interno. Si la persona quiere ver CLDESH, usa bsk_session start con target "user" y esa URL, y no la inspecciones. Para probar otra aplicación, usa un puerto distinto.';

/** Última etiqueta `subagent/catalog` de un hijo. Con `eventAt` no copia el log del padre. */
export function catalogLabelFromSession(session, childId) {
  if (typeof childId !== 'string' || !childId) return undefined;
  const labelOf = (event) => event?.type === 'subagent/catalog' && event.data?.childId === childId && typeof event.data?.label === 'string' && event.data.label.trim()
    ? event.data.label.trim()
    : '';
  if (typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq)) {
    for (let seq = session.seq - 1; seq >= 0; seq--) {
      const event = session.eventAt(seq);
      if (!event) break;
      const label = labelOf(event);
      if (label) return label;
    }
    return undefined;
  }
  const events = session?.snapshotEvents?.() ?? [];
  for (let i = events.length - 1; i >= 0; i--) {
    const label = labelOf(events[i]);
    if (label) return label;
  }
  return undefined;
}

function deniedByReadOnlyFilter(filter, toolName) {
  const allow = filter?.allow;
  if (!allow || ![...allow].every(name => READ_ONLY_TOOLS.has(name))) return false;
  return filter.deny?.has?.(toolName) || filter.deny?.includes?.(toolName)
    || (!allow.has?.(toolName) && !allow.includes?.(toolName) && toolName !== 'structured_output');
}

/**
 * Determina si una cabecera de sesión corresponde a un subagente real y no a un chat raíz bifurcado (/fork).
 * Los chats bifurcados llevan `parentSession` e `isSeeded: true` sin `origin: 'subagent'`.
 */
export function isSubagentHeader(header) {
  if (!header || typeof header !== 'object') return false;
  if (header.origin === 'subagent') return true;
  if (Number.isSafeInteger(header.delegationDepth) && header.delegationDepth > 0) return true;
  if (header.isSeeded === true) return false;
  return Boolean(header.parentSession);
}

/** Lee el descriptor sólo de sesiones subagentes y reutiliza el resultado mientras no cambie su log. */
function ownDescriptor(session) {
  const revision = Number.isSafeInteger(session?.seq) ? session.seq : undefined;
  const cached = descriptorCache.get(session);
  if (cached && (revision === undefined || cached.revision === revision)) return cached.descriptor;
  const events = typeof session?.ownEvents === 'function'
    ? session.ownEvents()
    : session?.snapshotEvents?.(session.inheritedEventCount ?? 0);
  const descriptor = events ? foldSubagentDescriptor(events) : undefined;
  if (revision !== undefined) descriptorCache.set(session, { revision, descriptor });
  else if (descriptor) descriptorCache.set(session, { descriptor });
  return descriptor;
}

/** The durable child descriptor is the authority for continuable tool filters. */
export function readOnlyScopeReason(agent, toolName, ctx) {
  if (!isSubagentHeader(agent?.session?.header)) return undefined;
  const sessions = ctx?.get?.('sessions');
  const agents = ctx?.get?.('agents');
  const tools = ctx?.get?.('tools');
  const seen = new Set();
  let session = agent.session;
  while (session && !seen.has(session.header?.id ?? session)) {
    seen.add(session.header?.id ?? session);
    // Sólo un subagente puede tener descriptor. Recorrer el log de un chat raíz no lo encuentra nunca.
    const descriptor = isSubagentHeader(session.header) ? ownDescriptor(session) : undefined;
    const filter = descriptor?.mode === 'continuable' ? descriptor.toolFilter : undefined;
    if (deniedByReadOnlyFilter(filter, toolName)) return READ_ONLY_SCOPE_DENIAL;
    // One-shot descriptors intentionally omit toolFilter. The host still keeps
    // its compiled restriction in the live child's exact ToolRuntime layer.
    const live = session === agent.session ? agent : agents?.get?.(session.header?.id);
    const scope = live?.ctx && scopeOf(live.ctx);
    const layer = scope && tools?.layers?.peek?.(scope);
    for (const ownFilter of layer?.restrictions?.values?.() ?? []) {
      if (deniedByReadOnlyFilter(ownFilter, toolName)) return READ_ONLY_SCOPE_DENIAL;
    }
    const parentId = session.header?.parentSession;
    session = parentId ? sessions?.get?.(parentId) ?? agents?.get?.(parentId)?.session : undefined;
  }
  return undefined;
}



export function isDelegationToolName(name) {
  if (typeof name !== 'string') return false;
  if (DELEGATION_EXACT_TOOLS.has(name)) return true;
  // `acp_cline`, `acp_opencode`… son delegaciones a otro agente igual que `subagent_*`: sin este caso un
  // subagente lanzaba un hijo ACP saltándose /nested-subagents deny, la etiqueta y la cola.
  if (name.startsWith('acp_')) return true;
  return name.startsWith('subagent_') && !name.startsWith('subagent_control');
}

export function resolveAgentDelegationDepth(agent) {
  const headerDepth = Number.isSafeInteger(agent?.session?.header?.delegationDepth) ? agent.session.header.delegationDepth : 0;
  const runtimeDepth = Number.isSafeInteger(agent?.options?.subagentDepth) ? agent.options.subagentDepth : 0;
  const raw = Math.max(headerDepth, runtimeDepth);
  if (raw > 0) return raw;
  return isSubagentHeader(agent?.session?.header) ? 1 : 0;
}

/**
 * Ruta absoluta que escribe la ejecución, resuelta contra el cwd vigente de la sesión (working_directory).
 * multi_edit (file_path) y notebook_edit (path) también escriben; E17 los mira igual que write/edit.
 * @param {any} ctx
 * @param {any} exec
 * @returns {string | undefined}
 */
function resolveExecFilePath(ctx, exec) {
  return resolveMutationPath(ctx, exec);
}

function toWorkspaceRelative(targetPath, cwd) {
  if (!targetPath || !cwd) return String(targetPath ?? '').replace(/\\/g, '/');
  return path.relative(cwd, targetPath).replace(/\\/g, '/');
}

/**
 * Evaluate a `web_fetch` URL against domain/URL rules (`domain:example.com`, `*.example.com`, or URL glob).
 */
export function matchWebFetchPattern(pattern, rawUrl) {
  if (typeof pattern !== 'string' || typeof rawUrl !== 'string') return false;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const trimmed = pattern.trim();
  if (trimmed.toLowerCase().startsWith('domain:')) {
    const domainSpec = trimmed.slice('domain:'.length).trim().toLowerCase();
    if (!domainSpec) return false;
    if (domainSpec.startsWith('*.')) {
      const suffix = domainSpec.slice(1); // .example.com
      return host === domainSpec.slice(2) || host.endsWith(suffix);
    }
    return globToRegExp(domainSpec, false).test(host);
  }
  return globToRegExp(trimmed, false).test(rawUrl) || globToRegExp(trimmed.toLowerCase(), false).test(host);
}

/**
 * Capture git HEAD and dirty status before a native subagent runs in a repository (F6).
 */
export function captureGitPoint(cwd) {
  if (typeof cwd !== 'string' || !cwd) return undefined;
  try {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', timeout: 5000 });
    if (head.status !== 0) return undefined;
    const status = spawnSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8', timeout: 5000 });
    return {
      cwd,
      headSha: head.stdout.trim(),
      dirtyBefore: (status.stdout ?? '').trim().split('\n').filter(Boolean),
      capturedAt: Date.now(),
    };
  } catch {
    return undefined;
  }
}

/**
 * Control plane for F5 (Unified Permissions, Scope, Conflict, Plan Guard, Question Relay)
 * and F6 (/undo, subagent checkpoint & git point integration).
 */
/** Cuánto se guarda del historial de notas por raíz y cuántas raíces se recuerdan. */
export const ROOT_NOTES_MAX = 50;
export const ROOT_NOTES_MAX_ROOTS = 100;
/**
 * Topes defensivos de las tablas por sesión. No sustituyen a la poda al cerrar una sesión: son la red
 * para un host de vida larga donde alguna sesión nunca emite su aviso de fin.
 */
export const SUBAGENT_LABELS_MAX = 1000;
export const TAINTED_BROWSER_SESSIONS_MAX = 1000;
export const ACCEPT_EDITS_SESSIONS_MAX = 200;
export const NESTED_MODES_MAX = 200;
export const NESTED_REFUSALS_MAX = 200;
export const LINEAGE_ROOTS_MAX = 1000;
export const FILE_OWNERS_ROOTS_MAX = 200;
/** @param {any} ctx @param {{defaultNestedMode?: string, maxNestedDepth?: number, nestedApprovalTimeoutMs?: number, askUserFn?: (request: any) => Promise<any>, dshPort?: number}} [options] */
export function createSubagentControlPlane(ctx, {
  defaultNestedMode = 'ask',
  maxNestedDepth = 3,
  nestedApprovalTimeoutMs = 30_000,
  askUserFn: defaultAskUserFn,
  dshPort: configuredDshPort,
} = {}) {
  const acceptEditsSessions = new Set();
  const nestedSubagentModes = new Map();
  // Subagente cuyo pedido anterior se venció sin respuesta: no vuelve a preguntar ni a esperar el plazo.
  // Un «Rechazar» explícito vale solo para ese pedido, como dice su opción.
  const nestedRefusals = new Map();
  const NESTED_REFUSAL_ADVICE = 'Do not try to delegate again: do the work yourself with your own tools, or report what is left to your parent.';
  let fallbackNestedMode = defaultNestedMode;
  const subagentScopes = new Map();
  const subagentPlanModes = new Set();
  const domainRules = [];
  const fileOwnersByRoot = new Map();
  const decisionLog = [];
  const subagentLabels = new Map();
  // Linaje recordado (sesión → raíz). En 0.3 un hijo se desecha al terminar su turno y su sesión sale
  // de `sessions`; subir solo por sesiones vivas dejaba a un nieto con el padre directo como "raíz" y
  // le perdía el modo /nested-subagents, acceptEdits, alcance y dueño de archivos de la raíz real.
  const lineageRoots = new Map();
  const pendingRootNotesByRootId = new Map();
  const rootNotesHistoryByRootId = new Map();
  // Track browser sessions/tabs that are on the DSH Web UI origin so subsequent
  // interact / inspect / page calls on them (bsk_* or the older browser_*) are also blocked.
  const taintedBrowserSessions = new Set();

  /** Recorta una tabla al tope quitando primero lo más viejo (orden de inserción de Map y Set). */
  function capTracked(collection, max) {
    while (collection.size > max) {
      const oldest = collection.keys().next().value;
      if (oldest === undefined) break;
      collection.delete(oldest);
    }
    return collection;
  }

  function setSubagentLabel(id, label) {
    if (typeof id === 'string' && id.trim() && typeof label === 'string' && label.trim()) {
      subagentLabels.set(id.trim(), label.trim());
      capTracked(subagentLabels, SUBAGENT_LABELS_MAX);
    }
  }

  function resolveSubagentDisplayLabel(subagent) {
    if (!subagent) return 'hijo';
    const id = subagent.id;
    if (id && subagentLabels.has(id)) return subagentLabels.get(id);
    for (const candidate of [
      subagent.label,
      subagent.description,
      subagent.session?.header?.displayTitle,
      subagent.session?.header?.title,
    ]) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
    const parentId = subagent.session?.header?.parentSession;
    if (id && parentId) {
      const sessions = ctx?.get?.('sessions') ?? subagent.ctx?.get?.('sessions');
      const parentSession = sessions?.get?.(parentId) ?? ctx?.get?.('agents')?.get?.(parentId)?.session;
      if (parentSession) {
        const projections = ctx?.get?.('sessionProjections') ?? subagent.ctx?.get?.('sessionProjections');
        try {
          const cat = projections?.snapshot?.(parentSession, ['subagentCatalog'])?.values?.subagentCatalog;
          const entry = Array.isArray(cat) ? cat.find((e) => e?.id === id && typeof e?.label === 'string' && e.label.trim()) : undefined;
          if (entry) return entry.label.trim();
        } catch { /* fallback to events */ }
        const fromLog = catalogLabelFromSession(parentSession, id);
        if (fromLog) return fromLog;
      }
    }
    return id ?? 'hijo';
  }

  function recordRootPermissionNote(rootId, rootAgent, noteText) {
    const key = rootId || rootAgent?.id || 'global';
    if (!pendingRootNotesByRootId.has(key)) pendingRootNotesByRootId.set(key, []);
    pendingRootNotesByRootId.get(key).push(noteText);
    if (!rootNotesHistoryByRootId.has(key)) rootNotesHistoryByRootId.set(key, []);
    const history = rootNotesHistoryByRootId.get(key);
    history.push(noteText);
    // Tope por raíz y tope de claves: el historial se lee entero desde /agents y crecía sin límite en
    // un host de vida larga (una nota por permiso, para siempre).
    if (history.length > ROOT_NOTES_MAX) history.splice(0, history.length - ROOT_NOTES_MAX);
    if (rootNotesHistoryByRootId.size > ROOT_NOTES_MAX_ROOTS) {
      const oldest = rootNotesHistoryByRootId.keys().next().value;
      if (oldest !== undefined && oldest !== key) rootNotesHistoryByRootId.delete(oldest);
    }
    if (rootAgent && Array.isArray(rootAgent.contextNotes)) {
      rootAgent.contextNotes.push(noteText);
    }
    return noteText;
  }

  /** Olvida el estado de un subagente que terminó: sin esto, su negativa quedaba para siempre. */
  function releaseSubagentState(agentId) {
    if (typeof agentId !== 'string' || !agentId) return;
    nestedRefusals.delete(agentId);
    subagentScopes.delete(agentId);
    subagentPlanModes.delete(agentId);
  }

  /**
   * Olvida lo que esta raíz guardó en memoria al cerrarse o desecharse su sesión: alcance y modo de
   * plan de sus subagentes, etiquetas, acceptEdits, modo de subagentes anidados y las marcas de
   * navegador de este árbol. Las marcas `global::…` NO se tocan: son la red de otro chat y borrarlas
   * abriría el navegador interno sobre la interfaz de DSH (fallo cerrado).
   */
  function forgetSession(sessionId) {
    if (typeof sessionId !== 'string' || !sessionId) return;
    releaseSubagentState(sessionId);
    subagentLabels.delete(sessionId);
    subagentLabels.delete(`pending:${sessionId}`);
    acceptEditsSessions.delete(sessionId);
    nestedSubagentModes.delete(sessionId);
    // Un subagente desechado sigue siendo el eslabón entre sus descendientes y la raíz: solo se olvida la raíz.
    if (lineageRoots.get(sessionId) === sessionId) lineageRoots.delete(sessionId);
    fileOwnersByRoot.delete(sessionId);
    releaseFileOwnershipForAgent(sessionId);
    // Las notas de permisos de esa raíz: se leen desde `/agents` y una vez cerrado el chat ya no hay
    // agente al que pertenezcan (su tope de raíces las soltaba mucho después).
    pendingRootNotesByRootId.delete(sessionId);
    rootNotesHistoryByRootId.delete(sessionId);
    for (const key of [...taintedBrowserSessions]) {
      if (key.startsWith(`${sessionId}::`)) taintedBrowserSessions.delete(key);
    }
  }

  function consumeRootPermissionNotes(rootId = 'global') {
    const list = pendingRootNotesByRootId.get(rootId) ?? [];
    pendingRootNotesByRootId.delete(rootId);
    return [...list];
  }

  function getRootPermissionNotes(rootId = 'global') {
    return [...(rootNotesHistoryByRootId.get(rootId) ?? [])];
  }

  function browserSessionKeys(rootId, sessionArg, tabIdArg) {
    const sKey = typeof sessionArg === 'string' && sessionArg.trim() ? sessionArg.trim() : 'current';
    const keys = [`${rootId}::${sKey}`, `global::${sKey}`];
    if (tabIdArg !== undefined && tabIdArg !== null) {
      keys.push(`${rootId}::${sKey}::tab:${tabIdArg}`, `global::${sKey}::tab:${tabIdArg}`);
    }
    return keys;
  }

  function markBrowserSessionDshTainted(rootId, sessionArg, tabIdArg, tainted = true, { clearGlobal = false } = {}) {
    const scopeRoot = rootId || 'global';
    const sKey = typeof sessionArg === 'string' && sessionArg.trim() ? sessionArg.trim() : 'current';
    const keys = [`${scopeRoot}::${sKey}`];
    if (tabIdArg !== undefined && tabIdArg !== null) keys.push(`${scopeRoot}::${sKey}::tab:${tabIdArg}`);
    if (tainted || clearGlobal) {
      keys.push(`global::${sKey}`);
      if (tabIdArg !== undefined && tabIdArg !== null) keys.push(`global::${sKey}::tab:${tabIdArg}`);
    }
    for (const k of keys) {
      if (tainted) taintedBrowserSessions.add(k);
      else taintedBrowserSessions.delete(k);
    }
    if (typeof sessionArg === 'string' && sessionArg.trim()) {
      const currentKeys = [`${scopeRoot}::current`];
      // Solo marca `global::current` cuando no hay un tab concreto (evita contaminar otras tabs/chats).
      if (tabIdArg === undefined || tabIdArg === null) {
        if (tainted) currentKeys.push('global::current');
      }
      if (!tainted && clearGlobal) currentKeys.push('global::current');
      for (const curKey of currentKeys) {
        if (tainted) taintedBrowserSessions.add(curKey);
        else taintedBrowserSessions.delete(curKey);
      }
    }
    // Las claves se acumulaban una por sesión/tab y ninguna se borraba al cerrar esos chats.
    capTracked(taintedBrowserSessions, TAINTED_BROWSER_SESSIONS_MAX);
  }

  function isBrowserSessionDshTainted(rootId, sessionArg, tabIdArg) {
    return browserSessionKeys(rootId || 'global', sessionArg, tabIdArg).some((k) => taintedBrowserSessions.has(k));
  }

  /** @param {string} sessionArg @param {string} url @param {{rootId?: string, tabId?: string, clearGlobal?: boolean}} [options] */
  function recordBrowserSessionUrl(sessionArg, url, { rootId = 'global', tabId, clearGlobal = false } = {}) {
    const port = resolveDshListeningPort(ctx, configuredDshPort);
    const isSelf = isDshSelfOriginUrl(String(url ?? ''), port);
    markBrowserSessionDshTainted(rootId, sessionArg, tabId, isSelf, { clearGlobal });
    return isSelf;
  }

  function onToolResult(exec, result) {
    if (exec && isDelegationToolName(exec.name)) {
      const desc = exec.arguments?.description;
      if (typeof desc === 'string' && desc.trim()) {
        const val = result?.value;
        const activationName = val?.kind === 'activation' && typeof val?.name === 'string' && val.name ? val.name : undefined;
        const childId = val?.subagentId ?? val?.runId ?? val?.jobId ?? activationName;
        if (childId) setSubagentLabel(childId, desc);
        if (Array.isArray(result?.content)) {
          for (const block of result.content) {
            if (block?.type === 'text' && typeof block.text === 'string') {
              const m = /^started (?:background subagent job|subagent) (\S+)$/m.exec(block.text.trim());
              if (m?.[1]) setSubagentLabel(m[1], desc);
              try {
                const parsed = JSON.parse(block.text);
                if (parsed?.subagentId) setSubagentLabel(parsed.subagentId, desc);
                if (parsed?.runId) setSubagentLabel(parsed.runId, desc);
              } catch { /* ignore non-JSON */ }
            }
          }
        }
      }
    }
    if (!exec || !isBrowserToolName(exec.name)) return;
    if ((exec.name === 'show_pane' && exec?.arguments?.pane !== 'browser') || exec.name === 'sidebar_open') return;
    const agent = exec.agent;
    const rootId = resolveRootSessionId(agent) ?? agent?.id ?? 'global';
    const args = exec.arguments ?? {};
    const val = result?.value;
    const sessionKey = val?.sessionId ?? val?.session ?? args.session ?? 'current';
    const tabId = val?.tabId ?? args.tabId;
    const port = resolveDshListeningPort(ctx, configuredDshPort);

    const urls = [];
    let tabSelfForCurrent = false;
    if (typeof val?.finalUrl === 'string') urls.push(val.finalUrl);
    if (typeof val?.url === 'string') urls.push(val.url);
    if (Array.isArray(val?.tabs)) {
      for (const tab of val.tabs) {
        if (tab && typeof tab.url === 'string') {
          const isSelfTab = isDshSelfOriginUrl(tab.url, port);
          markBrowserSessionDshTainted(rootId, sessionKey, tab.tabId, isSelfTab);
          if (isSelfTab && (tabId === undefined || tab.tabId === tabId)) tabSelfForCurrent = true;
          if (tab.active) urls.push(tab.url);
        }
      }
    }
    if (urls.length === 0 && Array.isArray(result?.content)) {
      for (const block of result.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          const found = block.text.match(/https?:\/\/[^\s"'<>`]+/gi) ?? [];
          urls.push(...found);
        }
      }
    }
    if (urls.length > 0 || tabSelfForCurrent) {
      const anySelf = tabSelfForCurrent || urls.some((u) => isDshSelfOriginUrl(String(u ?? ''), port));
      markBrowserSessionDshTainted(rootId, sessionKey, tabId, anySelf);
    }
  }

  // Un chat raíz bifurcado lleva parentSession e isSeeded sin origin 'subagent': es una raíz propia,
  // no un hijo del chat original. Sus subagentes sí cuelgan de él.
  function isRootForkHeader(header) {
    return header?.isSeeded === true && !isSubagentHeader(header);
  }

  function resolveRootSessionId(agent) {
    let current = agent?.session;
    let id = agent?.id;
    const sessions = ctx?.get?.('sessions') ?? agent?.ctx?.get?.('sessions');
    const seen = new Set();
    if (isRootForkHeader(current?.header)) return id ?? current?.header?.id;
    while (current?.header?.parentSession && !seen.has(current.header.parentSession)) {
      seen.add(current.header.parentSession);
      id = current.header.parentSession;
      // La raíz recordada manda aunque la sesión del padre ya no esté viva.
      const knownRoot = lineageRoots.get(id);
      if (knownRoot !== undefined) return knownRoot;
      const next = sessions?.get?.(id);
      if (!next) break;
      if (isRootForkHeader(next.header)) return id;
      current = next;
    }
    return id;
  }

  /** Anota de quién cuelga una sesión hija para poder resolver su raíz aunque el padre se deseche. */
  function rememberLineage(sessionId, parentSessionId, header) {
    if (typeof sessionId !== 'string' || !sessionId) return;
    const parent = typeof parentSessionId === 'string' && parentSessionId ? parentSessionId : undefined;
    const root = header?.isSeeded === true && !isSubagentHeader(header)
      ? sessionId
      : parent === undefined ? sessionId : (lineageRoots.get(parent) ?? parent);
    lineageRoots.set(sessionId, root);
    capTracked(lineageRoots, NESTED_MODES_MAX);
  }

  function resolveRootAgent(agent) {
    const rootId = resolveRootSessionId(agent);
    const agents = ctx?.get?.('agents') ?? agent?.ctx?.get?.('agents');
    if (rootId && agents?.get) {
      const found = agents.get(rootId);
      if (found) return found;
    }
    return undefined;
  }

  function getNestedSubagentsMode(agentOrSessionId) {
    const id = typeof agentOrSessionId === 'string'
      ? agentOrSessionId
      : (resolveRootSessionId(agentOrSessionId) ?? agentOrSessionId?.id);
    if (id && nestedSubagentModes.has(id)) return nestedSubagentModes.get(id);
    if (typeof agentOrSessionId === 'object' && agentOrSessionId?.id && nestedSubagentModes.has(agentOrSessionId.id)) {
      return nestedSubagentModes.get(agentOrSessionId.id);
    }
    return fallbackNestedMode;
  }

  function setNestedSubagentsMode(sessionId, mode) {
    if (!['allow', 'ask', 'deny'].includes(mode)) {
      throw new Error('Uso: setNestedSubagentsMode(sessionId, "allow" | "ask" | "deny")');
    }
    if (!sessionId) {
      fallbackNestedMode = mode;
      return fallbackNestedMode;
    }
    nestedSubagentModes.set(sessionId, mode);
    capTracked(nestedSubagentModes, NESTED_MODES_MAX);
    return mode;
  }

  function isAcceptEditsEnabled(agent) {
    if (!agent?.id) return false;
    if (acceptEditsSessions.has(agent.id)) return true;
    const rootId = resolveRootSessionId(agent);
    return Boolean(rootId && acceptEditsSessions.has(rootId));
  }

  function setAcceptEdits(sessionId, enabled) {
    if (!sessionId) return false;
    if (enabled) {
      acceptEditsSessions.add(sessionId);
      capTracked(acceptEditsSessions, ACCEPT_EDITS_SESSIONS_MAX);
    } else acceptEditsSessions.delete(sessionId);
    return acceptEditsSessions.has(sessionId);
  }

  /** @param {string} agentId @param {{allowedPaths?: string[], cwd?: string}} [scope] */
  function setSubagentScope(agentId, { allowedPaths = [], cwd } = {}) {
    subagentScopes.set(agentId, {
      cwd,
      patterns: allowedPaths.map((p) => ({
        raw: p,
        regex: globToRegExp(String(p).replace(/\\/g, '/'), true),
      })),
    });
  }

  function setSubagentPlanMode(agentId, enabled = true) {
    if (enabled) subagentPlanModes.add(agentId);
    else subagentPlanModes.delete(agentId);
  }

  function addWebDomainRule(effect, pattern) {
    if (!['allow', 'deny', 'ask'].includes(effect) || typeof pattern !== 'string' || !pattern.trim()) {
      throw new Error('Uso: addWebDomainRule(allow|deny|ask, domain:<host>)');
    }
    domainRules.push({ effect, tool: 'web_fetch', pattern: pattern.trim() });
  }

  function logDecision(entry) {
    const record = { ...entry, at: Date.now() };
    decisionLog.push(record);
    if (decisionLog.length > 500) decisionLog.shift();
    return record;
  }

  function clearFileOwnershipForRoot(rootSessionId) {
    fileOwnersByRoot.delete(rootSessionId);
  }

  /**
   * Libera los archivos que reservó UN agente (raíz o subagente) al terminar su turno (E17).
   * La reserva vive por raíz (`fileOwnersByRoot`), pero el dueño termina antes: sin esto el archivo de
   * un subagente ya terminado bloqueaba a cualquier subagente posterior del mismo turno de la raíz.
   * @param {string} agentId
   */
  function releaseFileOwnershipForAgent(agentId) {
    if (typeof agentId !== 'string' || !agentId) return;
    for (const [rootId, owners] of fileOwnersByRoot) {
      for (const [fileKey, owner] of owners) {
        if (owner === agentId) owners.delete(fileKey);
      }
      if (owners.size === 0) fileOwnersByRoot.delete(rootId);
    }
  }

  async function preExecute(exec, next) {
    const agent = exec?.agent;
    const agentId = agent?.id;
    const parentId = agent?.session?.header?.parentSession;
    const rootId = resolveRootSessionId(agent) ?? agentId ?? 'global';
    const isSubagent = isSubagentHeader(agent?.session?.header);

    // The host filters inherited tools, but its per-agent model-selection tools
    // are registered on the child's own layer. Enforce a read-only descriptor
    // before the nested-delegation approval flow can grant an escape route.
    const readOnlyDenial = readOnlyScopeReason(agent, exec?.name, ctx);
    if (readOnlyDenial) {
      logDecision({ agentId, parentId, rootId, tool: exec?.name, effect: 'deny', reason: readOnlyDenial, inherited: true });
      return { kind: 'deny', reason: readOnlyDenial };
    }

    // Anti-SSRF: impide que el navegador del agente abra el origen propio de CLDESH.
    if (isBrowserToolName(exec?.name) && (exec.name !== 'show_pane' || exec?.arguments?.pane === 'browser')) {
      const dshPort = resolveDshListeningPort(ctx ?? agent?.ctx, configuredDshPort);
      const args = exec?.arguments ?? {};
      const action = String(args.action ?? '').toLowerCase();
      const sessionKey = args.session ?? 'current';
      const tabId = args.tabId;

      const family = browserToolFamily(exec.name);
      if (family === 'session' && action === 'stop') {
        markBrowserSessionDshTainted(rootId, sessionKey, tabId, false, { clearGlobal: true });
      } else {
        const candidateUrls = extractBrowserCandidateUrls(exec);
        const offendingUrl = candidateUrls.find((u) => isDshSelfOriginUrl(u, dshPort));
        if (offendingUrl !== undefined) {
          if (exec.name !== 'show_pane') markBrowserSessionDshTainted(rootId, sessionKey, tabId, true);
          logDecision({
            agentId,
            parentId,
            rootId,
            tool: exec.name,
            target: offendingUrl,
            effect: 'deny',
            reason: DSH_SELF_ORIGIN_DENIAL,
            inherited: isSubagent,
          });
          return { kind: 'deny', reason: DSH_SELF_ORIGIN_DENIAL };
        }

        // If this is a navigation or session start to a non-DSH URL, clear taint on this session/tab
        // (creating a new safe tab does not clear taint on an already tainted tab/session).
        const isStartingOrNavigatingToSafeUrl = candidateUrls.length > 0 && (
          (family === 'session' && (action === 'start' || !action))
          || (family === 'page' && (action === 'navigate' || action === 'goto' || !action))
          || family === 'navigate'
          || family === 'goto'
          || exec.name === 'session.start'
          || exec.name === 'page.navigate'
        );
        if (isStartingOrNavigatingToSafeUrl) {
          markBrowserSessionDshTainted(rootId, sessionKey, tabId, false, { clearGlobal: true });
        } else if (exec.name !== 'sidebar_open' && exec.name !== 'show_pane' && isBrowserSessionDshTainted(rootId, sessionKey, tabId)) {
          logDecision({
            agentId,
            parentId,
            rootId,
            tool: exec.name,
            target: `session:${sessionKey}`,
            effect: 'deny',
            reason: DSH_SELF_ORIGIN_DENIAL,
            inherited: isSubagent,
          });
          return { kind: 'deny', reason: DSH_SELF_ORIGIN_DENIAL };
        }
      }
    }

    // Reserva E17 creada por ESTA llamada (si la escritura se deniega aguas abajo, no debe bloquear).
    let e17Reserved;
    // 1. E27: Subagent in plan mode cannot mutate files
    if (FILE_MUTATION_TOOLS.has(exec?.name)) {
      const targetPath = resolveExecFilePath(ctx, exec);
      if (targetPath !== undefined) {
        const agentPreset = agent?.session?.header?.agentPreset;
        const inPlan = subagentPlanModes.has(agentId)
          || agentPreset === 'plan'
          || agentPreset === 'explore'
          || /you are a planner|do not edit anything|you are in plan mode/i.test(String(agent?.options?.persona ?? ''));
        if (inPlan) {
          const reason = 'regla: subagente en modo plan no puede editar archivos (E27)';
          logDecision({ agentId, parentId, rootId, tool: exec.name, target: targetPath, effect: 'deny', reason, inherited: false });
          return { kind: 'deny', reason };
        }

        // E18, alcance de archivos: la raíz es `header.cwd` (inmutable) para que `working_directory cd ..` no la
        // mueva; `sessionCwd` es respaldo sin cabecera. La ruta del archivo se resuelve contra el cwd vigente.
        const scope = subagentScopes.get(agentId);
        const headerCwd = agent?.session?.header?.cwd;
        const cwd = scope?.cwd
          ?? (typeof headerCwd === 'string' && headerCwd !== '' ? headerCwd : undefined)
          ?? sessionCwd(ctx, exec);
        if (isSubagent && cwd) {
          const rel = toWorkspaceRelative(targetPath, cwd);
          const escapesWorkspace = rel.startsWith('..') || path.isAbsolute(rel);
          const outsideAllowedList = scope && scope.patterns.length > 0 && !scope.patterns.some((p) => p.regex.test(rel));
          if (escapesWorkspace || outsideAllowedList) {
            const reason = `regla: archivo "${rel}" fuera del alcance permitido del subagente (E18)`;
            logDecision({ agentId, parentId, rootId, tool: exec.name, target: rel, effect: 'deny', reason, inherited: false });
            return { kind: 'deny', reason };
          }
        }

        // 3. E17: Concurrent subagent file conflict detection (one owner per file per root turn)
        if (isSubagent && agentId) {
          const normalizedKey = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
          let owners = fileOwnersByRoot.get(rootId);
          if (!owners) {
            owners = new Map();
            fileOwnersByRoot.set(rootId, owners);
          }
          const currentOwner = owners.get(normalizedKey);
          if (currentOwner && currentOwner !== agentId) {
            const reason = `regla: conflicto de escritura concurrente en "${targetPath}" con el subagente ${currentOwner} (E17). Serializa los encargos o usa worktrees separados.\nDueño: ${currentOwner}. No reintentes en bucle: termina tu turno y avisa al chat raíz con este archivo; el dueño libera al terminar su turno, y si ya terminó, pide al raíz que reintente tras revisar.`;
            logDecision({ agentId, parentId, rootId, tool: exec.name, target: targetPath, effect: 'deny', reason, inherited: false });
            return { kind: 'deny', reason };
          }
          if (!owners.has(normalizedKey)) e17Reserved = { rootId, key: normalizedKey, agentId };
          owners.set(normalizedKey, agentId);
        }
      }
    }

    // 4. WebFetch domain rules
    if (exec?.name === 'web_fetch' && typeof exec.arguments?.url === 'string' && domainRules.length > 0) {
      const url = exec.arguments.url;
      for (const effect of ['deny', 'ask']) {
        const match = domainRules.find((r) => r.effect === effect && matchWebFetchPattern(r.pattern, url));
        if (match) {
          const reason = `regla: ${match.pattern}`;
          logDecision({ agentId, parentId, rootId, tool: 'web_fetch', target: url, effect, reason, inherited: isSubagent });
          return { kind: effect, reason };
        }
      }
      if (domainRules.some((r) => r.effect === 'allow' && matchWebFetchPattern(r.pattern, url))) {
        logDecision({ agentId, parentId, rootId, tool: 'web_fetch', target: url, effect: 'allow', reason: 'domain allow', inherited: isSubagent });
        return { kind: 'allow' };
      }
    }

    // 4.5. Nested subagent delegation gate: subagents calling more subagents with user permission
    if (isSubagent && isDelegationToolName(exec?.name)) {
      const currentDepth = resolveAgentDelegationDepth(agent);
      const nextDepth = currentDepth + 1;
      const targetDesc = exec?.arguments?.description || exec?.arguments?.model || exec?.name;

      // E21: If exceeding maxNestedDepth and no runtime subagent service is present to throw SubagentDepthError, deny here
      if (nextDepth > maxNestedDepth && !ctx?.get?.('subagents')) {
        const reason = `regla: subagent depth ${nextDepth} exceeds maxDepth ${maxNestedDepth} (E21)`;
        logDecision({ agentId, parentId, rootId, tool: exec.name, target: `${nextDepth}/${maxNestedDepth}`, effect: 'deny', reason, inherited: true });
        return { kind: 'deny', reason };
      }

      if (nextDepth <= maxNestedDepth) {
        const nestedMode = getNestedSubagentsMode(agent);
        if (nestedMode === 'deny') {
          const reason = `regla: subagentes anidados desactivados por el usuario (/nested-subagents deny) en nivel ${currentDepth}->${nextDepth}`;
          logDecision({ agentId, parentId, rootId, tool: exec.name, target: String(targetDesc), effect: 'deny', reason, inherited: true });
          return { kind: 'deny', reason };
        }
        if (nestedMode === 'allow') {
          logDecision({ agentId, parentId, rootId, tool: exec.name, target: String(targetDesc), effect: 'allow', reason: 'mode:nestedSubagents', inherited: true });
        } else if (agentId && nestedRefusals.has(agentId)) {
          const reason = `regla: ${nestedRefusals.get(agentId)} (ya se pidió en este subagente). ${NESTED_REFUSAL_ADVICE}`;
          logDecision({ agentId, parentId, rootId, tool: exec.name, target: String(targetDesc), effect: 'deny', reason, inherited: true });
          return { kind: 'deny', reason };
        } else {
          // Mode is 'ask': prompt the user on the root parent session via relaySubagentQuestion;
          // if no answerer is available (NO_PROVIDER, CALLER_NOT_LIVE, or timeout), always deny.
          const OPT_ONCE = 'Permitir una vez';
          const OPT_SESSION = 'Permitir siempre en esta sesión';
          const OPT_DENY = 'Rechazar';
          const rootAgent = resolveRootAgent(agent);
          const callerLabel = resolveSubagentDisplayLabel(agent);
          const relayed = await relaySubagentQuestion({
            subagent: agent,
            parent: rootAgent,
            header: 'Subagente anidado',
            question: `[nivel ${currentDepth}→${nextDepth}] solicita lanzar otro subagente (${exec.name}: "${targetDesc}"). ¿Lo permites?`,
            options: [
              { label: OPT_ONCE, description: 'Autoriza únicamente este subagente anidado.' },
              { label: OPT_SESSION, description: 'Autoriza todos los subagentes anidados (hasta maxDepth) en esta sesión.' },
              { label: OPT_DENY, description: 'Bloquea este subagente anidado.' },
            ],
            timeoutMs: nestedApprovalTimeoutMs,
          });
          const selected = relayed.status === 'answered' ? relayed.selected?.[0] : undefined;
          if (selected === OPT_SESSION) {
            if (rootId) nestedSubagentModes.set(rootId, 'allow');
            recordRootPermissionNote(
              rootId,
              rootAgent,
              `[Permiso de subagente anidado: permitido siempre en esta sesión por el usuario para el subagente "${callerLabel}" (nivel ${currentDepth}→${nextDepth} · ${exec.name}: "${targetDesc}")]`,
            );
            logDecision({ agentId, parentId, rootId, tool: exec.name, target: String(targetDesc), effect: 'allow', reason: 'user:nested_allow_session', inherited: true });
          } else if (selected === OPT_ONCE) {
            recordRootPermissionNote(
              rootId,
              rootAgent,
              `[Permiso de subagente anidado: permitido una vez por el usuario para el subagente "${callerLabel}" (nivel ${currentDepth}→${nextDepth} · ${exec.name}: "${targetDesc}")]`,
            );
            logDecision({ agentId, parentId, rootId, tool: exec.name, target: String(targetDesc), effect: 'allow', reason: 'user:nested_allow_once', inherited: true });
          } else {
            const decisionKind = relayed.status === 'expired' ? 'expirado sin respuesta' : 'rechazado por el usuario';
            recordRootPermissionNote(
              rootId,
              rootAgent,
              `[Permiso de subagente anidado: ${decisionKind} para el subagente "${callerLabel}" (nivel ${currentDepth}→${nextDepth} · ${exec.name}: "${targetDesc}")]`,
            );
            const refusal = relayed.status === 'expired'
              ? `subagente anidado (${exec.name}) no autorizado (${relayed.message || 'sin respuesta'})`
              : `subagente anidado (${exec.name}) rechazado por el usuario`;
            if (agentId && relayed.status === 'expired') {
              nestedRefusals.set(agentId, refusal);
              capTracked(nestedRefusals, NESTED_REFUSALS_MAX);
            }
            const reason = `regla: ${refusal}. ${NESTED_REFUSAL_ADVICE}`;
            logDecision({ agentId, parentId, rootId, tool: exec.name, target: String(targetDesc), effect: 'deny', reason, inherited: true });
            return { kind: 'deny', reason };
          }
        }
      }
    }

    // 5. Run downstream pre-execute listeners (including dsh-permission-rules!)
    const releaseE17 = () => {
      if (!e17Reserved) return;
      const owners = fileOwnersByRoot.get(e17Reserved.rootId);
      if (owners?.get(e17Reserved.key) === e17Reserved.agentId) owners.delete(e17Reserved.key);
      e17Reserved = undefined;
    };
    let downstream;
    try {
      downstream = await next();
    } catch (err) {
      releaseE17();
      throw err;
    }

    if (downstream && typeof downstream === 'object' && 'kind' in downstream) {
      // La reserva E17 creada por esta llamada no debe bloquear si la escritura se deniega aguas abajo.
      if (downstream.kind === 'deny' || downstream.kind === 'ask') releaseE17();
      logDecision({
        agentId,
        parentId,
        rootId,
        tool: exec?.name,
        target: resolveExecFilePath(ctx, exec) ?? exec?.arguments?.command ?? '',
        effect: downstream.kind,
        reason: downstream.reason ?? 'downstream',
        inherited: isSubagent,
      });
      return downstream;
    }

    // 6. F5 acceptEdits mode: if downstream did not deny/ask and acceptEdits is enabled for this session (or its parent),
    // automatically allow workspace file edits (`write`, `edit`, `str_replace_editor`).
    if (FILE_MUTATION_TOOLS.has(exec?.name) && isAcceptEditsEnabled(agent)) {
      const targetPath = resolveExecFilePath(ctx, exec);
      const cwd = sessionCwd(ctx, exec);
      if (targetPath && cwd) {
        const rel = toWorkspaceRelative(targetPath, cwd);
        if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
          logDecision({ agentId, parentId, rootId, tool: exec.name, target: rel, effect: 'allow', reason: 'mode:acceptEdits', inherited: isSubagent });
          return { kind: 'allow' };
        }
      }
    }

    return downstream;
  }

  /**
   * Relay a subagent question to the parent and user with clean timeout expiration (E15).
   */
  /** @param {{subagent: any, parent?: any, question: string, header?: string, options?: Array<{label: string, description?: string}>, timeoutMs?: number, askUserFn?: (request: any) => Promise<any>}} request */
  async function relaySubagentQuestion({
    subagent,
    parent,
    question,
    header = 'Pregunta de subagente',
    options = [],
    timeoutMs = 15_000,
    askUserFn,
  }) {
    const parentTarget = parent ?? resolveRootAgent(subagent) ?? (subagent?.session?.header?.parentSession ? ctx?.get?.('agents')?.get?.(subagent.session.header.parentSession) : undefined);
    const askImpl = askUserFn ?? defaultAskUserFn ?? ((qReq) => ctx?.get?.('userQuestions')?.ask?.(qReq));
    if (typeof askImpl !== 'function') {
      return {
        status: 'expired',
        selected: [],
        parentNotified: Boolean(parentTarget),
        message: 'Canal de preguntas no disponible; la pregunta del subagente expiró limpio (E15).',
      };
    }

    const controller = new AbortController();
    // Carrera contra el reloj: si el canal de preguntas ignora `signal`, esperar sólo la respuesta deja
    // el turno del hijo colgado para siempre y el plazo de E15 no se cumple.
    const expired = new Promise((_resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
    });
    expired.catch(() => {});
    const timer = setTimeout(() => {
      controller.abort(new Error('subagent question timed out'));
    }, timeoutMs);

    try {
      const qId = `subagent-q-${randomUUID()}`;
      const displayLabel = resolveSubagentDisplayLabel(subagent);
      const response = await Promise.race([askImpl({
        agent: parentTarget ?? subagent,
        signal: controller.signal,
        questions: [
          {
            id: qId,
            header,
            question: `[Subagente ${displayLabel}] ${question}`,
            options: options.map((opt) => (typeof opt === 'string' ? { label: opt, description: opt } : opt)),
            multiSelect: false,
          },
        ],
      }), expired]);
      const item = response?.answers?.find?.((a) => a.id === qId) ?? response?.answers?.find?.((a) => a.id === 'subagent-q');
      return {
        status: 'answered',
        selected: item?.selected ?? [],
        parentNotified: true,
      };
    } catch (error) {
      // Sólo el reloj abortando es un plazo vencido de verdad. Cualquier otro fallo del canal
      // (sin proveedor de preguntas, petición rechazada) se informa con su motivo: antes se decía
      // «expiró tras Xms sin respuesta», que manda a esperar algo que nunca llegó a preguntarse.
      const timedOut = controller.signal.aborted;
      const detail = sanitizeDiagnostic(error instanceof Error ? error.message : String(error ?? ''), 300);
      return {
        status: 'expired',
        selected: [],
        parentNotified: true,
        message: timedOut
          ? `La pregunta del subagente expiró tras ${timeoutMs}ms sin respuesta (E15).`
          : `No se pudo entregar la pregunta del subagente (E15): ${detail || 'el canal falló sin motivo'}. Sin respuesta se rechaza el pedido.`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    preExecute,
    onToolResult,
    recordBrowserSessionUrl,
    isBrowserSessionDshTainted,
    setSubagentLabel,
    resolveSubagentDisplayLabel,
    consumeRootPermissionNotes,
    getRootPermissionNotes,
    setAcceptEdits,
    isAcceptEditsEnabled,
    getNestedSubagentsMode,
    setNestedSubagentsMode,
    resolveRootSessionId,
    rememberLineage,
    resolveRootAgent,
    setSubagentScope,
    setSubagentPlanMode,
    addWebDomainRule,
    clearFileOwnershipForRoot,
    releaseFileOwnershipForAgent,
    releaseSubagentState,
    forgetSession,
    /** Ocupación de las tablas por sesión: diagnóstico y pruebas de poda (no expone contenidos). */
    sessionStateCounts: () => ({
      labels: subagentLabels.size,
      taintedBrowserSessions: taintedBrowserSessions.size,
      acceptEditsSessions: acceptEditsSessions.size,
      nestedSubagentModes: nestedSubagentModes.size,
      nestedRefusals: nestedRefusals.size,
      subagentScopes: subagentScopes.size,
      subagentPlanModes: subagentPlanModes.size,
    }),
    relaySubagentQuestion,
    decisions: () => [...decisionLog],
  };
}
