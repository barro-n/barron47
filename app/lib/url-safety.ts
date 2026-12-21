import dns from "node:dns/promises";
import net from "node:net";

const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

function inCidr4(ipInt: number, base: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function normalizeIp(raw: string): string {
  return raw.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
}

/** Return true if an IPv4 or IPv6 address belongs to loopback, LAN, CGNAT, link-local, or reserved space. */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = normalizeIp(rawIp);
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    const ipInt = ipv4ToInt(ip);
    if (ipInt === null) return true;
    return (
      inCidr4(ipInt, "0.0.0.0", 8) ||
      inCidr4(ipInt, "10.0.0.0", 8) ||
      inCidr4(ipInt, "100.64.0.0", 10) ||
      inCidr4(ipInt, "127.0.0.0", 8) ||
      inCidr4(ipInt, "169.254.0.0", 16) ||
      inCidr4(ipInt, "172.16.0.0", 12) ||
      inCidr4(ipInt, "192.0.0.0", 24) ||
      inCidr4(ipInt, "192.0.2.0", 24) ||
      inCidr4(ipInt, "192.168.0.0", 16) ||
      inCidr4(ipInt, "198.18.0.0", 15) ||
      inCidr4(ipInt, "198.51.100.0", 24) ||
      inCidr4(ipInt, "203.0.113.0", 24) ||
      inCidr4(ipInt, "224.0.0.0", 4) ||
      inCidr4(ipInt, "240.0.0.0", 4)
    );
  }

  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;

    if (ip.startsWith("::ffff:")) {
      const mapped = ip.slice("::ffff:".length);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
      const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
      if (hexMatch) {
        const hi = Number.parseInt(hexMatch[1], 16);
        const lo = Number.parseInt(hexMatch[2], 16);
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIp(ipv4);
      }
    }

    const firstHextet = Number.parseInt(ip.split(":")[0] || "0", 16);
    if (!Number.isFinite(firstHextet)) return true;
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (ip.startsWith("100::")) return true; // discard-only
    return false;
  }

  return true;
}

/** Validate that a URL is public http(s) and does not resolve to private/local addresses. */
export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    const trimmed = rawUrl.trim();
    const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
    parsed = new URL(hasScheme ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error("Enter a valid http(s) URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }

  const host = normalizeIp(parsed.hostname);
  if (!host) throw new Error("Missing URL hostname.");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames are blocked.");
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Private or reserved IP addresses are blocked.");
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname "${host}".`);
  }

  if (!records.length) {
    throw new Error(`Hostname "${host}" resolved to no addresses.`);
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("Target host resolves to a private or reserved IP address.");
    }
  }
  return parsed;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error("Source response exceeds 5 MB limit.");
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("Source response exceeds 5 MB limit.");
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

/** Fetch an external HTML page safely with SSRF redirect validation, timeout, and size cap. */
export async function fetchSafePublicHtml(
  rawUrl: string,
  options: { timeoutMs?: number; maxBytes?: number } = {},
): Promise<{ html: string; finalUrl: string }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let current = await assertSafePublicUrl(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(current.toString(), {
        signal: controller.signal,
        redirect: "manual",
        headers: {
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          throw new Error(`Redirect response (${response.status}) missing Location header.`);
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error("Too many redirects.");
        }
        current = await assertSafePublicUrl(new URL(location, current).toString());
        continue;
      }

      if (!response.ok) {
        throw new Error(`Source returned HTTP ${response.status}.`);
      }

      const html = await readBoundedText(response, maxBytes);
      return { html, finalUrl: current.toString() };
    }

    throw new Error("Too many redirects.");
  } finally {
    clearTimeout(timer);
  }
}
