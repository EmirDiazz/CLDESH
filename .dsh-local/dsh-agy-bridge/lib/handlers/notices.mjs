// Avisos y formularios: dsh_notifications, dsh_acknowledge, dsh_delivery_status, dsh_watcher_status
// y dsh_respond. Leer no acusa; acusar no responde.
import { resolveDshBase } from '../base-url.mjs';
import { inspectProjectWatcher } from '../watcher-service.mjs';
import { fail, ok } from '../mcp-result.mjs';

/** @param {import('./deps.mjs').BridgeDeps} deps */
export function noticeHandlers({ env, pickCwd, rememberProject, requireConsumer, requireMonitor }) {
  return {
    async dsh_notifications(args) {
      const project = pickCwd(args);
      const watcher = requireMonitor(project);
      const options = { after: args.after, limit: args.limit ?? 100, waitMs: (args.wait_seconds ?? 0) * 1000, consumerId: requireConsumer(args) };
      const value = typeof watcher.deliver === 'function' ? await watcher.deliver(options) : await watcher.read({ ...options, after: args.after ?? 0 });
      rememberProject(args, project);
      const page = { ...value, cwd: project };
      return ok(JSON.stringify(page), page);
    },
    dsh_acknowledge(args) {
      const watcher = requireMonitor(pickCwd(args));
      if (typeof watcher.acknowledge !== 'function') return fail('El vigía no ofrece acuses verificables.');
      const receipt = watcher.acknowledge(requireConsumer(args), args.delivery_id);
      return ok('Lote confirmado como leído por este consumidor. Este acuse no responde ni resuelve sus preguntas.', receipt);
    },
    dsh_delivery_status(args) {
      const watcher = requireMonitor(pickCwd(args));
      if (typeof watcher.receipt !== 'function') return fail('El vigía no ofrece acuses verificables.');
      const receipt = watcher.receipt(requireConsumer(args));
      return ok(JSON.stringify(receipt), receipt);
    },
    dsh_watcher_status(args) {
      const project = pickCwd(args);
      const status = inspectProjectWatcher({ cwd: project, base: env.DSH_WEB_URL ?? resolveDshBase({ env }), stateDir: env.DSH_BRIDGE_STATE_DIR });
      return ok(JSON.stringify(status), { ...status, cwd: project });
    },
    async dsh_respond(args) {
      const result = await requireMonitor(pickCwd(args)).respond({ sessionId: args.session_id, eventId: args.event_id, answer: args.value });
      return ok(JSON.stringify(result), result);
    },
  };
}
