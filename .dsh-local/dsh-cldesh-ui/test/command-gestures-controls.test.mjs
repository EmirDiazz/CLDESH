// Comandos dentro de un mensaje que piden un control («listo /loop stop», «gracias /goal pausa»), el
// estado real del objetivo al actualizarlo y los chats bifurcados. Host temporal, preset real y modelo falso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as dshHost from '../../../scripts/dsh-runtime.mjs';
import {
  addPresetRows, addUserQuestionsRelayRow, hostBoundaryIndex, normalizeWorkflowRows, provideProfileContext, removeVerificationProfile,
} from '../../../scripts/verification-profile.mjs';

const profileDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('controles escritos dentro del mensaje, objetivo pausado y chats bifurcados', { timeout: 180_000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-gesture-controls-'));
  const project = join(home, 'project');
  mkdirSync(project);
  const links = [join(home, 'node_modules'), join(project, 'node_modules')];
  for (const link of links) symlinkSync(join(profileDir, 'node_modules'), link, 'junction');
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  let ctx;
  let release;
  const handles = [];
  try {
    const anchor = dshHost.hostAnchor;
    const fromDsh = createRequire(anchor);
    const load = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);
    const [{ boot, composeEntries, loadProfileDirectory }, { LlmAdapter, createUserMessage }] = await Promise.all([
      load('@deepseek-ai/dsh-app-boot'), load('@deepseek-ai/dsh-llm'),
    ]);
    const requests = [];
    class EchoAdapter extends LlmAdapter {
      async *stream(options) {
        requests.push(options.messages ?? []);
        yield { type: 'block-start', index: 0, blockType: 'text' };
        yield { type: 'text-delta', index: 0, text: 'Hecho.' };
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Hecho.' } };
        yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      }
    }
    const profile = loadProfileDirectory('gesture-controls-test', profileDir, anchor);
    const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);
    const omit = new Set(['session-telemetry-otel', 'credentials', 'session-log-download', 'session-title-llm', 'llm-retry', 'goal-round-driver']);
    const hostRows = effective.slice(0, hostBoundaryIndex(effective)).filter((entry) => !omit.has(entry.id));
    addUserQuestionsRelayRow(effective, hostRows);
    const selection = hostRows.find((entry) => entry.id === 'subagent-model-selection-settings');
    selection.config = { ...selection.config, enabled: true, allowedModels: [{ provider: 'controls-fake', model: 'local-only' }] };
    addPresetRows(effective, hostRows);
    for (const id of ['workspace', 'subagent-codex', 'subagent-codex-sol', 'subagent-claude-code', 'subagent-claude-opus', 'subagent-claude-sonnet', 'subagent-claude-haiku', 'subagent-claude-fable', 'subagent-cline', 'llm-pi-ai-local', 'claude-ui', 'model-picker', 'dsh-subagent-routing', 'checkpoints']) {
      const row = effective.find((entry) => entry.id === id);
      if (row && !hostRows.some((entry) => entry.id === id)) hostRows.push(row);
    }
    normalizeWorkflowRows(hostRows);
    const configPath = join(project, 'cordis.yml');
    writeFileSync(configPath, '[]\n');
    ctx = await boot('gesture-controls-test', configPath, [{ insert: hostRows }], (hostCtx) => provideProfileContext(hostCtx, {
      profile, profileDir, installAnchor: anchor, projectDir: project, home, name: 'gesture-controls-test',
    }), pathToFileURL(join(home, 'profile', 'package.json')).href);
    release = ctx.llm.registerAdapter(['controls-fake'], new EchoAdapter());

    const chat = async (label) => {
      const workspace = join(home, `workspace-${label}`);
      mkdirSync(workspace, { recursive: true });
      const handle = await ctx.agents.create({
        sessionId: randomUUID(),
        meta: { cwd: workspace, agentPreset: 'multi-agent' },
        agentOptions: { provider: 'controls-fake', model: 'local-only' },
        setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
      });
      handles.push(handle);
      return handle.agent;
    };
    const send = async (agent, text) => {
      const before = requests.length;
      agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }));
      await agent.whenIdle();
      assert.ok(requests.length > before, `«${text}» llegó al modelo`);
      // Solo lo nuevo de este turno: las instrucciones de turnos anteriores siguen en el historial.
      return JSON.stringify(requests[before].slice(-6));
    };
    const command = async (agent, line) => (await ctx.commands.execute(agent, line, [], new AbortController().signal)).result;

    await t.test('«… /loop stop» detiene el loop y no arranca otro', async () => {
      const agent = await chat('loop-stop');
      await command(agent, '/loop 5m revisa el deploy');
      await agent.whenIdle();
      const request = await send(agent, 'ya terminamos, gracias /loop stop');
      const status = (await command(agent, '/loop')).text;
      assert.match(status, /^No hay loop activo/u, `quedó un loop: ${status}`);
      assert.ok(request.includes('Ya ejecuté /loop stop'), 'el modelo se entera del control');
    });

    await t.test('«pausa /loop» pausa el loop activo', async () => {
      const agent = await chat('loop-pause');
      await command(agent, '/loop 5m revisa el deploy');
      await agent.whenIdle();
      await send(agent, 'pausa /loop');
      const status = (await command(agent, '/loop')).text;
      assert.match(status, /^Loop en pausa/u, status);
      await command(agent, '/loop stop');
    });

    await t.test('«… /goal pause» pausa sin pisar el objetivo', async () => {
      const agent = await chat('goal-pause');
      await send(agent, 'deja el panel sin errores /goal');
      const request = await send(agent, 'gracias, por hoy está bien /goal pause.');
      const shown = (await command(agent, '/goal')).text;
      assert.match(shown, /Estado: en pausa\nObjetivo: deja el panel sin errores\n/u, shown);
      assert.ok(request.includes('Ya ejecuté /goal pause'), request);
    });

    await t.test('actualizar un objetivo en pausa avisa que no hay rondas automáticas', async () => {
      const agent = await chat('goal-paused-edit');
      await send(agent, 'deja el panel sin errores /goal');
      await command(agent, '/goal pause');
      const request = await send(agent, 'ahora arregla el login /goal /grill-me');
      assert.ok(request.includes('Actualicé el objetivo vigente'), 'el objetivo se actualiza');
      assert.match(request, /en pausa[^"]*\/goal resume/u, 'se avisa que no sigue solo');
    });

    await t.test('--rondas fija el límite y no queda en el objetivo', async () => {
      const agent = await chat('goal-rounds');
      await send(agent, 'arregla /goal el login --rondas 7');
      const shown = (await command(agent, '/goal')).text;
      assert.match(shown, /Objetivo: arregla el login\n/u, shown);
      assert.match(shown, /Rondas: \d+\/7/u, shown);
    });

    await t.test('un /loop dentro del mensaje avisa el reemplazo y el objetivo activo; un objetivo largo avisa su costo', async () => {
      const agent = await chat('loop-warnings');
      await command(agent, '/loop 5m revisa el deploy');
      await agent.whenIdle();
      const replaced = await send(agent, 'ahora mira los logs /loop 10m');
      assert.ok(replaced.includes('Reemplazó el loop que estaba activo'), 'avisa el reemplazo');
      await command(agent, '/loop stop');
      const long = await send(agent, `${'revisa cada módulo '.repeat(120)}/goal`);
      assert.match(long, /el objetivo tiene \d+ caracteres/u, 'avisa el objetivo largo');
      const doubled = await send(agent, 'y de paso mira el CI /loop 10m');
      assert.ok(doubled.includes('Hay un objetivo activo que también encola sus rondas'), 'avisa los dos impulsores');
      await command(agent, '/loop stop');
      await command(agent, '/goal clear');
    });

    await t.test('en un chat bifurcado con /fork los comandos del mensaje se aplican', async () => {
      const agent = await chat('fork');
      await send(agent, 'hola');
      const forked = await command(agent, '/fork copia');
      const id = /sesión (\S+)/u.exec(forked.text)?.[1];
      const child = id && ctx.agents.get(id);
      assert.ok(child, `/fork creó un chat vivo: ${forked.text}`);
      assert.ok(child.session.header.parentSession, 'el fork conserva el linaje');
      const request = await send(child, 'revisa el panel /goal /grill-me');
      assert.ok(request.includes('La persona escribió /goal en su mensaje'), 'los comandos se aplican en el fork');
    });
  } finally {
    for (const handle of handles) await handle.dispose().catch(() => {});
    release?.();
    await ctx?.fiber.dispose();
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    for (const link of links) if (existsSync(link)) rmdirSync(link);
    removeVerificationProfile(home);
    rmSync(home, { recursive: true, force: true });
  }
});
