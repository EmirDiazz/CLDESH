# Ícono nítido de la ventana de CLDESH en la barra de tareas y en Alt+Tab. Lo carga dsh-tray.ps1.
#
# Chrome le da a Windows el ícono de la página a 16 px y lo estira a 32: se veía pixelado. Acá se le pone a esa
# ventana (WM_SETICON) el de 256 px del mismo .ico, que Windows reduce bien a cualquier escala. Chrome lo vuelve a
# cambiar cada vez que cambia el de la pestaña, así que se repasa en cada vuelta de la bandeja; con el ícono puesto,
# la vuelta solo compara.
#
# Solo ventanas de Chrome o Edge en modo aplicación cuyo título termina en «CLDESH» (una pestaña común termina en
# «- Google Chrome»). Si el título lleva la cuenta de chats que esperan, «(2) …», el ícono lleva el punto ámbar.

function Initialize-DshWindowIcon {
  if ('CldeshWindowIcon' -as [type]) { return }
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

public static class CldeshWindowIcon {
  delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr kind, IntPtr icon, uint flags, uint milliseconds, out IntPtr result);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr instance, string file, uint type, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);

  const uint GetIcon = 0x7F, SetIcon = 0x80;
  static readonly IntPtr Small = IntPtr.Zero, Big = (IntPtr)1;
  static readonly Regex Title = new Regex("(?:^|\u00B7 )CLDESH$|^Abriendo CLDESH");
  static readonly Regex Waiting = new Regex("^\\(\\d+\\) ");
  // Grande, chico, grande con punto, chico con punto.
  static IntPtr[] icons = new IntPtr[4];
  /// <summary>Solo para pruebas: limita los cambios a las ventanas de ese proceso.</summary>
  public static uint OnlyProcess = 0;
  static readonly Dictionary<IntPtr, IntPtr[]> original = new Dictionary<IntPtr, IntPtr[]>();

  static IntPtr Send(IntPtr window, uint message, IntPtr kind, IntPtr icon) {
    IntPtr result;
    // Una ventana colgada no puede congelar la bandeja.
    SendMessageTimeout(window, message, kind, icon, 2, 200, out result);
    return result;
  }

  static IntPtr Load(string file, int size) {
    IntPtr icon = LoadImage(IntPtr.Zero, file, 1, size, size, 0x10);
    if (icon == IntPtr.Zero) throw new InvalidOperationException("Windows no pudo leer " + file);
    return icon;
  }

  static IntPtr WithDot(IntPtr icon) {
    using (Icon source = Icon.FromHandle(icon))
    using (Bitmap bitmap = source.ToBitmap())
    using (Graphics graphics = Graphics.FromImage(bitmap))
    using (Brush fill = new SolidBrush(ColorTranslator.FromHtml("#F2B84B")))
    using (Pen edge = new Pen(ColorTranslator.FromHtml("#171716"), bitmap.Width / 16f)) {
      float unit = bitmap.Width / 32f;
      graphics.SmoothingMode = SmoothingMode.AntiAlias;
      RectangleF dot = new RectangleF(19 * unit, unit, 12 * unit, 12 * unit);
      graphics.FillEllipse(fill, dot);
      graphics.DrawEllipse(edge, dot);
      return bitmap.GetHicon();
    }
  }

  public static void SetSource(string file, int smallSize) {
    IntPtr big = Load(file, 256), small = Load(file, smallSize);
    IntPtr[] retired = icons;
    icons = new[] { big, small, WithDot(big), WithDot(small) };
    Update();
    foreach (IntPtr icon in retired) if (icon != IntPtr.Zero) DestroyIcon(icon);
  }

  static bool IsOurs(IntPtr icon) { return icon != IntPtr.Zero && Array.IndexOf(icons, icon) >= 0; }

  static bool IsBrowser(IntPtr window) {
    StringBuilder name = new StringBuilder(64);
    GetClassName(window, name, name.Capacity);
    if (!name.ToString().StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) return false;
    uint id;
    GetWindowThreadProcessId(window, out id);
    if (OnlyProcess != 0 && id != OnlyProcess) return false;
    try { using (Process process = Process.GetProcessById((int)id)) return process.ProcessName == "chrome" || process.ProcessName == "msedge"; }
    catch (ArgumentException) { return false; }
  }

  /// <summary>Le pone el ícono a cada ventana de CLDESH que no lo tenga. Devuelve cuántas cambió.</summary>
  public static int Update() {
    int changed = 0;
    HashSet<IntPtr> seen = new HashSet<IntPtr>();
    StringBuilder text = new StringBuilder(512);
    EnumWindows((window, data) => {
      if (!IsWindowVisible(window)) return true;
      text.Length = 0;
      GetWindowText(window, text, text.Capacity);
      string title = text.ToString();
      // A qué programa pertenece se pregunta una sola vez: con el ícono anotado, ya se sabe.
      if (!Title.IsMatch(title) || !(original.ContainsKey(window) || IsBrowser(window))) return true;
      seen.Add(window);
      int at = Waiting.IsMatch(title) ? 2 : 0;
      IntPtr current = Send(window, GetIcon, Big, IntPtr.Zero);
      if (current == icons[at]) return true;
      if (!original.ContainsKey(window) || !IsOurs(current)) original[window] = new[] { current, Send(window, GetIcon, Small, IntPtr.Zero) };
      // El chico va último: la barra de tareas recién se redibuja cuando cambia ese.
      Send(window, SetIcon, Big, icons[at]);
      Send(window, SetIcon, Small, icons[at + 1]);
      changed++;
      return true;
    }, IntPtr.Zero);
    foreach (IntPtr window in new List<IntPtr>(original.Keys)) if (!seen.Contains(window)) original.Remove(window);
    return changed;
  }

  public static void Restore() {
    foreach (KeyValuePair<IntPtr, IntPtr[]> entry in original) {
      if (!IsOurs(Send(entry.Key, GetIcon, Big, IntPtr.Zero))) continue;
      Send(entry.Key, SetIcon, Big, entry.Value[0]);
      Send(entry.Key, SetIcon, Small, entry.Value[1]);
    }
    original.Clear();
  }
}
'@
}

function Set-DshWindowIconSource([string]$path) {
  if ($path) { [CldeshWindowIcon]::SetSource($path, [System.Windows.Forms.SystemInformation]::SmallIconSize.Width) }
}
function Update-DshWindowIcon { [void][CldeshWindowIcon]::Update() }
function Restore-DshWindowIcon { [CldeshWindowIcon]::Restore() }
