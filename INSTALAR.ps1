#Requires -Version 5.1
<#
.SYNOPSIS
  Instala el perfil multiagente de CLDESH con su motor 0.2.x, paquetes locales, iconos, motores Office y Cline CLI.
.DESCRIPTION
  En un clon de GitHub instala en el sitio (package.json junto a este script, sin copiarse);
  desde el ZIP copia la carpeta `web` a %USERPROFILE%\.dsh\profiles\web (respaldando el perfil anterior si existía),
  ajusta las rutas del usuario, instala el host DSH y los paquetes locales DENTRO del perfil con pnpm
  (pnpm-lock.yaml, nodeLinker: hoisted; no usa ni cambia un DSH global), descarga e instala los motores
  Office (WordCraft, GridCraft, DeckCraft) y Cline CLI verificados por SHA-256, crea los accesos directos
  del Escritorio con icono y verifica la composición del perfil.
  Deja un registro completo en %TEMP%\cldesh-instalar-<fecha>.log.
.PARAMETER SinPausa
  No espera Enter al terminar ni al fallar (para corridas automáticas). Sin este interruptor, la ventana
  solo espera cuando se abrió con «Ejecutar con PowerShell» desde el Explorador.
#>
[CmdletBinding()]
param(
  [switch]$SinOffice,
  [switch]$SinCline,
  [switch]$SinAccesoDirecto,
  [switch]$SinPausa
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$script:registro = Join-Path $env:TEMP ('cldesh-instalar-{0}.log' -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
$script:transcribiendo = $false
try {
  Start-Transcript -LiteralPath $script:registro -Force | Out-Null
  $script:transcribiendo = $true
} catch {
  $script:registro = $null
}

function Debe-Pausar {
  if ($SinPausa) { return $false }
  try { if ([Console]::IsInputRedirected) { return $false } } catch { return $false }
  # «Ejecutar con PowerShell» abre una consola propia cuyo padre es el Explorador: al salir se cierra
  # y la persona no alcanza a leer el resultado. Desde una consola abierta no hace falta esperar.
  try {
    $yo = Get-CimInstance Win32_Process -Filter "ProcessId=$PID" -ErrorAction Stop
    $padre = Get-CimInstance Win32_Process -Filter "ProcessId=$($yo.ParentProcessId)" -ErrorAction Stop
    return ($padre -and $padre.Name -ieq 'explorer.exe')
  } catch {
    return $false
  }
}

function Terminar([int]$codigo) {
  if ($script:registro) { Write-Host "`nRegistro de la instalación: $($script:registro)" }
  if ($script:transcribiendo) {
    try { Stop-Transcript | Out-Null } catch { }
    $script:transcribiendo = $false
  }
  if (Debe-Pausar) { [void](Read-Host 'Presiona Enter para cerrar') }
  exit $codigo
}

function Paso($n, $texto) { Write-Host "`n[$n/8] $texto" -ForegroundColor Cyan }
function Ok($texto)       { Write-Host "  OK: $texto" -ForegroundColor Green }
function Aviso($texto)    { Write-Host "  AVISO: $texto" -ForegroundColor Yellow }
function Fallo($texto)    { Write-Host "`nERROR: $texto" -ForegroundColor Red; Terminar 1 }

trap {
  Write-Host "`nERROR inesperado: $($_.Exception.Message)" -ForegroundColor Red
  Terminar 1
}

function Probar-Python([string]$comando, [string[]]$previos) {
  $antes = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $salida = & $comando @previos -c 'import sys; print(sys.executable)' 2>$null
    if ($LASTEXITCODE -eq 0 -and $salida) {
      $exe = ([string]($salida | Select-Object -Last 1)).Trim()
      if ($exe -and (Test-Path -LiteralPath $exe)) { return $exe }
    }
  } catch {
  } finally {
    $ErrorActionPreference = $antes
  }
  return $null
}

function Buscar-Python {
  # El alias de Microsoft Store (WindowsApps\python.exe) no es un Python: abre la tienda.
  $candidatos = @(Get-Command python, python3 -CommandType Application -All -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -and $_.Source -notmatch '\\WindowsApps\\' })
  foreach ($c in $candidatos) {
    $exe = Probar-Python $c.Source @()
    if ($exe) { return $exe }
  }
  if (Get-Command py -CommandType Application -ErrorAction SilentlyContinue) {
    $exe = Probar-Python 'py' @('-3')
    if ($exe) { return $exe }
  }
  return $null
}

function Buscar-CldeshSobreWeb {
  # Un node cuyo comando lleva `--profile web` (no `web-next`) es CLDESH usando el perfil que se va a mover.
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop |
    Where-Object { $_.CommandLine -and $_.CommandLine -match '--profile(?:\s+|=)["'']?web["'']?(?=\s|$)' }
}

