// Vista previa de ramas (chats hijos) y subagentes, sin cuentas ni modelos reales.
//   node .dsh-local/dsh-session-tools/preview-branches.mjs [puerto=3093] [--launcher <puerto>]
// Siembra un chat principal que abre una rama con start_session, recibe su aviso, le contesta con
// send_session_message, se bifurca con /fork y lanza tres subagentes simulados: uno termina, otro
// falla y otro queda trabajando (para probar «Detener»). Home temporal propio; Ctrl+C lo cierra.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import * as dshHost from '../../scripts/dsh-runtime.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const profileDir = resolve(here, '..', '..');
const port = Number(process.argv[2] ?? 3093);
const previewHome = mkdtempSync(join(tmpdir(), 'cldesh-ramas-'));
process.env.DSH_HOME = previewHome;
const anchor = dshHost.hostAnchor;
const fromDsh = createRequire(anchor);
const load = (name) => import(pathToFileURL(fromDsh.resolve('@deepseek-ai/' + name)).href);
const [{ boot, composeEntries, loadProfileDirectory }, { provideCmdline }, { LlmAdapter, ToolCallId, createUserMessage }] = await Promise.all([
  load('dsh-app-boot'), load('dsh-cmdline'), load('dsh-llm'),
]);

// El aviso de pruebas internas tapa la interfaz: se da por aceptado en el home temporal.
try {
  const client = join(dirname(fromDsh.resolve('@deepseek-ai/dsh-client-ui-settings-models/package.json')), 'lib', 'client.js');
  const version = /WELCOME_NOTICE_VERSION = "([^"]+)"/u.exec(readFileSync(client, 'utf8'))?.[1];
  if (version) writeFileSync(join(previewHome, 'settings.yaml'), `ui-onboarding:\n  welcomeNoticeVersion: ${JSON.stringify(version)}\n`);
} catch { /* sin aviso conocido */ }

const project = join(previewHome, 'project');
mkdirSync(project);
symlinkSync(join(profileDir, 'node_modules'), join(project, 'node_modules'), 'junction');
const configPath = join(project, 'cordis.yml');
writeFileSync(configPath, '[]\n');
const profile = loadProfileDirectory('ramas-preview', profileDir, anchor);
// Los ajustes que cambie la vista previa (Subagentes, Ajustes) se escriben en el patch del perfil
// (`profileContext.patchPath`). Se usa una COPIA en el home temporal, con los cambios de la vista
// previa como filas propias: así nada toca el `cordis.patch.yml` real y la memoria coincide con el
// archivo (si no, el servicio de ajustes ve otra revisión y rechaza cada escritura).
const previewPatches = [
  { id: 'subagent-model-selection-settings', config: { enabled: true, allowedModels: [{ provider: 'preview-offline', model: 'revision-ui' }] } },
];
const patchCopy = join(previewHome, 'cordis.patch.yml');
writeFileSync(patchCopy, `${readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8').replace(/\s*$/u, '\n')}${previewPatches.map((row) => `- ${JSON.stringify(row)}`).join('\n')}\n`);
const entries = composeEntries([...profile.layers.map((layer) => layer.patches), [...profile.patches, ...previewPatches]]);
const disabled = new Set(['browserskill', 'dsh-browser', 'mcp-jev', 'session-telemetry-otel', 'codex-subscription', 'session-title-llm']);
for (const entry of entries) {
  if (disabled.has(entry.id)) entry.disabled = true;
  if (entry.id === 'permission-rules') entry.config = { ...entry.config, rulesPath: join(previewHome, 'permission-rules.json') };
}

const BRANCH_TAG = '[rama-preview]';
const lastText = (messages, predicate) => {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role === 'user' && predicate(message)) return { index: i, text: (message.content ?? []).map((part) => part?.text ?? '').join('') };
  }
  return { index: -1, text: '' };
};
function* say(text) {
  yield { type: 'block-start', index: 0, blockType: 'text' };
  yield { type: 'text-delta', index: 0, text };
  yield { type: 'block-end', index: 0, block: { type: 'text', text } };
  yield { type: 'usage', usage: { inputTokens: 1800, outputTokens: 240 } };
  yield { type: 'finish', reason: { kind: 'stop' } };
}
function* calls(list) {
  for (const [index, [name, args, prefix]] of list.entries()) {
    const id = ToolCallId(`${prefix}-${randomUUID().slice(0, 8)}`);
    const raw = JSON.stringify(args);
    yield { type: 'block-start', index, blockType: 'tool-call' };
    yield { type: 'tool-call-delta', index, id, name, argumentsDelta: raw };
    yield { type: 'block-end', index, block: { type: 'tool-call', id, name, arguments: raw } };
  }
  yield { type: 'usage', usage: { inputTokens: 2400, outputTokens: 180 } };
  yield { type: 'finish', reason: { kind: 'tool-calls' } };
}
const wait = (ms, signal) => new Promise((done, fail) => {
  const timer = setTimeout(done, ms);
  signal?.addEventListener?.('abort', () => { clearTimeout(timer); fail(signal.reason ?? new Error('cancelado')); }, { once: true });
});

