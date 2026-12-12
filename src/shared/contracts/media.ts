import errorMessages from "./error-messages.json" with { type: "json" };
import { Schema } from "effect";
import { maxTaggedRecordings, maxTags, TagId, TagIdList, TagIds, TagRef } from "./tags.ts";

export const maxImportBytes = 10 * 1024 * 1024 * 1024;
export const mediaContentTypes = [
  "video/mp4",
  "audio/mp4",
  "video/webm",
  "audio/webm",
  "video/x-matroska",
  "audio/x-matroska",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "video/ogg",
  "audio/flac",
  "audio/aac",
] as const;

export const mediaKinds = ["audio", "video"] as const;

export const MediaId = Schema.String.check(Schema.isUUID(4));
export const MediaFileName = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(255),
  Schema.isPattern(/\S/u),
  Schema.isPattern(/^[^\p{Cc}/\\]+$/u),
);
export const MediaContentType = Schema.Literals(mediaContentTypes);
export const MediaTitle = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
  Schema.isPattern(/\S/u),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
);
export const RenameMediaRequest = Schema.Struct({ title: MediaTitle });
export const ImportMediaQuery = Schema.Struct({
  transcribe: Schema.optional(Schema.Literal("true")),
  tags: Schema.optional(TagIdList),
});
export const MediaItem = Schema.Struct({
  id: MediaId,
  title: Schema.String.check(Schema.isMinLength(1)),
  originalName: MediaFileName,
  kind: Schema.Literals(mediaKinds),
  contentType: MediaContentType,
  byteSize: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: maxImportBytes }),
  ),
  durationSeconds: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThan(0)),
  importedAt: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
  sourceUrl: Schema.NullOr(Schema.String),
  fileRemovedAt: Schema.NullOr(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0))),
  tags: Schema.Array(TagRef),
  pinnedAt: Schema.NullOr(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0))),
});
export type MediaItem = typeof MediaItem.Type;
export const MediaDeletion = Schema.Struct({
  ...MediaItem.fields,
  cleanupError: Schema.optional(Schema.String),
});
export type MediaDeletion = typeof MediaDeletion.Type;
export const MediaList = Schema.Array(MediaItem);
export const ErrorParameters = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  limit: Schema.optionalKey(Schema.Number),
  status: Schema.optionalKey(Schema.Number),
});
export type ErrorParameters = typeof ErrorParameters.Type;
export const ApiErrorResponse = Schema.Struct({
  parameters: Schema.optional(ErrorParameters),
  error: Schema.String,
  code: Schema.optional(
    Schema.Literals(
      Object.keys(errorMessages).filter((key): key is keyof typeof errorMessages =>
        Object.hasOwn(errorMessages, key),
      ),
    ),
  ),
});
export const SetRecordingTags = Schema.Struct({ tagIds: TagIds });
export const ChangeRecordingTags = Schema.Struct({
  mediaIds: Schema.Array(MediaId).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maxTaggedRecordings),
    Schema.makeFilter((ids) => new Set(ids).size === ids.length || "List each recording once."),
  ),
  add: Schema.Array(TagId).check(Schema.isMaxLength(maxTags)),
  remove: Schema.Array(TagId).check(Schema.isMaxLength(maxTags)),
}).check(
  Schema.makeFilter(
    ({ add, remove }) =>
      ((add.length > 0 || remove.length > 0) &&
        add.every((id) => !remove.includes(id)) &&
        new Set(add).size === add.length &&
        new Set(remove).size === remove.length) ||
      "Add or remove each tag once.",
  ),
);
export type ChangeRecordingTags = typeof ChangeRecordingTags.Type;
