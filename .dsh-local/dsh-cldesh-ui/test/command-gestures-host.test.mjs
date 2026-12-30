// Comandos escritos dentro de un mensaje, de punta a punta en un host temporal con el preset real y un
// modelo falso: qué le llega al modelo y qué queda hecho (objetivo, loop, modo plan).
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

test('un mensaje con comandos los aplica todos y llega entero', { timeout: 120_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-gestures-'));
  const project = join(home, 'project');
  mkdirSync(project);
  const links = [join(home, 'node_modules'), join(project, 'node_modules')];
  for (const link of links) symlinkSync(join(profileDir, 'node_modules'), link, 'junction');
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  let ctx;
  let handle;
  let release;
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
    const profile = loadProfileDirectory('gestures-test', profileDir, anchor);
    const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);
    const omit = new Set(['session-telemetry-otel', 'credentials', 'session-log-download', 'session-title-llm', 'llm-retry', 'goal-round-driver']);
    const hostRows = effective.slice(0, hostBoundaryIndex(effective)).filter((entry) => !omit.has(entry.id));
    addUserQuestionsRelayRow(effective, hostRows);
    const selection = hostRows.find((entry) => entry.id === 'subagent-model-selection-settings');
    selection.config = { ...selection.config, enabled: true, allowedModels: [{ provider: 'gestures-fake', model: 'local-only' }] };
    addPresetRows(effective, hostRows);
    // Las mismas filas que monta scripts/verify-goal-loop.mjs para que el preset real levante.
    for (const id of ['workspace', 'subagent-codex', 'subagent-codex-sol', 'subagent-claude-code', 'subagent-claude-opus', 'subagent-claude-sonnet', 'subagent-claude-haiku', 'subagent-claude-fable', 'subagent-cline', 'llm-pi-ai-local', 'claude-ui', 'model-picker', 'dsh-subagent-routing', 'checkpoints']) {
      const row = effective.find((entry) => entry.id === id);
      if (row && !hostRows.some((entry) => entry.id === id)) hostRows.push(row);
    }
    normalizeWorkflowRows(hostRows);
    const configPath = join(project, 'cordis.yml');
    writeFileSync(configPath, '[]\n');
    ctx = await boot('gestures-test', configPath, [{ insert: hostRows }], (hostCtx) => provideProfileContext(hostCtx, {
      profile, profileDir, installAnchor: anchor, projectDir: project, home, name: 'gestures-test',
    }), pathToFileURL(join(home, 'profile', 'package.json')).href);
    release = ctx.llm.registerAdapter(['gestures-fake'], new EchoAdapter());

    const chat = async (label) => {
      const workspace = join(home, `workspace-${label}`);
      mkdirSync(workspace, { recursive: true });
      return ctx.agents.create({
        sessionId: randomUUID(),
        meta: { cwd: workspace, agentPreset: 'multi-agent' },
        agentOptions: { provider: 'gestures-fake', model: 'local-only' },
        setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
      });
    };
    const send = async (agent, text) => {
      const before = requests.length;
      agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }));
      await agent.whenIdle();
      assert.ok(requests.length > before, `«${text}» llegó al modelo`);
      return JSON.stringify(requests[before]);
    };
    const command = async (agent, line) => (await ctx.commands.execute(agent, line, [], new AbortController().signal)).result;

    handle = await chat('objetivo');
    const agent = handle.agent;
    const first = await send(agent, 'arregla el login /goal /grill-me /learn');
    assert.match(first, /arregla el login \/goal \/grill-me \/learn/u, 'el mensaje llega como se escribió');
    for (const name of ['goal', 'grill-me', 'learn']) assert.ok(first.includes(`La persona escribió /${name} en su mensaje`), `llega la instrucción de /${name}`);
    assert.match(first, /antes de marcar completo el objetivo/u, '/learn espera al cierre del objetivo');
    const shown = await command(agent, '/goal');
    assert.match(shown.text, /Objetivo: arregla el login\n/u, `el comando ve el objetivo creado: ${shown.text}`);
    assert.match((await command(agent, '/goal clear')).text, /Objetivo borrado/u);

    // El historial conserva las instrucciones del primer turno: no tiene que haber ninguna nueva.
    const injections = (request) => request.split('La persona escribió /').length - 1;
    const literal = await send(agent, 'mira `/goal` y "/learn" en la ruta /usr/bin');
    assert.equal(injections(literal), injections(first), 'código, comillas y rutas no aplican nada');
    assert.equal((await command(agent, '/goal')).text.startsWith('No hay ningún objetivo'), true, 'código y comillas no crean objetivos');

    // Las palabras de control siguen sirviendo escritas antes del comando.
    await send(agent, 'deja el panel sin errores /goal');
    const paused = await send(agent, 'pausa /goal');
    assert.ok(paused.includes('Ya ejecuté /goal pausa'), 'el modelo recibe el resultado');
    assert.match((await command(agent, '/goal')).text, /Estado: en pausa\nObjetivo: deja el panel sin errores\n/u);
    await command(agent, '/goal clear');

    const planner = await chat('plan');
    const planned = await send(planner.agent, 'migra la base /plan');
    assert.ok(planned.includes('La persona escribió /plan en su mensaje'));
    assert.match((await command(planner.agent, '/plan off')).text, /Plan mode off|Leaving plan mode|cancelled/u, 'el chat quedó en modo plan');
    await planner.dispose();

    const looper = await chat('loop');
    const looped = await send(looper.agent, 'revisa el deploy /loop 5m');
    assert.ok(looped.includes('La persona escribió /loop en su mensaje'));
    const status = await command(looper.agent, '/loop');
    assert.match(status.text, /5m/u, `el loop quedó activo: ${status.text}`);
    assert.match(status.text, /revisa el deploy/u);
    await command(looper.agent, '/loop stop');
    // A ritmo propio el turno en curso es la primera ronda: no se encola otra enseguida.
    const before = requests.length;
    await send(looper.agent, 'resume el estado /loop');
    assert.equal(requests.length, before + 1, 'la tarea se hizo una sola vez');
    await command(looper.agent, '/loop stop');
    await looper.dispose();
  } finally {
    await handle?.dispose();
    release?.();
    await ctx?.fiber.dispose();
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    for (const link of links) if (existsSync(link)) rmdirSync(link);
    removeVerificationProfile(home);
    rmSync(home, { recursive: true, force: true });
  }
});
