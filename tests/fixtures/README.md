# Local media fixtures

`tone.wav` is a two-second 440 Hz tone, mono 8 kHz PCM. `sample.webm` is a two-second blue frame with the same tone, using VP8 and Opus. Both were generated for these tests; they contain no external recordings.

Regenerate from the repository root with FFmpeg:

```sh
ffmpeg -f lavfi -i sine=frequency=440:sample_rate=8000:duration=2 -c:a pcm_s16le -map_metadata -1 tests/fixtures/tone.wav
ffmpeg -f lavfi -i color=c=0x2457d6:s=160x90:r=10:d=2 -f lavfi -i sine=frequency=440:sample_rate=48000:duration=2 -c:v libvpx -b:v 100k -c:a libopus -b:a 32k -shortest -map_metadata -1 tests/fixtures/sample.webm
```

`microphone.m4a` has the three tracks of a capture with a microphone: the stereo mix and, marked `movo microphone` and `movo computer`, each source alone. A 440 Hz tone stands for the computer in the first second and an 880 Hz tone for the microphone in the second one. Regenerate it with:

```sh
ffmpeg -f lavfi -i "aevalsrc='0.2*sin(2*PI*440*t)*lt(t,1)':s=48000:d=2" -f lavfi -i "aevalsrc='0.2*sin(2*PI*880*t)*gte(t,1)':s=48000:d=2" -filter_complex "[0][1]amix=inputs=2:normalize=0,aformat=channel_layouts=stereo[mix]" -map "[mix]" -map 1:a -map 0:a -c:a aac -b:a:0 160k -b:a:1 64k -b:a:2 64k -disposition:a:0 default -disposition:a:1 0 -disposition:a:2 0 -map_metadata -1 -metadata:s:a:1 "handler_name=movo microphone" -metadata:s:a:2 "handler_name=movo computer" tests/fixtures/microphone.m4a
```

Ordinary integration and browser tests use the committed files and local FFprobe. They do not download media or models.

`speech.wav` is approximately 5.6 seconds of synthetic English speech, mono 16 kHz PCM16, used by the opt-in transcription and speaker tests. It says: “This is a local transcription test. The recording stays on this computer.” It was generated offline with Windows `System.Speech`; it is not a user recording or a downloaded clip.

Regenerate the speech fixture in Windows PowerShell:

```powershell
Add-Type -AssemblyName System.Speech
$speech = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $speech.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [System.Globalization.CultureInfo]::GetCultureInfo('en-US'))
  $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
  $speech.SetOutputToWaveFile((Join-Path (Get-Location) 'tests/fixtures/speech.wav'), $format)
  $speech.Speak('This is a local transcription test. The recording stays on this computer.')
} finally { $speech.Dispose() }
```
