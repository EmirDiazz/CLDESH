# Menú de la bandeja de CLDESH: textos, colores y dibujo. Lo carga dsh-tray.ps1; acá no se toca ningún proceso.
# Los colores son los de la app (dsh-cldesh-ui/lib/client.css) y siguen el tema de Windows cada vez que se abre.
# Con contraste alto no se dibuja nada propio: queda el menú del sistema.

function New-DshColor([string]$hex) { return [System.Drawing.ColorTranslator]::FromHtml($hex) }

function Get-DshMenuPalette([string]$theme) {
  if (-not $theme) {
    $light = 1
    try { $light = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -Name AppsUseLightTheme -ErrorAction Stop).AppsUseLightTheme } catch { }
    $theme = if ($light -eq 0) { 'oscuro' } else { 'claro' }
  }
  if ($theme -eq 'oscuro') {
    return @{ Theme = 'oscuro'; Back = New-DshColor '#292928'; Text = New-DshColor '#F4F4F1'; Muted = New-DshColor '#B0B0AB'; Line = New-DshColor '#4C4C49'; Hover = New-DshColor '#3D3D3B' }
  }
  return @{ Theme = 'claro'; Back = New-DshColor '#FCFCFB'; Text = New-DshColor '#171716'; Muted = New-DshColor '#5F5F5B'; Line = New-DshColor '#DADAD5'; Hover = New-DshColor '#EDEDEA' }
}

# «hace 2 h», como en la app.
function Format-DshElapsed([TimeSpan]$elapsed) {
  if ($elapsed.TotalMinutes -lt 1) { return 'hace un momento' }
  if ($elapsed.TotalHours -lt 1) { return "hace $([int][Math]::Floor($elapsed.TotalMinutes)) min" }
  if ($elapsed.TotalDays -lt 1) { return "hace $([int][Math]::Floor($elapsed.TotalHours)) h" }
  $days = [int][Math]::Floor($elapsed.TotalDays)
  return "hace $days $(if ($days -eq 1) { 'día' } else { 'días' })"
}

# Estado en una frase. El puerto, el pid y el motivo completo van en el registro y en el aviso al cerrar.
function Get-DshStatusText($state, [string]$mode, [bool]$launching, [datetime]$now) {
  if ($state -and $state.Kind -eq 'ok') {
    $text = 'Abierto ' + (Format-DshElapsed ($now - [datetime]$state.Created))
    if ($mode -eq 'acceso total') { $text += ' · acceso total' }
    return $text
  }
  if ($launching) { return 'Abriéndose…' }
  if (-not $state) { return 'Comprobando…' }
  switch ($state.Kind) {
    'no-process' { return 'Cerrado' }
    'no-registry' { if (@($state.Nodes).Count) { return 'Abierto, sin datos del lanzador' } else { return 'Cerrado' } }
    'port-free' { return 'Abriéndose o sin responder' }
    'port-foreign' { return 'Otro programa usa su puerto' }
    'ambiguous' { return 'Hay más de un CLDESH abierto' }
    default { return 'No se pudo comprobar' }
  }
}

function New-DshRoundedPath([System.Drawing.RectangleF]$box, [float]$radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $size = 2 * $radius
  $path.AddArc($box.X, $box.Y, $size, $size, 180, 90)
  $path.AddArc($box.Right - $size, $box.Y, $size, $size, 270, 90)
  $path.AddArc($box.Right - $size, $box.Bottom - $size, $size, $size, 0, 90)
  $path.AddArc($box.X, $box.Bottom - $size, $size, $size, 90, 90)
  $path.CloseFigure()
  return $path
}

function Write-DshMenuHeader($graphics, $item) {
  $view = $script:dshMenuView
  $unit = $view.Unit
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $side = [int](32 * $unit)
  $left = [int](12 * $unit)
  if ($view.Logo) { $graphics.DrawImage($view.Logo, $left, [int](($item.Height - $side) / 2), $side, $side) }
  $textLeft = $left + $side + [int](12 * $unit)
  $width = $item.Width - $textLeft - [int](12 * $unit)
  $flags = [System.Windows.Forms.TextFormatFlags]'NoPrefix, EndEllipsis, SingleLine, VerticalCenter'
  $half = [int]($item.Height / 2)
  $title = New-Object System.Drawing.Rectangle $textLeft, ([int]($half - 20 * $unit)), $width, ([int](20 * $unit))
  $line = New-Object System.Drawing.Rectangle $textLeft, $half, $width, ([int](19 * $unit))
  [System.Windows.Forms.TextRenderer]::DrawText($graphics, 'CLDESH', $view.TitleFont, $title, $view.Colors.Text, $flags)
  [System.Windows.Forms.TextRenderer]::DrawText($graphics, [string]$item.Tag, $view.SmallFont, $line, $view.Colors.Muted, $flags)
}

