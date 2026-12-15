import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { desktopCapturer, screen } from "electron";
import { sameBounds, type Bounds, type Frame } from "./contracts";
import { pcmToWav } from "../services/transcription/wav";

const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows",
  "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const holdShortcut = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class TutorHotkey {
  [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  private const int Ctrl = 0x11, LeftCtrl = 0xA2, RightCtrl = 0xA3, LeftAlt = 0xA4;
  private static bool Pressed(int key) { return GetAsyncKeyState(key) < 0; }
  private static bool AnotherKeyIsDown() {
    if (Pressed(0x10)) return true; // Shift
    for (int key = 0x20; key <= 0xFE; key++) {
      if (key != LeftCtrl && key != RightCtrl && key != LeftAlt && Pressed(key)) return true;
    }
    return false;
  }
  public static void Watch(int parentId) {
    using (var parent = Process.GetProcessById(parentId)) {
      Console.WriteLine("ready");
      var hold = new Stopwatch();
      bool held = false, blocked = true;
      while (!parent.HasExited) {
        // Left Alt avoids the synthetic Ctrl + Right Alt chord used for AltGr.
        if (!Pressed(Ctrl) || !Pressed(LeftAlt)) {
          blocked = false;
          hold.Reset();
          if (held) {
            held = false;
            Console.WriteLine("up");
          }
        } else if (!held && !blocked) {
          if (AnotherKeyIsDown()) blocked = true;
          else if (!hold.IsRunning) hold.Start();
          else if (hold.ElapsedMilliseconds >= 220) {
            held = true;
            IntPtr window = GetForegroundWindow();
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner != 0) Console.WriteLine("down " + window.ToInt64() + " " + owner);
          }
        }
        Thread.Sleep(20);
      }
    }
  }
}
"@
[TutorHotkey]::Watch([int][Console]::ReadLine())
`;

export function watchHotkey(callbacks: {
  availability: (available: boolean) => void; down: (target: WindowIdentity) => void; up: () => void;
}): () => void {
  if (process.platform !== "win32") return () => {};
  const child = spawn(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand",
    Buffer.from(holdShortcut, "utf16le").toString("base64")],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  child.stdin.on("error", () => {});
  child.stdin.end(String(process.pid) + "\n");
  const lines = createInterface({ input: child.stdout });
  const reset = () => { callbacks.up(); callbacks.availability(false); };
  child.once("error", reset);
  child.once("exit", reset);
  lines.on("line", line => {
    if (line === "ready") callbacks.availability(true);
    else if (line === "up") callbacks.up();
    else {
      const match = /^down (\d+) (\d+)$/.exec(line);
      if (match) callbacks.down({ handle: match[1], owner: Number(match[2]) });
    }
  });
  return () => { lines.close(); child.kill(); };
}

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
  [StructLayout(LayoutKind.Sequential)]
  public struct Point { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(IntPtr h, out uint affinity);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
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
  $class = [Text.StringBuilder]::new(256)
  [void][TutorWindow]::GetClassName($Handle, $class, $class.Capacity)
  if ($class.ToString() -in @('Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Progman', 'WorkerW')) { return }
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
$labelBounds = $null
$labelId = $null
function Test-SameTarget($before, $after) {
  return $after -and $after.owner -eq $before.owner -and
    $after.physical.x -eq $before.physical.x -and $after.physical.y -eq $before.physical.y -and
    $after.physical.width -eq $before.physical.width -and $after.physical.height -eq $before.physical.height
}
function Test-VisibleRegion([IntPtr]$hwnd, $rect, $region) {
  $point = [TutorWindow+Point]::new()
  foreach ($y in 0.06, 0.27, 0.5, 0.73, 0.94) {
    $point.Y = [int][Math]::Floor($rect.y + $rect.height * ($region.y + $region.height * $y))
    foreach ($x in 0.06, 0.27, 0.5, 0.73, 0.94) {
      $point.X = [int][Math]::Floor($rect.x + $rect.width * ($region.x + $region.width * $x))
      if ([TutorWindow]::GetAncestor([TutorWindow]::WindowFromPoint($point), 2) -ne $hwnd) { return $false }
    }
  }
  return $true
}
if ($request.kind -eq 'window') {
  $hwnd = [IntPtr]([long]$request.handle)
  $target = Get-Target $hwnd
  $affinity = [uint32]0
  if (!$target -or $target.owner -ne $request.owner -or
      ([TutorWindow]::GetWindowDisplayAffinity($hwnd, [ref]$affinity) -and $affinity)) { throw 'Unavailable window' }
  if ($request.foreground -and [TutorWindow]::GetForegroundWindow() -ne $hwnd) { throw 'Window is not foreground' }
  if ($request.visibleRegion -and !(Test-VisibleRegion $hwnd $target.physical $request.visibleRegion)) { throw 'Drawing region is covered' }
  $real = [TutorWindow+Rect]::new()
  if (![TutorWindow]::GetWindowRect($hwnd, [ref]$real)) { throw 'Missing window rectangle' }
  $rect = @{ x = $real.Left; y = $real.Top; width = ($real.Right - $real.Left); height = ($real.Bottom - $real.Top) }
  $title = [Text.StringBuilder]::new(512)
  [void][TutorWindow]::GetWindowText($hwnd, $title, $title.Capacity)
  $name = $title.ToString()
  if ($request.label) {
    try {
      Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
      $root = [Windows.Automation.AutomationElement]::FromHandle($hwnd)
      $condition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::NameProperty, $request.label,
        [Windows.Automation.PropertyConditionFlags]::IgnoreCase)
      $elements = $root.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
      if ($root.Current.ProcessId -eq $target.owner -and $elements.Count -eq 1 -and !$elements[0].Current.IsOffscreen) {
        $bounds = $elements[0].Current.BoundingRectangle
        if ($bounds.Width -gt 0 -and $bounds.Height -gt 0 -and
            $bounds.Left -ge $target.physical.x -and $bounds.Top -ge $target.physical.y -and
            $bounds.Right -le ($target.physical.x + $target.physical.width) -and
            $bounds.Bottom -le ($target.physical.y + $target.physical.height)) {
          $labelId = $elements[0].GetRuntimeId() -join ":"
          $labelBounds = @{
            x = ($bounds.Left - $target.physical.x) / $target.physical.width
            y = ($bounds.Top - $target.physical.y) / $target.physical.height
            width = $bounds.Width / $target.physical.width
            height = $bounds.Height / $target.physical.height
          }
        }
      }
    } catch {
      # Some apps do not expose a readable accessibility tree.
    }
  }
  if ($request.anchorOnly) {
    if (!$labelId -or $labelId -ne $request.labelId -or
        !(Test-SameTarget $target (Get-Target $hwnd)) -or
        !(Test-VisibleRegion $hwnd $target.physical $labelBounds)) { throw 'Anchor is unavailable' }
    $target | Add-Member -NotePropertyName labelBounds -NotePropertyValue $labelBounds
    $target | ConvertTo-Json -Compress
    return
  }
  if ($request.verifyOnly) {
    $target | ConvertTo-Json -Compress
    return
  }
}
if ($rect.width -lt 1 -or $rect.height -lt 1 -or $rect.width * $rect.height -gt 50000000) { throw 'Unsupported capture size' }
$bitmap = [Drawing.Bitmap]::new($rect.width, $rect.height, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$memory = [IO.MemoryStream]::new()
try {
  $physical = $rect
  if ($request.kind -eq 'window') {
    $dc = $graphics.GetHdc()
    try {
      # PW_RENDERFULLCONTENT includes the composited content of apps such as Windows Terminal.
      $rendered = [TutorWindow]::PrintWindow($hwnd, $dc, 2) -or [TutorWindow]::PrintWindow($hwnd, $dc, 0)
    }
    finally { $graphics.ReleaseHdc($dc) }
    if (!(Test-SameTarget $target (Get-Target $hwnd))) { throw 'Window changed' }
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
    if ($colors.Count -ge 2 -and ($request.kind -ne 'window' -or $rendered)) {
      $result.Save($memory, [Drawing.Imaging.ImageFormat]::Jpeg)
    }
    if ($request.foreground -and [TutorWindow]::GetForegroundWindow() -ne $hwnd) { throw 'Window lost foreground' }
    if (($request.foreground -or $request.label -or $request.visibleRegion) -and !(Test-SameTarget $target (Get-Target $hwnd))) { throw 'Window changed' }
    if ($request.visibleRegion -and !(Test-VisibleRegion $hwnd $target.physical $request.visibleRegion)) { throw 'Drawing region became covered' }
    [pscustomobject]@{
      name = $name; physical = $physical; width = $result.Width; height = $result.Height
      jpeg = [Convert]::ToBase64String($memory.ToArray()); labelBounds = $labelBounds; labelId = $labelId
    } | ConvertTo-Json -Compress
  } finally { $result.Dispose() }
} finally { $graphics.Dispose(); $bitmap.Dispose(); $memory.Dispose() }
`;

