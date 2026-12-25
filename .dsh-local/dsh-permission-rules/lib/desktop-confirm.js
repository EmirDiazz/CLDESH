// Confirmación de las acciones de escritorio en un chat con «Acceso total».
//
// Ese modo pone la aprobación del host en `never`: cada pedido de confirmación se rechaza sin mostrarse. Para
// mover el mouse o escribir en las ventanas de la persona la confirmación es obligatoria siempre, así que acá se
// pide por el otro canal que sí le llega, la pregunta del chat. Nunca se convierte en permiso por omisión: solo
// vale elegir «Permitir» en ESTA pregunta.
import { desktopApprovalDisplay } from './desktop.js';

export const DESKTOP_CONFIRM_ID = 'desktop-confirm';
export const DESKTOP_ALLOW = 'Permitir esta vez';
export const DESKTOP_REJECT = 'Rechazar';

/**
 * @param {{ ask: (request: object) => Promise<any> } | undefined} questions servicio `userQuestions`.
 * @param {{ name: string, arguments: any, agent?: object, signal?: AbortSignal }} execution
 * @returns {Promise<{ allowed: true } | { allowed: false, reason: string }>}
 */
export async function confirmDesktopAction(questions, execution) {
  const display = desktopApprovalDisplay(execution.name, execution.arguments);
  if (!display || typeof questions?.ask !== 'function' || !execution.agent) {
    return { allowed: false, reason: 'no hay cómo mostrarle la confirmación a la persona en este chat' };
  }
  let answer;
  try {
    answer = await questions.ask({
      questions: [{
        id: DESKTOP_CONFIRM_ID,
        header: 'Uso de tu computadora',
        question: '¿Permites esta acción en tu escritorio?',
        detail: display.detail,
        options: [
          { label: DESKTOP_ALLOW, description: 'Hace exactamente lo que dice arriba, una sola vez.' },
          { label: DESKTOP_REJECT, description: 'No toca nada y se lo avisa al agente.' },
        ],
        multiSelect: false,
        intent: { kind: 'approval', approve: DESKTOP_ALLOW, reject: DESKTOP_REJECT },
      }],
      agent: execution.agent,
      ...(execution.signal === undefined ? {} : { signal: execution.signal }),
    });
  } catch (error) {
    if (error?.code === 'DELEGATED_CALLER') return { allowed: false, reason: 'un subagente no puede pedirle confirmación a la persona: que la acción de escritorio la haga el agente principal' };
    return { allowed: false, reason: `no se pudo pedir la confirmación (${error instanceof Error ? error.message : String(error)})` };
  }
  if (execution.signal?.aborted) return { allowed: false, reason: 'el turno se canceló mientras esperaba la confirmación' };
  const item = Array.isArray(answer?.answers) ? answer.answers.find((entry) => entry?.id === DESKTOP_CONFIRM_ID) : undefined;
  const note = typeof item?.custom === 'string' ? item.custom.trim() : '';
  if (note === '' && Array.isArray(item?.selected) && item.selected.length === 1 && item.selected[0] === DESKTOP_ALLOW) return { allowed: true };
  return { allowed: false, reason: note === '' ? 'la persona no permitió la acción' : `la persona no permitió la acción y contestó: ${note.slice(0, 500)}` };
}
