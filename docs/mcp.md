# MCP access

Movo exposes its library, downloads and transcriptions to AI agents through the [Model Context Protocol](https://modelcontextprotocol.io/). The server is part of the running backend at `http://127.0.0.1:4310/mcp` (or the configured `PORT`) and uses the Streamable HTTP transport. Any MCP client that supports Streamable HTTP can connect; there is no separate process to start.

## Connect a client

Start Movo (`bun run dev` or `bun run start`), then register the endpoint in your client. For example:

```sh
claude mcp add --transport http movo http://127.0.0.1:4310/mcp
codex mcp add movo --url http://127.0.0.1:4310/mcp
```

Clients configured through a file use the same URL, such as `url = "http://127.0.0.1:4310/mcp"` in a Codex `[mcp_servers.movo]` table. Movo must be running whenever the client uses the tools.

Movo accepts protocol revisions 2026-07-28, 2025-11-25, 2025-06-18 and 2025-03-26. Sessions of the older revisions are kept in memory; after a restart the client starts a new one.

## Tags

Use `list_tags` to see names, colours and recording counts. Create a tag with `create_tag`, change its name or colour with `update_tag`, and remove it from the library with `delete_tag`. Recordings survive deletion. Use `tag_recordings` with recording IDs and arrays of tag names to add or remove tags in one operation.

`search_library`, `import_file` and `download_links` accept existing tag names in `tags`, ignoring case. A search matches recordings with every requested tag. Both `search_library` and `get_recording` include tags in recording metadata.

## Tools

| Tool                                                                  | Purpose                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_library`                                                      | Search titles, transcripts and speaker names with the library's filters and sort orders; returns up to `limit` recordings (default 20, at most 100) after `offset`, with each recording's transcription state, the total and passage matches                                |
| `get_recording`                                                       | Recording details, transcription state, saved summary with timed key points, and chapters                                                                                                                                                                                   |
| `read_transcript`                                                     | Timestamped passages from `fromMs`, up to `maxPassages` (default 200, at most 300); continue with `nextFromMs`                                                                                                                                                              |
| `list_downloads`, `get_download`                                      | Download jobs, newest first, paged with `limit` and `offset` like `search_library`, and one job's state                                                                                                                                                                     |
| `preview_link`                                                        | Title and duration of a video or podcast link without downloading, and which presets of it the library already has                                                                                                                                                          |
| `download_links`                                                      | Queue up to 20 links in order, each with its own preset, and optional transcription; nothing is queued if any link is invalid, and a link already in the library returns a completed job for that recording                                                                 |
| `cancel_download`, `retry_download`                                   | Stop or restart a download                                                                                                                                                                                                                                                  |
| `import_file`                                                         | Copy a local file into the library from an absolute path                                                                                                                                                                                                                    |
| `transcribe_recording`, `cancel_transcription`, `retry_transcription` | Queue, stop or restart transcription; retrying a completed one transcribes it again, optionally with other speaker labels (`speakerModelId`)                                                                                                                                |
| `correct_transcript`                                                  | Start Correct with AI on a whole transcript, with optional `notes` about the recording, or return the one in progress with `started: false`; `get_recording` reports its progress and result as `correction`                                                                |
| `apply_corrections`                                                   | Save corrections an agent made with its own model to several passages from one `read_transcript` as one “Corrected with AI” version; corrections that reword a passage are skipped and counted                                                                              |
| `edit_transcript`, `replace_in_transcript`                            | Correct a passage by its `firstWord` and `wordCount` from `read_transcript`, or replace a word or phrase everywhere or only in some speakers' words                                                                                                                         |
| `assign_speaker`, `merge_speakers`, `rename_speaker`                  | Move a passage to another speaker, merge two speakers or name one, using the speaker ids from `read_transcript`; `rename_speaker` also returns the previous name, so renaming back undoes it, and takes `expectedName` to rename only while the speaker still has that name |
| `list_transcript_changes`, `restore_transcript`                       | List a transcript's versions, paged like `search_library`, and return to an earlier one                                                                                                                                                                                     |
| `rename_recording`                                                    | Change a library title                                                                                                                                                                                                                                                      |
| `remove_saved_copy`, `delete_recording`                               | Remove the saved file while keeping the transcript, or delete the whole recording                                                                                                                                                                                           |

The tools call the same operations as the browser, with the same validation, job lifecycle and error messages. Downloads and transcriptions run in the background after a tool returns; agents follow them with `get_download` and `get_recording`. Passage matches from `search_library` carry a `startMs` that `read_transcript` accepts as `fromMs`. Transcript edits use the same versions as the browser: `read_transcript` and `get_recording` return the current `revision`, every change must name it, and a change based on an older version is rejected so the agent reads the transcript again. `get_recording` also returns `resultRevision`, the version of the transcription result, which is the earliest version `restore_transcript` accepts. Changes made over MCP are marked as such in the browser's history.

Each tool declares MCP hints: the seven query tools are read-only, `retry_transcription`, `remove_saved_copy` and `delete_recording` are destructive, and the tools that contact media sites are marked as open-world. Clients can use these hints to ask for confirmation before a destructive call.

Installing the transcription model, FFmpeg/FFprobe or yt-dlp is not available through MCP. A tool that needs a missing component returns the same message as the browser, and the component is installed in the Movo app.

A failed operation returns a tool error with a readable message, for example `Media not found.` or `Install the transcription model first.`, so the agent can correct the request.

`get_recording` lists the saved translations with `language`, `translatedAt` and `outdated`. With `language`, it returns the summary and chapter titles in that translation, and `read_transcript` with the same `language` reads the translated transcript; the edit tools change only the original. `get_recording` returns `summary` as either `null` or an object with `text` and `keyPoints`. Each key point has `startMs` and `text`. The `chapters` array is ordered by `startMs` and each entry has a `title`. Recordings without chapters return an empty array. All start times are milliseconds from the beginning of the recording.

## Import by path

`import_file` reads the file at an absolute path on the computer running Movo and copies it into managed storage through the regular import: FFprobe must recognize it as audio or video, and the 10 GiB limit applies. The original file is only read. Copying a large file can exceed a client's tool timeout, such as Codex's default of 60 seconds; raise the client's limit (for Codex, `tool_timeout_sec`) for large imports.

## Security

The endpoint follows the same rules as the HTTP API: Movo listens only on `127.0.0.1`, rejects requests addressed to other host names and rejects any request that carries an `Origin` header, so web pages cannot call it. There is no token; any local process that can reach the port can use the tools, as it can use the HTTP API. MCP requests are limited to 64 KiB.
