# Bandeja opcional de CLDESH. El perfil es el nombre de la carpeta que contiene a scripts\
# (web-next hoy, web después de promover): no hay un nombre fijo que cambiar al renombrar.
#
# DOS ACCIONES DE CIERRE, separadas a propósito y sin ambigüedad:
#   "Cerrar CLDESH…"          pide confirmación en un diálogo de Windows (WinForms) y termina SOLO el árbol
#                             del proceso CLDESH validado (perfil de esta carpeta + puerto registrado por el
#                             lanzador). Después cierra el icono. "Reiniciar…" es la misma secuencia y, si
#                             cerró bien, vuelve a correr el lanzador en el mismo modo.
#   "Quitar solo este ícono"  cierra únicamente este proceso de bandeja; el servidor CLDESH sigue vivo. No
#                             toca ningún proceso ajeno.
#
# El menú (textos, colores y dibujo) está en dsh-tray-menu.ps1; el ícono nítido de la ventana en la barra de tareas,
# en dsh-window-icon.ps1. "Iniciar con Windows" crea o borra un acceso
# directo en la carpeta Inicio que abre esta bandeja con -Background: deja el servidor listo, sin ventana.
#
# Reglas de seguridad del cierre:
#   · Sin confirmación (No, Cancelar o cerrar el diálogo) no se cierra NADA.
#   · Si el objetivo no se puede validar (sin registro del lanzador, puerto registrado sin
#     CLDESH, puerto ocupado por otro programa, varias instancias, proceso cambiado) la bandeja
#     diagnostica y se NIEGA: nunca adivina un pid ni barre procesos por nombre.
#   · Nunca usa `taskkill`, ni `node.exe` por nombre, ni barridos globales: solo pids validados
#     (pid + CreationDate + línea de comando) y sus descendientes por ParentProcessId.
#   · No escribe en el registro del lanzador; solo lo lee para saber el puerto real.
#
# Contrato con /restart: ver scripts/dsh-tray-restart-contract.md (mutex de ciclo de vida
# Local\DSHProfileWeb-Lifecycle-8f473d9a + detección de un restart.ps1 en curso).
#
# Uso: powershell -NoProfile -STA -ExecutionPolicy Bypass -File dsh-tray.ps1
# Pruebas (nunca contra la instancia real):
#   -SmokeTest                     construye el menú y sale (sin icono visible, sin CLDESH). Con -MenuImage
#                                  <png> [-MenuTheme claro|oscuro] [-MenuSelect <nombre>] guarda su dibujo.
#   -TestStartup si|no             enciende o apaga «Iniciar con Windows» en <TestRoot>\inicio.
#   -CloseNow -TestRegistryPath …  ejecuta la secuencia de cierre completa y devuelve un código:
#                                  0 cerrado · 3 rechazado sin objetivo válido · 4 cancelado
#                                  5 bloqueado (reinicio en curso o mutex de ciclo de vida)
#                                  6 falló o el objetivo cambió durante el cierre.
param(
  [switch]$TrayOnly,
  [switch]$Background,
  [switch]$SmokeTest,
  [switch]$CloseNow,
  [string]$TestRoot,
  [string]$TestMutexName,
  [string]$TestEventName,
  [string]$TestRegistryPath,
  [ValidateSet('yes', 'no', 'cancel')][string]$TestConfirmation = 'no',
  [string]$TestLifecycleMutexName,
  [int]$AutoExitAfterSeconds = 0,
  [switch]$TestRestart,
  [ValidateSet('', 'si', 'no')][string]$TestStartup = '',
  [string]$MenuImage,
  [ValidateSet('', 'claro', 'oscuro')][string]$MenuTheme = '',
  [string]$MenuSelect
)

$ErrorActionPreference = 'Stop'

