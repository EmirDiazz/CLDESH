import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const nativeSource = String.raw`
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

public static class DesktopNative {
  public delegate bool Visitor(IntPtr hwnd, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Visitor callback, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
  [DllImport("user32.dll")] static extern uint SendInput(uint count, Input[] events, int size);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint current, uint other, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
  [DllImport("user32.dll")] static extern bool PeekMessage(IntPtr message, IntPtr hwnd, uint min, uint max, uint remove);
  [DllImport("dwmapi.dll", EntryPoint="DwmGetWindowAttribute")] static extern int FrameAttribute(IntPtr hwnd, int attr, out Rect value, int size);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point, uint flags);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
  [DllImport("user32.dll", EntryPoint="GetWindowLongW")] static extern int GetWindowStyle(IntPtr hwnd, int index);

  public static Rect VisibleFrame(IntPtr hwnd) {
    Rect r;
    if (FrameAttribute(hwnd, 9, out r, Marshal.SizeOf(typeof(Rect))) == 0 && r.Right > r.Left && r.Bottom > r.Top) return r;
    if (!GetWindowRect(hwnd, out r)) throw new Exception("window_changed");
    return r;
  }
  public static double Scale(IntPtr hwnd, int x, int y) {
    try {
      uint dpi, other;
      if (hwnd != IntPtr.Zero && (dpi = GetDpiForWindow(hwnd)) != 0) return dpi / 96.0;
      if (GetDpiForMonitor(MonitorFromPoint(new Point { X=x, Y=y }, 2), 0, out dpi, out other) == 0) return dpi / 96.0;
    } catch (EntryPointNotFoundException) {} catch (DllNotFoundException) {}
    return 1;
  }
  public static bool Focus(Window w) {
    Check(w);
    if (SetForegroundWindow(w.Handle) && !IsIconic(w.Handle)) return true;
    uint current = GetCurrentThreadId();
    var msg = Marshal.AllocHGlobal(64);
    try { PeekMessage(msg, IntPtr.Zero, 0, 0, 0); } finally { Marshal.FreeHGlobal(msg); }
    int ignored;
    uint foreground = GetWindowThreadProcessId(GetForegroundWindow(), out ignored);
    bool attached = foreground != 0 && foreground != current && AttachThreadInput(current, foreground, true);
    try {
      Check(w);
      if (IsIconic(w.Handle)) ShowWindow(w.Handle, 9);
      BringWindowToTop(w.Handle);
      return SetForegroundWindow(w.Handle) || GetForegroundWindow() == w.Handle;
    } finally { if (attached) AttachThreadInput(current, foreground, false); }
  }

  [StructLayout(LayoutKind.Sequential)] struct Mouse { public int x,y,data; public uint flags,time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Key { public ushort vk,scan; public uint flags,time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct Data { [FieldOffset(0)] public Mouse mouse; [FieldOffset(0)] public Key key; }
  [StructLayout(LayoutKind.Sequential)] struct Input { public uint kind; public Data data; }

  public sealed class Window {
    public IntPtr Handle;
    public int Pid, X, Y, Width, Height;
    public string Title, Process;
    public bool Focused;
  }
  static string Title(IntPtr hwnd) {
    var text = new StringBuilder(513);
    GetWindowText(hwnd, text, text.Capacity);
    return text.ToString();
  }
  public static Window[] Windows(string title, string process, int pid, bool exact) {
    var result = new List<Window>();
    IntPtr focused = GetForegroundWindow();
    var names = new Dictionary<int,string>();
    EnumWindows((hwnd, _) => {
      int cloaked;
      if (!IsWindowVisible(hwnd) || (DwmGetWindowAttribute(hwnd, 14, out cloaked, 4) == 0 && cloaked != 0)) return true;
      int id; GetWindowThreadProcessId(hwnd, out id);
      if (id <= 0 || (pid != 0 && id != pid)) return true;
      string caption = Title(hwnd);
      if (caption.Length == 0 || (title.Length != 0 && (exact ? !String.Equals(caption, title, StringComparison.OrdinalIgnoreCase)
        : caption.IndexOf(title, StringComparison.OrdinalIgnoreCase) < 0))) return true;
      Rect rect;
      try { rect = VisibleFrame(hwnd); } catch { return true; }
      if (rect.Right <= rect.Left || rect.Bottom <= rect.Top) return true;
      string name;
      if (!names.TryGetValue(id, out name)) {
        try { using (var p = System.Diagnostics.Process.GetProcessById(id)) name = p.ProcessName; }
        catch (ArgumentException) { return true; }
        catch (InvalidOperationException) { return true; }
        catch (System.ComponentModel.Win32Exception) { name = ""; }
        names[id] = name;
      }
      if (process.Length != 0 && name.IndexOf(process, StringComparison.OrdinalIgnoreCase) < 0) return true;
      result.Add(new Window { Handle=hwnd, Pid=id, X=rect.Left, Y=rect.Top, Width=rect.Right-rect.Left,
        Height=rect.Bottom-rect.Top, Title=caption, Process=name, Focused=focused==hwnd });
      return result.Count < (exact ? 2 : 201);
    }, IntPtr.Zero);
    return result.ToArray();
  }
  public static void Check(Window w) {
    int pid;
    if (GetWindowThreadProcessId(w.Handle, out pid)==0 || pid!=w.Pid || Title(w.Handle)!=w.Title) throw new Exception("window_changed");
  }
  static void Send(List<Input> events) {
    if (SendInput((uint)events.Count, events.ToArray(), Marshal.SizeOf(typeof(Input))) != events.Count) throw new Exception("input_denied");
  }
  static Input MouseEvent(uint flags, int data) {
    return new Input { data = new Data { mouse = new Mouse { flags=flags, data=data } } };
  }
  static bool IsSameProcess(Window w, IntPtr hwnd) {
    int pid;
    return hwnd != IntPtr.Zero && GetWindowThreadProcessId(hwnd, out pid) != 0 && pid == w.Pid;
  }
  static void AssertFocus(Window w, Point point) {
    Check(w);
    IntPtr foreground = GetForegroundWindow();
    bool popup = foreground != IntPtr.Zero && IsSameProcess(w, foreground) && GetWindow(foreground, 4) == w.Handle;
    if (foreground != w.Handle && !popup) throw new Exception("focus_changed");
    IntPtr root = GetAncestor(WindowFromPoint(point), 2);
    if (root != w.Handle && root != foreground) throw new Exception("focus_changed");
  }
  static Point Offset(Rect origin, int x, int y) {
    return new Point { X=origin.Left+x, Y=origin.Top+y };
  }
  static void Move(Window w, Point point) {
    AssertFocus(w, point);
    if (!SetCursorPos(point.X,point.Y)) throw new Exception("focus_changed");
    AssertFocus(w, point);
  }
  public static void MouseAction(Window w, string action, int x, int y, int delta, int dx, bool relative) {
    var point = Offset(relative ? VisibleFrame(w.Handle) : new Rect(), x, y);
    Move(w, point);
    if (action=="move") return;
    if (action=="scroll") {
      var wheel = new List<Input>();
      if (delta!=0) wheel.Add(MouseEvent(0x800,delta*120));
      if (dx!=0) wheel.Add(MouseEvent(0x1000,dx*120));
      Send(wheel);
      return;
    }
    uint down=action=="right_click" ? 8u : action=="middle_click" ? 32u : 2u;
    var click = new List<Input>{MouseEvent(down,0),MouseEvent(down*2,0)};
    Send(click);
    if (action=="double_click") {
      Thread.Sleep(45);
      Move(w, point);
      Send(click);
    }
  }
  public static void Drag(Window w, int fromX, int fromY, int toX, int toY, int steps, bool relative) {
    var origin = relative ? VisibleFrame(w.Handle) : new Rect();
    var from = Offset(origin, fromX, fromY);
    var to = Offset(origin, toX, toY);
    AssertFocus(w, to);
    Move(w, from);
    Send(new List<Input>{MouseEvent(2,0)});
    try {
      for (int i=1; i<=steps; i++) {
        Thread.Sleep(20);
        Move(w, new Point { X=from.X+(to.X-from.X)*i/steps, Y=from.Y+(to.Y-from.Y)*i/steps });
      }
    } finally { Send(new List<Input>{MouseEvent(4,0)}); }
  }
  static Rectangle Box(Rect r) { return Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom); }
  static int MonitorIndex(Screen[] screens, Screen screen) {
    return Array.FindIndex(screens, item => item.DeviceName == screen.DeviceName)+1;
  }
  public static object Monitors() {
    Screen[] screens = Screen.AllScreens;
    var result = new List<object>();
    for (int i=0; i<screens.Length; i++) {
      var s=screens[i]; var b=s.Bounds;
      result.Add(new { monitor=i+1, primary=s.Primary, x=b.X, y=b.Y, width=b.Width, height=b.Height,
        dpiScale=Scale(IntPtr.Zero,b.X,b.Y) });
    }
    return result.ToArray();
  }
  static bool Visible(IntPtr hwnd) {
    int cloaked;
    return IsWindowVisible(hwnd) && !IsIconic(hwnd) && (DwmGetWindowAttribute(hwnd,14,out cloaked,4)!=0 || cloaked==0);
  }
  static void CheckScreenFallback(Window w, Rectangle bounds) {
    Check(w);
    if (GetForegroundWindow()!=w.Handle || !Visible(w.Handle) ||
      Rectangle.Intersect(Box(VisibleFrame(w.Handle)),SystemInformation.VirtualScreen)!=bounds) throw new Exception("capture_failed");
    bool reached=false;
    EnumWindows((hwnd, _) => {
      if (hwnd==w.Handle) { reached=true; return false; }
      Rect r;
      return !Visible(hwnd) || (GetWindowRect(hwnd,out r) && !bounds.IntersectsWith(Box(r)));
    }, IntPtr.Zero);
    if (!reached) throw new Exception("capture_failed");
  }
  static void CheckSize(Rectangle bounds) {
    if (bounds.Width<=0 || bounds.Height<=0 || (long)bounds.Width*bounds.Height>12000000) throw new Exception("capture_size");
  }
  static bool Black(Bitmap bitmap, Rectangle area) {
    var data=bitmap.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
    try {
      var row=new int[area.Width];
      for (int y=0; y<area.Height; y++) {
        Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),row,0,row.Length);
        foreach (int pixel in row) if ((pixel & 0xffffff)!=0) return false;
      }
      return true;
    } finally { bitmap.UnlockBits(data); }
  }
  static Bitmap Print(Window w, Rectangle frame) {
    Rect raw;
    if (!GetWindowRect(w.Handle,out raw)) throw new Exception("window_changed");
    Rectangle outer=Box(raw);
    CheckSize(outer);
    Rectangle crop=new Rectangle(frame.X-outer.X,frame.Y-outer.Y,frame.Width,frame.Height);
    if (!new Rectangle(0,0,outer.Width,outer.Height).Contains(crop)) return null;
    using (var bitmap=new Bitmap(outer.Width,outer.Height,PixelFormat.Format32bppRgb)) {
      using (var g=Graphics.FromImage(bitmap)) {
        IntPtr dc=g.GetHdc();
        try { if (!PrintWindow(w.Handle,dc,2)) return null; }
        finally { g.ReleaseHdc(dc); }
      }
      Check(w);
      if (Black(bitmap,crop)) return null;
      return bitmap.Clone(crop,PixelFormat.Format32bppRgb);
    }
  }
  static void Grid(Bitmap bitmap) {
    using (var g=Graphics.FromImage(bitmap))
    using (var line=new Pen(Color.FromArgb(120,255,255,255)))
    using (var backdrop=new SolidBrush(Color.FromArgb(210,0,0,0)))
    using (var font=new Font(FontFamily.GenericMonospace,11,GraphicsUnit.Pixel)) {
      for (int x=0; x<bitmap.Width; x+=100) g.DrawLine(line,x,0,x,bitmap.Height);
      for (int y=0; y<bitmap.Height; y+=100) g.DrawLine(line,0,y,bitmap.Width,y);
      for (int x=0; x<bitmap.Width; x+=100) Label(g,font,backdrop,"x "+x, x+2, 2);
      for (int y=100; y<bitmap.Height; y+=100) Label(g,font,backdrop,"y "+y, 2, y+2);
    }
  }
  static void Label(Graphics g, Font font, Brush backdrop, string text, int x, int y) {
    var size=g.MeasureString(text,font);
    g.FillRectangle(backdrop,x,y,size.Width,size.Height);
    g.DrawString(text,font,Brushes.White,x,y);
  }
  public static object Capture(Window w, string selector, bool grid) {
    var screens=Screen.AllScreens;
    object monitor=selector;
    double? dpiScale=null;
    Rectangle bounds;
    Bitmap bitmap=null;
    if (w!=null) {
      Check(w);
      if (IsIconic(w.Handle)) throw new Exception("window_minimized");
      bounds=Box(VisibleFrame(w.Handle));
      CheckSize(bounds);
      monitor=MonitorIndex(screens,Screen.FromHandle(w.Handle));
      dpiScale=Scale(w.Handle,bounds.X,bounds.Y);
      bitmap=Print(w,bounds);
      if (bitmap==null) {
        bounds=Rectangle.Intersect(bounds,SystemInformation.VirtualScreen);
        CheckScreenFallback(w,bounds);
      }
    } else if (selector=="all") {
      bounds=SystemInformation.VirtualScreen;
    } else {
      Screen screen;
      int number;
      if (selector=="primary" || selector=="") { screen=Screen.PrimaryScreen; monitor="primary"; }
      else if (Int32.TryParse(selector,out number) && number>=1 && number<=screens.Length) { screen=screens[number-1]; monitor=number; }
      else throw new Exception("monitor_missing");
      if (screen==null) throw new Exception("desktop_unavailable");
      bounds=screen.Bounds;
      dpiScale=Scale(IntPtr.Zero,bounds.X,bounds.Y);
    }
    try {
      CheckSize(bounds);
      if (bitmap==null) {
        bitmap=new Bitmap(bounds.Width,bounds.Height,PixelFormat.Format32bppRgb);
        using (var g=Graphics.FromImage(bitmap)) g.CopyFromScreen(bounds.Location,System.Drawing.Point.Empty, bounds.Size,CopyPixelOperation.SourceCopy);
        if (w!=null) CheckScreenFallback(w,bounds);
      }
      if (grid) Grid(bitmap);
      using (var stream=new System.IO.MemoryStream()) {
        bitmap.Save(stream,ImageFormat.Png);
        if (stream.Length>16777216) throw new Exception("capture_size");
        return new { png=Convert.ToBase64String(stream.ToArray()), width=bounds.Width, height=bounds.Height,
          x=bounds.X, y=bounds.Y, dpiScale, monitor };
      }
    } finally { if (bitmap!=null) bitmap.Dispose(); }
  }

  static string Bound(string text, int limit) {
    if (text==null || text.Length<=limit) return text;
    return text.Substring(0,Char.IsHighSurrogate(text[limit-1]) ? limit-1 : limit);
  }
  static bool Match(string text, string filter) { return text!=null && text.IndexOf(filter,StringComparison.OrdinalIgnoreCase)>=0; }
  public static object UiTree(Window w, int depth, int nodes, string filter) {
    Check(w);
    var controls=new List<object>();
    int inspected=0;
    bool truncated=false;
    Visit(AutomationElement.FromHandle(w.Handle), w.Pid, 0, depth, nodes, filter, false, controls, ref inspected, ref truncated);
    Check(w);
    return new { pid=w.Pid, controls=controls.ToArray(), inspected, truncated };
  }
  static void Visit(AutomationElement a, int pid, int level, int depth, int limit, string filter, bool sensitive,
    List<object> controls, ref int inspected, ref bool truncated) {
    if (a==null) return;
    if (inspected>=limit) { truncated=true; return; }
    inspected++;
    try {
      var current=a.Current;
      if (current.ProcessId!=pid) return;
      var flag=a.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty,true);
      var hwnd=new IntPtr(current.NativeWindowHandle);
      sensitive=sensitive || (flag is bool && (bool)flag) || (hwnd!=IntPtr.Zero && (GetWindowStyle(hwnd,-16)&0x20)!=0
        && current.ControlType==ControlType.Edit);
      string name=sensitive ? "" : Bound(current.Name,256);
      string controlType=Bound(current.ControlType.ProgrammaticName,80), automationId=sensitive ? "" : Bound(current.AutomationId,128);
      if (filter.Length==0 || Match(name,filter) || Match(controlType,filter) || Match(automationId,filter)) {
        var bounds=current.BoundingRectangle;
        object rect=bounds.IsEmpty ? null : new { x=bounds.X, y=bounds.Y, width=bounds.Width, height=bounds.Height };
        var entry=new Dictionary<string,object> { {"name",name}, {"controlType",controlType}, {"automationId",automationId},
          {"rect",rect}, {"enabled",current.IsEnabled}, {"focused",current.HasKeyboardFocus}, {"depth",level} };
        object pattern;
        if (!sensitive && flag is bool && !(bool)flag && a.TryGetCurrentPattern(ValuePattern.Pattern,out pattern)
          && false.Equals(a.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty,true))) {
          string value=Bound(((ValuePattern)pattern).Current.Value,256);
          if (value!=null) entry["value"]=value;
        }
        controls.Add(entry);
      }
      var walker=TreeWalker.RawViewWalker;
      var child=walker.GetFirstChild(a);
      while (child!=null) {
        if (level>=depth || inspected>=limit) { truncated=true; break; }
        Visit(child,pid,level+1,depth,limit,filter,sensitive,controls,ref inspected,ref truncated);
        child=walker.GetNextSibling(child);
      }
    } catch (ElementNotAvailableException) { truncated=true; }
      catch (InvalidOperationException) { truncated=true; }
      catch (UnauthorizedAccessException) { truncated=true; }
      catch (COMException) { truncated=true; }
  }

  static Input KeyEvent(ushort vk, ushort scan, uint flags) {
    return new Input { kind=1, data=new Data { key=new Key { vk=vk, scan=scan, flags=flags } } };
  }
  public static void Keyboard(Window w, string text, int[] keys) {
    Check(w);
    var events = new List<Input>();
    foreach (int key in new[]{16,17,18,91,92}) if (GetAsyncKeyState(key)<0) throw new Exception("modifiers_held");
    if (text != null) {
      foreach(char c in text) {
        ushort vk = c=='\n' ? (ushort)13 : c=='\t' ? (ushort)9 : (ushort)0;
        events.Add(vk==0 ? KeyEvent(0,c,4) : KeyEvent(vk,0,0));
        events.Add(vk==0 ? KeyEvent(0,c,6) : KeyEvent(vk,0,2));
      }
    } else {
      foreach(int k in keys) events.Add(KeyEvent((ushort)k,0,(k>=33 && k<=46) || k==91 ? 1u : 0u));
      for(int i=keys.Length-1;i>=0;i--) { int k=keys[i]; events.Add(KeyEvent((ushort)k,0,(k>=33 && k<=46) || k==91 ? 3u : 2u)); }
    }
    if (GetForegroundWindow()!=w.Handle) throw new Exception("focus_changed");
    Send(events);
  }
}
`;

