/**
 * dsh-subagent-metrics — pure fold layer (no React, no DOM).
 *
 * Everything in this file is a pure function so the node test suite can cover
 * it directly: the client bundle imports the very same source at load time.
 *
 * SOURCES OF TRUTH (no invented numbers; a missing input renders as absent):
 *
 *  - Child identity `childSessionId` comes from the delegation tool RESULT JSON
 *    that the tool itself returned: `{kind:'continuable', subagentId}` for a
 *    background continuable child, `{kind:'background', jobId, ...}` for a job
 *    run, `{kind:'foreground', runId, output}` for a foreground one-shot run.
 *    It is never derived from the parent's own stats, never guessed from the
 *    tool-call id, and never extrapolated from a sibling.
 *
 *  - Per-child step/turn/token figures come from the CHILD's own session
 *    projections, read through that child's scope:
 *      `sessionStats` → turns, steps, decodeMs, decodeTokens
 *      `tokenUsage`   → uncachedInputTokens, outputTokens, cacheReadTokens,
 *                       cacheWriteTokens (four DISJOINT provider buckets)
 *    Either projection may be absent; absence is reported as "unavailable".
 *
 *  - `tokenUsage` is billed CONSUMPTION summed over the child's whole durable
 *    log. It is NOT context occupancy: `contextPressure` is a different
 *    projection and is deliberately not read here, so a large context window
 *    can never be mistaken for consumed tokens.
 *
 *  - Cache hit is `cacheReadTokens / (uncachedInputTokens + cacheReadTokens +
 *    cacheWriteTokens)` — the three disjoint PROMPT-SIDE billing buckets only.
 *    Output tokens are not prompt-side and never enter that denominator. It is
 *    reported as unavailable rather than 0 when no billed input exists.
 *
 *  - tok/s is `decodeTokens / (decodeMs / 1000)`, i.e. provider-reported OUTPUT
 *    tokens divided by the summed decode wall time of exactly the steps that
 *    reported BOTH a decode span and an output-token count (the same numerator
 *    and denominator the stock session footer uses). It is omitted when
 *    `decodeMs` is 0 or the pair is unrecorded — never estimated from turn
 *    duration or from total tokens.
 */

/** Delegation tool names whose results open a child conversation. */
const DELEGATION_EXACT = ['subagent', 'authorized_subagent'];

/**
 * Recognize a delegation tool name (the shipped name, its `subagent_*`
 * variants, and this profile's `authorized_subagent`).
 * @param {string} name - durable Tool-call name.
 * @returns {boolean} whether the call may create or fork a subagent.
 */
export function isDelegationTool(name) {
  if (typeof name !== 'string') return false;
  if (name === 'authorized_subagent') return true;
  return name === 'subagent' || name.startsWith('subagent_') || name.startsWith('acp_');
}

/**
 * Test whether a delegation name creates a navigable child conversation.
 * Control tools (`send_message`, `list_agents`) address EXISTING children and
 * must not grow a metrics bar of their own.
 * @param {string} name - durable Tool-call name.
 * @returns {boolean} whether the call opens a new child.
 */
export function isDelegationStarter(name) {
  if (!isDelegationTool(name)) return false;
  if (DELEGATION_EXACT.includes(name)) return true;
  // `subagent_<provider>` starters only; control verbs are excluded by name.
  return !name.startsWith('subagent_control');
}

/**
 * Flatten a settled tool result's content blocks to text.
 * Mirrors the tool layer's own flattening so JSON results parse identically.
 * @param {readonly unknown[]} content - result content blocks.
 * @returns {string} display text (may be empty).
 */
export function resultText(content) {
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue;
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    else parts.push(JSON.stringify(block));
  }
  return parts.join('\n');
}

/**
 * Parse the leading JSON object out of a delegation result.
 *
 * This covers tools whose `render` emits JSON (`authorized_subagent` in this
 * profile). It deliberately does NOT cover the stock `subagent` tool, whose
 * render emits plain text — see {@link delegationIdentity} for that path.
 * @param {readonly unknown[]} content - result content blocks.
 * @returns {unknown} parsed value, or undefined when the text is not JSON.
 */