const speakScript = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
  $female = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Gender -eq 'Female' }
  $voice = $female | Where-Object { $_.VoiceInfo.Culture.Name -eq $synth.Voice.Culture.Name } | Select-Object -First 1
  if (!$voice) { $voice = $female | Select-Object -First 1 }
  if ($voice) { $synth.SelectVoice($voice.VoiceInfo.Name) }
  $mode = [Console]::ReadLine()
  $text = [Console]::In.ReadToEnd()
  if ($mode -eq 'guided') {
    $culture = $synth.Voice.Culture.Name
    $lines = [regex]::Split($text, '(?<=[.!?])\s+(?=[\p{Lu}\d])')
    $phrases = for ($i = 0; $i -lt $lines.Count; $i++) {
      $line = [Security.SecurityElement]::Escape($lines[$i])
      $rate = if ($i -eq 0) { '-6%' } elseif ($lines[$i].Length -gt 115) { '-8%' } else { '+0%' }
      '<prosody rate="' + $rate + '">' + $line + '</prosody>'
    }
    $ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="' + $culture + '">' +
      ($phrases -join '<break time="220ms"/>') + '</speak>'
    [Console]::WriteLine("playing")
    $synth.SpeakSsml($ssml)
  } else {
    [Console]::WriteLine("playing")
    $synth.Speak($text)
  }
} finally { $synth.Dispose() }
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

