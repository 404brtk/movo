# Testing policy

Tests exist to catch bugs that would hurt a user or their data. Every test also costs time on each change, so a test that cannot fail for such a reason is removed, not kept for coverage.

## What to test

Write a test when all of these hold:

- It checks behavior whose breakage a user, their data or an API client would notice.
- It fails when that behavior breaks and keeps passing when only the implementation, wording or layout changes.
- No other test already fails for the same reason.
- It runs at the cheapest level that can catch the bug.

Always cover these when a change touches them: data loss, deletion and recovery, security and privacy, cancellation and concurrent work, untrusted input, and migrations from a published release.

Do not test:

- constants, prompt text, labels or command arguments copied from the code
- positions, sizes, tooltips or animations, unless the layout itself is the feature
- every value of an option when all values take the same path; one representative and the edge cases are enough
- the same rule again through HTTP or the browser when a lower level proves it
- libraries, or that a mock was called
- database schemas older than the first published release

A new feature does not need a test for each of its parts. A bug fix gets a regression test when the bug could return unnoticed and matter; the test must fail without the fix. A fix to wording or spacing needs none. When a change makes a test pointless, delete the test in the same change. There is no coverage percentage. Do not add skipped tests, empty suites or permissive assertions.

## Levels

| Level          | Use it for                                                                 | Boundaries                                                                    |
| -------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `unit/`        | Logic with several cases: parsing, matching, formatting, state transitions | No file writes, child processes or network                                    |
| `integration/` | Storage, HTTP, queues, processes, recovery                                 | Real temporary SQLite files and directories, real processes, loopback servers |
| `e2e/`         | The main path of a feature, and behavior that only exists in a browser     | Built application in Chromium                                                 |
| `real/`        | Media sites, pinned downloads, models and the packaged desktop runtime     | Opt-in, never part of `bun run check`                                         |

Start with the lowest level. Most logic behind a screen can live in a plain function with a unit test.

Browser tests are the slowest, so extend an existing one before adding another. A new one needs a main user path, or a failure that lower levels cannot show, such as losing unsaved text, playback, focus that blocks keyboard use, or a race between the page and the server. Error states, narrow screens and option variants rarely qualify.

Mock only external interfaces: media sites, model providers, inference, Tauri IPC. Use the real database and filesystem.

## Layout

All tests live under `tests/`. Within `unit/` and `integration/`, TypeScript tests mirror the module path after `src/`, tooling tests mirror `tooling/` and Rust tests under `desktop/` mirror `src-tauri/src/`. For example, `src/server/downloads/url.ts` has its test at `tests/unit/server/downloads/url.test.ts` and `src-tauri/src/files.rs` at `tests/integration/desktop/files.rs`.

`fixtures/` holds shared media and how it was generated. `helpers/` holds utilities used by several suites; a helper for one suite stays in its file.

## Writing reliable tests

- Use a fresh temporary directory per test, outside the application's data directory. Close workers, processes and databases before removing it, also on failure. Pass the test's abort signal to Effect so a timed-out test cannot race the cleanup.
- Tests and hooks have 30 seconds and `expect.poll` has 10. Keep inner waits shorter than the enclosing test. Wait for a state, never for a fixed time.
- Never read or change the user's library, model cache or cookies. The browser server gets its own `HF_HUB_CACHE`.
- Before reopening a menu, popover or dialog, wait until the previous one is gone. A click during its closing animation can land on the wrong item.
- In browser tests, find elements by role and label, and check the HTTP method and payload in controlled routes.
- Make the simulated failure real: write partial files before failing a download, and lock a real file to fail a cleanup.
- Custom lint rules need valid and invalid cases. See [the lint guide](../tooling/lint/README.md).

## Commands

| When                                | Run                                                                                                   |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| While working                       | The tests of the changed code: `bun run test tests/unit/web/lib/tags.test.ts` or `bun run test:watch` |
| While changing a browser flow       | The affected file, after `bun run build`: `bun run test:e2e tests/e2e/tags.spec.ts`                   |
| On commit, automatically            | Formatting and lint of staged files, type checks and unit tests                                       |
| Once, before opening a pull request | `bun run check`                                                                                       |
| In CI                               | Everything in `bun run check` and all browser tests, split into parallel jobs                         |

Run `bun run test:e2e` in full locally only for changes that affect the whole interface, such as routing or the built server. The website browser test also needs `bun run --cwd website build`. Run Rust tests with `cargo test --locked` from `src-tauri/`.

Media tests need FFmpeg and FFprobe on `PATH`; `FFPROBE_PATH` can name the FFprobe executable. Installer tests also need `tar`.

## Opt-in checks

These use `vitest.real.config.ts` or ignored Rust tests. Run them when changing the code they cover.