export function parseDelegationResult(content) {
  const text = resultText(content).trim();
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * One `uuid`-ish child id token, as minted by `randomUUID()`.
 *
 * Deliberately strict: the id must be a well-formed UUID, so arbitrary prose
 * that merely resembles the announcement cannot smuggle an id through.
 */
const CHILD_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Recognize the stock `subagent` tool's continuable announcement.
 *
 * The shipped tool's `render` returns exactly
 * `` `started subagent ${value.subagentId}` `` — the structured
 * `{kind:'continuable', subagentId}` value never reaches the transcript. The
 * match is anchored to the WHOLE first line so surrounding prose cannot be
 * mistaken for an announcement, and the captured id must be a well-formed UUID.
 * @param {string} text - flattened result text.
 * @returns {{childSessionId:string, mode:'continuable', sessionIdVerified:boolean}|null} identity, or null.
 */
export function parseContinuableAnnouncement(text) {
  if (typeof text !== 'string') return null;
  const line = text.trim();
  // También el texto de `authorized_subagent` (dsh-subagent-routing `renderDelegation`): «Started
  // subagent <id> in the background. …». Sin esto la tarjeta perdía el id y daba al hijo por terminado.
  const match = /^started subagent (\S+)$/.exec(line)
    ?? /^Started subagent (\S+) in the background\./.exec(line)
    ?? /^Subagente (\S+) lanzado en segundo plano\./.exec(line);
  if (match === null) return null;
  if (!CHILD_ID.test(match[1])) return null;
  // The id is durable and provably a child id, but navigation still requires
  // the client to hold a catalog address or a listed session for it.
  return { childSessionId: match[1], mode: 'continuable', sessionIdVerified: true };
}

/**
 * Recognize the stock `subagent` tool's background-job announcement.
 *
 * `` `started background subagent job ${jobId}` `` names a JOB, not a child
 * session, so it deliberately yields no navigable child.
 * @param {string} text - flattened result text.
 * @returns {boolean} whether the result announces a background job.
 */
export function isBackgroundAnnouncement(text) {
  if (typeof text !== 'string') return false;
  return /^started background subagent job \S+$/.test(text.trim());
}

/**
 * Extract the child identity a delegation result points at, across BOTH
 * result formats this profile can produce.
 *
 * Formats, in priority order:
 *  1. JSON results (`authorized_subagent`) — `{kind:'continuable',subagentId}`
 *     or `{kind:'foreground',runId}`.
 *  2. The stock `subagent` tool's TEXT announcements — continuable only.
 *
 * A `foreground` `runId` is NOT a session id in general: only the in-process
 * spawn driver mints `id === childId`, while a native or remote provider may
 * name no session at all. It is reported as `sessionIdVerified: false` and the
 * caller must validate it against a list row or catalog address before use.
 *
 * The stock foreground result carries NO id at all — just the child's output
 * text — so it yields `null`: an honest "no navigable child" instead of an id
 * extrapolated from prose.
 * @param {readonly unknown[]} content - result content blocks.
 * @returns {{childSessionId:string, mode:'continuable'|'foreground', sessionIdVerified:boolean}|null} identity, or null.
 */
export function delegationIdentityFromContent(content) {
  const text = resultText(content).trim();
  if (text === '') return null;
  const parsed = parseDelegationResult(content);
  if (parsed !== undefined) {
    const identity = delegationIdentity(parsed);
    if (identity !== null) return identity;
  }
  const announcement = parseContinuableAnnouncement(text);
  if (announcement !== null) return announcement;
  // A background-job announcement and an arbitrary foreground output both name
  // no navigable session.
  return null;
}

/**
 * Extract the child identity a delegation result points at.
 *
 * Only fields the result actually carries are used; a result shape this
 * version does not recognize yields `null` (an honest "no navigable child"),
 * never a fabricated id.
 *
 * `continuable` carries the durable child session id directly, so it is
 * verified. A `foreground` `runId` is NOT assumed to be a session id: only the
 * in-process spawn driver mints `id === childId`, while a native or remote
 * provider may name no session at all. It is therefore reported as UNVERIFIED
 * and the caller must validate it against the session list or a retained
 * catalog address before navigating.
 * @param {unknown} value - parsed delegation result.
 * @returns {{childSessionId: string, mode: 'continuable'|'foreground', sessionIdVerified: boolean}|null} identity, or null.
 */
export function delegationIdentity(value) {
  if (value === null || typeof value !== 'object') return null;
  const record = value;
  // 0.2.x: la herramienta `subagent` del host devuelve `{ kind: 'activation', subagentId }`.
  if ((record.kind === 'continuable' || record.kind === 'activation') && typeof record.subagentId === 'string' && record.subagentId !== '') {
    return { childSessionId: record.subagentId, mode: 'continuable', sessionIdVerified: true };
  }
  if (record.kind === 'foreground' && typeof record.runId === 'string' && record.runId !== '') {
    return { childSessionId: record.runId, mode: 'foreground', sessionIdVerified: false };
  }
  return null;
}

/**
 * A finite, non-negative number.
 *
 * Every bucket read below goes through this guard: a projection field that is
 * absent, null, a string, `NaN`, or negative is treated as UNREPORTED rather
 * than coerced to 0. That distinction is the whole point — a missing bucket
 * must remove a figure from the bar, never silently become a zero.
 * @param {unknown} value - candidate reading.
 * @returns {boolean} whether the value is a usable reading.
 */
export function isReading(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Sum the four disjoint provider-usage buckets.
 *
 * ALL FOUR buckets must be real readings; a partially-reported usage object is
 * unreported (undefined), not a partial sum.
 * @param {{uncachedInputTokens:number,outputTokens:number,cacheReadTokens:number,cacheWriteTokens:number}} usage - tokenUsage projection value.
 * @returns {number|undefined} total reported tokens, or undefined when any bucket is unreported.
 */
export function tokenTotal(usage) {
  if (usage === null || typeof usage !== 'object') return undefined;
  const parts = [usage.uncachedInputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens];
  if (!parts.every(isReading)) return undefined;
  return parts.reduce((total, value) => total + value, 0);
}

/**
 * Sum the three disjoint prompt-side buckets.
 *
 * Unlike {@link tokenTotal} this does NOT substitute 0 for a missing bucket:
 * it reports `undefined` so the caller omits the ratio instead of computing one
 * against a fabricated denominator.
 * @param {object} usage - tokenUsage projection value.
 * @returns {number|undefined} reported prompt-side tokens, or undefined when a bucket is unreported.
 */
export function billedInputTokens(usage) {
  if (usage === null || typeof usage !== 'object') return undefined;
  const parts = [usage.uncachedInputTokens, usage.cacheReadTokens, usage.cacheWriteTokens];
  if (!parts.every(isReading)) return undefined;
  return parts.reduce((total, value) => total + value, 0);
}

/**
 * Cache-hit share of the REPORTED prompt-side usage.
 *
 * Requires the three prompt-side buckets (and the cache-read numerator) to be
 * real readings, so a usage object carrying only `cacheReadTokens` yields
 * `null` rather than a fabricated 100%. Integer text while integer rounding
 * stays below 100, otherwise the minimum decimal precision that still rounds
 * below 100; a genuinely full hit returns `100`, and no reported billed input
 * returns `null`.
 * @param {object|undefined} usage - tokenUsage projection value.
 * @returns {string|null} display text, or null when the ratio is not computable.
 */
export function cacheHitPercent(usage) {
  if (usage === null || typeof usage !== 'object') return null;
  if (!isReading(usage.cacheReadTokens)) return null;
  const denominator = billedInputTokens(usage);
  if (denominator === undefined || denominator <= 0) return null;
  const share = (usage.cacheReadTokens / denominator) * 100;
  const whole = Math.round(share);
  if (whole < 100) return String(whole);
  if (share === 100) return '100';
  // Round to the first precision that stays below 100 so a near-full hit is
  // never displayed as a perfect one.
  for (let digits = 1; digits <= 6; digits += 1) {
    const factor = 10 ** digits;
    const rounded = Math.round(share * factor) / factor;
    if (rounded < 100) return String(rounded);
  }
  return '99.999999';
}


/**
 * Decode throughput from the child's own stats projection.
 *
 * Numerator: provider-reported output tokens. Denominator: summed decode wall
 * time over exactly the steps that reported both. Both come from
 * `sessionStats` — the pair is never mixed across sources. Both must be real
 * readings with a positive decode span, so turn duration is never a stand-in.
 * @param {object|undefined} stats - sessionStats projection value.
 * @returns {number|undefined} tokens per second, or undefined when unrecorded.
 */
export function decodeTokensPerSecond(stats) {
  if (stats === null || typeof stats !== 'object') return undefined;
  const decodeMs = stats.decodeMs;
  const decodeTokens = stats.decodeTokens;
  if (!isReading(decodeMs) || !isReading(decodeTokens)) return undefined;
  if (decodeMs <= 0 || decodeTokens <= 0) return undefined;
  return decodeTokens / (decodeMs / 1000);
}

/**
 * Read one count from the stats projection.
 * @param {unknown} value - candidate count.
 * @returns {number|undefined} the count, or undefined when it is not a finite non-negative integer.
 */
export function readCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (!Number.isInteger(value) || value < 0) return undefined;
  return value;
}


/**
 * Compact token count in the shape the session footer uses.
 * @param {number} value - token count.
 * @returns {string} display text.
 */
export function formatTokens(value) {
  if (!Number.isFinite(value)) return '-';
  const scaled = (next) => (next >= 100 ? String(Math.round(next)) : String(Math.round(next * 10) / 10));
  if (Math.abs(value) < 1000) return String(value);
  // 999.950 no es «1000K»: con el redondeo a miles entra en el tramo de millones (la copia del bundle ya lo hacía).
  if (Math.abs(value) < 1000000 && Math.round(Math.abs(value) / 1000) < 1000) return `${scaled(value / 1000)}K`;
  return `${scaled(value / 1000000)}M`;
}

/**
 * One-decimal tokens-per-second text.
 * @param {number} value - tokens per second.
 * @returns {string} display text.
 */
export function formatTokensPerSecond(value) {
  if (!Number.isFinite(value)) return '-';
  return String(Math.round(value * 10) / 10);
}

/**
 * Fold the child's own projections into the bar's display fields.
 *
 * Every field is independently optional: a projection that has not arrived, or
 * a metric that genuinely has no inputs, is reported through `missing` instead
 * of being filled with a placeholder number. Counts must be finite
 * non-negative integers, so a malformed projection cannot render as `0 turns`.
 * @param {{stats?: object, usage?: object}} input - the child's projection values.
 * @returns {{turns:number|null, steps:number|null, tokensPerSecond:number|null, totalTokens:number|null, cacheHitPercent:string|null, missing:string[]}} folded metrics.
 */
export function foldMetrics(input) {
  const stats = input.stats;
  const usage = input.usage;
  const missing = [];

  const turns = readCount(stats?.turns) ?? null;
  const steps = readCount(stats?.steps) ?? null;
  if (turns === null && steps === null) missing.push('steps');

  const tokensPerSecond = decodeTokensPerSecond(stats) ?? null;
  if (tokensPerSecond === null) missing.push('tokensPerSecond');

  const totalTokens = tokenTotal(usage) ?? null;
  if (totalTokens === null) missing.push('totalTokens');

  const cacheHit = cacheHitPercent(usage);
  if (cacheHit === null) missing.push('cacheHit');

  return { turns, steps, tokensPerSecond, totalTokens, cacheHitPercent: cacheHit, missing };
}

/**
 * Fold the exact per-bucket readings for the expandable detail panel.
 *
 * Every entry is an exact reported value or `null`; nothing is derived,
 * estimated, priced, or summed across sources. Timing figures come from the
 * same `sessionStats` projection the compact bar reads (`llmMs` = summed model
 * wall time, `toolMs` = summed matched tool wall time, `ttftMs`/`ttftSteps` =
 * summed first-token latency over recorded steps, `decodeMs` = summed decode
 * wall time). No monetary figure is included anywhere: this plugin reports
 * token counts, never cost.
 * @param {{stats?: object, usage?: object}} input - the child's projection values.
 * @returns {{key:string, label:string, value:number|null}[]} ordered detail rows.
 */
export function detailReadings(input) {
  const stats = input.stats;
  const usage = input.usage;
  return [
    { key: 'turns', label: 'turnos', value: readCount(stats?.turns) ?? null },
    { key: 'steps', label: 'pasos', value: readCount(stats?.steps) ?? null },
    { key: 'uncachedInputTokens', label: 'tokens de entrada sin caché', value: isReading(usage?.uncachedInputTokens) ? usage.uncachedInputTokens : null },
    { key: 'outputTokens', label: 'tokens de salida', value: isReading(usage?.outputTokens) ? usage.outputTokens : null },
    { key: 'cacheReadTokens', label: 'tokens leídos de caché', value: isReading(usage?.cacheReadTokens) ? usage.cacheReadTokens : null },
    { key: 'cacheWriteTokens', label: 'tokens escritos en caché', value: isReading(usage?.cacheWriteTokens) ? usage.cacheWriteTokens : null },
    { key: 'llmMs', label: 'tiempo de modelo (ms)', value: isReading(stats?.llmMs) ? stats.llmMs : null },
    { key: 'toolMs', label: 'tiempo de herramientas (ms)', value: isReading(stats?.toolMs) ? stats.toolMs : null },
    { key: 'ttftMs', label: 'latencia primer token (ms)', value: isReading(stats?.ttftMs) ? stats.ttftMs : null },
    { key: 'ttftSteps', label: 'pasos con primer token', value: readCount(stats?.ttftSteps) ?? null },
    { key: 'decodeMs', label: 'tiempo de decodificación (ms)', value: isReading(stats?.decodeMs) ? stats.decodeMs : null },
    { key: 'decodeTokens', label: 'tokens de decodificación', value: isReading(stats?.decodeTokens) ? stats.decodeTokens : null },
  ];
}

/**
 * Build the bar's ordered segments from folded metrics.
 *
 * A segment is emitted only when its datum exists, so the bar degrades by
 * omission — a missing turn/step figure is dropped, never rendered as `0`.
 * @param {ReturnType<typeof foldMetrics>} metrics - folded metrics.
 * @returns {{key:string, text:string, title?:string}[]} display segments.
 */
export function metricSegments(metrics) {
  const segments = [];
  if (metrics.turns !== null || metrics.steps !== null) {
    const parts = [];
    if (metrics.turns !== null) parts.push(`${metrics.turns} turn${metrics.turns === 1 ? '' : 's'}`);
    if (metrics.steps !== null) parts.push(`${metrics.steps} step${metrics.steps === 1 ? '' : 's'}`);
    segments.push({
      key: 'steps',
      text: parts.join(' '),
      title: 'Turnos y pasos del hijo, de su propia proyección sessionStats',
    });
  }
  if (metrics.tokensPerSecond !== null) {
    segments.push({
      key: 'tps',
      text: `${formatTokensPerSecond(metrics.tokensPerSecond)} tok/s`,
      title: 'Tokens de salida del hijo sobre el tiempo de decodificación sumado',
    });
  }
  if (metrics.totalTokens !== null) {
    segments.push({
      key: 'tokens',
      text: `${formatTokens(metrics.totalTokens)} tok`,
      title: 'Tokens reportados por el proveedor: entrada sin caché + salida + lectura + escritura de caché',
    });
  }
  if (metrics.cacheHitPercent !== null) {
    segments.push({
      key: 'cache',
      text: `Cache hit ${metrics.cacheHitPercent}%`,
      title: 'Proporción de lectura de caché sobre los tokens de prompt reportados',
    });
  }
  return segments;
}