function runScript(script: string, input: string, signal: AbortSignal, timeout: number, onStart?: (durationMs?: number, startedAtMs?: number) => void): Promise<string> {
  signal.throwIfAborted();
  if (process.platform !== "win32") return Promise.reject(Error("This feature requires Windows."));
  return new Promise((resolve, reject) => {
    const child = execFile(powershell,
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { signal, timeout, windowsHide: true, maxBuffer: 4_000_000 },
      (error, stdout, stderr) => error ? reject(Object.assign(error, { stderr })) : resolve(stdout.trim()));
    child.stdin?.on("error", () => {});
    if (onStart && child.stdout) createInterface({ input: child.stdout }).once("line", line => {
      if (line.startsWith("playing") && !signal.aborted) {
        const duration = /^playing ([\d.]+)$/.exec(line);
        onStart(duration ? Number(duration[1]) : undefined);
      }
    });
    child.stdin?.end(input + "\n", "utf8");
  });
}

export type WindowIdentity = { handle: string; owner: number };
type WindowTarget = WindowIdentity & { physical: Bounds };
export type ScreenTarget = { kind: "window"; target: WindowIdentity } |
  { kind: "display"; target: number };
export type Capture = Frame & {
  source: ScreenTarget;
  name: string;
  jpeg: string;
  fingerprint: string;
  bounds: Bounds | null;
  labelBounds: Bounds | null;
  labelId?: string | null;
};

export async function getTarget(
  signal: AbortSignal, handle?: string,
): Promise<WindowTarget | null> {
  const result = await runScript(getWindow, handle ?? "", signal, 4500);
  if (!result) return null;
  const found = JSON.parse(result) as WindowTarget;
  return found.owner === process.pid ? null : found;
}

