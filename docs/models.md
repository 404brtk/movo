# Local model setup

Model weights are optional. The library, imports and link downloads work without them. This feature manages model availability; transcription jobs and transcript presentation are separate product work.

## Supported models

The transcription model is **Parakeet Ultra Q8_0** (`parakeet-ultra-q8`).

- Upstream model: [Moondream Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra), post-trained from NVIDIA Parakeet v3.
- Converted weights: [Handy GGUF repository](https://huggingface.co/handy-computer/parakeet-ultra-gguf/tree/39eeb55181f0d354fd934f06e92fd8d5037fed8e).
- Revision: `39eeb55181f0d354fd934f06e92fd8d5037fed8e`.
- File: `parakeet-ultra-Q8_0.gguf`, exactly `740363168` bytes.
- SHA-256: `007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59`.
- License: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); retain attribution to the upstream model and conversion publishers.

## Speaker labels

**Speaker labels** under Parakeet Ultra in Settings chooses how new transcripts label who speaks when: **Off**, **Up to 4 speakers** with Sortformer or **Up to 32 speakers** with Pyannote. Each option shows its model, the hardware it runs on (**GPU or CPU** or **CPU only**) and its size, whether it is installed, its own **Download** action and progress, and details with its size, the files it includes when there are several, license, languages, source and cache state. Only a verified model can be chosen; until one is downloaded, speaker labels stay off. A capture of computer sound with the microphone still labels **You** and **Others** without a speaker model. A completed speaker model download makes that model the choice, so downloading is enough to start using it. The choice is stored in the `model_settings` table of `MOVO_DATA_DIR/app.sqlite`, and each transcription job keeps the choice it was queued with.

**Sortformer** (`sortformer-4spk-q8`) runs through `transcribe-cpp`, which uses the graphics card when one is available and the processor otherwise. It is fast and suits interviews and podcasts. It labels at most four speakers, so a recording with more people has some of them merged.

