// Shared literal contract; the MCP bridge can read it without loading DSH.
export const BRIDGE_FLASH_PRESET = 'bridge-flash-only';
export const BRIDGE_FLASH_POLICY = Object.freeze({
  provider: 'river', model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017', reasoningEffort: 'max',
});

export function requestedBridgePreset(args) {
  if (!Object.hasOwn(args, 'agent_preset')) return undefined;
  if (args.agent_preset !== BRIDGE_FLASH_PRESET) throw new Error('agent_preset debe ser bridge-flash-only.');
  if (args.agent !== undefined && !['auto', 'explore'].includes(args.agent)) throw new Error('bridge-flash-only no permite ese agente externo o alias.');
  for (const [field, expected] of [['provider', BRIDGE_FLASH_POLICY.provider], ['model', BRIDGE_FLASH_POLICY.model], ['reasoning_effort', BRIDGE_FLASH_POLICY.reasoningEffort]]) {
    if (args[field] !== undefined && args[field] !== expected) throw new Error(`bridge-flash-only requiere ${field}=${expected}; no se creó ni envió la tarea.`);
  }
  return BRIDGE_FLASH_PRESET;
}
