import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const providers = [
  ['@deepseek-ai/dsh-subagent-codex', 'approve-for-me'],
  ['@deepseek-ai/dsh-subagent-claude-code', 'auto'],
];

// La versión esperada es la que fija el perfil (cambia con cada salto del host), no una constante.
const profileManifest = require('../../../package.json');

for (const [specifier, permissionMode] of providers) {
  const manifest = require(`${specifier}/package.json`);
  assert.equal(manifest.version, profileManifest.dependencies[specifier], `${specifier}: instalada ≠ fijada en package.json`);
  const plugin = await import(specifier);
  assert.equal(typeof plugin.apply, 'function', `${specifier} must export apply()`);
  assert.ok(plugin.inject.includes('subagents'), `${specifier} must use the subagent registry`);
  assert.ok(plugin.inject.includes('subprocess'), `${specifier} must use managed subprocesses`);
  const parsed = plugin.Config({ permissionMode });
  assert.equal(parsed.permissionMode, permissionMode);
  process.stdout.write(`${specifier}: provider import and permission mode verified\n`);
}

if (process.platform === 'win32' && process.arch === 'x64') {
  const claudePayload = dirname(require.resolve('@anthropic-ai/claude-agent-sdk-win32-x64/package.json'));
  const codexPayload = dirname(require.resolve('@openai/codex-win32-x64/package.json'));
  assert.ok(existsSync(join(claudePayload, 'claude.exe')), 'Claude Code SDK Windows payload is missing');
  assert.ok(existsSync(join(codexPayload, 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe')), 'Codex Windows payload is missing');
  process.stdout.write('Windows native payloads: present\n');
}