if ([Threading.Thread]::CurrentThread.GetApartmentState() -ne [Threading.ApartmentState]::STA) {
  throw 'dsh-tray.ps1 requiere PowerShell en modo STA.'
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
. (Join-Path $PSScriptRoot 'dsh-tray-menu.ps1')
. (Join-Path $PSScriptRoot 'dsh-window-icon.ps1')

$root = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $PSScriptRoot 'launch-dsh.ps1'
$iconPath = Join-Path $root '.dsh-local\assets\dsh.ico'
$testMode = -not [string]::IsNullOrWhiteSpace($TestRoot)
$mutexName = if ($TestMutexName) { $TestMutexName } else { ('Local\DSHWebTray-' + (Split-Path -Leaf $root) + '-8f473d9a') }
$eventName = if ($TestEventName) { $TestEventName } else { ('Local\DSHWebTrayOpen-' + (Split-Path -Leaf $root) + '-8f473d9a') }

# Perfil y huella del proceso CLDESH. Los tests levantan nodos falsos con esta misma forma de
# línea de comando, así que estas constantes NO se parametrizan: lo que se prueba es lo que corre.
# El perfil sale de la carpeta del perfil, igual que en launch-dsh.ps1 (los dos tienen que coincidir).
$script:dshProfile = Split-Path -Leaf $root
$script:dshProcessPattern = '@deepseek-ai[\\/]+dsh[\\/]+lib[\\/]+bin\.js'
# Contrato con el lanzador y con /restart: el MISMO mutex que ya usa launch-dsh.ps1 para
# arrancar/coordinar la instancia. La bandeja lo toma para cerrar; si está ocupado (otro
# inicio/reinicio en curso) no cierra nada. No hace falta tocar el código de /restart.
$script:lifecycleMutexName = 'Local\DSHWebLauncher-8f473d9a'
$script:closeInProgress = $false
$script:interactive = -not $testMode -and -not $CloseNow
# Modo pedido por el acceso directo que abrió esta bandeja («CLDESH» o «CLDESH (acceso total)»). Si la bandeja
# ya estaba abierta, el segundo acceso directo deja su pedido en este archivo antes de avisar: sin eso, el
# acceso total abría el lanzador con el modo de la primera bandeja.
$script:trayMode = if ($env:DSH_PERMISSION_MODE -eq 'danger-full-access') { 'acceso total' } else { 'normal' }
$script:launcherStateDir = if ($TestRoot) { $TestRoot } elseif ($TestRegistryPath) { Split-Path -Parent $TestRegistryPath } else { Join-Path $env:LOCALAPPDATA 'dsh-web-next' }
$script:modeRequestPath = Join-Path $script:launcherStateDir 'pedido-modo.txt'
$script:modeRecordPath = Join-Path $script:launcherStateDir 'modo.json'

# Pedido de modo del último acceso directo (vale 60 s y se consume), o el de esta bandeja.
function Get-DshRequestedMode {
  $mode = $script:trayMode
  try {
    if (Test-Path -LiteralPath $script:modeRequestPath) {
      # «modo|ticks UTC»: la hora va adentro porque Get-Item recién escrito puede dar LastWriteTime vacío.
      $parts = [IO.File]::ReadAllText($script:modeRequestPath).Trim().TrimStart([char]0xFEFF) -split '\|'
      Remove-Item -LiteralPath $script:modeRequestPath -Force -ErrorAction SilentlyContinue
      $age = if ($parts.Count -eq 2 -and $parts[1] -match '^\d+$') { ([DateTime]::UtcNow.Ticks - [int64]$parts[1]) / 1e7 } else { [double]::MaxValue }
      if ($age -ge 0 -and $age -le 60 -and @('normal', 'acceso total') -contains $parts[0]) { $mode = $parts[0] }
    }
  } catch { Write-DshTrayLog "no pude leer el pedido de modo: $_" }
  return $mode
}

# Modo con que el lanzador arrancó el proceso que escucha (solo si el PID coincide), o $null.
function Get-DshRunningMode([int]$processId) {
  try {
    $value = (Get-Content -LiteralPath $script:modeRecordPath -Raw -Encoding UTF8 -ErrorAction Stop).TrimStart([char]0xFEFF) | ConvertFrom-Json
    if ([int]$value.pid -eq $processId -and @('normal', 'acceso total') -contains $value.modo) { return [string]$value.modo }
  } catch { }
  return $null
}

# Registro del lanzador: de ahí sale el puerto real (no se adivina por "primer listener").
if ($TestRegistryPath) {
  $script:registryPaths = @($TestRegistryPath)
} elseif ($testMode) {
  $script:registryPaths = @((Join-Path $TestRoot 'no-registry-test-mode.txt'))
} else {
  $script:registryPaths = @(
    (Join-Path $env:LOCALAPPDATA 'dsh-web-next\dsh.log'),
    (Join-Path $env:LOCALAPPDATA 'dsh-web-next\dsh.err.log')
  )
}

if ($TestRoot) {
  $script:trayLogPath = Join-Path $TestRoot 'tray.log'
} elseif ($TestRegistryPath) {
  $script:trayLogPath = Join-Path (Split-Path -Parent $TestRegistryPath) 'tray.log'
} else {
  $script:trayLogPath = Join-Path $env:LOCALAPPDATA 'dsh-web-next\tray.log'
}

function Write-DshTrayLog([string]$message) {
  try {
    $dir = Split-Path -Parent $script:trayLogPath
    if ($dir -and -not (Test-Path -LiteralPath $dir)) {
      New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    Add-Content -LiteralPath $script:trayLogPath -Value ('{0} {1}' -f (Get-Date -Format o), $message) -Encoding UTF8
  } catch {
    # Un log que falla no puede tumbar la bandeja.
  }
}

function Show-DshTrayMessage([string]$text, [string]$icon = 'Warning') {
  Write-DshTrayLog ('mensaje: ' + ($text -replace '\r?\n', ' | '))
  if (-not $script:interactive) { return }
  try {
    $formIcon = if ($icon -eq 'Error') {
      [System.Windows.Forms.MessageBoxIcon]::Error
    } else {
      [System.Windows.Forms.MessageBoxIcon]::Warning
    }
    [void][System.Windows.Forms.MessageBox]::Show($text, 'CLDESH', [System.Windows.Forms.MessageBoxButtons]::OK, $formIcon)
  } catch {
    Write-DshTrayLog "no pude mostrar el mensaje: $_"
  }
}

# ---------------------------------------------------------------------------
# Identificación del objetivo
# ---------------------------------------------------------------------------

# Puerto registrado por el lanzador (línea "http://127.0.0.1:<puerto>/?token=…").
function Get-DshRegisteredPort {
  foreach ($file in $script:registryPaths) {
    if (-not $file -or -not (Test-Path -LiteralPath $file)) { continue }
    try {
      $match = Select-String -LiteralPath $file -Pattern 'https?://(?:127\.0\.0\.1|localhost):(\d+)/\?token=' -AllMatches -ErrorAction Stop |
        Select-Object -Last 1
    } catch {
      # Una lectura fallida se ve igual que "sin registro": queda anotado por qué (ver Get-DshTarget).
      $script:lastRegistryError = "$file -> $($_.Exception.Message)"
      continue
    }
    if ($match) {
      $portMatch = $match.Matches[$match.Matches.Count - 1]
      return [pscustomobject]@{ Known = $true; Port = [int]$portMatch.Groups[1].Value; Source = $file }
    }
  }
  return [pscustomobject]@{ Known = $false; Port = $null; Source = $null }
}

function Get-DshProfileFromCommandLine([string]$commandLine) {
  if ([string]::IsNullOrWhiteSpace($commandLine)) { return $null }
  $match = [regex]::Match($commandLine, '--profile(?:\s+|=)("([^"]*)"|(\S+))')
  if (-not $match.Success) { return $null }
  if ($match.Groups[2].Success) { return $match.Groups[2].Value.Trim() }
  return $match.Groups[3].Value.Trim()
}

# Nodos CLDESH de este perfil: nombre node.exe + argv con el bin.js + --profile <perfil> exacto.
function Get-DshNodeProcesses {
  $procs = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop)
  $result = New-Object System.Collections.ArrayList
  foreach ($proc in $procs) {
    $commandLine = [string]$proc.CommandLine
    if ([string]::IsNullOrWhiteSpace($commandLine)) { continue }
    if ($commandLine -notmatch $script:dshProcessPattern) { continue }
    $profile = Get-DshProfileFromCommandLine $commandLine
    if (-not $profile -or $profile -ine $script:dshProfile) { continue }
    [void]$result.Add([pscustomobject]@{
      Pid = [int]$proc.ProcessId
      ParentPid = [int]$proc.ParentProcessId
      CreationDate = [string]$proc.CreationDate
      Created = [datetime]$proc.CreationDate
      ExecutablePath = [string]$proc.ExecutablePath
      CommandLine = $commandLine
    })
  }
  return @($result)
}

function Get-DshListenerRows {
  return @(Get-NetTCPConnection -State Listen -ErrorAction Stop)
}

# Resuelve el objetivo de cierre. Kind:
#   ok · no-process · no-registry · port-free · port-foreign · ambiguous · unknown
function Get-DshTarget {
  $registered = Get-DshRegisteredPort
  $nodes = @()
  try {
    # @(): con UNA sola instancia PowerShell desenrolla el arreglo y un [pscustomobject] suelto no tiene
    # .Count en 5.1; el mensaje decía «no hay ninguna instancia» con una corriendo.
    $nodes = @(Get-DshNodeProcesses)
  } catch {
    return [pscustomobject]@{
      Kind = 'unknown'; Port = $registered.Port; Pid = $null; CreationDate = $null; CommandLine = $null
      Others = @(); Nodes = @(); Registered = $registered
      Message = "No pude inspeccionar los procesos (Get-CimInstance Win32_Process): $_`nNo cierro nada."
    }
  }
  $nodePids = @($nodes | ForEach-Object { $_.Pid })
  $others = @($nodes | ForEach-Object { $_.Pid })

  if (-not $registered.Known -or $nodes.Count -eq 0) {
    # Diagnóstico de solo lectura para cuando la bandeja no ve una instancia que sí existe (pasó el
    # 23/10/2026 con una bandeja abierta desde las 11:32; una bandeja nueva sí la veía).
    $diag = @()
    foreach ($file in $script:registryPaths) {
      $diag += if ($file -and (Test-Path -LiteralPath $file)) { "$file=$((Get-Item -LiteralPath $file -ErrorAction SilentlyContinue).Length)B" } else { "$file=ausente" }
    }
    if ($script:lastRegistryError) { $diag += "lectura: $script:lastRegistryError" }
    try {
      $allNode = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop)
      $withCmd = @($allNode | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_.CommandLine) })
      $withBin = @($withCmd | Where-Object { [string]$_.CommandLine -match $script:dshProcessPattern })
      $diag += "node.exe=$($allNode.Count) conLinea=$($withCmd.Count) conBin=$($withBin.Count) perfil=$($nodes.Count) patron='$script:dshProcessPattern' perfilBuscado='$script:dshProfile'"
    } catch {
      $diag += "cim: $($_.Exception.Message)"
    }
    Write-DshTrayLog ('diagnostico: ' + ($diag -join ' ; '))
  }

  if (-not $registered.Known) {
    $detail = if ($nodes.Count) {
      "Instancias del perfil '$($script:dshProfile)' que SÍ están corriendo (sin puerto registrado): " +
        (($nodes | ForEach-Object { "pid $($_.Pid)" }) -join ', ') + '.'
    } else {
      "No hay ninguna instancia del perfil '$($script:dshProfile)' en ejecución."
    }
    $files = ($script:registryPaths | ForEach-Object { $_ }) -join ', '
    return [pscustomobject]@{
      Kind = 'no-registry'; Port = $null; Pid = $null; CreationDate = $null; CommandLine = $null
      Others = @(); Nodes = $nodes; Registered = $registered
      Message = "El lanzador no registró ningún puerto de CLDESH ($files).`n$detail`nNo cierro nada: no adivino el objetivo."
    }
  }

  if ($nodes.Count -eq 0) {
    return [pscustomobject]@{
      Kind = 'no-process'; Port = $registered.Port; Pid = $null; CreationDate = $null; CommandLine = $null
      Others = @(); Nodes = @(); Registered = $registered
      Message = "No hay ningún CLDESH del perfil '$($script:dshProfile)' en ejecución (puerto registrado: $($registered.Port)). No hay nada que cerrar."
    }
  }

  try {
    $listeners = Get-DshListenerRows
  } catch {
    return [pscustomobject]@{
      Kind = 'unknown'; Port = $registered.Port; Pid = $null; CreationDate = $null; CommandLine = $null
      Others = @(); Nodes = $nodes; Registered = $registered
      Message = "No pude leer los puertos en escucha (Get-NetTCPConnection): $_`nNo cierro nada."
    }
  }

  $owners = New-Object System.Collections.ArrayList
  foreach ($row in $listeners) {
    if ([int]$row.LocalPort -ne [int]$registered.Port) { continue }
    $ownerPid = [int]$row.OwningProcess
    if ($nodePids -notcontains $ownerPid) { continue }
    if (@($owners | Where-Object { $_.Pid -eq $ownerPid }).Count -gt 0) { continue }
    $node = @($nodes | Where-Object { $_.Pid -eq $ownerPid })[0]
    [void]$owners.Add($node)
  }

  if ($owners.Count -eq 1) {
    $target = $owners[0]
    $others = @($nodePids | Where-Object { $_ -ne $target.Pid })
    return [pscustomobject]@{
      Kind = 'ok'
      Port = [int]$registered.Port
      Pid = [int]$target.Pid
      CreationDate = [string]$target.CreationDate
      Created = [datetime]$target.Created
      CommandLine = [string]$target.CommandLine
      ExecutablePath = [string]$target.ExecutablePath
      Others = $others
      Nodes = $nodes
      Registered = $registered
      Message = "CLDESH del perfil '$($script:dshProfile)' en el puerto registrado $($registered.Port) (pid $($target.Pid))."
    }
  }

  if ($owners.Count -gt 1) {
    return [pscustomobject]@{
      Kind = 'ambiguous'; Port = [int]$registered.Port; Pid = $null; CreationDate = $null; CommandLine = $null
      Others = @(); Nodes = $nodes; Registered = $registered
      Message = "Hay más de un CLDESH del perfil '$($script:dshProfile)' escuchando en el puerto registrado $($registered.Port) (pids $(($owners | ForEach-Object { $_.Pid }) -join ', ')).`nNo cierro nada: el objetivo es ambiguo."
    }
  }

  $foreign = @($listeners | Where-Object { [int]$_.LocalPort -eq [int]$registered.Port })
  if ($foreign.Count -gt 0) {
    $foreignPid = [int]$foreign[0].OwningProcess
    $foreignName = 'desconocido'
    try {
      $foreignProcess = Get-Process -Id $foreignPid -ErrorAction Stop
      $foreignName = $foreignProcess.ProcessName
    } catch {
      $foreignName = 'ya no existe'
    }
    return [pscustomobject]@{
      Kind = 'port-foreign'; Port = [int]$registered.Port; Pid = $null; CreationDate = $null; CommandLine = $null
      Others = @(); Nodes = $nodes; Registered = $registered
      Message = "El puerto registrado $($registered.Port) lo ocupa otro programa ($foreignName, pid $foreignPid), no un CLDESH del perfil '$($script:dshProfile)'.`nNo cierro nada y no toco ese proceso."
    }
  }

  $instanceList = ($nodes | ForEach-Object { "pid $($_.Pid)" }) -join ', '
  return [pscustomobject]@{
    Kind = 'port-free'; Port = [int]$registered.Port; Pid = $null; CreationDate = $null; CommandLine = $null
    Others = @(); Nodes = $nodes; Registered = $registered
    Message = "El puerto registrado $($registered.Port) no tiene ninguna instancia escuchando: el registro del lanzador puede estar viejo.`nInstancias del perfil '$($script:dshProfile)' encontradas: $instanceList.`nNo cierro nada: no adivino el objetivo."
  }
}

