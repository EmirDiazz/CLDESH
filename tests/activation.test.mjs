import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { profileRoot, yaml } from '../scripts/dsh-runtime.mjs';

test('manual activation preserves unrelated settings and credentials, deduplicates routes, and backs up', () => {
  const tempRoot = path.join(profileRoot, '.dsh-local', 'test-homes');
  mkdirSync(tempRoot, { recursive: true });
  const home = mkdtempSync(path.join(tempRoot, 'activation-'));
  try {
    const settings = {
      'agent-presets': { default: 'standard' },
      'agent-default-model': { provider: 'manual-gateway', model: 'custom-code-model' },
      'llm-pi-ai': { providers: { 'manual-gateway': { apiKeyEnv: 'DUMMY_REF', baseURL: 'https://example.invalid/v1' } } },
      'subagent-model-selection': { enabled: false, allowedModels: [{ provider: 'google', model: 'gemini-4-argon' }] },
      'unrelated-plugin': { values: ['unchanged', 123] },
    };
    const original = yaml.dump(settings);
    writeFileSync(path.join(home, 'settings.yaml'), original);
    writeFileSync(path.join(home, '.credentials.yaml'), 'do-not-read-or-use-this-test-sentinel');
    const run = () => spawnSync(process.execPath, ['scripts/activate-multi-agent.mjs', '--allow', 'another-api', 'agent-model'], {
      cwd: profileRoot, env: { ...process.env, DSH_HOME: home }, encoding: 'utf8',
    });
    let result = run();
    assert.equal(result.status, 0, result.stderr);
    const updated = yaml.load(readFileSync(path.join(home, 'settings.yaml'), 'utf8'));
    assert.equal(updated['agent-presets'].default, 'multi-agent');
    assert.equal(updated['subagent-model-selection'].enabled, true);
    assert.equal(updated['subagent-model-selection'].allowedModels.length, 2);
    assert.ok(!updated['subagent-model-selection'].allowedModels.some(r => r.provider === 'manual-gateway'), 'parent route is not implicitly authorized');
    assert.deepEqual(updated['llm-pi-ai'], settings['llm-pi-ai']);
    assert.deepEqual(updated['unrelated-plugin'], settings['unrelated-plugin']);
    assert.equal(readFileSync(path.join(home, '.credentials.yaml'), 'utf8'), 'do-not-read-or-use-this-test-sentinel');
    const backup = readdirSync(home).find(file => file.startsWith('settings.yaml.before-multi-agent-'));
    assert.equal(readFileSync(path.join(home, backup), 'utf8'), original);
    result = run();
    assert.equal(result.status, 0, result.stderr);
    const twice = yaml.load(readFileSync(path.join(home, 'settings.yaml'), 'utf8'));
    assert.equal(twice['subagent-model-selection'].allowedModels.length, 2);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