const nativeHash = createHash('sha256').update(nativeSource).digest('hex').slice(0, 16);
const program = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$q = ([Console]::In.ReadToEnd() | ConvertFrom-Json)
try {
  Add-Type -AssemblyName System.Windows.Forms,System.Drawing,WindowsBase,UIAutomationTypes,UIAutomationClient
  $dir = [IO.Path]::Combine([IO.Path]::GetTempPath(), 'cldesh-desktop-bin')
  $dll = [IO.Path]::Combine($dir, ('desktop-' + $env:CLDESH_DESKTOP_HASH + '.dll'))
  $mutex = [Threading.Mutex]::new($false, 'Local\cldesh-desktop-bin')
  $held = $false
  try {
    try { $held = $mutex.WaitOne(10000) } catch [Threading.AbandonedMutexException] { $held = $true }
    if (-not $held) { throw 'desktop_cache_busy' }
    $folder = [IO.Directory]::CreateDirectory($dir)
    if ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'desktop_cache_invalid' }
    if (-not [IO.File]::Exists($dll)) {
      $temp = [IO.Path]::Combine($dir, ([guid]::NewGuid().ToString('N') + '.tmp.dll'))
      try {
        $refs = @([Windows.Forms.Screen].Assembly.Location, [Drawing.Bitmap].Assembly.Location,
          [Windows.Rect].Assembly.Location, [Windows.Automation.ControlType].Assembly.Location,
          [Windows.Automation.AutomationElement].Assembly.Location)
        Add-Type -TypeDefinition $env:CLDESH_DESKTOP_SOURCE -ReferencedAssemblies $refs -OutputAssembly $temp -OutputType Library
        [IO.File]::Move($temp, $dll)
      } finally { if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) } }
      Get-ChildItem -LiteralPath $dir -Filter 'desktop-*.dll' -File | Where-Object {
        $_.Name -cmatch '^desktop-[a-f0-9]{16}\.dll$' -and $_.FullName -ne $dll
      } | Remove-Item -ErrorAction SilentlyContinue
    }
    if ([IO.File]::GetAttributes($dll) -band [IO.FileAttributes]::ReparsePoint) { throw 'desktop_cache_invalid' }
    Add-Type -Path $dll
  } finally {
    if ($held) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
  }
  if (-not [Environment]::UserInteractive) { throw 'desktop_unavailable' }
  $null = [DesktopNative]::SetProcessDpiAwarenessContext([IntPtr](-4))
  if ($q.tool -eq 'desktop_windows') {
    $until = [DateTime]::UtcNow.AddMilliseconds([double]$q.waitMs)
    do {
      $found = [DesktopNative]::Windows([string]$q.title,[string]$q.process,0,$false)
      if ($found.Count -gt 0 -or [DateTime]::UtcNow -ge $until) { break }
      Start-Sleep -Milliseconds 100
    } while ($true)
    $result = @{ truncated = $found.Count -gt 200; windows = @($found | Select-Object -First 200 | ForEach-Object {
      @{ title=$_.Title; process=$_.Process; pid=$_.Pid; x=$_.X; y=$_.Y; width=$_.Width; height=$_.Height; focused=$_.Focused; windowId=('0x{0:x}-0x{1:x}' -f $_.Pid, $_.Handle.ToInt64()) }
    }); monitors = [DesktopNative]::Monitors() }
  } elseif ($q.tool -eq 'desktop_clipboard') {
    if ($q.action -eq 'read') {
      $text = [Windows.Forms.Clipboard]::GetText([Windows.Forms.TextDataFormat]::UnicodeText)
      $n = [Math]::Min($text.Length, [int]$q.max_chars)
      if ($n -lt $text.Length -and $n -gt 0 -and [char]::IsHighSurrogate($text[$n-1])) { $n-- }
      $result = @{ text=$text.Substring(0,$n); truncated=$n -lt $text.Length }
    } else {
      if ($q.text.Length -eq 0) { [Windows.Forms.Clipboard]::Clear() }
      else { [Windows.Forms.Clipboard]::SetText([string]$q.text, [Windows.Forms.TextDataFormat]::UnicodeText) }
      $result = @{ written=$q.text.Length }
    }
  } else {
    $w = $null
    if ($q.window) {
      $parts = ([string]$q.window).Substring(2) -split '-0x'
      $wantPid = [Convert]::ToInt64($parts[0], 16)
      $wantHandle = [Convert]::ToInt64($parts[1], 16)
      $found = @([DesktopNative]::Windows('','',0,$false) | Where-Object { $_.Pid -eq $wantPid -and $_.Handle.ToInt64() -eq $wantHandle })
      if ($found.Count -eq 0) { throw 'window_missing' }
      $w = $found[0]
      if ($q.pid -and $w.Pid -ne [int]$q.pid) { throw 'window_missing' }
      [DesktopNative]::Check($w)
    } elseif ($q.pid -or $q.title) {
      $matches = [DesktopNative]::Windows([string]$q.title,'',[int]$q.pid,$true)
      if ($matches.Count -eq 0) { throw 'window_missing' }
      if ($matches.Count -ne 1) { throw 'window_ambiguous' }
      $w = $matches[0]
      [DesktopNative]::Check($w)
    }
    if ($q.tool -eq 'desktop_screenshot') {
      $result = [DesktopNative]::Capture($w,[string]$q.monitor,[bool]$q.grid)
    } elseif ($q.tool -eq 'desktop_ui_tree') {
      $result = [DesktopNative]::UiTree($w,[int]$q.max_depth,[int]$q.max_nodes,[string]$q.filter)
    } elseif ($q.tool -eq 'desktop_window_control') {
      $accepted = switch ($q.action) {
        'focus' { [DesktopNative]::Focus($w) }
        'close' { [DesktopNative]::PostMessage($w.Handle,16,[IntPtr]::Zero,[IntPtr]::Zero) }
        'minimize' { [DesktopNative]::ShowWindowAsync($w.Handle,6) }
        'maximize' { [DesktopNative]::ShowWindowAsync($w.Handle,3) }
        'restore' { [DesktopNative]::ShowWindowAsync($w.Handle,9) }
      }
      if (-not $accepted) { throw 'window_denied' }
      $result=@{ requested=$q.action; pid=$w.Pid }
    } elseif ($q.tool -eq 'desktop_input') {
      $list = if ($q.batch) { @($q.batch) } else { @($q) }
      $done = 0
      $failure = $null
      foreach ($s in $list) {
        try {
          if ($done -gt 0) {
            # Un paso anterior puede haber navegado y cambiado el título: dentro del lote la ventana es la misma
            # si conserva su identificador y su proceso. Cada acción sigue exigiendo que esté al frente.
            $handle = $w.Handle; $owner = $w.Pid
            $same = @([DesktopNative]::Windows('','',0,$false) | Where-Object { $_.Handle -eq $handle -and $_.Pid -eq $owner })
            if ($same.Count -ne 1) { throw 'window_missing' }
            $w = $same[0]
          }
          if ($s.action -eq 'wait') { Start-Sleep -Milliseconds ([int]$s.ms) }
          elseif ($s.action -eq 'type') { [DesktopNative]::Keyboard($w,[string]$s.text,$null) }
          elseif ($s.action -eq 'hotkey') { [DesktopNative]::Keyboard($w,$null,[int[]]$s.key_codes) }
          elseif ($s.action -eq 'drag') { [DesktopNative]::Drag($w,$s.from_x,$s.from_y,$s.to_x,$s.to_y,$s.steps,[bool]$s.relative) }
          else { [DesktopNative]::MouseAction($w,$s.action,$s.x,$s.y,[int]$s.delta,[int]$s.dx,[bool]$s.relative) }
        } catch {
          if (-not $q.batch) { throw }
          $failure = ($_.Exception.GetBaseException().Message -replace '[\r\n]+', ' ').Trim()
          break
        }
        $done++
      }
      if ($q.batch) { $result=@{ done=$done; failure=$failure; pid=$w.Pid; title=$w.Title } }
      else { $result=@{ sent=$q.action; pid=$w.Pid } }
    } else { throw 'operation_unknown' }
  }
  [Console]::Write(($result | ConvertTo-Json -Compress -Depth 5))
} catch {
  $e=($_.Exception.GetBaseException().Message -replace '[\r\n]+', ' ').Trim()
  if ($e -cmatch '^[a-z_]{1,40}$') { [Console]::Write((@{error=$e} | ConvertTo-Json -Compress)) }
  else {
    if ($e.Length -gt 200) { $e = $e.Substring(0, 200) }
    [Console]::Error.WriteLine($e)
    exit 1
  }
}
`;

const command = Buffer.from(program, 'utf16le').toString('base64');
export const POWERSHELL_ARGS = Object.freeze(['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', command]);

const DESKTOP_ENV_KEYS = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC',
  'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA',
  'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'USERNAME',
  'COMPUTERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PSMODULEPATH',
]);

/** @returns {NodeJS.ProcessEnv} */
function minimalDesktopEnv(sourceEnv = process.env) {
  /** @type {NodeJS.ProcessEnv} */
  const out = {};
  for (const [k, v] of Object.entries(sourceEnv)) {
    if (v !== undefined && DESKTOP_ENV_KEYS.has(k.toUpperCase())) out[k] = v;
  }
  out.CLDESH_DESKTOP_HASH = nativeHash;
  out.CLDESH_DESKTOP_SOURCE = nativeSource;
  return out;
}

/** Un lote suma sus esperas y un margen por paso; lo demás conserva los 15 s de siempre. */
function desktopTimeout(request) {
  if (!Array.isArray(request?.batch)) return 15000;
  return request.batch.reduce((total, step) => total + 1000 + (step.action === 'wait' ? step.ms : 0), 15000);
}

export function runDesktop(request, signal, launch = execFile) {
  const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const input = JSON.stringify(request);
  return new Promise((resolve, reject) => {
    const child = launch(executable, POWERSHELL_ARGS, {
      windowsHide: true, shell: false, signal, timeout: desktopTimeout(request), maxBuffer: 24 * 1024 * 1024,
      env: minimalDesktopEnv(),
    }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
        reject(new Error(signal?.aborted ? 'Se canceló la operación de escritorio.' :
          detail ? `No se pudo completar la operación (${detail}).` :
          'No se pudo completar la operación. Comprueba que Windows PowerShell y un escritorio interactivo estén disponibles.'));
        return;
      }
      try { resolve(JSON.parse(String(stdout))); }
      catch { reject(new Error('Windows PowerShell no devolvió una respuesta de escritorio válida.')); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input, 'utf8');
  });
}