# Descendientes reales del proceso (ParentProcessId), sin mirar nombres.
#
# Windows deja el ParentProcessId ORIGINAL en los huérfanos, y los pid se reciclan: un proceso
# viejo puede declarar como padre un pid que hoy es el de CLDESH. Por eso un candidato solo cuenta
# como hijo si no es más viejo que su padre declarado (un hijo real nunca nace antes).
function Get-DshDescendants([int]$rootPid, [datetime]$rootCreated) {
  $all = @(Get-CimInstance Win32_Process -ErrorAction Stop |
    Select-Object ProcessId, ParentProcessId, Name, CreationDate, ExecutablePath, CommandLine)
  $childrenOf = @{}
  foreach ($proc in $all) {
    $parentId = 0
    [void][int]::TryParse([string]$proc.ParentProcessId, [ref]$parentId)
    if (-not $childrenOf.ContainsKey($parentId)) { $childrenOf[$parentId] = New-Object System.Collections.ArrayList }
    [void]$childrenOf[$parentId].Add($proc)
  }
  $descendants = New-Object System.Collections.ArrayList
  $seen = @{}
  $seen[$rootPid] = $true
  $queue = New-Object System.Collections.Queue
  $queue.Enqueue([pscustomobject]@{ Pid = $rootPid; Depth = 0; Created = $rootCreated })
  while ($queue.Count -gt 0) {
    $current = $queue.Dequeue()
    if ([int]$current.Depth -ge 32) { continue }
    $key = [int]$current.Pid
    if (-not $childrenOf.ContainsKey($key)) { continue }
    foreach ($child in @($childrenOf[$key])) {
      $childPid = [int]$child.ProcessId
      if ($seen.ContainsKey($childPid)) { continue }
      $seen[$childPid] = $true
      if ($childPid -eq $PID) { continue }
      $childCreated = [datetime]$child.CreationDate
      if ($current.Created -and $childCreated -lt $current.Created) {
        Write-DshTrayLog "pid $childPid declara padre $key pero nació antes: parentProcessId reciclado, no es del árbol"
        continue
      }
      $depth = [int]$current.Depth + 1
      [void]$descendants.Add([pscustomobject]@{
        Pid = $childPid
        Name = [string]$child.Name
        CreationDate = [string]$child.CreationDate
        Created = $childCreated
        Depth = $depth
        # El host de consola de un hijo muere solo cuando se cierra su consola: no hace falta
        # matarlo y así no se toca ninguna consola compartida.
        Skip = ([string]$child.Name -ieq 'conhost.exe')
      })
      $queue.Enqueue([pscustomobject]@{ Pid = $childPid; Depth = $depth; Created = $childCreated })
    }
  }
  return @($descendants)
}

# Nombre de archivo de una ruta, sin lanzar nunca: una ruta inválida devuelve $null.
function Get-DshSafeFileName([string]$path) {
  if ([string]::IsNullOrWhiteSpace($path)) { return $null }
  try {
    return [IO.Path]::GetFileName($path)
  } catch {
    return $null
  }
}

