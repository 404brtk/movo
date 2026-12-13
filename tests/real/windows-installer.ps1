$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:MOVO_RUNNER -ne 'github-hosted' -or !$IsWindows) {
    throw 'This installer test requires a disposable GitHub-hosted Windows runner.'
}

$install = Join-Path $env:LOCALAPPDATA 'movo'
$library = Join-Path $env:USERPROFILE '.movo'
$registry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\movo'
foreach ($path in @($install, $library, $registry)) {
    if (Test-Path -LiteralPath $path) { throw "Expected a clean runner. Found $path" }
}

function Invoke-Package([string]$Path, [string[]]$Options) {
    $process = Start-Process -FilePath $Path -ArgumentList $Options -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$Path exited with $($process.ExitCode)" }
}

function Test-Installation([string]$Version) {
    $entry = Get-ItemProperty -LiteralPath $registry
    if ($entry.DisplayVersion -ne $Version) { throw "Unexpected installed version $($entry.DisplayVersion)" }
    if (!(Test-Path -LiteralPath "$install\movo.exe")) { throw 'Application missing' }
    $env:MOVO_TEST_RUNTIME = Join-Path $install 'runtime'
    bun run test:desktop
    if ($LASTEXITCODE -ne 0) { throw 'Installed runtime failed verification' }
}

function Start-Movo {
    Start-Process -FilePath "$install/movo.exe"
    $deadline = (Get-Date).AddSeconds(90)
    while (!(Test-NetConnection 127.0.0.1 -Port 4310 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
        if ((Get-Date) -gt $deadline) { throw 'The installed application did not start' }
        Start-Sleep -Milliseconds 500
    }
    $slowShutdown = @('-e', 'setTimeout(()=>{},5000)')
    Start-Process -FilePath "$install/runtime/node.exe" -ArgumentList $slowShutdown -WindowStyle Hidden
}

$packages = 'src-tauri/target/release/bundle/nsis'
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$current = (Get-Item "$packages/movo_${version}_x64-setup.exe").FullName
$backup = Join-Path $env:RUNNER_TEMP 'movo-current.exe'
Copy-Item -LiteralPath $current -Destination $backup
$baseline = Join-Path $env:RUNNER_TEMP 'movo-baseline.json'
Set-Content -LiteralPath $baseline -Value '{"version":"0.0.0"}' -Encoding utf8NoBOM
bun run tauri bundle --config $baseline --bundles nsis --no-binary-patching
if ($LASTEXITCODE -ne 0) { throw 'Could not bundle baseline installer' }
$previous = Join-Path $env:RUNNER_TEMP 'movo-baseline.exe'
Move-Item -LiteralPath "$packages/movo_0.0.0_x64-setup.exe" -Destination $previous
Copy-Item -LiteralPath $backup -Destination $current -Force

Invoke-Package $previous @('/S')
Test-Installation '0.0.0'
New-Item -ItemType Directory -Path "$library/media" | Out-Null
$recording = Join-Path $library 'media/tone.wav'
Copy-Item -LiteralPath tests/fixtures/tone.wav -Destination $recording
$hash = (Get-FileHash -LiteralPath $recording).Hash
Start-Movo
Invoke-Package $current @('/S', '/UPDATE')
Test-Installation $version
if ((Get-FileHash -LiteralPath $recording).Hash -ne $hash) { throw 'Upgrade changed the recording' }
Start-Movo
Invoke-Package "$install/uninstall.exe" @('/S')
if ((Test-Path -LiteralPath $install) -or (Test-Path -LiteralPath $registry)) {
    throw 'Uninstall left the application registered or installed'
}
if ((Get-FileHash -LiteralPath $recording).Hash -ne $hash) { throw 'Uninstall changed the recording' }
