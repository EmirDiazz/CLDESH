// Ocupación del contexto de una sesión para /context: medición exacta del host si existe, si no la
// última muestra válida o una estimación declarada.
import { extractEventUsage } from './usage-accounting.js';

/** Concordancia mínima para los textos generados: 1 evento / N eventos. */
const pluralize = (count, one, many) => `${count} ${count === 1 ? one : many}`;

export function readSessionContextMetrics(ctx, agent) {
  const session = agent?.session;
  const projections = (typeof ctx?.get === 'function' ? ctx.get('sessionProjections') : ctx?.sessionProjections)
    ?? agent?.ctx?.get?.('sessionProjections');
  let pressure;
  let breakdown;
  if (projections && session) {
    try {
      const snap = projections.snapshot?.(session, ['contextPressure', 'contextBreakdown'])?.values;
      pressure = snap?.contextPressure ?? projections.stateOf?.(session, 'contextPressure');
      breakdown = snap?.contextBreakdown ?? projections.stateOf?.(session, 'contextBreakdown')?.breakdown;
    } catch { /* fallback below */ }
  }
  if (!pressure && session?.contextPressure) pressure = session.contextPressure;
  if (!breakdown && session?.contextBreakdown) breakdown = session.contextBreakdown;

  // La proyección ya dice cuánto ocupa y cómo se reparte. /context no necesita copiar el log.
  const knownUsed = pressure?.projectedTokens !== undefined ? pressure.projectedTokens : pressure?.pressureTokens;
  const knownWindow = pressure?.contextWindow;
  if (breakdown && typeof knownUsed === 'number' && knownUsed > 0 && typeof knownWindow === 'number' && knownWindow > 0) {
    const pct = Math.min(100, Math.round((knownUsed / knownWindow) * 100));
    const freeTokens = Math.max(0, knownWindow - knownUsed);
    const sysTools = (breakdown.systemTokens ?? 0) + (breakdown.toolsTokens ?? 0);
    const msgs = breakdown.messageTokens ?? 0;
    return {
      exact: true,
      used: knownUsed,
      contextWindow: knownWindow,
      pct,
      freeTokens,
      systemAndToolsTokens: sysTools,
      messageTokens: msgs,
      text: `Contexto de sesión: ${knownUsed} / ${knownWindow} tokens (ctx ${pct}%) · Desglose: sistema+herramientas ${sysTools} tok · mensajes ${msgs} tok · libre ${freeTokens} tok. Usa /compact para reducir.`,
    };
  }

  const events = session?.snapshotEvents?.() ?? [];
  const hasConversationHistory = events.some((ev) => ['user/message', 'assistant/message', 'tool/call', 'tool/result'].includes(ev?.type));
  if (!pressure || (pressure.projectedTokens === undefined && pressure.pressureTokens === undefined)) {
    let contextWindow = pressure?.contextWindow;
    let pressureTokens;
    for (const ev of events) {
      if (ev?.type === 'request/context' && typeof ev.data?.contextWindow === 'number') {
        contextWindow = ev.data.contextWindow;
      }
      const u = extractEventUsage(ev);
      if (u) {
        pressureTokens = (Number(u.inputTokens ?? u.uncachedInputTokens ?? 0) || 0)
          + (Number(u.cacheReadTokens ?? 0) || 0)
          + (Number(u.cacheWriteTokens ?? 0) || 0);
      }
    }
    if (pressureTokens !== undefined || contextWindow !== undefined) {
      pressure = { ...pressure, ...(pressureTokens !== undefined ? { pressureTokens } : {}), ...(contextWindow !== undefined ? { contextWindow } : {}) };
    }
  }

  let estimatedBreakdown = false;
  if (!breakdown) {
    estimatedBreakdown = true;
    let systemTokens = 0;
    let toolsTokens = 0;
    let messageTokens = 0;
    const reqHeader = session?.requestHeader?.();
    if (Array.isArray(reqHeader?.tools) && reqHeader.tools.length > 0) {
      toolsTokens = Math.ceil(JSON.stringify(reqHeader.tools).length / 4) + 4;
    }
    for (const ev of events) {
      if (ev?.type === 'system/message') {
        systemTokens = Math.ceil(JSON.stringify(ev.data ?? '').length / 4);
      } else if (ev?.type === 'user/message' || ev?.type === 'assistant/message' || ev?.type === 'tool/call' || ev?.type === 'tool/result') {
        messageTokens += Math.ceil(JSON.stringify(ev.data ?? '').length / 4);
      }
    }
    breakdown = { systemTokens, toolsTokens, messageTokens };
  }

  let used = pressure?.projectedTokens !== undefined ? pressure.projectedTokens : pressure?.pressureTokens;
  const contextWindow = pressure?.contextWindow;
  if (typeof used === 'number' && used > 0 && typeof contextWindow === 'number' && contextWindow > 0) {
    const pct = Math.min(100, Math.round((used / contextWindow) * 100));
    const freeTokens = Math.max(0, contextWindow - used);
    const sysTools = (breakdown?.systemTokens ?? 0) + (breakdown?.toolsTokens ?? 0);
    const msgs = breakdown?.messageTokens ?? 0;
    const estTag = estimatedBreakdown ? ' (desglose estimado)' : '';
    return {
      exact: true,
      used,
      contextWindow,
      pct,
      freeTokens,
      systemAndToolsTokens: sysTools,
      messageTokens: msgs,
      text: `Contexto de sesión: ${used} / ${contextWindow} tokens (ctx ${pct}%) · Desglose${estTag}: sistema+herramientas ${sysTools} tok · mensajes ${msgs} tok · libre ${freeTokens} tok. Usa /compact para reducir.`,
    };
  }

  // A zero sample after existing conversation history can be an unmeasured or
  // failed request. Recover the last positive provider sample only when no
  // model/window change or compaction has made it stale, and label it as an
  // estimate rather than current exact occupancy.
  if (used === 0 && hasConversationHistory && typeof contextWindow === 'number' && contextWindow > 0) {
    let route;
    let routeVersion = 0;
    let compactionVersion = 0;
    let previousPositive;
    for (const ev of events) {
      if (ev?.type === 'request/context') {
        const nextRoute = ev.data ?? {};
        if (JSON.stringify(nextRoute) !== JSON.stringify(route)) routeVersion++;
        route = nextRoute;
      }
      if (typeof ev?.type === 'string' && ev.type.startsWith('compaction/')) compactionVersion++;
      const sample = extractEventUsage(ev);
      if (!sample) continue;
      const sampleTokens = (Number(sample.inputTokens ?? sample.uncachedInputTokens ?? 0) || 0)
        + (Number(sample.cacheReadTokens ?? 0) || 0)
        + (Number(sample.cacheWriteTokens ?? 0) || 0);
      if (sampleTokens > 0) {
        previousPositive = {
          tokens: sampleTokens,
          contextWindow: route?.contextWindow,
          route: route ? JSON.stringify(route) : undefined,
          routeVersion,
          compactionVersion,
        };
      }
    }
    if (previousPositive
      && previousPositive.contextWindow === contextWindow
      && previousPositive.route !== undefined
      && previousPositive.routeVersion === routeVersion
      && previousPositive.compactionVersion === compactionVersion
      && previousPositive.route === JSON.stringify(route)) {
      used = previousPositive.tokens;
      const pct = Math.min(100, Math.round((used / contextWindow) * 100));
      const freeTokens = Math.max(0, contextWindow - used);
      const sysTools = (breakdown?.systemTokens ?? 0) + (breakdown?.toolsTokens ?? 0);
      const msgs = breakdown?.messageTokens ?? 0;
      return {
        exact: false,
        estimated: true,
        used,
        contextWindow,
        pct,
        freeTokens,
        systemAndToolsTokens: sysTools,
        messageTokens: msgs,
        text: `Contexto estimado: ~${used} / ${contextWindow} tokens (ctx ${pct}%; última muestra válida, puede haber cambiado) · Desglose: sistema+herramientas ${sysTools} tok · mensajes ${msgs} tok · libre estimado ${freeTokens} tok. Usa /compact para reducir.`,
      };
    }
  }

  // A zero with no conversational surface is a legitimate fresh context. Once
  // messages exist, zero is absence of a reliable measurement, not 0% used.
  if (used === 0 && !hasConversationHistory && typeof contextWindow === 'number' && contextWindow > 0) {
    const sysTools = (breakdown?.systemTokens ?? 0) + (breakdown?.toolsTokens ?? 0);
    const msgs = breakdown?.messageTokens ?? 0;
    return {
      exact: true, used: 0, contextWindow, pct: 0, freeTokens: contextWindow,
      systemAndToolsTokens: sysTools, messageTokens: msgs,
      text: `Contexto de sesión: 0 / ${contextWindow} tokens (ctx 0%) · Sin historial conversacional; desglose ${estimatedBreakdown ? 'estimado' : 'disponible'}.`,
    };
  }

  const sysTools = (breakdown?.systemTokens ?? 0) + (breakdown?.toolsTokens ?? 0);
  const msgs = breakdown?.messageTokens ?? 0;
  const approxChars = JSON.stringify(events).length;
  const approxTokens = (sysTools + msgs) > 0 ? (sysTools + msgs) : Math.ceil(approxChars / 4);
  const freePart = typeof contextWindow === 'number' && contextWindow > 0
    ? ` · libre ~${Math.max(0, contextWindow - approxTokens)} tok (ventana ${contextWindow})`
    : '';
  return {
    exact: false,
    used: approxTokens,
    contextWindow: contextWindow ?? null,
    pct: typeof contextWindow === 'number' && contextWindow > 0 ? Math.min(100, Math.round((approxTokens / contextWindow) * 100)) : null,
    systemAndToolsTokens: sysTools,
    messageTokens: msgs,
    text: `Contexto de sesión: ~${approxTokens} tokens estimados en ${pluralize(events.length, 'evento', 'eventos')} (estimado, sin petición previa reportada · sistema+herramientas ~${sysTools} tok · mensajes ~${msgs} tok${freePart}). Usa /compact para reducir.`,
  };
}
