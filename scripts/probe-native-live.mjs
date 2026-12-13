// Opt-in LIVE probe: sends one tiny task to each native provider instance from
// dsh-native-agents/cordis.patch.yml through DSH's own provider code. It uses
// your Claude Code / Codex logins and spends a small amount of quota. It does not
// open a DSH Host, touch ~/.dsh storage, or read credential files.
//   node scripts/probe-native-live.mjs [providerName...]
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { profileRoot, runtimeRequire, importRuntime } from './dsh-runtime.mjs';

const require = createRequire(path.join(profileRoot, 'package.json'));
const YAML = runtimeRequire('js-yaml');
const jsType = new YAML.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (source) => new Function(`return (${source});`)() });
const patch = YAML.load(readFileSync(path.join(profileRoot, '.dsh-local', 'dsh-native-agents', 'cordis.patch.yml'), 'utf8'), { schema: YAML.DEFAULT_SCHEMA.extend([jsType]) });
const rows = patch.flatMap((entry) => entry.insert ?? []);
const wanted = process.argv.slice(2);

// Desktop/IDE hosts export variables that redirect Claude Code; DSH's own launch does not.
for (const name of Object.keys(process.env)) if (/^(ANTHROPIC|CLAUDE)/.test(name)) delete process.env[name];

const [{ Context }, { default: SubagentRuntime }, { default: LocalSubprocessRuntime }] = await Promise.all([
  importRuntime('cordis'), importRuntime('dsh-subagent'), importRuntime('dsh-subprocess-local'),
]);
const ctx = new Context();
const workspace = mkdtempSync(path.join(tmpdir(), 'dsh-native-probe-'));
let failed = 0;
try {
  await ctx.plugin(SubagentRuntime);
  await ctx.plugin(LocalSubprocessRuntime);
  const names = [];
  for (const row of rows) {
    await ctx.plugin(await import(require.resolve(row.name)), row.config);
    names.push(row.config.providerName ?? (row.name.endsWith('codex') ? 'codex' : 'claude-code'));
  }
  for (const name of names.filter((n) => !wanted.length || wanted.includes(n))) {
    const started = Date.now();
    const handle = await ctx.subagents.getProvider(name).start({
      parent: { session: { header: { cwd: workspace } } },
      prompt: [{ type: 'text', text: 'Do not modify any files. Reply with exactly: PROBE_OK' }],
      signal: AbortSignal.timeout(180000),
    });
    try {
      const result = await handle.result;
      const text = JSON.stringify(result.output ?? result).slice(0, 300);
      const ok = /PROBE_OK/.test(text) && result.stopReason !== 'error';
      if (!ok) failed++;
      console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} (${((Date.now() - started) / 1000).toFixed(1)}s): ${ok ? 'PROBE_OK' : `${result.stopReason} ${result.diagnostic ?? text}`}`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`);
    }
  }
} finally {
  await ctx.fiber.dispose();
  rmSync(workspace, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
