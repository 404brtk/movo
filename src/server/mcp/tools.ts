import { Context, Schema, Struct } from "effect";
import { Tool, Toolkit } from "effect/ai";
import {
  DownloadJob,
  DownloadPreview,
  DownloadPreviewRequest,
  DownloadRequest,
  downloadSiteNames,
} from "../../shared/contracts/downloads.ts";
import { LibraryItem, LibraryQuery } from "../../shared/contracts/library.ts";
import {
  MediaDeletion,
  MediaId,
  MediaItem,
  MediaList,
  MediaTitle,
} from "../../shared/contracts/media.ts";
import { ChapterTitle } from "../../shared/contracts/overview.ts";
import {
  CorrectionNotes,
  CorrectionStart,
  CorrectionView,
  maxCorrectionNotes,
} from "../../shared/contracts/corrections.ts";
import {
  maxTaggedRecordings,
  maxTagsPerRecording,
  Tag,
  TagColor,
  tagColors,
  TagList,
  TagName,
} from "../../shared/contracts/tags.ts";
import {
  PassageEdit,
  SpeakerAssignment,
  SpeakerId,
  SpeakerMerge,
  SpeakerRename,
  Transcript,
  TranscriptHistory,
  TranscriptionJob,
  TranscriptionRetry,
  TranscriptCorrection,
  maxTranscriptCorrections,
  TranscriptReplace,
  TranscriptRestore,
} from "../../shared/contracts/transcriptions.ts";
import { TranslationLanguage } from "../../shared/contracts/languages.ts";
import { TranslatedSummary } from "../../shared/contracts/translations.ts";
import { MediaError } from "../media/error.ts";
import { maxPagePassages } from "./transcript-page.ts";

const Count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));
const Milliseconds = Count;
const limit = (maximum: number) =>
  Schema.optional(Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum })));

const Speakers = Schema.Array(Schema.Struct({ id: SpeakerId, name: Schema.String }));
export const TranscriptionSummary = Schema.NullOr(
  Schema.Struct({
    ...Struct.omit(TranscriptionJob.fields, ["transcript"]),
    transcript: Schema.NullOr(
      Schema.Struct({
        language: Transcript.fields.language,
        passageCount: Count,
        speakers: Speakers,
      }),
    ),
  }),
);
export const defaultListLimit = 20;
const maxMcpDownloadLinks = 20;
const Page = { limit: limit(100), offset: Schema.optional(Count) };
const Recording = Schema.Struct({ mediaId: MediaId });
const InLanguage = Schema.Struct({
  ...Recording.fields,
  language: Schema.optional(TranslationLanguage),
});
const Download = Schema.Struct({ downloadId: MediaId });
export const OriginalTranscriptPage = Schema.Struct({
  ...Recording.fields,
  fromMs: Schema.optional(Milliseconds),
  maxPassages: limit(maxPagePassages),
});
export const originalTranscriptDescription = `Read a saved transcript as timestamped passages, starting at the first passage that begins at or after fromMs (default 0). Returns at most maxPassages passages (default 200, up to ${maxPagePassages}); continue with nextFromMs until it is null. Each passage has the firstWord and wordCount that edit_transcript accepts, and revision identifies the transcript version that edits must name. When speakers were identified, each passage has the id of its speaker and speakers lists every speaker with its name, or Speaker and the id when it has no name. The unnamed speaker marked (made this recording) recorded it, and Others (one or more people) is everyone else.`;
const correctionDescription = `Correct speech recognition errors in a recording's whole original transcript, such as misheard names and terms, without rewording it. Use it when the user asks to correct or clean up the whole transcript instead of editing passages one by one. notes, at most ${maxCorrectionNotes} characters, pass on what is known about the recording, such as its topic, names and terms with their spelling, or words the user said are misheard; leave them out when nothing is known. It runs in the background and saves its fixes as one change in the transcript history, which can be undone. It is not possible while a transcription is queued or running. started is false when a correction was already in progress; that correction is returned unchanged, with its own notes.`;
const CorrectionRequest = Schema.Struct({
  ...Recording.fields,
  notes: Schema.optional(CorrectionNotes),
});
export const chatCorrectionDescription = `${correctionDescription} It uses the model of this chat.`;
const failure = Schema.instanceOf(MediaError);
const TagNames = Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(
  Schema.isMaxLength(maxTagsPerRecording),
);
const tagNamesNote =
  "Tags are named case-insensitively; an unknown name is an error that lists the tags.";