| Command                              | Checks                                          | Needs                                                                                   |
| ------------------------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| `bun run test:tools:real`            | Pinned media tools: install, import, conversion | Internet                                                                                |
| `bun run test:downloads:real`        | Downloads from YouTube and X with yt-dlp        | Internet, yt-dlp, FFmpeg, and `MOVO_TEST_X_URL` with a public X post that has one video |
| `bun run test:collections:real`      | YouTube playlist and channel previews           | Internet, yt-dlp                                                                        |
| `bun run test:models:real`           | Download and load of the speech model           | Internet; downloads 740 MB to a temporary cache                                         |
| `bun run test:speakers:real`         | Speaker labels with each speaker model          | Parakeet and both speaker models installed in Settings, FFmpeg                          |
| `bun run test:transcriptions:real`   | Speech recognition, also past 30 seconds        | Parakeet installed in Settings, FFmpeg                                                  |
| `bun run test:search:real`           | Search by meaning                               | **Search by meaning** turned on once, so its model is cached                            |
| `bun run test:desktop`               | The desktop runtime outside the checkout        | `bun run desktop:prepare`; runs in CI                                                   |
| `bun run test:desktop:transcription` | Transcription in the desktop runtime            | See [desktop](desktop.md)                                                               |

Set `YTDLP_PATH` when yt-dlp is not on `PATH`. `MOVO_TEST_YOUTUBE_URL` optionally selects another YouTube source.

On Windows with process loopback support and an active audio output, run `cargo test --locked captures_a_test_tone -- --ignored` from `src-tauri/`. This opt-in test plays a quiet 440 Hz tone for 0.4 seconds, captures only the test process tree and verifies the tone in the decoded M4A file.

The ignored tests in `tests/integration/desktop/capture/hardware.rs` record the real microphone and computer sound. Set `MOVO_CAPTURE_RESULTS` to a folder for the recordings and measurements, then run one at a time from `src-tauri/` with `cargo test --locked <name> -- --ignored --nocapture`. `MOVO_CAPTURE_SECONDS`, `MOVO_CAPTURE_APPLICATION` and `MOVO_CAPTURE_MICROPHONE` change the length, the captured application and the device. Delete the recordings afterwards.

- `removes_the_echo_when_only_the_computer_talks`: Play speech through the speakers and stay silent.
- `keeps_both_tracks_together_for_an_hour`: Play a quiet sound without pauses through the speakers.
- `opening_the_microphone_does_not_lower_another_application`: Play a steady tone in another application.
- `reports_a_microphone_that_the_system_does_not_allow`: Turn off microphone access for desktop apps first.

## Continuous integration

Pull requests and pushes to `main` run these jobs in parallel:

- **Checks** on Ubuntu: the audit of production dependencies, formatting, lint, types and the website check.
- **Tests** on Ubuntu and Windows: unit and integration tests.
- **Browser** on Ubuntu and Windows: the browser suite, split into shards that each build the app and the website.
- **Desktop** on Linux: prepares the runtime, exercises it outside the checkout without model weights, checks Rust formatting, runs Clippy with warnings treated as errors and runs the Rust tests.

To rerun one shard locally, pass its number: `bun run test:e2e --shard=2/4`. When adding a shard, update `shards` in every row for that system in the [CI workflow](../.github/workflows/ci.yml). The separate [desktop packaging workflow](desktop.md#packages-and-releases) runs on demand.

On Windows runners the checkout and the home directory are on different drives, and the home drive is slow. The setup action therefore keeps Bun's package cache, and Cargo's when building the desktop app, next to the checkout. Bun can then link packages instead of copying every file.

The jobs that run tests install FFmpeg/FFprobe in their setup step with `tooling/install-media-tools.ts`, which runs Movo's own installer for the pinned, SHA-256-verified platform package and prints the directory added to `PATH`. The installation is cached per operating system and keyed by `src/server/media-tools/packages.ts`, so it is downloaded again only when the pinned package changes. Browser reports and traces are uploaded on failure and kept for seven days.

The [Docker workflow](../.github/workflows/docker.yml) builds the standard and CUDA images on pull requests, pushes to `main` and published releases. Image builds use `tooling/install-media-tools.ts` for FFmpeg/FFprobe and its `--yt-dlp` mode for the downloader. Both verify the pinned packages. CI checks the NVIDIA Compose override without requesting an actual GPU.

To recover a failed publication, open **Actions → Docker → Run workflow** on `main` and enter a published stable tag such as `v0.3.0`. Both variants build independently from that tag. For `v0.2.0` and `v0.3.0`, the build mounts the installer and its managed-tools module from the dispatch commit only during tool installation. The CLI logs the underlying error to stderr and makes up to three attempts for transient network and HTTP failures. Only the latest stable release updates the floating `latest` and `cuda` tags.

Pushes and pull requests test upgrades from the published `latest` or `cuda` image. Release jobs use the preceding stable release by publication date. Each job imports `speech.wav` into the starting image, starts the locally tagged candidate on the same volume, compares the stored bytes and imports `tone.wav`. With no previous release or only the pre-Docker release `v0.1.0`, CI recreates the candidate container instead. The CPU probe checks engine loading without model weights. Verify real inference separately by importing `speech.wav` with transcription enabled and checking the reported device on the target hardware.
