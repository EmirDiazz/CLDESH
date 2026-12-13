const modes = new Set(['one-shot', 'continuable', 'unknown']);

/** El catálogo acredita el parentesco; session/list solo aporta actividad. */
export async function readSubagentCatalog(client, sessionId, rows, options) {
  let projection;
  try {
    projection = await client.call('session/projections', { request: { sessionId } }, options);
  } catch (error) {
    options?.signal?.throwIfAborted();
    const missingEndpoint = error?.code === 'gateway/invocation-unavailable' &&
      /no active Remote method exports this endpoint$/u.test(error.message);
    if (!missingEndpoint && !['http-404', 'gateway/method-unavailable', 'method-not-found', -32601].includes(error?.code)) throw error;
    return client.call('subagents/list', { parentSessionId: sessionId }, options);
  }
  const catalog = projection?.values?.subagentCatalog;
  if (!Array.isArray(catalog)) throw new Error('La proyección no acredita el catálogo de subsesiones.');
  return {
    entries: catalog.flatMap((entry) => {
      if (entry?.mode === 'external') return [];
      if (typeof entry?.id !== 'string' || !entry.id || !modes.has(entry.mode)) throw new Error('Entrada de subsesión inválida.');
      const row = rows.get(entry.id);
      return [{ ...entry, kind: 'child', hasChildren: true,
        activity: row?.running === true ? 'running' : row?.running === false ? 'inactive' : 'unknown',
      }];
    }),
  };
}
