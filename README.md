# movo

[![movo — Turn recordings into text](website/public/share.png)](https://movo.bzielonka.pl/)

**[Download movo](https://movo.bzielonka.pl/#get)** · [Latest release and checksums](https://github.com/404brtk/movo/releases/latest) · [Docker](#docker) · [Po polsku](https://movo.bzielonka.pl/pl/)

Transcribe audio and video on your computer. Search across interviews, meetings and podcasts, then jump from a word in the transcript to the moment it was spoken.

- Import a file, download a public video or podcast episode, or record computer audio and your microphone in the desktop app.
- Label speakers, correct the transcript and revisit earlier edits. Export text or subtitles as TXT, SRT or VTT.
- Ask questions about your recordings using a local model or a provider you connect. If you choose a remote provider, it receives your question and relevant text.

## Get started

1. [Choose an installer](https://github.com/404brtk/movo/releases/latest) for Windows (x64), macOS (Apple silicon) or Linux (x64).
2. During setup, download FFmpeg and a transcription model. You can also install them later in **Settings**.
3. Import a recording, open it and choose **Transcribe**. You can keep browsing your library while it runs.

Speech recognition runs locally. You can use the library without downloading a model.

## Docker

With Docker Compose on Linux AMD64 or Docker Desktop using Linux containers, save [compose.yaml](compose.yaml) in its own directory. From that directory run:

```sh
docker compose up -d --wait
```

Open [Movo](http://127.0.0.1:4310). The image includes FFmpeg, FFprobe and yt-dlp. Import files through the browser and download models in Settings when needed. Paths used by MCP and addresses used by Ask are relative to the container. A model server running on the host is not the container's localhost.

Keep the port bound to `127.0.0.1`. The API and MCP have no login. Only trusted containers should share this network. The image sets `MOVO_BIND_ADDRESS=0.0.0.0` internally for Docker port forwarding. Outside Docker the default is `127.0.0.1`. Desktop always uses loopback.

The Compose volume `movo-data` stores the library (including API keys) in `/data/library` and model files in `/data/models`. It is independent of your desktop library. Stop Movo with `docker compose down` before backing up the volume. Keep the same Compose project name and directory. **Adding `--volumes` deletes the data.**

To update, run `docker compose pull` followed by `docker compose up -d --wait`. To pin a release, set `MOVO_TAG=X.Y.Z` in a `.env` file next to `compose.yaml` for the standard image. For NVIDIA, replace `:cuda` with `:X.Y.Z-cuda` in the override file below.

### Optional GPU acceleration

The default image (`latest`) includes CPU and Vulkan support. The larger `cuda` image adds CUDA 12 for NVIDIA GPUs. Both use the same library and models.

**NVIDIA** — With [Docker Desktop and WSL 2](https://docs.docker.com/desktop/features/gpu/) or the [NVIDIA Container Toolkit on Linux](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/docker-specialized.html), save [compose.cuda.yaml](compose.cuda.yaml) as `compose.override.yaml` next to `compose.yaml`. Compose loads it automatically. It selects the CUDA image and requests GPU access together. Changing the image tag alone does not grant GPU access.

**Intel or AMD on Linux** — Keep the default image and use this `compose.override.yaml` instead. Set `RENDER_GID` in the shell or `.env` to the output of `stat -c %g /dev/dri/renderD128`. Adjust the device path if needed.

```yaml
services:
  movo:
    devices:
      - /dev/dri/renderD128:/dev/dri/renderD128
    group_add:
      - "${RENDER_GID:?Set the render device group ID}"
```

Run `docker compose up -d --wait` again. Check available devices with:

```sh
docker compose exec movo node --input-type=module -e "import {getAvailableBackendsAsync} from 'transcribe-cpp'; console.log(await getAvailableBackendsAsync())"
```

If only CPU appears, the engine will use CPU. If Docker cannot grant GPU access, remove the GPU override and restart the service.

### Building and publishing

To build from source, run `docker build -t movo:local .` and set `image: movo:local` in `compose.yaml`. For NVIDIA, run `docker build --target cuda -t movo:local .` and set that image in `compose.override.yaml` instead. No model weights are included.

The [Docker workflow](.github/workflows/docker.yml) tests both images without GPU hardware on pull requests, pushes to main and published releases. Publishing a stable GitHub release tagged `vX.Y.Z` matching `package.json` pushes both images to `ghcr.io/404brtk/movo` with tags `latest` and `X.Y.Z` for standard, `cuda` and `X.Y.Z-cuda` for CUDA. After the first push, [set the package visibility to public](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility) to allow anonymous pulls.

## Requirements for running from source

- Node **26.15.1**, pinned in `.node-version` and `.nvmrc`.
- Bun for installing dependencies and running project scripts.
- FFprobe for imports. Movo detects existing tools and offers an explicit download of FFmpeg and FFprobe when needed. The app starts without either tool or any model weights.
- Native model loading uses the bundled `transcribe-cpp` Node binding and its optional platform-native package. Keep optional dependencies enabled when installing the app. On Windows x64, native loading requires [Microsoft Visual C++ 2015–2022 Redistributable](https://aka.ms/vs/17/release/vc_redist.x64.exe) version 14.40 or newer. Cache discovery and model downloads do not load the native engine.
- For link downloads, both FFmpeg and FFprobe plus the [official yt-dlp standalone executable](https://github.com/yt-dlp/yt-dlp#installation). Movo detects an existing yt-dlp and offers an explicit download of a private copy when needed. Its bundled JavaScript components use Movo's Node executable.
- The system `tar` (on Linux with `xz`) for downloading/unpacking tools and running integration tests. Windows and macOS include one. Movo selects `%SystemRoot%/System32/tar.exe` on Windows so Git's bundled GNU tar cannot override it. It also stops process trees with `taskkill` from the same directory, so on Windows it refuses to start without an absolute `SystemRoot`. Existing FFmpeg/FFprobe installations can be used without unpacking anything.

Bun manages dependencies and invokes scripts. Node runs the backend and JavaScript tooling. Use the pinned Node version when installing dependencies because SQLite uses a native addon.

## Desktop builds

The [desktop guide](docs/desktop.md) covers running the same workspace in Tauri, testing its packaged Node backend and building local installers.

## Start developing

```sh
bun install --frozen-lockfile
bun run dev
```

Open `http://localhost:5173` or `http://127.0.0.1:5173`. The local API listens on `127.0.0.1:4310`; Vite proxies API requests while preserving the browser's host so same-origin checks work with either address. No model download is required. Husky installs the local pre-commit hook during dependency installation.

For the built application:

```sh
bun run build
bun run start
```

Open `http://127.0.0.1:4310`. The Node server serves both the browser application and API.

An optional `.env` file can override `PORT`, `MOVO_DATA_DIR`, `FFPROBE_PATH`, `FFMPEG_PATH` and `YTDLP_PATH`. The data directory must be absolute and defaults to `~/.movo`. Local databases and media/model files are outside the source tree. Copy `.env.example` only if overrides are needed. Leave executable overrides unset to use automatic discovery.

One backend owns a data directory at a time. Movo holds an exclusive SQLite transaction on the dedicated `instance.sqlite` file before opening the application database or recovering jobs; a second backend receives a clear error even when using another port. The lock is released on shutdown or process termination. The lock database remains in the data directory and must not be deleted while Movo runs. It holds no application data and does not block the application database. Independent data directories can be used by separate backends.

## Media tools

**Settings** lists FFprobe and FFmpeg under **Adding recordings**; **Import files** opens the same check when they are missing. Discovery tries an explicit executable override, then Movo's managed installation, then absolute directories on `PATH`. FFmpeg and FFprobe on `PATH` are taken from one directory, and copies that cannot run are skipped. Broken explicit overrides are reported instead of silently replaced. Imports require only FFprobe and check it before uploading or storing the file.

Choose **Download** beside the media tools to install a private copy of both executables. The arrow shows the package version, license, source and manual installation instructions. The row shows the compressed size and download progress. Downloads continue when the panel is closed or the page is reloaded. Movo verifies the pinned size and SHA-256, extracts only the selected executables and license, checks both executables, then activates the completed installation without restarting the app.

When a system copy works, Movo uses it, and the arrow beside the tool offers a private copy to use instead. **Update** appears when Movo pins a newer version than its private copy. **Remove private copy** makes Movo use a system copy again, if there is one. Movo never changes or removes system copies. yt-dlp has the same actions. Existing system installations and `PATH` are untouched.

Automatic downloads support Windows x64, Linux x64 with glibc 2.28 or newer, and macOS on Apple silicon and Intel. Other platforms can use manually installed tools. A stopped download is retried from the beginning; an interrupted staging directory is cleared on the next installation attempt. Replaced and removed private copies remain available to processes already using them until the next start, and a failed update or repair preserves the active installation. See [media tools](docs/media-tools.md) for sources, configuration and validation.

## Import local media

Choose **Import files** in the library, then add files with **Choose files** or drop them onto the dialog. Remove any file you do not want before choosing **Import**. Files are imported one at a time: each is streamed to managed storage and inspected with FFprobe before appearing in the list. A rejected file stays listed with its reason while the others continue. **Cancel** stops the current upload and keeps the files that were not imported listed. The dialog stays open until the import finishes or is cancelled, and the browser asks before leaving the page during an import. Turn on **Transcribe after import** to queue each recording for transcription as it is saved. FFmpeg is then checked before anything is uploaded; when the transcription model is missing, the first file is rejected without being stored and the import stops. The library records the original filename, media type, duration, size and import time. Files are limited to **10 GiB** each. Importing the same filename again creates a separate item.

Open an item to play or seek through its saved copy. **Save a copy** downloads the original imported bytes. Browser playback depends on the file's codecs; no automatic transcoding is performed. Supported containers include MP4/MOV/M4A, WebM/Matroska, MP3, WAV, Ogg, FLAC and AAC. No model weights are required.

Choose **Rename recording** from a recording's **More actions** menu to change its library title. The original filename and saved bytes stay unchanged; transcript downloads use the updated title. Titles accept 1–512 characters without control characters, with surrounding whitespace removed.

**Delete recording…** in **More actions** asks for confirmation before permanently removing Movo's saved copy, its transcript, temporary files and linked download history. Imported originals and shared models stay untouched. Cancel a queued or running transcription first; a download still publishing its recording must finish. Removing a downloaded recording also allows its source URL to be downloaded again. Missing saved copies can still be removed from the library.

Choose **Remove saved copy…** in **More actions** of a transcribed recording to free up disk space while keeping it in the library. After confirmation, Movo permanently deletes its saved copy; the title, transcript, text/subtitle exports and download history stay. Playback, **Save a copy** and transcribing again are no longer available, and the library shows the size as removed. The action appears only once a transcript exists and is rejected while a transcription is queued or running or a download is still publishing the recording. Imported originals stay untouched. A downloaded recording keeps its completed download, so the same link and option are not downloaded again; delete the recording first to download it anew. **Delete recording…** still removes the whole item.

Each library row has the same **More actions** menu, shown on hover or keyboard focus and always on touch screens; right-clicking a row or a long press opens it too. Both menus offer **Copy transcript** and **Export transcript** for recordings with spoken words; the row menu also offers **Transcribe** for recordings without a transcript and **Select**. A downloaded recording's site name, in its library row and in place of the stored file name on the recording page, opens the original source, and both menus offer **View original source** and **Copy link**. **Rename recording** edits the title in place: **Enter** or leaving the field saves it, **Esc** cancels, and an empty or unchanged title keeps the current one. With a row focused, **↑** and **↓** move between rows, **F2** renames it and **Delete** asks to delete it.

Choose **Pin recording** from either menu, press **P** on a focused library row, or select recordings and choose **Pin** to keep them in a **Pinned** section at the top of the library in every sort order. **Unpin recording**, **P** again or **Unpin** on a selection of pinned recordings returns them to their usual place. Search results keep their own order and mark pinned recordings with a pin beside the title.

To act on several recordings, tick the checkbox that replaces a row's preview on hover or choose **Select**. **Shift**-click selects a range, and the **Select all** checkbox in the selection bar selects every listed recording; unticking it clears the selection. The bar replaces the filters and offers **Transcribe** for selected recordings without a transcript and **Delete…**, which asks once and deletes them one by one. Recordings that could not be deleted stay selected with their reasons, so confirming again retries only them. **Esc**, **Clear selection** or a new search or filter clears the selection.

Deletion and saved-copy removal keep the saved copy under a temporary `.deleting` filename until SQLite commits. A failed transaction restores the file alongside its metadata. Before starting workers or serving requests, Movo recovers pending files for recordings that still have a saved copy and removes remnants of committed deletions and removals. Recovery never overwrites an existing media file. If cleanup fails after the deletion commits, the confirmation shows a warning and offers a return to the library; close apps using the copy or check permissions, then restart Movo to retry cleanup.

To check the current workflow, import a small recording, open its library entry, play and seek, then refresh the page. Restart the app to verify that the entry remains. Use **Save a copy** to retrieve its stored bytes; the original file should remain in its original location.

Metadata is stored in `MOVO_DATA_DIR/app.sqlite`; managed copies are stored in `MOVO_DATA_DIR/media/` under generated identifiers. Original source files are never moved, changed or deleted. Normal import failures remove their partial copies. If the app stops abruptly during an import, the next start removes the partial copy; interrupted imports are not resumable. A stop in the brief moment between storing the finished copy and saving its metadata can still leave an unindexed file, which is not shown or served. Before an update changes the database structure, Movo saves `app.sqlite.backup`; see [database backup](docs/database-backup.md) for its contents, including API keys, and how to restore it.

The local API provides `GET /api/media`, `POST /api/media`, `GET /api/media/:id`, `PATCH /api/media/:id`, `DELETE /api/media/:id`, `PUT`/`DELETE /api/media/:id/pin`, `GET`/`HEAD /api/media/:id/file` and `DELETE /api/media/:id/file`. Rename requests use JSON `{ "title": "New title" }` with a 4 KiB body limit. Delete returns the removed metadata with an optional `cleanupError` after committed cleanup failure, or HTTP 409 while related work is queued or running. Import requests contain the raw file body and a URI-encoded filename in `X-File-Name`. The optional `transcribe=true` query parameter checks the transcription prerequisites before storing the body and queues the transcription together with the saved recording; other values return HTTP 400. A request closed before the recording is saved stores nothing. Metadata responses follow the Effect schemas in `src/shared/contracts/media.ts`. `GET /api/media` accepts the optional `q` (up to 200 characters), `kind` (`audio`, `video`), `transcript` (`available`, `missing`) and `sort` (`relevance`, `newest`, `oldest`, `title`) query parameters and returns HTTP 400 for other values; its response follows `src/shared/contracts/library.ts`: the matching `items`, each with its `transcription` state and a `match` object on search results whose passages carry the speaker's name when that speaker was named, and `transcribing`, which is true while any transcription is queued or running. `transcription` is `active` while the recording's transcription is queued or running, `done` when it has a transcript, `stopped` when its last attempt failed, was cancelled or was interrupted without leaving a transcript, and `none` when it was never transcribed. Playback supports HTTP byte ranges.

## Organize recordings with tags

Choose **Tags…** from a recording’s menu, press **T** on a focused library row, or use **Add tags** on the recording page. Type to find or create a tag. The ⋯ menu beside a tag lets you rename it, change its colour or delete it. Deleting an assigned tag asks for confirmation and keeps the recordings. The library supports 500 distinct tags. Each recording can have 20, and each name can contain up to 64 characters.

Select up to 1,000 recordings and choose **Tags** to edit them together. A dash marks a tag assigned to part of the selection. Choose it to add it to all selected recordings. In either import dialog, the selected tags apply to every file or link. Download jobs retain their tags across restarts. The download dialog leaves skipped links unchanged. When the API receives an already saved link, it applies new tags up to the recording limit.

Use **Tags** in the library search field or type **#** and choose an existing tag. The URL keeps the selected filters. Results must have every selected tag. Text search still searches recording titles and transcripts. Backspace in an empty field removes the last token.

The local API lists and creates tags at `GET /api/tags` and `POST /api/tags`. Rename or recolour with `PATCH /api/tags/:id`, or delete with `DELETE /api/tags/:id`. Use `PUT /api/media/:id/tags` with `{ tagIds }` to replace one recording’s tags and `POST /api/media/tags` with `{ mediaIds, add, remove }` to update up to 1,000 recordings atomically. Listing and importing media accept comma-separated IDs in the `tags` query parameter. Download requests accept an optional `tagIds` array.

## Search the library

Type in **Search** above the library list to find recordings by title, transcript, speaker name, summary or key point. Every word must appear somewhere in the recording’s indexed text, and each word also matches longer words that start with it, so `nagra` finds “nagranie” and “nagrania”. Case and Latin diacritics are ignored, including letters such as ł, ø, đ and ħ: `lodz` finds “Łódź”. Search punctuation and operators are treated as plain text.

Transcript results show up to three matching passages with their timestamps and the number of further matches. Choose a passage to open the recording at that moment; the player starts there and the transcript scrolls to the passage. A transcript kept during a replacement transcription remains searchable until the new one completes. Recordings whose saved copy was removed stay searchable; their passage links open the transcript at that passage.

**Type** limits results to audio or video, **Transcript** to recordings with or without a saved transcript, and **Sort by** orders them by best match (while searching), newest, oldest or title. The search, filters and order are kept in the page address, so they survive a refresh and the browser's back button. **Clear search and filters** appears when nothing matches. While any transcription is queued or running, the library refreshes every two seconds, so a finished transcript appears in filtered and search results without reloading.

Search uses two SQLite FTS5 full-text indexes in `app.sqlite`: one row per recording (title, transcript, speakers, summary and key points) decides which recordings match and how they rank, and one row per transcript passage, with its start time, supplies the previews. Search therefore never reads the stored transcripts. Movo updates both indexes in the same transaction as imports, renames, deletions, transcript changes and summary changes. When the passage rules or the search text folding change, Movo rebuilds the indexes once at startup.

### Search by meaning

**Search by meaning** under **Library search** in Settings is experimental. It also finds passages that say the same thing in other words, so “jak przetrwać okres próbny” can find a talk about the first months in a new job. It also finds recordings in another language, and translations are searched by meaning too. It is off by default; **Download model** downloads the 209 MiB EmbeddingGemma model, used under the Gemma Terms of Use (see [model setup](docs/models.md#search-by-meaning)), turns it on and prepares the saved transcripts and their translations in the background, on this computer. Once the model is installed, a switch turns it off and on again. Settings shows the download, how many transcripts are ready and a failure with **Try again**; results already include the ready transcripts, and the library notes while some are still being prepared.

With it on, the library lists word matches and meaning matches together, ordered by best match. A recording found only by meaning shows the passage that matched best, with its time and without highlighted words, and opens at that moment in the language it was found in. Filters apply to both kinds of match. MCP's `search_library` and Ask use the same search. Turning it off removes the prepared index and returns to word search alone.

## Download from a link

Choose **Download from link** in the library or in **Downloads** and paste one or more links into **Add links**, or type one and press Enter. Individual links become rows in paste order. The same item pasted twice keeps one row. Text that is not a link stays in the field. Movo recognizes each site instantly, then asks yt-dlp for the title and duration of two links at a time, so rows fill in while you choose options. If yt-dlp is missing or broken, Movo shows the **yt-dlp** row and checks the links once it is ready. Choose **Download** beside yt-dlp to install a private copy of the pinned official release. It is usable as soon as the download completes, without restarting. Discovery, verification and supported platforms follow the same rules as media tools. See [media tools](docs/media-tools.md#yt-dlp).

A single YouTube playlist or channel link opens **Choose videos** inside the dialog. Channel links using `/@handle` or `/channel/UC…` open the **Videos** tab. In a mixed paste, use **Choose videos** next to a collection. A watch link with a supported playlist adds the video and offers **Choose from playlist**. A Mix watch link adds only the linked video. For a standalone Mix, paste a link to a specific video.

Select videos and choose **Add videos** to put them in the draft in source order. **Select all loaded** selects the loaded videos that can be added to the draft. **Load more** continues the same YouTube listing, 50 entries at a time, and keeps your current selection. If the listing stops or expires, you can still add your selected videos before choosing **Start again**. **Back** returns to the draft with your options. After submitting a batch, open the loaded collection again to select more videos with the same options.

Each row has its own **Video** or **Audio** choice, and **Set all to** changes every row at once. New rows start with the last choice made. Apple Podcasts episodes show **Audio only** and are always saved as audio. **Quality** and **Transcribe after download** are shared and apply to every row; Quality appears only while a row is saved as video. Rows that cannot be downloaded are skipped and listed first with the reason: an unsupported site, a source yt-dlp could not open (with **Check again**), or an item already saved or queued with the same choice (with **Open** when it is in the library). A link whose earlier download with the same choice failed, was cancelled or was interrupted is downloaded again. **Remove skipped** clears them, and the download button counts only the rows that will be queued. Rows still being checked are queued too and checked when their download starts. After **Download**, you stay on the current page and a notice confirms how many downloads were added and offers **View downloads**. Open **Downloads** from the download icon at the right of the header to see the selected option, the source site, the downloaded and expected size, and to cancel or retry. While a download runs, the icon becomes its progress. Downloads that failed or were interrupted since you last opened **Downloads** show as a count to retry. **Remove from list**, in a download's **⋯** menu or its right-click menu, and **Clear** next to **Recent** remove finished, failed, cancelled and interrupted downloads from this history; active downloads must be cancelled first. Recordings stay in the library, and a link already saved there with the same choice is still skipped as already saved. You can open another recording while a download runs, close the tab or reload it. Keep the local Node server running.

Turn on **Transcribe after download** before choosing **Download** to queue local transcription automatically after the recording is saved. This works with video and audio from every supported site. The backend checks FFmpeg and the chosen transcription model before accepting this option; it never installs tools or weights automatically. The switch is off by default.

The option persists with the download, including retries and restarts. Download completion and creation of the transcription job are committed together; recovery also queues transcription if the recording was already saved when Movo stopped. Failed or cancelled downloads do not start transcription. In **Downloads**, completion means the media is saved; click the row to open the recording for transcription progress, cancellation, retry and the eventual text/export actions. A transcription failure leaves the recording and completed download intact. Both stages continue independently of the browser while Movo runs.

The defaults are one active download, video up to 1080p and a 10 GiB size limit. **Quality** offers 480p, 720p, 1080p or **Best**. Limits apply to the shorter side of the frame, so a vertical 1080×1920 video counts as 1080p: lower-resolution sources remain lower, nothing is upscaled, and a source without a format within the limit fails instead of exceeding it. **Best** removes the cap. A format with unknown dimensions is used only when no format with known dimensions fits. Movo prioritizes resolution and frame rate, then prefers H.264/AAC and requests MP4 merging without transcoding.

**Audio** downloads the best available audio-only stream. YouTube audio keeps its source container. Audio from the other sites uses FFmpeg to extract the source audio without keeping video; if no audio-only stream is available, it temporarily downloads the combined video/audio file first. TikTok audio always comes from the combined file, because its audio-only stream is the post's background sound rather than the recording. Apple Podcasts episodes are saved as audio whichever option is selected; FFmpeg fetches video podcasts, which Apple serves as HLS streams, before their audio is extracted. Twitch clips and TikTok videos only offer combined video/audio formats, so their video quality is chosen among those. Audio extraction uses yt-dlp's `best` audio format rather than forcing MP3. FFprobe inspects every result before it is saved; FFmpeg is required for video merging and audio extraction. Actual codecs depend on the source, so browser playback is not guaranteed for every file. The same 10 GiB download limit applies to both modes, including a temporary combined stream. Format selection uses [yt-dlp's documented filters and sorting](https://github.com/yt-dlp/yt-dlp#format-selection).

Downloads support single, public, completed items: YouTube videos, X posts with one directly attached video, TikTok videos, Instagram posts and reels, Facebook videos and reels, Twitch videos and clips, Apple Podcasts episodes, and Google Drive and Dropbox files shared with anyone who has the link. Each link is normalized to one canonical URL per item and checked against the extractor and item ID that yt-dlp reports. Both `x.com` and `twitter.com` links are accepted and normalized by post ID, including supported mobile aliases and share parameters. Collection browsing covers public and unlisted YouTube playlists and the **Videos** tab of public channels. Mixes, **Shorts** and **Streams** tabs, signed-in collections and collections from other sites are unsupported. Posts with multiple videos, external players, broadcasts, individual `/video/N` or `/photo/N` attachment links, and live or upcoming streams are also unsupported. TikTok short links (`vm.tiktok.com`), `fb.watch` links, Instagram stories, Apple Podcasts show pages, Drive folders, Dropbox folders and Dropbox links without their `rlkey` are not supported. Private Drive and Dropbox files need sign-in, so download them yourself and import the file. Reddit and Spotify are not supported; Spotify streams are DRM-protected. Public-source access can still be blocked or limited by the service; access failures outside YouTube show guidance rather than asking for account cookies.

Jobs, source URLs and selected download options persist in SQLite. The same normalized URL and option return their existing job, and adding a failed, cancelled or interrupted one again queues it like **Retry**; different qualities or audio create independent jobs and library entries. Use **Retry** for a failed, cancelled or interrupted job. Retry preserves its selected option, starts from the beginning and goes to the end of the queue. Queued jobs start automatically after a restart; an active download interrupted by shutdown needs an explicit retry. If the media was already published before an interrupted job could record completion, startup reconciles it with the library. Run one Movo backend per data directory.

Requesting automatic transcription for an existing download enables it on that job without downloading another copy. A subsequent download-only request does not remove the earlier transcription request. Existing transcription jobs and results are preserved, including cancelled or failed attempts; use transcription's explicit retry rather than submitting the download again. Existing downloads migrate with automatic transcription disabled.

Existing jobs migrate to the previous default, video up to 1080p, without changing IDs, saved media references, results or cleanup warnings.

Concurrent retry requests are serialized so a second request cannot remove files from a newly started attempt. Retrying a job already requeued or running is rejected. Once accepted, a retry finishes cleanup and requeueing before interruption can release its lock.

Partial files and private source metadata stay in `MOVO_DATA_DIR/downloads/<job-id>/`. Successful downloads are inspected by FFprobe and moved into the regular library, retaining their source URL. Cancellation waits for the owned process tree to stop and removes its temporary files. Normal completion/failure also removes staging files; restart clears staging for finished or interrupted jobs. The final save to the library finishes before cancellation or shutdown can interrupt it.

If temporary files cannot be removed, Movo records a separate cleanup warning on that job and continues serving the library and other downloads. Saved media stays available. Retrying a failed, cancelled or interrupted job first requires successful cleanup; restarting Movo also attempts cleanup again without discarding the original download error.

The API provides `POST /api/downloads/preview` with a JSON `{ "url": "https://www.youtube.com/watch?v=…" }` body. `POST /api/downloads/collection` accepts a canonical YouTube playlist or channel videos URL as `url` and an optional `cursor` from the previous response. It returns `title`, `videos` and `nextCursor` without queuing downloads. Omit `cursor` to start a new listing. A null `nextCursor` marks the end. An expired cursor returns HTTP 409. `POST /api/downloads` accepts a nonempty `links` array of objects with a `url` and optional `title` and `preset`. Available presets are `video-480p`, `video-720p`, `video-1080p`, `video-best` and `audio`. Omitting the preset uses `video-1080p`. Optional `transcribe: true` requests transcription after download. The request returns one job per link, in request order, and queues nothing if any link is invalid. Download request bodies are limited to 1 MiB. Job responses include `preset` and `transcribe`. Other endpoints are `GET /api/downloads`, `GET /api/downloads/:id`, `POST /api/downloads/:id/cancel` and `POST /api/downloads/:id/retry`. Enqueue and retry return HTTP 202 after validation and optional transcription prerequisites. The workers own processing independently of the request. Contracts live in `src/shared/contracts/downloads.ts`.

## Install a transcription model

On the first start with an empty library and no transcription model, Movo opens a short setup instead of the library. It asks for the interface language, then shows what it can download with each size and source: FFmpeg/FFprobe and Parakeet Ultra are required for transcription, while yt-dlp for links and Nemotron speaker labels are optional. Parts already installed are marked ready. Nothing is downloaded until **Download** is chosen; the downloads then continue in the background while the last step offers to connect an AI model for Ask, which can be skipped. The setup is shown once per browser profile. The header shows tool and model downloads as well as link downloads; with several at once it opens a list that links each one to **Settings** or **Downloads**.

Open **Settings** from the header. **Transcription model** offers **Parakeet Ultra** (740 MB, fast, 25 European languages, the default), **Cohere Transcribe 2** (2.35 GB, the most accurate, slower, 12 languages) and **Cohere Transcribe 2 Nano** (528 MB, the smallest, 12 languages), all as GGUF conversions published by Handy. The details of each show the size, license, source and supported languages. Choose **Download** next to a model explicitly; opening the app or the catalog never downloads weights. A completed download makes that model the choice for new transcripts, and you can switch between the downloaded models at any time. Optional **Speaker labels** label who speaks when in new transcripts: **Up to 8 speakers** with Nemotron (109 MB, fast, for most recordings) or **Up to 32 speakers** with Pyannote, which includes Pyannote segmentation and CAM++ (34 MB, slower because it runs only on the processor, for larger groups). Download either one next to its option; a completed download turns it on, and **Off** turns speaker labels off. Speakers can then be named, merged and moved between passages.

Movo reuses the pinned weights from your shared Hugging Face cache, including files downloaded by Handy, without another copy or an installation manifest. It verifies size, SHA-256 and GGUF metadata on discovery and remembers the result in memory while the file is unchanged. The cache defaults to `~/.cache/huggingface/hub`; `HF_HUB_CACHE`, `HF_HOME` and `XDG_CACHE_HOME` can override it.

New downloads use unique temporary files and publish verified weights without overwriting existing shared files. They continue while you browse or reload, provided the backend remains running, and support cancellation and retry. Damaged shared files require explicit repair through your cache-management tool. Model setup checks the artifact without loading it into the native engine; runtime compatibility is checked when the engine is used. See [model setup](docs/models.md) for storage, provenance and validation limits.

## Transcribe a recording

Open a saved recording and choose **Transcribe**. Movo uses the transcription model chosen in **Settings** locally on a supported GPU when one is available, otherwise on the CPU, and shows which device runs it, step by step. Audio is prepared with FFmpeg. A missing model links to **Settings**, and a failed transcription offers **Media tools** next to **Retry transcription**. Transcribing never downloads a model automatically.

One transcription runs at a time; other recordings wait in the persistent queue. You can navigate away or reload while it runs. Choose **Cancel transcription** to stop it, **Retry transcription** after failure or interruption, or **Transcribe** again after cancelling. A recording has one saved transcript. While the recording plays, the current passage and word are highlighted. Click a passage's timestamp to seek its player. A successful recording without recognized speech shows an explicit empty result.

Completed transcripts with speech offer **Copy transcript** and **Export transcript** (**Download TXT**, **Download SRT**, **Download VTT**) above the passages and in **More actions**. The toolbar icons show labels on hover or keyboard focus. TXT and copying contain plain text; SRT and VTT contain timestamped subtitles. Downloads use UTF-8 and the recording title as the suggested filename. Clipboard failures show guidance and leave TXT available. Exporting reuses the saved result without running the model again.

Completed transcripts survive restarts. Queued work resumes; an active operation interrupted by shutdown needs an explicit retry. Temporary audio is separate from saved media and shared model weights. Long recordings need additional disk space and memory for decoded audio. See [local transcription](docs/transcriptions.md) for storage, resource use and HTTP endpoints.

## Summaries and chapters

Open a transcribed recording and choose **Write summary and chapters**. The default Ask model writes a short summary in the transcript’s language, with a bold opening sentence and key points that link to the recording. Generation starts only when you ask. You can leave the page while it runs, or choose **Stop** to keep the previous version.

New downloads keep chapters supplied by the source. When chapters already exist, **Write summary** preserves them. Choose a chapter in the left column or tap the chapter title in the phone player to jump to it. The transcript shows chapter headings and the timeline shows their boundaries.

Use **More actions → Chapters…** to add the first chapter by hand. In **Chapter actions** you can add a chapter at the current time, copy the list for a video description or replace it using the model. On a focused chapter, **F2** edits its title and time, and **Delete** offers **Undo**. The summary’s menu lets you edit the text and timed key points. After a transcript edit, **Update** lets you write a fresh summary.

Library search matches the summary and key points. Ask chats about the recording receive the summary and chapters, and MCP clients read them with `get_recording`. Transcript exports contain only the transcript; choose **Copy summary** in the summary’s menu to take it elsewhere.

## Use Movo from an AI agent

The running backend also serves an MCP endpoint at `http://127.0.0.1:4310/mcp`. Register it in any MCP client that supports Streamable HTTP, for example `claude mcp add --transport http movo http://127.0.0.1:4310/mcp` or `codex mcp add movo --url http://127.0.0.1:4310/mcp`. Agents can search the library, read transcripts, download links, import local files by absolute path, start, cancel and retry transcriptions, rename recordings and remove them. Installing the model, FFmpeg/FFprobe or yt-dlp stays in the app. The endpoint has the same local-only access rules as the HTTP API. See [MCP access](docs/mcp.md) for the tools and client setup.

## Verification

```sh
bun run check
bun run test:e2e:install
bun run test:e2e
```

`bun run test:tools:real` is an opt-in check that downloads the platform's pinned package into a temporary directory, imports real audio and converts it using the managed executables. It requires internet access and is excluded from ordinary tests and CI.

`bun run test:downloads:real` separately previews and downloads short public YouTube and X videos in video and audio-only modes, validates their library entries and decodes the first second of audio, then removes the temporary databases and media. It requires internet access, yt-dlp, FFmpeg and FFprobe. Set `MOVO_TEST_X_URL` to your chosen public X post with one video; no X post is bundled as a default. The suite fails before any downloads if this variable is missing. `MOVO_TEST_YOUTUBE_URL` optionally selects another YouTube source. Ordinary tests and CI use synthetic source/process fixtures and never contact those services.

`bun run test:models:real` separately downloads the pinned model into an isolated temporary HF cache, verifies and loads it with the real native engine, checks rediscovery, then removes the weights and temporary files. Ordinary tests use tiny generated GGUF files and real temporary caches, including concurrent Node writers. They initialize the native engine without weights and reject a tiny invalid model. They do not download models or run speech inference.

`check` verifies formatting, linting, types, fast tests and the production build. Browser tests use a fresh temporary data directory and the built server. On Linux, browser system packages can be installed with `bun run test:e2e:install --with-deps`.

Pre-commit formats/lints staged files, then runs type checks and unit tests. CI checks the application and Chromium flows on Ubuntu and Windows, using Movo's pinned FFmpeg package. The workflow uses read-only repository permissions and commit-pinned actions.

See [testing policy](docs/testing.md) for test selection and [custom lint rules](tooling/lint/README.md) for rule development. Authored JavaScript/TypeScript comments are lint errors; the generated route tree is excluded.

## Project layout

[AGENTS.md](AGENTS.md) holds project-specific agent instructions; `CLAUDE.md` imports it. Shared docs describe supported code and contributor workflows. Exploratory research and personal planning notes belong in ignored `.agent-notes/`.

Browser code lives in `src/web`, server code in `src/server`, and browser-safe schemas in `src/shared`. TanStack generates `src/web/routeTree.gen.ts`; keep that file generated rather than editing it. `bun run routes:generate` refreshes it before type checking/building.

Drizzle schemas live in `src/server/**/*.schema.ts`; generated, versioned migrations are committed under `migrations/`. The server applies pending migrations when opening the database, after saving a [backup of an existing library](docs/database-backup.md). After a schema change, use `bun run db:generate` and restart the app. `bun run db:migrate` also applies migrations explicitly to the configured data directory, but it does not create a backup; stop Movo and copy the data directory first if it matters.

## Dependency updates

`bun run audit:runtime` checks production dependencies; `bun run audit` includes development tools. Inspect the current command output for findings rather than relying on a dated audit snapshot.

Keep one Bun lockfile. Check the selected libraries' current documentation before changing APIs, then run all checks and browser tests. Update native dependencies using the pinned Node version. Model weights, downloaded media, databases and secrets do not belong in Git.

## Ask

**Ask** answers questions about transcripts with a model you connect on the **Settings** page: an Anthropic, Gemini, OpenAI or OpenRouter API key, or a server such as Ollama, LM Studio, Jan or llama-server on this computer or your home network. Open it beside a recording with **Ask** or `/`, or across the library from the **Ask** tab. Every transcript change it proposes waits for your approval. See [Ask](docs/ask.md) for connections, keys, tools and context handling.

## License

[MIT](LICENSE)
