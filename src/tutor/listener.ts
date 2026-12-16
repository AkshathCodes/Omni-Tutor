import { spawn } from "node:child_process";
import path from "node:path";
import { existsSync } from "node:fs";

const directory = path.join(process.env.LOCALAPPDATA ?? "", "Omni Tutor", "voice", "zipformer");
const python = path.join(directory, "env", "Scripts", "python.exe");
export const hasZipformer = !!process.env.LOCALAPPDATA && existsSync(python) &&
  ["encoder.onnx", "decoder.onnx", "joiner.onnx", "tokens.txt"].every(file => existsSync(path.join(directory, file)));

const zipformer = String.raw`import sys, base64, numpy as np, sherpa_onnx
engine = sherpa_onnx.OnlineRecognizer.from_transducer(
    tokens="tokens.txt", encoder="encoder.onnx", decoder="decoder.onnx",
    joiner="joiner.onnx", model_type="zipformer2", num_threads=2, sample_rate=16000)
# Run the first inference on a disposable silent stream before user audio.
probe = engine.create_stream()
probe.accept_waveform(16000, np.zeros(16000, dtype=np.float32))
if engine.is_ready(probe):
    engine.decode_stream(probe)
del probe
stream = engine.create_stream()
for line in sys.stdin.buffer:
    if line == b"!\n":
        stream = engine.create_stream()
        continue
    block = base64.b64decode(line)
    if block:
        stream.accept_waveform(16000, np.frombuffer(block, dtype="<i2").astype(np.float32) / 32768)
    else:
        stream.accept_waveform(16000, np.zeros(6400, dtype=np.float32))
        stream.input_finished()
    while engine.is_ready(stream):
        engine.decode_stream(stream)
    if not block:
        print(engine.get_result(stream).strip().lower(), flush=True)
        stream = engine.create_stream()
    del line, block`;

function launchZipformer() {
  const child = spawn(python, ["-I", "-u", "-c", zipformer],
    { cwd: directory, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const reset = () => {
    if (worker === child) worker = undefined;
    if (child.exitCode === null) child.kill();
  };
  child.stdin.on("error", reset);
  child.once("error", reset);
  child.once("close", reset);
  return child;
}
let worker: ReturnType<typeof launchZipformer> | undefined;
export function warmListener() {
  if (hasZipformer) worker ??= launchZipformer();
}
export function shutdownListener() {
  worker?.kill();
  worker = undefined;
}

const recognize = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new()
Add-Type -TypeDefinition @'
using System;
using System.IO;
public sealed class TutorAudio : MemoryStream {
  public TutorAudio() : base(992000) { }
  readonly Stream input = Console.OpenStandardInput();
  readonly byte[] block = new byte[6400];
  bool ended;
  public override long Length { get { return ended ? base.Length : 992000; } }
  public override int Read(byte[] data, int offset, int count) {
    long start = Position;
    while (!ended && base.Length < start + count && base.Length < 992000) {
      int n = input.Read(block, 0, block.Length);
      if (n == 0) { ended = true; break; }
      Position = base.Length;
      Write(block, 0, n);
    }
    Position = start;
    return base.Read(data, offset, count);
  }
}
'@
$audio = [TutorAudio]::new()
try {
  $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,
    [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono)
  $engine.SetInputToAudioStream($audio, $format)
  do {
    $result = $engine.Recognize()
    if ($result) { [Console]::WriteLine($result.Text) }
  } while ($result -and $audio.Position -lt $audio.Length)
} finally { $engine.Dispose(); $audio.Dispose() }
`;

// One bounded microphone turn. The renderer sends the same PCM on release so a
// failed stream can fall back to one local transcription without losing words.
export function startListener(useZipformer = hasZipformer) {
  const exe = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  if (useZipformer) warmListener();
  const child = useZipformer && worker ? worker : spawn(exe, ["-NoProfile", "-NonInteractive", "-Command", recognize],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], timeout: 40_000 });
  const neural = child === worker;
  let sent = 0;
  let output = "";
  let failed = false;
  let finishing = false;
  let resolve!: (result: string) => void;
  const result = new Promise<string>(done => { resolve = done; });
  const deadline = setTimeout(() => cancel(), 40_000);
  const settle = () => {
    clearTimeout(deadline);
    child.stdout.off("data", read);
    child.stdin.off("error", cancel);
    child.off("error", cancel);
    child.off("close", closed);
    resolve(failed ? "" : output.trim().replace(/\s+/g, " "));
  };
  const cancel = () => {
    failed = true;
    if (worker === child) worker = undefined;
    child.kill();
    settle();
  };
  const closed = (code: number | null) => code === 0 && !neural ? settle() : cancel();
  const read = (text: string) => {
    output += text;
    if (output.length > 8000) cancel();
    else if (neural && output.includes("\n")) settle();
  };
  child.stdin.on("error", cancel);
  child.stdout.setEncoding("utf8").on("data", read);
  child.once("error", cancel);
  child.once("close", closed);
  const send = (data: Buffer) => child.stdin.write(neural ? data.toString("base64") + "\n" : data);
  return {
    cancel() {
      // Before finalization no reply can be outstanding. Discard only the
      // active stream so the next press can reuse the loaded networks.
      if (neural && !finishing && !failed && child === worker) {
        failed = true;
        child.stdin.write("!\n");
        settle();
      } else cancel();
    },
    push(chunk: ArrayBuffer) {
      if (failed || !chunk.byteLength || chunk.byteLength % 2 || chunk.byteLength > 32000 ||
          sent + chunk.byteLength > 32000 * 31) return cancel();
      sent += chunk.byteLength;
      send(Buffer.from(chunk));
    },
    async finish(pcm: ArrayBuffer, signal: AbortSignal) {
      finishing = true;
      if (failed || signal.aborted || sent > pcm.byteLength) { cancel(); return ""; }
      signal.addEventListener("abort", cancel, { once: true });
      const timer = setTimeout(cancel, 5000);
      try {
        if (sent < pcm.byteLength) send(Buffer.from(pcm, sent));
        if (neural) child.stdin.write("\n");
        else child.stdin.end();
        return await result;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
      }
    },
  };
}