class PreviewAdapter extends LlmAdapter {
  async listModels(provider) {
    return ['coordinador-ui', 'revision-ui'].map((id) => ({ provider, id, name: `${id} (simulado)` }));
  }
  async resolveModel(provider, model) {
    return { provider, id: model, name: `${model} (simulado)`, context: { contextWindow: 128000 }, reasoning: { efforts: ['low', 'medium', 'high'].map((id) => ({ id, name: id })), defaultEffort: 'medium' } };
  }
  async *stream(options) {
    const messages = options.messages ?? [];
    const all = JSON.stringify(messages);
    const has = (name) => (options.tools ?? []).some((tool) => tool.name === name);
    // Subagentes simulados: «lento» queda trabajando, «falla» termina con error, el resto contesta.
    if (options.model === 'revision-ui') {
      if (all.includes('subagente lento')) { await wait(15 * 60_000, options.signal); }
      if (all.includes('subagente que falla')) { await wait(1500, options.signal); throw new Error('El proveedor simulado cortó la conexión (prueba de fallo).'); }
      await wait(1200, options.signal);
      yield* say('Revisé la navegación entre ramas: el botón «Volver al chat de origen» lleva al padre y la fila de la rama muestra su estado.');
      return;
    }
    // Rama abierta con start_session: contesta su encargo y, si recibe un mensaje del origen, lo responde.
    // Se mira solo el primer mensaje de persona: el chat principal también lleva la marca en sus llamadas.
    const first = messages.find((m) => m?.role === 'user' && m?.source?.kind === 'user');
    if (JSON.stringify(first ?? {}).includes(BRANCH_TAG)) {
      await wait(1500, options.signal);
      const incoming = lastText(messages, (m) => JSON.stringify(m).includes('mensaje-de-otro-chat'));
      if (incoming.index >= 0 && !all.slice(all.indexOf('mensaje-de-otro-chat')).includes('Listo el modo oscuro')) {
        yield* say('Listo el modo oscuro: el contraste del borde sube a 4,8:1.');
        return;
      }
      yield* say('Revisé el contraste del panel en claro: texto 7,1:1 y bordes 3,2:1. Falta el modo oscuro.');
      return;
    }
    // Chat principal.
    const notice = lastText(messages, (m) => JSON.stringify(m).includes('[Aviso de chat]'));
    const person = lastText(messages, (m) => m?.source?.kind === 'user');
    if (notice.index > person.index) {
      const childId = /\(([^)]+)\) que abriste/u.exec(notice.text)?.[1];
      if (childId && has('send_session_message') && !all.includes('preview-send-')) {
        yield* calls([['send_session_message', { session_id: childId, message: 'Gracias. Sigue con el modo oscuro y avísame el contraste del borde.' }, 'preview-send']]);
        return;
      }
      yield* say('Recibí el aviso de la rama «Revisar contraste del panel». Lo reviso antes de darlo por hecho.');
      return;
    }
    if (/vista de ramas/iu.test(person.text) && !all.slice(all.lastIndexOf('Vista de ramas')).includes('preview-start-')) {
      const list = [];
      if (has('start_session')) list.push(['start_session', { title: 'Revisar contraste del panel', initiation: 'user_asked', prompt: `${BRANCH_TAG} Revisa el contraste del panel de subagentes en claro y oscuro y contesta con las cifras. No modifiques archivos.` }, 'preview-start']);
      if (has('authorized_subagent')) {
        for (const [description, prompt, effort] of [
          ['Revisar navegación entre ramas', 'Revisión breve de navegación. No ejecutes herramientas.', 'high'],
          ['Probar un fallo del proveedor', 'Esto es un subagente que falla a propósito.', 'medium'],
          ['Auditar el árbol de sesiones', 'Esto es un subagente lento: queda trabajando hasta que lo detengas.', 'low'],
        ]) {
          list.push(['authorized_subagent', { provider: 'preview-offline', model: 'revision-ui', reasoning_effort: effort, description, prompt, run_in_background: true }, 'preview-sub']);
        }
      }
      yield* calls(list);
      return;
    }
    yield* say('Abrí la rama «Revisar contraste del panel» y lancé tres subagentes de prueba. Te aviso cuando contesten.');
  }
}

