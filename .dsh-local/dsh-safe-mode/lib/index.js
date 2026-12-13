// Modo seguro del arranque web: si un plugin del cliente rompe la carga («Failed to load plugins»),
// la página recarga sin ese plugin y avisa cuál quedó afuera. Ver lib/boot-guard.js.
//
// Sin dependencias a propósito: se monta por ruta en cordis.patch.yml, al principio, para que siga
// funcionando aunque otro paquete del perfil esté roto.
import path from 'node:path';
import { bootGuardScript } from './boot-guard.js';

export * from './boot-guard.js';

export const name = 'dsh-safe-mode';

export function apply(ctx) {
  const { DSH_HOME, LOCALAPPDATA } = process.env;
  const folder = DSH_HOME && LOCALAPPDATA && ['dsh-cldesh', 'dsh-web-next', 'dsh-web'].find((name) =>
    path.resolve(LOCALAPPDATA, name, 'dsh-home').toLowerCase() === path.resolve(DSH_HOME).toLowerCase());
  const args = process.argv.slice(2);
  const profile = args.find((arg) => arg.startsWith('--profile='))?.slice('--profile='.length)
    ?? (args.includes('--profile') ? args[args.indexOf('--profile') + 1] : undefined);
  const text = bootGuardScript({ logFolder: folder || (profile?.toLowerCase() === 'web-next' ? 'dsh-web-next' : 'dsh-cldesh') });
  ctx.on('webserver/index-inject', (table) => {
    table.push({ kind: 'script', placement: 'head', text });
  });
}