# Ruta que sigue a un `-File` que sea SWITCH REAL del proceso, o $null.
#
# No alcanza con buscar "-File" en la línea de comando: hay otros PowerShell con
# `-Command "... -File ... restart.ps1 ..."` donde eso es TEXTO del código, no un switch. Si se
# toma como script, la ruta resultante puede tener caracteres inválidos (y GetFileName revienta).
# Acá se tokeniza el argv real y se corta en cuanto aparece un interruptor de código
# (-Command / -EncodedCommand y sus abreviaturas): lo que venga después es un blob opaco.
function Get-DshCommandLineFileTarget([string]$commandLine) {
  if ([string]::IsNullOrWhiteSpace($commandLine)) { return $null }
  $tokens = New-Object System.Collections.ArrayList
  $current = New-Object System.Text.StringBuilder
  $inQuotes = $false
  foreach ($character in $commandLine.ToCharArray()) {
    if ($character -eq '"') { $inQuotes = -not $inQuotes; continue }
    if (-not $inQuotes -and [char]::IsWhiteSpace($character)) {
      if ($current.Length -gt 0) { [void]$tokens.Add($current.ToString()); [void]$current.Clear() }
      continue
    }
    [void]$current.Append($character)
  }
  if ($current.Length -gt 0) { [void]$tokens.Add($current.ToString()) }

  for ($index = 0; $index -lt $tokens.Count; $index++) {
    $token = [string]$tokens[$index]
    if ($token.Length -eq 0) { continue }
    if (-not ($token.StartsWith('-') -or $token.StartsWith('/'))) { continue }
    $name = $token.TrimStart('-', '/').ToLowerInvariant()
    if ($name.Length -eq 0) { continue }
    # Blob de código: lo que sigue ya no son switches del proceso.
    if ('command'.StartsWith($name) -or 'encodedcommand'.StartsWith($name)) { return $null }
    if ($name -eq 'file') {
      if ($index + 1 -ge $tokens.Count) { return $null }
      $candidate = [string]$tokens[$index + 1]
      if ($candidate.Length -eq 0 -or $candidate.StartsWith('-')) { return $null }
      return $candidate
    }
  }
  return $null
}

# /restart lanza un powershell con -File …\restart.ps1 o …\restart-<ms>-<hex>.ps1, que corta el
# pid viejo (`Stop-Process -Id <pid>` o `$oldPid = <pid>` + `Stop-Process -Id $oldPid`) y sondea
# `127.0.0.1:<puerto>`. El cierre se niega solo si ese reinicio toca ESTA instancia (mismo pid o
# mismo puerto registrado); un reinicio de otra instancia no bloquea el cierre de esta.
# Esta función NUNCA lanza: un proceso raro se ignora, no tumba el cierre.
function Get-DshRestartInFlight($target) {
  $found = New-Object System.Collections.ArrayList
  try {
    $shells = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction Stop)
  } catch {
    return @()
  }
  foreach ($shell in $shells) {
    try {
      if ([int]$shell.ProcessId -eq $PID) { continue }
      $commandLine = [string]$shell.CommandLine
      if ([string]::IsNullOrWhiteSpace($commandLine)) { continue }
      $scriptPath = Get-DshCommandLineFileTarget $commandLine
      if ([string]::IsNullOrWhiteSpace($scriptPath)) { continue }
      # Basenames aceptados: el clásico `restart.ps1` y el de intento único `restart-<ms>-<hex>.ps1`.
      $scriptName = Get-DshSafeFileName $scriptPath
      if (-not $scriptName) { continue }
      if ($scriptName -notmatch '^restart(?:-\d+-[0-9a-fA-F]+)?\.ps1$') { continue }
      $isDshRestart = $false
      $related = $false
      $reason = 'no-pude-leer-el-script'
      try {
        if (Test-Path -LiteralPath $scriptPath) {
          $content = Get-Content -LiteralPath $scriptPath -Raw -ErrorAction Stop
          if ($content -match 'dsh-cldesh-ui|reinicio solicitado|restart\.log') {
            $isDshRestart = $true
            # El pid puede venir literal (`Stop-Process -Id 123`) o por variable (`$oldPid = 123`).
            $pidPatterns = @('Stop-Process -Id\s+"?(\d+)', '\$oldPid\s*=\s*"?(\d+)')
            $scriptPids = New-Object System.Collections.ArrayList
            foreach ($pidPattern in $pidPatterns) {
              foreach ($pidMatch in [regex]::Matches($content, $pidPattern)) {
                [void]$scriptPids.Add([int]$pidMatch.Groups[1].Value)
              }
            }
            $scriptPorts = @([regex]::Matches($content, '127\.0\.0\.1:(\d+)') |
              ForEach-Object { [int]$_.Groups[1].Value })
            if ($target -and $target.Pid -and ($scriptPids -contains [int]$target.Pid)) {
              $related = $true
              $reason = 'pid'
            } elseif ($target -and $target.Port -and ($scriptPorts -contains [int]$target.Port)) {
              $related = $true
              $reason = 'puerto'
            } else {
              $related = $false
              $reason = 'otra-instancia'
            }
          } else {
            $reason = 'no-es-de-dsh'
          }
        } else {
          # Hay un powershell con -File …restart*.ps1 que ya no puedo leer: no puedo descartarlo.
          $isDshRestart = $true
          $related = $true
        }
      } catch {
        $isDshRestart = $true
        $related = $true
        $reason = 'no-pude-leer-el-script'
      }
      if ($isDshRestart) {
        [void]$found.Add([pscustomobject]@{
          Pid = [int]$shell.ProcessId
          ScriptPath = $scriptPath
          Related = $related
          Reason = $reason
        })
      }
    } catch {
      # Un proceso con una línea de comando rara no puede abortar la detección.
      Write-DshTrayLog "no pude analizar la linea de comando de pid $($shell.ProcessId): $_"
      continue
    }
  }
  return @($found)
}

# ---------------------------------------------------------------------------
# Cierre
# ---------------------------------------------------------------------------

function Confirm-DshClose([string]$text, [switch]$Restart) {
  if ($TestRoot) {
    Add-Content -LiteralPath (Join-Path $TestRoot 'close-confirmations.txt') -Value ('CONFIRM_REQUEST ' + (Get-Date -Format o)) -Encoding UTF8
  }
  Write-DshTrayLog ('confirmacion: ' + ($text -replace '\r?\n', ' | '))
  if (-not $script:interactive) {
    Write-DshTrayLog "respuesta simulada: $TestConfirmation"
    return ($TestConfirmation -eq 'yes')
  }
  $answer = [System.Windows.Forms.MessageBox]::Show(
    $text,
    $(if ($Restart) { 'Reiniciar CLDESH' } else { 'Cerrar CLDESH' }),
    [System.Windows.Forms.MessageBoxButtons]::YesNo,
    [System.Windows.Forms.MessageBoxIcon]::Warning,
    [System.Windows.Forms.MessageBoxDefaultButton]::Button2)
  return ($answer -eq [System.Windows.Forms.DialogResult]::Yes)
}

function Enter-DshTrayLifecycleLock {
  $name = if ($TestLifecycleMutexName) { $TestLifecycleMutexName } else { $script:lifecycleMutexName }
  $mutex = New-Object System.Threading.Mutex($false, $name)
  $acquired = $false
  try {
    $acquired = $mutex.WaitOne([TimeSpan]::FromSeconds(3))
  } catch [System.Threading.AbandonedMutexException] {
    $acquired = $true
  }
  if (-not $acquired) {
    $mutex.Dispose()
    return [pscustomobject]@{ Acquired = $false; Mutex = $null; Name = $name }
  }
  return [pscustomobject]@{ Acquired = $true; Mutex = $mutex; Name = $name }
}

function Exit-DshTrayLifecycleLock($lock) {
  if (-not $lock -or -not $lock.Acquired -or -not $lock.Mutex) { return }
  try { $lock.Mutex.ReleaseMutex() } catch { }
  try { $lock.Mutex.Dispose() } catch { }
}

# Valida identidad (pid + CreationDate) antes de tocar un proceso: nunca un pid reciclado.
function Stop-DshValidatedProcess([int]$processId, [string]$creationDate) {
  if ($processId -le 0 -or $processId -eq $PID) { return 'skipped' }
  $fresh = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction SilentlyContinue
  if (-not $fresh) { return 'skipped' }
  if ($creationDate -and ([string]$fresh.CreationDate -ne $creationDate)) {
    Write-DshTrayLog "pid $processId tiene otra fecha de creacion (reciclado): no lo toco"
    return 'skipped'
  }
  try {
    Stop-Process -Id $processId -Force -ErrorAction Stop
    return 'closed'
  } catch {
    Write-DshTrayLog "no pude cerrar pid $processId : $_"
    return 'failed'
  }
}

