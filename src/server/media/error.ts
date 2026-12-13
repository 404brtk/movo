import { createInstance } from "i18next";
import type { ErrorParameters } from "../../shared/contracts/media.ts";
import errorMessages from "../../shared/contracts/error-messages.json" with { type: "json" };

const diagnostics = createInstance();
void diagnostics.init({
  lng: "en",
  fallbackLng: false,
  defaultNS: "errors",
  ns: ["errors"],
  resources: { en: { errors: errorMessages } },
  initAsync: false,
  interpolation: { escapeValue: false },
});

export type ErrorCode = keyof typeof errorMessages;

export const errorMessage = (code: ErrorCode, parameters: ErrorParameters = {}) =>
  diagnostics.t(code, { ns: "errors", ...parameters });

export type MediaErrorReason =
  | "invalid"
  | "tooLarge"
  | "unsupported"
  | "notFound"
  | "conflict"
  | "unavailable"
  | "storage";

export class MediaError extends Error {
  readonly reason: MediaErrorReason;
  readonly parameters: ErrorParameters | undefined;

  readonly code: ErrorCode | undefined;

  get response() {
    return { error: this.message, code: this.code, parameters: this.parameters };
  }

  static fromCode(reason: MediaErrorReason, code: ErrorCode, cause?: unknown) {
    return new MediaError(reason, errorMessages[code], cause, code);
  }

  static withParameters(
    reason: MediaErrorReason,
    code: ErrorCode,
    parameters: ErrorParameters,
    cause?: unknown,
  ) {
    return new MediaError(reason, errorMessage(code, parameters), cause, code, parameters);
  }

  constructor(
    reason: MediaErrorReason,
    message: string,
    cause?: unknown,
    code?: ErrorCode,
    parameters?: ErrorParameters,
  ) {
    super(message, { cause });
    this.name = "MediaError";
    this.reason = reason;
    this.code = code;
    this.parameters = parameters;
  }
}
