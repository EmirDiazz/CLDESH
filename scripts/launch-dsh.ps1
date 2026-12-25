# Abre CLDESH desde el escritorio. Siempre termina abriendo la ventana:
# - Si hay un CLDESH de este perfil escuchando, abre ese (nunca arranca una segunda instancia:
#   cada perfil usa un home aislado y puede convivir con los otros perfiles. Reutiliza cualquier puerto de su perfil exacto.
# - Si hay uno arrancando (proceso sin puerto todavía), espera a que responda.
# - Si ese no responde tras la espera, ofrece reiniciarlo.
# - Si el puerto lo tiene otro perfil de DSH u otro programa, lo dice antes de arrancar (antes esperaba
#   a que el arranque fallara por el puerto ocupado).
# - Si no hay ninguno, lo arranca oculto, muestra la pantalla de carga con las etapas reales y abre.
# El perfil es la carpeta de este script: `web-next` hoy, `web` después de promover.
# Uso: powershell -ExecutionPolicy Bypass -File launch-dsh.ps1 [-Port 3080] [-NoWindow]
# Acceso total: con DSH_PERMISSION_MODE=danger-full-access (lo pone el acceso directo «CLDESH (acceso total)»).
param(
  [int]$Port = 3090,
  [switch]$NoWindow,
  [string]$CoordinationTestRoot,
  [string]$CoordinationTestMutexName = 'Local\DSHWebLauncher-8f473d9a',
  [int]$CoordinationTestHoldSeconds = 0,
  # Solo para pruebas: patrón de la línea de comando del proceso DSH.
  [string]$ProcessPattern = '@deepseek-ai[\\/]+dsh[\\/]+lib[\\/]+bin\.js',
  # Solo para pruebas: imprime la URL que elegiría con estos descriptores y PID, sin tocar DSH ni abrir nada.
  [string]$TokenTestAccessDir,
  [int[]]$TokenTestPids = @(),
  # Solo para pruebas: arranca con este DSH_HOME, deja registros y estado adentro, usa un mutex propio,
  # solo mira el puerto pedido y no abre ventanas (anota las direcciones en <TestHome>\lanzador\ventanas.txt).
  # Nunca toca los homes normales ni los homes reales.
  [string]$TestHome,
  # Solo para pruebas: respuesta a las preguntas (sí/no) en lugar del cuadro de diálogo.
  [ValidateSet('', 'yes', 'no')][string]$TestAnswer = ''
)

$ErrorActionPreference = 'Stop'
$profileRoot = Split-Path -Parent $PSScriptRoot
# El perfil es la carpeta de este script: `web-next` hoy, `web` después de promover.
$profileName = Split-Path -Leaf $profileRoot
$isolationHelper = Join-Path $PSScriptRoot 'launcher-isolation.ps1'
. $isolationHelper
$testHomeMode = -not [string]::IsNullOrWhiteSpace($TestHome)
if ($testHomeMode) {
  $TestHome = [IO.Path]::GetFullPath($TestHome)
  $env:DSH_HOME = $TestHome
  $logDir = Join-Path $TestHome 'lanzador'
  $sha = [Security.Cryptography.SHA1]::Create()
  $launcherMutexName = 'Local\DSHWebLauncherTest-' + ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($TestHome.ToLowerInvariant()))) -replace '-', '').Substring(0, 12)
} else {
  $logDir = Join-Path $env:LOCALAPPDATA 'dsh-web-next'
  # El mismo mutex que usan dsh-tray.ps1 y /restart (contrato en dsh-tray-restart-contract.md).
  $launcherMutexName = 'Local\DSHWebLauncher-8f473d9a'
}
$log = Join-Path $logDir 'dsh.log'
$errLog = Join-Path $logDir 'dsh.err.log'
# Arranques medidos el 29/10 con este perfil: 11 s, ~39 s y 95 s hasta el token. Con 90 s el lanzador se rendía
# con DSH todavía arrancando; ahora espera mientras el proceso siga vivo, con este tope.
$waitSeconds = 300
# Pantalla de carga: la ventana se abre en el acto con cargando.html y la página lee en cargando-destino.js
# la etapa del arranque, el error o el aviso de que ya se abrió la ventana real.
$splashPage = Join-Path $PSScriptRoot 'cargando.html'
$splashDest = Join-Path $logDir 'cargando-destino.js'
$script:splashShown = $false
$script:splashStage = ''
# Modo pedido y registro del modo con que arrancó la instancia (para no abrir en silencio una instancia
# normal cuando se pidió acceso total, o al revés).
$requestedMode = if ($env:DSH_PERMISSION_MODE -eq 'danger-full-access') { 'acceso total' } else { 'normal' }
# Navegador interno por defecto (coherente con cordis.patch.yml: external: false).
# Para usar el navegador externo desde el lanzador, definir DSH_BROWSER_EXTERNAL=1 antes de ejecutarlo.
$modeRecord = Join-Path $logDir 'modo.json'
$bootLog = Join-Path $logDir 'arranques.jsonl'
$preloadResult = Join-Path $logDir 'arranque-precarga.json'

