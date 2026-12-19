import { APICallError, RetryError } from "ai";

export const providerError = (error: unknown) => {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return APICallError.isInstance(cause) ? cause : undefined;
};

const invalidApiKey = /API_KEY_INVALID|API key not valid|API_KEY_EXPIRED|API key expired/iu;

export const isRejectedKeyStatus = (statusCode: number | undefined, text = "") =>
  statusCode === 401 || statusCode === 403 || (statusCode === 400 && invalidApiKey.test(text));

export const isRejectedKey = (error: unknown) => {
  const cause = providerError(error);
  return (
    cause !== undefined &&
    isRejectedKeyStatus(cause.statusCode, `${cause.message} ${cause.responseBody ?? ""}`)
  );
};

const contextOverflow =
  /prompt is too long|context[ _]length|maximum context|context window|context size|too many tokens|exceeds the maximum number of tokens/iu;

export const isContextOverflow = (error: unknown) => {
  const cause = providerError(error);
  return (
    cause !== undefined &&
    (cause.statusCode === 400 || cause.statusCode === 413) &&
    contextOverflow.test(`${cause.message} ${cause.responseBody ?? ""}`)
  );
};
