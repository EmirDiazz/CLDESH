import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { classifySubagentError } from './diagnostics.js';
import { authorizedAlternatives, formatAuthorizedAlternatives } from './settlement.js';

export const name = 'subagent-routing-tools';
export const inject = ['tools', 'userQuestions', 'subagents', 'subagentRouting', 'systemPrompt', 'llm'];
export const Config = z.object({ maxDepth: z.natural().default(3), toolFilter: z.object({ allow: z.array(z.string()), deny: z.array(z.string()) }).default(undefined), persona: z.string() });
const jsonOutput = { schema: /** @type {const} */ ({ type: 'json' }), render: (_args, value) => [{ type: /** @type {const} */ ('text'), text: JSON.stringify(value) }] };
/** Resultado legible: el texto del hijo, no los bloques en JSON; en segundo plano, cómo seguirlo. */
export function renderDelegation(value) {
  if (value?.kind === 'continuable') return `Subagente ${value.subagentId} lanzado en segundo plano. Su resultado llega como aviso; wait_agent {"agent_id": "${value.subagentId}"} espera por él y send_message lo continúa.`;
  if (value?.kind === 'foreground' && Array.isArray(value.output)) return value.output.filter(b => b?.type === 'text').map(b => b.text).join('') || '(el subagente terminó sin texto)';
  return JSON.stringify(value);
}
const delegationOutput = { schema: /** @type {const} */ ({ type: 'json' }), render: (_args, value) => [{ type: /** @type {const} */ ('text'), text: renderDelegation(value) }] };

/**
 * Arranca el hijo con la API del host instalado. 0.2.x solo expone `startActivation` (con
 * `delivery: 'parent'` el resultado llega como aviso; con `'caller'` lo devuelve `result`); 0.1.x
 * tenía `startContinuable` y `start`. Sin esto `authorized_subagent` fallaba siempre en 0.2.x con
 * «ctx.subagents.startContinuable is not a function».
 */
export async function startDelegation(subagents, { provider, label, request, signal, delivery }) {
  if (typeof subagents?.startActivation === 'function') {
    // 0.3.x: SubagentStartRequest trae parent/prompt/agentOptions/maxDepth en el propio spec.
    const flatSpec = typeof subagents.resolveName === 'function' || typeof subagents.namesOf === 'function' || typeof subagents.rootOf === 'function';
    return subagents.startActivation(flatSpec ? { provider, label, ...request, signal, delivery } : { provider, label, request, signal, delivery });
  }
  if (delivery === 'parent' && typeof subagents?.startContinuable === 'function') {
    return subagents.startContinuable({ provider, label, request, signal });
  }
  if (delivery === 'caller' && typeof subagents?.start === 'function') {
    return subagents.start(provider, { ...request, signal });
  }
  throw new Error('Este host no expone una forma de arrancar subagentes (startActivation). No se lanzó nada.');
}

/**
 * Esfuerzo preferido cuando quien delega omite `reasoning_effort`:
 * 1) `model-picker.defaultEfforts["provider\0model"]` guardado por el usuario;
 * 2) para modelos DeepSeek que anuncian `max`, usar `max` en lugar de caer a `high`.
 */
export function preferredSubagentEffort(ctx, provider, model) {
  const key = `${provider}\0${model}`;
  try {
    const settings = ctx?.get?.('settings');
    // El servicio de ajustes de 0.2.x ya no tiene `get`: se lee con `describe()`, que devuelve un
    // descriptor por fila viva. `get` se conserva para 0.1.x.
    const described = typeof settings?.describe === 'function'
      ? (settings.describe() ?? []).find((form) => form && form.ns === 'model-picker')?.value
      : undefined;
    const picker = described !== undefined ? described : settings?.get?.('model-picker');
    const saved = picker?.defaultEfforts?.[key];
    if (typeof saved === 'string' && saved.trim() !== '' && saved !== 'auto') return saved.trim();
  } catch { /* ajustes no disponibles */ }
  if (/deepseek/i.test(String(model ?? ''))) {
    try {
      const info = ctx?.llm?.getModelInfo?.(provider, model);
      const efforts = info?.reasoning?.efforts;
      if (Array.isArray(efforts) && efforts.some((e) => (typeof e === 'string' ? e : e?.id) === 'max')) return 'max';
    } catch { /* catálogo del modelo no disponible */ }
  }
  return undefined;
}