# Prueba determinista del mismo mutex de coordinación, sin inspeccionar procesos
# ni iniciar el backend. La usa verify-dsh-tray.ps1 con un nombre efímero.
if (-not [string]::IsNullOrWhiteSpace($CoordinationTestRoot)) {
  New-Item -ItemType Directory -Path $CoordinationTestRoot -Force | Out-Null
  $testMutex = New-Object System.Threading.Mutex($false, $CoordinationTestMutexName)
  $testAcquired = $false
  try { $testAcquired = $testMutex.WaitOne([TimeSpan]::FromSeconds(30)) }
  catch [System.Threading.AbandonedMutexException] { $testAcquired = $true }
  if (-not $testAcquired) { $testMutex.Dispose(); exit 2 }
  try {
    Add-Content -LiteralPath (Join-Path $CoordinationTestRoot 'launcher-entry.txt') -Value "ENTER $(Get-Date -Format o) PID=$PID"
    if ($CoordinationTestHoldSeconds -gt 0) { Start-Sleep -Seconds $CoordinationTestHoldSeconds }
  } finally {
    $testMutex.ReleaseMutex()
    $testMutex.Dispose()
  }
  Write-Output 'DSH_LAUNCHER_COORDINATION_OK'
  exit 0
}

# ¿Acepta conexiones el puerto? Unos milisegundos, sin listar procesos ni conexiones (eso tarda ~1 s y
# compite por CPU con el arranque).
function Test-PortOpen([int]$p, [int]$timeoutMs = 80) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $pending = $client.BeginConnect('127.0.0.1', $p, $null, $null)
    if (-not $pending.AsyncWaitHandle.WaitOne($timeoutMs)) { return $false }
    $client.EndConnect($pending)
    return $true
  } catch { return $false } finally { $client.Close() }
}

function Get-ProfileOf([string]$commandLine) {
  $m = [regex]::Match([string]$commandLine, '--profile(?:\s+|=)("([^"]*)"|(\S+))')
  if (-not $m.Success) { return $null }
  if ($m.Groups[2].Success) { return $m.Groups[2].Value.Trim() }
  return $m.Groups[3].Value.Trim()
}

# Todos los procesos DSH (cualquier perfil).
function Get-AnyDshProcess {
  @(Get-CimInstance Win32_Process -Filter "Name='node.exe' AND CommandLine LIKE '%bin.js%'" |
    Where-Object { $_.CommandLine -match $ProcessPattern })
}

# PID que escucha en ese puerto, o $null.
function Get-PortOwner([int]$p) {
  $conn = Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($conn) { return [int]$conn.OwningProcess }
  return $null
}

# Los procesos DSH de este perfil. En modo de prueba, solo el que escucha en el puerto pedido: otros agentes
# pueden tener instancias del mismo perfil con su propio home en otros puertos.
function Get-DshProcess {
  $procs = @(Get-AnyDshProcess | Where-Object { (Get-ProfileOf $_.CommandLine) -ieq $profileName })
  if ($testHomeMode) {
    $owner = Get-PortOwner $Port
    $procs = @($procs | Where-Object { $_.ProcessId -eq $owner })
  }
  return $procs
}

