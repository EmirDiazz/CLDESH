// Gestión segura de cuentas de suscripción ChatGPT/Codex (dsh-codex-subscription) para agentes
// externos. Solo expone lectura de estado/cuotas y selección entre cuentas ya firmadas: nunca
// borra cuentas, nunca cierra sesión y nunca devuelve correos en texto plano ni tokens.
import { BridgeError } from './mcp-result.mjs';

export const CODEX_ACCOUNT_ACTIONS = Object.freeze(['status', 'select', 'rotate']);
export const DEFAULT_SWITCH_COOLDOWN_MS = 30_000;
export const DEFAULT_MIN_REMAINING_PERCENT = 5;

const MAX_DISPLAY_SESSIONS = 8;

/** Enmascara una dirección de correo para no filtrar direcciones personales a agentes externos. */
export function maskEmail(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const at = trimmed.indexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return trimmed;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  // Si ya viene enmascarado con puntos medios o asteriscos, conservarlo sin revelar más.
  if (/[•*]{2,}/u.test(local)) return `${local}@${domain}`;
  if (local.length <= 2) return `${local[0]}••••@${domain}`;
  return `${local[0]}••••${local[local.length - 1]}@${domain}`;
}

function sanitizeLabel(label) {
  if (typeof label !== 'string') return undefined;
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  return trimmed.includes('@') ? maskEmail(trimmed) : trimmed.slice(0, 64);
}

function projectWindow(win) {
  if (!win || typeof win !== 'object') return undefined;
  const remaining = Number(win.remainingPercent);
  const used = Number(win.usedPercent);
  const windowSeconds = Number(win.windowSeconds);
  if (!Number.isFinite(remaining) || !Number.isInteger(windowSeconds) || windowSeconds <= 0) return undefined;
  const resetsAt = Number.isSafeInteger(win.resetsAt) && win.resetsAt > 0 ? win.resetsAt : undefined;
  return {
    remainingPercent: Math.max(0, Math.min(100, Math.round(remaining))),
    ...(Number.isFinite(used) ? { usedPercent: Math.max(0, Math.min(100, Math.round(used))) } : {}),
    windowSeconds,
    ...(resetsAt !== undefined ? { resetsAt, resetsAtIso: new Date(resetsAt * 1000).toISOString() } : {}),
  };
}

function projectCredits(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { balance, unlimited } = value;
  const safeBalance = balance === null || Number.isFinite(balance)
    || (typeof balance === 'string' && balance.length <= 64 && /^-?\d+(?:\.\d+)?$/u.test(balance));
  if (!safeBalance && typeof unlimited !== 'boolean') return undefined;
  return {
    ...(safeBalance ? { balance } : {}),
    ...(typeof unlimited === 'boolean' ? { unlimited } : {}),
  };
}

function projectQuota(usage) {
  if (!usage || typeof usage !== 'object') return undefined;
  const rateLimits = Array.isArray(usage.rateLimits) ? usage.rateLimits : [];
  const primary = rateLimits.find((limit) => limit?.id === 'codex') ?? rateLimits[0];
  const windows = (Array.isArray(primary?.windows) ? primary.windows : [])
    .map(projectWindow)
    .filter(Boolean)
    .sort((a, b) => a.windowSeconds - b.windowSeconds);
  const shortWindow = windows[0];
  const weeklyWindow = windows.length > 1 ? windows[windows.length - 1] : undefined;
  const rateLimitReachedType = typeof usage.rateLimitReachedType === 'string' && usage.rateLimitReachedType
    ? usage.rateLimitReachedType
    : undefined;
  const planType = typeof usage.planType === 'string' && usage.planType ? usage.planType : undefined;
  const credits = projectCredits(usage.credits);
  return {
    planType,
    quota: {
      ...(shortWindow ? { shortWindow } : {}),
      ...(weeklyWindow ? { weeklyWindow } : {}),
      ...(rateLimitReachedType ? { rateLimitReachedType } : {}),
      ...(credits ? { credits } : {}),
    },
  };
}

