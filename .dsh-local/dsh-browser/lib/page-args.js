// `bsk_page`: valida los argumentos de cada acción antes de ejecutarla.
import { checkPageArgs } from './args.js';
import { TOOL } from './tool-names.js';

export function extendPageArgs(definition) {
  if (!definition || definition.name !== TOOL.page || typeof definition.execute !== 'function') return definition;
  const originalExecute = definition.execute;
  return {
    ...definition,
    description: `${definition.description ?? ''} Unknown parameters are rejected with an error listing the accepted ones.`,
    async execute(args, exec) {
      checkPageArgs(args);
      return originalExecute(args, exec);
    },
  };
}