# Puerto en el que escucha alguno de esos procesos, o $null. Si uno escucha en el puerto pedido, ese.
function Get-ListeningPort($procs) {
  if (-not $procs) { return $null }
  $ids = @($procs | ForEach-Object { $_.ProcessId })
  $conns = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $ids -contains $_.OwningProcess } | Sort-Object LocalPort)
  if (-not $conns) { return $null }
  if ($conns | Where-Object { $_.LocalPort -eq $Port }) { return $Port }
  if ($testHomeMode) { return $null }
  return [int]$conns[0].LocalPort
}

# Token vigente del descriptor de acceso que publica el propio DSH al arrancar y renueva cada 90 s (también
# tras /restart o un arranque desde la bandeja, que no escriben en dsh.log). Solo vale el del proceso que
# escucha y sin vencer: tras un reinicio, el token de dsh.log ya no sirve y la cookie tampoco.
$accessDir = Join-Path $profileRoot '.dsh-local\dsh-agy-bridge\.state\access'
function Get-DescriptorToken([int]$p, [int[]]$pids, [string]$dir = $accessDir) {
  if (-not $pids -or -not (Test-Path -LiteralPath $dir)) { return $null }
  $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $best = $null
  foreach ($file in @(Get-ChildItem -LiteralPath $dir -Filter "access-$p-*.json" -File -ErrorAction SilentlyContinue)) {
    if ($file.Length -gt 16384) { continue }
    try { $d = Get-Content -LiteralPath $file.FullName -Raw -Encoding UTF8 | ConvertFrom-Json } catch { continue }
    if ($d.version -ne 1 -or [int]$d.port -ne $p -or $d.origin -ne "http://127.0.0.1:$p") { continue }
    if ($pids -notcontains [int]$d.pid -or [int64]$d.expiresAt -le $nowMs) { continue }
    if ("$($d.token)" -cnotmatch '^[A-Za-z0-9_-]{1,4096}$') { continue }
    if (-not $best -or [int64]$d.updatedAt -gt [int64]$best.updatedAt) { $best = $d }
  }
  if ($best) { return [string]$best.token }
  return $null
}

if (-not [string]::IsNullOrWhiteSpace($TokenTestAccessDir)) {
  $token = Get-DescriptorToken $Port $TokenTestPids $TokenTestAccessDir
  if ($token) { Write-Output "http://127.0.0.1:$Port/?token=$token" } else { Write-Output 'NO_DESCRIPTOR' }
  exit 0
}

# DSH web exige el token de arranque la primera vez; luego basta la cookie del navegador.
# Primero el descriptor vigente; si no hay (DSH viejo), la URL que quedó en el registro si lo arrancó este lanzador.
function Get-TokenUrl([int]$p, [int[]]$pids = @()) {
  if (-not $pids) { $pids = @(Get-DshProcess | ForEach-Object { [int]$_.ProcessId }) }
  $token = Get-DescriptorToken $p $pids
  if ($token) { return "http://127.0.0.1:$p/?token=$token" }
  $files = @($log, $errLog) | Where-Object { Test-Path $_ }
  if (-not $files) { return $null }
  $m = Select-String -Path $files -Pattern "https?://[^\s]*:$p/\?token=[^\s]+" -AllMatches -ErrorAction SilentlyContinue |
    Select-Object -Last 1
  if ($m) { return $m.Matches[-1].Value }
  return $null
}

function Show-Message([string]$msg, [string]$buttons = 'OK', [string]$icon = 'Error') {
  if ($testHomeMode) {
    Add-Content -LiteralPath (Join-Path $logDir 'mensajes.txt') -Value "[$buttons] $msg" -Encoding UTF8
    if ($buttons -eq 'YesNo') { if ($TestAnswer -eq 'yes') { return 'Yes' } else { return 'No' } }
    return 'OK'
  }
  Add-Type -AssemblyName PresentationFramework
  return [System.Windows.MessageBox]::Show($msg, 'CLDESH', $buttons, $icon)
}

# Ventana tipo aplicación (sin barra de pestañas). Chrome primero (guarda la cookie de DSH); Edge como alternativa.
function Open-AppWindow([string]$target) {
  if ($testHomeMode) { Add-Content -LiteralPath (Join-Path $logDir 'ventanas.txt') -Value $target -Encoding UTF8; return }
  $browsers = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  ) | Where-Object { Test-Path $_ }
  if ($browsers) {
    Start-Process -FilePath $browsers[0] -ArgumentList "--app=$target", '--window-size=1400,900'
  } else {
    Start-Process $target
  }
}

