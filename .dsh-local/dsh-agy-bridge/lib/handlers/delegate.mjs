// dsh_delegate: encarga una tarea al chat raíz del proyecto y espera su cierre correlacionado.
import { randomUUID } from 'node:crypto';
import { readHandoff } from '../context.mjs';
import { turnResult, questionAtEnd, DEFAULT_HISTORY_READ_TIMEOUT_MS } from '../dsh-client.mjs';
import { sessionIdFromHandoff } from '../session-affinity.mjs';
import { REPOSITORY_WRITE_BOUNDARY, selectAndVerifyModel } from '../session-controls.mjs';
import { externalRequestIdV2 } from '../agent-identity.mjs';
import { BRIDGE_FLASH_POLICY, requestedBridgePreset } from '../../../dsh-subagent-routing/lib/bridge-model-contract.js';
import { AGENT_HINTS, DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S, clipResult } from '../tools-schema.mjs';
import { errorResult, fail, ok } from '../mcp-result.mjs';
import { classifySlash, parseSlash, readCommandCatalog } from '../slash-commands.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function waitForSignal(operation, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', abort);
    const abort = () => { cleanup(); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(operation).then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
    if (signal.aborted) abort();
  });
}

/** @param {import('./deps.mjs').BridgeDeps} deps */
export function createDelegate({ client, env, sessions, pickCwd, pickConsumer, rememberProject, declaredIdentity, monitor, pollMs, log, delegations, secrets }) {
  return async function delegate(args) {
    if (Object.hasOwn(args, 'request_id') && (typeof args.request_id !== 'string' || !args.request_id)) throw new Error('request_id debe ser texto no vacío.');
    const requestId = args.request_id ?? externalRequestIdV2(randomUUID(), declaredIdentity(args), 'task');
    let sessionId = typeof args.session_id === 'string' ? args.session_id.trim() : null;
    const projectCwd = pickCwd(args);
    const location = { cwd: projectCwd, sessionId };
    let verifiedPreset;
    const identity = () => ({ sessionId, requestId, location: { ...location, sessionId }, ...(verifiedPreset ? { agentPreset: verifiedPreset, modelPolicy: BRIDGE_FLASH_POLICY } : {}) });
    let submitted = false;
    try {
      const task = typeof args.task === 'string' ? args.task.trim() : '';
      if (!task) return fail('Falta "task".', identity());
      if (Object.hasOwn(args, 'session_id') && !sessionId) return fail('"session_id" debe ser un id de chat no vacío.', identity());
      if (Object.hasOwn(args, 'new_session') && typeof args.new_session !== 'boolean') return fail('"new_session" debe ser booleano.', identity());
      if (sessionId && args.new_session === true) return fail('"session_id" y "new_session" no se pueden usar juntos.', identity());
      const agentPreset = requestedBridgePreset(args);
      if (args.agent !== undefined && !(typeof args.agent === 'string' && args.agent in AGENT_HINTS)) return fail(`"agent" debe ser uno de: ${Object.keys(AGENT_HINTS).join(', ')}.`, identity());
      if (args.timeout_seconds !== undefined && !Number.isInteger(args.timeout_seconds)) return fail('"timeout_seconds" debe ser un número entero de segundos.', identity());
      const agent = typeof args.agent === 'string' && args.agent in AGENT_HINTS ? args.agent : 'auto';
      const timeoutS = Math.min(MAX_TIMEOUT_S, Math.max(30, Number.isInteger(args.timeout_seconds) ? args.timeout_seconds : DEFAULT_TIMEOUT_S));
      const legacy = sessionId || args.new_session === true || env.DSH_SESSION_ID ? undefined : sessionIdFromHandoff(readHandoff(projectCwd).content);
      const resolved = await sessions.resolve({ projectCwd, client, explicitId: sessionId, newSession: args.new_session === true, legacyId: legacy, ...(agentPreset ? { agentPreset } : {}) });
      sessionId = resolved.sessionId;
      if (agentPreset && resolved.agentPreset !== agentPreset) throw new Error('La resolución del chat no confirmó el preset estricto; no se envió la tarea.');
      verifiedPreset = resolved.agentPreset;
      rememberProject(args, projectCwd);
      if (resolved.workspaceId) location.workspaceId = resolved.workspaceId;
      const slash = parseSlash(task);
      if (slash) {
        const route = classifySlash(slash, await readCommandCatalog({ client, sessionId }));
        // Aquí la tarea va envuelta en instrucciones: un comando llegaría como texto. Una skill sí funciona.
        if (route.kind === 'command' || route.kind === 'interface') return fail(`La tarea empieza con /${route.name}, que es un comando: dsh_delegate lo enviaría como texto. Usa dsh_command con este session_id. Si es parte de la tarea, escribe algo antes de la barra. No se envió nada.`, { ...identity(), submitted: false, reason: 'command-as-task' });
      }
      const hint = AGENT_HINTS[agent];
      const watcher = monitor(projectCwd);
      if (watcher) {
        await watcher.start({ waitForHistory: false });
        const pending = watcher.pending();
        if ((watcher.pendingFor?.(sessionId) ?? pending.filter((p) => p.sessionId === sessionId)).length) return ok('El chat tiene preguntas pendientes. Responde con dsh_respond en esta misma sesión antes de enviar otra tarea.', { ...identity(), status: 'needs_attention', submitted: false, pending });
      }
      let modelSelection;
      if (agentPreset || typeof client.modelCatalog === 'function' || args.model !== undefined || args.reasoning_effort !== undefined || args.provider !== undefined) {
        const saved = watcher?.expectedModel?.(sessionId);
        modelSelection = await selectAndVerifyModel({ client, sessionId, provider: args.provider ?? (agentPreset ? BRIDGE_FLASH_POLICY.provider : saved?.provider) ?? 'river', modelQuery: args.model ?? (agentPreset ? BRIDGE_FLASH_POLICY.model : saved?.model) ?? 'deepseek-ai/DeepSeek-V4.1-Flash-1017', reasoningEffort: args.reasoning_effort ?? (agentPreset ? BRIDGE_FLASH_POLICY.reasoningEffort : saved?.reasoningEffort) ?? 'max' });
        watcher?.setExpectedModel?.(sessionId, modelSelection);
      }
      const text = [
        'Tarea encargada a DSH a través del puente de agentes externos. Trabaja de forma autónoma y termina con un resumen claro del resultado.',
        'Este es el chat raíz persistente del proyecto. Continúa aquí como coordinador y usa las herramientas nativas subagent_* de DSH para crear subchats bajo esta raíz; no abras otro chat raíz para esta tarea.',
        REPOSITORY_WRITE_BOUNDARY,
        'Deja los cambios listos para revisión: indica archivos, pruebas, diferencias y pendientes. Una corrección en cola no sustituye revisar antes de un commit. No asumas que el silencio aprueba decisiones.',
        modelSelection ? `Usa únicamente ${modelSelection.provider}/${modelSelection.model}, razonamiento ${modelSelection.reasoningEffort}, también al delegar. No uses Claude Code, Codex ni otros proveedores sin una autorización explícita para esta tarea.` : 'No cambies de proveedor ni delegues a cuentas de Claude Code/Codex por la palabra auto; usa el modelo configurado del chat. Si necesitas otro, consulta antes.',
        hint,
        '',
        task,
      ].filter((l) => l !== undefined).join('\n');
      await client.prompt(sessionId, text, requestId);
      submitted = true;
      delegations.remember(requestId, { sessionId, consumerId: pickConsumer(args), cwd: projectCwd });
      log(`delegada a ${sessionId} (${agent})`);
      const deadline = Date.now() + timeoutS * 1000;
      const pendingResult = (waitReason, detail) => ok(
        `Sin resultado confirmado. ${detail} No se confirma que la solicitud ${requestId} haya terminado. Fue enviada a la sesión ${sessionId}; la espera terminó sin cancelar el turno ni reenviar la tarea. Consulta esa sesión antes de decidir qué hacer después.`,
        { ...identity(), pending: true, submitted, status: 'pending', waitReason },
      );
      while (Date.now() < deadline) {
        const beforeSleep = deadline - Date.now();
        if (beforeSleep <= 0) break;
        await sleep(Math.min(pollMs, beforeSleep));
        if (Date.now() >= deadline) break;
        if (watcher) {
          const monitorRemaining = deadline - Date.now();
          if (monitorRemaining <= 0) break;
          const monitorSignal = AbortSignal.timeout(monitorRemaining);
          try {
            await waitForSignal(() => watcher.start({ waitForHistory: false }), monitorSignal);
          } catch (error) {
            if (monitorSignal.aborted && monitorSignal.reason?.name === 'TimeoutError') {
              return pendingResult('monitor-timeout', 'No se pudo completar la comprobación del monitor dentro del plazo disponible.');
            }
            throw error;
          }
          if (Date.now() >= deadline) break;
          const pending = watcher.pendingFor?.(sessionId) ?? watcher.pending();
          if (pending.length) return ok('DSH necesita respuestas. Lee todos los pedidos pendientes y usa dsh_respond en la sesión indicada; no crees otra sesión ni repitas la tarea.', { ...identity(), status: 'needs_attention', submitted, pending });
        }
        const readRemaining = deadline - Date.now();
        if (readRemaining <= 0) break;
        let history;
        const readSignal = AbortSignal.timeout(readRemaining);
        try {
          history = await waitForSignal(() => client.events(sessionId, {
            requestId,
            timeoutMs: Math.min(DEFAULT_HISTORY_READ_TIMEOUT_MS, readRemaining),
            signal: readSignal,
          }), readSignal);
        } catch (error) {
          if (error?.code === 'history-timeout' || readSignal.aborted && readSignal.reason?.name === 'TimeoutError') {
            return pendingResult('history-read-timeout', 'No se pudo leer el historial completo dentro del plazo disponible.');
          }
          if (error?.code === 'history-page-limit') {
            return pendingResult('history-page-limit', 'La lectura alcanzó su límite de páginas sin confirmar el turno solicitado.');
          }
          throw error;
        }
        const result = turnResult(history, requestId);
        if (result) {
          const attention = result.isError ? undefined : questionAtEnd(result.text);
          if (attention) return ok(`${result.text}\n\nPosible pregunta escrita de DSH. El turno cerró, pero no se confirma que la tarea esté resuelta. Contesta con dsh_session_send en ESTA sesión; no crees otro chat ni uses dsh_respond sin un formulario activo.`, { ...identity(), ...result, status: 'needs_attention', turnStatus: result.status, attention });
          const u = result.usage;
          const usage = `${u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens} entrada (${u.cacheReadTokens} de caché) · ${u.outputTokens} salida`;
          const body = result.isError ? `${result.cause}${result.text ? `\n\nÚltimo texto publicado antes del cierre:\n${result.text}` : ''}`
            : result.text || '(DSH completó el turno sin texto final)';
          const response = `${clipResult(body)}\n\nCLDESH · sesión ${sessionId} · solicitud ${requestId} · carpeta ${projectCwd} · ${result.steps} pasos · ${usage}`;
          return (result.isError ? fail : ok)(response, { ...identity(), ...result });
        }
      }
      // The outer wait budget is exhausted: do not make another RPC just to
      // inspect activity. This says nothing about whether native work continues.
      return pendingResult('outer-timeout', `Se agotó el plazo de ${timeoutS} s sin observar un cierre correlacionado en ${projectCwd}.`);
    } catch (error) {
      return errorResult(error, { secrets: secrets(), context: `Sesión ${sessionId ?? '(no creada)'} · solicitud ${requestId} · carpeta ${projectCwd}.`, structured: { ...identity(), submitted } });
    }
  };
}
