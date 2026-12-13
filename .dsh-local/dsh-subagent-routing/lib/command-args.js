// Utilidades de registro de comandos: colisión de nombres y comandos que no llevan argumentos.

/**
 * Registra un comando sin pisar uno ya montado en el mismo ámbito; un registro que falla no debe tumbar
 * la fila entera, así que se avisa por el logger del contexto.
 * @param {any} ctx
 * @param {Map<string, string>} registered nombres ya registrados por este módulo
 * @param {any} def definición de `commands.register`
 */
export function registerCommandOnce(ctx, registered, def) {
  const commands = ctx?.get?.('commands');
  if (!commands?.register) return;
  if (commands.find?.(undefined, def.name) || registered.has(def.name)) return;
  try {
    ctx.effect(() => commands.register(def));
    registered.set(def.name, def.name);
  } catch (error) {
    try {
      ctx.logger?.warn?.(`No se pudo registrar /${def.name}: ${error instanceof Error ? error.message : String(error)}`);
    } catch { /* sin logger disponible */ }
  }
}

/**
 * Envuelve un comando que no lleva argumentos: si sobra texto responde con el uso en vez de ignorarlo.
 * @template {any} T
 * @param {T & {name: string, handler: (exec?: any) => any}} def
 */
export function noArgs(def) {
  // El host exige un `hint` no vacío y el cliente lo usa para reclamar el texto como argumento: así
  // `/status algo` se ejecuta como comando y responde con el uso, en vez de irse como mensaje al modelo.
  return {
    ...def,
    input: { hint: '(sin argumentos)' },
    handler: (exec = {}) => {
      const extra = String(exec.rawInput ?? '').trim();
      if (extra) return { kind: 'error', text: `Uso: /${def.name}, sin argumentos.` };
      return def.handler(exec);
    },
  };
}