# Mediana de los últimos arranques listos de este perfil (segundos): la pantalla de carga dice cuánto suele tardar.
function Get-TypicalBootSeconds {
  try {
    $values = @(Get-Content -LiteralPath $bootLog -Tail 40 -Encoding UTF8 -ErrorAction Stop | ForEach-Object {
      try { $_.TrimStart([char]0xFEFF) | ConvertFrom-Json } catch { $null }
    } | Where-Object { $_ -and $_.resultado -eq 'listo' -and $_.segundosHastaListo -gt 0 -and $_.perfil -eq $profileName } |
      Select-Object -Last 5 | ForEach-Object { [double]$_.segundosHastaListo } | Sort-Object)
    if ($values.Count -lt 2) { return 0 }
    return [int][math]::Ceiling($values[[int][math]::Floor(($values.Count - 1) / 2)])
  } catch { return 0 }
}

# Lo elegido en Ajustes -> Aspecto (dsh-cldesh-ui/lib/aspecto.js), para que la pantalla de carga ya salga así.
function Get-DshLook([string]$key) {
  $dataHome = if ($testHomeMode) { $TestHome } else { Join-Path $logDir 'dsh-home' }
  try {
    $value = [string](Get-Content -LiteralPath (Join-Path $dataHome 'aspecto\aspecto.json') -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json).$key
    if ($value -cmatch '^[a-z]{1,20}$') { return $value }
  } catch { }
  return $null
}

# Abre la ventana con la pantalla de carga mientras CLDESH arranca. Se llama una sola vez.
function Show-Splash {
  if ($script:splashShown -or $NoWindow -or -not (Test-Path $splashPage)) { return }
  New-Item -ItemType Directory -Force $logDir | Out-Null
  Remove-Item $splashDest -ErrorAction SilentlyContinue
  $query = 'port=' + $Port + '&dest=' + [uri]::EscapeDataString(([uri]$splashDest).AbsoluteUri) + '&log=' + [uri]::EscapeDataString($errLog) +
    '&perfil=' + [uri]::EscapeDataString($profileName) + '&modo=' + [uri]::EscapeDataString($requestedMode)
  foreach ($pair in @(@('acento', 'accent'), @('carga', 'loader'))) {
    $value = Get-DshLook $pair[1]
    if ($value) { $query += '&' + $pair[0] + '=' + $value }
  }
  $typical = Get-TypicalBootSeconds
  if ($typical -gt 0) { $query += '&tipico=' + $typical }
  Open-AppWindow ((([uri]$splashPage).AbsoluteUri) + '?' + $query)
  $script:splashShown = $true
}

function Write-SplashFile([string]$text) {
  if (-not $script:splashShown) { return }
  try { Set-Content -LiteralPath $splashDest -Value $text -Encoding UTF8 } catch { }
}

# Etapa real del arranque para la pantalla de carga: proceso (node vivo) -> puerto (escucha, cargando
# complementos) -> token (listo, abriendo la ventana).
function Write-SplashStage([string]$stage) {
  if ($script:splashStage -eq $stage) { return }
  $script:splashStage = $stage
  Write-SplashFile ('window.__dshEtapa = ' + (ConvertTo-Json $stage) + ';')
}

# Últimas líneas útiles del registro de errores, sin tokens, para mostrar junto al error.
function Get-ErrorTail {
  if (-not (Test-Path -LiteralPath $errLog)) { return '' }
  try {
    $lines = @(Get-Content -LiteralPath $errLog -Tail 40 -Encoding UTF8 -ErrorAction Stop | Where-Object { $_.Trim() } | Select-Object -Last 8)
    $text = ($lines -join "`n") -replace '(?i)(token=)[A-Za-z0-9_-]+', '$1…'
    if ($text.Length -gt 1500) { $text = '…' + $text.Substring($text.Length - 1500) }
    return $text
  } catch { return '' }
}