export async function authorizedDelegate(ctx, config, args, exec) {
  if (!exec.agent) throw new Error('authorized_subagent necesita un agente que lo llame.');
  const route = { provider: args.provider, model: args.model, kind: 'api' };
  ctx.subagentRouting.assertSelected(route, exec.agent);
  const provider = ctx.subagents.getProvider('spawn');
  if (!provider?.capabilities?.agentOptions || !provider.capabilities.depthLimit) throw new Error('El proveedor de arranque no puede garantizar la ruta exacta y la profundidad. No se usará otro modelo.');
  const fallbackEffort = args.reasoning_effort === undefined ? preferredSubagentEffort(ctx, args.provider, args.model) : undefined;
  let resolved;
  if (args.reasoning_effort !== undefined) {
    resolved = await ctx.llm.resolveCallConfig({ provider: args.provider, model: args.model, reasoningEffort: args.reasoning_effort }, exec.signal);
  } else if (fallbackEffort !== undefined) {
    try {
      resolved = await ctx.llm.resolveCallConfig({ provider: args.provider, model: args.model, reasoningEffort: fallbackEffort }, exec.signal);
    } catch (err) {
      if (exec.signal?.aborted) throw err;
      resolved = await ctx.llm.resolveCallConfig({ provider: args.provider, model: args.model }, exec.signal);
    }
  } else {
    resolved = await ctx.llm.resolveCallConfig({ provider: args.provider, model: args.model }, exec.signal);
  }
  exec.signal.throwIfAborted();
  ctx.subagentRouting.assertSelected(route, exec.agent); // revocation during async metadata preflight
  if (ctx.subagents.getProvider('spawn') !== provider) throw new Error('El proveedor de arranque cambió durante la comprobación previa. Vuelve a pedirlo explícitamente; no hay sustitución automática.');
  const request = {
    parent: exec.agent, label: args.description, prompt: [{ type: 'text', text: args.prompt }],
    agentOptions: { provider: args.provider, model: args.model, ...(resolved.reasoningEffort === undefined ? {} : { reasoningEffort: resolved.reasoningEffort }) },
    maxDepth: config.maxDepth ?? 3,
    ...(config.toolFilter === undefined ? {} : { toolFilter: config.toolFilter }),
    ...(config.persona === undefined ? {} : { persona: config.persona }),
  };
  const continuable = provider.continuable === true || typeof provider.prepareContinuable === 'function';
  if (args.run_in_background !== false && !continuable) throw new Error('El proveedor de arranque no admite subagentes continuables. No se degrada a una ejecución sin continuación.');
  const run = await startDelegation(ctx.subagents, {
    provider: 'spawn', label: args.description, request, signal: exec.signal,
    delivery: args.run_in_background === false ? 'caller' : 'parent',
  });
  if (args.run_in_background !== false) return { kind: /** @type {const} */ ('continuable'), subagentId: run.childId };
  const [execution] = await Promise.allSettled([Promise.resolve().then(() => run.result).then(result => {
    if (result.stopReason !== 'completed') {
      const detail = result.diagnostic
        || (typeof result.error === 'string' ? result.error : result.error?.message)
        || (result.error?.code ? `[${result.error.code}]` : '')
        || 'sin detalle adicional del proveedor (revisa cuota, autenticación o disponibilidad del modelo)';
      const textOut = Array.isArray(result.output) ? result.output.filter(b => b?.type === 'text').map(b => b.text).join('') : '';
      throw new Error(`El subagente terminó con ${result.stopReason}: ${detail}${textOut ? `\n${textOut}` : ''}`, { cause: { code: result.error?.code, message: result.diagnostic || result.error?.message || (typeof result.error === 'string' ? result.error : '') } });
    }
    return { kind: /** @type {const} */ ('foreground'), runId: run.childId ?? run.id, output: result.output };
  })]);
  const [disposal] = await Promise.allSettled([Promise.resolve().then(() => run.dispose())]);
  if (execution.status === 'rejected') {
    const failure = execution.reason;
    const kind = classifySubagentError(failure).class;
    const causeKind = failure?.cause ? classifySubagentError(failure.cause).class : kind;
    const hint = causeKind === 'quota' || causeKind === 'overloaded'
      ? formatAuthorizedAlternatives(authorizedAlternatives(ctx, route, exec.agent))
      : '';
    const error = hint ? new Error(`${failure?.message ?? failure}\n${hint}`, { cause: failure }) : failure;
    if (disposal.status === 'rejected') throw new AggregateError([error, disposal.reason], 'El subagente falló y además no se pudo liberar su ejecución');
    throw error;
  }
  if (disposal.status === 'rejected') throw disposal.reason;
  return execution.value;
}