/** Proyección estricta de una cuenta: descarta cualquier campo interno o sensible. */
export function projectAccount(account, usageEntry) {
  const id = typeof account?.id === 'string' ? account.id : '';
  const email = maskEmail(account?.email);
  const label = sanitizeLabel(account?.label);
  const active = account?.active === true;
  const usageError = typeof usageEntry?.error === 'string' && usageEntry.error.trim()
    ? usageEntry.error.trim().slice(0, 200)
    : undefined;
  const { planType, quota } = (usageError ? undefined : projectQuota(usageEntry?.usage)) ?? {};
  const shortRem = quota?.shortWindow?.remainingPercent;
  const weeklyRem = quota?.weeklyWindow?.remainingPercent;
  const hasKnownWindow = shortRem !== undefined || weeklyRem !== undefined;
  const exhausted = Boolean(quota?.rateLimitReachedType)
    || (shortRem !== undefined && shortRem <= 0)
    || (weeklyRem !== undefined && weeklyRem <= 0);
  const usable = !usageError && hasKnownWindow && !exhausted;
  return {
    id,
    displayName: email ?? label ?? id,
    ...(label ? { label } : {}),
    ...(email ? { email } : {}),
    active,
    ...(planType ? { planType } : {}),
    ...(quota ? { quota } : {}),
    ...(usageError ? { usageError } : {}),
    usable,
  };
}

function windowScore(account) {
  const shortRem = account?.quota?.shortWindow?.remainingPercent;
  const weeklyRem = account?.quota?.weeklyWindow?.remainingPercent;
  return {
    shortRem: typeof shortRem === 'number' ? shortRem : -1,
    weeklyRem: typeof weeklyRem === 'number' ? weeklyRem : (typeof shortRem === 'number' ? shortRem : -1),
  };
}

/** Cuenta elegible para rotación: sin error, no agotada y con ambas ventanas por encima del mínimo. */
export function meetsQuotaThreshold(account, minRemainingPercent = DEFAULT_MIN_REMAINING_PERCENT) {
  if (!account?.usable || account.usageError) return false;
  const shortRem = account.quota?.shortWindow?.remainingPercent;
  const weeklyRem = account.quota?.weeklyWindow?.remainingPercent;
  if (shortRem !== undefined && shortRem < minRemainingPercent) return false;
  if (weeklyRem !== undefined && weeklyRem < minRemainingPercent) return false;
  return shortRem !== undefined || weeklyRem !== undefined;
}

/**
 * Ordena por ventana corta y desempata por la semanal.
 * @param {ReturnType<typeof projectAccount>[]} accounts
 * @param {{ minRemainingPercent?: number, excludeId?: string }} [options]
 */
export function rankCandidateAccounts(accounts, { minRemainingPercent = DEFAULT_MIN_REMAINING_PERCENT, excludeId } = {}) {
  return accounts
    .filter((account) => account.id && account.id !== excludeId && meetsQuotaThreshold(account, minRemainingPercent))
    .sort((a, b) => {
      const sa = windowScore(a);
      const sb = windowScore(b);
      if (sb.shortRem !== sa.shortRem) return sb.shortRem - sa.shortRem;
      if (sb.weeklyRem !== sa.weeklyRem) return sb.weeklyRem - sa.weeklyRem;
      return a.id.localeCompare(b.id);
    });
}

function formatWindowSummary(label, win) {
  if (!win) return undefined;
  const reset = win.resetsAtIso ? ` (reinicia ${win.resetsAtIso})` : '';
  return `${label} ${win.remainingPercent}%${reset}`;
}

export function describeAccounts(status) {
  const accounts = status.accounts ?? [];
  if (!accounts.length) {
    return 'No hay cuentas de suscripción Codex conectadas en CLDESH.';
  }
  const active = accounts.find((a) => a.active);
  const lines = [
    `Suscripción Codex: ${accounts.length} cuenta(s); activa: ${active ? `${active.displayName} (${active.id})` : 'ninguna'}.`,
  ];
  for (const account of accounts) {
    const parts = [
      account.active ? 'ACTIVA' : 'inactiva',
      account.planType ? `plan ${account.planType}` : undefined,
      account.usageError
        ? `error cuota: ${account.usageError}`
        : [
          formatWindowSummary('5h', account.quota?.shortWindow),
          formatWindowSummary('semanal', account.quota?.weeklyWindow),
          account.quota?.credits?.unlimited === true ? 'créditos sin límite'
            : account.quota?.credits?.balance != null ? `créditos: ${account.quota.credits.balance}` : undefined,
          account.quota?.rateLimitReachedType ? `límite alcanzado (${account.quota.rateLimitReachedType})` : undefined,
        ].filter(Boolean).join(' · ') || 'cuota sin datos',
    ].filter(Boolean);
    lines.push(`- ${account.displayName} [${account.id}]: ${parts.join(' · ')}`);
  }
  if (status.usageUnavailable) {
    lines.push('Aviso: no se pudo leer la cuota en vivo; se muestra solo el listado de cuentas.');
  }
  return lines.join('\n');
}

