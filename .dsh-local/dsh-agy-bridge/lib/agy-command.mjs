// Comando /agy de DSH: guarda el contexto de la sesión para Antigravity, registra el servidor MCP
// "dsh" en el proyecto y abre Antigravity CLI (agy) en una ventana aparte. El usuario lo maneja;
// DSH no le envía instrucciones ni lee sus respuestas.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readHandoff, writeHandoff } from './context.mjs';
import { summarizeEvents } from './dsh-client.mjs';
import { redactSecrets } from './mcp-result.mjs';
import { createSessionAffinity } from './session-affinity.mjs';

export const SERVER_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server.mjs');
export const INSTALL_HINT = 'Instala Antigravity CLI en PowerShell con: irm https://antigravity.google/cli/install.ps1 | iex';

/** Ruta de agy.exe: PATH o la carpeta por defecto del instalador oficial. */
export function findAgy({ env = process.env, exists = existsSync } = {}) {
  const dirs = String(env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
  if (env.LOCALAPPDATA) dirs.push(path.join(env.LOCALAPPDATA, 'agy', 'bin'));
  for (const dir of dirs) {
    for (const name of ['agy.exe', 'agy.cmd', 'agy']) {
      const candidate = path.join(dir, name);
      if (exists(candidate)) return candidate;
    }
  }
  return undefined;
}

/** Línea para cmd /s /c: start "título" /D "carpeta" "exe" args… (todo entre comillas exteriores). */
export function startCommandLine(exe, args, cwd) {
  const q = (s) => `"${String(s).replace(/"/g, '')}"`;
  return `"start "Antigravity CLI" /D ${q(cwd)} ${q(exe)}${args.map((a) => ' ' + q(a)).join('')}"`;
}

/**
 * `agy mcp add dsh <node> <server>`. Node no ejecuta un `.cmd`/`.bat` sin shell (EINVAL desde
 * CVE-2024-27980), así que un instalador que solo deja `agy.cmd` necesita pasar por cmd.exe con la
 * línea literal, igual que `startCommandLine`.
 */
export function mcpAddInvocation(exe, nodePath, serverPath, { comspec = process.env.ComSpec || 'cmd.exe' } = {}) {
  const args = ['mcp', 'add', 'dsh', nodePath, serverPath];
  if (!/\.(?:cmd|bat)$/iu.test(exe)) return { command: exe, args, options: {} };
  const q = (s) => `"${String(s).replace(/"/g, '')}"`;
  return { command: comspec, args: ['/d', '/s', '/c', `"${[exe, ...args].map(q).join(' ')}"`], options: { windowsVerbatimArguments: true } };
}

/** Motivo legible de un `mcp add` fallido: tiempo agotado, sistema que bloquea o salida de agy. */
export function mcpAddFailure(r) {
  const code = r?.error?.code;
  if (code === 'ETIMEDOUT') return 'agy mcp add no terminó en 20 s; vuelve a intentar o registra el servidor a mano con «agy mcp add».';
  if (code === 'EPERM' || code === 'EACCES') return `el sistema no dejó ejecutar agy (${code}): un sandbox o los permisos de Windows bloquean procesos hijo.`;
  const detail = String(r?.stderr || r?.stdout || r?.error?.message || '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/gu, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]+/gu, ' ').trim().slice(0, 300);
  // La salida de agy no debería traer credenciales, pero llega a la UI de DSH: se filtra igual.
  return `agy mcp add falló${detail ? `: ${redactSecrets(detail)}` : ` (código ${r?.status ?? 'desconocido'})`}`;
}

export function parseAgyArgs(raw) {
  const words = String(raw ?? '').trim().split(/\s+/).filter(Boolean);
  const remote = words[0] === 'remote' || words[0] === 'remoto';
  const note = (remote ? words.slice(1) : words).join(' ');
  return { remote, note };
}

export function buildHandoff({ sessionId, cwd, model, transcript, note, now = new Date() }) {
  return [
    '# Contexto de DSH',
    '',
    `- Sesión de DSH: ${sessionId ?? 'desconocida'}`,
    `- Proyecto: ${cwd}`,
    ...(model ? [`- Modelo en DSH: ${model}`] : []),
    `- Traspasado: ${now.toISOString()}`,
    '',
    ...(note ? ['## Qué hacer ahora', '', note, ''] : []),
    '## Conversación reciente',
    '',
    transcript || '(sin mensajes todavía)',
    '',
    '## Cómo seguir',
    '',
    '- Para devolver trabajo a DSH (Claude Code, Codex...), usa la herramienta dsh_delegate.',
    '- Antes de terminar, añade un resumen breve con dsh_context_write.',
  ].join('\n');
}

const AGY_HANDOFF_SECTIONS = new Set(['qué hacer ahora', 'conversación reciente', 'cómo seguir']);

/** Secciones de nivel 2 que no genera /agy (p. ej. Decisiones o Pendientes de Antigravity). */
export function preservedAgySections(previous) {
  const text = String(previous ?? '').replace(/\r\n?/gu, '\n');
  const headings = [...text.matchAll(/^[ \t]{0,3}##[ \t]+(.+?)[ \t]*$/gmu)];
  const kept = [];
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    if (AGY_HANDOFF_SECTIONS.has(heading[1].trim().toLowerCase())) continue;
    const start = heading.index;
    const end = index + 1 < headings.length ? headings[index + 1].index : text.length;
    const block = text.slice(start, end).trimEnd();
    if (block) kept.push(block);
  }
  return kept;
}

/** Reemplaza lo que genera /agy y conserva las secciones ajenas del handoff anterior. */
export function mergeAgyHandoff(previous, generated) {
  const kept = preservedAgySections(previous);
  return kept.length === 0 ? generated : `${generated.trimEnd()}\n\n${kept.join('\n\n')}\n`;
}

/** Definición del comando para ctx.commands.register. deps permite sustituir efectos en pruebas. */
export function createAgyCommand(deps = {}) {
  const env = deps.env ?? process.env;
  const affinity = deps.affinity ?? createSessionAffinity({ env, stateDir: deps.stateDir });
  const find = deps.findAgy ?? findAgy;
  const launch = deps.launch ?? ((exe, args, cwd) => {
    // "start" abre una consola nueva e independiente de DSH. La línea va literal
    // (windowsVerbatimArguments): Node escaparía las comillas del título y cmd las leería mal.
    const child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', startCommandLine(exe, args, cwd)], {
      detached: true, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: true,
    });
    child.unref();
  });
  const nodePath = deps.nodePath ?? process.execPath;
  // agy 1.4 solo lee servidores MCP globales; "mcp add" es idempotente (añade o actualiza).
  const registerMcp = deps.registerMcp ?? ((exe) => {
    const { command, args, options } = mcpAddInvocation(exe, nodePath, SERVER_PATH);
    const r = spawnSync(command, args, { encoding: 'utf8', timeout: 20000, windowsHide: true, ...options });
    if (r.status !== 0) throw new Error(mcpAddFailure(r));
  });

  return {
    name: 'agy',
    description: 'Abre Antigravity CLI en este proyecto con el contexto de la sesión (/agy [remote] [qué hacer])',
    input: { hint: '[remote] [qué hacer]' },
    handler: async ({ agent, rawInput }) => {
      const cwd = agent?.session?.header?.cwd ?? process.cwd();
      const header = agent?.session?.header;
      if (header?.origin === 'subagent' || header?.delegationDepth > 0 || agent?.delegationDepth > 0) {
        return { kind: 'error', text: 'Abre /agy desde el chat principal del proyecto para fijar la raíz de DSH. No se guardó ni abrió ninguna sesión.' };
      }
      const { remote, note } = parseAgyArgs(rawInput);
      const exe = find();
      if (!exe) return { kind: 'error', text: `No encuentro Antigravity CLI (agy).\n${INSTALL_HINT}` };
      let transcript = '';
      try {
        transcript = summarizeEvents(agent?.session?.snapshotEvents?.() ?? [], { maxMessages: 16, maxChars: 1200 });
      } catch { /* sin historial legible */ }
      const sel = agent?.session?.header?.model;
      const model = sel && typeof sel === 'object' ? [sel.provider, sel.model].filter(Boolean).join('/') : undefined;
      try {
        registerMcp(exe);
        if (typeof agent?.id === 'string' && agent.id) await affinity.pin(cwd, agent.id);
        const previous = readHandoff(cwd).content;
        const generated = buildHandoff({ sessionId: agent?.id, cwd, model, transcript, note });
        const handoff = writeHandoff(cwd, mergeAgyHandoff(previous, generated));
        launch(exe, remote ? ['--remote-control'] : [], cwd);
        return {
          kind: 'success',
          text: [
            `Antigravity CLI abierto en ${cwd}${remote ? ' con control remoto' : ''}.`,
            `Contexto: ${handoff.file}`,
            'Servidor MCP "dsh" registrado en agy (compruébalo con /mcp dentro de agy).',
            'En agy, pide: «lee el contexto de DSH y continúa». La primera vez aprueba las herramientas dsh_*.',
          ].join('\n'),
        };
      } catch (error) {
        return { kind: 'error', text: `/agy: ${error?.message ?? String(error)}` };
      }
    },
  };
}