# Le dice a la pantalla de carga qué falló (y le pasa el final del registro).
function Write-SplashError([string]$errorText) {
  Write-SplashFile ('window.__dshError = ' + (ConvertTo-Json $errorText) + '; window.__dshDetalle = ' + (ConvertTo-Json (Get-ErrorTail)) + ';')
}

# Le dice a la pantalla de carga que la ventana real ya se abrió: se cierra sola. No le pasa la dirección:
# navegar desde una página file:// pierde la cookie SameSite=Strict de DSH en la redirección de /?token= a /
# y DSH contestaba «authentication required» aunque el token fuera bueno.
function Write-SplashOpened {
  Write-SplashFile 'window.__dshAbierta = true;'
}

# Un error: en la pantalla de carga si está abierta; si no, en un cuadro de diálogo.
function Report-Failure([string]$msg) {
  if ($script:splashShown) { Write-SplashError $msg } else { Show-Message $msg | Out-Null }
}

function Wait-Listening([int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    $procs = Get-DshProcess
    if (-not $procs) { return $null }
    $p = Get-ListeningPort $procs
    if ($p) { return $p }
    Start-Sleep -Milliseconds 500
  }
  return $null
}

# Foto de la máquina para el registro de arranques: el mismo perfil tardó 11 s, 39 s y 95 s el 29/10.
# -Quick omite la CPU: esa consulta muestrea durante ~1 s y, al terminar, demoraba la apertura de la ventana.
function Get-MachineLoad([switch]$Quick) {
  $cpu = $null
  try {
    if (-not $Quick) { $cpu = [int](Get-CimInstance Win32_Processor -ErrorAction Stop | Measure-Object LoadPercentage -Average).Average }
    $freeMb = [int]((Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).FreePhysicalMemory / 1024)
  } catch { $cpu = $null; $freeMb = $null }
  return [ordered]@{ cpu = $cpu; memoriaLibreMb = $freeMb; nodeExe = @(Get-Process node -ErrorAction SilentlyContinue).Count }
}

# Una línea por arranque en frío en arranques.jsonl: cuánto tardó hasta el puerto y hasta el token, y con qué
# carga. Sirve para ver si un arranque lento se fue en cargar plugins (antes del puerto) o en otra cosa.
function Write-BootRecord([datetime]$started, $portAt, $readyAt, [string]$result, $loadAtStart) {
  try {
    $record = [ordered]@{
      inicio = $started.ToString('o')
      resultado = $result
      perfil = $profileName
      modo = $requestedMode
      segundosHastaPuerto = if ($portAt) { [math]::Round(($portAt - $started).TotalSeconds, 1) } else { $null }
      segundosHastaListo = if ($readyAt) { [math]::Round(($readyAt - $started).TotalSeconds, 1) } else { $null }
      precarga = if (Test-Path -LiteralPath $preloadResult) { Get-Content -LiteralPath $preloadResult -Raw -Encoding UTF8 | ConvertFrom-Json } else { $null }
      cargaAlInicio = $loadAtStart
      cargaAlTerminar = Get-MachineLoad -Quick
    }
    Add-Content -LiteralPath $bootLog -Value ($record | ConvertTo-Json -Compress -Depth 4) -Encoding UTF8
  } catch { }
}

# Con qué modo arrancó este lanzador la instancia. Solo vale mientras viva ese PID: /restart y la bandeja
# arrancan otro proceso (que hereda el modo, pero el registro ya no lo puede afirmar).
function Write-ModeRecord([int]$processId) {
  try {
    $value = [ordered]@{ pid = $processId; modo = $requestedMode; perfil = $profileName; puerto = $Port; desde = (Get-Date).ToString('o') }
    Set-Content -LiteralPath $modeRecord -Value ($value | ConvertTo-Json -Compress) -Encoding UTF8
  } catch { }
}
function Read-ModeRecord([int[]]$pids) {
  try {
    $value = (Get-Content -LiteralPath $modeRecord -Raw -Encoding UTF8 -ErrorAction Stop).TrimStart([char]0xFEFF) | ConvertFrom-Json
    if ($pids -contains [int]$value.pid -and $value.perfil -eq $profileName -and @('normal', 'acceso total') -contains $value.modo) { return $value }
  } catch { }
  return $null
}

