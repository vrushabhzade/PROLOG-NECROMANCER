# Offline text-to-speech with the Windows built-in voices (System.Speech). Nothing is sent over the network.
# Usage: tts.ps1 -LinesFile lines.json -OutDir dir [-Voice "Microsoft Zira Desktop"] [-Rate 0]
# Writes 00.wav, 01.wav, ... as 22.05 kHz 16-bit mono PCM, one file per line.
param(
  [Parameter(Mandatory = $true)][string]$LinesFile,
  [Parameter(Mandatory = $true)][string]$OutDir,
  [string]$Voice = 'Microsoft Zira Desktop',
  [int]$Rate = 0
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
# Parse with -InputObject: piping a JSON array into ConvertFrom-Json in Windows PowerShell 5 wraps it in another array.
$raw = Get-Content -LiteralPath $LinesFile -Raw -Encoding UTF8
$lines = [object[]](ConvertFrom-Json -InputObject $raw)
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
  22050,
  [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
  [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $synth.SelectVoice($Voice)
  $synth.Rate = $Rate
  for ($i = 0; $i -lt $lines.Count; $i++) {
    $file = Join-Path $OutDir ('{0:D2}.wav' -f $i)
    $synth.SetOutputToWaveFile($file, $format)
    $synth.Speak([string]$lines[$i])
  }
} finally {
  $synth.SetOutputToNull()
  $synth.Dispose()
}
Write-Output "voiced $($lines.Count) lines with $Voice"
