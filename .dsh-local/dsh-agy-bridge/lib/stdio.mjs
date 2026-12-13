// Transporte JSON-RPC 2.0 sobre stdio: un mensaje por línea. stdout es del protocolo.

/** Tope de una línea JSON-RPC sin salto: sin él, un cliente roto llena la memoria del puente. */
export const MAX_STDIO_LINE = 8 * 1024 * 1024;

export function runStdio(server, { input = process.stdin, output = process.stdout, maxLine = MAX_STDIO_LINE } = {}) {
  let buffer = '';
  let discarding = false;
  let outputClosed = false;
  // An agent host that exits closes our stdout; EPIPE must end the bridge quietly, not crash it.
  output.on?.('error', () => { outputClosed = true; });
  const write = (payload) => {
    if (outputClosed) return;
    try { output.write(`${JSON.stringify(payload)}\n`); } catch { outputClosed = true; }
  };
  const unsubscribe = server.onNotification?.(write);
  // Una petición en curso se puede cancelar: sin esto el puente seguía trabajando hasta su plazo máximo
  // aunque el cliente (Antigravity) hubiera cancelado o cerrado la conexión.
  const inFlight = new Map();
  const abortOne = (id) => {
    const controller = inFlight.get(id);
    if (controller === undefined) return false;
    inFlight.delete(id);
    controller.abort();
    return true;
  };
  const abortAll = () => {
    for (const controller of [...inFlight.values()]) controller.abort();
    inFlight.clear();
  };
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let index;
    if (discarding) {
      index = buffer.indexOf('\n');
      if (index < 0) { buffer = ''; return; }
      buffer = buffer.slice(index + 1);
      discarding = false;
    }
    if (buffer.length > maxLine && buffer.indexOf('\n') < 0) {
      // Drop the oversized record up to its newline; the id is unknown, so the reply uses null.
      buffer = '';
      discarding = true;
      write({ jsonrpc: '2.0', id: null, error: { code: -32600, message: `Mensaje demasiado largo: el puente acepta hasta ${maxLine} caracteres por línea.` } });
      return;
    }
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } });
        continue;
      }
      // Cancelación explícita del cliente: aborta esa petición y no responde nada (es una notificación).
      // Se acepta `params.requestId` (MCP) y `params.id` como respaldo.
      if (message?.method === 'notifications/cancelled') {
        abortOne(message.params?.requestId ?? message.params?.id);
        continue;
      }
      const requestId = message?.id;
      if (requestId === undefined || requestId === null) {
        Promise.resolve().then(() => server.handle(message)).then(
          (response) => { if (response) write(response); },
          () => {},
        );
        continue;
      }
      const controller = new AbortController();
      inFlight.set(requestId, controller);
      Promise.resolve()
        .then(() => server.handle(message, { signal: controller.signal }))
        .then(
          (response) => { if (response) write(response); },
          () => { write({ jsonrpc: '2.0', id: requestId, error: { code: -32603, message: 'No se pudo completar la solicitud del puente.' } }); },
        )
        .finally(() => { inFlight.delete(requestId); });
    }
  });
  input.on('end', () => {
    input.pause();
    // El cliente cerró: ninguna delegación en curso tiene a quién responder.
    abortAll();
    unsubscribe?.();
    server.close?.().catch(() => {});
  });
  return { abortOne, abortAll };
}