function Write-DshMenuItem($graphics, $item) {
  $view = $script:dshMenuView
  $unit = $view.Unit
  $graphics.Clear($view.Colors.Back)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  if ($item.Selected) {
    $box = New-Object System.Drawing.RectangleF ([float](4 * $unit)), 0, ([float]($item.Width - 8 * $unit)), ([float]($item.Height - 1))
    $path = New-DshRoundedPath $box ([float](5 * $unit))
    $brush = New-Object System.Drawing.SolidBrush $view.Colors.Hover
    $graphics.FillPath($brush, $path)
    $brush.Dispose()
    $path.Dispose()
  }
  $left = [int](12 * $unit)
  $area = New-Object System.Drawing.Rectangle $left, 0, ([int]($item.Width - $left - 36 * $unit)), ($item.Height - 1)
  $flags = [System.Windows.Forms.TextFormatFlags]'NoPrefix, NoPadding, SingleLine, VerticalCenter'
  [System.Windows.Forms.TextRenderer]::DrawText($graphics, $item.Text, $item.Font, $area, $view.Colors.Text, $flags)
  if ($item.Checked) {
    $pen = New-Object System.Drawing.Pen $view.Colors.Text, ([float](1.6 * $unit))
    $right = $item.Width - 26 * $unit
    $middle = $item.Height / 2.0
    $points = [System.Drawing.PointF[]]@(
      (New-Object System.Drawing.PointF ([float]$right), ([float]$middle)),
      (New-Object System.Drawing.PointF ([float]($right + 4 * $unit)), ([float]($middle + 4 * $unit))),
      (New-Object System.Drawing.PointF ([float]($right + 12 * $unit)), ([float]($middle - 4.5 * $unit))))
    $graphics.DrawLines($pen, $points)
    $pen.Dispose()
  }
}

function New-DshMenuRenderer {
  $renderer = New-Object System.Windows.Forms.ToolStripProfessionalRenderer
  $renderer.RoundedEdges = $false
  # El dibujo de fábrica corre antes que estos eventos: se tapa con el fondo y se pinta encima.
  $renderer.add_RenderToolStripBackground({ param($source, $e) $e.Graphics.Clear($script:dshMenuView.Colors.Back) })
  $renderer.add_RenderToolStripBorder({ param($source, $e)
    $pen = New-Object System.Drawing.Pen $script:dshMenuView.Colors.Line
    $e.Graphics.DrawRectangle($pen, 0, 0, $e.ToolStrip.Width - 1, $e.ToolStrip.Height - 1)
    $pen.Dispose()
  })
  $renderer.add_RenderSeparator({ param($source, $e)
    $view = $script:dshMenuView
    $e.Graphics.Clear($view.Colors.Back)
    $pen = New-Object System.Drawing.Pen $view.Colors.Line
    $middle = [int]($e.Item.Height / 2)
    $e.Graphics.DrawLine($pen, [int](12 * $view.Unit), $middle, [int]($e.Item.Width - 12 * $view.Unit), $middle)
    $pen.Dispose()
  })
  $renderer.add_RenderMenuItemBackground({ param($source, $e)
    $e.Graphics.Clear($script:dshMenuView.Colors.Back)
    if ($e.Item.Name -eq 'estado') { Write-DshMenuHeader $e.Graphics $e.Item }
  })
  # El texto de fábrica queda pegado arriba; acá se vuelve a pintar la fila entera con el texto centrado.
  $renderer.add_RenderItemText({ param($source, $e) if ($e.Item.Name -ne 'estado') { Write-DshMenuItem $e.Graphics $e.Item } })
  return $renderer
}

