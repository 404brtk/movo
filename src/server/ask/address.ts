import { parseServerAddress } from "../../shared/server-address.ts";
import { MediaError } from "../media/error.ts";

export function readServerAddress(address: string) {
  const parsed = parseServerAddress(address);
  if ("error" in parsed) throw new MediaError("invalid", parsed.error, parsed.cause);
  const { url, reach } = parsed;
  const path = url.pathname.replace(/\/+$/u, "").replace(/\/v1$/u, "");
  return { baseUrl: `${url.origin}${path}`, reach };
}
