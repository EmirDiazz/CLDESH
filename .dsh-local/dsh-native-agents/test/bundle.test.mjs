import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const YAML = require('yaml');
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// Keep `!!js` expressions as source text; the DSH loader evaluates them at boot.
const jsTag = { tag: 'tag:yaml.org,2002:js', resolve: (source) => source };
const patch = YAML.parse(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'), { customTags: [jsTag] });

test('bundle registers only official native host providers', () => {
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(patch.length, 1);
  const rows = patch[0].insert;
  assert.deepEqual(rows.map(({ id, name, config }) => [id, name, config.providerName]), [
    ['subagent-codex', '@deepseek-ai/dsh-subagent-codex', undefined],
    ['subagent-codex-sol', '@deepseek-ai/dsh-subagent-codex', 'codex-sol'],
    ['subagent-codex-luna', '@deepseek-ai/dsh-subagent-codex', 'codex-luna'],
    ['subagent-claude-code', '@deepseek-ai/dsh-subagent-claude-code', undefined],
    ['subagent-claude-opus', '@deepseek-ai/dsh-subagent-claude-code', 'claude-opus'],
    ['subagent-claude-sonnet', '@deepseek-ai/dsh-subagent-claude-code', 'claude-sonnet'],
    ['subagent-claude-haiku', '@deepseek-ai/dsh-subagent-claude-code', 'claude-haiku'],
    ['subagent-claude-fable', '@deepseek-ai/dsh-subagent-claude-code', 'claude-fable'],
  ]);
  assert.equal(new Set(rows.map(({ id }) => id)).size, rows.length);
  assert.ok(rows.every(({ id, name }) => id.startsWith('subagent-') && !name.includes('tool-subagent')));
});

test('unattended permissions preserve sandbox and native approval boundaries', () => {
  const rows = patch[0].insert;
  for (const { name, config } of rows) {
    assert.equal(config.permissionMode, name.endsWith('codex') ? 'approve-for-me' : 'auto');
  }
});

test('codex instances pin models the bundled 0.153.4 runtime accepts', () => {
  const models = patch[0].insert.filter(({ name }) => name.endsWith('codex')).map(({ config }) => config.model);
  assert.deepEqual(models, ['gpt-6-astra', 'gpt-5.6-sol', 'gpt-5.6-luna']);
});

test('claude instances keep native login and only opt into an API key from the environment', () => {
  const claude = patch[0].insert.filter(({ name }) => name.endsWith('claude-code'));
  assert.deepEqual(claude.map(({ config }) => config.model), ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1'], 'the default route is pinned too; routing rejects native rows without a model');
  for (const { config } of claude) {
    assert.match(String(config.env), /process\.env\.DSH_CLAUDE_CODE_API_KEY/);
    assert.doesNotMatch(String(config.env), /sk-ant-/);
  }
});

test('provider versions match the installed DSH release', () => {
  assert.deepEqual(manifest.peerDependencies, {
    '@deepseek-ai/dsh-subagent-claude-code': '0.3.0-rc.2',
    '@deepseek-ai/dsh-subagent-codex': '0.3.0-rc.2',
  });
});
