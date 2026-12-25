// dsh-drive: Google Drive para los agentes de CLDESH a través de Google Drive para escritorio, que monta
// cada cuenta como una unidad local. No usa OAuth ni la API de Google: lee y (si se activa) escribe en esas
// carpetas, con confinamiento estricto a las raíces detectadas o configuradas.
// Plano HOST, como dsh-office: registra drive_* en cada chat al crearse, pone su control en
// `tools/pre-execute` (reglas de permisos + confirmación de escrituras) y el comando /drive.
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { DEFAULT_LABEL_PATTERN, createRootCache } from './roots.js';
import { limitsFrom } from './ops.js';
import { buildDriveTools } from './tools.js';
import { DEFAULT_RULES_PATH, createDriveGate } from './gate.js';
import { driveCommandText } from './command.js';

export * from './paths.js';
export * from './roots.js';
export * from './gdoc.js';
export * from './ops.js';
export * from './gate.js';
export * from './tools.js';
export * from './command.js';

export const name = 'dsh-drive';
export const inject = ['tools'];
export const Config = z.object({
  autoDetect: z.boolean().default(true).description('Detectar solas las unidades de Google Drive para escritorio (por etiqueta de volumen o por la carpeta «Mi unidad»/«My Drive»).'),
  roots: z.array(z.string()).default([]).description('Carpetas extra que cuentan como Drive (rutas absolutas). Se suman a las detectadas.'),
  labelPattern: z.string().default(DEFAULT_LABEL_PATTERN).description('Expresión regular para reconocer la etiqueta de volumen de Drive.'),
  writes: z.boolean().default(false).description('Activar drive_write, drive_mkdir y drive_copy. Cada escritura pide tu confirmación y respeta las reglas de permisos.'),
  writeEnabled: z.boolean().description('Si se indica, prevalece sobre writes.'),
  subagents: z.boolean().default(true).description('También los subagentes en proceso reciben las herramientas de Drive.'),
  rulesPath: z.string().description('Archivo de reglas de permisos (por defecto el rules.json de dsh-permission-rules del perfil).'),
  readMaxBytes: z.natural().default(2 * 1024 * 1024).description('Tamaño máximo de un archivo de texto para drive_read (bytes).'),
  documentMaxBytes: z.natural().default(50 * 1024 * 1024).description('Tamaño máximo de un Office o PDF para drive_read (bytes).'),
  searchMaxResults: z.natural().default(100).description('Resultados máximos de drive_search.'),
  searchMaxDirs: z.natural().default(5000).description('Carpetas máximas que recorre una búsqueda.'),
  searchSeconds: z.natural().default(20).description('Segundos máximos de una búsqueda.'),
  contentMaxFiles: z.natural().default(200).description('Archivos máximos que lee una búsqueda por contenido.'),
  writeMaxBytes: z.natural().default(10 * 1024 * 1024).description('Tamaño máximo de drive_write (bytes).'),
  copyMaxBytes: z.natural().default(200 * 1024 * 1024).description('Tamaño máximo de drive_copy (bytes).'),
});

export function apply(ctx, config = {}) {
  const limits = limitsFrom(config);
  const cache = createRootCache({ autoDetect: config.autoDetect !== false, roots: config.roots ?? [], labelPattern: config.labelPattern || DEFAULT_LABEL_PATTERN });
  const roots = () => cache.get();
  const gate = createDriveGate({
    rulesPath: typeof config.rulesPath === 'string' && config.rulesPath.trim() ? config.rulesPath.trim() : undefined,
    logger: ctx.logger,
    approvalPolicy: (exec) => {
      const approval = typeof ctx.get === 'function' ? ctx.get('approval') : undefined;
      const session = exec?.agent?.session;
      return approval && session && typeof approval.effectivePolicy === 'function' ? approval.effectivePolicy(session) : undefined;
    },
    workingDirectory: (exec) => {
      const service = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined;
      const session = exec?.agent?.session;
      return service && session && typeof service.get === 'function' ? service.get(session) : undefined;
    },
  });
  // Sin el control previo no hay confirmación: en ese caso las escrituras no se registran (falla cerrada).
  let gated = false;
  if (typeof ctx.on === 'function') {
    ctx.on('tools/pre-execute', gate.preExecute);
    if (typeof ctx.tools?.guard === 'function') {
      ctx.effect(() => ctx.tools.guard(gate.guard), 'dsh-drive.write-guard()');
      gated = true;
    }
  }
  const writeEnabled = (config.writeEnabled ?? config.writes) === true;
  const writes = writeEnabled && gated;
  if (writeEnabled && !gated) ctx.logger?.warn?.('dsh-drive: sin confirmación y guard de herramientas, la escritura queda apagada.');

  const mounted = new WeakSet();
  const mount = (agent) => {
    try {
      if (!agent || mounted.has(agent)) return;
      if (config.subagents === false && isSubagentHeader(agent?.session?.header)) return;
      if (typeof agent?.ctx?.tools?.register !== 'function') return;
      mounted.add(agent);
      agent.ctx.effect(() => {
        const undo = [];
        for (const tool of buildDriveTools({ define: defineTool, roots, limits, writes, readFilter: gate.createReadFilter })) {
          try { undo.push(agent.ctx.tools.register(tool)); } catch (error) {
            ctx.logger?.warn?.(`dsh-drive: no se registró ${tool.name}: ${error?.message ?? String(error)}`);
          }
        }
        return () => {
          mounted.delete(agent);
          for (const dispose of undo) { try { dispose?.(); } catch { /* nada */ } }
        };
      }, 'dsh-drive.tools()');
    } catch (error) {
      ctx.logger?.warn?.(`dsh-drive: ${error?.message ?? String(error)}`);
    }
  };
  try {
    const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined;
    const existing = typeof agents?.list === 'function' ? agents.list() : [];
    for (const agent of Array.isArray(existing) ? existing : []) mount(agent);
  } catch (error) {
    ctx.logger?.warn?.(`dsh-drive: no se pudieron enumerar chats abiertos: ${error?.message ?? String(error)}`);
  }
  ctx.effect(() => ctx.on('agent/created', ({ agent }) => mount(agent)), 'dsh-drive.lifecycle()');

  ctx.effect(() => {
    const commands = typeof ctx.get === 'function' ? ctx.get('commands') : ctx.commands;
    if (!commands || typeof commands.register !== 'function') return () => {};
    const dispose = commands.register({
      name: 'drive',
      description: 'Unidades de Google Drive que ven los agentes (/drive actualizar vuelve a detectarlas)',
      input: { hint: '[actualizar]' },
      handler: async ({ rawInput } = {}) => {
        const raw = String(rawInput ?? '').trim();
        // Un argumento que no es «actualizar» se rechaza: ignorarlo mostraría la
        // lista como si se hubiera entendido.
        if (raw !== '' && !/^(actualizar|refresh|r)$/iu.test(raw)) return { kind: 'error', text: 'Uso: /drive · /drive actualizar' };
        const found = await cache.get({ refresh: raw !== '' });
        return { kind: 'success', text: driveCommandText(found, { writes, rulesPath: gate.path, autoDetect: config.autoDetect !== false }) };
      },
    });
    return typeof dispose === 'function' ? dispose : () => {};
  }, 'dsh-drive.command()');

  return { roots, gate, writes, limits };
}
