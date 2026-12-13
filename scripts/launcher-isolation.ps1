param([switch]$IsolationHelperTest)

# Utilidades aisladas para los lanzadores web / web-next (PowerShell 5.1).
function Test-DshPortAvailable([int]$CandidatePort) {
  $listener = $null
  try {
    $listener = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, $CandidatePort)
    $listener.Start()
    return $true
  } catch { return $false }
  finally { if ($listener) { $listener.Stop() } }
}

function Find-DshFreePort([int]$PreferredPort, [int]$MaxCandidates = 100) {
  if ($PreferredPort -lt 1 -or $PreferredPort -gt 65535 -or $MaxCandidates -lt 1) { throw 'Rango de puertos inválido.' }
  for ($candidate = $PreferredPort; $candidate -le [Math]::Min(65535, $PreferredPort + $MaxCandidates - 1); $candidate++) {
    if (Test-DshPortAvailable $candidate) { return $candidate }
  }
  throw "No hay puerto libre entre $PreferredPort y $($PreferredPort + $MaxCandidates - 1)."
}

function Ensure-DshJunction([string]$LinkPath, [string]$TargetPath) {
  $targetFull = [IO.Path]::GetFullPath($TargetPath).TrimEnd('\')
  if (-not (Test-Path -LiteralPath $targetFull -PathType Container)) { throw "No existe el destino de junction: $targetFull" }
  if (Test-Path -LiteralPath $LinkPath) {
    $item = Get-Item -LiteralPath $LinkPath -Force
    if ($item.LinkType -ne 'Junction' -and $item.LinkType -ne 'SymbolicLink') { throw "La ruta existe y no es junction; no la modifico: $LinkPath" }
    $actual = [IO.Path]::GetFullPath([string]$item.Target).TrimEnd('\')
    if ($actual -ine $targetFull) { throw "La junction apunta a otro destino; no la modifico: $LinkPath -> $actual" }
    return
  }
  New-Item -ItemType Junction -Path $LinkPath -Target $targetFull | Out-Null
}

function Initialize-DshIsolatedHome([string]$ProfileRoot, [string]$ProfileName, [string]$StateDir) {
  $runtimeHome = Join-Path $StateDir 'dsh-home'
  New-Item -ItemType Directory -Path $runtimeHome -Force | Out-Null
  $profiles = Join-Path $runtimeHome 'profiles'
  New-Item -ItemType Directory -Path $profiles -Force | Out-Null
  Ensure-DshJunction (Join-Path $profiles $ProfileName) $ProfileRoot
  if ($ProfileName -eq 'web') {
    $parentProfiles = Split-Path -Parent $ProfileRoot
    $legacyModules = Join-Path $parentProfiles 'node_modules'
    if (Test-Path -LiteralPath $legacyModules -PathType Container) {
      Ensure-DshJunction (Join-Path $profiles 'node_modules') $legacyModules
    }
  }
  # Copia inicial local de configuración: conserva proveedores sin compartir archivos mutables.
  # No copia sesiones ni sobrescribe configuración existente, y no imprime sus contenidos.
  $seedMarker = Join-Path $runtimeHome '.configuration-initialized'
  if (-not (Test-Path -LiteralPath $seedMarker)) {
    $legacyHome = Split-Path -Parent (Split-Path -Parent $ProfileRoot)
    foreach ($name in @('.env', '.credentials.yaml', 'settings.yaml', 'permission-rules.json')) {
      $source = Join-Path $legacyHome $name
      $destination = Join-Path $runtimeHome $name
      if ((Test-Path -LiteralPath $source -PathType Leaf) -and -not (Test-Path -LiteralPath $destination)) {
        [IO.File]::Copy($source, $destination, $false)
      }
    }
    foreach ($rel in @('storages\workspace.json', 'storages\message_feedback.json')) {
      $source = Join-Path $legacyHome $rel
      $destination = Join-Path $runtimeHome $rel
      if ((Test-Path -LiteralPath $source -PathType Leaf) -and -not (Test-Path -LiteralPath $destination)) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
        [IO.File]::Copy($source, $destination, $false)
      }
    }
    $legacySkills = Join-Path $legacyHome 'skills'
    $destSkills = Join-Path $runtimeHome 'skills'
    if ((Test-Path -LiteralPath $legacySkills -PathType Container) -and -not (Test-Path -LiteralPath $destSkills)) {
      Copy-Item -LiteralPath $legacySkills -Destination $destSkills -Recurse -Force
    }
    [IO.File]::WriteAllText($seedMarker, '')
  }
  return [IO.Path]::GetFullPath($runtimeHome)
}

if ($IsolationHelperTest) {
  $occupied = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0)
  $occupied.Start()
  try {
    $busyPort = ([Net.IPEndPoint]$occupied.LocalEndpoint).Port
    $chosen = Find-DshFreePort $busyPort 4
    if ($chosen -eq $busyPort -or -not (Test-DshPortAvailable $chosen)) { throw "La selección no evitó el puerto ocupado $busyPort." }
    Write-Output "DSH_PORT_SELECTION_OK: ocupado=$busyPort elegido=$chosen; TCPListener real, sin backend."
  } finally { $occupied.Stop() }
}