export async function takeCapture(source: ScreenTarget, signal: AbortSignal,
  options?: { foreground?: boolean; label?: string; visibleRegion?: Bounds }): Promise<Capture> {
  const display = source.kind === "display" ? screen.getAllDisplays().find(item => item.id === source.target) : null;
  if (source.kind === "display" && !display) throw Error("That display is no longer available.");
  const selected = source.kind === "window"
    ? { kind: "window" as const, handle: source.target.handle, owner: source.target.owner, ...options }
    : { kind: "display" as const, bounds: screen.dipToScreenRect(null, display!.bounds) };

  const reply = await runScript(screenshot, JSON.stringify(selected), signal, 10000).catch(error => {
    signal.throwIfAborted();
    throw Error("Windows could not capture that surface. Check that it is visible and unchanged.", { cause: error });
  });
  const shot = JSON.parse(reply) as {
    name: string; width: number; height: number; physical: Bounds; jpeg: string; labelBounds: Bounds | null; labelId?: string | null;
  };
  signal.throwIfAborted();

  if (!shot.jpeg) {
    if (selected.kind !== "window" || options?.label || options?.visibleRegion) {
      throw Error("Windows returned a blank capture.");
    }
    const sources = await desktopCapturer.getSources({
      types: ["window"], thumbnailSize: { width: 1568, height: 1568 },
    });
    signal.throwIfAborted();
    const thumbnail = sources.find(item => item.id.split(":").slice(0, 2).join(":") ===
      `window:${selected.handle}`)?.thumbnail;
    if (!thumbnail || thumbnail.isEmpty()) throw Error("Windows returned a blank capture.");
    const { width, height } = thumbnail.getSize();
    const pixels = thumbnail.toBitmap();
    const first = pixels.readUInt32LE(0) & 0xffffff;
    const hasContent = pixels.some((_byte, index) =>
      index % 4 === 0 && (pixels.readUInt32LE(index) & 0xffffff) !== first);
    if (!hasContent) throw Error("Windows returned a blank capture.");
    const verified = JSON.parse(await runScript(screenshot,
      JSON.stringify({ ...selected, verifyOnly: true }), signal, 4500)) as WindowTarget;
    signal.throwIfAborted();
    if (!sameBounds(verified.physical, shot.physical)) throw Error("The window changed during capture.");
    const jpeg = thumbnail.toJPEG(85).toString("base64");
    // Alternate capture providers may include different window borders.
    return {
      id: randomUUID(), capturedAt: Date.now(), name: shot.name || "Study window", source,
      size: { width, height }, bounds: null, labelBounds: null, jpeg,
      fingerprint: createHash("sha256").update(jpeg).digest("hex"),
    };
  }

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
    size: { width: shot.width, height: shot.height }, bounds, labelBounds: shot.labelBounds, labelId: shot.labelId,
    jpeg: shot.jpeg, fingerprint: createHash("sha256").update(shot.jpeg).digest("hex"),
  };
}

export async function resolveWindowAnchor(target: WindowIdentity, label: string, labelId: string,
  signal: AbortSignal): Promise<{ bounds: Bounds; region: Bounds } | null> {
  const request = { kind: "window", ...target, label, labelId, anchorOnly: true };
  const reply = await runScript(screenshot, JSON.stringify(request), signal, 4500).catch(error => {
    signal.throwIfAborted();
    throw Error("Windows could not verify the annotation anchor.", { cause: error });
  });
  const result = JSON.parse(reply) as WindowTarget & { labelBounds: Bounds };
  signal.throwIfAborted();
  const bounds = screen.screenToDipRect(null, result.physical);
  const area = screen.getDisplayMatching(bounds).bounds;
  if (bounds.x < area.x || bounds.y < area.y ||
      bounds.x + bounds.width > area.x + area.width ||
      bounds.y + bounds.height > area.y + area.height) return null;
  return { bounds, region: result.labelBounds };
}

const kokoroWorker = String.raw`import io, json, queue, sys, threading, time, winsound, soundfile
from kokoro_onnx import Kokoro
voice = Kokoro(sys.argv[1], sys.argv[2])
ready = {}
playback = queue.Queue(maxsize=1)

def play_audio():
    while True:
        key, audio, duration = playback.get()
        try:
            print("playing " + key + " " + str(duration) + " " + str(time.time_ns() // 1000000), flush=True)
            winsound.PlaySound(audio, winsound.SND_MEMORY)
            print("played " + key, flush=True)
        except Exception:
            print("failed " + key, flush=True)

threading.Thread(target=play_audio, daemon=True).start()
for line in sys.stdin.buffer:
    request = json.loads(line)
    key = request["id"]
    if request["type"] == "discard":
        ready.pop(key, None)
    elif request["type"] == "prepare":
        try:
            samples, rate = voice.create(request["text"], voice="af_heart", speed=request["speed"], lang="en-us")
            with io.BytesIO() as buffer:
                soundfile.write(buffer, samples, rate, format="WAV", subtype="PCM_16")
                ready[key] = (buffer.getvalue(), samples.shape[0] * 1000 / rate)
        except Exception:
            ready.pop(key, None)
    elif request["type"] == "play":
        item = ready.pop(key, None)
        if item:
            playback.put((key, *item))
        else:
            print("failed " + key, flush=True)`;