const hints = (hint: {
  readOnly: boolean;
  destructive: boolean;
  idempotent: boolean;
  openWorld: boolean;
}) =>
  Context.make(Tool.Readonly, hint.readOnly).pipe(
    Context.add(Tool.Destructive, hint.destructive),
    Context.add(Tool.Idempotent, hint.idempotent),
    Context.add(Tool.OpenWorld, hint.openWorld),
  );
const reads = hints({ readOnly: true, destructive: false, idempotent: true, openWorld: false });
const changes = (hint: { destructive?: boolean; idempotent: boolean; openWorld?: boolean }) =>
  hints({
    readOnly: false,
    destructive: hint.destructive ?? false,
    idempotent: hint.idempotent,
    openWorld: hint.openWorld ?? false,
  });

export const movoTools = Toolkit.make(
  Tool.make("search_library", {
    description: `Search saved recordings by title, transcript text and the names given to speakers, or list them when q is empty. Every word of q must match; words also match longer words that start with them. Optional filters: kind (audio, video), transcript (available, missing), sort (relevance, newest, oldest, title). Each recording has transcription: active while its transcription is queued or running, done when it has a transcript, stopped when the last attempt ended without one, none when it was never transcribed. Transcript matches include up to three passages, those matching every word first, each with startMs, which read_transcript accepts as fromMs, and the speaker name when that speaker was named; passageCount counts the passages with any of the words and everyWordPassageCount those with every word. When search by meaning is on in Settings, recordings that say the same thing in other words or another language also match; such a recording has one passage with byMeaning: true and no matched words. tags lists tag names; only recordings that have every one of them match. Tag names are not searched by q. ${tagNamesNote} Each recording lists its tags. Returns at most limit recordings (default 20, up to 100) after skipping offset (default 0), and the total number of matches.`,
    parameters: Schema.Struct({
      ...Struct.omit(LibraryQuery.fields, ["tags"]),
      tags: Schema.optional(TagNames),
      ...Page,
    }),
    success: Schema.Struct({
      items: Schema.Array(LibraryItem),
      total: Count,
      transcribing: Schema.Boolean,
    }),
    failure,
  }).annotateMerge(reads),
  Tool.make("get_recording", {
    description:
      "Get a recording's details, the state of its transcription, its summary and its chapters. transcription is null when it was never transcribed. A completed transcript stays available while a new attempt runs. summary is null until the user writes one in Movo; its first sentence states the main point, each key point and chapter starts at startMs, and outdated is true when the transcript changed, or may have changed, after the summary was written, or, with language, when the original summary changed after this translation of it, even if translating the change failed, so parts of it may no longer match. chapters is empty when the recording has none. correction is the latest Correct with AI run, or null when there was none. translations lists the languages the user saved translations in; outdated is true when the original changed after the translation. Pass language to get the summary and chapter titles in a saved translation, and read the translated transcript with read_transcript and the same language.",
    parameters: InLanguage,
    success: Schema.Struct({
      recording: MediaItem,
      transcription: TranscriptionSummary,
      correction: CorrectionView,
      translations: Schema.Array(
        Schema.Struct({
          language: TranslationLanguage,
          translatedAt: Schema.Number,
          outdated: Schema.Boolean,
        }),
      ),
      summary: Schema.NullOr(
        Schema.Struct({ ...TranslatedSummary.fields, outdated: Schema.Boolean }),
      ),
      chapters: Schema.Array(Schema.Struct({ startMs: Milliseconds, title: ChapterTitle })),
    }),
    failure,
  }).annotateMerge(reads),
  Tool.make("read_transcript", {
    description: `${originalTranscriptDescription} Pass language to read a saved translation from get_recording instead of the original; edit tools change only the original.`,
    parameters: Schema.Struct({ ...InLanguage.fields, ...OriginalTranscriptPage.fields }),
    success: Schema.Struct({
      language: Transcript.fields.language,
      revision: Count,
      speakers: Speakers,
      passages: Schema.Array(
        Schema.Struct({
          startMs: Milliseconds,
          endMs: Milliseconds,
          text: Schema.String,
          firstWord: Count,
          wordCount: Count,
          speaker: Schema.optionalKey(SpeakerId),
        }),
      ),
      nextFromMs: Schema.NullOr(Milliseconds),
    }),
    failure,
  }).annotateMerge(reads),
  Tool.make("list_downloads", {
    description:
      "List link downloads, newest first. Returns at most limit jobs (default 20, up to 100) after skipping offset (default 0), and the total number of jobs.",
    parameters: Schema.Struct(Page),
    success: Schema.Struct({ jobs: Schema.Array(DownloadJob), total: Count }),
    failure,
  }).annotateMerge(reads),
  Tool.make("get_download", {
    description:
      "Get the state of a download job. mediaId is set once the recording is saved in the library.",
    parameters: Download,
    success: DownloadJob,
    failure,
  }).annotateMerge(reads),
  Tool.make("preview_link", {
    description: `Check a link to one video or podcast episode from a supported site (${downloadSiteNames}) and return its title and duration without downloading it. saved lists the presets already saved in the library from this link, with the recording each one is in.`,
    parameters: DownloadPreviewRequest,
    success: DownloadPreview,
    failure,
  }).annotateMerge(
    hints({ readOnly: true, destructive: false, idempotent: true, openWorld: true }),
  ),
  Tool.make("download_links", {
    description: `Queue downloads of videos or podcast episodes from supported sites (${downloadSiteNames}) into the library, in the given order. Pass up to ${maxMcpDownloadLinks} links, each with its own url and optional preset. Returns one job per link. If any link is unsupported, nothing is queued. preset is video-480p, video-720p, video-1080p (default), video-best or audio; video presets cap the shorter side of the frame and use the best lower resolution a source offers; podcast episodes are always saved as audio. Set transcribe to transcribe each recording once it is saved. tags names existing tags to give each saved recording (${tagNamesNote} A recording keeps at most ${maxTagsPerRecording} tags; extra ones are skipped). The same link and preset return the existing job; a failed, cancelled or interrupted one is queued again. A link and preset already saved in the library return a completed job for that recording instead of downloading it again. Downloads run one at a time in the background; check them with get_download every few seconds.`,
    parameters: Schema.Struct({
      ...Struct.omit(DownloadRequest.fields, ["tagIds"]),
      links: DownloadRequest.fields.links.check(Schema.isMaxLength(maxMcpDownloadLinks)),
      tags: Schema.optional(TagNames),
    }),
    success: Schema.Struct({ jobs: Schema.Array(DownloadJob) }),
    failure,
  }).annotateMerge(changes({ idempotent: true, openWorld: true })),
  Tool.make("cancel_download", {
    description: "Cancel a queued or running download.",
    parameters: Download,
    success: DownloadJob,
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("retry_download", {
    description: "Start a failed, cancelled or interrupted download again.",
    parameters: Download,
    success: DownloadJob,
    failure,
  }).annotateMerge(changes({ idempotent: false, openWorld: true })),
  Tool.make("import_file", {
    description: `Copy a local audio or video file into the library. path must be absolute. The original file is not changed. Large files can take a while to copy. tags names existing tags to give the recording. ${tagNamesNote}`,
    parameters: Schema.Struct({
      path: Schema.String.check(Schema.isMinLength(1)),
      tags: Schema.optional(TagNames),
    }),
    success: MediaItem,
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("transcribe_recording", {
    description:
      "Queue a local transcription of a recording. If the recording already has a transcription job, including a completed one, that job is returned unchanged; use retry_transcription to transcribe it again. Transcription runs in the background; check it with get_recording every few seconds.",
    parameters: Recording,
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("cancel_transcription", {
    description: "Cancel a queued or running transcription.",
    parameters: Recording,
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("retry_transcription", {
    description:
      "Transcribe a recording again after its transcription completed, failed, was cancelled or was interrupted. A completed transcript is kept until the new attempt completes and then replaced, together with its edits and change history. modelId chooses the transcription model for this attempt: parakeet-ultra-q8 is fast and knows 25 European languages, cohere-transcribe-2-q8 is the most accurate but slower, and cohere-transcribe-2-nano-q8 is the smallest; both Cohere models know 12 languages: English, French, German, Italian, Spanish, Portuguese, Greek, Dutch, Polish, Korean, Vietnamese and Arabic. speakerModelId chooses speaker labels for this attempt: nemotron-3-diarization-q8 labels up to 8 speakers quickly, pyannote-campplus labels up to 32 speakers more slowly and suits larger meetings, and null turns speaker labels off. Leave either out to use the choice from Settings. A chosen model must be installed in Settings. Every job reports the modelId and speakerModelId of its last attempt, and resultModelId and resultSpeakerModelId of the saved transcript.",
    parameters: Schema.Struct({ ...Recording.fields, ...TranscriptionRetry.fields }),
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ destructive: true, idempotent: false })),
  Tool.make("correct_transcript", {
    description: `${correctionDescription} It uses the model chosen for new chats in Movo. Check it with get_recording: correction.status becomes completed with correctedCount, or failed with error.`,
    parameters: CorrectionRequest,
    success: CorrectionStart,
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("apply_corrections", {
    description: `Save corrections you made yourself to misheard words in several passages of a recording's original transcript as one change, shown in the transcript history as Corrected with AI by an AI agent and undone together. Use it instead of edit_transcript when correcting more than one passage, and instead of correct_transcript when you correct the transcript with your own model. Take every correction from one read_transcript: revision from it, and firstWord and wordCount of the passage, whose whole corrected text is text. Corrections must not overlap; at most ${maxTranscriptCorrections}. Keep the wording, word order and punctuation; a correction that changes more than half of a passage's words, and at least three, is a rewrite and is skipped. Unchanged words keep their timestamps. Returns the transcription with its new revision, correctedCount, the number of places changed, and rejectedCount, the number of corrections skipped as rewrites. Nothing is saved when nothing changed.`,
    parameters: Schema.Struct({ ...Recording.fields, ...TranscriptCorrection.fields }),
    success: Schema.Struct({
      transcription: TranscriptionSummary,
      correctedCount: Count,
      rejectedCount: Count,
    }),
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("edit_transcript", {
    description:
      "Replace the text of consecutive transcript words, usually a passage from read_transcript given by its firstWord and wordCount. To change a word or phrase wherever it appears, use replace_in_transcript instead. revision must be the current one from read_transcript or get_recording; after any other change the edit is rejected, so read the transcript again. Unchanged words keep their timestamps and new words share the time of the words they replace. Empty text removes the words. Editing is not possible while a new transcription attempt is queued or running. Returns the transcription with its new revision.",
    parameters: Schema.Struct({ ...Recording.fields, ...PassageEdit.fields }),
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("replace_in_transcript", {
    description:
      "Replace every whole-word occurrence of find in a transcript, ignoring case but not accents, for example a consistently misrecognized name. Call it once for each spelling or inflected form. find can span several words of one speaker, punctuation around each match is kept and an empty replacement removes the matches. speakers, ids from speakers in read_transcript, limits the replacement to those speakers' words. revision must be the current one. The revision stays the same when nothing matched.",
    parameters: Schema.Struct({ ...Recording.fields, ...TranscriptReplace.fields }),
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("assign_speaker", {
    description:
      "Attribute consecutive transcript words, usually a passage from read_transcript given by its firstWord and wordCount, to one speaker. speaker is an id from speakers in read_transcript, or the highest id plus one to add a new speaker. Use it when speakers were identified and a passage belongs to someone else. revision must be the current one. The change is saved in the transcript history.",
    parameters: Schema.Struct({ ...Recording.fields, ...SpeakerAssignment.fields }),
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("merge_speakers", {
    description:
      "Attribute every word of speaker to into, for example when one person was identified as two speakers. Both are ids from speakers in read_transcript and must differ. revision must be the current one. The change is saved in the transcript history.",
    parameters: Schema.Struct({ ...Recording.fields, ...SpeakerMerge.fields }),
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("rename_speaker", {
    description:
      "Name a speaker of a transcript, for example after the speakers introduce themselves. speaker is an id from speakers in read_transcript. An empty name removes the name. Names are not part of the transcript history and do not change its revision; previousName is the name the speaker had, or null when it had none, so renaming back to it undoes the change. With expectedName, the rename applies only while the speaker's name is still expectedName (empty for no name), which keeps an undo from overwriting a later rename. With expectedResultRevision, the resultRevision of the transcription in the rename's result, it applies only while the recording was not transcribed again, because a new transcription can give a speaker id to another person.",
    parameters: Schema.Struct({ ...Recording.fields, ...SpeakerRename.fields }),
    success: Schema.Struct({
      transcription: TranscriptionSummary,
      previousName: Schema.NullOr(Schema.String),
    }),
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("list_transcript_changes", {
    description:
      "List a transcript's saved changes, newest first, with the first replaced text of each as before and after. The transcription result itself is resultRevision from get_recording. Returns at most limit changes (default 20, up to 100) after skipping offset (default 0), and the total number of changes.",
    parameters: Schema.Struct({ ...Recording.fields, ...Page }),
    success: TranscriptHistory,
    failure,
  }).annotateMerge(reads),
  Tool.make("restore_transcript", {
    description:
      "Return a transcript to an earlier revision, from resultRevision of get_recording (the transcription result) up to the current one. target must be listed by list_transcript_changes or be resultRevision. The restore is saved as a new change, but a restore right after another restore replaces it, and restoring the version before a restore removes that restore. Restoring a revision with the same text changes nothing. revision must be the current one.",
    parameters: Schema.Struct({ ...Recording.fields, ...TranscriptRestore.fields }),
    success: TranscriptionSummary,
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("rename_recording", {
    description:
      "Change a recording's library title. The saved file and its original filename stay unchanged.",
    parameters: Schema.Struct({ ...Recording.fields, title: MediaTitle }),
    success: MediaItem,
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("remove_saved_copy", {
    description:
      "Permanently delete a transcribed recording's saved media file to free disk space, keeping its title, transcript and download history. Playback and transcribing again are no longer possible.",
    parameters: Recording,
    success: MediaDeletion,
    failure,
  }).annotateMerge(changes({ destructive: true, idempotent: true })),
  Tool.make("list_tags", {
    description:
      "List the library's tags in name order, each with its colour and the number of recordings that have it.",
    parameters: Tool.EmptyParams,
    success: Schema.Struct({ tags: TagList }),
    failure,
  }).annotateMerge(reads),
  Tool.make("create_tag", {
    description: `Create a tag for organising recordings. Create one only when the user asks for it. Names are unique ignoring letter case and have at most 64 characters. color is one of ${tagColors.join(", ")}; leave it out to use the colour fewest tags have.`,
    parameters: Schema.Struct({ name: TagName, color: Schema.optional(TagColor) }),
    success: Tag,
    failure,
  }).annotateMerge(changes({ idempotent: false })),
  Tool.make("update_tag", {
    description: `Rename or recolour a tag everywhere it is used. tag is its current name. ${tagNamesNote}`,
    parameters: Schema.Struct({
      tag: Schema.String.check(Schema.isMinLength(1)),
      name: Schema.optional(TagName),
      color: Schema.optional(TagColor),
    }),
    success: Tag,
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("delete_tag", {
    description: `Delete a tag and remove it from every recording that has it. The recordings stay in the library. tag is its name. ${tagNamesNote}`,
    parameters: Schema.Struct({ tag: Schema.String.check(Schema.isMinLength(1)) }),
    success: Tag,
    failure,
  }).annotateMerge(changes({ destructive: true, idempotent: true })),
  Tool.make("tag_recordings", {
    description: `Add tags to or remove tags from up to ${maxTaggedRecordings} recordings at once. add and remove list tag names. ${tagNamesNote} A recording can have at most ${maxTagsPerRecording} tags; if adding would exceed that for any recording, nothing changes. Returns the changed recordings.`,
    parameters: Schema.Struct({
      mediaIds: Schema.Array(MediaId).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(maxTaggedRecordings),
      ),
      add: Schema.optional(TagNames),
      remove: Schema.optional(TagNames),
    }),
    success: Schema.Struct({ recordings: MediaList }),
    failure,
  }).annotateMerge(changes({ idempotent: true })),
  Tool.make("delete_recording", {
    description:
      "Permanently delete a recording with its saved file, transcript and download history. Imported original files are not touched. Cancel a queued or running transcription first.",
    parameters: Recording,
    success: MediaDeletion,
    failure,
  }).annotateMerge(changes({ destructive: true, idempotent: true })),
);