export function apply(ctx, config = {}) {
  ctx.tools.register(defineTool({
    name: 'select_subagent_model',
    description: 'Ask the human to pick and enable an EXACT provider/model for subagents: it opens a picker with the live routes that match the filters and returns the one the human chose (it does not list routes back to you, and does not launch a subagent). Native Claude Code/Codex and API providers are distinct billing routes; a model name alone never authorizes a provider. With many live routes, give query, provider or model so the picker stays short.',
    parameters: { query: { type: 'string', description: 'Text filter, e.g. opus; omit only when there are few routes.' }, provider: { type: 'string', description: 'Exact provider id, not a guessed family.' }, model: { type: 'string', description: 'Exact model id; no silent version substitution.' } },
    output: jsonOutput,
    execute: (args, exec) => ctx.subagentRouting.choose(args, exec, ctx.userQuestions),
  }));
  ctx.tools.register(defineTool({
    name: 'authorized_subagent',
    description: 'Delegate to a human-selected exact API provider/model using the DSH spawn runtime. Only routes the human enabled work; use select_subagent_model first for ambiguous or unavailable ones. Newly enabled routes work immediately, without the older built-in subagent tool session snapshot. Runs in the background by default (the result arrives as a notice); run_in_background: false waits and returns the answer. Never silently retries another provider/model.',
    parameters: {
      provider: { type: 'string', required: true, description: 'Exact provider id of an enabled route, e.g. river.' },
      model: { type: 'string', required: true, description: 'Exact model id of that route; no version substitution.' },
      description: { type: 'string', required: true, description: '3-5 word label shown in the UI.' },
      prompt: { type: 'string', required: true, description: 'Standalone task: the child does not see this chat. Files, constraints (no commit/push), what to return.' },
      reasoning_effort: { type: 'string', description: 'A level the model advertises (list_subagent_models with provider and model shows them). Omit for its default.' },
      run_in_background: { type: 'boolean', description: 'Default true. false waits for the answer.' },
    },
    output: delegationOutput, isConcurrencySafe: () => true,
    execute: (args, exec) => authorizedDelegate(ctx, config, args, exec),
  }));
  ctx.systemPrompt.section({ name: 'subagent-routing', order: ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT'), text: 'Only human-selected exact provider/model routes may launch subagents. If a model name is ambiguous, call select_subagent_model and let the human pick the provider. Native pinned subagent_* tools use native product billing; API authorized_subagent uses its explicit API route and billing. Newly selected API routes must use authorized_subagent because built-in subagent/list_subagent_models capture an older per-session policy. Never enable a route yourself, silently downgrade a model version, or switch providers after quota/auth/model errors. Use continuable background delegation by default and carry no-commit/no-push and workspace constraints into the child task. An owned child cannot ask the human; report its unresolved choice to the parent. A child that launches its own subagent needs the human to approve it from the root chat; unanswered, it is denied and that child is not asked again, so give children tasks they can finish without delegating and say so in their prompt. External ACP-agent tools (acp_devin, acp_kiro, acp_cline*, acp_opencode*) are enabled one by one in «Tus subagentes»; if one is denied, ask the person to enable it there instead of using another agent.' });
}
