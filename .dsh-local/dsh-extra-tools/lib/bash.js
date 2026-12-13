// `bash` corre Git Bash a través de la `pwsh` de DSH y hereda su sandbox, su tiempo límite y sus trabajos; las reglas la ven como `bash` y `pwsh`.
import fs from 'node:fs';
import path from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { LONG_SLEEP_SECONDS, longestSleepSeconds, longSleepMessage } from './long-sleep.js';
import { setJobLabel } from './job-label.js';

export const BASH_TOOL = 'bash';

export const BASH_DESCRIPTION = 'Run a bash command with Git Bash (sed, awk, find, xargs…) through this session\'s PowerShell: same permission rules and folder as pwsh; '
  + 'a cd in a foreground call carries over to later bash and pwsh calls (run_in_background starts fresh). '
  + 'ON WINDOWS IT ONLY WORKS WITHOUT THE SANDBOX (danger-full-access): in workspace-write Git Bash is blocked, so use pwsh. '
  + 'Prefer read/grep/glob/edit for files. run_in_background: true returns a job id (job_output, monitor_output, job_kill).';

/**
 * Firma del fallo del runtime MSYS cuando el sandbox de Windows le niega recursos con nombre: según la
 * versión de Git falla la memoria compartida, el tubo de señales o la creación del directorio de
 * objetos MSYS. El último caso informa STATUS_ACCESS_DENIED (0xC0000022) directamente.
 */
export const SANDBOX_BLOCK = /\*\*\* fatal error - (?:[^\r\n]*Win32 error 5\b|NtCreateDirectoryObject\(\\BaseNamedObjects\\msys-[^\r\n)]*\): 0xC0000022\b)/iu;
export const SANDBOX_BLOCK_MESSAGE = 'bash no puede correr dentro del sandbox de Windows de CLDESH (modo escritura en el espacio de trabajo): '
  + 'Git Bash necesita memoria compartida que el sandbox bloquea. Usa pwsh para este comando; bash solo funciona con acceso total (danger-full-access).';

/** @satisfies {import('@deepseek-ai/dsh-tools').ParameterSchemaSpec} */
export const BASH_PARAMETERS = {
  command: { type: 'string', required: true, description: 'Bash command or script (multi-line ok).' },
  description: { type: 'string', description: '5-10 words (UI and job label).' },
  timeout_ms: { type: 'integer', description: 'Foreground ms (default 300000, max 600000).' },
  run_in_background: { type: 'boolean', description: 'Return a job id at once. Default false.' },
};

/**
 * Git Bash, nunca el `bash.exe` de System32 (es el lanzador de WSL: otro sistema de archivos y otras reglas).
 * @param env variables de entorno; @param exists comprobación de archivo (para pruebas).
 */
export function findGitBash(env = process.env, exists = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } }) {
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432, env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs')]
    .filter((root) => typeof root === 'string' && root.trim() !== '');
  const candidates = roots.map((root) => path.win32.join(root, 'Git', 'bin', 'bash.exe'));
  // Git en el PATH: <instalación>\cmd\git.exe → <instalación>\bin\bash.exe.
  for (const dir of String(env.PATH ?? env.Path ?? '').split(';')) {
    const clean = dir.trim().replace(/^"|"$/g, '');
    if (!clean || /\\system32\\?$/i.test(clean)) continue;
    if (exists(path.win32.join(clean, 'git.exe'))) candidates.push(path.win32.join(clean, '..', 'bin', 'bash.exe'));
  }
  return candidates.map((file) => path.win32.normalize(file)).find((file) => !/\\system32\\/i.test(file) && exists(file));
}

const psQuote = (text) => `'${String(text).replace(/'/g, "''")}'`;

/** Primer tramo del script: al salir, bash deja su carpeta (`pwd -W`) donde diga DSH_BASH_CWD_FILE. */
export const CWD_TRAP = 'trap \'pwd -W > "$DSH_BASH_CWD_FILE" 2>/dev/null\' EXIT; ';

