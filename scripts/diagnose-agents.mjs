import { existsSync } from 'node:fs';
import path from 'node:path';
import { profileRoot, runtimeRoot, runtimePackage, settings, hasCredential } from './dsh-runtime.mjs';

const config = settings();
const providers = config['llm-pi-ai']?.providers || {};
const result = {
  profileRoot,
  runtimeInstalled: existsSync(path.join(runtimeRoot, 'lib', 'bin.js')),
  nativeCodexAuth: existsSync(path.join(process.env.CODEX_HOME || path.join(process.env.USERPROFILE, '.codex'), 'auth.json')),
  nativeClaudeAuth: existsSync(path.join(process.env.USERPROFILE, '.claude', '.credentials.json')),
  packages: Object.fromEntries(['dsh-subagent', 'dsh-subagent-spawn-in-process', 'dsh-tool-subagent', 'dsh-agent-presets'].map(name => [name, existsSync(runtimePackage(name))])),
  credentials: Object.fromEntries(['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ZENMUX_API_KEY', 'OPENROUTER_API_KEY', 'TYPESAFE_API_KEY'].map(ref => [ref, hasCredential(ref)])),
  userPresetDefault: config['agent-presets']?.default,
  apiProviders: Object.entries(providers).map(([id, p]) => ({ id, modelCount: p.models?.length, credentialAvailable: Boolean(p.apiKeyEnv && hasCredential(p.apiKeyEnv)) })),
};
if (process.argv.includes('--network')) {
  throw new Error('Network probes are disabled: the user requested manual credentials configuration and no use of keys.');
}
console.log(JSON.stringify(result, null, 2));