# Colores y logo del momento. Se llama cada vez que se abre el menú.
function Update-DshMenuView($menu, [string]$theme) {
  $script:dshMenuView.Colors = Get-DshMenuPalette $theme
  if ([System.Windows.Forms.SystemInformation]::HighContrast) {
    $menu.RenderMode = [System.Windows.Forms.ToolStripRenderMode]::System
    foreach ($item in $menu.Items) { $item.ForeColor = [System.Drawing.SystemColors]::MenuText }
    # Sin dibujo propio, el encabezado tiene que decir todo como texto.
    $menu.Items['estado'].Text = 'CLDESH: ' + [string]$menu.Items['estado'].Tag
    return
  }
  $menu.Renderer = $script:dshMenuView.Renderer
  $menu.BackColor = $script:dshMenuView.Colors.Back
  $menu.Items['estado'].Text = ''
  foreach ($item in $menu.Items) { $item.ForeColor = $script:dshMenuView.Colors.Text }
}

function Set-DshMenuStatus($menu, [string]$text, [bool]$running) {
  $header = $menu.Items['estado']
  $header.Tag = $text
  $header.AccessibleName = "CLDESH: $text"
  # Reiniciar y cerrar solo tienen sentido con CLDESH abierto.
  $menu.Items['reiniciar'].Visible = $running
  $menu.Items['cerrar'].Visible = $running
  $header.Invalidate()
}

function Set-DshMenuLogo([System.Drawing.Bitmap]$logo) {
  $previous = $script:dshMenuView.Logo
  $script:dshMenuView.Logo = $logo
  if ($previous) { $previous.Dispose() }
}

function New-DshMenu {
  $menu = New-Object System.Windows.Forms.ContextMenuStrip
  $graphics = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
  $unit = $graphics.DpiX / 96.0
  $graphics.Dispose()
  $script:dshMenuView = @{
    Unit = $unit
    Colors = Get-DshMenuPalette
    Logo = $null
    Renderer = New-DshMenuRenderer
    TitleFont = New-Object System.Drawing.Font 'Segoe UI Semibold', 10.5
    SmallFont = New-Object System.Drawing.Font 'Segoe UI', 9
  }
  $menu.ShowImageMargin = $false
  $menu.ShowCheckMargin = $false
  $menu.Font = New-Object System.Drawing.Font 'Segoe UI', 9.75
  $menu.MinimumSize = New-Object System.Drawing.Size ([int](264 * $unit)), 0
  $menu.Padding = New-Object System.Windows.Forms.Padding 0, ([int](4 * $unit)), 0, ([int](4 * $unit))

  $header = New-Object System.Windows.Forms.ToolStripMenuItem
  $header.Name = 'estado'
  $header.Enabled = $false
  $header.AutoSize = $false
  $header.Size = New-Object System.Drawing.Size ([int](264 * $unit)), ([int](56 * $unit))
  [void]$menu.Items.Add($header)

  $add = {
    param([string]$name, [string]$text)
    $item = New-Object System.Windows.Forms.ToolStripMenuItem $text
    $item.Name = $name
    $item.AutoSize = $false
    $item.Size = New-Object System.Drawing.Size ([int](264 * $unit)), ([int](32 * $unit))
    [void]$menu.Items.Add($item)
  }
  $rule = { [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) }
  & $rule
  & $add 'abrir' 'Abrir CLDESH'
  & $add 'reiniciar' 'Reiniciar…'
  & $rule
  & $add 'registros' 'Ver registros'
  & $add 'inicio' 'Iniciar con Windows'
  & $rule
  & $add 'cerrar' 'Cerrar CLDESH…'
  & $add 'quitar' 'Quitar solo este ícono'
  $menu.Items['inicio'].ToolTipText = 'Deja CLDESH listo al encender la computadora, sin abrir la ventana.'
  $menu.Items['quitar'].ToolTipText = 'CLDESH sigue abierto. El ícono vuelve al abrirlo desde el acceso directo.'
  Set-DshMenuStatus $menu 'Comprobando…' $false
  Update-DshMenuView $menu
  return $menu
}

# Esquinas redondeadas de Windows 11. Compilar la llamada tarda unas décimas: se hace con la bandeja ya quieta,
# y si falla (Windows 10) el menú queda recto.
function Enable-DshMenuCorners($menu) {
  try {
    if (-not ('DshTrayDwm' -as [type])) {
      Add-Type -Namespace '' -Name 'DshTrayDwm' -MemberDefinition '[DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(System.IntPtr window, int attribute, ref int value, int size);'
    }
    $round = 2
    [void][DshTrayDwm]::DwmSetWindowAttribute($menu.Handle, 33, [ref]$round, 4)
  } catch { }
}
