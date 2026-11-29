import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { screen } from "electron";
import { sameBounds, type Bounds, type Frame } from "./contracts";
import { pcmToWav } from "../services/transcription/wav";

const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows",
  "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const windowApi = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class TutorWindow {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr h, out uint affinity);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out Rect r, int s);
}
"@
[void][TutorWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))
function Get-Target([IntPtr]$Handle) {
  $owner = [uint32]0
  $rect = [TutorWindow+Rect]::new()
  [void][TutorWindow]::GetWindowThreadProcessId($Handle, [ref]$owner)
  if (!$owner -or ![TutorWindow]::IsWindowVisible($Handle) -or [TutorWindow]::IsIconic($Handle) -or
      [TutorWindow]::DwmGetWindowAttribute($Handle, 9, [ref]$rect, 16) -ne 0 -or
      $rect.Right -le $rect.Left -or $rect.Bottom -le $rect.Top) { return }
  [pscustomobject]@{ handle = $Handle.ToInt64().ToString(); owner = $owner; physical = @{
    x = $rect.Left; y = $rect.Top; width = ($rect.Right - $rect.Left); height = ($rect.Bottom - $rect.Top)
  } }
}
`;

const getWindow = windowApi + String.raw`
$handle = [Console]::ReadLine()
$hwnd = if ($handle -match '^\d+$') { [IntPtr]([long]$handle) } else { [TutorWindow]::GetForegroundWindow() }
$target = Get-Target $hwnd
if ($target) { $target | ConvertTo-Json -Compress }
`;

const screenshot = windowApi + String.raw`
Add-Type -AssemblyName System.Drawing
$request = [Console]::ReadLine() | ConvertFrom-Json
$rect = $request.bounds
$name = 'Display'
if ($request.kind -eq 'window') {
  $hwnd = [IntPtr]([long]$request.handle)
  $target = Get-Target $hwnd
  $affinity = [uint32]0
  if (!$target -or $target.owner -ne $request.owner -or
      ([TutorWindow]::GetWindowDisplayAffinity($hwnd, [ref]$affinity) -and $affinity)) { throw 'Unavailable window' }
  $real = [TutorWindow+Rect]::new()
  if (![TutorWindow]::GetWindowRect($hwnd, [ref]$real)) { throw 'Missing window rectangle' }
  $rect = @{ x = $real.Left; y = $real.Top; width = ($real.Right - $real.Left); height = ($real.Bottom - $real.Top) }
  $title = [Text.StringBuilder]::new(512)
  [void][TutorWindow]::GetWindowText($hwnd, $title, $title.Capacity)
  $name = $title.ToString()
}
if ($rect.width -lt 1 -or $rect.height -lt 1 -or $rect.width * $rect.height -gt 50000000) { throw 'Unsupported capture size' }
$bitmap = [Drawing.Bitmap]::new($rect.width, $rect.height, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$memory = [IO.MemoryStream]::new()
try {
  $physical = $rect
  if ($request.kind -eq 'window') {
    $dc = $graphics.GetHdc()
    try { if (![TutorWindow]::PrintWindow($hwnd, $dc, 0)) { throw 'Capture unavailable' } }
    finally { $graphics.ReleaseHdc($dc) }
    $latest = Get-Target $hwnd
    if (!$latest -or $latest.owner -ne $target.owner -or
        $latest.physical.x -ne $target.physical.x -or $latest.physical.y -ne $target.physical.y -or
        $latest.physical.width -ne $target.physical.width -or $latest.physical.height -ne $target.physical.height) { throw 'Window changed' }
    $physical = $target.physical
  } else {
    $graphics.CopyFromScreen($rect.x, $rect.y, 0, 0, $bitmap.Size, [Drawing.CopyPixelOperation]::SourceCopy)
  }
  $crop = [Drawing.Rectangle]::new(($physical.x - $rect.x), ($physical.y - $rect.y), $physical.width, $physical.height)
  if ($crop.Left -lt 0 -or $crop.Top -lt 0 -or $crop.Right -gt $bitmap.Width -or $crop.Bottom -gt $bitmap.Height) { throw 'Capture geometry changed' }
  $graphics.Dispose()
  $ratio = [Math]::Min(1.0, 1568.0 / [Math]::Max($crop.Width, $crop.Height))
  $result = [Drawing.Bitmap]::new([Math]::Max(1,[int]($crop.Width * $ratio)), [Math]::Max(1,[int]($crop.Height * $ratio)))
  try {
    $scaled = [Drawing.Graphics]::FromImage($result)
    try {
      $scaled.DrawImage($bitmap, [Drawing.Rectangle]::new(0,0,$result.Width,$result.Height), $crop, [Drawing.GraphicsUnit]::Pixel)
    } finally { $scaled.Dispose() }
    $colors = @{}
    for ($y = 1; $y -lt 8; $y++) {
      for ($x = 1; $x -lt 8; $x++) {
        $color = $result.GetPixel([int][Math]::Floor($x * $result.Width / 8), [int][Math]::Floor($y * $result.Height / 8))
        $colors[$color.ToArgb()] = $true
      }
    }
    if ($colors.Count -lt 2) { throw 'Capture returned a blank image' }
    $result.Save($memory, [Drawing.Imaging.ImageFormat]::Jpeg)
    [pscustomobject]@{
      name = $name; physical = $physical; width = $result.Width; height = $result.Height
      jpeg = [Convert]::ToBase64String($memory.ToArray())
    } | ConvertTo-Json -Compress
  } finally { $result.Dispose() }
} finally { $graphics.Dispose(); $bitmap.Dispose(); $memory.Dispose() }
`;

const speakScript = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try { $synth.Speak([Console]::In.ReadToEnd()) } finally { $synth.Dispose() }
`;

const recognize = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$speech = [System.Speech.Recognition.SpeechRecognitionEngine]::new()
$audio = [IO.MemoryStream]::new([Convert]::FromBase64String([Console]::ReadLine()))
try {
  $speech.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $speech.SetInputToWaveStream($audio)
  $result = $speech.Recognize()
  if ($result) { [Console]::WriteLine($result.Text) }
} finally { $speech.Dispose(); $audio.Dispose() }
`;

function runScript(script: string, input: string, signal: AbortSignal, timeout: number): Promise<string> {
  signal.throwIfAborted();
  if (process.platform !== "win32") return Promise.reject(Error("This feature requires Windows."));
  return new Promise((resolve, reject) => {
    const child = execFile(powershell,
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { signal, timeout, windowsHide: true, maxBuffer: 4_000_000 },
      (error, stdout) => error ? reject(error) : resolve(stdout.trim()));
    child.stdin?.on("error", () => {});
    child.stdin?.end(input + "\n", "utf8");
  });
}

type WindowTarget = { handle: string; owner: number; physical: Bounds };
export type ScreenTarget = { kind: "window"; target: WindowTarget } |
  { kind: "display"; target: number };
export type Capture = Frame & {
  source: ScreenTarget;
  name: string;
  jpeg: string;
  fingerprint: string;
  bounds: Bounds | null;
};

export async function getTarget(
  signal: AbortSignal, handle?: string,
): Promise<WindowTarget | null> {
  const result = await runScript(getWindow, handle ?? "", signal, 4500);
  if (!result) return null;
  const found = JSON.parse(result) as WindowTarget;
  return found.owner === process.pid ? null : found;
}

export async function takeCapture(source: ScreenTarget, signal: AbortSignal): Promise<Capture> {
  const display = source.kind === "display" ? screen.getAllDisplays().find(item => item.id === source.target) : null;
  if (source.kind === "display" && !display) throw Error("That display is no longer available.");
  const selected = source.kind === "window"
    ? { kind: "window", handle: source.target.handle, owner: source.target.owner }
    : { kind: "display", bounds: screen.dipToScreenRect(null, display!.bounds) };

  const reply = await runScript(screenshot, JSON.stringify(selected), signal, 10000).catch(error => {
    signal.throwIfAborted();
    throw Error("Windows could not capture that surface. Check that it is visible and unchanged.", { cause: error });
  });
  const shot = JSON.parse(reply) as { name: string; width: number; height: number; physical: Bounds; jpeg: string };
  signal.throwIfAborted();

  let bounds = display?.bounds ?? null;
  if (display) {
    const current = screen.getAllDisplays().find(item => item.id === display.id);
    if (!current || !sameBounds(current.bounds, display.bounds) ||
        current.scaleFactor !== display.scaleFactor) throw Error("The display changed during capture.");
  } else {
    const position = screen.screenToDipRect(null, shot.physical);
    const overlaps = screen.getAllDisplays().filter(item =>
      position.x < item.bounds.x + item.bounds.width && position.x + position.width > item.bounds.x &&
      position.y < item.bounds.y + item.bounds.height && position.y + position.height > item.bounds.y);
    bounds = overlaps.length === 1 ? position : null;
  }
  return {
    id: randomUUID(), capturedAt: Date.now(), name: display?.label || shot.name || "Study window", source,
    size: { width: shot.width, height: shot.height }, bounds,
    jpeg: shot.jpeg, fingerprint: createHash("sha256").update(shot.jpeg).digest("hex"),
  };
}

export async function speak(text: string, signal: AbortSignal): Promise<void> {
  await runScript(speakScript, text, signal, 30_000);
}

export async function transcribe(pcm: ArrayBuffer, signal: AbortSignal): Promise<string> {
  const encoded = pcmToWav(Buffer.from(pcm)).toString("base64");
  return (await runScript(recognize, encoded, signal, 30_000)).replace(/\s+/g, " ");
}