function parseCooldownMs(env, explicit) {
  if (Number.isSafeInteger(explicit) && explicit >= 0) return explicit;
  const raw = env?.DSH_CODEX_SWITCH_COOLDOWN_MS;
  if (raw !== undefined && raw !== '') {
    const parsed = Number.parseInt(String(raw), 10);
    if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 3_600_000) return parsed;
  }
  return DEFAULT_SWITCH_COOLDOWN_MS;
}

function ensurePluginAvailable(error) {
  if (error?.code === 'http-404') {
    throw new BridgeError('El plugin dsh-codex-subscription no está disponible en este CLDESH.', 'codex-subscription-unavailable');
  }
  throw error;
}

/**
 * Controlador serializado y seguro para consultar cuotas y alternar cuentas de suscripción Codex.
 *
 * Controles de seguridad:
 * - Solo llama a status, usage/accounts y account/select (nunca remove, logout ni login).
 * - Enmascara direcciones de correo y descarta campos no permitidos.
 * - Serializa los cambios en un cerrojo (mutex) para evitar carreras entre agentes externos.
 * - Exige consumer_id para atribución y auditoría en stderr.
 * - Bloquea cambios mientras haya sesiones trabajando, salvo allow_while_running:true explícito.
 * - Aplica enfriamiento mínimo entre cambios reales para evitar oscilación entre cuentas.
 * - Verifica en la respuesta del servidor que la cuenta objetivo quedó activa.
 * @param {{ client?: Partial<Pick<ReturnType<typeof import('./dsh-client.mjs').createDshClient>, 'codexSubscriptionStatus' | 'codexSubscriptionUsageAccounts' | 'codexSubscriptionSelectAccount' | 'listSessions'>>, env?: NodeJS.ProcessEnv, log?: (message: string) => void, now?: () => number, cooldownMs?: number }} [options]
 */
