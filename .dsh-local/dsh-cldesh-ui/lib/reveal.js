// «Mostrar en el Explorador de archivos» de las tarjetas de archivos entregados, hecho bien en Windows.
//
// El host (dsh-native-command 0.1.x) llama `explorer.exe /select, file:///…`: con una URL en vez de una
// ruta de Windows, una carpeta con acentos o ñ abre otra carpeta (probado el 30/10/2026 con archivos
// temporales: «acentuación/Año ñandú.xlsx» no abre su carpeta). Además el servidor de DSH corre de
// fondo y Windows deja la ventana nueva detrás de DSH. Esta ruta repite las comprobaciones de
// `/api/present.open` (el archivo tiene que estar declarado en ese evento de la sesión y existir dentro
// del workspace) y abre `explorer /select,"C:\ruta"`, busca la ventana de esa carpeta y la trae al frente.
import { spawn as nodeSpawn } from 'node:child_process';

export const REVEAL_PATH = '/api/dsh-reveal';

// La ruta llega por variable de entorno: ni PowerShell ni explorer ven comillas armadas a mano.
export const REVEAL_SCRIPT = [
  '$ErrorActionPreference = "Stop"',
  '$p = $env:DSH_REVEAL_PATH',
  '$dir = [IO.Path]::GetDirectoryName($p)',
  'Add-Type -TypeDefinition \'using System;using System.Runtime.InteropServices;public static class DshReveal{[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int c);[DllImport("user32.dll")]public static extern bool IsIconic(IntPtr h);[DllImport("user32.dll")]public static extern void keybd_event(byte k,byte s,uint f,UIntPtr e);}\'',
  '$shell = New-Object -ComObject Shell.Application',
  'Start-Process -FilePath explorer.exe -ArgumentList (\'/select,"\' + $p + \'"\')',
  'for ($i = 0; $i -lt 40; $i++) {',
  '  Start-Sleep -Milliseconds 100',
  '  foreach ($w in @($shell.Windows())) {',
  '    try {',
  '      if ($w.Document.Folder.Self.Path -eq $dir) {',
  '        $h = [IntPtr][int64]$w.HWND',
  '        if ([DshReveal]::IsIconic($h)) { [DshReveal]::ShowWindow($h, 9) | Out-Null }',
  // Windows solo deja pasar al frente a quien recibió la última entrada: un Alt sintético lo habilita.
  '        [DshReveal]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)',
  '        [DshReveal]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)',
  '        [DshReveal]::SetForegroundWindow($h) | Out-Null',
  '        exit 0',
  '      }',
  '    } catch {}',
  '  }',
  '}',
  'exit 0',
].join('\n');

/** Abre el Explorador con el archivo seleccionado y la ventana al frente (solo Windows). */
export function createWindowsReveal({ spawn = nodeSpawn, timeoutMs = 15000 } = {}) {
  return function revealWindows(absolutePath, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(signal.reason ?? new Error('aborted')); return; }
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', REVEAL_SCRIPT], {
        env: { ...process.env, DSH_REVEAL_PATH: absolutePath },
        stdio: 'ignore',
        windowsHide: true,
        shell: false,
      });
      const timer = setTimeout(() => { cleanup(); child.kill(); resolve(); }, timeoutMs);
      const onAbort = () => { clearTimeout(timer); child.kill(); reject(signal.reason ?? new Error('aborted')); };
      signal?.addEventListener?.('abort', onAbort, { once: true });
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); };
      child.once('error', (error) => { cleanup(); reject(error); });
      // La ventana ya está pedida aunque el guion no la encuentre: no es un error para la tarjeta.
      child.once('exit', () => { cleanup(); resolve(); });
    });
  };
}

function isPresentedFile(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && typeof value.path === 'string' && value.path.trim().length > 0;
}

function isPresentedData(value) {
  return value !== null && typeof value === 'object' && Array.isArray(value.files);
}

const MISSING = new Set(['session/not-found', 'workspace-file/not-found', 'workspace-file/not-regular-file', 'SESSION_QUERY_SESSION_NOT_FOUND', 'SESSION_QUERY_EVENT_NOT_FOUND', 'ENOENT', 'ENOTDIR']);

/**
 * Ruta POST con las mismas coordenadas que `/api/present.open` (sessionId, seq, index).
 * `services`: sessionQuery, workspaceFiles, fs, sandboxPolicy, sessionController (los de dsh-client-ui-deliverables).
 */
export function createRevealFetch(services, { platform = process.platform, reveal = createWindowsReveal() } = {}) {
  return async function revealFetch(request) {
    const query = new URL(request.url, 'http://x').searchParams;
    const id = query.get('sessionId');
    const seq = query.get('seq');
    const index = query.get('index');
    if (!id || !/^\d+$/u.test(seq ?? '') || !/^\d+$/u.test(index ?? '') || !Number.isSafeInteger(Number(seq)) || !Number.isSafeInteger(Number(index))) {
      return new Response('Invalid Presented file coordinates.', { status: 400 });
    }
    try {
      const { sessionQuery, workspaceFiles, fs, sandboxPolicy, sessionController } = services;
      if (sessionController?.workspaceDesktop && !sessionController.workspaceDesktop().available) return new Response('Host desktop unavailable.', { status: 409 });
      const { target, session } = await sessionQuery.readEvent({ sessionId: id, seq: Number(seq), before: 0, after: 0 }, request.signal);
      const file = target?.type === 'deliverables/presented' && isPresentedData(target.data) ? target.data.files[Number(index)] : undefined;
      if (!isPresentedFile(file)) return new Response('Presented file not found in this Session result.', { status: 404 });
      const { absolutePath } = await workspaceFiles.stat({ sessionId: id, workspaceRoot: session?.cwd ?? sandboxPolicy?.workspaceRoot }, file.path, request.signal);
      const mapped = fs.processPathFromHostPath(absolutePath);
      if (mapped === undefined || fs.processPath(await fs.resolve(mapped, { signal: request.signal })) !== absolutePath) {
        return new Response('Presented file has no verified Host path.', { status: 422 });
      }
      if (platform === 'win32') await reveal(absolutePath, request.signal);
      else await sessionController.openWorkspacePath({ path: absolutePath, action: 'reveal' }, request.signal);
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
    } catch (error) {
      const code = error?.code ?? error?.remote?.code ?? error?.cause?.code;
      return new Response('Presented file unavailable.', { status: MISSING.has(code) ? 404 : 500 });
    }
  };
}

export const REVEAL_SERVICES = ['connection', 'sessionQuery', 'workspaceFiles', 'fs', 'sandboxPolicy', 'sessionController'];

/** Registra la ruta cuando están todos los servicios (si falta alguno, la tarjeta usa la del host). */
export function registerReveal(ctx, options) {
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(REVEAL_SERVICES, (rctx) => {
    if (typeof rctx.connection?.fetch?.register !== 'function') return;
    rctx.effect(() => rctx.connection.fetch.register({ path: REVEAL_PATH, methods: ['POST'], requestBody: 'buffered', fetch: createRevealFetch(rctx, options) }));
  });
}
