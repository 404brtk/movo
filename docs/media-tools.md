# Media tools

Movo's Node backend discovers and runs FFprobe, FFmpeg and yt-dlp. The browser requests status, starts an explicit download or removes Movo's own copy; it does not install executables itself. Tool availability is independent of model weights.

## Discovery and configuration

For each executable, discovery checks these locations in order:

1. `FFPROBE_PATH` or `FFMPEG_PATH`, if explicitly configured.
2. The installation referenced by `MOVO_DATA_DIR/tools/ffmpeg/active.json`.
3. Absolute directories on the application's `PATH`.

Each candidate must successfully run `-version` and identify itself as the requested tool within 30 seconds. Missing and broken tools have separate statuses. Each explicit path applies only to its own tool, so a configured FFprobe can work with a managed or system FFmpeg. A broken explicit path or managed installation is reported instead of silently falling back to the next source. A broken explicit override must be corrected or removed and Movo restarted. A damaged managed installation can be repaired by downloading the tools again, or removed.

On `PATH`, Movo uses the first directory where every tool without an explicit path works, so FFmpeg and FFprobe come from one installation. Executables that cannot run are skipped. Without a complete pair, Movo uses the first directory with a working FFprobe, or else the first with a working FFmpeg, and reports a tool that this directory lacks as missing instead of taking it from another installation. Transcription and downloads that need both tools use only such a set. An operation that needs one tool, such as an import or capturing audio, can use the first working copy of that tool. To combine separate installations, set both paths explicitly.

## Managed downloads

The package catalog lives in `src/server/media-tools/packages.ts`. `src/server/media-tools/targets.ts` maps the running platform and architecture to one catalog entry, together with the yt-dlp catalog. A package pins the provider, license, version and release page, plus one or more downloads, each with its URL, byte size and SHA-256. A download is either a single file or an archive with the paths of the members to extract. Every target uses FFmpeg 9.1:

- Windows x64: Gyan FFmpeg 9.1 essentials ZIP, 119,467,219 bytes. [Release and assets](https://github.com/GyanD/codexffmpeg/releases/tag/9.1).
- Linux x64 with glibc 2.28 or newer: BtbN static LGPL 9.1 build `n9.1-7-gb19b76de55`, monthly release `autobuild-2026-11-30-12-45`, 58,722,972 bytes. BtbN builds the head of FFmpeg's `release/9.1` branch, here the 9.1 tag plus seven upstream fixes. [Release and assets](https://github.com/BtbN/FFmpeg-Builds/releases/tag/autobuild-2026-11-30-12-45).
- macOS on Apple silicon and Intel: Martin Riedl's FFmpeg 9.1 release builds ([Apple silicon](https://ffmpeg.martin-riedl.de/info/detail/macos/arm64/1795207104_9.1), [Intel](https://ffmpeg.martin-riedl.de/info/detail/macos/amd64/1795212433_9.1)). FFmpeg and FFprobe are separate ZIPs that each contain only the executable, 57,164,381 bytes together on Apple silicon and 68,023,751 bytes on Intel. The binaries are signed with Martin Riedl's Developer ID and link only macOS system libraries. They are GPL builds (`--enable-gpl --enable-version3`), so the installation adds FFmpeg's `COPYING.GPLv3`, 35,147 bytes, from the 9.1 tag in [FFmpeg's repository](https://github.com/FFmpeg/FFmpeg/blob/n9.1/COPYING.GPLv3) as its `LICENSE`.

FFmpeg itself distributes only source code; all three are independent build providers. Gyan and BtbN are linked from the [FFmpeg download page](https://ffmpeg.org/download.html). Its macOS link, evermeet.cx, has no Apple silicon builds and publishes no SHA-256, so the catalog uses Martin Riedl's builds, which have versioned URLs and published SHA-256 files. BtbN's [retention policy](https://github.com/BtbN/FFmpeg-Builds#release-retention-policy) retains monthly builds for two years, and Martin Riedl publishes no Intel release builds after January 2027. Package references need maintenance before those artifacts expire. Updating catalog URLs and hashes is a reviewed source change, never an automatic switch to `latest`. A pinned hash checks the downloaded bytes against the selected artifact; it does not establish the publisher's trustworthiness.

Downloading uses `%SystemRoot%/System32/tar.exe` on Windows and `tar` on `PATH` elsewhere: GNU tar with XZ support on Linux and the built-in bsdtar, which reads ZIP, on macOS. The absolute Windows path prevents Git's bundled GNU tar from overriding it and treating drive-letter archive paths as remote addresses. The backend checks `tar` before downloading a package that contains an archive. It downloads each file in turn, bounds every transfer to its pinned size and verifies its SHA-256; progress counts all of a package's downloads. It streams only the selected members from each archive into fixed destination filenames using `tar -xOf`; other archive entries are not written. The executables are made executable on Linux and macOS, and both must pass their version checks before an atomic pointer replacement activates them. Failed downloads, extraction or validation leave the previous pointer untouched. Files written by Movo are not quarantined by macOS, so Gatekeeper does not block the managed executables.

One installation runs per backend. The backend's system lock on its data directory prevents another backend from running an installer against the same staging files. File existence and saved PIDs are not used as evidence of ownership. A subsequent installation clears abandoned staging after the previous backend has stopped. Downloads have a ten-minute limit, individual extraction processes have a two-minute limit, and normal backend shutdown cancels the active installation and removes its partial files. Browser requests do not own the download's lifetime. Interrupted downloads restart from the beginning.

Managed installations live outside the repository. Model downloads are separate explicit actions.

## Installing, updating and removing

FFmpeg with FFprobe and yt-dlp share one lifecycle, and each is managed separately. Settings offers one action for Movo's own copy:

- **Download** when there is no managed copy, also when a system copy works. The managed copy then takes precedence over `PATH`.
- **Update** when the pinned version is newer than the managed copy. The installation directory carries the package ID, which contains the version. A managed copy newer than the pinned version is kept.
- **Repair** when the managed copy or its pointer is damaged. It installs the pinned version.

Movo never compares or changes versions of configured or system executables. No action is offered when every tool has an explicit path, when an explicit path is broken or when the platform has no package.

**Remove private copy** deletes only `active.json`, so discovery returns to `PATH`. It is refused during an installation. Replaced and removed directories stay on disk so that a running job can finish with the executables it started with. The next backend start removes them, after it has acquired the lock on the data directory. Only directories and temporary files that the installer names are deleted, a directory that holds an explicitly configured executable is kept, and when `active.json` cannot be read, every completed installation is kept.

## yt-dlp

Link downloads use yt-dlp through the same managed-tool installer. Discovery checks `YTDLP_PATH`, then `MOVO_DATA_DIR/tools/yt-dlp/active.json`, then `yt-dlp` (`yt-dlp.exe` on Windows) in absolute `PATH` directories. A candidate must print a date-based version for `--version`. The downloader resolves yt-dlp before every run, so an installation completed while Movo runs is used immediately. Startup, imports and library browsing do not need yt-dlp.

The release is pinned in the yt-dlp catalog in `src/server/media-tools/ytdlp.ts`, separately from the FFmpeg catalog so a yt-dlp update does not invalidate CI's cached FFmpeg installation:

- Windows x64: `yt-dlp.exe` 2026.12.12, 23,676,803 bytes.
- Linux x64 with glibc 2.17 or newer: `yt-dlp_linux` 2026.12.12, 41,443,808 bytes.
- macOS on Apple silicon and Intel: `yt-dlp_macos` 2026.12.12, a universal executable for macOS 10.15 or newer, 37,929,376 bytes.

All are standalone executables from the [official 2026.12.12 release](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12). Their hashes come from the release's `SHA2-256SUMS`, whose signature was verified with the [yt-dlp signing key](https://github.com/yt-dlp/yt-dlp#release-files) before pinning. When updating the release, verify `SHA2-256SUMS.sig` the same way. The download needs no unpacking: after the size and SHA-256 checks, the file is moved into a new managed directory, made executable on Linux and macOS, checked with `--version` and activated atomically. Movo never runs yt-dlp's self-updater; a new release is a reviewed source change. Other platforms need a manual installation on `PATH` or `YTDLP_PATH`.

## HTTP interface

- `GET /api/media-tools` returns uncached per-tool availability, optional download metadata and the current installation phase/progress.
- `POST /api/media-tools/install` starts or joins an installation and returns status with HTTP 202. It never accepts an executable path or arbitrary download URL from the request. Unavailable platforms and broken explicit configuration return an actionable error.

- `DELETE /api/media-tools` removes the managed copy from use and returns the new status. During an installation it returns HTTP 409.
- `GET /api/ytdlp`, `POST /api/ytdlp/install` and `DELETE /api/ytdlp` provide the same behavior for yt-dlp.

The existing loopback-host and same-origin checks apply to all of these routes. Status responses use the Effect schemas in `src/shared/contracts/media-tools.ts`; frontend caching and polling belong to TanStack Query. Installation state is held by the backend, while executable discovery after restart reads and checks the managed files. When no installation is running, status reads reset a stale `failed` installation to `idle` once all tools are ready and reset a stale `complete` installation to `idle` if a tool disappears. A failed download that was replacing working tools stays `failed`, so its error remains visible while the previous tools keep working. `usableSeparately` in the media tools status is true when FFprobe and FFmpeg each work on their own, even from different `PATH` directories. Recording without transcription needs only that. `managed` in the status says whether a managed copy is installed and which action applies: `install`, `update`, `repair` or none.

## Verification

Ordinary Vitest tests use real temporary files, a local HTTP download server and small TAR archives. Only executable launches for those generated fixtures are substituted; a separate test checks the actual system executables. Coverage includes a package split across several downloads, failed integrity checks, truncated/oversized transfers, corrupt archives, shutdown cleanup, concurrent requests, configuration precedence, invalid activation pointers, failed repair and rediscovery after restart.

yt-dlp tests serve a small file over loopback HTTP and cover activation without restart, rediscovery, replacing a system copy and returning to it, updates that fail or succeed, cleanup at startup, a broken `YTDLP_PATH` and a download that is not a working yt-dlp.

Playwright checks explicit setup, failed-request retry, progress after page reload, keyboard focus, context-specific ready messages and the upload preflight. For yt-dlp it checks that adding a link opens setup before any preview request, that the link is checked once setup completes, that setup does not reappear after an earlier install from Settings or a collection view, that dismissing setup while missing resets on dialog reopen and that stale installation failures clear once ready. Those UI failure states use controlled HTTP responses; actual package installation is verified separately.

Run `bun run test:tools:real` to download the pinned packages and verify real managed executables, local audio import, conversion, rediscovery and the managed yt-dlp version in an isolated temporary directory. This test requires a supported platform, network access, `tar` and Linux XZ support. Ordinary unit tests check package selection for every platform and that each catalog entry installs the expected files, but only this test proves a platform's real package, so run it on macOS after changing the macOS entries. It is excluded from normal checks and CI, and removes its temporary data afterward.