let ctx;
let handle;
let release;
async function stop() {
  try { await handle?.dispose(); } catch { /* ignore */ }
  try { release?.(); } catch { /* ignore */ }
  let timer;
  await Promise.race([ctx?.fiber.dispose(), new Promise((done) => { timer = setTimeout(done, 8000); })]);
  clearTimeout(timer);
  try { rmSync(join(project, 'node_modules')); } catch { /* junction */ }
}
try {
  ctx = await boot('ramas-preview', configPath, [{ insert: entries }], async (root) => {
    root.provide('profileContext', {
      name: 'ramas-preview', dir: profileDir, patchPath: patchCopy, installAnchor: anchor,
      startedBundles: profile.layers.map((layer) => layer.packageName), cwd: previewHome, home: previewHome, overlays: [], overlayPaths: [], telemetryDisabledEnv: '1',
    });
    provideCmdline(root, { args: ['--port', String(port), '--no-open'], exit: (code) => { process.exitCode = code; } });
  }, pathToFileURL(join(profileDir, 'package.json')).href);
  release = ctx.llm.registerAdapter(['preview-offline'], new PreviewAdapter());
  const workspacePath = join(previewHome, 'workspace');
  mkdirSync(workspacePath);
  writeFileSync(join(workspacePath, 'README.md'), '# Proyecto de prueba\n\nSembrado por la vista previa de ramas.\n');
  const workspace = await ctx.workspaceRegistry.create(workspacePath, 'Ramas · prueba local');
  handle = await ctx.agents.create({
    sessionId: randomUUID(), meta: { cwd: workspacePath, agentPreset: 'multi-agent' },
    agentOptions: { provider: 'preview-offline', model: 'coordinador-ui', reasoningEffort: 'high' },
    setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
  });
  await workspace.attachSession(handle.agent.session.id);
  ctx.sessionTitle.rename(handle.agent.session, 'Ramas y subagentes · simulación');
  handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Vista de ramas: abrí una rama para el contraste y tres subagentes de prueba.' }], source: { kind: 'user' } }));
  await handle.agent.whenIdle();
  if (process.env.PREVIEW_DEBUG) {
    try {
      const routes = ctx.get('connection')?.fetchRoutes;
      process.stdout.write(`PREVIEW_ROUTES ${[...(routes?.keys?.() ?? [])].filter((path) => /dsh-/u.test(path)).join(' ')}\n`);
    } catch (error) { process.stdout.write(`PREVIEW_ROUTES ? ${error?.message}\n`); }
    for (const event of handle.agent.session.snapshotEvents()) {
      if (/tool/u.test(event.type)) process.stdout.write(`PREVIEW_EVENT ${JSON.stringify(event).slice(0, 700)}\n`);
    }
  }
  // Un /fork real del chat principal: aparece como otra rama con su linaje.
  if (!process.argv.includes('--no-fork')) {
    const fork = ctx.commands.find(handle.agent, 'fork');
    const result = await fork?.handler({ agent: handle.agent, rawInput: 'Alternativa de diseño' });
    process.stdout.write(`PREVIEW_FORK ${result?.kind}: ${result?.text}\n`);
  }
  writeFileSync(join(previewHome, 'preview.json'), JSON.stringify({ home: previewHome, sessionId: handle.agent.session.id, pid: process.pid, port }, null, 2));
  const launcherIndex = process.argv.indexOf('--launcher');
  if (launcherIndex >= 0) {
    const launcherPort = Number(process.argv[launcherIndex + 1]);
    const connection = ctx.get?.('connection');
    let target = connection?.authenticatedUrl?.(`http://127.0.0.1:${port}/`);
    if (!target) {
      const entries = [];
      ctx.emit?.(ctx.get?.('webServer'), 'webserver/entry-url', `http://127.0.0.1:${port}`, entries);
      target = (entries.find((e) => e?.open && e?.url) ?? entries.find((e) => e?.url))?.url;
    }
    if (Number.isInteger(launcherPort) && target) {
      const { createServer } = await import('node:http');
      const launcher = createServer((request, response) => {
        const suffix = request.url && request.url !== '/' ? request.url.replace(/^\/+/u, '') : '';
        const url = new URL(String(target));
        if (suffix.startsWith('s/')) url.hash = '';
        response.writeHead(302, { location: url.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
        response.end();
      });
      await new Promise((done) => launcher.listen(launcherPort, '127.0.0.1', done));
      process.stdout.write(`PREVIEW_LAUNCHER http://127.0.0.1:${launcherPort}/\n`);
    }
  }
  process.stdout.write(`PREVIEW_READY ${previewHome} ${handle.agent.session.id}\n`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stop().then(() => process.exit(0), () => process.exit(1)); });
} catch (error) {
  await stop();
  throw error;
}
