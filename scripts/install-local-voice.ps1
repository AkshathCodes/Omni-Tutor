$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {
    throw 'This local voice package requires Windows x64.'
}

$runtimeVersion = '1.8.3'
$modelName = 'ggml-tiny.en-q5_1.bin'
$voiceFolder = Join-Path $env:LOCALAPPDATA 'Omni Tutor\voice'
$runtimeFolder = Join-Path $voiceFolder "whisper-$runtimeVersion"
$modelHash = 'c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b'
$runtimeHash = 'd824b1e37599f882b396e73f1ee0bfd5d0529f700314c48311dcbd00b803321d'
$stage = Join-Path ([IO.Path]::GetFullPath($env:TEMP)) ('omni-voice-' + [guid]::NewGuid().ToString('N'))

function Receive-VerifiedFile($uri, $destination, $expectedHash) {
    Invoke-WebRequest -UseBasicParsing -Uri $uri -OutFile $destination
    if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ne $expectedHash) {
        throw 'The local voice download did not match the published SHA-256.'
    }
}

try {
    New-Item -ItemType Directory -Path $stage | Out-Null
    $archive = Join-Path $stage 'whisper.zip'
    $model = Join-Path $stage $modelName
    Receive-VerifiedFile "https://github.com/ggml-org/whisper.cpp/releases/download/v$runtimeVersion/whisper-bin-x64.zip" $archive $runtimeHash
    Receive-VerifiedFile "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$modelName" $model $modelHash
    $unpacked = Join-Path $stage 'runtime'
    Expand-Archive -LiteralPath $archive -DestinationPath $unpacked
    $cli = @(Get-ChildItem -LiteralPath $unpacked -Filter 'whisper-cli.exe' -File -Recurse)
    if ($cli.Count -ne 1) { throw 'The verified release has an unexpected archive layout.' }
    New-Item -ItemType Directory -Path $runtimeFolder -Force | Out-Null
    Copy-Item -LiteralPath $cli[0].FullName -Destination $runtimeFolder
    Get-ChildItem -LiteralPath $cli[0].DirectoryName -Filter '*.dll' -File | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $runtimeFolder
    }
    Copy-Item -LiteralPath $model -Destination $voiceFolder
    Write-Output 'Installed the verified whisper.cpp 1.8.3 CPU runtime and Whisper Tiny English model.'
} finally {
    $tempRoot = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\')
    if ((Split-Path -Parent $stage) -eq $tempRoot -and (Split-Path -Leaf $stage) -match '^omni-voice-[0-9a-f]{32}$' -and
        (Test-Path -LiteralPath $stage -PathType Container)) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