function Invoke-DshTreeClose($target, $descendants) {
  $closed = New-Object System.Collections.ArrayList
  $skipped = New-Object System.Collections.ArrayList
  $failed = New-Object System.Collections.ArrayList

  # Hojas primero: así no queda ningún hijo vivo cuando muere el padre.
  foreach ($node in @($descendants | Sort-Object -Property Depth -Descending)) {
    if ($node.Skip) {
      # Hosts de consola del propio árbol: se cierran solos al cerrarse su consola.
      [void]$skipped.Add([int]$node.Pid)
      continue
    }
    $outcome = Stop-DshValidatedProcess -processId ([int]$node.Pid) -creationDate ([string]$node.CreationDate)
    switch ($outcome) {
      'closed' { [void]$closed.Add([int]$node.Pid) }
      'failed' { [void]$failed.Add([int]$node.Pid) }
      default { [void]$skipped.Add([int]$node.Pid) }
    }
  }
  $rootOutcome = Stop-DshValidatedProcess -processId ([int]$target.Pid) -creationDate ([string]$target.CreationDate)
  switch ($rootOutcome) {
    'closed' { [void]$closed.Add([int]$target.Pid) }
    'failed' { [void]$failed.Add([int]$target.Pid) }
    default { [void]$skipped.Add([int]$target.Pid) }
  }

  $deadline = (Get-Date).AddSeconds(10)
  while ((Get-Date) -lt $deadline) {
    $alive = Get-CimInstance Win32_Process -Filter "ProcessId=$($target.Pid)" -ErrorAction SilentlyContinue
    if (-not $alive) { break }
    Start-Sleep -Milliseconds 200
  }
  $rootAlive = [bool](Get-CimInstance Win32_Process -Filter "ProcessId=$($target.Pid)" -ErrorAction SilentlyContinue)

  $leftover = New-Object System.Collections.ArrayList
  foreach ($node in $descendants) {
    if ($node.Skip) { continue }
    $fresh = Get-CimInstance Win32_Process -Filter "ProcessId=$($node.Pid)" -ErrorAction SilentlyContinue
    if (-not $fresh) { continue }
    if ([string]$fresh.CreationDate -ne [string]$node.CreationDate) { continue }
    [void]$leftover.Add([int]$node.Pid)
  }

  $portFree = $false
  try {
    # Ojo: Get-NetTCPConnection -LocalPort lanza error cuando NO hay coincidencias; por eso se
    # enumeran todos los listeners y se filtra en PowerShell ("sin coincidencias" = puerto libre).
    $rows = @(Get-NetTCPConnection -State Listen -ErrorAction Stop)
    $portFree = (@($rows | Where-Object { [int]$_.LocalPort -eq [int]$target.Port }).Count -eq 0)
  } catch {
    $portFree = $false
  }

  $ok = (-not $rootAlive) -and ($leftover.Count -eq 0) -and $portFree -and ($failed.Count -eq 0)
  return [pscustomobject]@{
    Ok = $ok
    Closed = @($closed)
    Skipped = @($skipped)
    Failed = @($failed)
    Leftover = @($leftover)
    RootAlive = $rootAlive
    PortFree = $portFree
    Port = [int]$target.Port
  }
}

# Primero qué va a pasar; los datos para identificar el proceso, al final.
function New-DshCloseConfirmationText($target, $descendants, [switch]$Restart) {
  $lines = New-Object System.Collections.ArrayList
  $killable = @($descendants | Where-Object { -not $_.Skip })
  if ($Restart) {
    [void]$lines.Add('¿Reiniciar CLDESH ahora?')
    [void]$lines.Add('')
    [void]$lines.Add('Se corta la respuesta en curso; los chats quedan guardados. Al terminar se abre una ventana nueva y puedes cerrar la anterior.')
  } else {
    [void]$lines.Add('¿Cerrar CLDESH ahora?')
    [void]$lines.Add('')
    [void]$lines.Add('Se corta la respuesta en curso; los chats quedan guardados. No se cierran otros programas.')
  }
  [void]$lines.Add('')
  [void]$lines.Add("Proceso $($target.Pid), puerto $($target.Port), perfil $($script:dshProfile)$(if ($killable.Count) { ", y $($killable.Count) $(if ($killable.Count -eq 1) { 'proceso que abrió' } else { 'procesos que abrió' }):" } else { '.' })")
  foreach ($node in @($killable | Select-Object -First 8)) { [void]$lines.Add("   $($node.Name) ($($node.Pid))") }
  if ($killable.Count -gt 8) { [void]$lines.Add("   y $($killable.Count - 8) más") }
  if ($target.Others -and @($target.Others).Count -gt 0) {
    [void]$lines.Add("Otros CLDESH abiertos (no se tocan): $(@($target.Others) -join ', ').")
  }
  return ($lines -join [Environment]::NewLine)
}

# Secuencia completa. Devuelve Code: 0 ok · 3 rechazado · 4 cancelado · 5 bloqueado · 6 falló.
function Invoke-DshCloseRequest([switch]$Restart) {
  $target = Get-DshTarget
  if ($target.Kind -ne 'ok') {
    Write-DshTrayLog "cierre rechazado kind=$($target.Kind)"
    Show-DshTrayMessage $target.Message 'Warning'
    return [pscustomobject]@{ Code = 3; Text = "DSH_TRAY_CLOSE_REFUSED kind=$($target.Kind)" }
  }

  $restarts = @(Get-DshRestartInFlight $target)
  $relatedRestarts = @($restarts | Where-Object { $_.Related })
  $otherRestarts = @($restarts | Where-Object { -not $_.Related })
  foreach ($other in $otherRestarts) {
    Write-DshTrayLog "hay un reinicio de otra instancia en curso (pid $($other.Pid), $($other.Reason)): no bloquea este cierre"
  }
  if ($relatedRestarts.Count -gt 0) {
    $first = $relatedRestarts[0]
    $text = "Hay un reinicio de esta instancia de CLDESH en curso (pid $($first.Pid), coincidencia: $($first.Reason))." +
      [Environment]::NewLine + 'Ese /restart va a cortar y volver a arrancar CLDESH; espera a que termine y vuelve a intentar.' +
      [Environment]::NewLine + 'No cierro nada ahora para no pelearme con ese reinicio.'
    Write-DshTrayLog "cierre bloqueado: reinicio en curso pid=$($first.Pid) motivo=$($first.Reason)"
    Show-DshTrayMessage $text 'Warning'
    return [pscustomobject]@{
      Code = 5
      Text = "DSH_TRAY_CLOSE_BLOCKED reason=restart-in-flight pid=$($first.Pid) match=$($first.Reason)"
    }
  }

  $descendants = @(Get-DshDescendants -rootPid ([int]$target.Pid) -rootCreated ([datetime]$target.Created))
  $confirmation = New-DshCloseConfirmationText $target $descendants -Restart:$Restart
  if (-not (Confirm-DshClose $confirmation -Restart:$Restart)) {
    Write-DshTrayLog 'cierre cancelado por la persona'
    return [pscustomobject]@{ Code = 4; Text = 'DSH_TRAY_CLOSE_CANCELLED confirmed=false' }
  }

  $lock = Enter-DshTrayLifecycleLock
  try {
    if (-not $lock.Acquired) {
      Write-DshTrayLog "cierre bloqueado: mutex de ciclo de vida ocupado ($($lock.Name))"
      Show-DshTrayMessage ("Otra operación está iniciando, cerrando o reiniciando CLDESH (mutex $($lock.Name))." + [Environment]::NewLine +
        'No cierro nada ahora: espera a que termine y vuelve a intentar.') 'Warning'
      return [pscustomobject]@{ Code = 5; Text = "DSH_TRAY_CLOSE_BLOCKED reason=lifecycle-lock name=$($lock.Name)" }
    }

    $recheck = Get-DshTarget
    if ($recheck.Kind -ne 'ok' -or [int]$recheck.Pid -ne [int]$target.Pid -or
        [string]$recheck.CreationDate -ne [string]$target.CreationDate) {
      Write-DshTrayLog "objetivo cambiado antes de cerrar: kind=$($recheck.Kind) pid=$($recheck.Pid)"
      Show-DshTrayMessage ('La instancia de CLDESH cambió justo antes de cerrar (pid esperado ' +
        "$($target.Pid), ahora '$($recheck.Kind)' pid $($recheck.Pid))." + [Environment]::NewLine +
        'No cierro nada: repite la acción para ver el estado actual.') 'Warning'
      return [pscustomobject]@{ Code = 6; Text = "DSH_TRAY_CLOSE_CHANGED kind=$($recheck.Kind) pid=$($recheck.Pid)" }
    }

    $outcome = Invoke-DshTreeClose $target $descendants
    $treeList = ($descendants | ForEach-Object {
      if ($_.Skip) { "$($_.Name):$($_.Pid)(*)" } else { "$($_.Name):$($_.Pid)" }
    }) -join ','
    $summary = "cerrado pid=$($target.Pid) puerto=$($target.Port) hijos=$($descendants.Count) [$treeList] " +
      "cerrados=$($outcome.Closed.Count) omitidos=$($outcome.Skipped.Count) fallidos=$($outcome.Failed.Count) " +
      "restantes=$($outcome.Leftover.Count) puertoLibre=$($outcome.PortFree) ok=$($outcome.Ok)"
    Write-DshTrayLog $summary

    if ($outcome.Ok) {
      return [pscustomobject]@{ Code = 0; Text = "DSH_TRAY_CLOSE_OK $summary" }
    }
    $detail = 'CLDESH no se cerró del todo.' + [Environment]::NewLine + "Puerto $($target.Port): " +
      $(if ($outcome.PortFree) { 'libre.' } else { 'todavía en escucha.' }) + [Environment]::NewLine +
      "Procesos restantes: $(if ($outcome.Leftover.Count) { ($outcome.Leftover -join ', ') } else { 'ninguno' })." + [Environment]::NewLine +
      "Fallidos: $(if ($outcome.Failed.Count) { ($outcome.Failed -join ', ') } else { 'ninguno' })."
    Show-DshTrayMessage $detail 'Error'
    return [pscustomobject]@{ Code = 6; Text = "DSH_TRAY_CLOSE_FAILED $summary" }
  } finally {
    Exit-DshTrayLifecycleLock $lock
  }
}

