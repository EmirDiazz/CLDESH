<# Instala Kiro CLI en Windows desde el MSI oficial (prod.download.cli.kiro.dev), verificando el
   SHA256 contra el manifiesto «latest» antes de instalar. Kiro no tiene API HTTP pública de
   modelos: este binario es la vía para usar sus modelos por ACP (`kiro-cli acp`) o headless.
   El MSI instala para el usuario en %LOCALAPPDATA%\Kiro-Cli\kiro-cli.exe y agrega esa carpeta al
   PATH de usuario. La sesión es aparte: «kiro-cli login» en una terminal (o KIRO_API_KEY en
   planes pagos); este script no pide credenciales ni toca ninguna.
   -Check solo comprueba lo instalado (sin red ni cambios): 0 si está, 1 si falta. #>
param([switch]$Check)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$onWindows = ($IsWindows -eq $true) -or ($env:OS -eq 'Windows_NT')
if (-not $onWindows -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne [Runtime.InteropServices.Architecture]::X64) { throw 'Este instalador requiere Windows x64' }

$binary = Join-Path $env:LOCALAPPDATA 'Kiro-Cli\kiro-cli.exe'
if ($Check) {
  if (-not (Test-Path -LiteralPath $binary)) { Write-Output "Kiro CLI: no instalado. Instálalo con scripts/install-kiro.ps1."; exit 1 }
  $version = (& $binary --version | Select-Object -First 1)
  Write-Output "Kiro CLI: instalado ($version) en $binary."
  exit 0
}
if (Test-Path -LiteralPath $binary) {
  $version = (& $binary --version | Select-Object -First 1)
  Write-Output "Kiro CLI $version ya está instalado en $binary. Para actualizar, desinstálalo primero o corre «kiro-cli update»."
  exit 0
}

$baseUrl = 'https://prod.download.cli.kiro.dev/stable'
Write-Output 'Consultando el manifiesto oficial de Kiro CLI…'
$manifest = Invoke-RestMethod -Uri "$baseUrl/latest/manifest.json"
$artifact = $manifest.packages | Where-Object { $_.os -eq 'windows' -and $_.architecture -eq 'x86_64' -and $_.kind -eq 'msi' } | Select-Object -First 1
if (-not $artifact) { throw 'El manifiesto oficial no trae un MSI de Windows x64.' }
$expectedSha = ([string]$artifact.sha256).ToLowerInvariant()
if ($expectedSha -notmatch '^[0-9a-f]{64}$') { throw 'El manifiesto oficial no trajo un SHA256 válido.' }
Write-Output "Versión: $($manifest.version)  SHA256: $expectedSha"

$msiPath = Join-Path $env:TEMP "kiro-cli-installer-$($manifest.version).msi"
try {
  Write-Output "Descargando el MSI ($([math]::Round($artifact.size / 1MB, 1)) MB)…"
  Invoke-WebRequest -Uri "$baseUrl/latest/kiro-cli-x86_64-pc-windows-msvc.msi" -OutFile $msiPath -UseBasicParsing
  $actualSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $msiPath).Hash.ToLowerInvariant()
  if ($actualSha -ne $expectedSha) { throw "El SHA256 descargado ($actualSha) no coincide con el manifiesto ($expectedSha); no se instala." }
  Write-Output 'SHA256 verificado. Instalando en silencio…'
  $process = Start-Process msiexec -ArgumentList "/i `"$msiPath`" /quiet /norestart" -Wait -PassThru -NoNewWindow
  if ($process.ExitCode -ne 0) { throw "msiexec terminó con código $($process.ExitCode). MSI conservado en $msiPath para instalar a mano." }
} finally {
  if (($process?.ExitCode -eq 0) -and (Test-Path -LiteralPath $msiPath)) { Remove-Item -LiteralPath $msiPath -Force -ErrorAction SilentlyContinue }
}
if (-not (Test-Path -LiteralPath $binary)) { throw "La instalación terminó pero no apareció $binary; revisa el MSI." }
$version = (& $binary --version | Select-Object -First 1)
Write-Output "Listo: $version en $binary. Inicia sesión con «kiro-cli login» (en una terminal nueva, por el PATH) para conectar el agente ACP."
