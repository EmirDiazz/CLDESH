// Compatibilidad con el registro de trabajos de DSH 0.2.x (`@deepseek-ai/dsh-jobs`).
// Cambió en dos puntos que rompían este paquete sin avisar:
//  - `caller` de list/get/read/kill/wait es un SessionId (string); el fence compara
//    `job.owner.id === caller`. Pasar el objeto Agent hacía que no se viera ningún trabajo propio.
//  - `read()` ya no devuelve `{ text, snapshot }` sino `{ chunks, lossy, result?, job }`.
// Los fixtures y el host 0.1.x usaban la forma vieja; ambas se aceptan.

/** SessionId del llamador: acepta un Agent (`{ id }`) o el id ya resuelto. */
export function jobCaller(caller) {
  if (typeof caller === 'string') return caller;
  return typeof caller?.id === 'string' ? caller.id : undefined;
}

/**
 * Normaliza una lectura de trabajo a `{ text, snapshot }`.
 * Los fragmentos del canal `log` son narración del productor (sólo para observadores): no van al modelo.
 */
export function normalizeJobRead(read) {
  if (Array.isArray(read?.chunks)) {
    const text = read.chunks
      .filter((chunk) => chunk && chunk.channel !== 'log' && typeof chunk.text === 'string')
      .map((chunk) => chunk.text)
      .join('');
    return { text, snapshot: read.job, result: read.result, lossy: read.lossy === true };
  }
  return { text: read?.text ?? '', snapshot: read?.snapshot, result: read?.result, lossy: false };
}
