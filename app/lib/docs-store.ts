import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MULTIVISION_GUARD_GUIDE } from "../docs/multivision-guard/guide.ts";

export type DocRecord = {
  slug: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  body: string;
  updatedAt: string;
};

export const DEFAULT_PRIVACY_DOC: DocRecord = {
  slug: "privacy",
  eyebrow: "Whitepaper",
  title: "How barron47.com Handles Your Information",
  subtitle:
    "An honest, plain-English walkthrough of what barron47.com stores when you make an account, how it's protected behind the scenes, and what we're still working on.",
  updatedAt: "2026-12-22T16:00:00.000Z",
  body: `> **The short promise:** No ads, no analytics pixels, no data brokers, no selling or sharing your info. Everything lives on one self-hosted server that I run myself, and you don't even need an email address to use the site.

## The Short Version

barron47.com is a personal desktop-style web portal with a few shared apps — Site Chat, Tetris, TypeSite, a shared Canvas, HIGHCARD, Constant Strike 2, and The Cartesian Intercept. Because real people actually make accounts and hang out here, it matters to me that your login and activity are handled respectfully and securely.

Rather than burying you in corporate disclaimers, here is exactly how the site works under the hood.

## What We Actually Collect

We follow a minimal-data approach. You can create a **T1 account** with just a username and password — no email, no phone number, no real name. An email address is only stored if you voluntarily choose a **T2 account** (or upgrade later).

- **Username (required):** Shown next to your chat messages, leaderboard scores, and canvas strokes.
- **Password hash (required):** One-way salted hash used only to verify your login. Never readable.
- **Email address (optional, T2 only):** Only stored if you voluntarily create or upgrade to a T2 account.
- **Avatar, flag & color (optional):** Personal customization shown in chat, leaderboards, and your header pill.
- **Chat, scores & canvas strokes:** Only stored when you post, finish a game, or draw on the shared canvas.

## How Passwords Are Protected

Your actual password is **never** written to disk, logged, or sent back in any API response. When you sign up, the server hashes it immediately using Node's built-in \`scrypt\` key derivation function with a unique random 16-byte salt for every account.

- **Unique per-user salt:** Two people with the same password still end up with completely different stored hashes.
- **Timing-safe checks:** Login verification uses \`timingSafeEqual\` so an attacker can't guess password bytes based on response speed.
- **Stripped everywhere:** Our API helper strips \`passwordHash\` before returning any user object — not even the Admin Users tab can view passwords or hashes.

## Sessions & Browser Security

When you sign in, the server issues a signed session token stored in a browser cookie rather than putting secrets in \`localStorage\`.

- **HMAC-SHA256 signed:** Tokens are cryptographically signed with a server-side secret and expire automatically after 7 days.
- **HttpOnly & SameSite=Lax:** Client-side JavaScript cannot read your session cookie, and cross-site requests can't piggyback on it. Over HTTPS, the \`Secure\` flag is also enforced.
- **Same-origin checks (CSRF protection):** Login, signup, profile updates, chat posts, leaderboard submissions, canvas mutations, and admin routes all reject cross-origin requests.
- **Rate limiting:** Login and signup attempts are throttled (8 attempts per 15 minutes per IP) to stop brute-force guessing.

## Where Your Data Lives

All application data — user accounts, chat logs, Tetris & TypeSite leaderboards, and shared canvas strokes — is stored directly on my own self-hosted server under \`/srv/barron47/data\`.

- No Google Analytics, Meta pixels, or third-party trackers.
- No external user database or ad network receives your activity.
- Chat messages older than 24 hours are automatically pruned from the live room and archived into non-overlapping backup files so nothing gets duplicated or lost.
- Leaderboards keep only your single highest score per account (capped at Top 100 unique players) and persist cleanly across server restarts.

## Avatars, Flags & User Input

User-supplied inputs are treated cautiously so one bad upload or message can't affect anyone else.

- **Profile photos:** Cropped and downscaled directly in your browser to a tiny \`96x96\` JPEG, validated against an image format allowlist, and capped at 64 KB.
- **Country flags:** Selected from a fixed, validated allowlist of 255 local pixel-art assets — no external image URLs or tracking beacons.
- **Chat filtering:** Messages are capped in length and filtered server-side with a word-boundary profanity mask.

## Who Can See What

Administrative tools — managing content, moderating chat backups, removing spammy leaderboard scores, editing docs, or renaming/removing accounts — live inside \`/admin\` and are strictly locked behind accounts with \`role === "admin"\`. Even as an admin, I can only see basic account metadata — never your password or hash.

## What We Want to Add Next

> **Transparency note:** This is an actively maintained indie project, not a Fortune 500 bank. Here are a few practical improvements planned next to make account privacy even stronger.

- **Self-service account deletion:** A one-click button on \`/account\` so you can delete your account yourself anytime without asking me.
- **In-app password changes & email removal:** Self-service controls to rotate your password or remove an attached T2 email whenever you want.
- **Strict server file permissions:** Locking down \`/srv/barron47/data/users.json\` to \`chmod 600\` so only the app service user can read it on the host.

---

Have a question about your account, want something deleted right now, or spotted a bug? Just ping **barron** in Site Chat on the main page.
`,
};

