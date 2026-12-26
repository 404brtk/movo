# Desktop builds

movo uses a Tauri window and a private copy of Node to run the same server and web build as the browser application. The window opens the loopback address reported by its own server.

On Windows the app header is the title bar: drag it to move the window, double-click it to maximize or restore, and right-click it for the window menu. The minimize, maximize and close buttons at its right behave like the system ones, including Snap Layouts when the pointer rests on maximize on Windows 11. On macOS the header sits under a transparent title bar beside the system window buttons and moves the window too. On Linux the desktop environment draws the title bar.

Right-clicking a text field opens **Cut**, **Copy**, **Paste** and **Select all**; right-clicking selected text offers **Copy** and **Select all**. Commands that cannot apply are dimmed, and edits made from the menu can be undone like typing. Elsewhere the window shows no browser menu, while recordings and downloads keep their own right-click menus.

The Desktop section appears only in the native window. Changing the interface language updates the tray menu, close dialog and subsequent system notifications. Recording titles and model names stay unchanged. Before the interface loads, native startup messages use the last resolved language or English on first launch. The operating system controls its own file dialog labels.

Under **Settings → Desktop**, **When closing the window** defaults to **Ask every time**. With **Ask every time**, closing the window asks inside the app, names the audio capture, transcriptions, downloads, translations and AI corrections still running, and **Remember my choice** saves the answer as this setting. Until the interface has loaded, a system dialog asks instead and warns when an audio capture would be lost. **Minimize to tray** keeps jobs running and hides the window on Windows and macOS with a working tray. On Linux or without a tray it minimizes the window. Use **Open movo** in the tray or launch movo again to restore it. **Quit application** stops active jobs without another prompt. The tray's **Quit movo** exits right away unless an audio capture is running.

By default movo restores window size, position and maximization on startup. Turn off **Remember window size and position** to start with the default layout. Window preferences live in the app configuration directory, or under an explicit `MOVO_DATA_DIR` passed to the desktop process.

The server uses the same library, model cache, port and MCP endpoint as browser mode. If startup reports that the library is in use, stop the other backend before reopening it. If another application uses the same port, set `PORT` to a free port from 1024 to 65535. Environment overrides such as `MOVO_DATA_DIR` and `PORT` must be set in the launching environment. The installed app does not load a development `.env` file. Preferences stored in the browser's local storage stay in that browser.

## File import

Choose **Import files** on the Library page or drop files onto that page. The desktop window gives each selection a temporary identifier. Only the native shell can resolve that identifier to a path. It sends the path and import options to its own Node process through a private pipe. The server reads the original directly, checks the file and saves a managed copy. The browser continues to upload files through the local HTTP API. Both paths support multiple files, cancellation, tags and transcription after import.

## Audio capture

**Capture audio** on the Library page records what another application plays, everything the computer plays except movo, or your microphone, without a file to import. It appears only in the desktop app. The dialog lists applications that are playing sound now, refreshed every two seconds, with the icon of the application's executable on Windows, its bundle on macOS or its icon theme entry on Linux. A browser's tabs are captured together because the operating system sees one application. Choose whether to transcribe and which tags to add before starting. A tag deleted while the capture records is left out when it is saved, as with downloads.

While a capture runs, the header shows its elapsed time. Its popover shows the sound level of each source and offers **Stop and save** or **Discard**. Capturing only an application leaves the movo player free to play. A whole-system capture that would also record the movo player keeps it paused until the capture is saved; the dialog says so under **Whole system**. If movo cannot read the capture state, the header says so and offers to try again, and playback stays paused until the state is known. If no sound arrives for five seconds, the header indicator adds **No sound** and the popover explains what to check. Pauses in the source longer than 200 milliseconds become silence, so the saved recording keeps real time. Shorter gaps are treated as timing jitter, and the sound is stretched slightly until it is back on time. When Windows reports that sound was lost, the next sound goes straight to its own time. If the source closes, the capture keeps recording silence until it is stopped. Saving encodes the audio as AAC in an M4A file with the library's FFmpeg and imports it like a chosen file, titled with the source and start time. If the audio source stops with an error or saving fails, the header keeps what was captured until you save it again or discard it. If encoding fails, the audio cannot be recovered and the header reports the failure until it is dismissed. Quitting movo discards an unsaved capture, and the quit prompt names it. Leftover capture files from an interrupted session are deleted the next time movo starts.

**Microphone** in the same dialog adds your voice to the computer sound, and **Microphone only** records it alone. Choose a device or **System default**, which follows the system when the default changes. While the dialog is open, a meter shows the level after you turn the microphone on or pick a device, and nothing is recorded. movo remembers the microphone, the source and the other choices for the next capture. The microphone can be muted while recording; the muted part is saved as silence. If it is disconnected, the capture continues with silence in its place and movo reconnects it when it returns. The movo player stays paused while a microphone records.