# ---------------------------------------------------------------------------
# Ícono y estado
# ---------------------------------------------------------------------------

# El ícono elegido en Ajustes -> Aspecto; sin elección, el de fábrica.
function Get-DshTrayIconPath {
  if (-not $testMode) {
    $chosen = Join-Path $script:launcherStateDir 'dsh-home\aspecto\icono.ico'
    if (Test-Path -LiteralPath $chosen) { return $chosen }
  }
  if (Test-Path -LiteralPath $iconPath) { return $iconPath }
  return $null
}

# Lee el ícono si cambió desde la última vez. Un .ico ilegible deja el que estaba.
function Update-DshTrayIcon($tray) {
  $path = Get-DshTrayIconPath
  $stamp = if ($path) { "$path|$((Get-Item -LiteralPath $path).LastWriteTimeUtc.Ticks)" } else { 'sistema' }
  if ($tray.IconStamp -eq $stamp) { return }
  try {
    $small = if ($path) { New-Object System.Drawing.Icon $path, ([System.Windows.Forms.SystemInformation]::SmallIconSize) } else { $null }
    $large = if ($path) { New-Object System.Drawing.Icon $path, 64, 64 } else { $null }
    $tray.Notify.Icon = if ($small) { $small } else { [System.Drawing.SystemIcons]::Application }
    if ($large) { Set-DshMenuLogo ($large.ToBitmap()); $large.Dispose() } else { Set-DshMenuLogo ([System.Drawing.SystemIcons]::Application.ToBitmap()) }
    if ($tray.OwnedIcon) { $tray.OwnedIcon.Dispose() }
    $tray.OwnedIcon = $small
    if ($script:windowIconReady) { Set-DshWindowIconSource $path }
  } catch { Write-DshTrayLog "no pude leer el ícono $path : $_" }
  $tray.IconStamp = $stamp
}

function New-TrayIcon {
  $menu = New-DshMenu
  $notify = New-Object System.Windows.Forms.NotifyIcon
  $notify.Icon = [System.Drawing.SystemIcons]::Application
  $notify.Text = 'CLDESH'
  $notify.ContextMenuStrip = $menu
  $tray = [pscustomobject]@{
    Notify = $notify; Menu = $menu; Status = $menu.Items['estado']; Open = $menu.Items['abrir']; Restart = $menu.Items['reiniciar']
    Logs = $menu.Items['registros']; Startup = $menu.Items['inicio']; Close = $menu.Items['cerrar']; Quit = $menu.Items['quitar']
    OwnedIcon = $null; IconStamp = $null
  }
  Update-DshTrayIcon $tray
  return $tray
}

# El objetivo sigue siendo el mismo si el pid vive y nació a la misma hora. Cuesta milisegundos; resolverlo
# entero (procesos y puertos) tarda cerca de un segundo y congelaba el menú cada ocho.
function Test-DshTargetAlive($target) {
  if (-not $target -or $target.Kind -ne 'ok') { return $false }
  $process = Get-Process -Id ([int]$target.Pid) -ErrorAction SilentlyContinue
  if (-not $process) { return $false }
  try { return [Math]::Abs(($process.StartTime - [datetime]$target.Created).TotalSeconds) -lt 2 } catch { return $false }
}

# -Quick no consulta procesos ni puertos: es la que corre al abrir el menú.
function Update-DshTrayState($tray, [switch]$Quick) {
  if ($testMode) { Set-DshMenuStatus $tray.Menu 'Prueba aislada' $true; return }
  if (-not (Test-DshTargetAlive $script:trayTarget)) {
    if ($script:trayTarget -and $script:trayTarget.Kind -eq 'ok') { $script:trayTarget = $null; $script:trayTargetMode = $null }
    if (-not $Quick) {
      $script:trayTarget = if (Get-Process -Name node -ErrorAction SilentlyContinue) { Get-DshTarget } else { [pscustomobject]@{ Kind = 'no-process'; Nodes = @(); Message = 'No hay ningún CLDESH en ejecución.' } }
      $script:trayTargetMode = if ($script:trayTarget.Kind -eq 'ok') { Get-DshRunningMode ([int]$script:trayTarget.Pid) } else { $null }
    }
  }
  $launching = [bool]($script:launchProcess -and -not $script:launchProcess.HasExited)
  $text = Get-DshStatusText $script:trayTarget $script:trayTargetMode $launching (Get-Date)
  Set-DshMenuStatus $tray.Menu $text ([bool]($script:trayTarget -and $script:trayTarget.Kind -eq 'ok'))
  # Windows corta el rótulo del ícono a 63 caracteres (y .NET lanza un error si se pasa).
  $tip = 'CLDESH: ' + $text.Substring(0, 1).ToLowerInvariant() + $text.Substring(1)
  $tray.Notify.Text = $tip.Substring(0, [Math]::Min(63, $tip.Length))
}

# ---------------------------------------------------------------------------
# Iniciar con Windows
# ---------------------------------------------------------------------------

# Un acceso directo en la carpeta Inicio: la persona lo ve y lo puede borrar desde Windows. Uno con ese nombre
# que no abra esta bandeja no es nuestro y no se toca.
function Get-DshStartupState {
  $path = Join-Path $script:startupDir 'CLDESH.lnk'
  if (-not (Test-Path -LiteralPath $path)) { return 'no' }
  $shell = New-Object -ComObject WScript.Shell
  try {
    $arguments = [string]$shell.CreateShortcut($path).Arguments
    if ($arguments.IndexOf($script:trayScriptPath, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return 'si' }
    return 'ajeno'
  } catch { return 'ajeno' } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($shell) }
}

