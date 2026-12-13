export class RequestBodyTooLarge extends Error {
  constructor(maxBodyBytes) {
    super(`request body too large (max ${maxBodyBytes} bytes)`);
  }
}

export async function readBoundedBody(request, maxBodyBytes) {
  if (Number(request.headers.get('content-length')) > maxBodyBytes) throw new RequestBodyTooLarge(maxBodyBytes);
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > maxBodyBytes) throw new RequestBodyTooLarge(maxBodyBytes);
      chunks.push(value);
    }
  } finally {
    // El puente HTTP cierra los cuerpos no consumidos después de enviar la respuesta.
    reader.releaseLock();
  }
}
