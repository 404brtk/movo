import { APICallError, RetryError } from "ai";

export const providerError = (error: unknown) => {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return APICallError.isInstance(cause) ? cause : undefined;
};

const contextOverflow =
  /prompt is too long|context[ _]length|maximum context|context window|context size|too many tokens/iu;

export const isContextOverflow = (error: unknown) => {
  const cause = providerError(error);
  return (
    cause !== undefined &&
    (cause.statusCode === 400 || cause.statusCode === 413) &&
    contextOverflow.test(`${cause.message} ${cause.responseBody ?? ""}`)
  );
};
