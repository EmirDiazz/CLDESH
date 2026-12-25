# Crea (o actualiza) el acceso directo «CLDESH» en el escritorio: abre la bandeja (dsh-tray.ps1), que abre
# el lanzador (launch-dsh.ps1).
# -FullAccess crea otro, «CLDESH (acceso total)», que arranca con DSH_PERMISSION_MODE=danger-full-access:
# el perfil lo lee en las filas sandbox-policy (sin sandbox) y approval (policy: never, sin pedir
# aprobación). La variable se hereda por bandeja -> lanzador -> node, y /restart la conserva.
# Si CLDESH ya está abierto en el otro modo, el lanzador pregunta si reiniciarlo en el modo pedido (cuando
# sabe con qué modo arrancó); si no lo sabe, abre el que está. Para volver al modo normal: cerrar CLDESH
# desde la bandeja y abrir «CLDESH».
# El ícono es el logo de CLDESH (centro y cuatro pétalos) en blanco sobre el verde de la app. La geometría
# es la de .dsh-local/dsh-cldesh-ui/lib/look.js. Si la persona eligió otro en Ajustes -> Aspecto, se usa ese.
param(
  [string]$DesktopPath = [Environment]::GetFolderPath('Desktop'),
  [switch]$FullAccess,
  # Solo para pruebas: dónde queda la copia del ícono, los respaldos y qué ícono elegido usar.
  [string]$PublicIconDir,
  [string]$BackupDir = (Join-Path $env:LOCALAPPDATA 'dsh-web-next\shortcut-backups'),
  [string]$ChosenIcon = (Join-Path $env:LOCALAPPDATA 'dsh-web-next\dsh-home\aspecto\icono.ico')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$profileName = Split-Path -Leaf $root
$launcher = Join-Path $PSScriptRoot 'dsh-tray.ps1'
$iconDir = Join-Path $root '.dsh-local\assets'
$icon = Join-Path $iconDir 'dsh.ico'
$iconSizes = @(16, 24, 32, 48, 64, 128, 256)

# El Explorador pide el ícono a 16, 32 y 48 px. Con un ICO de una sola imagen de 256 px la lectura falla
# en esos tamaños y el Escritorio dibuja la hoja genérica: por eso se comprueba que el directorio de
# imágenes traiga todas las resoluciones antes de dar el ícono por bueno.
function Test-MarkerIcon([string]$Path) {
  try {
    $bytes = [IO.File]::ReadAllBytes($Path)
    if ($bytes.Length -lt 22 -or $bytes[0] -ne 0 -or $bytes[1] -ne 0 -or $bytes[2] -ne 1 -or $bytes[3] -ne 0) { return $false }
    $count = [BitConverter]::ToUInt16($bytes, 4)
    if ($bytes.Length -lt 6 + 16 * $count) { return $false }
    $have = @()
    for ($i = 0; $i -lt $count; $i++) {
      $wide = [int]$bytes[6 + 16 * $i]
      if ($wide -eq 0) { $wide = 256 }
      $have += $wide
    }
    foreach ($size in $iconSizes) { if ($have -notcontains $size) { return $false } }
    return $true
  } catch { return $false }
}

# El logo, dibujado a cada resolución (no se deja el escalado al shell).
function New-MarkerBitmap([int]$Size) {
  Add-Type -AssemblyName System.Drawing
  $scale = $Size / 256.0
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bmp)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $diameter = [Math]::Max(4.0, 112 * $scale)
  $square = New-Object System.Drawing.Drawing2D.GraphicsPath
  $square.AddArc(0, 0, $diameter, $diameter, 180, 90)
  $square.AddArc($Size - $diameter, 0, $diameter, $diameter, 270, 90)
  $square.AddArc($Size - $diameter, $Size - $diameter, $diameter, $diameter, 0, 90)
  $square.AddArc(0, $Size - $diameter, $diameter, $diameter, 90, 90)
  $square.CloseFigure()
  $fill = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 31, 107, 66))
  $graphics.FillPath($fill, $square)

  # Las medidas son las de `mark` en dsh-cldesh-ui/lib/look.js, desde el centro de un cuadrado de 32.
  $unit = $Size / 32.0
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $edge = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), ([float](0.8 * $unit))
  $edge.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.TranslateTransform([float]($Size / 2.0), [float]($Size / 2.0))
  foreach ($turn in 0..3) {
    $petal = New-Object System.Drawing.Drawing2D.GraphicsPath
    $petal.AddBezier([float](4.4 * $unit), [float]0, [float](16 * $unit), [float](9.6 * $unit), [float](16 * $unit), [float](-9.6 * $unit), [float](4.4 * $unit), [float]0)
    $petal.CloseFigure()
    $graphics.FillPath($white, $petal)
    $graphics.DrawPath($edge, $petal)
    $petal.Dispose()
    $graphics.RotateTransform(90)
  }
  $core = 3 * $unit
  $graphics.FillEllipse($white, [float](-$core), [float](-$core), [float](2 * $core), [float](2 * $core))
  $graphics.Dispose()
  $edge.Dispose()
  $white.Dispose()
  $fill.Dispose()
  $square.Dispose()
  return $bmp
}

