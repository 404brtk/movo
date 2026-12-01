import type { ServerReach } from "./contracts/ask.ts";

const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u;

function ipv4Reach(first: number, second: number): ServerReach | null {
  if (first === 127) return "this-computer";
  if (first === 10) return "network";
  if (first === 172 && second >= 16 && second <= 31) return "network";
  if (first === 192 && second === 168) return "network";
  return null;
}

function ipv6Reach(host: string): ServerReach | null {
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (!/^[\da-f:.]+$/u.test(bare)) return null;
  const hostname = URL.parse(`http://[${bare}]/`)?.hostname;
  if (!hostname) return null;
  if (hostname === "[::1]") return "this-computer";
  const mappedPrefix = /^\[::ffff:([\da-f]+):/u.exec(hostname)?.[1];
  if (mappedPrefix) {
    const prefix = Number.parseInt(mappedPrefix, 16);
    return ipv4Reach(Math.floor(prefix / 256), prefix % 256);
  }
  return /^\[f[cd][\da-f]{2}:/u.test(hostname) ? "network" : null;
}

export function serverReach(host: string): ServerReach | null {
  const name = host.toLowerCase();
  if (name.includes(":")) return ipv6Reach(name);
  if (name === "localhost" || name.endsWith(".localhost")) return "this-computer";
  if (name.endsWith(".local") && name.length > ".local".length) return "network";
  const octets = ipv4.exec(name)?.slice(1).map(Number);
  if (!octets || octets.some((octet) => octet > 255)) return null;
  const [first = -1, second = -1] = octets;
  return ipv4Reach(first, second);
}

type ParsedServerAddress = { url: URL; reach: ServerReach } | { error: string; cause?: unknown };

export function parseServerAddress(address: string): ParsedServerAddress {
  const trimmed = address.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//iu.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch (cause) {
    return { error: "Enter an address like http://192.168.1.20:11434.", cause };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return { error: "Use an http:// or https:// address." };
  if (url.username || url.password || url.search || url.hash)
    return { error: "Enter only the server's address, without a login or query." };
  const reach = serverReach(url.hostname);
  if (!reach)
    return {
      error:
        "Only servers on this computer or your home network can be added here. Add internet services with an API key.",
    };
  return { url, reach };
}
