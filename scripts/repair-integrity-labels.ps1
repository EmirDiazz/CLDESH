<#
  Busca ejecutables del perfil que Windows arranca con integridad BAJA y, con -Apply, los repara.

  El sandbox de Windows de DSH deja una etiqueta «Low» heredable en cada carpeta que usó como espacio
  de trabajo. Si el perfil fue una, sus .exe heredan la etiqueta y arrancan con integridad baja: no
  pueden escribir en carpetas sin esa etiqueta (Office responde «Acceso denegado, os error 5»).

  Sin -Apply solo lista. Con -Apply les pone la etiqueta Medium explícita; se revierte con
  `icacls <archivo> /setintegritylevel Low`. Reinstalar paquetes crea archivos nuevos que vuelven a
  heredar «Low»: hay que correrlo otra vez.
#>
param(
  [string[]]$Path,
  [switch]$Apply
)

$ErrorActionPreference = 'Stop'
$icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
if (-not $Path) {
  $profileRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
  $Path = @((Join-Path $profileRoot '.dsh-local\vendor'), (Join-Path $profileRoot 'node_modules'))
}

function Test-LowLabel([string]$file) {
  return ((& $icacls $file) -join "`n") -match 'Low Mandatory Level|Nivel obligatorio bajo'
}

$low = @()
foreach ($dir in $Path) {
  if (-not (Test-Path -LiteralPath $dir)) { continue }
  foreach ($exe in Get-ChildItem -LiteralPath $dir -Recurse -File -Filter '*.exe' -ErrorAction SilentlyContinue) {
    if (Test-LowLabel $exe.FullName) { $low += $exe.FullName }
  }
}

if (-not $low.Count) {
  Write-Host 'Ningún ejecutable con integridad baja.'
  exit 0
}

$failed = 0
foreach ($file in $low) {
  if (-not $Apply) { Write-Host "baja: $file"; continue }
  & $icacls $file /setintegritylevel Medium | Out-Null
  if ($LASTEXITCODE -ne 0 -or (Test-LowLabel $file)) { Write-Host "no se pudo reparar: $file"; $failed++ }
  else { Write-Host "reparado: $file" }
}

if (-not $Apply) { Write-Host "$($low.Count) con integridad baja. Para repararlos: repair-integrity-labels.ps1 -Apply" }
if ($failed) { exit 1 }
exit 0