function Set-DshStartup([bool]$enabled) {
  $path = Join-Path $script:startupDir 'CLDESH.lnk'
  $state = Get-DshStartupState
  if ($state -eq 'ajeno') { throw "En la carpeta Inicio de Windows ya hay un «CLDESH» que no abre esta copia. No lo cambié: $path" }
  if (-not $enabled) {
    if ($state -eq 'si') { Remove-Item -LiteralPath $path -Force }
    return
  }
  New-Item -ItemType Directory -Path $script:startupDir -Force | Out-Null
  $shell = New-Object -ComObject WScript.Shell
  try {
    $link = $shell.CreateShortcut($path)
    $link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $link.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script:trayScriptPath`" -Background"
    $link.Description = 'Deja CLDESH listo al encender la computadora, sin abrir la ventana.'
    $link.WorkingDirectory = $root
    $link.WindowStyle = 7
    # Con este ícono sale en «Aplicaciones de arranque» del Administrador de tareas.
    $publicIcon = Join-Path $env:PUBLIC 'CLDESH\dsh.ico'
    if (Test-Path -LiteralPath $publicIcon) { $link.IconLocation = "$publicIcon,0" }
    $link.Save()
  } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($shell) }
}

$script:trayScriptPath = $PSCommandPath
$script:startupDir = if ($TestRoot) { Join-Path $TestRoot 'inicio' } else { [Environment]::GetFolderPath('Startup') }

if ($SmokeTest) {
  $expected = @('estado', '---', 'Abrir CLDESH', 'Reiniciar…', '---', 'Ver registros', 'Iniciar con Windows', '---', 'Cerrar CLDESH…', 'Quitar solo este ícono')
  $testTray = New-TrayIcon
  $testTray.Notify.Visible = $false
  $items = @($testTray.Menu.Items)
  $labels = @($items | ForEach-Object { if ($_ -is [System.Windows.Forms.ToolStripSeparator]) { '---' } elseif ($_.Name -eq 'estado') { 'estado' } else { $_.Text } })
  if (($labels -join '|') -ne ($expected -join '|')) { throw "La bandeja no construyó el menú esperado. Obtenido: $($labels -join ' | ')" }
  if ($testTray.Status.Enabled) { throw 'El encabezado no debe ser clickeable.' }
  if ($testTray.Quit.ToolTipText -notmatch 'CLDESH sigue abierto') { throw 'Quitar el ícono debe aclarar que CLDESH sigue abierto.' }

  $now = Get-Date
  $open = { param([double]$seconds) [pscustomobject]@{ Kind = 'ok'; Created = $now.AddSeconds(-$seconds); Pid = 41234; Port = 3090 } }
  $cases = @(
    @((& $open 5), $null, $false, 'Abierto hace un momento'),
    @((& $open 60), $null, $false, 'Abierto hace 1 min'),
    @((& $open 7190), 'normal', $false, 'Abierto hace 1 h'),
    @((& $open 7200), 'acceso total', $true, 'Abierto hace 2 h · acceso total'),
    @((& $open 86400), $null, $false, 'Abierto hace 1 día'),
    @((& $open 200000), $null, $false, 'Abierto hace 2 días'),
    @($null, $null, $false, 'Comprobando…'),
    @([pscustomobject]@{ Kind = 'no-process' }, $null, $true, 'Abriéndose…'),
    @([pscustomobject]@{ Kind = 'no-process' }, $null, $false, 'Cerrado'),
    @([pscustomobject]@{ Kind = 'no-registry'; Nodes = @() }, $null, $false, 'Cerrado'),
    @([pscustomobject]@{ Kind = 'no-registry'; Nodes = @(1) }, $null, $false, 'Abierto, sin datos del lanzador'),
    @([pscustomobject]@{ Kind = 'port-foreign' }, $null, $false, 'Otro programa usa su puerto'),
    @([pscustomobject]@{ Kind = 'ambiguous' }, $null, $false, 'Hay más de un CLDESH abierto'),
    @([pscustomobject]@{ Kind = 'unknown' }, $null, $false, 'No se pudo comprobar')
  )
  foreach ($case in $cases) {
    $text = Get-DshStatusText $case[0] $case[1] $case[2] $now
    if ($text -cne $case[3]) { throw "Estado: se esperaba «$($case[3])» y salió «$text»." }
  }
  Set-DshMenuStatus $testTray.Menu 'Cerrado' $false
  if ($testTray.Restart.Available -or $testTray.Close.Available) { throw 'Con CLDESH cerrado no se ofrece reiniciar ni cerrar.' }
  Set-DshMenuStatus $testTray.Menu 'Abierto hace 2 h' $true
  if (-not $testTray.Restart.Available -or -not $testTray.Close.Available) { throw 'Con CLDESH abierto faltan reiniciar y cerrar.' }
  if ($testTray.Status.AccessibleName -ne 'CLDESH: Abierto hace 2 h') { throw 'El encabezado dibujado no se anuncia a un lector de pantalla.' }

  # Solo para revisar el dibujo: guarda el menú como imagen, fuera de la pantalla.
  if ($MenuImage) {
    Update-DshMenuView $testTray.Menu $MenuTheme
    $testTray.Startup.Checked = $true
    $testTray.Menu.Show(-4000, -4000)
    if ($MenuSelect) { $testTray.Menu.Items[$MenuSelect].Select() }
    [System.Windows.Forms.Application]::DoEvents()
    $picture = New-Object System.Drawing.Bitmap $testTray.Menu.Width, $testTray.Menu.Height
    $testTray.Menu.DrawToBitmap($picture, (New-Object System.Drawing.Rectangle 0, 0, $picture.Width, $picture.Height))
    $picture.Save($MenuImage, [System.Drawing.Imaging.ImageFormat]::Png)
    $picture.Dispose()
    $testTray.Menu.Close()
  }
  $testTray.Notify.Dispose()
  $testTray.Menu.Dispose()
  if ($testTray.OwnedIcon) { $testTray.OwnedIcon.Dispose() }
  Write-Output ("DSH_TRAY_SMOKE_OK: STA, menú de {0} entradas y {1} estados; 'Cerrar CLDESH…' y 'Quitar solo este ícono' son acciones distintas; ícono no visible; CLDESH y navegador no iniciados." -f $items.Count, $cases.Count)
  exit 0
}

# Ruta de prueba: ejecuta la secuencia de cierre sin icono y sale con un código.
if ($CloseNow) {
  if ([string]::IsNullOrWhiteSpace($TestRegistryPath)) {
    throw '-CloseNow es una ruta de prueba: exige -TestRegistryPath (registro de lanzador falso).'
  }
  $result = Invoke-DshCloseRequest -Restart:$TestRestart
  Write-Output $result.Text
  exit $result.Code
}

if ($testMode) {
  New-Item -ItemType Directory -Path $TestRoot -Force | Out-Null
  $iconPath = Join-Path $TestRoot 'missing-test-icon.ico'
}

# Ruta de prueba: enciende y apaga «Iniciar con Windows» en <TestRoot>\inicio.
if ($TestStartup) {
  if (-not $testMode) { throw '-TestStartup exige -TestRoot.' }
  try { Set-DshStartup ($TestStartup -eq 'si') } catch { Write-Output $_.Exception.Message }
  Write-Output "DSH_TRAY_STARTUP $(Get-DshStartupState)"
  exit 0
}

# Crear el evento antes del mutex evita perder una orden OPEN durante el arranque.
$openEvent = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, $eventName)
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, $mutexName, [ref]$createdNew)
if (-not $createdNew) {
  if (-not $TrayOnly -and -not $Background) {
    try {
      New-Item -ItemType Directory -Path $script:launcherStateDir -Force | Out-Null
      [IO.File]::WriteAllText($script:modeRequestPath, $script:trayMode + '|' + [DateTime]::UtcNow.Ticks)
    } catch { Write-DshTrayLog "no pude dejar el pedido de modo: $_" }
    $openEvent.Set() | Out-Null
  }
  $openEvent.Dispose()
  $mutex.Dispose()
  exit 0
}

$script:launchProcess = $null
$script:trayTarget = $null
$script:trayTargetMode = $null
$tray = New-TrayIcon
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 500
$statusTimer = New-Object System.Windows.Forms.Timer
$statusTimer.Interval = 1500
$script:lastOpen = [DateTime]::MinValue
$script:trayLauncher = $launcher
$script:trayRoot = $root
$script:pendingOpen = $false
$script:trayState = $tray

# Corre el lanzador. -NoWindow deja el servidor listo sin abrir la ventana (arranque con Windows).
function Start-DshLauncher([string]$mode, [switch]$NoWindow) {
  if ($testMode) {
    Add-Content -LiteralPath (Join-Path $TestRoot 'tray-events.txt') -Value "$(if ($NoWindow) { 'BACKGROUND_REQUEST' } else { 'OPEN_REQUEST' }) $(Get-Date -Format o) modo=$mode"
    return
  }
  $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$script:trayLauncher`"")
  if ($NoWindow) { $arguments += '-NoWindow' }
  # El lanzador hereda el entorno: el modo pedido viaja en DSH_PERMISSION_MODE solo para ese proceso.
  $previousMode = $env:DSH_PERMISSION_MODE
  if ($mode -eq 'acceso total') { $env:DSH_PERMISSION_MODE = 'danger-full-access' } else { Remove-Item Env:\DSH_PERMISSION_MODE -ErrorAction SilentlyContinue }
  try {
    $script:launchProcess = Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" `
      -ArgumentList $arguments -WorkingDirectory $script:trayRoot -WindowStyle Hidden -PassThru
  } catch {
    Write-DshTrayLog "no pude iniciar el lanzador: $_"
    $script:trayState.Notify.ShowBalloonTip(5000, 'CLDESH', 'No se pudo abrir CLDESH. Vuelve a intentarlo desde el ícono.', [System.Windows.Forms.ToolTipIcon]::Warning)
  } finally {
    if ($null -eq $previousMode) { Remove-Item Env:\DSH_PERMISSION_MODE -ErrorAction SilentlyContinue } else { $env:DSH_PERMISSION_MODE = $previousMode }
  }
  Update-DshTrayState $script:trayState -Quick
}