# Imagen DIB dentro del ICO (BITMAPINFOHEADER + píxeles BGRA de abajo arriba + máscara AND). Los tamaños
# chicos van así y no en PNG: System.Drawing y el Explorador leen un PNG interno sin frame a mano y el
# resultado es un ícono en blanco o ruido.
function ConvertTo-IconDib([System.Drawing.Bitmap]$Bitmap) {
  $size = $Bitmap.Width
  $rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $locked = $Bitmap.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  try {
    $stride = $locked.Stride
    $pixels = New-Object byte[] ($stride * $size)
    [Runtime.InteropServices.Marshal]::Copy($locked.Scan0, $pixels, 0, $pixels.Length)
  } finally { $Bitmap.UnlockBits($locked) }
  $maskStride = [int]([Math]::Floor(($size + 31) / 32) * 4)
  $mask = New-Object byte[] ($maskStride * $size)
  $stream = New-Object System.IO.MemoryStream
  $writer = New-Object System.IO.BinaryWriter $stream
  try {
    $writer.Write([uint32]40)
    $writer.Write([int32]$size)
    $writer.Write([int32]($size * 2))
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]0)
    $writer.Write([uint32]($pixels.Length))
    $writer.Write([int32]0)
    $writer.Write([int32]0)
    $writer.Write([uint32]0)
    $writer.Write([uint32]0)
    for ($y = $size - 1; $y -ge 0; $y--) { $writer.Write($pixels, $y * $stride, $size * 4) }
    $writer.Write($mask)
    $writer.Flush()
  } finally { $writer.Close() }
  return ,$stream.ToArray()
}

function New-MarkerIcon([string]$Path, [int[]]$Sizes) {
  $images = @()
  foreach ($size in $Sizes) {
    $bmp = New-MarkerBitmap $size
    try {
      if ($size -le 128) {
        $images += [pscustomobject]@{ Size = $size; Bytes = [byte[]](ConvertTo-IconDib $bmp) }
      } else {
        $stream = New-Object System.IO.MemoryStream
        try {
          $bmp.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
          $images += [pscustomobject]@{ Size = $size; Bytes = [byte[]]$stream.ToArray() }
        } finally { $stream.Dispose() }
      }
    } finally { $bmp.Dispose() }
  }
  $file = [IO.File]::Create($Path)
  $writer = New-Object System.IO.BinaryWriter $file
  try {
    $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$images.Count)
    $offset = 6 + 16 * $images.Count
    foreach ($image in $images) {
      $dimension = if ($image.Size -ge 256) { 0 } else { $image.Size }
      $writer.Write([byte]$dimension); $writer.Write([byte]$dimension); $writer.Write([byte]0); $writer.Write([byte]0)
      $writer.Write([uint16]1); $writer.Write([uint16]32)
      $writer.Write([uint32]$image.Bytes.Length); $writer.Write([uint32]$offset)
      $offset += $image.Bytes.Length
    }
    foreach ($image in $images) { $writer.Write([byte[]]$image.Bytes) }
  } finally { $writer.Close() }
}

New-Item -ItemType Directory -Force $iconDir | Out-Null
$iconAlternate = Join-Path $iconDir 'dsh-mark.ico'
if (-not (Test-MarkerIcon $icon)) {
  try {
    New-MarkerIcon $icon $iconSizes
  } catch {
    # El ícono puede estar en uso (bandeja o Explorador con una instancia abierta). Se usa un nombre
    # alterno para no dejar los accesos con la hoja genérica; el ícono principal se arregla al volver a
    # ejecutar esto con CLDESH cerrado.
    if (-not (Test-MarkerIcon $iconAlternate)) { New-MarkerIcon $iconAlternate $iconSizes }
    $icon = $iconAlternate
    Write-Warning "dsh.ico está en uso: los accesos apuntan a $iconAlternate. Con CLDESH cerrado, volvé a ejecutar esto y queda el ícono principal."
  }
}