# Precarga: recién encendido Windows, cada archivo que DSH abre por primera vez tarda ~10 ms y son ~2.600, de a uno.
# boot-preload.mjs los lee de a 16 (~1,7 ms cada uno) mientras DSH arranca. La lista la escribe el propio CLDESH
# (dsh-cldesh-ui/lib/boot-files.js); sin lista, el arranque es el de siempre.
function Start-BootPreload([string]$node) {
  Remove-Item -LiteralPath $preloadResult -ErrorAction SilentlyContinue
  $list = Join-Path $env:DSH_HOME 'arranque-archivos.txt'
  $script = Join-Path $PSScriptRoot 'boot-preload.mjs'
  if (-not ((Test-Path -LiteralPath $list) -and (Test-Path -LiteralPath $script))) { return }
  $previous = $env:UV_THREADPOOL_SIZE
  try {
    $env:UV_THREADPOOL_SIZE = '16'
    Start-Process -FilePath $node -ArgumentList "`"$script`"", "`"$list`"", "`"$preloadResult`"" -WindowStyle Hidden | Out-Null
  } catch { }
  finally { if ($null -eq $previous) { Remove-Item Env:\UV_THREADPOOL_SIZE -ErrorAction SilentlyContinue } else { $env:UV_THREADPOOL_SIZE = $previous } }
}

# La prioridad es una ayuda: si Windows no deja cambiarla, el arranque sigue igual.
function Set-DshPriority($process, [string]$level) {
  try { $process.PriorityClass = $level } catch { }
}