$openHandler = {
  if ($script:launchProcess -and -not $script:launchProcess.HasExited) {
    $script:pendingOpen = $true
    return
  }
  if ($script:launchProcess) { $script:launchProcess.Dispose() }
  $script:launchProcess = $null
  $script:pendingOpen = $false
  $now = Get-Date
  if (($now - $script:lastOpen).TotalMilliseconds -lt 1800) { return }
  $script:lastOpen = $now
  Start-DshLauncher (Get-DshRequestedMode)
}
$tray.Open.add_Click($openHandler)
$tray.Notify.add_DoubleClick($openHandler)

$tray.Menu.add_Opening({
  Update-DshMenuView $tray.Menu
  Update-DshTrayState $tray -Quick
  $tray.Startup.Checked = (Get-DshStartupState) -eq 'si'
})

# Cerrar y reiniciar comparten la secuencia segura; reiniciar vuelve a abrir en el mismo modo.
function Invoke-DshTrayClose([switch]$Restart) {
  if ($script:closeInProgress) { return }
  $script:closeInProgress = $true
  try {
    if ($testMode) {
      Add-Content -LiteralPath (Join-Path $TestRoot 'tray-events.txt') -Value "$(if ($Restart) { 'RESTART_REQUEST' } else { 'CLOSE_REQUEST' }) $(Get-Date -Format o)"
      return
    }
    $mode = if ($script:trayTargetMode) { $script:trayTargetMode } else { $script:trayMode }
    $result = Invoke-DshCloseRequest -Restart:$Restart
    if ($result.Code -ne 0) { return }
    $script:trayTarget = $null
    if ($Restart) {
      $script:lastOpen = Get-Date
      Start-DshLauncher $mode
      return
    }
    $tray.Notify.Visible = $false
    $timer.Stop()
    $statusTimer.Stop()
    [System.Windows.Forms.Application]::ExitThread()
  } finally {
    $script:closeInProgress = $false
  }
}
$tray.Close.add_Click({ Invoke-DshTrayClose })
$tray.Restart.add_Click({ Invoke-DshTrayClose -Restart })

$tray.Logs.add_Click({
  $file = Join-Path $script:launcherStateDir 'dsh.err.log'
  if ($testMode) { return }
  # explorer.exe necesita /select y la ruta en un solo argumento, con las comillas adentro.
  if (Test-Path -LiteralPath $file) { Start-Process explorer.exe -ArgumentList "/select,`"$file`"" }
  elseif (Test-Path -LiteralPath $script:launcherStateDir) { Start-Process explorer.exe -ArgumentList "`"$script:launcherStateDir`"" }
  else { Show-DshTrayMessage 'Todavía no hay registros: aparecen la primera vez que se abre CLDESH.' }
})

$tray.Startup.add_Click({
  try { Set-DshStartup ((Get-DshStartupState) -ne 'si') } catch { Show-DshTrayMessage $_.Exception.Message }
})

# Quitar solo el ícono: no toca ningún proceso de CLDESH (queda abierto a propósito).
$tray.Quit.add_Click({
  Write-DshTrayLog 'salida solo del icono: CLDESH sigue abierto'
  $tray.Notify.Visible = $false
  $timer.Stop()
  $statusTimer.Stop()
  [System.Windows.Forms.Application]::ExitThread()
})

$timer.add_Tick({
  if ($openEvent.WaitOne(0)) { & $openHandler }
  if ($script:windowIconReady) { Update-DshWindowIcon }
  if ($script:launchProcess -and $script:launchProcess.HasExited) {
    $script:launchProcess.Dispose()
    $script:launchProcess = $null
    if ($script:pendingOpen) { & $openHandler }
  }
  if ($testMode -and $AutoExitAfterSeconds -gt 0 -and ((Get-Date) - $script:startedAt).TotalSeconds -ge $AutoExitAfterSeconds) {
    $tray.Notify.Visible = $false
    [System.Windows.Forms.Application]::ExitThread()
  }
})
$statusTimer.add_Tick({
  # La primera vuelta es enseguida, para que el menú no diga «Comprobando…»; después, cada ocho segundos.
  $statusTimer.Interval = 8000
  if ($tray.Menu.Visible) { Update-DshTrayState $tray -Quick; return }
  Update-DshTrayState $tray
  Update-DshTrayIcon $tray
  if (-not $script:cornersReady) {
    $script:cornersReady = $true
    Enable-DshMenuCorners $tray.Menu
    if (-not $testMode) {
      try {
        Initialize-DshWindowIcon
        Set-DshWindowIconSource (Get-DshTrayIconPath)
        $script:windowIconReady = $true
      } catch { Write-DshTrayLog "la ventana queda con el ícono de Chrome: $_" }
    }
  }
})
$script:cornersReady = $false
$script:windowIconReady = $false
$script:startedAt = Get-Date
$tray.Notify.Visible = -not $testMode
$timer.Start()
$statusTimer.Start()

# TrayOnly y pruebas dejan el icono en bandeja sin abrir el navegador/backend.
if ($Background) { Start-DshLauncher $script:trayMode -NoWindow }
elseif (-not $TrayOnly -and -not $testMode) { & $openHandler }
try {
  [System.Windows.Forms.Application]::Run()
} finally {
  $timer.Stop()
  $statusTimer.Stop()
  # Los íconos mueren con este proceso: antes de salir, la ventana recupera el suyo.
  if ($script:windowIconReady) { Restore-DshWindowIcon }
  $tray.Notify.Visible = $false
  $tray.Notify.Dispose()
  $tray.Menu.Dispose()
  if ($tray.OwnedIcon) { $tray.OwnedIcon.Dispose() }
  $timer.Dispose()
  $statusTimer.Dispose()
  if ($script:launchProcess) { $script:launchProcess.Dispose() }
  $openEvent.Dispose()
  $mutex.ReleaseMutex()
  $mutex.Dispose()
}