export function getDocsFilePath(): string {
  const dataDir = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
  return path.join(dataDir, "docs.json");
}

// Bundled documents are editable defaults. Persisted admin edits always win.
export function withDefaultDocs(storedDocs: DocRecord[]): DocRecord[] {
  const docs = new Map<string, DocRecord>([[DEFAULT_PRIVACY_DOC.slug, DEFAULT_PRIVACY_DOC]]);
  for (const doc of storedDocs) docs.set(doc.slug, doc);
  if (!docs.has(MULTIVISION_GUARD_GUIDE.slug)) {
    docs.set(MULTIVISION_GUARD_GUIDE.slug, MULTIVISION_GUARD_GUIDE);
  }
  return [...docs.values()];
}

export function loadDocs(): DocRecord[] {
  try {
    const raw = readFileSync(getDocsFilePath(), "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return withDefaultDocs(parsed as DocRecord[]);
  } catch {
    // Seed bundled docs on fresh installations without modifying runtime data.
  }
  return withDefaultDocs([]);
}

export function getDocBySlug(slug: string): DocRecord | null {
  const clean = slug.trim().toLowerCase();
  return loadDocs().find((d) => d.slug === clean) ?? null;
}

export function saveDoc(input: {
  slug: string;
  eyebrow?: unknown;
  title?: unknown;
  subtitle?: unknown;
  body?: unknown;
}): { ok: true; doc: DocRecord; docs: DocRecord[] } | { ok: false; status: number; error: string } {
  const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
  if (!slug) {
    return { ok: false, status: 400, error: "Invalid document slug." };
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const body = typeof input.body === "string" ? input.body : "";
  if (!title) {
    return { ok: false, status: 400, error: "Document title is required." };
  }
  if (!body.trim()) {
    return { ok: false, status: 400, error: "Document body cannot be empty." };
  }

  const eyebrow =
    typeof input.eyebrow === "string" && input.eyebrow.trim()
      ? input.eyebrow.trim().slice(0, 40)
      : "Document";
  const subtitle = typeof input.subtitle === "string" ? input.subtitle.trim().slice(0, 400) : "";

  const doc: DocRecord = {
    slug,
    eyebrow,
    title: title.slice(0, 180),
    subtitle,
    body: body.slice(0, 200_000),
    updatedAt: new Date().toISOString(),
  };

  const docs = loadDocs();
  const idx = docs.findIndex((d) => d.slug === slug);
  if (idx >= 0) docs[idx] = doc;
  else docs.push(doc);

  const filePath = getDocsFilePath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(docs, null, 2) + "\n", "utf8");

  return { ok: true, doc, docs };
}

export function deleteDoc(slug: string): { ok: true; docs: DocRecord[] } | { ok: false; status: number; error: string; docs: DocRecord[] } {
  const clean = slug.trim().toLowerCase();
  const docs = loadDocs();
  if (clean === MULTIVISION_GUARD_GUIDE.slug || clean === DEFAULT_PRIVACY_DOC.slug) {
    return { ok: false, status: 409, error: "Required documents can be edited but not deleted.", docs };
  }
  const filtered = docs.filter((d) => d.slug !== clean);
  if (filtered.length === docs.length) {
    return { ok: false, status: 404, error: "Document not found.", docs };
  }
  const filePath = getDocsFilePath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(filtered, null, 2) + "\n", "utf8");
  return { ok: true, docs: filtered };
}
