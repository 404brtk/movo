# Local model setup

Model weights are optional. The library, imports and link downloads work without them. This feature manages model availability; transcription jobs and transcript presentation are separate product work.

## Supported models

**Transcription model** in Settings chooses which model makes new transcripts. Each option shows its strength and size, whether it is installed, its own **Download** action and progress, and details with its size, license, languages, source and cache state. Only a verified model can be chosen, and a completed download makes that model the choice. The choice is stored in the `model_settings` table of `MOVO_DATA_DIR/app.sqlite`, and each transcription job keeps the model it was queued with. If the chosen model later disappears from the cache, it stays the choice, Settings asks to download it or choose another option, and transcription reports that it is missing; Movo never switches to another model by itself.

All of them run through `transcribe-cpp`, which uses the graphics card when one is available and the processor otherwise, and give a time for each word.

**Parakeet Ultra** (`parakeet-ultra-q8`) is the default. It is fast and knows 25 European languages.

- Upstream model: [Moondream Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra), post-trained from NVIDIA Parakeet v3.
- Converted weights: [Handy GGUF repository](https://huggingface.co/handy-computer/parakeet-ultra-gguf/tree/39eeb55181f0d354fd934f06e92fd8d5037fed8e), revision `39eeb55181f0d354fd934f06e92fd8d5037fed8e`.
- File: `parakeet-ultra-Q8_0.gguf`, exactly `740363168` bytes, SHA-256 `007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59`.
- License: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); retain attribution to the upstream model and conversion publishers.

**Cohere Transcribe 2** (`cohere-transcribe-2-q8`) is the most accurate of the three in published benchmarks, and the slowest.