/**
 * Comando de PowerShell que ejecuta `script` con Git Bash: el script viaja en base64 como UTF-8 sin BOM y la carpeta final pasa a la pwsh con `Set-Location`.
 */
export function wrapForPwsh(script, bashPath) {
  const b64 = Buffer.from(CWD_TRAP + String(script), 'utf8').toString('base64');
  return [
    `$__dshBash = ${psQuote(bashPath)}`,
    `$__dshFile = Join-Path ([IO.Path]::GetTempPath()) ('dsh-bash-' + [guid]::NewGuid().ToString('N') + '.sh')`,
    '$__dshCwd = [IO.Path]::ChangeExtension($__dshFile, \'.cwd\')',
    `[IO.File]::WriteAllText($__dshFile, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')), (New-Object Text.UTF8Encoding($false)))`,
    // Sin locale UTF-8, grep -P y las clases de caracteres fallan con acentos y emojis.
    'if (-not $env:DSH_BASH_KEEP_LOCALE) { $env:LC_ALL = \'C.UTF-8\'; $env:LANG = \'C.UTF-8\' }',
    'try { $env:DSH_BASH_CWD_FILE = ($__dshCwd -replace \'\\\\\', \'/\'); & $__dshBash ($__dshFile -replace \'\\\\\', \'/\'); $__dshExit = $LASTEXITCODE } finally { Remove-Item Env:DSH_BASH_CWD_FILE -ErrorAction SilentlyContinue; Remove-Item -LiteralPath $__dshFile -Force -ErrorAction SilentlyContinue }',
    'if (Test-Path -LiteralPath $__dshCwd) { $__dshDir = ([IO.File]::ReadAllText($__dshCwd)).Trim(); Remove-Item -LiteralPath $__dshCwd -Force -ErrorAction SilentlyContinue; if ($__dshDir -and (Test-Path -LiteralPath $__dshDir -PathType Container)) { Set-Location -LiteralPath $__dshDir } }',
    'if ($__dshExit) { "[bash salió con código $__dshExit]" }',
  ].join('; ');
}

/** Definición de `bash` sobre la herramienta `pwsh` ya armada por este paquete. */
export function buildBashTool(pwshTool, bashPath, define = defineTool) {
  return define({
    name: BASH_TOOL,
    description: BASH_DESCRIPTION,
    parameters: BASH_PARAMETERS,
    output: { schema: { type: 'string' }, render: (_a, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      if (typeof args.command !== 'string' || args.command.trim().length === 0) throw new Error('command must be a non-empty string');
      // El script viaja en base64 dentro del comando de pwsh: la espera larga se mira acá, sobre el texto de bash.
      const sleep = args.run_in_background === true ? 0 : longestSleepSeconds(args.command);
      if (sleep >= LONG_SLEEP_SECONDS) throw new Error(longSleepMessage(sleep));
      // La etiqueta del job es el comando de bash, no el envoltorio de PowerShell con el script en base64.
      if (args.run_in_background === true) setJobLabel(exec, `bash: ${args.command.trim()}`);
      const result = await pwshTool.execute({
        command: wrapForPwsh(args.command, bashPath),
        description: args.description?.trim() || `bash: ${args.command.trim().split('\n')[0].slice(0, 60)}`,
        ...(args.timeout_ms !== undefined ? { timeout_ms: args.timeout_ms } : {}),
        ...(args.run_in_background === true ? { run_in_background: true } : {}),
      }, exec);
      // En vez de la salida críptica de MSYS, un error que dice qué hacer (comprobado con el host real).
      if (typeof result === 'string' && SANDBOX_BLOCK.test(result)) throw new Error(SANDBOX_BLOCK_MESSAGE);
      return result;
    },
    presentCall: (args) => ({ card: 'terminal', title: args.command, ...(args.description ? { description: args.description } : {}) }),
  });
}