# Modo en-sitio: clon de GitHub (el perfil ya es esta carpeta). Modo ZIP: carpeta `web` hermana.
$enSitio = Test-Path (Join-Path $PSScriptRoot 'package.json')
if ($enSitio) {
  $origen = $PSScriptRoot
} else {
  $origen = Join-Path $PSScriptRoot 'web'
  if (-not (Test-Path (Join-Path $origen 'package.json'))) {
    Fallo "No se encontró ni un clon del repo junto a INSTALAR.ps1 (package.json en esta carpeta) ni la carpeta 'web' del ZIP. Clona el repo en %USERPROFILE%\.dsh\profiles\web o descomprime el ZIP completo antes de ejecutar."
  }
}

Paso 1 'Verificando Node.js, pnpm y Python...'
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) { Fallo 'Node.js no está instalado. Instala Node.js 22 o superior desde https://nodejs.org y vuelve a ejecutar.' }
$nodeVer = (& node -p "process.versions.node.split('.')[0]") 2>$null
if ([int]$nodeVer -lt 22) { Fallo "Se requiere Node.js 22 o superior (encontrado: $(& node -v))." }
Ok "Node $(& node -v)"

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Write-Host '  Instalando pnpm globalmente...'
  & npm install -g pnpm | Out-Host
  if ($LASTEXITCODE -ne 0) { Fallo 'No se pudo instalar pnpm con npm install -g pnpm.' }
}
Ok "pnpm $(& pnpm -v)"

$pythonPath = Buscar-Python
if ($pythonPath) {
  Ok "Python para el MCP de contraste: $pythonPath"
} else {
  $pythonPath = 'python'
  Aviso 'No se encontró Python 3 (el alias de Microsoft Store no cuenta). El MCP de contraste de Antislop no va a funcionar hasta que instales Python 3 desde https://www.python.org y vuelvas a ejecutar INSTALAR.ps1.'
}

Paso 2 'Verificando el host que fija el paquete...'
# El host se instala junto al perfil en el paso 5; no se cambia el DSH global de la persona.
$lockFile = Join-Path $origen 'pnpm-lock.yaml'
if (-not (Test-Path -LiteralPath $lockFile)) {
  Fallo "Falta $lockFile. Descomprime de nuevo el ZIP completo."
}
$lockTexto = [System.IO.File]::ReadAllText($lockFile)
$hostLock = [regex]::Match($lockTexto, '(?m)^\s+''?@deepseek-ai/dsh''?:\s*\r?\n\s+specifier:\s*''?[^''\s]+''?\s*\r?\n\s+version:\s*''?(0\.2\.[0-9A-Za-z.-]+)')
if (-not $hostLock.Success) {
  Fallo 'El pnpm-lock.yaml del paquete no fija @deepseek-ai/dsh 0.2.x. Este paquete no es el de CLDESH 0.2: vuelve a descargarlo.'
}
Ok "pnpm-lock.yaml fija @deepseek-ai/dsh $($hostLock.Groups[1].Value); se instalará dentro del perfil en el paso 5"

if ($enSitio) { Paso 3 'Instalando en el sitio (clon de GitHub)...' } else { Paso 3 'Copiando el perfil a %USERPROFILE%\.dsh\profiles\web...' }
$dshHome     = Join-Path $env:USERPROFILE '.dsh'
$profilesDir = Join-Path $dshHome 'profiles'
$destino     = Join-Path $profilesDir 'web'
if ($enSitio) { $destino = $origen }
$perfilNombre = Split-Path -Leaf $destino
if ($enSitio -and $perfilNombre -ne 'web') { Aviso "Esta carpeta se llama '$perfilNombre': NO soportado. Las rutas saneadas del perfil y varios scripts esperan el perfil 'web': mueve el clon a %USERPROFILE%\.dsh\profiles\web y vuelve a ejecutar. El Paso 8 validará con --profile $perfilNombre, pero el arranque normal puede fallar fuera de 'web'." }
New-Item -ItemType Directory -Force -Path $profilesDir | Out-Null

if ($enSitio) {
  try {
    $abiertosEnSitio = @(Buscar-CldeshSobreWeb)
    if ($abiertosEnSitio.Count -gt 0) {
      $pids = ($abiertosEnSitio | ForEach-Object { $_.ProcessId }) -join ', '
      Fallo "CLDESH está abierto con el perfil 'web' (proceso node con PID $pids). Ciérralo y vuelve a ejecutar INSTALAR.ps1. No se escribió ni se instaló nada."
    }
  } catch {
    Aviso "No se pudo comprobar si CLDESH está abierto ($($_.Exception.Message)). Si lo está, ciérralo antes de seguir."
  }
}

