# barron47.com — Engineering & Architecture Reference

This document is the complete technical handoff for developers and AI agents working on **barron47.com**. Every route, file path, data file, auth rule, and operational detail below reflects the current codebase.

---

## 1. Stack & Runtime Overview

| Layer | Technology | Notes |
|---|---|---|
| Framework | `vinext` (`0.0.50`) on Vite `8.0.13` + React `19.2.6` + Next.js `16.2.6` App Router conventions | Runs as a single Node HTTP server (`>=22.13.0`) on port `3000`. |
| API Layer | Custom Vite/vinext middleware in [`vite.config.ts`](file:///Users/barron/Desktop/barron47/vite.config.ts) | Most runtime API endpoints live directly in `vite.config.ts` (not `app/api/*`). Always check `vite.config.ts` first when adding/modifying API routes. |
| Reverse Proxy | Caddy | Terminates TLS, reverse proxies `barron47.com` and `docs.barron47.com` to `127.0.0.1:3000`. See [`Caddyfile`](file:///Users/barron/Desktop/barron47/Caddyfile). |
| Persistence | Flat JSON files in `${DATA_DIR}` | Production: `/srv/barron47/data`. Local dev: `./data`. No external database required at runtime. |
| Media & Uploads | `${MEDIA_DIR}` / `${UPLOADS_DIR}` | Production: `/srv/barron47/media` and `/srv/barron47/uploads`. |
| Email | Resend HTTPS API ([`app/lib/email.ts`](file:///Users/barron/Desktop/barron47/app/lib/email.ts)) | Uses `fetch("https://api.resend.com/emails")`. No SMTP library. |
| Local AI | Ollama (`smollm2:360m`, CPU-only) | Bound locally to `http://127.0.0.1:11434`. Powers **barronGPT**. |
| Styling | Plain CSS per app + global Tailwind v4 import | Shared loader styles live in [`app/globals.css`](file:///Users/barron/Desktop/barron47/app/globals.css). |

---

## 2. Repository Structure

```text
barron47/
├── app/
│   ├── layout.tsx                  # Root metadata, OG/Twitter image (?v=2), touch icon, themeColor (#000000)
│   ├── globals.css                 # Base resets + shared .app-loading full-screen/in-app loader styles
│   ├── portal.css                  # Home portal chrome, header/footer, ticker, window manager, chat/DMs, mobile layout
│   ├── page.tsx                    # Renders <PortalWorkspace />
│   ├── deep-link.ts                # URL query/alias parsing & deep-link builder (DeepLinkAppId)
│   ├── workspace/
│   │   └── apps.ts                 # Canonical app registry (apps, ids, AppMeta, devOnly?, isDevOnlyApp)
│   ├── components/
│   │   ├── PortalWorkspace.tsx     # Main desktop shell, header, footer, floating window manager, profile popout, promo & Get in Touch modals
│   │   ├── PortalBrand.tsx         # Top-left white wordmark logo
│   │   ├── ActivityTicker.tsx      # Permanent top bar one-shot scrolling global activity ticker
│   │   ├── AppLoadingBar.tsx       # Clean B-mark + sweeping maroon progress bar (no extra status text)
│   │   └── SiteChat.tsx            # "barron47 chat" window (public Chat tab + private Messages/DM tab + unread badge)
│   ├── lib/
│   │   ├── user-auth.ts            # UserRecord type, scrypt hashing, HMAC session tokens, rate limits, touchUserLastSeen()
│   │   ├── user-auth-http.ts       # Auth HTTP handlers, sanitizeUser(), public profile, admin user CRUD, View As
│   │   ├── admin-auth.ts           # Same-origin checks, client IP extraction, cookie parsing, admin role auth
│   │   ├── admin-http.ts           # Admin API authorization helpers
│   │   ├── activity-store.ts       # Global 2-min TTL activity feed (${DATA_DIR}/activity.json)
│   │   ├── barrongpt.ts            # Ollama config persistence (${DATA_DIR}/barrongpt-config.json) + chat call + availability check
│   │   ├── canvas-store.ts         # Bounded 6000x4000 vector strokes (${DATA_DIR}/canvas.json)
│   │   ├── chat-backup.ts          # Non-overlapping auto/manual chat backup writer
│   │   ├── content-index.ts        # Intercept articles/whitepapers/docs schema & starter items
│   │   ├── docs-store.ts           # Live-editable Markdown docs (${DATA_DIR}/docs.json)
│   │   ├── email.ts                # Resend email helpers (verification, feature requests/contact, DM notifications)
│   │   ├── flags.ts                # 255 pixel-art country flag validation & lookup
│   │   ├── messages-store.ts       # Direct messages (${DATA_DIR}/messages.json) with 3-day auto-expiration
│   │   ├── profanity.ts            # Word-boundary asterisk profanity filter (censorProfanity)
│   │   ├── tetris-leaderboard.ts   # Persistent Top 100 Tetris scores (1 best per user)
│   │   ├── typesite-leaderboard.ts # Persistent Top 100 TypeSite scores (1 best per user, >=75% acc)
│   │   └── url-safety.ts           # URL validation for extracted articles & external links
│   ├── barrongpt/                  # barronGPT app (ChatGPT-styled dark UI, MarkdownMessage.tsx w/ code + LaTeX, T1-locked)
│   ├── canvas/                     # Shared live vector-stroke drawing canvas (T1+ to draw, guests can view)
│   ├── docs/                       # docs.barron47.com viewer (black/white editorial design, plain <a> links for Caddy rewrites)
│   ├── intercept/ & reader/        # The Cartesian Intercept (Front Page, White Papers, Documents)
│   ├── shelf/                      # Media/movie player reading from MEDIA_DIR
│   ├── news/ & wire/               # Live news wire deck
│   ├── tetris/                     # Tetris app + localStorage pending-score preservation for guests
│   ├── typesite/                   # TypeSite typing test + localStorage pending-score preservation for guests
│   ├── u/[username]/               # Public profile page + embeddable ProfileView (movable popout window inside portal)
│   ├── account/                    # Account management page (tier, email verification, avatar, flag, bio, Preview Profile)
│   ├── login/ & signup/            # Auth pages (cool neutral #e8e8ec / #f8f8fa palette; privacy footer link)
│   └── admin/                      # Admin Console (black/white/maroon theme, strictly role === "admin")
├── public/
│   ├── og-image.png                # 1200x630 clean white B mark on #000000
│   ├── apple-touch-icon.png        # 180x180 clean white B mark on #000000
│   ├── docslogos/                  # Optimized PNG wordmarks & B marks (white & black)
│   └── flags/                      # 255 pixel-art 15x10 PNG flags
├── Caddyfile                       # Domain reverse proxy + docs.barron47.com rewrite rules
├── deploy.sh                       # Local checks -> git push -> SSH pull/build -> restart -> curl verify
└── vite.config.ts                  # Main API middleware router
```

---

## 3. Account Hierarchy & Access Control

The site uses **two account tiers** (`t1` / `t2`) plus an orthogonal **admin role** (`user` / `admin`):

| Level | How Created | Email Stored? | Key Permissions |
|---|---|---|---|
| **Guest** (signed out) | — | No | View home portal, read Intercept/Docs/Wire, view Shelf, view Canvas (cannot draw), play **Tetris** & **TypeSite** (runs saved in `localStorage` until account created), read public `barron47 chat`, view public profiles. |
| **T1 Account** (`tier: "t1"`) | `/signup` (username + password, no email) | No | Everything Guest can do **plus**: post in `barron47 chat`, send/receive DMs, draw on **Canvas**, submit **Get in Touch** form, use **barronGPT**, auto-save **Tetris** & **TypeSite** leaderboard scores, customize avatar/flag/bio/color, private per-user 24h barronGPT chat history. |
| **T2 Account** (`tier: "t2"`) | `/signup` with email, or upgrade on `/account` | Yes (`emailVerified: boolean`) | Everything T1 can do **plus**: eligible for email verification and future email notifications/announcements (only verified T2 accounts should receive outbound broadcasts). |
| **Admin** (`role: "admin"`) | Manually set `role: "admin"` in `${DATA_DIR}/users.json` | Optional | Everything T1/T2 can do **plus**: access `/admin` console, manage content/articles/docs/users/leaderboards/chat backups, clear Canvas (typed `"CLEAR"` confirmation), toggle **View As T1/T2** preview cookie, toggle **Development Mode** (`barron47_dev_mode=1` cookie), configure **barronGPT** (Ollama model, system prompt, temperature, top-p, max tokens, on/off). Receives email notifications on incoming DMs. |

### Security & Auth Rules
- Passwords hashed with Node `crypto.scryptSync` and verified via `timingSafeEqual`.
- Session cookie: `barron47_session` (HMAC-SHA256 signed with `SESSION_SECRET`, `HttpOnly`, `SameSite=Lax`, 7-day TTL, `Secure` in production/HTTPS).
- **Admin access** strictly requires `role === "admin"` (`authorizeAdminRole` in `admin-http.ts`). Never expose `/admin` links or admin API data to non-admins.
- **Public profile API** (`GET /api/users/:username`) and **user search** (`GET /api/users/search`) **never** expose `email`, `passwordHash`, or `tier`.
- All mutating endpoints check `isSameOriginRequest(reqHeaders)`.
- **Rate limits:**
  - Auth login/register: 8 attempts / 15 min per IP.
  - Get in Touch (`POST /api/feature-request`): 5 submissions / 15 min per IP.
- **Last Online tracking:** `touchUserLastSeen()` in [`user-auth.ts`](file:///Users/barron/Desktop/barron47/app/lib/user-auth.ts) updates `lastSeenAt` on login and throttled session checks (at most once every 5 minutes per user to minimize disk writes).

---

## 4. Environment Variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `NODE_ENV` | Prod | — | Set to `production` on server. Enables `Secure` cookies and disables ephemeral dev secrets. |
| `SESSION_SECRET` | **Yes (prod)** | Ephemeral in dev | 16+ char secret for HMAC-signing user/admin cookies. |
| `ADMIN_SESSION_SECRET` | Optional | Falls back to `SESSION_SECRET` | Optional separate admin cookie secret. |
| `DATA_DIR` | Prod | `./data` | Production: `/srv/barron47/data`. Stores all JSON state files. |
| `MEDIA_DIR` | Prod | — | Production: `/srv/barron47/media`. Shelf video/media files. |
| `UPLOADS_DIR` | Prod | — | Production: `/srv/barron47/uploads`. Admin uploaded files/PDFs. |
| `RESEND_API_KEY` | For email | — | Resend API key. If unset, emails silently fail while local persistence still works. |
| `EMAIL_FROM` | Optional | `barron47 <noreply@barron47.com>` | Sender address for outbound Resend emails. |
| `CONTACT_EMAIL` | Optional | `barron47@proton.me` | Recipient fallback for Get in Touch submissions and admin DM notifications. |
| `NEXT_PUBLIC_SITE_URL` | Optional | `https://barron47.com` | Base URL for metadata/OpenGraph links. |

---

## 5. Persistent Data Files (`${DATA_DIR}`)

| File | Managed By | Retention / Cap |
|---|---|---|
| `users.json` | `app/lib/user-auth.ts` | Permanent. Includes `id, tier, username, email?, passwordHash, role, createdAt, emailVerified?, avatarUrl?, color?, flag?, bio?, lastSeenAt?`. |
| `chat.json` | `vite.config.ts` (`/api/chat`) | Active public chat (capped at 200 messages; expired messages auto-archived via `chat-backup.ts`). |
| `chat-backup-*.json` | `app/lib/chat-backup.ts` | Non-overlapping manual and auto chat archives. |
| `messages.json` | `app/lib/messages-store.ts` | Private DMs. **Auto-deleted after 3 days** (`MAX_MESSAGE_AGE_MS`). Max 5000 messages. |
| `tetris-leaderboard.json` | `app/lib/tetris-leaderboard.ts` | Top 100, **1 highest score per user**. Survives restarts. |
| `typesite-leaderboard.json` | `app/lib/typesite-leaderboard.ts` | Top 100, **1 best run per user** (`>=75%` accuracy). Survives restarts. |
| `canvas.json` | `app/lib/canvas-store.ts` | Shared `6000×4000` vector strokes with sequence numbers for delta polling. |
| `docs.json` | `app/lib/docs-store.ts` | Live-editable Markdown docs served at `/docs` and `docs.barron47.com`. |
| `activity.json` | `app/lib/activity-store.ts` | Global ticker events. **2-minute TTL**, max 12 events. |
| `barrongpt-config.json` | `app/lib/barrongpt.ts` | Ollama URL, model, enabled flag, system prompt, temperature, topP, maxTokens. |
| `feature-requests.json` | `vite.config.ts` | Get in Touch submissions (max 500). Always persisted even without `RESEND_API_KEY`. |
| `content-index.json` | `vite.config.ts` | Shared Intercept content index (articles, whitepapers, documents). |
| `whiteboard.json` | *(legacy)* | Old unused whiteboard data file still present on disk (safe to archive/ignore). |

---

## 6. Key API Endpoints (in `vite.config.ts`)

| Endpoint | Method(s) | Auth | Notes |
|---|---|---|---|
| `/api/auth/session` | `GET` | Public | Returns `{ authenticated, user?, devMode? }`. `devMode` only true for admin + cookie. |
| `/api/auth/login`, `/register`, `/logout` | `POST` | Same-origin | Account authentication and session lifecycle. |
| `/api/auth/verify-email` | `GET` | Token | Marks T2 email verified and redirects to `/account`. |
| `/api/auth/send-verification` | `POST` | User | Sends Resend verification email. |
| `/api/users/search?q=` | `GET` | User | Public user search for DMs (no email/password/tier). **Must stay above `/api/users/`**. |
| `/api/users/:username` | `GET` | Public | Public profile + Tetris/TypeSite bests + `lastSeenAt`. |
| `/api/chat` | `GET`, `POST` | Public GET / T1+ POST | Public `barron47 chat` with profanity filter and profile enrichment. |
| `/api/messages` | `GET`, `POST` | T1+ | DM inbox (`GET`), thread (`GET ?with=<userId>`, marks read), send (`POST`). Emails admin on incoming DM. |
| `/api/activity` | `GET` | Public | Active global ticker events (2-min TTL). |
| `/api/activity/read` | `POST` | Same-origin | Records `article` / `shelf` / `doc` read/watch event with cooldown. |
| `/api/feature-request` | `POST` | T1+ | Get in Touch form. Uses session `username` as name; optional reply `email`. Persists + emails via Resend. |
| `/api/tetris/leaderboard` | `GET`, `POST` | Public GET / T1+ POST | Persistent Top 100 Tetris scores. |
| `/api/typesite/leaderboard` | `GET`, `POST` | Public GET / T1+ POST | Persistent Top 100 TypeSite runs (`>=75%` acc). |
| `/api/canvas` | `GET`, `POST`, `DELETE` | Public GET / T1+ POST / Admin DELETE | Delta stroke polling (`?since=seq`), draw stroke, admin clear. |
| `/api/canvas/:id` | `DELETE` | Owner / Admin | Undo own stroke or admin delete. |
| `/api/barrongpt` | `GET`, `POST` | Public GET / T1+ POST | Availability check (`{ available }`) and Ollama chat (`503` when disabled/offline). |
| `/api/docs`, `/api/docs/:slug` | `GET` | Public | Live docs content for `docs.barron47.com`. |
| `/api/admin/dev-mode` | `GET`, `POST` | Admin | Toggles `barron47_dev_mode=1` HttpOnly cookie. |
| `/api/admin/view-as` | `POST` | Admin | Sets synthetic preview cookie for T1/T2 without modifying `users.json`. |
| `/api/admin/barrongpt` | `GET`, `PUT` | Admin | Reads/writes `barrongpt-config.json`. |
| `/api/admin/users`, `/api/admin/users/:id` | `GET`, `POST`, `PATCH`, `DELETE` | Admin | User list, create, rename (propagates to leaderboard & chat), delete. |
| `/api/admin/leaderboard`, `/api/admin/typesite-leaderboard` | `GET`, `DELETE` | Admin | Manage/delete/clear leaderboard entries. |
| `/api/admin/docs/:slug` | `PUT`, `DELETE` | Admin | Create, update, delete docs (privacy doc protected). |
| `/api/admin/index`, `/api/admin/upload`, `/api/admin/extract` | `GET`, `POST`, `DELETE` | Admin (GET index public) | Content/article management & file uploads. |

---

## 7. Design System & UX Conventions

- **Primary Chrome (Home, Admin, Popups):**
  - Jet black `#000000` top bar & bottom bar with a thin **`3px solid #6d1a2c`** maroon accent bar underneath.
  - **No cream (`#ece9d8`)** on login, signup, account, admin, or profile pages — use clean neutral grays (`#f4f4f6`, `#f8f8fa`, `#e8e8ec`, `#d4d4d8`) and pure `#ffffff` cards.
  - Top-left logo: `/docslogos/barron47-wordmark-white.png` (`overflow: hidden` on `.portal-header` clips the Terry Davis GIF cleanly at the bottom edge of the top bar).
- **Footer:**
  - Left: `barron47.com` + **Get in Touch** button.
  - Right: **`made by barron`** link pointing to `/u/barron`.
- **Window Manager (`PortalWorkspace.tsx`):**
  - Desktop floating windows (`.win-app`) are draggable, resizable, minimizable, maximizable, and closable.
  - Mobile (`<= 780px`): open windows go full-screen (`100dvh`), top bar stays strictly single-row (`CREATE ACCOUNT` shortens to `SIGN UP`), chat inputs use `16px` font to prevent iOS auto-zoom, and safe-area insets are respected.
  - **User Profiles (`/u/<username>`):** Intercepted in the **capture phase** (`document.addEventListener("click", onClick, true)`) so they open in a **movable, non-modal floating window** keeping the desktop interactive. Only **Edit Profile** navigates away to `/account`.
- **Loading States:**
  - Use `<AppLoadingBar />` (clean B mark + sweeping maroon track on white) **without unnecessary status text**.
  - Early-return `<AppLoadingBar />` in apps (e.g. Intercept, TypeSite) before fetching live data so old seed/placeholder data never flashes.
  - Home & standalone profile pages use a fixed full-screen `<AppLoadingBar />` overlay until session + images finish loading (1200ms safety timeout).
- **Docs Site (`docs.barron47.com`):**
  - Black & white editorial aesthetic (Are.na / TBPN inspired).
  - Always use plain `<a>` links (not Next.js `<Link>`) so Caddy subdomain rewrites work properly.
- **barronGPT:**
  - Dark ChatGPT-inspired UI (`#212121` main, `#171717` sidebar).
  - T1-locked (both server & UI). Shows `barronGPT is temporarily unavailable` when disabled in Admin or Ollama is offline.
  - Per-user chat history in `localStorage` (`barron47-barrongpt-chats-v2:user:<id>` or `:guest`), **24-hour TTL**, hover/active trash-can delete.
  - Zero-dependency Markdown + fenced code block (with Copy button) + LaTeX → Unicode renderer in [`MarkdownMessage.tsx`](file:///Users/barron/Desktop/barron47/app/barrongpt/MarkdownMessage.tsx).
- **Activity Ticker (`ActivityTicker.tsx`):**
  - Permanent thin dark strip (`min-height: 21px`) below the header's maroon bar.
  - Global events expire after 2 minutes; each event scrolls across **once** per viewer and clears out.
  - Events: `signup`, `tetris`, `typesite`, `canvas`, `chat`, `article`, `shelf`, `doc_read`, `profile`, `feature_request`, `doc`.
- **Canvas (`CanvasApp.tsx`):**
  - Bounded `6000×4000` pure white drawable space; `getMinZoom()` uses **cover** fit (`Math.max(vw/WORLD_WIDTH, vh/WORLD_HEIGHT)`) so no uneditable margins ever appear.
  - `ResizeObserver` always re-clamps `zoom` and `pan` via `applyView()`.
  - T1+ required to draw; guests can view/pan/zoom.
- **Standing UX rule:** Avoid adding unnecessary helper/status text where it isn't useful in the UI.

---

## 8. Development Mode (For Testing New Apps)

1. Register the new app in [`app/workspace/apps.ts`](file:///Users/barron/Desktop/barron47/app/workspace/apps.ts) with `devOnly: true`.
2. Add its ID to `DeepLinkAppId` in [`app/deep-link.ts`](file:///Users/barron/Desktop/barron47/app/deep-link.ts) and lazy-load it in [`PortalWorkspace.tsx`](file:///Users/barron/Desktop/barron47/app/components/PortalWorkspace.tsx).
3. Go to **Admin Console → View As → Enable Dev Mode**. This sets an `HttpOnly` cookie (`barron47_dev_mode=1`) recognized only for `role === "admin"`. Regular users never see the app.
4. When ready to launch, remove `devOnly: true`.

### Step-by-Step: Adding a Brand-New App
1. **Create app folder** `app/<id>/`: `<Name>App.tsx` (client component), `<id>.css`, and `page.tsx` returning `<PortalWorkspace initialApp="<id>" />`.
2. **Register app metadata** in [`app/workspace/apps.ts`](file:///Users/barron/Desktop/barron47/app/workspace/apps.ts) (set `devOnly: true` while testing).
3. **Add deep-link ID & alias** in [`app/deep-link.ts`](file:///Users/barron/Desktop/barron47/app/deep-link.ts).
4. **Wire into window manager** in [`PortalWorkspace.tsx`](file:///Users/barron/Desktop/barron47/app/components/PortalWorkspace.tsx) (`lazy(() => import(...))` + `switch` case inside `renderApp`).
5. **Add backend endpoints** (if needed) directly in [`vite.config.ts`](file:///Users/barron/Desktop/barron47/vite.config.ts):
   - Always check `isSameOriginRequest(reqHeaders)` on mutating requests.
   - Check `getAuthSession(reqHeaders)` for T1+ features or `authorizeAdminRole(reqHeaders)` for admin features.
   - Persist state under `resolveStorageDirs().dataDir` (`process.env.DATA_DIR || "./data"`).
   - Optionally call `recordActivity(...)` from [`activity-store.ts`](file:///Users/barron/Desktop/barron47/app/lib/activity-store.ts) for the global ticker.
6. **Keep loading smooth:** Use `<AppLoadingBar name="<App>" />` before initial data resolves (no unnecessary status text).
7. **Verify before deploy:** `npx eslint <files>`, `npm run typecheck`, `npm test` (all 40 tests pass).

### Auth & Session Flow Details
- **Sign-up (`POST /api/auth/register`):** Validates username (`3–24` chars, `[a-zA-Z0-9._-]`) and password (`>=8` chars). Optional email creates a `t2` account (`emailVerified: false`) and triggers a best-effort Resend verification email containing an HMAC-signed 24h token (`GET /api/auth/verify-email?token=...`). No email creates a `t1` account.
- **Sign-in (`POST /api/auth/login`):** Accepts username **or** email, verifies password via `scryptSync` + `timingSafeEqual`, updates `lastSeenAt`, issues `barron47_session` cookie (HMAC-SHA256, `HttpOnly`, `SameSite=Lax`, 7-day TTL, `Secure` on HTTPS/prod).
- **View As T1/T2 (`POST /api/admin/view-as`):** Strictly admin-only. Issues a synthetic `preview-t1` or `preview-t2` session cookie **without** modifying `/srv/barron47/data/users.json`.
- **Guest score preservation (Tetris & TypeSite):** Guests can play immediately; qualifying runs save to `localStorage` (`barron47-tetris-pending-score-v1` / `barron47-typesite-pending-score-v1`) and auto-submit to the leaderboard upon returning signed in.

---

## 9. Caddy & Deployment

### Live Production Server Blueprint (Verified)

- **Host OS:** Ubuntu 26.04.1 LTS (`Linux 7.0.0-42-generic x86_64`), user `barron`, LAN IP `192.168.1.15`, `454.88 GB` disk (~4.5% used), ~15% RAM used, `0.0` load.
- **GitHub Repo:** `https://github.com/barro-n/barron47` (branch `main`).
- **Local Dev Path (Mac):** `/Users/barron/Desktop/barron47`.
- **Production App Path:** `/barron47` (note: `/barron47/data` in the repo is separate from live runtime data!).
- **Environment Secrets File:** `/etc/barron47.env` (never commit secret values).
- **Systemd Unit:** `/etc/systemd/system/barron47.service`
  ```ini
  [Unit]
  Description=barron47 web server
  After=network.target

  [Service]
  Type=simple
  User=barron
  WorkingDirectory=/barron47
  ExecStart=/usr/bin/env node /barron47/node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 3000
  Restart=always
  RestartSec=3
  Environment=NODE_ENV=production
  EnvironmentFile=/etc/barron47.env
  Environment=MEDIA_DIR=/srv/barron47/media
  Environment=UPLOADS_DIR=/srv/barron47/uploads
  Environment=DATA_DIR=/srv/barron47/data

  [Install]
  WantedBy=multi-user.target
  ```
- **Live Storage Root:** `/srv/barron47/`
  - `/srv/barron47/data/` — live JSON state: `activity.json`, `barrongpt-config.json`, `canvas.json` (~2.8 MB), `chat.json`, `content-index.json` (~53 KB), `docs.json`, `feature-requests.json`, `messages.json`, `tetris-leaderboard.json`, `typesite-leaderboard.json`, `users.json` (~11 KB), plus legacy `whiteboard.json` (~550 KB).
  - `/srv/barron47/media/` — Shelf video/media files.
  - `/srv/barron47/uploads/` — Admin-uploaded files & PDFs.
- **Live Caddy Config:** `/etc/caddy/Caddyfile`
  - Protocols: `h1 h2`.
  - `www.barron47.com` → permanent redirect to `https://barron47.com{uri}`.
  - `barron47.com` → `max_size 25MB`, `encode zstd gzip`, `reverse_proxy 127.0.0.1:3000` with `X-Real-IP {remote_host}`, security headers (`X-Content-Type-Options`, `X-Frame-Options SAMEORIGIN`, `Referrer-Policy`, `-Server`).
  - `docs.barron47.com` → rewrites `/` → `/docs` and `/privacy` → `/docs/privacy`, then proxies to `127.0.0.1:3000`.
- **Caddy Service:** `/usr/lib/systemd/system/caddy.service` (reloaded manually with `sudo systemctl reload caddy`).
- **Ollama Model (Live):** `smollm2:360m` (ID `297281b699fc`, `725 MB`, CPU-only on `127.0.0.1:11434`).

### Deploying
[`deploy.sh`](file:///Users/barron/Desktop/barron47/deploy.sh) runs:
1. Local checks: `npm run typecheck`, `npm run lint`, `npm test` (skip only with `SKIP_CHECKS=1`).
2. `git add -A && git commit && git push`.
3. SSH to `barron@barron47.com:/barron47`: `git pull --ff-only`, conditional `npm ci`, `npm run build`.
4. `sudo systemctl restart barron47` and verifies `https://barron47.com` (`200`) and `/admin` (`403`). *(If `curl` immediately prints `502`, wait 1–2s for Vite preview to finish binding port `3000`.)*

> **Note:** `deploy.sh` does **not** overwrite `/etc/caddy/Caddyfile`. When changing [`Caddyfile`](file:///Users/barron/Desktop/barron47/Caddyfile), manually append/update `/etc/caddy/Caddyfile` on the server and run `sudo systemctl reload caddy`.

### Subdomain Routing (`docs.barron47.com`)
- DNS: `A` / `AAAA` or `CNAME` record for `docs` → server IP / `barron47.com`.
- Caddy rewrites `/` → `/docs` and `/privacy` → `/docs/privacy`, then reverse-proxies to `127.0.0.1:3000`.

### Ollama Setup (Production Server)
- Installed on host, listening on `127.0.0.1:11434` (CPU-only, never exposed publicly).
- Model currently deployed: `smollm2:360m` (~250 MB RAM; server has ~14 GiB total / ~12 GiB free RAM).
- Recommended tiny alternatives: `qwen2.5:0.5b`, `llama3.2:1b`.
- Manage live settings from **Admin Console → barronGPT**.

---

## 10. Local Development & Verification

- If `node` / `npm` aren't in default shell `PATH` (e.g. sandboxed terminals on macOS), prefix with:
  ```bash
  export PATH="/usr/local/bin:$PATH"
  ```
- Standard verification before finishing any change:
  ```bash
  npx eslint <touched-files>
  npm run typecheck
  npm run build
  ```
- Full test suite: `npm test` (runs build + `node --experimental-strip-types --test tests/*.test.mjs`).
- Do **not** modify existing production user records in `users.json` or commit runtime `data/` state changes unless intended.

---

## 11. Known Gotchas, Edge Cases & Standing Rules

- **API routes live in `vite.config.ts`:** Even though `app/api/` exists, almost all active endpoints (`auth`, `chat`, `messages`, `canvas`, `leaderboards`, `docs`, `barrongpt`, `activity`, `feature-request`, `admin/*`) are handled by the Vite/vinext middleware in [`vite.config.ts`](file:///Users/barron/Desktop/barron47/vite.config.ts).
- **Route ordering in `vite.config.ts`:** Static routes like `/api/users/search` **must** be matched before prefix routes like `/api/users/`.
- **Production vs. repo `data/` directory:** Live runtime state is in `/srv/barron47/data` (set via `DATA_DIR` in `/etc/systemd/system/barron47.service`), **not** `/barron47/data`. Avoid committing local `data/chat.json` or touching the `typesite` submodule unintentionally.
- **No cream (`#ece9d8`) on chrome/pages:** Home, Admin, Login, Signup, Account, and Profiles use jet black `#000000`, maroon `#6d1a2c`, neutral grays (`#f4f4f6`, `#f8f8fa`, `#e8e8ec`, `#d4d4d8`), and white `#ffffff`.
- **No unnecessary UI text:** Keep loading screens (`<AppLoadingBar />`) and modals clean — do not add helper/status strings unless explicitly requested.
- **Blue link leak inside apps:** `.portal-root a` sets `#0000ee`; `.portal-root .win-app-body a` resets `color: inherit; text-decoration: none;` so links inside apps (Wire, TypeSite, etc.) remain legible.
- **Docs subdomain links:** Always use plain `<a>` tags (not Next.js `<Link>`) inside `app/docs/*` so Caddy's `docs.barron47.com` rewrites resolve properly.
- **Docs flash prevention:** Both `DocsHome.tsx` and `DocsViewer.tsx` initialize client state to `null` until `/api/docs` completes so edited content never flashes old defaults.
- **Canvas bounds & resize:** `CanvasApp.tsx` uses **cover** fit (`Math.max(vw/WORLD_WIDTH, vh/WORLD_HEIGHT)`) and re-clamps `zoom`/`pan` inside `ResizeObserver` via `applyView()`. Clearing the canvas requires typing `"CLEAR"` in the admin confirmation modal.
- **Chat & DM sync / safety:** Public chat and DMs apply `censorProfanity()` (`app/lib/profanity.ts`). DMs auto-expire after **3 days** (`messages.json`). In `SiteChat.tsx`, `activePeerIdRef` prevents stale `loadThread` responses from snapping users back into a thread after pressing **← Back**.
- **Profile popout interception:** `PortalWorkspace.tsx` intercepts `/u/<username>` clicks in the **capture phase** (`document.addEventListener("click", onClick, true)`) with `e.preventDefault()` + `e.stopPropagation()` so Next.js `<Link>` does not navigate away before the floating window opens.
- **barronGPT specifics:** T1-locked on both server (`POST /api/barrongpt` → `401`) and UI; returns `503` (`barronGPT is temporarily unavailable`) when disabled or Ollama is unreachable (no Markov fallback in production). History is scoped per user (`barron47-barrongpt-chats-v2:user:<id>` or `:guest`) with **24h TTL**. `.bgpt-history` must stay `display: flex; flex-direction: column; overflow-x: hidden;` so long chat titles never clip the delete trash can off-screen.
- **Caddy & `deploy.sh`:** `deploy.sh` never overwrites `/etc/caddy/Caddyfile`. Edit `/etc/caddy/Caddyfile` manually on the server and run `sudo systemctl reload caddy`. An immediate `502` on the `curl` right after `systemctl restart barron47` just means Vite preview was still binding port `3000`.
- **Link preview caching:** `public/og-image.png` (`1200×630`) and `public/apple-touch-icon.png` (`180×180`) use `?v=2` in [`app/layout.tsx`](file:///Users/barron/Desktop/barron47/app/layout.tsx) to bust messaging-app caches. Bump the version param whenever regenerating them.
- **Header GIF clipping:** `.portal-header` has `overflow: hidden` so the Terry Davis GIF clips cleanly at the `3px solid #6d1a2c` bottom border.
- **React ESLint rules:** Avoid synchronous `setState` directly inside `useEffect` (defer with `setTimeout(..., 0)` or `requestAnimationFrame` when hydrating from `localStorage` or calling async loaders). Keep dependencies primitive where possible (e.g., `activePeerId` instead of `activePeer` object).
- **Mac sandbox PATH:** `node`/`npm` live in `/usr/local/bin` on the dev machine; prefix shell commands with `export PATH="/usr/local/bin:$PATH"` if not found.
- **Out-of-scope / shelved items:** Live multiplayer agar.io game (feasible via dedicated Node `ws` process behind Caddy `/ws/agar`, shelved for now). Local voice cloning (Piper/eSpeak/ElevenLabs) discussed, not implemented.
- **Existing tests (`npm test`):** Currently **40/40 passing** covering auth, SSRF, admin, canvas, profanity, chat backups, deep links, rendered HTML, Shelf, flags, Tetris/TypeSite leaderboards & engines, and window manager math.