type SpeechItem = { id: string; text: string; slow: boolean; signal: AbortSignal; start?: (durationMs?: number, startedAtMs?: number) => void };
type VoiceWorker = { prepare: (text: string, slow: boolean, signal: AbortSignal) => void; play: (text: string, slow: boolean, signal: AbortSignal, onStart?: (durationMs?: number, startedAtMs?: number) => void) => Promise<void>; discard: (signal: AbortSignal) => void; close: () => void };
let voiceWorker: VoiceWorker | undefined;
let voiceWorkerIdle: NodeJS.Timeout | undefined;
const preparedSpeech: SpeechItem[] = [];
const voiceWorkerIdleMs = 30_000;

export function warmSpeech(signal: AbortSignal): void {
  if (signal.aborted || voiceWorker || !process.env.LOCALAPPDATA) return;
  const directory = path.join(process.env.LOCALAPPDATA, "Omni Tutor", "voice", "kokoro");
  const python = path.join(directory, "env", "Scripts", "python.exe");
  const model = path.join(directory, "kokoro-v1.0.onnx");
  const voices = path.join(directory, "voices-v1.0.bin");
  if (![python, model, voices].every(file => existsSync(file))) return;

  const child = spawn(python, ["-I", "-u", "-c", kokoroWorker, model, voices],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const replies = createInterface({ input: child.stdout });
  let closed = false;
  let pending: { item: SpeechItem; finish: (error?: Error) => void } | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    pending?.finish(Error("Kokoro playback failed."));
    replies.close();
    child.kill();
    preparedSpeech.splice(0, preparedSpeech.length);
    if (voiceWorker?.close === close) voiceWorker = undefined;
  };
  child.once("error", close);
  child.once("exit", close);
  child.stdin.on("error", close);
  replies.on("line", line => {
    const fields = line.split(" ");
    if (fields[0] === "playing" && pending?.item.id === fields[1]) {
      const duration = Number(fields[2]);
      const startedAtMs = Number(fields[3]);
      pending.item.start?.(Number.isFinite(duration) ? duration : undefined,
        Number.isFinite(startedAtMs) ? startedAtMs : undefined);
    }
    if (fields[0] === "played" && pending?.item.id === fields[1]) pending.finish();
    if (fields[0] === "failed") {
      const prepared = preparedSpeech.findIndex(item => item.id === fields[1]);
      if (prepared !== -1) preparedSpeech.splice(prepared, 1);
      if (pending?.item.id === fields[1]) pending.finish(Error("Kokoro synthesis failed."));
    }
  });
  const makeItem = (text: string, slow: boolean, signal: AbortSignal, start?: (durationMs?: number) => void): SpeechItem => ({
    id: randomUUID(), text: text.trim(), slow, signal, start,
  });
  const enqueue = (item: SpeechItem) => {
    if (closed) return;
    // The active clip is owned by pending. Only lookahead belongs in preparedSpeech.
    child.stdin.write(JSON.stringify({ type: "prepare", id: item.id, text: item.text, speed: item.slow ? 0.95 : 1.05 }) + "\n", "utf8");
  };
  voiceWorker = { close, prepare: (text, slow, signal) => {
    if (closed || signal.aborted || preparedSpeech.length >= 1) return;
    if (voiceWorkerIdle) clearTimeout(voiceWorkerIdle);
    voiceWorkerIdle = undefined;
    const item = makeItem(text, slow, signal);
    preparedSpeech.push(item);
    enqueue(item);
  }, discard: signal => {
    for (let index = preparedSpeech.length - 1; index >= 0; index--) {
      const item = preparedSpeech[index];
      if (item.signal === signal) {
        child.stdin.write(JSON.stringify({ type: "discard", id: item.id }) + "\n", "utf8");
        preparedSpeech.splice(index, 1);
      }
    }
  }, play: (text, slow, signal, onStart) => new Promise<void>((resolve, reject) => {
    if (closed || pending) { reject(Error("Kokoro playback is unavailable.")); return; }
    if (signal.aborted) { reject(signal.reason); return; }
    if (voiceWorkerIdle) clearTimeout(voiceWorkerIdle);
    voiceWorkerIdle = undefined;
    const item = preparedSpeech.find(candidate => candidate.text === text.trim() && candidate.slow === slow && candidate.signal === signal)
      ?? makeItem(text, slow, signal, onStart);
    item.start = onStart;
    const preparedIndex = preparedSpeech.indexOf(item);
    if (preparedIndex === -1) enqueue(item);
    else preparedSpeech.splice(preparedIndex, 1);
    const timeout = setTimeout(close, 45_000);
    const abort = () => close();
    signal.addEventListener("abort", abort, { once: true });
    pending = { item, finish: error => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      pending = undefined;
      if (error) reject(error);
      else resolve();
    } };
    child.stdin.write(JSON.stringify({ type: "play", id: item.id }) + "\n", "utf8");
  }) };
}