export function createCodexAccountController({ client, env = process.env, log = () => {}, now = Date.now, cooldownMs } = {}) {
  const effectiveCooldownMs = parseCooldownMs(env, cooldownMs);
  let lastSwitchAt = 0;
  let queue = Promise.resolve();

  function serialized(operation) {
    const run = queue.catch(() => undefined).then(operation);
    queue = run.catch(() => undefined);
    return run;
  }

  async function fetchSnapshot({ forceRefresh = false, includeUsage = true } = {}) {
    if (typeof client?.codexSubscriptionStatus !== 'function') {
      throw new BridgeError('Este cliente DSH no soporta consultas de suscripción Codex.', 'codex-subscription-unavailable');
    }
    let rawStatus;
    try {
      rawStatus = await client.codexSubscriptionStatus();
    } catch (error) {
      ensurePluginAvailable(error);
    }
    const rawAccounts = Array.isArray(rawStatus?.accounts) ? rawStatus.accounts : [];
    let usageById = new Map();
    let usageUnavailable = false;
    if (includeUsage && rawAccounts.length > 0 && typeof client.codexSubscriptionUsageAccounts === 'function') {
      try {
        const usageResult = await client.codexSubscriptionUsageAccounts({ force: forceRefresh === true });
        const entries = Array.isArray(usageResult?.accounts) ? usageResult.accounts : [];
        usageById = new Map(entries.filter((e) => typeof e?.id === 'string').map((e) => [e.id, e]));
      } catch {
        usageUnavailable = true;
      }
    }
    const accounts = rawAccounts
      .filter((a) => typeof a?.id === 'string' && a.id)
      .map((a) => projectAccount(a, usageById.get(a.id)));
    const active = accounts.find((a) => a.active);
    return {
      authenticated: rawStatus?.authenticated === true,
      activeAccountId: active?.id ?? null,
      accounts,
      usageUnavailable,
    };
  }

  async function assertNoRunningSessions(allowWhileRunning) {
    if (allowWhileRunning === true) return [];
    if (typeof client?.listSessions !== 'function') return [];
    const items = (await client.listSessions())?.items ?? [];
    const running = items.filter((item) => item?.running === true && typeof item?.sessionId === 'string');
    if (running.length > 0) {
      const ids = running.slice(0, MAX_DISPLAY_SESSIONS).map((item) => item.sessionId);
      const extra = running.length > ids.length ? ` y ${running.length - ids.length} más` : '';
      throw new BridgeError(
        `Cambio de cuenta bloqueado por seguridad: hay ${running.length} sesión(es) trabajando (${ids.join(', ')}${extra}). Cambiar la cuenta de suscripción afecta globalmente a CLDESH.`,
        'active-sessions',
      );
    }
    return [];
  }

  function assertCooldown() {
    if (effectiveCooldownMs <= 0 || lastSwitchAt <= 0) return;
    const elapsed = now() - lastSwitchAt;
    if (elapsed >= 0 && elapsed < effectiveCooldownMs) {
      const waitSeconds = Math.ceil((effectiveCooldownMs - elapsed) / 1000);
      throw new BridgeError(
        `Cambio de cuenta en enfriamiento: espera ${waitSeconds}s antes de volver a alternar.`,
        'switch-cooldown',
      );
    }
  }

  async function performSelect({ target, previous, consumerId, allowWhileRunning, reason }) {
    if (previous?.id === target.id) {
      return {
        changed: false,
        reason: 'already-active',
        previousAccountId: previous.id,
        activeAccountId: target.id,
        activeDisplayName: target.displayName,
      };
    }
    assertCooldown();
    await assertNoRunningSessions(allowWhileRunning);
    if (typeof client?.codexSubscriptionSelectAccount !== 'function') {
      throw new BridgeError('Este cliente DSH no soporta cambiar cuentas de suscripción Codex.', 'codex-subscription-unavailable');
    }
    let after;
    try {
      after = await client.codexSubscriptionSelectAccount(target.id);
    } catch (error) {
      ensurePluginAvailable(error);
    }
    const afterAccounts = Array.isArray(after?.accounts) ? after.accounts : [];
    const verifiedActive = afterAccounts.find((a) => a?.active === true);
    if (verifiedActive?.id !== target.id) {
      throw new BridgeError(
        `No se pudo verificar el cambio a ${target.displayName} (${target.id}); cuenta activa reportada: ${verifiedActive?.id ?? 'ninguna'}.`,
        'switch-unverified',
      );
    }
    lastSwitchAt = now();
    log(`codex-account switch (${reason}) por ${consumerId}: ${previous?.id ?? 'ninguna'} -> ${target.id} (${target.displayName})`);
    return {
      changed: true,
      reason,
      previousAccountId: previous?.id ?? null,
      activeAccountId: target.id,
      activeDisplayName: target.displayName,
    };
  }

  return {
    async readStatus({ forceRefresh = false } = {}) {
      const snapshot = await fetchSnapshot({ forceRefresh, includeUsage: true });
      return {
        text: describeAccounts(snapshot),
        structured: snapshot,
      };
    },

    selectAccount({ accountId, consumerId, allowWhileRunning = false }) {
      return serialized(async () => {
        const snapshot = await fetchSnapshot({ forceRefresh: false, includeUsage: false });
        const target = snapshot.accounts.find((a) => a.id === accountId);
        if (!target) {
          throw new BridgeError(`No existe ninguna cuenta de suscripción con id "${accountId}".`, 'account-not-found');
        }
        const previous = snapshot.accounts.find((a) => a.active);
        const outcome = await performSelect({ target, previous, consumerId, allowWhileRunning, reason: 'select' });
        const text = outcome.changed
          ? `Cuenta activa cambiada a ${target.displayName} [${target.id}] (antes: ${previous ? `${previous.displayName} [${previous.id}]` : 'ninguna'}). El cambio aplica globalmente a los próximos turnos de openai-codex.`
          : `La cuenta ${target.displayName} [${target.id}] ya estaba activa; no se realizaron cambios.`;
        return { text, structured: { ...outcome, accounts: snapshot.accounts.map((a) => ({ ...a, active: a.id === target.id })) } };
      });
    },

    rotateAccount({
      consumerId,
      minRemainingPercent = DEFAULT_MIN_REMAINING_PERCENT,
      onlyIfBelowPercent,
      forceRefresh = true,
      allowWhileRunning = false,
    }) {
      return serialized(async () => {
        const snapshot = await fetchSnapshot({ forceRefresh, includeUsage: true });
        if (snapshot.accounts.length < 2) {
          return {
            text: `No se rotó: solo hay ${snapshot.accounts.length} cuenta(s) conectada(s).`,
            structured: { changed: false, reason: 'single-account', ...snapshot },
          };
        }
        if (snapshot.usageUnavailable) {
          return {
            text: 'No se rotó: no se pudo leer la cuota de las cuentas; evita cambios a ciegas.',
            structured: { changed: false, reason: 'usage-unavailable', ...snapshot },
          };
        }
        const current = snapshot.accounts.find((a) => a.active);
        if (onlyIfBelowPercent !== undefined && current && meetsQuotaThreshold(current, onlyIfBelowPercent)) {
          return {
            text: `No se rotó: la cuenta activa ${current.displayName} [${current.id}] sigue por encima de ${onlyIfBelowPercent}% (${describeAccounts(snapshot)})`,
            structured: { changed: false, reason: 'current-account-sufficient', ...snapshot },
          };
        }
        const candidates = rankCandidateAccounts(snapshot.accounts, {
          minRemainingPercent,
          excludeId: current?.id,
        });
        if (!candidates.length) {
          return {
            text: `No se rotó: ninguna otra cuenta supera el mínimo de ${minRemainingPercent}% de cuota disponible.\n${describeAccounts(snapshot)}`,
            structured: { changed: false, reason: 'no-eligible-account', ...snapshot },
          };
        }
        const preferred = onlyIfBelowPercent !== undefined
          ? candidates.filter((a) => meetsQuotaThreshold(a, onlyIfBelowPercent))
          : [];
        const best = preferred[0] ?? candidates[0];
        if (current && meetsQuotaThreshold(current, minRemainingPercent)) {
          const curScore = windowScore(current);
          const bestScore = windowScore(best);
          const triggeredByThreshold = onlyIfBelowPercent !== undefined;
          const curLimiting = Math.min(curScore.shortRem, curScore.weeklyRem);
          const bestLimiting = Math.min(bestScore.shortRem, bestScore.weeklyRem);
          const better = triggeredByThreshold
            ? (meetsQuotaThreshold(best, onlyIfBelowPercent) || bestLimiting > curLimiting)
            : (bestScore.shortRem > curScore.shortRem
              || (bestScore.shortRem === curScore.shortRem && bestScore.weeklyRem > curScore.weeklyRem));
          if (!better) {
            return {
              text: `No se rotó: la cuenta activa ${current.displayName} [${current.id}] ya tiene igual o mayor cuota que las alternativas.\n${describeAccounts(snapshot)}`,
              structured: { changed: false, reason: 'current-is-best', ...snapshot },
            };
          }
        }
        const outcome = await performSelect({
          target: best,
          previous: current,
          consumerId,
          allowWhileRunning,
          reason: 'rotate',
        });
        const updatedAccounts = snapshot.accounts.map((a) => ({ ...a, active: a.id === best.id }));
        const text = [
          `Cuenta rotada a ${best.displayName} [${best.id}] (antes: ${current ? `${current.displayName} [${current.id}]` : 'ninguna'}). El cambio aplica globalmente a los próximos turnos de openai-codex.`,
          describeAccounts({ ...snapshot, activeAccountId: best.id, accounts: updatedAccounts }),
        ].join('\n');
        return { text, structured: { ...outcome, accounts: updatedAccounts } };
      });
    },
  };
}
