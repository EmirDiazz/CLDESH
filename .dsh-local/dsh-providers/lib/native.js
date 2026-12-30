// Binarios nativos de Claude Code / Codex, cierre de árboles de procesos y catálogo estático de pi-ai.
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const RUST_TRIPLES = {
  'win32-x64': 'x86_64-pc-windows-msvc',
  'win32-arm64': 'aarch64-pc-windows-msvc',
  'darwin-x64': 'x86_64-apple-darwin',
  'darwin-arm64': 'aarch64-apple-darwin',
  'linux-x64': 'x86_64-unknown-linux-musl',
  'linux-arm64': 'aarch64-unknown-linux-musl',
};

export function resolveNativeBinary(kind, { platform = process.platform, arch = process.arch, from = import.meta.url } = {}) {
  const require = createRequire(from);
  const exe = platform === 'win32' ? '.exe' : '';
  try {
    if (kind === 'claude') {
      const dir = dirname(require.resolve(`@anthropic-ai/claude-agent-sdk-${platform}-${arch}/package.json`));
      const file = join(dir, `claude${exe}`);
      return existsSync(file) ? file : undefined;
    }
    if (kind === 'codex') {
      const triple = RUST_TRIPLES[`${platform}-${arch}`];
      if (!triple) return undefined;
      const dir = dirname(require.resolve(`@openai/codex-${platform}-${arch}/package.json`));
      const file = join(dir, 'vendor', triple, 'bin', `codex${exe}`);
      return existsSync(file) ? file : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function defaultKillTree(child) {
  if (!child || child.exitCode !== null && child.exitCode !== undefined) return;
  try {
    if (process.platform === 'win32' && typeof child.pid === 'number') {
      const killer = nodeSpawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => { try { child.kill(); } catch { /* gone */ } });
      return;
    }
    child.kill('SIGTERM');
  } catch { /* already gone */ }
}

export async function defaultLoadPiCatalog() {
  try {
    const mod = await import('@earendil-works/pi-ai/providers/all');
    const providers = (mod.builtinProviders?.() ?? []).map((p) => ({
      id: p.id,
      name: typeof p.name === 'string' ? p.name : p.id,
      oauth: p.auth?.oauth !== undefined,
      apiKey: p.auth?.apiKey !== undefined,
      baseUrl: typeof p.baseUrl === 'string' ? p.baseUrl : undefined,
    }));
    return {
      providers,
      models(id) {
        try {
          return mod.getBuiltinModels(id) ?? [];
        } catch {
          return [];
        }
      },
    };
  } catch {
    return { providers: [], models: () => [] };
  }
}