export function prepareSpeech(text: string, signal: AbortSignal, slow = false): void {
  if (signal.aborted || !text.trim()) return;
  warmSpeech(signal);
  voiceWorker?.prepare(text, slow, signal);
}

export function closeSpeech(signal: AbortSignal): void {
  if (voiceWorkerIdle) clearTimeout(voiceWorkerIdle);
  voiceWorkerIdle = undefined;
  if (signal.aborted) voiceWorker?.close();
  else if (voiceWorker) {
    voiceWorker.discard(signal);
    voiceWorkerIdle = setTimeout(() => {
      voiceWorkerIdle = undefined;
      voiceWorker?.close();
    }, voiceWorkerIdleMs);
  }
}

export async function speak(text: string, signal: AbortSignal, slow = false, onStart?: (durationMs?: number, startedAtMs?: number) => void): Promise<void> {
  signal.throwIfAborted();
  warmSpeech(signal);
  try {
    const worker = voiceWorker;
    if (worker) {
      try {
        await worker.play(text.trim(), slow, signal, onStart);
        return;
      } catch {
        signal.throwIfAborted();
      }
    }
    await runScript(speakScript, (slow ? "guided" : "plain") + "\n" + text, signal, 45_000, onStart);
  } finally {
    if (!preparedSpeech.length) closeSpeech(signal);
  }
}

type WhisperFiles = { executable: string; model: string };

export function findWhisper(directory: string): WhisperFiles | undefined {
  if (process.platform !== "win32" || process.arch !== "x64") return;
  const executable = path.join(directory, "whisper-1.8.3", "whisper-cli.exe");
  const model = path.join(directory, "ggml-tiny.en-q5_1.bin");
  if (existsSync(executable) && existsSync(model)) return { executable, model };
}

export function transcribeWhisper(wav: Buffer, signal: AbortSignal, files: WhisperFiles): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    // This CLI version treats stdin's "-" as an output path by default and disables its transcript callback.
    // A placeholder restores the callback. With no output format requested, the CLI writes no file.
    const child = execFile(files.executable, ["--model", files.model, "--file", "-", "--language", "en",
      "--no-gpu", "--threads", "4", "--beam-size", "1", "--best-of", "1",
      "--no-fallback", "--no-timestamps", "--no-prints", "--output-file", "unused"],
    { cwd: path.dirname(files.executable), signal, timeout: 15_000, windowsHide: true, maxBuffer: 64_000 },
    (error, stdout) => {
      if (error) { reject(Error("Local Whisper transcription failed.")); return; }
      const text = stdout.replace(/\[(?:BLANK_AUDIO|SILENCE)\]/gi, "").replace(/\s+/g, " ").trim();
      resolve(text);
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(wav);
  });
}

export async function transcribe(pcm: ArrayBuffer, signal: AbortSignal, whisper?: WhisperFiles): Promise<string> {
  signal.throwIfAborted();
  // Skip silence without starting either recognizer. Require three 20 ms frames above the noise floor.
  const samples = new Int16Array(pcm);
  let audible = 0;
  for (let start = 0; start + 320 <= samples.length && audible < 3; start += 320) {
    let energy = 0;
    for (let i = start; i < start + 320; i++) energy += samples[i] ** 2;
    if (energy >= 320 * 64 ** 2) audible++;
  }
  if (audible < 3) return "";
  const wav = pcmToWav(Buffer.from(pcm));
  if (whisper) {
    try { return await transcribeWhisper(wav, signal, whisper); }
    catch { signal.throwIfAborted(); }
  }
  return (await runScript(recognize, wav.toString("base64"), signal, 30_000)).replace(/\s+/g, " ");
}
