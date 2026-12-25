<# Instala únicamente el binario oficial Windows x64 de Cline CLI en .dsh-local/vendor/cline.
   La versión y SHA512 del tarball están fijados en dsh-external-agents/cline.json.
   No modifica npm global, el workspace pnpm ni las credenciales de Cline.
   -Check solo comprueba lo instalado (sin red ni cambios): sale con 0 si coincide con lo fijado,
   1 si falta y 2 si hay algo distinto. #>
param([string]$Root = (Join-Path $PSScriptRoot '..\.dsh-local\vendor\cline'), [switch]$Check)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Root = [IO.Path]::GetFullPath($Root)
$manifest = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot '..\.dsh-local\dsh-external-agents\cline.json') | ConvertFrom-Json
if ($manifest.package -ne '@cline/cli-windows-x64' -or $manifest.version -notmatch '^\d+\.\d+\.\d+$') { throw 'Manifest Cline inválido' }
# `$IsWindows` solo existe en PowerShell 7: en Windows PowerShell 5.1 vale $null y antes frenaba siempre.
$onWindows = ($IsWindows -eq $true) -or ($env:OS -eq 'Windows_NT')
if (-not $onWindows -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne [Runtime.InteropServices.Architecture]::X64) { throw 'Este instalador requiere Windows x64' }

$version = $manifest.version
$destination = [IO.Path]::GetFullPath((Join-Path $Root "cline-$version"))
$binary = Join-Path $destination 'bin\cline.exe'
$installedPath = Join-Path $Root 'installed.json'
# No depende de la carga automática de Microsoft.PowerShell.Utility en PowerShell 5.1.
function Get-ClineSha256([string]$FilePath) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    $stream = [IO.File]::OpenRead($FilePath)
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $stream.Dispose() }
  } finally { $sha.Dispose() }
}

if ($Check) {
  # Solo lectura: nunca ejecuta cline.exe ni toca la red.
  if (-not (Test-Path -LiteralPath $binary)) { Write-Output "Cline ${version}: no instalado. Instálalo con scripts/install-cline.ps1."; exit 1 }
  if (-not (Test-Path -LiteralPath $installedPath)) { Write-Output "Cline ${version}: hay binario pero falta installed.json; reinstala."; exit 2 }
  $installed = Get-Content -Raw -Encoding UTF8 $installedPath | ConvertFrom-Json
  $actualHash = Get-ClineSha256 $binary
  $hashOk = $actualHash -eq $manifest.binarySha256
  $manifestOk = $installed.version -eq $version -and $installed.integrity -eq $manifest.integrity -and $installed.binarySha256 -eq $manifest.binarySha256
  if ($hashOk -and $manifestOk) { Write-Output "Cline ${version}: instalado, hash ok."; exit 0 }
  if (-not $hashOk) { Write-Output "Cline ${version}: el hash del binario NO coincide con el fijado; reinstala."; exit 2 }
  Write-Output "Cline ${version}: installed.json no coincide con la versión fijada; reinstala."
  exit 2
}
if (Test-Path -LiteralPath $binary) {
  if (Test-Path -LiteralPath $installedPath) {
    $installed = Get-Content -Raw -Encoding UTF8 $installedPath | ConvertFrom-Json
    $actualHash = Get-ClineSha256 $binary
    if ($installed.version -eq $version -and $installed.integrity -eq $manifest.integrity -and $installed.binarySha256 -eq $manifest.binarySha256 -and $actualHash -eq $manifest.binarySha256) {
      Write-Output "Cline $version ya está instalado y verificado."
      exit 0
    }
  }
  throw 'Existe una instalación de Cline distinta o sin manifiesto; no se sobrescribió.'
}
if (Test-Path -LiteralPath $destination) { throw 'Existe una carpeta de destino incompleta; no se sobrescribió.' }

New-Item -ItemType Directory -Force -Path $Root | Out-Null
$staging = [IO.Path]::GetFullPath((Join-Path $Root ('.staging-' + [guid]::NewGuid().ToString('N'))))
if (-not $staging.StartsWith($Root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Staging fuera de la carpeta permitida' }
New-Item -ItemType Directory -Path $staging | Out-Null
try {
  $metadataUri = "https://registry.npmjs.org/@cline%2fcli-windows-x64/$version"
  $metadata = Invoke-RestMethod -Uri $metadataUri -TimeoutSec 30
  if ($metadata.name -ne $manifest.package -or $metadata.version -ne $version -or $metadata.dist.integrity -ne $manifest.integrity) { throw 'Metadatos npm distintos del manifest fijado' }
  $tarballUri = [uri]$metadata.dist.tarball
  if ($tarballUri.Scheme -ne 'https' -or $tarballUri.Host -ne 'registry.npmjs.org') { throw 'Origen de tarball no permitido' }
  $archive = Join-Path $staging 'cline.tgz'
  Invoke-WebRequest -Uri $tarballUri -OutFile $archive -TimeoutSec 180
  # La conversión de hexadecimal a bytes de .NET 5+ no existe en Windows PowerShell 5.1 (el
  # instalador se caía aquí): se calcula el SHA512 sobre los bytes y se codifica directo.
  $stream = [IO.File]::OpenRead($archive)
  try { $digest = [Security.Cryptography.SHA512]::Create().ComputeHash($stream) } finally { $stream.Dispose() }
  $integrity = 'sha512-' + [Convert]::ToBase64String($digest)
  if ($integrity -ne $manifest.integrity) { throw 'SHA512 del tarball no coincide' }
  $entries = @(& "$env:SystemRoot\System32\tar.exe" -tzf $archive)
  if ($LASTEXITCODE -ne 0 -or $entries.Count -eq 0) { throw 'Tarball de Cline inválido' }
  foreach ($item in $entries) {
    if ($item -notmatch '^package/(?!\.)([A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+/?$' -or $item.Contains('..')) { throw 'Tarball con ruta no permitida' }
  }
  & "$env:SystemRoot\System32\tar.exe" -xzf $archive -C $staging
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo extraer Cline' }
  $extracted = Join-Path $staging 'package'
  $candidate = Join-Path $extracted 'bin\cline.exe'
  if (-not (Test-Path -LiteralPath $candidate)) { throw 'El paquete no contiene bin/cline.exe' }
  $binaryHash = Get-ClineSha256 $candidate
  if ($binaryHash -ne $manifest.binarySha256) { throw 'SHA256 del binario no coincide' }
  Move-Item -LiteralPath $extracted -Destination $destination
  $installed = [ordered]@{ package = $manifest.package; version = $version; integrity = $manifest.integrity; binarySha256 = $binaryHash; license = $manifest.license; licenseUrl = $manifest.licenseUrl }
  $installed | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath $installedPath -Encoding UTF8
  Write-Output "Cline $version instalado: $binary"
} finally {
  if (Test-Path -LiteralPath $staging) {
    $resolved = [IO.Path]::GetFullPath($staging)
    if (-not $resolved.StartsWith($Root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Limpieza fuera de la carpeta permitida' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}
