import { downloadSiteNames } from "../../shared/contracts/downloads.ts";
import { maxDownloadLinkLength, recognizeDownloadSource } from "../../shared/download-sources.ts";
import { MediaError } from "../media/error.ts";

export function downloadSource(input: string) {
  if (input.length > maxDownloadLinkLength) throw MediaError.fromCode("invalid", "linkLength");
  const source = recognizeDownloadSource(input);
  if (!source)
    throw MediaError.withParameters("invalid", "linkUnsupported", { sites: downloadSiteNames });
  return source;
}