- Converted weights: [Handy GGUF repository](https://huggingface.co/handy-computer/cohere-transcribe-2.0-gguf/tree/c5ee570b152bafdede71a08da15a10526d889209), revision `c5ee570b152bafdede71a08da15a10526d889209`, which links the upstream model.
- File: `cohere-transcribe-2.0-Q8_0.gguf`, exactly `2352361856` bytes, SHA-256 `5541edf296d1c2eac72aa299d653ad750dc1161c8986e1a3df560c3f1507d9ca`.
- License: [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).

**Cohere Transcribe 2 Nano** (`cohere-transcribe-2-nano-q8`) is the smallest.

- Converted weights: [Handy GGUF repository](https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/tree/e964315c3683c5c767418452ccce0819f455ac11), revision `e964315c3683c5c767418452ccce0819f455ac11`, which links the upstream model.
- File: `cohere-transcribe-2.0-nano-Q8_0.gguf`, exactly `527797280` bytes, SHA-256 `2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89`.
- License: [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).

Both Cohere models also recognize Chinese and Japanese, but Movo leaves these out of their listed languages: without spaces between words, a passage of up to about 30 seconds comes back as a single word, too coarse for speaker labels, following playback and subtitles. Cohere Transcribe 2 can leave out sentences that repeat word for word many times in a row, without reporting an error; on 55 minutes of real conversations it left out no passage that the other models found.

## Speaker labels

**Speaker labels** in Settings chooses how new transcripts label who speaks when: **Off**, **Up to 8 speakers** with Nemotron or **Up to 32 speakers** with Pyannote. Its options work like those of the transcription model and also show the hardware the model runs on (**GPU or CPU** or **CPU only**) and, in the details, the files it includes when there are several. The two files of Pyannote come from different projects, so each has its own license and source link. Until a speaker model is downloaded, speaker labels stay off. A capture of computer sound with the microphone still labels **You** and **Others** without a speaker model.

**Nemotron** (`nemotron-3-diarization-q8`) runs through `transcribe-cpp`, on the graphics card when one is available and on the processor otherwise. It is fast and suits most recordings. It labels at most eight speakers, so a recording with more people has some of them merged.

- Converted weights: [Handy GGUF repository](https://huggingface.co/handy-computer/Nemotron-3-Diarization-gguf/tree/dfb4385f5adcd8a108821404b787dbf3835b4590) of NVIDIA Nemotron 3 Diarization, revision `dfb4385f5adcd8a108821404b787dbf3835b4590`.
- File: `Nemotron-3-Diarization-Q8_0.gguf`, exactly `108664384` bytes, SHA-256 `8bb6dbb3de10c94f2b413e83e0219f6a7c4a86e3a9be3074e2b46e17b9770028`.
- License: [OpenMDW 1.1](https://openmdw.ai/license/1-1/).

**Pyannote** (`pyannote-campplus`) finds how many people speak, up to 32, and suits larger groups. It includes two models, listed in its Settings details with their sizes: Pyannote segmentation finds speech and speaker changes, and CAM++ describes each voice. It runs only on the processor, so it is slower than Nemotron although its files are smaller: about two minutes for half an hour of audio on a six-core desktop processor. Its **Download** action reports the combined size and progress of its two ONNX files. If automatic detection finds more than 32 speaker groups, Movo repeats diarization with 32 groups and saves the transcript with those labels.

- Segmentation, which finds when someone speaks and where the speaker changes: [sherpa-onnx conversion](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/tree/9403a6902bb58e3d5ae8c7e77c3422de279db2e0) of [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0), file `model.onnx`, exactly `5992913` bytes, SHA-256 `220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079`, [MIT license](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/blob/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/LICENSE).
- Speaker embedding, which describes each voice so that the same speaker is recognized across the recording: [sherpa-onnx copy](https://huggingface.co/csukuangfj/speaker-embedding-models/tree/7829dca2f727a909e19d85983779c16db91a8f98) of CAM++ from [3D-Speaker](https://github.com/modelscope/3D-Speaker), trained on Chinese and English speech, file `3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`, exactly `28281165` bytes, SHA-256 `53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b`, [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).

The distance threshold for grouping voices, 0.8, was chosen on 19 public recordings, three hours in total: three AMI meetings and 16 VoxConverse clips. The mean diarization error was 15.6% at 0.65, 13.8% at 0.7, 14.0% at 0.75, 12.9% at 0.8 and 16.4% at 0.9. Lower thresholds split one person into several speakers and higher ones merge different people.

The pinned `sherpa-onnx-node` package runs both Pyannote files on the processor; its prebuilt packages do not include a GPU runtime; see the [sherpa-onnx speaker diarization documentation](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/index.html).

Earlier versions used Sortformer for up to four speakers and WeSpeaker inside Pyannote. An upgrade moves a choice of Sortformer to Nemotron and of the earlier Pyannote to the current one, which then has to be downloaded once. Saved transcripts keep the name of the model that labeled them. Movo leaves the earlier files in the shared cache, where other programs may use them; remove them with your cache-management tool.

## Search by meaning

**Search by meaning** under **Library search** in Settings uses **EmbeddingGemma 300M Q4** (`embeddinggemma-300m-q4`). The feature is marked experimental. **Download model** downloads the model and turns the feature on; once the model is installed, a switch replaces the installed status, and turning it off keeps the files in the cache and removes only the prepared index.

- Model: [onnx-community/embeddinggemma-300m-ONNX](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX/tree/5090578d9565bb06545b4552f76e6bc2c93e4a66), revision `5090578d9565bb06545b4552f76e6bc2c93e4a66`, an ONNX conversion of [google/embeddinggemma-300m](https://huggingface.co/google/embeddinggemma-300m) under the [Gemma Terms of Use](https://ai.google.dev/gemma/terms). The model details in Settings name the license, like those of the other models. Movo does not ship or host the weights; they are downloaded from Hugging Face when the user turns the feature on, and using the model is subject to those terms and the [Gemma Prohibited Use Policy](https://ai.google.dev/gemma/prohibited_use_policy).
- `onnx/model_q4.onnx`, exactly `519322` bytes, SHA-256 `ad1dfee81a70f7944b9b9d1cc6e48075b832881cf33fab2f2b248be78f3f0043`.
- `onnx/model_q4.onnx_data`, exactly `196725760` bytes, SHA-256 `599962c3143b040de2dd05e5975be3e9091dd067cacc6a8f7186e3203bab9e02`. ONNX Runtime loads it from beside `model_q4.onnx`.
- `tokenizer.json`, exactly `20323312` bytes, SHA-256 `4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47`.
- `tokenizer_config.json`, exactly `1156830` bytes, SHA-256 `3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a`.

The pinned `onnxruntime-node` package runs the model on the processor in a separate Node process, with half of the processor's threads, started on the first search or preparation and stopped after five minutes without work. Its install script only fetches CUDA libraries on Linux x64, which Movo does not use, so it stays blocked. The model card states that EmbeddingGemma does not support `fp16` activations, so only the 4-bit weights with 32-bit activations are used. Movo reads the model's `sentence_embedding` output, prefixes queries with `task: search result | query: ` and transcript windows with `title: {recording title} | text: `, as the model card recommends, and keeps at most the model's 2048 tokens per text, ending with the final token.

Movo splits each saved transcript and translation into windows of up to 70 seconds and 1400 characters from whole passages, each starting with the last passage of the previous one, and stores a 768-number vector per window in `semantic_sources` and `semantic_windows` of `app.sqlite`. Each prepared transcript records its version, the recording title and the model, prompt and window rules, so an edit, a replaced transcript, a new translation or a model change is prepared again, and outdated windows are never searched in the meantime. A renamed recording is also prepared again; its transcript has not changed, so its previous windows stay searchable until then. Preparation waits while a transcription runs; a transcription that starts mid-transcript stops the preparation of that transcript after its current batch, and it is prepared again afterwards. While the model is not installed, search uses words only and the library shows no preparation note. If the model process fails while preparing or searching, search by meaning stops until it is turned on again; searches keep their word matches and the library and Settings show the failure. Deleting a recording or translation deletes its windows. A search compares the query with every current window, keeps the best window of each recording and, among recordings at least 0.35 similar, those within 0.1 of the best match, at most 20; it then merges them with word matches by reciprocal rank fusion.

The model and the limits were chosen on a real library of 27 Polish and English recordings with 53 questions: 30 asked in the recording's language, 13 in the other language and 10 the library cannot answer. Multilingual E5 Small, Base and Large, BGE-M3 and EmbeddingGemma were compared, each quantized and at full precision; quantization did not change the results. The E5 models gave every question scores between about 0.7 and 0.9, so unanswerable questions scored as high as right answers and no limit separated them, and they rarely found a recording from the other language. Windows of 35 seconds, 70 seconds and 2 minutes were then compared, each with one shared passage or half a window of overlap, and with `none` or the recording title in the document prompt. The title helped at every window size, most for questions in the other language; half-window overlap nearly doubled the windows without finding more; 70-second windows matched 35-second ones with less than half as many windows. With these rules, the best match for an unanswerable question scored at most 0.31 while the right recordings found first scored at least 0.39, and 0.35 sits between them. With these limits 28 of 30 same-language and 13 of 13 other-language questions kept the right recording, no unanswerable question returned a recording, and on average fewer than one other recording appeared beside the right one. Preparing that library took under three minutes; a single query takes about 10 milliseconds.

## Model catalog

The catalog is shipped with Movo. Each model has a role, `transcription`, `speakers` or `search`, and is downloaded with its own action. A model is ready only when all of its files are verified, and a download fetches only the files that are missing. Only these pinned artifacts are recognized; arbitrary cached LLMs, other formats and other revisions are not imported automatically. GGUF verification also checks each file's declared architecture (`parakeet`, `cohere_v2` or `nemotron3_diar`); ONNX files are verified by their exact length and SHA-256.

## Shared Hugging Face cache

Movo uses the [standard Hugging Face cache](https://huggingface.co/docs/hub/local-cache), including files downloaded by Handy or another compatible client. It reads existing weights in place, follows cached links and does not create a second private model copy or an `installed.json` record.

Cache location, in priority order:

1. `HF_HUB_CACHE`.
2. `HF_HOME/hub`.
3. `XDG_CACHE_HOME/huggingface/hub`.
4. `~/.cache/huggingface/hub`.

On a typical Windows installation the default is `C:\Users\<user>\.cache\huggingface\hub`. Set environment variables for the Node server, then restart it. Cache selection is independent of `MOVO_DATA_DIR`.

Movo recognizes these files under the shared cache.

```text
<cache>/
  models--handy-computer--parakeet-ultra-gguf/
    snapshots/39eeb55181f0d354fd934f06e92fd8d5037fed8e/parakeet-ultra-Q8_0.gguf
  models--handy-computer--cohere-transcribe-2.0-gguf/
    snapshots/c5ee570b152bafdede71a08da15a10526d889209/cohere-transcribe-2.0-Q8_0.gguf
  models--handy-computer--cohere-transcribe-2.0-nano-gguf/
    snapshots/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q8_0.gguf
  models--handy-computer--Nemotron-3-Diarization-gguf/
    snapshots/dfb4385f5adcd8a108821404b787dbf3835b4590/Nemotron-3-Diarization-Q8_0.gguf
  models--csukuangfj--sherpa-onnx-pyannote-segmentation-3-0/
    snapshots/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx
  models--csukuangfj--speaker-embedding-models/
    snapshots/7829dca2f727a909e19d85983779c16db91a8f98/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx
  models--onnx-community--embeddinggemma-300m-ONNX/
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/onnx/model_q4.onnx
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/onnx/model_q4.onnx_data
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/tokenizer.json
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/tokenizer_config.json
```

When the Settings page first discovers these files, Movo verifies each file’s exact length and SHA-256. For GGUF files, it also verifies the declared architecture using the official [`@huggingface/gguf` parser](https://huggingface.co/docs/huggingface.js/gguf/README). Checks are coalesced in memory and reused while file identity, size, modification time and change time remain unchanged. A caller that stops waiting, such as a cancelled download, does not fail the others waiting for the same check, which stops only when no caller waits for it. Restarting the server or changing a file causes verification again. Model downloads start only on request.

A failed check shows **Needs repair** and names the affected file. Repair or remove that file through your cache-management tool, then choose **Check again**. You can download missing files from Settings.

## Explicit downloads

Open **Settings** and choose **Download** next to a transcription model or a speaker labels option. The backend continues while you navigate, reload or close the browser; keep the Node server running.

Each transfer streams to its own randomly named `.movo-*.partial` file beside the destination. It rejects excess data and checks exact length and SHA-256 before publication. GGUF metadata is checked before publication as well.

Movo publishes the completed file with an exclusive filesystem hard link, then removes its own temporary name. This exposes a complete file without replacing an existing destination. The final snapshot file is a regular file, readable by HF cache clients; this does not require Windows symbolic-link privileges. The cache filesystem must support hard links, such as NTFS on Windows. An unsupported filesystem produces an error rather than an unsafe copy into a visible destination.

Separate processes can download concurrently without sharing partial files. If another process publishes first, Movo verifies the existing destination and leaves it intact. Concurrent transfers can duplicate network work; they do not require Redis or a cross-client lock. Movo does not use the JS SDK's shared `.incomplete` writer.

A model made of several files completes only when every file still verifies after the last transfer; if another tool removed or changed one meanwhile, the download fails with that reason and the model does not become the choice. **Cancel installation** aborts the transfer and waits for its temporary file to be removed. Failure and graceful shutdown also clean owned partials. A retry reuses verified files and starts each missing file from the beginning. A forced process termination can leave an unused `.movo-*.partial` file. Movo only recognizes files published to their final cache paths.

The complete download is bounded at thirty minutes. Publication already in progress finishes before cancellation is reported. Cleanup errors are reported as failures.

## Integrity and runtime compatibility

SHA-256 verifies that bytes match the pinned artifact. GGUF metadata checks the format and declared architecture. Neither guarantees that a particular engine/backend has enough memory or can run every model capability.

Model setup does not load hundreds of megabytes of weights into the native engine. Runtime loading belongs to transcription execution. The project uses the pinned `transcribe-cpp` and `sherpa-onnx-node` Node packages; package installation includes their native platform dependencies, not model weights. See the [engine documentation](https://github.com/handy-computer/transcribe.cpp/blob/v0.6.0/bindings/typescript/README.md) for runtime prerequisites.

Shared cache files must be treated as immutable. Another tool can remove or replace them; Movo detects missing or changed files on subsequent discovery. It does not guarantee safety against arbitrary concurrent in-place modification by other software.

## HTTP interface and tests

- `GET /api/models` returns `{ "models", "transcriptionModelId", "speakerModelId", "correctWithAi" }`: the curated catalog with verified availability and current download state, the transcription model and the speaker model new transcripts use, the latter `null` when speaker labels are off, and whether new transcripts are corrected with AI. The response has `Cache-Control: no-store`.
- `PUT /api/models/transcription` chooses the transcription model with JSON `{ "transcriptionModelId" }` in a body of at most 4 KiB. A model that is not verified is rejected with HTTP 400 and the reason.
- `PUT /api/models/speaker-labels` chooses speaker labels with JSON `{ "speakerModelId" }`, a speaker model ID or `null`, in a body of at most 4 KiB. A model that is not verified is rejected with HTTP 400 and the reason.
- `GET /api/search-by-meaning` returns `{ "enabled", "indexed", "total", "error" }`: whether search by meaning is on, how many saved transcripts and translations are prepared out of all of them, and the reason preparation stopped, or `null`. `PUT /api/search-by-meaning` with JSON `{ "enabled" }` in a body of at most 4 KiB turns it on, which starts the model download when it is missing, or off, which removes the prepared index. A damaged model is rejected with its reason and leaves the setting unchanged.
- `POST /api/models/:id/install` starts a download and returns HTTP 202.
- `POST /api/models/:id/cancel` waits for owned work to stop and returns its current state.

Only curated IDs are accepted; callers cannot supply a URL or destination path. Loopback host and same-origin checks apply. Responses omit filesystem paths. When no installation is running, status reads reset stale failed, cancelled or interrupted states to `idle` once the cached files verify as ready, and reset a stale `complete` state to `idle` if a file disappears.

Ordinary tests use tiny generated GGUF headers and model files, a loopback download server and isolated temporary caches. They verify cache reuse, changed/corrupt files, real parser rejection, models made of several files, choosing only verified models, keeping the choices across restarts and choosing a model when its download completes, two independent Node writers, publication collisions, cancellation and cleanup. Browser tests use an isolated cache and never inspect the user's weights. No-weights checks of both native runtimes catch missing runtime packages.

`bun run test:models:real` is opt-in: it downloads into an isolated temporary HF cache, checks the real CPU loader and rediscovery, then removes the temporary weights. Ordinary tests and CI never download models or run speech inference.