if (-not $enSitio -and (Test-Path $destino)) {
  $abiertos = $null
  try {
    $abiertos = @(Buscar-CldeshSobreWeb)
  } catch {
    Aviso "No se pudo comprobar si CLDESH está abierto ($($_.Exception.Message)). Si lo está, ciérralo antes de seguir."
  }
  if ($abiertos -and $abiertos.Count -gt 0) {
    $pids = ($abiertos | ForEach-Object { $_.ProcessId }) -join ', '
    Fallo "CLDESH está abierto con el perfil 'web' (proceso node con PID $pids). Ciérralo y vuelve a ejecutar INSTALAR.ps1. No se movió ni se copió nada."
  }
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $backup = "$destino.respaldo-$stamp"
  Aviso "Ya existía un perfil 'web'. Se mueve a: $backup"
  Move-Item -LiteralPath $destino -Destination $backup
}

if ($enSitio) {
  Ok "Perfil en su sitio: $destino (sin copia)"
} else {
  Copy-Item -LiteralPath $origen -Destination $destino -Recurse -Force
  Ok "Copiado en $destino"
}

Paso 4 'Ajustando rutas del perfil para este usuario...'
$homeWin           = $env:USERPROFILE.TrimEnd('\', '/')
$homeFwd           = $homeWin -replace '\\', '/'
$homeBackslashJson = $homeWin -replace '\\', '\\\\'
$pythonYaml        = $pythonPath -replace "'", "''"

$extensionesTexto = @('.yml', '.yaml', '.json', '.md', '.mjs', '.js', '.cjs', '.ps1', '.txt', '.patch', '.gitignore', '.py', '.html', '.css', '.svg', '.jsonc', '.toml')
# En modo en-sitio este propio script y los documentos de la raíz mencionan los placeholders:
# no se reescriben a sí mismos. Tampoco se tocan `.git`, `node_modules/` ni `patches/`
# (reescribir un `.patch` rompería el hash SHA-256 que pnpm verifica contra el lockfile).
$archivosTexto = Get-ChildItem -LiteralPath $destino -Recurse -File -Force | Where-Object { ($_.Extension -in $extensionesTexto -or $_.Name -eq '.gitignore') -and $_.Extension -ne '.patch' -and $_.FullName -notlike "$destino\.git\*" -and $_.FullName -notlike "$destino\node_modules\*" -and $_.FullName -notlike "$destino\patches\*" -and -not ($_.DirectoryName -eq $destino -and $_.Name -in @('INSTALAR.ps1', 'README.md', 'LEEME.txt')) }
foreach ($f in $archivosTexto) {
  $raw = [System.IO.File]::ReadAllText($f.FullName)
  if (
    $raw.Contains('{{USERPROFILE}}') -or
    $raw.Contains('{{USERPROFILE_FWD}}') -or
    $raw.Contains('{{USERPROFILE_JSON}}') -or
    $raw.Contains('{{PYTHON_CMD}}')
  ) {
    $nuevo = $raw.
      Replace('{{USERPROFILE_JSON}}', $homeBackslashJson).
      Replace('{{USERPROFILE_FWD}}', $homeFwd).
      Replace('{{USERPROFILE}}', $homeWin).
      Replace('{{PYTHON_CMD}}', $pythonYaml)
    $sourceBytes = [System.IO.File]::ReadAllBytes($f.FullName)
    $hasBom = $sourceBytes.Length -ge 3 -and $sourceBytes[0] -eq 0xEF -and $sourceBytes[1] -eq 0xBB -and $sourceBytes[2] -eq 0xBF
    [System.IO.File]::WriteAllText($f.FullName, $nuevo, (New-Object System.Text.UTF8Encoding($hasBom)))
  }
}
Ok 'Rutas actualizadas'

Paso 5 'Enlazando paquetes locales con pnpm...'
Push-Location $destino
try {
  & pnpm install --frozen-lockfile | Out-Host
  if ($LASTEXITCODE -ne 0) { Fallo 'pnpm install falló dentro del perfil.' }
} finally {
  Pop-Location
}
Ok 'Paquetes locales enlazados'

Paso 6 'Instalando motores Office (WordCraft, GridCraft, DeckCraft) y Cline CLI...'
if (-not $SinOffice) {
  $craftScript = Join-Path $destino 'scripts\install-craft.ps1'
  $craftListo  = Join-Path $destino '.dsh-local\vendor\craft\installed.json'
  $craftReintento = "powershell -ExecutionPolicy Bypass -File `"$craftScript`""
  if (Test-Path $craftScript) {
    try {
      $global:LASTEXITCODE = 0
      & $craftScript
      if ($LASTEXITCODE -ne 0) {
        Aviso "El instalador de los motores Office terminó con código $LASTEXITCODE. Para reintentar: $craftReintento"
      } elseif (-not (Test-Path -LiteralPath $craftListo)) {
        Aviso "Los motores Office no quedaron instalados (falta $craftListo). Para reintentar: $craftReintento"
      } else {
        Ok 'Motores Office instalados en .dsh-local\vendor\craft'
      }
    } catch {
      Aviso "No se pudieron descargar los motores Office ahora ($($_.Exception.Message)). Para reintentar: $craftReintento"
    }
  } else {
    Aviso "Falta ${craftScript}: los motores Office no se instalaron."
  }
} else {
  Aviso 'Omitida la descarga de motores Office (-SinOffice).'
}

if (-not $SinCline) {
  $clineScript = Join-Path $destino 'scripts\install-cline.ps1'
  $clineListo  = Join-Path $destino '.dsh-local\vendor\cline\installed.json'
  $clineReintento = "powershell -ExecutionPolicy Bypass -File `"$clineScript`""
  if (Test-Path $clineScript) {
    try {
      $global:LASTEXITCODE = 0
      & $clineScript
      if ($LASTEXITCODE -ne 0) {
        Aviso "El instalador de Cline CLI terminó con código $LASTEXITCODE. Para reintentar: $clineReintento"
      } elseif (-not (Test-Path -LiteralPath $clineListo)) {
        Aviso "Cline CLI no quedó instalado (falta $clineListo). Para reintentar: $clineReintento"
      } else {
        Ok 'Cline CLI instalado en .dsh-local\vendor\cline'
      }
    } catch {
      Aviso "No se pudo descargar Cline CLI ahora ($($_.Exception.Message)). Para reintentar: $clineReintento"
    }
  } else {
    Aviso "Falta ${clineScript}: Cline CLI no se instaló."
  }
} else {
  Aviso 'Omitida la descarga de Cline CLI (-SinCline).'
}

Paso 7 'Creando accesos directos en el Escritorio...'
if (-not $SinAccesoDirecto) {
  $shortcutScript = Join-Path $destino 'scripts\install-desktop-shortcut.ps1'
  if (Test-Path $shortcutScript) {
    try {
      # Sin mirar `$LASTEXITCODE` un `exit 1` del hijo pasaba inadvertido: el acceso directo es la forma de
      # arrancar que este mismo instalador anuncia, así que un fallo acá es un fallo de la instalación.
      & $shortcutScript
      if ($LASTEXITCODE -ne 0) { throw "el acceso directo normal salió con código $LASTEXITCODE" }
      & $shortcutScript -FullAccess
      if ($LASTEXITCODE -ne 0) { throw "el acceso directo de acceso total salió con código $LASTEXITCODE" }
      Ok 'Accesos directos creados en el Escritorio (CLDESH.lnk y CLDESH (acceso total).lnk)'
    } catch {
      Fallo "No se pudieron crear los accesos directos ($($_.Exception.Message))."
    }
  } else {
    Fallo "Falta el script de accesos directos ($shortcutScript): no se pudieron crear."
  }
} else {
  Aviso 'Omitida la creación de accesos directos (-SinAccesoDirecto).'
}

Paso 8 'Verificando composición y herramientas del perfil...'
Push-Location $destino
try {
  $localHost = Join-Path $destino 'node_modules\@deepseek-ai\dsh\lib\bin.js'
  if (-not (Test-Path -LiteralPath $localHost)) { Fallo 'No se instaló el host local del perfil.' }
  $antes = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $dump = & node $localHost --profile $perfilNombre --dump-config 2>&1
    $dumpCodigo = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $antes
  }
  if ($dumpCodigo -ne 0) {
    Write-Host ($dump | Out-String)
    Fallo 'El host local --dump-config devolvió error.'
  }
  & node scripts/verify-profile.mjs | Out-Host
  if ($LASTEXITCODE -ne 0) { Fallo 'verify-profile.mjs devolvió error.' }
} finally {
  Pop-Location
}
Ok "El perfil $perfilNombre de CLDESH carga y verifica sin errores con el host del perfil"

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host '  INSTALACIÓN DE CLDESH COMPLETA' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host @"

Cómo arrancarlo:
  - Desde el acceso directo 'CLDESH' o 'CLDESH (acceso total)' en tu Escritorio, o
  - Ejecutando en PowerShell:
      cd "$destino"
      .\Start-MultiAgent.ps1

Configuración de cuentas y proveedores:
  1. Abre Ajustes -> Modelos dentro de CLDESH para conectar tus cuentas o API keys.
  2. Si tienes suscripción de Claude Code: instala `@anthropic-ai/claude-code` y ejecuta `claude login`.
  3. Si tienes suscripción de ChatGPT/Codex: instala `@openai/codex` y ejecuta `codex login`.
  4. Lee "$destino\GUIA-MULTIAGENTE.md" y "$destino\AGENTS.md" para ver todas las rutas, comandos y reglas.
"@
Terminar 0
