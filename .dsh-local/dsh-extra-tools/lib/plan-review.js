// Rechazo de un plan sin comentario. El host contesta «revise the plan and present it again» y el
// modelo, sin saber qué cambiar, adivina y vuelve a presentar (en vivo: tres vueltas seguidas).
// Como Claude Code, se le pide que pare y pregunte qué cambiar. Con comentario no se toca nada.

/** Texto exacto del host (`@deepseek-ai/dsh-plan-mode`) para «Keep planning» sin comentario. */
export const HOST_KEEP_PLANNING = 'The user chose to keep planning; revise the plan and present it again.';

export const KEEP_PLANNING_NO_FEEDBACK = 'The user chose to keep planning without saying what to change. '
  + 'Do not guess and do not present the plan again yet: stay in plan mode, end your turn, and ask the user in one short sentence what they want changed. '
  + 'Present the revised plan with exit_plan_mode only after they answer.';

/**
 * Decisión de `tools/post-execute` para una llamada ya resuelta. Sólo cambia el rechazo sin comentario de
 * `exit_plan_mode`, y sólo si nadie más reemplazó el contenido.
 * @param {{ name: string }} exec
 * @param {{ isError?: boolean, error?: { message?: string } }} result
 * @param {any} decision la decisión de los oyentes siguientes.
 */
export function planReviewDecision(exec, result, decision) {
  if (exec.name !== 'exit_plan_mode' || result.isError !== true || result.error?.message !== HOST_KEEP_PLANNING) return decision;
  if (decision?.kind !== 'accept' || Object.hasOwn(decision, 'content') || Object.hasOwn(decision, 'value')) return decision;
  return {
    kind: 'block',
    feedback: [{ type: 'text', text: KEEP_PLANNING_NO_FEEDBACK }],
    ...decision.additionalContexts ? { additionalContexts: decision.additionalContexts } : {},
  };
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function registerPlanReview(ctx) {
  ctx.on('tools/post-execute', async (exec, result, next) => planReviewDecision(exec, result, await next()));
}
