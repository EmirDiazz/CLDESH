// Compatibilidad: este archivo llevaba el nombre de la ronda F4 y mezclaba tablero, worktrees, reanudación
// nativa, monitor y registro de herramientas. Cada parte vive ahora en su módulo; se conserva para quien
// importe la ruta vieja (pruebas de `tests/`). No agregues código aquí.
export { createTaskBoardStore } from './task-board.js';
export { createWorktreeManager, parsePorcelainZ } from './worktrees.js';
export { createNativeResumeManager } from './native-resume.js';
export { monitorOutput, MONITOR_MAX_CHARS } from './monitor-output.js';
export { WORKTREE_DIFF_MAX_CHARS, renderWorktreeExit, registerWorkspaceTools, registerF4ToolsAndCommands } from './workspace-tools.js';
