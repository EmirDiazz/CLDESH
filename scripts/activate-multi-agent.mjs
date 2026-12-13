// Optional, user-run activation. Changes only preset and subagent route settings.
// No credential access, no HTTP requests, no model execution.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { dshHome, yaml, settings } from './dsh-runtime.mjs';

const file = path.join(dshHome, 'settings.yaml');
const config = settings();
const previous = config['subagent-model-selection'] || {};
// Activation is not consent to use Gemini, the parent chat model, or every
// connected provider. Preserve existing choices and add only explicit --allow routes.
const routes = [...(previous.allowedModels || [])];
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 3) {
  const [flag, provider, model] = args.slice(i, i + 3);
  if (flag !== '--allow' || !provider?.trim() || !model?.trim()) throw new Error('Usage: node scripts/activate-multi-agent.mjs [--allow PROVIDER MODEL]...');
  routes.push({ provider, model });
}
const unique = [...new Map(routes.map(r => [`${r.provider}\0${r.model}`, { provider: r.provider, model: r.model }])).values()];
config['agent-presets'] = { ...config['agent-presets'], default: 'multi-agent' };
config['subagent-model-selection'] = { ...previous, enabled: unique.length > 0 && (previous.enabled === true || args.length > 0), allowedModels: unique };
const output = yaml.dump(config, { lineWidth: -1, noRefs: true });
// The backup stays beside the original user settings, never inside exported artifacts.
mkdirSync(dshHome, { recursive: true });
try { readFileSync(file); copyFileSync(file, file + `.before-multi-agent-${Date.now()}`); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const pending = file + `.multi-agent-${process.pid}.tmp`;
writeFileSync(pending, output, { mode: 0o600 });
renameSync(pending, file);
console.log('Multi-agent preset selected for new chats; only explicitly supplied --allow provider/model routes were added. No parent model or provider was auto-authorized. No credentials changed or used.');