function Start-Dsh {
  if (-not $testHomeMode) {
    $Port = Find-DshFreePort $Port
    $env:DSH_HOME = Initialize-DshIsolatedHome $profileRoot $profileName $logDir
  }
  if (-not (Test-PortOpen $Port)) { Show-Splash }
  # Un perfil que trae su propio host (0.3.x, instalado en su node_modules) arranca con ese; si no, el global.
  $profileBin = Join-Path $profileRoot 'node_modules\@deepseek-ai\dsh\lib\bin.js'
  $dshArgs = @('--profile', $profileName, '--port', $Port, '--no-open')
  $direct = Test-Path -LiteralPath $profileBin
  if ($direct) {
    . (Join-Path $PSScriptRoot 'launcher-node.ps1')
    $dsh = Resolve-DshNode (Join-Path $env:LOCALAPPDATA 'dsh-web-next\runtime\node-v24.24.0-win-x64')
    if (-not $dsh) { Report-Failure 'DSH 0.3 requiere Node.js 24 desde 24.22.3 o Node.js 26.13.1 en adelante.'; exit 1 }
    # Los procesos hijos deben resolver el mismo Node que el host.
    $env:Path = (Split-Path -Parent $dsh) + ';' + $env:Path
    $dshArgs = @("`"$profileBin`"") + $dshArgs
    New-Item -ItemType Directory -Force $logDir | Out-Null
    Start-BootPreload $dsh
  } else {
    $dsh = (Get-Command dsh.cmd -ErrorAction SilentlyContinue).Source
    if (-not $dsh) {
      Report-Failure "No se encontró el comando 'dsh'. Instálalo con npm i -g @deepseek-ai/dsh y vuelve a abrir CLDESH."
      exit 1
    }
  }
  New-Item -ItemType Directory -Force $logDir | Out-Null
  Remove-Item $log, $errLog -ErrorAction SilentlyContinue
  # Carpeta de trabajo fija (la del perfil): si no, DSH heredaba la de quien lanzó el acceso directo y
  # /restart la conserva en cada reinicio.
  $child = Start-Process -FilePath $dsh `
    -ArgumentList $dshArgs `
    -WorkingDirectory $profileRoot `
    -RedirectStandardOutput $log -RedirectStandardError $errLog `
    -WindowStyle Hidden -PassThru
  # Recién encendido Windows, DSH compite con todos los programas de inicio: ahí tardaba 43-62 s y con la PC
  # tranquila, 7. Con 14 hilos de carga, esta prioridad bajó el arranque de 12,1 a 6,1 s. Solo dura el arranque.
  if ($direct) { Set-DshPriority $child 'AboveNormal' }
  $started = Get-Date
  Write-SplashStage 'proceso'
  # Con node directo el proceso es el de DSH: se sigue por su PID y el puerto con una conexión de prueba,
  # sin listar procesos ni conexiones en cada vuelta (eso costaba ~1 s de CPU cada medio segundo).
  if ($direct) { Write-ModeRecord $child.Id }
  $loadAtStart = $null
  $deadline = $started.AddSeconds($waitSeconds)
  $portAt = $null
  while ($true) {
    if ($direct) {
      $alive = -not $child.HasExited
      $pids = if ($alive) { @($child.Id) } else { @() }
      $portOpen = $alive -and (Test-PortOpen $Port)
    } else {
      $procs = @(Get-DshProcess)
      $pids = @($procs | ForEach-Object { [int]$_.ProcessId })
      $alive = [bool]$pids
      $portOpen = $procs -and (Get-ListeningPort $procs)
    }
    # dsh.cmd tarda un momento en lanzar node; pasado ese margen, sin proceso es que DSH se cerró.
    if (-not $alive -and ($direct -or ((Get-Date) - $started).TotalSeconds -gt 15)) {
      Write-BootRecord $started $portAt $null 'se cerró' $loadAtStart
      Report-Failure "CLDESH se cerró mientras arrancaba. El final del registro está abajo; el registro completo: $errLog"
      exit 1
    }
    if (-not $portAt -and $portOpen) { $portAt = Get-Date; Write-SplashStage 'puerto' }
    # Antes de que el puerto escuche no puede haber dirección: buscarla costaba ~8 ms de CPU en cada vuelta.
    if ($portOpen -and (Get-TokenUrl $Port $pids)) { break }
    if ((Get-Date) -gt $deadline) {
      if ($direct) { Set-DshPriority $child 'Normal' }
      Write-BootRecord $started $portAt $null 'tope' $loadAtStart
      Report-Failure "CLDESH no terminó de arrancar en $waitSeconds s y sigue abierto en segundo plano. Revisa el registro: $errLog"
      exit 1
    }
    if ($null -eq $loadAtStart) { $loadAtStart = Get-MachineLoad -Quick }
    Start-Sleep -Milliseconds 100
  }
  Write-SplashStage 'token'
  if ($direct) { Set-DshPriority $child 'Normal' }
  if (-not $direct) { Write-ModeRecord ([int]$pids[0]) }
  Write-BootRecord $started $portAt (Get-Date) 'listo' $loadAtStart
  $script:startedPids = @($pids)
  return $Port
}

# Cierra esos procesos con sus descendientes, hojas primero, y espera la muerte real (no solo el puerto).
# El host tiene decenas de hijos (shells PTY, OpenConsole, opencode serve, MCP en python): matar solo el
# raíz los dejaba huérfanos vivos sobre el mismo DSH_HOME, con handles y listeners abiertos.
function Get-DescendantProcessId($rootId) {
  $all = @()
  try { $all = @(Get-CimInstance Win32_Process -ErrorAction Stop) } catch { return @() }
  $byParent = @{}
  foreach ($p in $all) {
    $key = [int]$p.ParentProcessId
    if (-not $byParent.ContainsKey($key)) { $byParent[$key] = New-Object System.Collections.ArrayList }
    [void]$byParent[$key].Add([int]$p.ProcessId)
  }
  $out = New-Object System.Collections.ArrayList
  $queue = New-Object System.Collections.Queue
  $queue.Enqueue([int]$rootId)
  while ($queue.Count -gt 0) {
    $current = [int]$queue.Dequeue()
    if ($byParent.ContainsKey($current)) {
      foreach ($child in $byParent[$current]) { [void]$out.Add($child); $queue.Enqueue($child) }
    }
  }
  return @($out)
}

function Stop-DshAndWait($procs) {
  foreach ($proc in $procs) {
    $rootId = [int]$proc.ProcessId
    $children = @(Get-DescendantProcessId $rootId)
    [array]::Reverse($children)
    foreach ($childId in $children) { Stop-Process -Id $childId -Force -ErrorAction SilentlyContinue }
    Stop-Process -Id $rootId -Force -ErrorAction SilentlyContinue
  }
  # La muerte real: el PID tiene que desaparecer, no basta con que el puerto quede libre.
  $ids = @($procs | ForEach-Object { [int]$_.ProcessId })
  $until = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $until) {
    $alive = @($ids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
    if ($alive.Count -eq 0 -and -not (Test-PortOpen $Port)) { break }
    Start-Sleep -Milliseconds 200
  }
  Start-Sleep -Milliseconds 300
}

New-Item -ItemType Directory -Force $logDir | Out-Null
$launcherMutex = New-Object System.Threading.Mutex($false, $launcherMutexName)
$launcherAcquired = $false
try { $launcherAcquired = $launcherMutex.WaitOne([TimeSpan]::FromSeconds($waitSeconds + 15)) }
catch [System.Threading.AbandonedMutexException] { $launcherAcquired = $true }
if (-not $launcherAcquired) {
  Report-Failure 'Otro lanzador de CLDESH sigue abriendo o reiniciando la app. Espera un momento y vuelve a abrir.'
  $launcherMutex.Dispose()
  exit 1
}
$startedNow = $false
try {
  # Un Node sin puerto puede ser este perfil arrancando (o escuchando en otro puerto).
  $procs = if ((Test-PortOpen $Port) -or (Get-Process -Name node -ErrorAction SilentlyContinue)) { Get-DshProcess }
  $activePort = Get-ListeningPort $procs
  # Todavía no responde (arrancando, o hay que arrancarlo): la ventana se abre ya, con la pantalla de carga.
  if (-not $activePort -and $procs) { Show-Splash }
  if (-not $activePort -and $procs) {
    # Hay uno de este perfil, pero todavía sin puerto: casi siempre está arrancando.
    Write-SplashStage 'proceso'
    $activePort = Wait-Listening $waitSeconds
    $procs = Get-DshProcess
    if (-not $activePort -and $procs) {
      $ids = ($procs | ForEach-Object { $_.ProcessId }) -join ', '
      $answer = Show-Message "Hay un CLDESH abierto (PID $ids) que no responde tras $waitSeconds s.`n`n¿Cerrarlo y abrir CLDESH de nuevo? Si estaba respondiendo en un chat, esa respuesta se corta." 'YesNo' 'Warning'
      if ("$answer" -ne 'Yes') {
        Report-Failure 'Elegiste no cerrar el CLDESH que no responde. Puedes cerrarlo desde la bandeja (Cerrar CLDESH…) y volver a abrir.'
        exit 1
      }
      Stop-DshAndWait $procs
    }
  }
  if (-not $activePort) {
    $activePort = Start-Dsh
    $startedNow = $true
  }
  # Ya estaba abierto: si se pidió otro modo (normal / acceso total) y se sabe con cuál arrancó, preguntar.
  if (-not $startedNow) {
    $running = @(Get-DshProcess)
    $record = Read-ModeRecord @($running | ForEach-Object { [int]$_.ProcessId })
    if ($record -and $record.modo -ne $requestedMode) {
      $answer = Show-Message "CLDESH ya está abierto en modo $($record.modo) y lo abriste con el acceso directo de modo $requestedMode.`n`nSí: reiniciarlo en modo $requestedMode (si estaba respondiendo en un chat, esa respuesta se corta).`nNo: abrir el que ya está, en modo $($record.modo)." 'YesNo' 'Question'
      if ("$answer" -eq 'Yes') {
        Show-Splash
        Stop-DshAndWait $running
        $activePort = Start-Dsh
      }
    }
  }
} finally {
  $launcherMutex.ReleaseMutex()
  $launcherMutex.Dispose()
}

# Un token viejo no estorba: con cookie válida DSH redirige a "/".
$url = if ($script:startedPids) { Get-TokenUrl $activePort $script:startedPids } else { Get-TokenUrl $activePort }
if (-not $url) { $url = "http://127.0.0.1:$activePort/" }

if ($NoWindow) { Write-Output $url; exit 0 }

# La ventana real siempre la abre el lanzador (así la cookie de DSH viaja); la pantalla de carga se cierra sola.
Open-AppWindow $url
if ($script:splashShown) { Write-SplashOpened }
