// Compatibilidad: este archivo llevaba el nombre de las rondas F7–F9 y mezclaba skills, consumo, contexto,
// fork y comandos. Ahora cada parte vive en su módulo; se conserva para quien importe la ruta vieja
// (`dsh-session-tools`, `scripts/verify-fork.mjs`, pruebas de `tests/`). No agregues código aquí.
export { expandHomePath, discoverSkillsInDirectories } from './skills-discovery.js';
export {
  formatCompactTokens,
  costUsdForUsage,
  resolveCurrentAgentConfig,
  extractEventUsage,
  readSessionTokenUsage,
  sessionCostByModel,
  createRootUsageReader,
  createUsageAndBudgetTracker,
} from './usage-accounting.js';
export { readSessionContextMetrics } from './context-metrics.js';
export { inheritedAgentOptions, forkSessionFromAgent } from './session-fork.js';
export { HOOKS_FILE, loaderEntries, registerSlashCommands, registerF7Commands } from './slash-commands.js';