- Upstream model: [NVIDIA Streaming Sortformer Diarizer 4spk v2.1](https://huggingface.co/nvidia/diar_streaming_sortformer_4spk-v2.1), trained mainly on English speech, so speakers in other languages may be separated less reliably.
- Converted weights: [Handy GGUF repository](https://huggingface.co/handy-computer/diar_streaming_sortformer_4spk-v2.1-gguf/tree/60ebab3ef7cae9869be0abcde13360347e96ba03).
- Revision: `60ebab3ef7cae9869be0abcde13360347e96ba03`.
- File: `diar_streaming_sortformer_4spk-v2.1-Q8_0.gguf`, exactly `139310336` bytes.
- SHA-256: `a5dacdc650790266c7a362e54e6bf51952015487edaa606c4e11632bc32442a9`.
- License: [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/).

**Pyannote** (`pyannote-wespeaker`) finds how many people speak, up to 32, and suits meetings and press conferences. It includes two models, listed in its Settings details with their sizes: Pyannote segmentation finds speech and speaker changes, and WeSpeaker describes each voice. It runs only on the processor, so it is slower than Sortformer although its files are smaller: about three minutes for half an hour of audio on a six-core desktop processor. Its **Download** action reports the combined size and progress of its two ONNX files. If automatic detection finds more than 32 speaker groups, Movo repeats diarization with 32 groups and saves the transcript with those labels.

- Segmentation, which finds when someone speaks and where the speaker changes: [sherpa-onnx conversion](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/tree/9403a6902bb58e3d5ae8c7e77c3422de279db2e0) of [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0), file `model.onnx`, exactly `5992913` bytes, SHA-256 `220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079`, [MIT license](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/blob/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/LICENSE).
- Speaker embedding, which describes each voice so that the same speaker is recognized across the recording: [sherpa-onnx copy](https://huggingface.co/csukuangfj/speaker-embedding-models/tree/a8055d6daef723a6a4ecf4de233708575bf4994f) of [WeSpeaker ResNet34-LM](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM), trained on VoxCeleb2, file `wespeaker_en_voxceleb_resnet34_LM.onnx`, exactly `26530550` bytes, SHA-256 `e9848563da86f263117134dfd7ad63c92355b37de492b55e325400c9d9c39012`, which matches the [sherpa-onnx release asset](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The voice model card lists English, so speakers in other languages may be separated less reliably. The pinned `sherpa-onnx-node` package runs both files on the processor; its prebuilt packages do not include a GPU runtime; see the [sherpa-onnx speaker diarization documentation](https://k2-fsa.github.io/sherpa/onnx/speaker-diarization/index.html).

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

The catalog is shipped with Movo. Each model has a role, `transcription`, `speakers` or `search`, and is downloaded with its own action. A model is ready only when all of its files are verified, and a download fetches only the files that are missing. Only these pinned artifacts are recognized; arbitrary cached LLMs, other formats and other revisions are not imported automatically. GGUF verification also checks each file's declared architecture (`parakeet` or `sortformer`); ONNX files are verified by their exact length and SHA-256.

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
  models--handy-computer--diar_streaming_sortformer_4spk-v2.1-gguf/
    snapshots/60ebab3ef7cae9869be0abcde13360347e96ba03/diar_streaming_sortformer_4spk-v2.1-Q8_0.gguf
  models--csukuangfj--sherpa-onnx-pyannote-segmentation-3-0/
    snapshots/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx
  models--csukuangfj--speaker-embedding-models/
    snapshots/a8055d6daef723a6a4ecf4de233708575bf4994f/wespeaker_en_voxceleb_resnet34_LM.onnx
  models--onnx-community--embeddinggemma-300m-ONNX/
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/onnx/model_q4.onnx
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/onnx/model_q4.onnx_data
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/tokenizer.json
    snapshots/5090578d9565bb06545b4552f76e6bc2c93e4a66/tokenizer_config.json
```

When the Settings page first discovers these files, Movo verifies each file’s exact length and SHA-256. For GGUF files, it also verifies the declared architecture using the official [`@huggingface/gguf` parser](https://huggingface.co/docs/huggingface.js/gguf/README). Checks are coalesced in memory and reused while file identity, size, modification time and change time remain unchanged. A caller that stops waiting, such as a cancelled download, does not fail the others waiting for the same check, which stops only when no caller waits for it. Restarting the server or changing a file causes verification again. Model downloads start only on request.

A failed check shows **Needs repair** and names the affected file. Repair or remove that file through your cache-management tool, then choose **Check again**. You can download missing files from Settings.

## Explicit downloads

Open **Settings** and choose **Download model** under **Transcription**, or **Download** next to a speaker labels option. The backend continues while you navigate, reload or close the browser; keep the Node server running.

Each transfer streams to its own randomly named `.movo-*.partial` file beside the destination. It rejects excess data and checks exact length and SHA-256 before publication. GGUF metadata is checked before publication as well.

Movo publishes the completed file with an exclusive filesystem hard link, then removes its own temporary name. This exposes a complete file without replacing an existing destination. The final snapshot file is a regular file, readable by HF cache clients; this does not require Windows symbolic-link privileges. The cache filesystem must support hard links, such as NTFS on Windows. An unsupported filesystem produces an error rather than an unsafe copy into a visible destination.

Separate processes can download concurrently without sharing partial files. If another process publishes first, Movo verifies the existing destination and leaves it intact. Concurrent transfers can duplicate network work; they do not require Redis or a cross-client lock. Movo does not use the JS SDK's shared `.incomplete` writer.

A model made of several files completes only when every file still verifies after the last transfer; if another tool removed or changed one meanwhile, the download fails with that reason and a speaker model does not become the choice. **Cancel installation** aborts the transfer and waits for its temporary file to be removed. Failure and graceful shutdown also clean owned partials. A retry reuses verified files and starts each missing file from the beginning. A forced process termination can leave an unused `.movo-*.partial` file. Movo only recognizes files published to their final cache paths.

The complete download is bounded at thirty minutes. Publication already in progress finishes before cancellation is reported. Cleanup errors are reported as failures.

## Integrity and runtime compatibility

SHA-256 verifies that bytes match the pinned artifact. GGUF metadata checks the format and declared architecture. Neither guarantees that a particular engine/backend has enough memory or can run every model capability.

Model setup does not load hundreds of megabytes of weights into the native engine. Runtime loading belongs to transcription execution. The project uses the pinned `transcribe-cpp` and `sherpa-onnx-node` Node packages; package installation includes their native platform dependencies, not model weights. See the [engine documentation](https://github.com/handy-computer/transcribe.cpp/blob/v0.5.2/bindings/typescript/README.md) for runtime prerequisites.

Shared cache files must be treated as immutable. Another tool can remove or replace them; Movo detects missing or changed files on subsequent discovery. It does not guarantee safety against arbitrary concurrent in-place modification by other software.

## HTTP interface and tests

- `GET /api/models` returns `{ "models", "speakerModelId" }`: the curated catalog with verified availability and current download state, and the speaker model new transcripts use, or `null` when speaker labels are off. The response has `Cache-Control: no-store`.
- `PUT /api/models/speaker-labels` chooses speaker labels with JSON `{ "speakerModelId" }`, a speaker model ID or `null`, in a body of at most 4 KiB. A model that is not verified is rejected with HTTP 400 and the reason.
- `GET /api/search-by-meaning` returns `{ "enabled", "indexed", "total", "error" }`: whether search by meaning is on, how many saved transcripts and translations are prepared out of all of them, and the reason preparation stopped, or `null`. `PUT /api/search-by-meaning` with JSON `{ "enabled" }` in a body of at most 4 KiB turns it on, which starts the model download when it is missing, or off, which removes the prepared index. A damaged model is rejected with its reason and leaves the setting unchanged.
- `POST /api/models/:id/install` starts a download and returns HTTP 202.
- `POST /api/models/:id/cancel` waits for owned work to stop and returns its current state.

Only curated IDs are accepted; callers cannot supply a URL or destination path. Loopback host and same-origin checks apply. Responses omit filesystem paths. When no installation is running, status reads reset stale failed, cancelled or interrupted states to `idle` once the cached files verify as ready, and reset a stale `complete` state to `idle` if a file disappears.

Ordinary tests use tiny generated GGUF headers and model files, a loopback download server and isolated temporary caches. They verify cache reuse, changed/corrupt files, real parser rejection, models made of several files, choosing only verified speaker models, keeping the choice across restarts and choosing a speaker model when its download completes, two independent Node writers, publication collisions, cancellation and cleanup. Browser tests use an isolated cache and never inspect the user's weights. No-weights checks of both native runtimes catch missing runtime packages.

`bun run test:models:real` is opt-in: it downloads into an isolated temporary HF cache, checks the real CPU loader and rediscovery, then removes the temporary weights. Ordinary tests and CI never download models or run speech inference.
