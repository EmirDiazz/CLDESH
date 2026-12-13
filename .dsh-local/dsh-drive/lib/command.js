// Texto de /drive: qué unidades ven los agentes y cómo está la escritura.
import { describeRoots } from './ops.js';

export function driveCommandText(roots, { writes = false, rulesPath, autoDetect = true } = {}) {
  const lines = [];
  if (!roots.length) {
    lines.push('No encontré unidades de Google Drive.');
    lines.push(autoDetect
      ? 'Revisa que Google Drive para escritorio esté abierto y con sesión iniciada, o agrega carpetas en Ajustes → Plugins → dsh-drive (raíces).'
      : 'La detección automática está apagada y no hay raíces en Ajustes → Plugins → dsh-drive.');
  } else {
    lines.push(`Unidades de Google Drive que ven los agentes (${roots.length}):`);
    for (const root of describeRoots(roots)) {
      const who = root.account ? ` · ${root.account}` : root.label ? ` · ${root.label}` : '';
      const folders = root.folders.length ? `: ${root.folders.join(', ')}` : '';
      lines.push(`- ${root.path}${who}${folders}${root.source === 'configured' ? ' (de los ajustes)' : ''}`);
    }
  }
  lines.push('');
  lines.push(writes
    ? 'Escritura: activada. Cada drive_write, drive_mkdir o drive_copy te pide confirmación y respeta tus reglas de permisos.'
    : 'Escritura: apagada (solo lectura). Se activa en Ajustes → Plugins → dsh-drive → writes.');
  lines.push('Los .gdoc, .gsheet y .gslides son accesos directos: los agentes ven su enlace, no el contenido.');
  if (rulesPath) lines.push(`Reglas: ${rulesPath} (/deny read o /deny write con un patrón también valen para Drive).`);
  return lines.join('\n');
}
