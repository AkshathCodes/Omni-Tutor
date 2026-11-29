// Desktop-independent test of the Windows speech backend using synthetic speech.
const assert = require('node:assert/strict');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const load = Module._load;
Module._load = function (specifier, ...args) {
  return specifier === 'electron' ? {} : load.call(this, specifier, ...args);
};
const { findWhisper, transcribe, transcribeWhisper } = require('../dist/tutor/windows');
Module._load = load;

async function verify() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'omni-speech-fixture-'));
  const wave = path.join(directory, 'fixture.wav');
  const script = [
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech",
    '$speaker=[System.Speech.Synthesis.SpeechSynthesizer]::new()',
    '$sample = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,',
    ' [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
    '$speaker.SetOutputToWaveFile($env:OMNI_SPEECH_FIXTURE, $sample)',
    "$speaker.Speak('This is a test of the local tutor'); $speaker.Dispose()",
  ].join('\n');
  try {
    const executable = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    execFileSync(executable, ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, env: { ...process.env, OMNI_SPEECH_FIXTURE: wave },
    });
    const bytes = await fs.readFile(wave);
    let offset = 12;
    while (offset + 8 < bytes.length && bytes.toString('ascii', offset, offset + 4) !== 'data') {
      const size = bytes.readUInt32LE(offset + 4);
      offset += 8 + size + (size % 2);
    }
    assert.equal(bytes.toString('ascii', offset, offset + 4), 'data');
    const count = bytes.readUInt32LE(offset + 4);
    const pcm = Uint8Array.from(bytes.subarray(offset + 8, offset + 8 + count)).buffer;
    console.log('PASS Windows synthesis generated ' + count + ' PCM bytes');
    const words = await transcribe(pcm, AbortSignal.timeout(35000));
    assert.match(words, /test|tutor/i);
    console.log('PASS real local Windows recognizer:', words);
    if (process.env.OMNI_WHISPER_HOME) {
      const whisper = findWhisper(process.env.OMNI_WHISPER_HOME);
      assert.ok(whisper, 'Expected the verified local Whisper runtime and model.');
      const started = performance.now();
      const transcript = await transcribeWhisper(bytes, AbortSignal.timeout(15000), whisper);
      assert.match(transcript, /this is a test of the local tutor/i);
      console.log('PASS real local Whisper Tiny in ' + Math.round(performance.now() - started) + ' ms:', transcript);
      assert.equal(await transcribe(pcm, AbortSignal.timeout(15000), whisper), transcript);
      const unavailable = { ...whisper, executable: path.join(directory, 'unavailable.exe') };
      assert.equal(await transcribe(pcm, AbortSignal.timeout(15000), unavailable), words);
      console.log('PASS normal transcription uses Whisper and missing runtime falls back to Windows speech.');
      assert.equal(await transcribe(new ArrayBuffer(32000), new AbortController().signal, whisper), '');
      await assert.rejects(transcribe(pcm, AbortSignal.abort(), whisper), { name: 'AbortError' });
      console.log('PASS silence and a canceled turn bypass Whisper.');
    }
  } finally {
    await fs.unlink(wave).catch(() => {});
    await fs.rmdir(directory);
  }
}

verify().catch(error => {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
});
