# Le pone un ícono a los accesos directos de CLDESH que ya existen en el escritorio (Ajustes -> Aspecto).
# Solo toca los .lnk cuyo comando abre la bandeja de ESTE perfil, y de ellos solo el ícono. No crea ninguno.
# Sin -IconPath, cuenta cuántos hay.
#   powershell -File desktop-icon.ps1 [-IconPath <archivo.ico> -Name <nombre>]
# Escribe una línea JSON: { "count": 2 } o { "count": 1, "error": "…" }.
param(
  [string]$IconPath,
  [ValidatePattern('^[a-z0-9-]{1,60}$')][string]$Name = 'cldesh-logo',
  [string]$DesktopPath = [Environment]::GetFolderPath('Desktop'),
  # Los .lnk no pueden apuntar bajo el perfil del usuario: el Explorador guarda la ruta como %USERPROFILE%\… y
  # dibuja la hoja genérica (ver install-desktop-shortcut.ps1).
  [string]$IconDir = (Join-Path $(if ($env:PUBLIC -and (Test-Path -LiteralPath $env:PUBLIC)) { $env:PUBLIC } else { $env:ProgramData }) 'CLDESH')
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$tray = Join-Path $PSScriptRoot 'dsh-tray.ps1'
$count = 0
$failure = $null
$shell = $null
try {
  $shell = New-Object -ComObject WScript.Shell
  $target = $null
  if ($IconPath) {
    New-Item -ItemType Directory -Path $IconDir -Force | Out-Null
    # Un nombre por ícono: con el mismo archivo, el Explorador sigue mostrando el dibujo que tenía en caché.
    $target = Join-Path $IconDir ($Name + '.ico')
    Copy-Item -LiteralPath $IconPath -Destination $target -Force
  }
  foreach ($file in @(Get-ChildItem -LiteralPath $DesktopPath -Filter '*.lnk' -File)) {
    $link = $shell.CreateShortcut($file.FullName)
    if (([string]$link.Arguments).IndexOf($tray, [StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
    if ($target) {
      try {
        $link.IconLocation = "$target,0"
        $link.Save()
      } catch { $failure = "No se pudo cambiar «$($file.BaseName)»."; continue }
    }
    $count++
  }
  if ($target) {
    Add-Type -Namespace '' -Name 'DshShellNotify' -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int eventId, uint flags, System.IntPtr item1, System.IntPtr item2);'
    [DshShellNotify]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
  }
} catch {
  $failure = $_.Exception.Message
} finally {
  if ($shell) { [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null }
}
$result = [ordered]@{ count = $count }
if ($failure) { $result.error = $failure }
$result | ConvertTo-Json -Compress
