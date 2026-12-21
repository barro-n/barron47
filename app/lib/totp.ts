import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Encode raw bytes to RFC 4648 base32 (no padding). */
export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

/** Decode RFC 4648 base32 string to raw bytes. */
export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32 character.");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Generate a new random 160-bit base32 TOTP secret. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** Build an otpauth:// URI suitable for Google Authenticator, 1Password, Apple Passwords, etc. */
export function buildOtpAuthUri(email: string, secret: string, issuer = "barron47.com"): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function generateHotp(secretBytes: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);
  const digest = createHmac("sha1", secretBytes).update(counterBuf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

/** Verify a 6-digit RFC 6238 TOTP code allowing ±1 time step (30s) clock skew. */
export function verifyTotpCode(
  secret: string,
  code: string,
  nowMs: number = Date.now(),
  windowSteps = 1,
): boolean {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  let secretBytes: Buffer;
  try {
    secretBytes = base32Decode(secret);
  } catch {
    return false;
  }
  const currentStep = Math.floor(nowMs / 1000 / 30);
  const target = Buffer.from(clean, "utf8");
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = Buffer.from(generateHotp(secretBytes, currentStep + delta), "utf8");
    if (timingSafeEqual(candidate, target)) return true;
  }
  return false;
}

function deriveKey(secret: string): Buffer {
  return createHash("sha256").update(`totp-enc:${secret}`, "utf8").digest();
}

/** Encrypt a TOTP secret at rest using AES-256-GCM. */
export function encryptSecret(plaintext: string, masterSecret: string): string {
  const key = deriveKey(masterSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `gcm$${iv.toString("hex")}$${tag.toString("hex")}$${encrypted.toString("hex")}`;
}

/** Decrypt a TOTP secret encrypted by encryptSecret(). */
export function decryptSecret(spec: string, masterSecret: string): string | null {
  const parts = spec.split("$");
  if (parts.length !== 4 || parts[0] !== "gcm") return null;
  try {
    const key = deriveKey(masterSecret);
    const iv = Buffer.from(parts[1], "hex");
    const tag = Buffer.from(parts[2], "hex");
    const data = Buffer.from(parts[3], "hex");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Generate human-readable one-time recovery codes (e.g. "ABCD-1234"). */
export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const hex = randomBytes(4).toString("hex").toUpperCase();
    codes.push(`${hex.slice(0, 4)}-${hex.slice(4, 8)}`);
  }
  return codes;
}

export function hashRecoveryCode(code: string): string {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return createHash("sha256").update(`b47-recovery:${normalized}`, "utf8").digest("hex");
}

/** Returns remaining hashes if matched, or null if code did not match. */
export function consumeRecoveryCode(input: string, storedHashes: string[]): string[] | null {
  const target = Buffer.from(hashRecoveryCode(input), "utf8");
  for (let i = 0; i < storedHashes.length; i++) {
    const candidate = Buffer.from(storedHashes[i], "utf8");
    if (candidate.length === target.length && timingSafeEqual(candidate, target)) {
      return [...storedHashes.slice(0, i), ...storedHashes.slice(i + 1)];
    }
  }
  return null;
}
