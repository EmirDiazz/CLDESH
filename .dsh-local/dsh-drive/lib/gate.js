// Antes de cada llamada a drive_*: las reglas de dsh-permission-rules y la confirmación de la persona.
// - Lecturas (`drive_list`, `drive_search`, `drive_read`, `drive_info`): cada ruta se mira con las reglas de
//   `read`. Solo deny/ask: un allow de `read` no habilita otra herramienta.
// - Escrituras (`drive_write`, `drive_mkdir`, `drive_copy`): destino con las reglas de `write`, origen de la copia con las de
//   `read`; deny gana. Si nada deniega, SIEMPRE se pide confirmación (`ask`), aunque haya un allow.
// - Un chat en acceso total (aprobación `never`) rechazaría el `ask` como «the user rejected»: se deniega acá
//   con el motivo real, nunca se convierte en allow.
// - Si las reglas no se pueden leer, se deniega (falla cerrada).
import fs from 'node:fs';
import path from 'node:path';
import { createPermissionRules, decide, DENY_ADVICE } from '../../dsh-permission-rules/lib/index.js';
import { isInside } from './paths.js';

import { DRIVE_WRITE_TOOLS, createDriveWriteApproval } from '../../dsh-permission-rules/lib/drive.js';

export const READ_TOOLS = Object.freeze(['drive_list', 'drive_search', 'drive_read', 'drive_info']);
export const WRITE_TOOLS = DRIVE_WRITE_TOOLS;
export const DEFAULT_RULES_PATH = path.resolve(path.dirname(import.meta.filename), '../../dsh-permission-rules/rules.json');

/** Resuelve el archivo activo de reglas: `DSH_HOME/permission-rules.json` si existe; si no, el del perfil. */
export function resolveDefaultRulesPath() {
  const home = process.env.DSH_HOME;
  if (typeof home === 'string' && home.trim() !== '') {
    const candidate = path.join(home, 'permission-rules.json');
    if (fs.existsSync(candidate)) return candidate;
  }
  return DEFAULT_RULES_PATH;
}

/** Rutas que toca una llamada, tal como las pidió el modelo. */
export function driveTargets(exec) {
  const args = exec?.arguments ?? {};
  const str = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
  switch (exec?.name) {
    case 'drive_list':
    case 'drive_read':
    case 'drive_info':
    case 'drive_search':
      return { reads: [str(args.path)].filter(Boolean), writes: [] };
    case 'drive_mkdir':
    case 'drive_write':
      return { reads: [], writes: [str(args.path)].filter(Boolean) };
    case 'drive_copy':
      return { reads: [str(args.source)].filter(Boolean), writes: [str(args.destination)].filter(Boolean) };
    default:
      return undefined;
  }
}

export function isDriveTool(name) {
  return READ_TOOLS.includes(name) || WRITE_TOOLS.includes(name);
}

/**
 * @param {{ version: 1, rules: any[] }} rulesDoc
 * @param {object} exec ejecución del host ({ name, arguments, agent })
 * @param {{ policy?: string, projectedCwd?: string, fs?: typeof fs }} [options]
 * @returns {{ kind: 'deny', reason: string } | { kind: 'ask', reason: string, displayReason: object } | undefined}
 */
