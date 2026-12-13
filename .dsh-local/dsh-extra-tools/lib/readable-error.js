// Motivos de cancelación del host que no son Error (pausar un /goal, parar el turno).

/**
 * El host aborta (p. ej. al pausar un /goal) con un motivo que no es Error y el pwsh persistente lo
 * relanza con `signal.throwIfAborted()`: el chat mostraba "Error: [object Object]". Se convierte en
 * un Error con texto legible y el original queda en `cause`.
 */
export function readableError(error, prefix = 'comando interrumpido') {
  if (error instanceof Error) return error;
  let detail;
  if (error !== null && typeof error === 'object') {
    detail = error.message ?? error.reason ?? error.code ?? error.kind;
    if (detail === undefined) {
      try { detail = JSON.stringify(error); } catch { detail = undefined; }
    }
  } else if (error !== undefined) {
    detail = String(error);
  }
  const text = detail === undefined || detail === '{}' ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  return new Error(`${prefix}${text}`, { cause: error });
}

