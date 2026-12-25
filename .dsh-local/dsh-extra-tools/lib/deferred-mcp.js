// Envoltorio de `@deepseek-ai/dsh-mcp-client` que difiere la conexión stdio hasta `appReady`.
// `dsh-mcp-client` bloquea `apply()` hasta completar la negociación (y @modelcontextprotocol/client hace
// un sondeo previo); si monta antes de `loader.await()`, retrasa `dsh web:` varios segundos.
// Al esperar `appReady.onReady()` (con respaldo por temporizador cuando el host no provee `appReady`,
// p. ej. en verificadores aislados), `dsh web:` sale en cuanto abre el servidor y los MCP conectan detrás.
import * as mcpClient from '@deepseek-ai/dsh-mcp-client';

export const name = 'extra-tools-deferred-mcp';
export const inject = mcpClient.inject;
export const Config = mcpClient.Config;

const DEFAULT_DEFER_MS = 50;

export function createDeferredMcpApply({
  plugin = mcpClient,
  deferMs = DEFAULT_DEFER_MS,
  schedule = setTimeout,
  cancel = clearTimeout,
} = {}) {
  return function applyDeferredMcp(ctx, config) {
    let disposed = false;
    let started = false;
    /** @type {(() => void) | undefined} */
    let cancelReady;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    /** @type {{ dispose?: () => unknown } | undefined} */
    let mounted;

    const mount = () => {
      if (disposed || started) return;
      started = true;
      try {
        mounted = ctx.plugin(plugin, config);
      } catch (error) {
        try {
          ctx.logger?.warn?.('extra-tools-deferred-mcp: no se pudo montar %s: %s', config?.serverName ?? 'mcp', error?.message ?? error);
        } catch { /* sin logger */ }
      }
    };

    const scheduleMount = (delayMs) => {
      if (disposed || started || timer !== undefined) return;
      timer = schedule(() => {
        timer = undefined;
        mount();
      }, delayMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
    };

    const appReady = typeof ctx.get === 'function' ? ctx.get('appReady') : undefined;
    if (appReady && typeof appReady.onReady === 'function') {
      cancelReady = appReady.onReady(() => scheduleMount(0));
    } else {
      scheduleMount(deferMs);
    }

    ctx.effect(() => () => {
      disposed = true;
      cancelReady?.();
      cancelReady = undefined;
      if (timer !== undefined) {
        cancel(timer);
        timer = undefined;
      }
      const fiber = mounted;
      mounted = undefined;
      if (fiber && typeof fiber.dispose === 'function') return fiber.dispose();
    }, `deferred-mcp:${config?.serverName ?? 'mcp'}`);
  };
}

export const apply = createDeferredMcpApply();