# El Explorador no expande las variables del bloque de ícono. Si la ruta del .ico queda bajo el perfil,
# el .lnk la guarda como %USERPROFILE%\... y el Escritorio dibuja la hoja genérica aunque el archivo sea
# válido. Por eso los accesos apuntan a una copia en una ruta literal (sin variables).
# El ícono elegido en Ajustes -> Aspecto manda sobre el de fábrica.
if (Test-MarkerIcon $ChosenIcon) { $icon = $ChosenIcon }
$publicRoot = if ($env:PUBLIC -and (Test-Path -LiteralPath $env:PUBLIC)) { $env:PUBLIC } else { $env:ProgramData }
$publicDir = if ($PublicIconDir) { $PublicIconDir } else { Join-Path $publicRoot 'CLDESH' }
New-Item -ItemType Directory -Path $publicDir -Force | Out-Null
$shortcutIcon = Join-Path $publicDir 'dsh.ico'
$sourceIcon = Get-Item -LiteralPath $icon
$needsCopy = -not (Test-Path -LiteralPath $shortcutIcon) -or
  ((Get-Item -LiteralPath $shortcutIcon).Length -ne $sourceIcon.Length) -or
  ((Get-FileHash -LiteralPath $icon -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $shortcutIcon -Algorithm SHA256).Hash)
if ($needsCopy) { Copy-Item -LiteralPath $icon -Destination $shortcutIcon -Force }

$desktop = [IO.Path]::GetFullPath($DesktopPath)
New-Item -ItemType Directory -Path $desktop -Force | Out-Null
$lnk = Join-Path $desktop $(if ($FullAccess) { 'CLDESH (acceso total).lnk' } else { 'CLDESH.lnk' })
# La ruta va entre comillas simples dentro de -Command: una comilla simple en ella rompería el comando.
if ($FullAccess -and $launcher.Contains("'")) { throw "La ruta del lanzador no puede tener comillas simples: $launcher" }
$tempLnk = Join-Path $desktop ('.CLDESH-' + [Guid]::NewGuid().ToString('N') + '.tmp.lnk')
$shell = New-Object -ComObject WScript.Shell
$backup = $null
try {
  $sc = $shell.CreateShortcut($tempLnk)
  $sc.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  if ($FullAccess) {
    $sc.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -Command `"`$env:DSH_PERMISSION_MODE='danger-full-access'; & '$launcher'`""
    $sc.Description = "Abrir CLDESH con acceso total: los agentes trabajan sin sandbox y sin pedir aprobación (perfil $profileName). Para volver, cierra CLDESH desde la bandeja y abre «CLDESH»."
  } else {
    $sc.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`""
    $sc.Description = "Abrir CLDESH (perfil $profileName; queda en la bandeja)"
  }
  $sc.WorkingDirectory = $root
  $sc.IconLocation = "$shortcutIcon,0"
  $sc.WindowStyle = 7
  $sc.Save()
  if (Test-Path -LiteralPath $lnk) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
    $backup = Join-Path $BackupDir (([IO.Path]::GetFileName($lnk)) + ".bak-$(Get-Date -Format yyyyMMddHHmmss)-$([Guid]::NewGuid().ToString('N').Substring(0,6))")
    Copy-Item -LiteralPath $lnk -Destination $backup -Force
    try {
      [IO.File]::Replace($tempLnk, $lnk, $null, $true)
    } catch {
      # Si otro proceso tiene el .lnk sin poder renombrarse, sobrescribir el contenido alcanza.
      Copy-Item -LiteralPath $tempLnk -Destination $lnk -Force
    }
  } else {
    [IO.File]::Move($tempLnk, $lnk)
  }
  if (-not (Test-Path -LiteralPath $lnk)) {
    if ($backup -and (Test-Path -LiteralPath $backup)) { [IO.File]::Move($backup, $lnk); $backup = $null }
    throw 'No se pudo colocar el nuevo acceso directo.'
  }
} finally {
  if (Test-Path -LiteralPath $tempLnk) { Remove-Item -LiteralPath $tempLnk -Force }
  [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null
}
# El Explorador guarda en caché el icono de cada acceso: sin este aviso puede seguir mostrando la hoja
# genérica aunque el .lnk ya apunte al ícono bueno.
if (-not ('DshShellNotify' -as [type])) {
  Add-Type -Namespace '' -Name 'DshShellNotify' -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int eventId, uint flags, System.IntPtr item1, System.IntPtr item2);'
}
[DshShellNotify]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
if ($backup) { Write-Output "Acceso directo creado: $lnk (respaldo anterior: $backup)" }
else { Write-Output "Acceso directo creado: $lnk" }
