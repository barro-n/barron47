import Link from "next/link";
import "../docs.css";

const SECTIONS = [
  { id: "short-version", label: "The Short Version" },
  { id: "what-we-collect", label: "What We Actually Collect" },
  { id: "passwords", label: "How Passwords Are Protected" },
  { id: "sessions", label: "Sessions & Browser Security" },
  { id: "hosting", label: "Where Your Data Lives" },
  { id: "profiles", label: "Avatars, Flags & User Input" },
  { id: "admin-access", label: "Who Can See What" },
  { id: "roadmap", label: "What We Want to Add Next" },
];

export default function PrivacyWhitepaperPage() {
  return (
    <div className="docsite-shell">
      <header className="docsite-header">
        <div className="docsite-header-inner">
          <Link href="/docs" className="docsite-brand">
            <span className="docsite-brand-badge">DOCS</span>
            <span>barron47.com</span>
          </Link>
          <nav className="docsite-nav" aria-label="Docs navigation">
            <Link href="/docs">All Docs</Link>
            <a href="https://barron47.com/intercept">Intercept</a>
            <a href="https://barron47.com">barron47.com ↗</a>
          </nav>
        </div>
      </header>

      <div className="docsite-layout">
        <aside className="docsite-toc" aria-label="Table of contents">
          <p className="docsite-toc-title">On this page</p>
          <ul>
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.label}</a>
              </li>
            ))}
          </ul>
        </aside>

        <article className="docsite-article">
          <div className="docsite-eyebrow">
            <span className="docsite-pill">Whitepaper</span>
            <span className="docsite-meta">Updated December 22, 2026 · 4 min read</span>
          </div>

          <h1>How barron47.com Handles Your Information</h1>
          <p className="docsite-lead">
            Nobody actually enjoys reading a 4,000-word legalese privacy policy. This is an honest,
            plain-English walkthrough of what <strong>barron47.com</strong> stores when you make an
            account, how it&apos;s protected behind the scenes, and what we&apos;re still working on.
          </p>

          <div className="docsite-callout emerald">
            <p className="docsite-callout-title">The short promise</p>
            <p>
              No ads, no analytics pixels, no data brokers, no selling or sharing your info. Everything
              lives on one self-hosted server that I run myself, and you don&apos;t even need to give
              us an email address to use the site.
            </p>
          </div>

          <h2 id="short-version">The Short Version</h2>
          <p>
            barron47.com is a personal desktop-style web portal with a few shared apps — Site Chat,
            Tetris, TypeSite, a shared Canvas, Shelf, Wire, and The Cartesian Intercept. Because real
            people actually make accounts and hang out here, it matters to me that your login and
            activity are handled respectfully and securely.
          </p>
          <p>
            Rather than burying you in corporate disclaimers, here is exactly how the site works under
            the hood.
          </p>

          <h2 id="what-we-collect">What We Actually Collect</h2>
          <p>
            We follow a minimal-data approach. You can create a <strong>T1 account</strong> with
            just a username and password — no email, no phone number, no real name. An email address
            is only stored if you voluntarily choose a <strong>T2 account</strong> (or upgrade later).
          </p>

          <div className="docsite-table-wrap">
            <table className="docsite-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Required?</th>
                  <th>Why it exists</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>Username</strong>
                  </td>
                  <td>Yes</td>
                  <td>Shown next to your chat messages, leaderboard scores, and canvas strokes.</td>
                </tr>
                <tr>
                  <td>
                    <strong>Password hash</strong>
                  </td>
                  <td>Yes</td>
                  <td>One-way salted hash used only to verify your login. Never readable.</td>
                </tr>
                <tr>
                  <td>
                    <strong>Email address</strong>
                  </td>
                  <td>Optional (T2 only)</td>
                  <td>Only stored if you voluntarily create or upgrade to a T2 account.</td>
                </tr>
                <tr>
                  <td>
                    <strong>Avatar, flag &amp; color</strong>
                  </td>
                  <td>Optional</td>
                  <td>Personal customization shown in chat, leaderboards, and your header pill.</td>
                </tr>
                <tr>
                  <td>
                    <strong>Chat, scores &amp; canvas strokes</strong>
                  </td>
                  <td>Only when you post/play</td>
                  <td>Powers the live chat, Tetris &amp; TypeSite Top 100 boards, and shared canvas.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <h2 id="passwords">How Passwords Are Protected</h2>
          <p>
            Your actual password is <strong>never</strong> written to disk, logged, or sent back in
            any API response. When you sign up, the server hashes it immediately using Node&apos;s
            built-in <code>scrypt</code> key derivation function with a unique random 16-byte salt
            for every account:
          </p>
          <ul>
            <li>
              <strong>Unique per-user salt:</strong> Two people with the same password still end up
              with completely different stored hashes.
            </li>
            <li>
              <strong>Timing-safe checks:</strong> Login verification uses{" "}
              <code>timingSafeEqual</code> so an attacker can&apos;t guess password bytes based on
              response speed.
            </li>
            <li>
              <strong>Stripped everywhere:</strong> Our API helper strips <code>passwordHash</code>{" "}
              before returning any user object — not even the Admin Users tab can view passwords or
              hashes.
            </li>
          </ul>

          <h2 id="sessions">Sessions &amp; Browser Security</h2>
          <p>
            When you sign in, the server issues a signed session token stored in a browser cookie
            rather than putting secrets in <code>localStorage</code>:
          </p>
          <ul>
            <li>
              <strong>HMAC-SHA256 signed:</strong> Tokens are cryptographically signed with a
              server-side secret and expire automatically after 7 days.
            </li>
            <li>
              <strong><code>HttpOnly</code> &amp; <code>SameSite=Lax</code>:</strong> Client-side
              JavaScript cannot read your session cookie, and cross-site requests can&apos;t piggyback
              on it. Over HTTPS, the <code>Secure</code> flag is also enforced.
            </li>
            <li>
              <strong>Same-origin checks (CSRF protection):</strong> Login, signup, profile updates,
              chat posts, leaderboard submissions, canvas mutations, and admin routes all reject
              cross-origin requests.
            </li>
            <li>
              <strong>Rate limiting:</strong> Login and signup attempts are throttled (8 attempts per
              15 minutes per IP) to stop brute-force guessing.
            </li>
          </ul>

          <h2 id="hosting">Where Your Data Lives</h2>
          <p>
            All application data — user accounts, chat logs, Tetris &amp; TypeSite leaderboards,
            and shared canvas strokes — is stored directly on my own self-hosted server under{" "}
            <code>/srv/barron47/data</code>.
          </p>
          <ul>
            <li>No Google Analytics, Meta pixels, or third-party trackers.</li>
            <li>No external user database or ad network receives your activity.</li>
            <li>
              Chat messages older than 24 hours are automatically pruned from the live room and
              archived into non-overlapping backup files so nothing gets duplicated or lost.
            </li>
            <li>
              Leaderboards keep only your single highest score per account (capped at Top 100 unique
              players) and persist cleanly across server restarts.
            </li>
          </ul>

          <h2 id="profiles">Avatars, Flags &amp; User Input</h2>
          <p>
            User-supplied inputs are treated cautiously so one bad upload or message can&apos;t affect
            anyone else:
          </p>
          <ul>
            <li>
              <strong>Profile photos:</strong> Cropped and downscaled directly in your browser to a
              tiny <code>96×96</code> JPEG, validated against an image format allowlist, and capped at
              64 KB.
            </li>
            <li>
              <strong>Country flags:</strong> Selected from a fixed, validated allowlist of 255 local
              pixel-art assets — no external image URLs or tracking beacons.
            </li>
            <li>
              <strong>Chat filtering:</strong> Messages are capped in length and filtered server-side
              with a word-boundary profanity mask.
            </li>
          </ul>

          <h2 id="admin-access">Who Can See What</h2>
          <p>
            Administrative tools — managing content, moderating chat backups, removing spammy
            leaderboard scores, or renaming/removing accounts — live inside <code>/admin</code> and
            are strictly locked behind accounts with <code>role === &quot;admin&quot;</code>. Even as
            an admin, I can only see basic account metadata (username, tier, optional email, flag,
            avatar, join date) — never your password or hash.
          </p>

          <h2 id="roadmap">What We Want to Add Next</h2>
          <div className="docsite-callout amber">
            <p className="docsite-callout-title">Being transparent about what isn&apos;t built yet</p>
            <p>
              This is an actively maintained indie project, not a Fortune 500 bank. Here are a few
              practical improvements planned next to make account privacy even stronger:
            </p>
          </div>
          <ul>
            <li>
              <strong>Self-service account deletion:</strong> A one-click button on{" "}
              <code>/account</code> so you can delete your account yourself anytime without asking me.
            </li>
            <li>
              <strong>In-app password changes &amp; email removal:</strong> Self-service controls to
              rotate your password or remove an attached T2 email whenever you want.
            </li>
            <li>
              <strong>Strict server file permissions:</strong> Locking down{" "}
              <code>/srv/barron47/data/users.json</code> to <code>chmod 600</code> so only the app
              service user can read it on the host.
            </li>
          </ul>

          <hr className="docsite-divider" />

          <p>
            Have a question about your account, want something deleted right now, or spotted a bug?
            Just ping <strong>barron</strong> in Site Chat on the main page.
          </p>

          <footer className="docsite-footer">
            <span>barron47.com Documentation · Privacy &amp; Data Handling</span>
            <span>
              <Link href="/docs">Docs Home</Link> · <a href="https://barron47.com">Return to site</a>
            </span>
          </footer>
        </article>
      </div>
    </div>
  );
}