export function decideDrive(rulesDoc, exec, { policy, projectedCwd, fs: ioFs } = {}) {
  const targets = driveTargets(exec);
  if (!targets) return undefined;
  const decideOptions = { ...(projectedCwd ? { projectedCwd } : {}), ...(ioFs ? { fs: ioFs } : {}) };
  let ask;
  for (const [tool, list] of [['read', targets.reads], ['write', targets.writes]]) {
    for (const value of list) {
      const decision = decide(rulesDoc, { ...exec, name: tool, arguments: { file_path: value } }, decideOptions);
      if (decision?.kind === 'deny') return { kind: 'deny', reason: `permission-rules: ${decision.reason} (${exec.name}). ${DENY_ADVICE}` };
      if (decision?.kind === 'ask') ask ??= decision.reason;
    }
  }
  const writing = WRITE_TOOLS.includes(exec.name);
  if (!writing && !ask) return undefined;
  const what = exec.name === 'drive_copy'
    ? `copiar ${targets.reads[0] ?? '?'} a ${targets.writes[0] ?? '?'}`
    : exec.name === 'drive_mkdir' ? `crear la carpeta ${targets.writes[0] ?? '?'}`
    : exec.name === 'drive_write' ? `escribir ${targets.writes[0] ?? '?'}` : `leer ${targets.reads[0] ?? '(todas las unidades)'}`;
  const whatEn = exec.name === 'drive_copy'
    ? `copy ${targets.reads[0] ?? '?'} to ${targets.writes[0] ?? '?'}`
    : exec.name === 'drive_mkdir' ? `create the folder ${targets.writes[0] ?? '?'}`
    : exec.name === 'drive_write' ? `write ${targets.writes[0] ?? '?'}` : `read ${targets.reads[0] ?? '(all drives)'}`;
  const reason = ask ? `regla: ${ask.replace(/^regla:\s*/u, '')} (${exec.name})` : `${exec.name}: cambio en Google Drive`;
  if (policy === 'never') {
    return { kind: 'deny', reason: `${reason}: needs the user's confirmation, but this chat has full access and never asks, so it is refused. Tell the user; they can ask again with /permission workspace-write.` };
  }
  return {
    kind: 'ask',
    reason,
    displayReason: {
      en: `Google Drive: ${whatEn}. Changes sync to the account in the cloud.`,
      es: `Google Drive: ${what}. Los cambios se sincronizan con la cuenta en la nube.`,
    },
  };
}

/**
 * Manejador para `ctx.on('tools/pre-execute')`.
 * @param {{ rulesPath?: string, logger?: any, approvalPolicy?: (exec: any) => string | undefined, workingDirectory?: (exec: any) => string | undefined, rules?: { read(): any }, fs?: typeof fs }} options
 */
export function createDriveGate({ rulesPath, logger, approvalPolicy, workingDirectory, rules, fs: ioFs = fs } = {}) {
  const effectiveRulesPath = rulesPath ?? resolveDefaultRulesPath();
  const source = rules ?? createPermissionRules({ rulesPath: effectiveRulesPath, requireSource: true, logger, fs: ioFs });
  const approval = createDriveWriteApproval();
  const policyOf = (exec) => { try { return approvalPolicy?.(exec); } catch { return undefined; } };
  const askedReads = new WeakSet();
  const projectedOf = (exec) => {
    try {
      const value = workingDirectory?.(exec);
      return typeof value === 'string' && (path.isAbsolute(value) || /^[a-z]:[\\/]|^\\\\/i.test(value)) ? value : undefined;
    } catch { return undefined; }
  };
  async function preExecute(exec, next) {
    if (!isDriveTool(exec?.name)) return next();
    let doc;
    try { doc = source.read(); } catch (error) {
      return { kind: 'deny', reason: `dsh-drive: the permission rules could not be read, so Drive access is refused (${error?.message ?? error})` };
    }
    let decision;
    try { decision = decideDrive(doc, exec, { policy: policyOf(exec), projectedCwd: projectedOf(exec), fs: ioFs }); } catch (error) {
      return { kind: 'deny', reason: `dsh-drive: ${error?.message ?? error}` };
    }
    if (decision?.kind === 'ask') {
      approval.markRequested(exec);
      if (READ_TOOLS.includes(exec.name)) askedReads.add(exec);
    }
    return decision ?? next();
  }
  function createReadFilter(exec) {
    let doc;
    try { doc = source.read(); } catch { return () => 'deny'; }
    const projectedCwd = projectedOf(exec);
    const decideOptions = { ...(projectedCwd ? { projectedCwd } : {}), fs: ioFs };
    const approvedRoot = exec && askedReads.has(exec) ? driveTargets(exec)?.reads?.[0] : undefined;
    return (filePath) => {
      try {
        const kind = decide(doc, { name: 'read', arguments: { file_path: filePath }, agent: exec?.agent }, decideOptions)?.kind;
        if (kind === 'ask' && approvedRoot && isInside(filePath, approvedRoot)) return undefined;
        return kind;
      } catch { return 'deny'; }
    };
  }
  return { preExecute, guard: approval.guard, path: effectiveRulesPath, createReadFilter };
}
