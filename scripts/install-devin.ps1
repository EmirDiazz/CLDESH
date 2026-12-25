<# Instala Devin CLI en Windows desde el manifiesto oficial (static.devin.ai/cli/current/manifest.json),
   verificando el SHA256 del ZIP antes de instalar. Devin tiene API REST propia, pero CLDESH usa su
   agente por ACP por stdio (`devin acp`), que también puede releer el modo objetivo con `--cloud`.
   El CLI queda en %LOCALAPPDATA%\devin\cli\bin\devin.exe y esa carpeta va al PATH de usuario.
   La sesión es aparte: «devin auth login» en una terminal (o WINDSURF_API_KEY); este script no pide
   credenciales ni toca ninguna.
   -Check solo comprueba lo instalado (sin red ni cambios): 0 si está, 1 si falta. #>
param([switch]$Check)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$onWindows = ($IsWindows -eq $true) -or ($env:OS -eq 'Windows_NT')
if (-not $onWindows) { throw 'Este instalador requiere Windows' }

$binary = Join-Path $env:LOCALAPPDATA 'devin\cli\bin\devin.exe'
if ($Check) {
  if (-not (Test-Path -LiteralPath $binary)) { Write-Output "Devin CLI: no instalado. Instálalo con scripts/install-devin.ps1."; exit 1 }
  $version = (& $binary --version | Select-Object -First 1)
  Write-Output "Devin CLI: instalado ($version) en $binary."
  exit 0
}
if (Test-Path -LiteralPath $binary) {
  $version = (& $binary --version | Select-Object -First 1)
  Write-Output "Devin CLI $version ya está instalado en $binary. Para actualizar, usa «devin update» o vuelve a correr el instalador oficial."
  exit 0
}

$arch = [string]$env:PROCESSOR_ARCHITECTURE
$target = if ($arch -eq 'ARM64') { 'aarch64-pc-windows' } elseif ($arch -eq 'AMD64') { 'x86_64-pc-windows' } else { throw "Arquitectura de Windows no soportada: $arch" }

Write-Output 'Consultando el manifiesto oficial de Devin CLI…'
$manifest = Invoke-RestMethod -Uri 'https://static.devin.ai/cli/current/manifest.json'
$version = [string]$manifest.version
if ($version -notmatch '^[0-9A-Za-z][0-9A-Za-z._-]*$') { throw 'El manifiesto oficial no trajo una versión válida.' }
$platform = $manifest.platforms.$target
if (-not $platform -or -not $platform.url -or -not $platform.sha256) { throw "El manifiesto oficial no trae un paquete de Windows para $target." }
$expectedSha = ([string]$platform.sha256).ToLowerInvariant()
if ($expectedSha -notmatch '^[0-9a-f]{64}$') { throw 'El manifiesto oficial no trajo un SHA256 válido.' }
if ([string]$platform.url -notmatch '^https://static\.devin\.ai/cli/') { throw 'El manifiesto oficial apunta a una URL inesperada; no se descarga.' }
Write-Output "Versión: $version  SHA256: $expectedSha"

$zipPath = Join-Path $env:TEMP "devin-cli-$version.zip"
$extractDir = Join-Path $env:TEMP "devin-cli-$version.tmp"
try {
  Write-Output 'Descargando el paquete de Windows…'
  Invoke-WebRequest -Uri $platform.url -OutFile $zipPath -UseBasicParsing
  $actualSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $zipPath).Hash.ToLowerInvariant()
  if ($actualSha -ne $expectedSha) { throw "El SHA256 descargado ($actualSha) no coincide con el manifiesto ($expectedSha); no se instala." }
  if (Test-Path -LiteralPath $extractDir) { Remove-Item -LiteralPath $extractDir -Recurse -Force }
  Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force
  $sourceExe = Join-Path $extractDir 'bin\devin.exe'
  if (-not (Test-Path -LiteralPath $sourceExe)) { throw 'El paquete descargado no trae bin\devin.exe.' }

  $installRoot = Join-Path $env:LOCALAPPDATA 'devin\cli'
  $versionsDir = Join-Path $installRoot '_versions'
  $versionDir = Join-Path $versionsDir $version
  $binDir = Join-Path $installRoot 'bin'
  $libexecDir = Join-Path $installRoot 'libexec'
  foreach ($dir in @($versionsDir, $versionDir, $binDir, $libexecDir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  Write-Output 'SHA256 verificado. Instalando…'
  if (Test-Path -LiteralPath $versionDir) { Remove-Item -LiteralPath $versionDir -Recurse -Force }
  try { [System.IO.Directory]::Move($extractDir, $versionDir) }
  catch [System.IO.IOException] {
    Copy-Item -LiteralPath $extractDir -Destination $versionDir -Recurse -Force
    Remove-Item -LiteralPath $extractDir -Recurse -Force
  }
  $installedExe = Join-Path $versionDir 'bin\devin.exe'
  if (-not (Test-Path -LiteralPath $installedExe)) { throw "No apareció $installedExe tras instalar." }
  Copy-Item -LiteralPath $installedExe -Destination (Join-Path $binDir 'devin.exe') -Force
  $sourceLibexec = Join-Path $versionDir 'libexec'
  if (Test-Path -LiteralPath $sourceLibexec) {
    Get-ChildItem -LiteralPath $sourceLibexec -File | ForEach-Object {
      $dest = Join-Path $libexecDir $_.Name
      if (Test-Path -LiteralPath $dest) {
        $old = "$dest.old"
        Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue
        Move-Item -LiteralPath $dest -Destination $old -Force
      }
      Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
    }
  }
  Set-Content -LiteralPath (Join-Path $installRoot 'distribution') -Value 'irm-iex'

  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not $userPath) { $userPath = '' }
  if ($userPath -notlike "*$binDir*") {
    $newPath = if ($userPath -eq '') { $binDir } else { "$userPath;$binDir" }
    [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
  }
  $env:Path = "$binDir;$env:Path"
} finally {
  if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force -ErrorAction SilentlyContinue }
  if (Test-Path -LiteralPath $extractDir) { Remove-Item -LiteralPath $extractDir -Recurse -Force -ErrorAction SilentlyContinue }
}

if (-not (Test-Path -LiteralPath $binary)) { throw "La instalación terminó pero no apareció $binary." }
$version = (& $binary --version | Select-Object -First 1)
Write-Output "Listo: $version en $binary. Inicia sesión con «devin auth login» (en una terminal nueva, por el PATH) para usar el agente ACP."