With both sources, movo removes the computer sound that the microphone picks up from the speakers, using the captured computer sound as the reference. Sound of applications that are not captured stays in the microphone. Headphones give the cleanest result. A microphone that is too quiet is made louder automatically, up to 50 dB, with a limiter against distortion; the level settles during the first seconds of speech. The level shown before a capture already includes this. Steady background noise, such as a fan or the hiss of the microphone, is reduced by about 12 dB. The saved file has the mix as its default track, and the microphone and the computer sound as two more, so that [both sides are transcribed separately](transcriptions.md).

Each platform uses its own system interface. Where it is unavailable, **Capture audio** stays disabled and its tooltip names the requirement. movo checks again every ten seconds, so starting PipeWire, for example, enables the button without a restart.

- **Windows:** [process loopback capture](https://learn.microsoft.com/en-us/windows/win32/api/audioclientactivationparams/ns-audioclientactivationparams-audioclient_process_loopback_params) in WASAPI records an application with its child processes, or everything except movo's process tree, so the movo player stays free during a whole-system capture too. It needs a recent Windows 10 or Windows 11 build. Windows shows no permission prompt. The microphone needs **Let desktop apps access your microphone** in the Windows privacy settings.
- **macOS:** [Core Audio process taps](https://developer.apple.com/documentation/coreaudio/audiohardwaretap) need macOS 14.2 or newer. An application's helper processes inside its bundle are captured with it. movo checks every second for helpers that start playing during a capture and rebuilds the tap to include them, which becomes a short silence. The whole-system tap leaves out movo's own process, but the player can play through a WebKit helper process outside it, so the player stays paused during a whole-system capture. The first capture asks for permission to record system audio. macOS reports a denied permission only as silence, so the no-sound hint points to **System Settings → Privacy & Security**. movo is signed ad hoc, so macOS may ask again after an update, and the hint explains how to grant it again. When the default output device or its sample rate changes, movo rebuilds the tap and the switch becomes a short silence. The first use of a microphone asks for permission, and a denied one is reported as an error.
- **Linux:** PipeWire's `pw-cat`, `pw-link` and `pw-dump` must be installed. An application capture links every playback stream of that application to movo's capture stream, including streams it opens later, and folds surround channels into stereo. If the links keep failing, the capture stops with an error. The whole-system capture records the default output, movo included, so the player stays paused. The microphone needs no permission. movo checks every half second whether the default microphone changed.

### Capturing in the background

A capture can also start while movo runs in the background, for example after **Keep running** when closing the window. Set a shortcut under **Settings → Desktop → Audio capture shortcut**. There is no default, so movo never takes a key combination another app uses. A shortcut needs Ctrl, Alt or the Windows, Command or Super key plus one other key. If another app already uses it, movo keeps the previous one and says so. If it is taken when movo starts, settings report that it does nothing now. The tray menu offers the same action as **Capture audio…**.

Pressing the shortcut opens a small window over the current app with the same sources and options as the dialog. It remembers the microphone, transcription choice, tags and source ID. It preselects a playing application only when its ID matches. On Windows, restarting that application changes its ID, so select it again. Arrow keys choose, Enter starts, and Esc, the shortcut again or a click elsewhere closes it. With **When the shortcut is pressed** set to **Capture the whole system**, the shortcut starts a whole-system capture right away with the last microphone, transcription and tag choices, and opens the window only to show an error. While a capture runs, pressing the shortcut again, or **Stop and save capture** in the tray menu, stops and saves it. After a failed save the shortcut opens movo to retry or discard.

While movo is not the active window, a small recording bar floats at the top of the screen with the elapsed time, the source, the sound level, a stop button and, when a microphone records, a mute button. It can be dragged and does not take focus. movo asks the system to leave it out of screen sharing and screen recording. Windows honors this, while some screen capture tools on macOS may still show it. It disappears when movo's main window is active, because the header shows the same capture. The tray icon gets a red dot while a capture runs, and on macOS the menu bar shows the elapsed time next to it. When notifications are on, movo reports a saved or failed capture like other background work, and clicking a saved capture opens it. **Quit movo** in the tray asks first while a capture runs.

On Wayland, applications cannot register global shortcuts themselves, and the recording bar cannot stay above other windows, so it is not shown. Settings then show a command, such as `movo --toggle-capture`, to bind in the desktop's own keyboard settings. Running it does what the shortcut does: a second launch passes it to the running movo, and if movo is not running, it starts and then opens the window. On X11, Windows and macOS the shortcut is registered directly, and macOS does not ask for an accessibility permission for it.

## Saving and locating files

Use **Show in folder** in a recording's menu to locate its managed copy. Moving or deleting that file outside movo can break playback. Both the browser and desktop app reject a symbolic link substituted for the managed file. **Save a copy** creates a separate file. Both actions use the recording ID to look up the saved media through the private pipe. They disappear after removing the saved copy.

The desktop app opens a system save dialog for recording copies and TXT, SRT and VTT exports. Transcript exports use the same language, speaker and timestamp options as browser downloads. A cancelled dialog leaves the destination unchanged. Saving writes a temporary file in the chosen directory and replaces the destination only after the write succeeds.

## Notifications

System notifications are on by default in the desktop app. Turn them off under **Settings → Desktop**. The choice is saved locally for this window's origin. When movo is hidden, minimized or unfocused, it reports transcription and download results once the respective queue is idle. A single completed job shows its recording title. A batch shows counts. Downloads followed by transcription only report the transcription result. Model downloads report success or failure separately. Cancelling a job does not send a notification.

Clicking a live banner restores the running app and opens the recording, queue or settings when the operating system reports the click. On Windows, test the installed build for the correct app name and icon. The [Tauri notification plugin](https://v2.tauri.app/plugin/notification/) uses PowerShell in development. On Windows a click from notification history does not report the same event as a live banner.

## Updates

Under **Settings → Updates**, **Check for updates automatically** is on by default. movo then reads `latest.json` from the [latest GitHub release](https://github.com/404brtk/movo/releases/latest) at startup and every six hours, including while it runs in the tray. Turn it off to check only with **Check for updates**. A new version shows a notice and its release notes link. Nothing is downloaded without **Download update**.

The [Tauri updater](https://v2.tauri.app/plugin/updater/) verifies the downloaded package against the public key in `src-tauri/tauri.conf.json` before installing it. **Restart to update** asks for confirmation because it stops running imports, downloads and transcriptions. On Windows movo stops its local service, starts the installer in passive mode and exits; the installer opens the new version. On macOS and Linux movo replaces the app bundle or AppImage and restarts. The library, models and app settings stay in place. While an update installs, quitting from the tray or window waits until it finishes. A check never replaces an update that is downloading or downloaded. Update requests give up after 30 seconds without a connection or 60 seconds without data, and the download can then be retried. If the Windows installer cannot start after the local service stopped, movo restarts the current version.

Reloading the window keeps a downloaded update ready to install, even with automatic checks off. If the local service stops unexpectedly during installation, movo waits for installation to finish before restarting.

Versions without the updater, such as 0.1.0, must install the first version with updates manually.

## Uninstalling

Removing the app keeps the library, so reinstalling movo brings it back.

- **Windows:** use **Settings → Apps → Installed apps**. The uninstaller closes movo if it is running. Its checkbox removes the app settings and web view data.
- **macOS:** quit movo and move it from Applications to the Trash.
- **Linux:** quit movo and delete the AppImage.

To remove everything, delete these folders afterwards. This cannot be undone.

| Data                                                     | Location                                                                                                                                                                |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recordings, transcripts, chats, API keys and media tools | `.movo` in your home folder, or `MOVO_DATA_DIR` if you set it. Browser mode uses the same library.                                                                      |
| App settings on Windows                                  | `%APPDATA%\io.github.404brtk.movo` and `%LOCALAPPDATA%\io.github.404brtk.movo`                                                                                          |
| App settings on macOS                                    | `io.github.404brtk.movo` in `~/Library/Application Support`, `~/Library/Caches` and `~/Library/WebKit`                                                                  |
| App settings on Linux                                    | `io.github.404brtk.movo` in `~/.config`, `~/.local/share` and `~/.cache`                                                                                                |
| Models                                                   | `~/.cache/huggingface/hub`, unless `HF_HUB_CACHE`, `HF_HOME` or `XDG_CACHE_HOME` is set. Other apps can share this cache, so delete only the models you no longer need. |

## Local development

Install the Node distribution pinned in `.node-version`, Bun, stable Rust with Cargo, and the [Tauri build prerequisites](https://v2.tauri.app/start/prerequisites/) for the target system. Use the official Node archive layout with its LICENSE file. Build on a host matching the target CPU and operating system.

```sh
bun install --frozen-lockfile
bun run desktop:dev
```

The desktop command starts Vite on `127.0.0.1:5173` and runs the TypeScript service with the local Node installation. React and CSS updates appear in the open window. Tauri restarts the app for changes in Rust, `src/server` or `src/shared`, interrupting running jobs. Launch development builds through `bun run desktop:dev` so Vite is running. For a standalone executable use the release build. Set `PORT` in the environment or `.env` to change the API port. To exercise a disposable library, set `MOVO_DATA_DIR` and `HF_HUB_CACHE` to separate absolute temporary paths before launching.

## Packages

| Host                 | Command                                    | Output under `src-tauri/target/release/bundle/` |
| -------------------- | ------------------------------------------ | ----------------------------------------------- |
| Windows x64          | `bun run desktop:build --bundles nsis`     | `nsis/*.exe`                                    |
| Linux x64 with glibc | `bun run desktop:build --bundles appimage` | `appimage/*.AppImage`                           |
| macOS Apple Silicon  | `bun run desktop:build --bundles dmg`      | `dmg/*.dmg`                                     |

The packaging step rebuilds `dist/desktop`. It includes the current Node executable, native packages for the host, JavaScript entry points, web assets and SQLite migrations. Model weights, FFmpeg, FFprobe and yt-dlp remain optional downloads. The Windows build has no publisher certificate. The macOS build uses [ad hoc signing](https://v2.tauri.app/distribute/sign/macos/). Test downloaded packages under normal OS security settings before distribution.

## Packages and releases

Run **Actions → Desktop packages → Run workflow** and choose **Windows**, **Linux** or **macOS** to test a single package. The default **All** builds all three in parallel. The Rust tests of each platform run in a separate job beside its package. The [manual workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) must first exist on the default branch. For a test build, leave **Create a draft GitHub Release** unchecked. Each successful job uploads its package and SHA-256 checksum as an Actions artifact for three days. Check [Actions usage and limits](https://docs.github.com/en/actions/concepts/billing-and-usage) before running it.

Release drafts also contain the signed update packages and `latest.json`, which the installed apps read. Building them needs the updater's private key in the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; the workflow refuses a draft without the key. Keep an offline backup of the key and password. Without them, existing installations cannot verify any later update. Generate a replacement pair only with `bun tauri signer generate` and update the `pubkey` in `src-tauri/tauri.conf.json`; installations with the old key then need a manual reinstall. Test packages are built without update packages and need no key.

For a release, choose an unused numeric version such as `0.1.0` in `package.json`, merge the version change if needed and check CI for that commit. Run the same workflow on `main` with **All** selected and the draft option checked. Other branch or platform choices fail before packaging when the draft option is checked. After all three packages and their Rust tests pass, a separate job checks their hashes and [creates a draft](https://cli.github.com/manual/gh_release_create) for the selected commit with the installers, the macOS update archive, `latest.json`, a combined `SHA256SUMS` and generated notes. It refuses to reuse an existing tag or release. Only this job has write access to repository contents.

Review the files and notes under **Releases**, then choose **Publish release** when ready. Installed apps see the update only after publication, because `releases/latest` ignores drafts. If an upload failed, inspect the draft for missing assets before publishing. The workflow never publishes automatically. Review the licenses of the actual shipped files, including [Linux media plugins](https://v2.tauri.app/distribute/appimage/), before public distribution.

The workflow tests the runtime from the extracted AppImage, mounted DMG and installed Windows files. The Windows job uses a disposable hosted runner and packages the same binary with an earlier installer version, uncompressed to save time, to exercise upgrade and uninstall while movo is running. It checks a recording in the default library after each operation. This covers installer behavior within a build. Test upgrades from an actual previous release separately when one exists.

## Verification

Run the [standard checks](testing.md) and then run the following from the repository root.

```sh
bun run desktop:prepare
bun run test:desktop
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

The desktop test runs a copy outside the checkout with a temporary library and probes native dependencies without model weights. Cargo builds need the prepared resources. After changing a native package, check its shipped file layout against `tooling/desktop/prepare.ts`.

After `bun run desktop:prepare`, with Parakeet Ultra already cached and FFmpeg and FFprobe available, run `bun run test:desktop:transcription`. This opt-in test copies the cached model to a temporary directory, closes the desktop pipe during transcription of the speech fixture, restarts the packaged server and retries the interrupted job. It checks the original audio and the completion event. It does not download weights or invoke the operating system's notification UI.

The production server sets a [Content Security Policy](https://v2.tauri.app/security/csp/) on the web build. Scripts come from the app origin. Connections are limited to that origin and the Tauri IPC endpoints. The desktop [capabilities](https://v2.tauri.app/security/capabilities/) are scoped to the app origin: the main window gets the full set, and the capture window only audio capture, its own placement and dragging, and events. The local HTTP API remains accessible to other local processes. Run movo under a trusted OS account.

On each OS, install the resulting package on a clean system. Check launch without a system Node installation, duplicate launch, port conflicts, import, audio capture of an application, of the whole system and of a microphone, alone and beside computer sound played through speakers, playback and seeking, transcript export, application shutdown during a job, restart and preservation of the library after reinstall. Verify transcription, speaker labels and semantic search separately with the optional models installed. Record the OS, CPU architecture and actual inference device alongside the test results.
