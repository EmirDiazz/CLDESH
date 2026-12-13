// Registro de sesiones nativas (Claude Code y Codex) que se podrían retomar. Hoy nadie registra
// sesiones aquí, por eso `resume_native_agent` no se ofrece; se conserva para `/ps` y las pruebas.

/**
 * Session registry for resuming native Claude Code and Codex subagents (F4).
 */
export function createNativeResumeManager() {
  const sessions = new Map();

  function registerSession({ id, provider, model, cwd, prompt, outputText }) {
    const existing = sessions.get(id);
    const turn = { prompt, outputText, at: Date.now() };
    const record = existing
      ? { ...existing, lastOutput: outputText, turns: [...existing.turns, turn], updatedAt: Date.now() }
      : {
          id,
          provider,
          model,
          cwd,
          turns: [turn],
          lastOutput: outputText,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
    sessions.set(id, record);
    return structuredClone(record);
  }

  async function resume({ id, message, executor }) {
    const record = sessions.get(id);
    if (!record) {
      throw new Error(`Native session "${id}" not found or cannot be resumed (NOT_RESUMABLE).`);
    }
    const historyContext = record.turns
      .map((t, idx) => `[Turn ${idx + 1}]\nUser: ${t.prompt}\nAssistant: ${t.outputText}`)
      .join('\n\n');
    const composedPrompt = `[Resumed native session ${id} (${record.provider})]\nPrevious context:\n${historyContext}\n\nFollow-up request:\n${message}`;
    const reply = executor
      ? await executor({ session: record, composedPrompt, message })
      : `Resumed ${record.provider} (${id}): processed "${message}"`;
    registerSession({
      id,
      provider: record.provider,
      model: record.model,
      cwd: record.cwd,
      prompt: message,
      outputText: reply,
    });
    return {
      id,
      provider: record.provider,
      resumed: true,
      turnCount: sessions.get(id).turns.length,
      outputText: reply,
    };
  }

  return {
    registerSession,
    resume,
    get: (id) => sessions.get(id),
    list: () => [...sessions.values()],
  };
}
