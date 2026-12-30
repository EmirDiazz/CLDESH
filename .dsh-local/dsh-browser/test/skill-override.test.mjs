import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, INTERNAL_SKILL_OVERRIDE, withSkillOverride } from '../lib/index.js';
// La capa de herramientas y su skill son las de la 0.4.1 vendorizada (ver lib/index.js).
import { apply as applyBrowserSkill } from '../lib/upstream-browserskill-041/lib/index.mjs';

const ownSkillPath = new URL('../skill/', import.meta.url);
const memoryJournal = () => ({ records: new Map(), save() {}, release() {} });

function skillService() {
  const registrations = new Map();
  return {
    registrations,
    register(entry) {
      registrations.set(entry.name, entry);
      return () => registrations.delete(entry.name);
    },
  };
}

function scopedContext(skills, agents = []) {
  const listeners = new Map();
  const ctx = {
    tools: { register: () => () => {} },
    get(name) {
      if (name === 'skills') return skills;
      if (name === 'agents') return { list: () => agents };
      return undefined;
    },
    on(name, callback) {
      const list = listeners.get(name) ?? [];
      list.push(callback);
      listeners.set(name, list);
      return () => {};
    },
    inject: () => {},
    effect: () => {},
  };
  return { ctx, listeners };
}

function fakeRunner() {
  return { run: async () => ({ code: 0, stdout: '{}' }), killFor: () => 0, killAll() {} };
}

const internalRunner = () => ({ ...fakeRunner(), native: { openSessions: () => 0 } });

test('el override del navegador interno es la skill del paquete, con sus referencias', () => {
  assert.equal(typeof INTERNAL_SKILL_OVERRIDE.description, 'string');
  assert.match(INTERNAL_SKILL_OVERRIDE.description, /isolated internal Chromium/u);
  assert.equal(INTERNAL_SKILL_OVERRIDE.content, fs.readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8'));
  assert.deepEqual(INTERNAL_SKILL_OVERRIDE.resourceBase, { kind: 'directory', path: fileURLToPath(ownSkillPath) });
  assert.ok(fs.existsSync(path.join(INTERNAL_SKILL_OVERRIDE.resourceBase.path, 'references', 'debugging.md')));
  assert.doesNotMatch(INTERNAL_SKILL_OVERRIDE.content, /existing logins|borrow|replay|downloaded/u);
});

// BrowserSkill 0.4.1 registra su propia skill y ya no acepta `skillOverride`, así que `dsh-browser`
// intercepta el servicio `skills` y registra la suya en lugar de la del plugin.
test('la skill registrada usa el override del navegador interno', () => {
  const globalSkills = skillService();
  const { ctx } = scopedContext(globalSkills);
  apply(ctx, { lazyTools: true }, { createRunner: internalRunner, startJournal: memoryJournal() });

  const entry = globalSkills.registrations.get('browser-skill');
  assert.ok(entry, 'browser-skill queda registrada');
  assert.match(entry.description, /isolated internal Chromium/u);
  assert.doesNotMatch(entry.description, /logged-in Chromium|injected bsk_/u);
  assert.doesNotMatch(entry.content, /existing logins|borrow|replay|downloaded/u);
  assert.equal(entry.content, fs.readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8'));
  assert.doesNotMatch(String(entry.resourceBase.path), /browser-skill-dsh-plugin|upstream-browserskill/u);
});

// El plugin real registra la skill TAMBIÉN en el `ctx` de cada agente (más cercano que la global): sin
// interceptar esa vía, el texto del navegador con logins taparía al nuestro.
test('la skill por agente (agent/created y agentes ya vivos) también usa el override', () => {
  const globalSkills = skillService();
  const liveAgentSkills = skillService();
  const newAgentSkills = skillService();
  const liveAgent = { id: 'a1', ctx: { get: (name) => (name === 'skills' ? liveAgentSkills : undefined) } };
  const newAgent = { id: 'a2', ctx: { get: (name) => (name === 'skills' ? newAgentSkills : undefined) } };
  const { ctx, listeners } = scopedContext(globalSkills, [liveAgent]);
  apply(ctx, {}, { createRunner: internalRunner, startJournal: memoryJournal() });

  assert.equal(liveAgentSkills.registrations.get('browser-skill')?.content, INTERNAL_SKILL_OVERRIDE.content, 'agente que ya existía');
  assert.equal(listeners.get('agent/created')?.length, 1, 'el plugin escucha agent/created');
  listeners.get('agent/created')[0]({ agent: newAgent });
  const entry = newAgentSkills.registrations.get('browser-skill');
  assert.equal(entry?.content, INTERNAL_SKILL_OVERRIDE.content, 'agente nuevo');
  assert.match(entry.description, /isolated internal Chromium/u);
  listeners.get('agent/disposed')[0]({ agent: newAgent });
  assert.ok(newAgentSkills.registrations.has('browser-skill'), 'baja del plugin al descargarse, no al disponer el agente');
});

test('withSkillOverride: la vista del agente es estable y el resto de eventos pasa igual', () => {
  const skills = skillService();
  const agent = { id: 'a1', ctx: { get: () => skills } };
  const { ctx, listeners } = scopedContext(skills, [agent]);
  const view = withSkillOverride(ctx, INTERNAL_SKILL_OVERRIDE);
  assert.equal(view.get('agents').list()[0], view.get('agents').list()[0], 'misma vista para el mismo agente');
  const seen = [];
  view.on('agent/created', ({ agent: given }) => seen.push(given));
  view.on('domain/changed', (change) => seen.push(change));
  listeners.get('agent/created')[0]({ agent });
  listeners.get('domain/changed')[0]({ domain: 'x' });
  assert.equal(seen[0], view.get('agents').list()[0], 'agent/created entrega la vista');
  assert.deepEqual(seen[1], { domain: 'x' }, 'otros eventos no se tocan');
  assert.equal(withSkillOverride(ctx, undefined), ctx, 'sin override devuelve el contexto');
});

test('con un runner externo (sin navegador interno) se conserva la skill del plugin', () => {
  const globalSkills = skillService();
  const { ctx } = scopedContext(globalSkills);
  apply(ctx, {}, { createRunner: fakeRunner, startJournal: memoryJournal() });
  const entry = globalSkills.registrations.get('browser-skill');
  assert.match(entry.content, /Agent Window with existing logins/u);
  assert.equal(entry.source, 'bundled');
});

test('plugin without override retains its embedded upstream skill contract', () => {
  const globalSkills = skillService();
  const { ctx } = scopedContext(globalSkills);
  applyBrowserSkill(ctx, { lazyTools: true }, {
    runnerFactory: () => fakeRunner(),
    startJournal: memoryJournal(),
  });
  const entry = globalSkills.registrations.get('browser-skill');
  assert.match(entry.content, /Agent Window with existing logins/u);
  assert.equal(entry.source, 'bundled');
  assert.ok(entry.resourceBase.path.includes('upstream-browserskill-041'), entry.resourceBase.path);
});
