<#
  Instala WordCraft, GridCraft y DeckCraft (ArtCraft, github.com/storytold) para dsh-office.

  Por cada app de .dsh-local/dsh-office/craft.json baja de su release el ZIP portable de Windows x64,
  el ZIP web (WASM) y SHA256SUMS.txt; verifica cada ZIP contra esa lista y la firma Authenticode de
  cada .exe antes de dejarlo en su lugar. Nada se ejecuta durante la instalación.

  Destino: .dsh-local/vendor/craft/<app>-<versión>/ (portable) y web/<app>-<versión>/ (web), más
  installed.json, que es lo que lee dsh-office. Una versión ya instalada y verificada se saltea.

  Ojo: correr esto desde un agente con sandbox puede escribir en una capa privada fuera del perfil;
  dentro del perfil (~/.dsh) las escrituras llegan al disco real (ver AGENTS.md, ronda 80).
#>
param(
  [string]$Root = (Join-Path $PSScriptRoot '..\.dsh-local\vendor\craft'),
  [string[]]$Apps,
  [switch]$Force,
  [switch]$KeepDownloads,
  [switch]$AllowUnsigned
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$manifestPath = Join-Path $PSScriptRoot '..\.dsh-local\dsh-office\craft.json'
$manifest = Get-Content -Raw -Encoding UTF8 $manifestPath | ConvertFrom-Json
$base = $manifest.repository.TrimEnd('/')
$Root = [IO.Path]::GetFullPath($Root)
New-Item -ItemType Directory -Force $Root | Out-Null
$installedPath = Join-Path $Root 'installed.json'

$installed = [ordered]@{}
if (Test-Path $installedPath) {
  $previous = Get-Content -Raw -Encoding UTF8 $installedPath | ConvertFrom-Json
  foreach ($p in $previous.apps.PSObject.Properties) { $installed[$p.Name] = $p.Value }
}

$names = @($manifest.apps.PSObject.Properties.Name)
if ($Apps) {
  foreach ($a in $Apps) { if ($names -notcontains $a) { throw "App desconocida: $a (conocidas: $($names -join ', '))" } }
  $names = $Apps
}

function Get-Sums([string]$file) {
  $sums = @{}
  foreach ($line in Get-Content -Encoding UTF8 $file) {
    if ($line -match '^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$') { $sums[$Matches[2]] = $Matches[1].ToLowerInvariant() }
  }
  return $sums
}

function Assert-Hash([string]$file, $sums) {
  $leaf = Split-Path -Leaf $file
  if (-not $sums.ContainsKey($leaf)) { throw "SHA256SUMS.txt no lista $leaf" }
  $actual = (Get-FileHash -Algorithm SHA256 $file).Hash.ToLowerInvariant()
  if ($actual -ne $sums[$leaf]) { throw "SHA256 distinto para ${leaf}: esperado $($sums[$leaf]), obtenido $actual" }
  return $actual
}

# Descomprime en una carpeta nueva y vacía; si el ZIP trae una sola carpeta arriba, la aplana.
function Expand-Fresh([string]$zip, [string]$dest) {
  $staging = "$dest.staging-" + [guid]::NewGuid().ToString('N').Substring(0, 8)
  New-Item -ItemType Directory $staging | Out-Null
  try {
    & "$env:SystemRoot\System32\tar.exe" -xf $zip -C $staging
    if ($LASTEXITCODE -ne 0) { throw "tar devolvió $LASTEXITCODE al descomprimir $zip" }
    $top = @(Get-ChildItem -Force $staging)
    $source = if ($top.Count -eq 1 -and $top[0].PSIsContainer) { $top[0].FullName } else { $staging }
    if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
    Move-Item $source $dest
  } finally {
    if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
  }
}

foreach ($name in $names) {
  $app = $manifest.apps.$name
  $version = $app.version
  $portableDir = Join-Path $Root "$name-$version"
  $webDir = Join-Path $Root "web\$name-$version"
  $prior = $installed[$name]
  if (-not $Force -and $prior -and $prior.version -eq $version -and (Test-Path $prior.cli) -and (Test-Path (Join-Path $webDir 'index.html'))) {
    Write-Host "$name $version ya instalado: $portableDir"
    continue
  }

  $download = Join-Path $Root ("downloads\$name-$version-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Force $download | Out-Null
  $release = "$base/$name/releases/download/v$version"
  $files = @('SHA256SUMS.txt', "$name-$version-windows-x64-portable.zip", "$name-web-$version.zip")
  foreach ($f in $files) {
    Write-Host "Bajando $release/$f"
    Invoke-WebRequest -UseBasicParsing -Uri "$release/$f" -OutFile (Join-Path $download $f)
  }
  $sums = Get-Sums (Join-Path $download 'SHA256SUMS.txt')
  $portableZip = Join-Path $download $files[1]
  $webZip = Join-Path $download $files[2]
  $hashes = [ordered]@{
    portable = Assert-Hash $portableZip $sums
    web = Assert-Hash $webZip $sums
  }
  Write-Host "SHA256 verificado: $($files[1]) y $($files[2])"

  Expand-Fresh $portableZip $portableDir
  $exes = @(Get-ChildItem -Recurse -File -Filter '*.exe' $portableDir)
  $signers = [ordered]@{}
  foreach ($exe in $exes) {
    $sig = Get-AuthenticodeSignature $exe.FullName
    if ($sig.Status -ne 'Valid' -and -not $AllowUnsigned) {
      Remove-Item -Recurse -Force $portableDir
      throw "Firma inválida en $($exe.Name): $($sig.Status) $($sig.StatusMessage)"
    }
    $signers[$exe.Name] = if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { "$($sig.Status)" }
  }
  $cli = Get-ChildItem -Recurse -File -Filter "$name-cli.exe" $portableDir | Select-Object -First 1
  $gui = Get-ChildItem -Recurse -File -Filter "$name.exe" $portableDir | Select-Object -First 1
  if (-not $cli) { throw "El portable de $name no trae $name-cli.exe" }

  New-Item -ItemType Directory -Force (Split-Path $webDir) | Out-Null
  Expand-Fresh $webZip $webDir
  if (-not (Test-Path (Join-Path $webDir 'index.html'))) { throw "El ZIP web de $name no trae index.html" }

  $installed[$name] = [ordered]@{
    version = $version
    dir = $portableDir
    cli = $cli.FullName
    app = if ($gui) { $gui.FullName } else { $null }
    web = $webDir
    sha256 = $hashes
    signers = $signers
    source = $release
    installedAt = (Get-Date).ToString('o')
  }
  if (-not $KeepDownloads) { Remove-Item -Recurse -Force $download }
  Write-Host "$name $version instalado en $portableDir (web: $webDir)"
}

# Si el perfil fue espacio de trabajo del sandbox de Windows, los .exe recién copiados heredan la
# etiqueta «Low» y arrancan sin permiso para guardar fuera de esas carpetas.
& (Join-Path $PSScriptRoot 'repair-integrity-labels.ps1') -Path $Root -Apply

$doc = [ordered]@{ version = 1; root = $Root; apps = $installed }
$json = $doc | ConvertTo-Json -Depth 6
[IO.File]::WriteAllText($installedPath, $json + "`n", (New-Object Text.UTF8Encoding $false))
Write-Host "Listo: $installedPath"
