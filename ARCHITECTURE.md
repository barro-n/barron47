# barron47.com | Architecture and operations

**Handoff · 1 January 2027 · internal engineering reference**

barron47.com is a desktop-style web portal hosted on one residential Ubuntu machine. Visitors open several React apps in a shared window manager. A single Node process handles rendering, most APIs and local files. Cloudflare fronts selected hostnames and can serve an offline page when the house loses connectivity. The website, video delivery and remote administration still share one machine and one internet connection.

**Start here.** For a broken website use [incident triage](#incident-triage). For code changes see [development](#development) and [deployment](#deployment). For a new operator, read [traffic](#traffic), [maintenance](#maintenance) and [state recovery](#recovery) before making changes.

| Question | Where to look |
|---|---|
| What changed, and what is live? | [Evidence and ownership](#ownership) · [traffic map](#traffic) |
| How is the site actually laid out & used (no code needed)? | [Visual layout & app guide](#site-guide) |
| Where does a request go? | [Stack](#stack) · [repository](#repo) · [app behavior](#behavior) · [API catalog](#api) |
| Who can see or change data? | [Access](#access) · [environment](#environment) · [state](#state) · [trust boundaries](#trust) |
| How do I add an app? | [Interface conventions](#ui) · [development mode](#extensions) · [checks](#development) |
| How do I operate the server? | [Host and service](#host) · [DNS and TLS](#dns) · [Caddy](#caddy) · [Shelf](#media) |
| How does failover work? | [Worker and route inventory](#maintenance) · [usage budget](#budget) · [configuration reference](#reference) |
| How do I monitor and recover? | [Netdata and Cloudflare](#monitoring) · [deployment](#deployment) · [recovery](#recovery) · [open work](#open) |

<a id="ownership"></a>

## Evidence and ownership

This revision compares the Mac checkout at `f8fa5e3` on `main` with the handoff, the operator's Caddyfile, terminal results, Cloudflare screenshots and reported tests. A Git commit alone cannot reconstruct production. The deployed Git revision, dashboard settings and live files were not independently queried during this edit. Recheck mutable values before recovery.

| Change | Evidence at handoff | What the next maintainer must preserve |
|---|---|---|
| barronGPT formatting | Committed KaTeX integration, whitespace fix and four regression tests | Install from the lockfile. Keep code and math separate. The old one-off installer is obsolete. |
| Namecheap → Cloudflare DNS | Operator reported activation and proxied site tests | Namecheap remains registrar. Keep a DNS export, independent SSH access and working outbound email. |
| Deployment host | Mac working copy of [deploy.sh](deploy.sh) uses `barron@ssh.barron47.com`. The reviewed commit still uses the apex. | Check the diff and include the hostname change deliberately. An older clone may be unable to deploy after proxying. |
| Media split | Caddy reload, TLS issuance, 404 at root, direct 200 and 206, then operator-confirmed redirect and playback | Keep the video host DNS-only and test ranges after any proxy change. |
| Maintenance | Worker preview, nine dashboard routes, manual switch and simulated 502 test reported successful | Store the deployed version and bindings separately. A forced 502 validates one failure path. A complete ISP outage was not demonstrated. |
| Monitoring | Operator reached Netdata over SSH | Check bind address and history retention. External alerting and router monitoring remain unverified. |

The authoritative places to change behavior are the Git repository for application code, systemd and `/etc/barron47.env` for the process, `/etc/caddy/Caddyfile` for origin routing, Cloudflare for public DNS, proxy settings and the maintenance Worker, and Namecheap for delegation. Dynamic content lives outside the checkout. [ARCHITECTURE.txt](ARCHITECTURE.txt) is a historical handoff. Prefer this document when they disagree, then verify against running state.

<a id="traffic"></a>

## Request paths at a glance

~~~mermaid
flowchart TD
    User[Visitor] --> Edge[Cloudflare proxy]
    Edge -->|Matched route| W[Maintenance Worker]
    W -->|Offline HTML| Offline[503 page at edge]
    W -->|Forward| C[Caddy on Ubuntu]
    Edge -->|Excluded paths| C
    User -->|Direct media HTTPS| C
    C -->|Loopback port 3000| Node[Vinext and Vite middleware]
    Node --> Disk[JSON and files]
    Node --> AI[Local Ollama]
    Node --> External[Resend]
    Mac[Operator Mac] -->|Direct SSH| Host[Ubuntu]
    Host -->|Loopback port 19999| ND[Netdata]
~~~

| Request | What happens | Failure boundary |
|---|---|---|
| Browser opens `https://barron47.com/?app=reader` | Worker checks for an HTML GET, then fetches the origin. Caddy proxies to Node. React opens the requested window after hydration. | A qualifying origin failure can show the offline page. A successful HTML response followed by failing JavaScript or APIs can still leave an unusable app. |
| Portal opens another window | React changes local state and replaces the URL. Chunks and API calls can follow. | No new document request is required. The Worker cannot replace a tab already running in the browser. |
| Chat, account, Canvas or AI call at `barron47.com/api/*` | Cloudflare proxy → Caddy → Node, with no maintenance Worker invocation on this route. | An API can fail while HTML remains healthy. Authorization and validation still run at the origin. |
| Play a movie | The apex media path returns a temporary redirect. The browser requests bytes from the DNS-only media host. | Media shares CPU, disk and residential upload with everything else. A cached portal is no substitute for that stream. |
| Docs home | Worker → Caddy internal rewrite to `/docs` → Node → browser fetches published docs. | The docs host has its own Worker route. Its API requests still match that route. |
| Operator deployment | Mac pushes to GitHub, connects to the direct SSH hostname, pulls and builds on Ubuntu. | Cloudflare's web proxy and offline page cannot restore SSH or a lost WAN link. |

**Operational rule.** Keep an existing SSH session open during DNS, firewall or proxy changes. Establish a second successful login and verify the server identity before closing the first. Do not publish passwords, cookies, verification links, session keys, API tokens, private conversations or a residential IP in this file.

<a id="stack"></a>

## 1. Stack & Runtime Overview

| Layer | Technology | Notes |
|---|---|---|
| Framework | `vinext` (`0.0.50`) on Vite `8.0.13` + React `19.2.6` + Next.js `16.2.6` App Router conventions | Runs as a single Node HTTP server (`>=22.13.0`) on port `3000`. |
| API Layer | Modular Node middleware in [`server/local-api.ts`](server/local-api.ts), mounted from [`vite.config.ts`](vite.config.ts) | Most runtime API endpoints live in `server/local-api.ts`. Always check it first when adding/modifying API routes. |
| Edge and reverse proxy | Cloudflare and Caddy | Selected hosts use Cloudflare. Caddy terminates origin TLS on Ubuntu. See [routing](#caddy) before editing the repository sample. |
| Persistence | Flat JSON files in `${DATA_DIR}` | Production: `/srv/barron47/data`. Local dev: `./data`. No external database required at runtime. |
| Media & Uploads | `${MEDIA_DIR}` / `${UPLOADS_DIR}` | Production: `/srv/barron47/media` and `/srv/barron47/uploads`. |
| Email | Resend HTTPS API ([`app/lib/email.ts`](app/lib/email.ts)) | Uses `fetch("https://api.resend.com/emails")`. No SMTP library. |
| Local AI | Ollama (`smollm2:360m`, CPU-only) | Bound locally to `http://127.0.0.1:11434`. Powers **barronGPT**. |
| Styling | Plain CSS per app + global Tailwind v4 import | Shared loader styles live in [`app/globals.css`](app/globals.css). |

<a id="repo"></a>

## 2. Repository Structure

```text
barron47/
├── app/
│   ├── layout.tsx                  # Root metadata, OG/Twitter image (?v=2), touch icon, themeColor (#000000)
│   ├── globals.css                 # Base resets + shared .app-loading full-screen/in-app loader styles
│   ├── portal.css                  # Home portal chrome, header/footer, window manager, chat/DMs, mobile layout
│   ├── page.tsx                    # Renders <PortalWorkspace />
│   ├── deep-link.ts                # URL query/alias parsing & deep-link builder (DeepLinkAppId)
│   ├── workspace/
│   │   └── apps.ts                 # Canonical app registry (apps, ids, AppMeta, devOnly?, isDevOnlyApp)
│   ├── components/
│   │   ├── PortalWorkspace.tsx     # Main desktop shell, header, footer, floating window manager, profile popout, promo & feedback modals
│   │   ├── PortalBrand.tsx         # Top-left white wordmark logo
│   │   ├── PortalIntro.tsx         # Full-screen intro animation (1.5s once per session; replayable)
│   │   ├── AppLoadingBar.tsx       # Clean B-mark + sweeping maroon progress bar (no extra status text)
│   │   ├── EarthGlobe.tsx          # Background MapLibre GL 3D globe (Lincoln, NE + live news cards & SVG leader lines)
│   │   ├── ChristmasSnow.tsx       # Snowfall canvas + accumulating snow drift & pixel-art snowman
│   │   ├── Showcard.tsx            # Admin-configurable promotional slideshow toast card
│   │   ├── RoleBadge.tsx           # Custom colored user role badge renderer
│   │   └── SiteChat.tsx            # "barron47 chat" window (public Chat tab + private Messages/DM tab + unread badge)
│   ├── lib/
│   │   ├── user-auth.ts            # UserRecord type, scrypt hashing, HMAC session tokens, rate limits, touchUserLastSeen()
│   │   ├── user-auth-http.ts       # Auth HTTP handlers, sanitizeUser(), public profile, admin user CRUD, View As
│   │   ├── admin-auth.ts           # Same-origin checks, client IP extraction, cookie parsing, admin role auth
│   │   ├── admin-http.ts           # Admin API authorization helpers
│   │   ├── json-store.ts           # Atomic JSON writes (writeJsonAtomic), statJsonFile, readJsonSafe
│   │   ├── barrongpt.ts            # Ollama config persistence (${DATA_DIR}/barrongpt-config.json) + chat call + availability check
│   │   ├── canvas-store.ts         # Bounded 6000x4000 vector strokes (${DATA_DIR}/canvas.json) with mtime caching
│   │   ├── canvas-backup.ts        # Canvas backup snapshot writer
│   │   ├── chat-backup.ts          # Non-overlapping auto/manual chat backup writer
│   │   ├── content-index.ts        # Intercept articles/whitepapers/docs schema & starter items
│   │   ├── docs-store.ts           # Live-editable Markdown docs (${DATA_DIR}/docs.json)
│   │   ├── desktop-icons-store.ts  # Desktop icon tile persistence (+ desktop-icons-shared.ts defaults)
│   │   ├── showcard-store.ts       # Promotional Showcard slideshow persistence
│   │   ├── roles-store.ts          # Custom role badges (${DATA_DIR}/roles.json)
│   │   ├── iptv.ts & iptv-hub.ts   # Univision/IPTV M3U parser, ranking, config & opaque-token HLS proxy
│   │   ├── tv-access.ts            # 6-word passphrase TV access verification
│   │   ├── highcard-store.ts       # HIGHCARD per-user progress persistence
│   │   ├── highcard-leaderboard.ts # HIGHCARD Top 100 leaderboard
│   │   ├── health.ts               # Server health & recent HTTP 5xx tracking for Admin Health tab
│   │   ├── upload-store.ts         # Chunked >25 MB upload assembler (+ upload-chunks.ts)
│   │   ├── email.ts                # Resend email helpers (verification, feature requests/contact, DM notifications)
│   │   ├── flags.ts                # 255 pixel-art country flag validation & lookup
│   │   ├── messages-store.ts       # Direct messages (${DATA_DIR}/messages.json) with 3-day auto-expiration
│   │   ├── profanity.ts            # Word-boundary asterisk profanity filter (censorProfanity)
│   │   ├── tetris-leaderboard.ts   # Persistent Top 100 Tetris scores (1 best per user)
│   │   ├── typesite-leaderboard.ts # Persistent Top 100 TypeSite scores (1 best per user, >=75% acc)
│   │   ├── wordle.ts               # Daily Wordle puzzle logic
│   │   ├── spelling-bee.ts         # Spelling Bee rules (+ spelling-bee-server.ts & data bank)
│   │   ├── crossword.ts            # Daily Crossword puzzle logic
│   │   ├── word-dictionary.ts      # Server-side English word list validator
│   │   └── url-safety.ts           # URL validation for extracted articles & external links
│   ├── barrongpt/                  # barronGPT app (ChatGPT-styled dark UI, MarkdownMessage.tsx with code + KaTeX, T1-locked)
│   ├── canvas/                     # Shared live vector-stroke drawing canvas (T1+ to draw, guests can view)
│   ├── dm/ & cs2/                  # Constant Strike 2 (3D Three.js FPS deathmatch, bots, lobby store, Switchyard/Assault)
│   ├── docs/                       # docs.barron47.com viewer (black/white editorial design, plain <a> links for Caddy rewrites)
│   ├── highcard/                   # HIGHCARD deckbuilder roguelike (pure engine/ + UI, audio, tutorial, pixel sprites)
│   ├── intercept/ & reader/        # The Cartesian Intercept (Front Page, White Papers, Documents + Wordle, Spelling Bee, Crossword)
│   ├── iptv/                       # Univision live IPTV player with quick picks & EPG
│   ├── shelf/                      # Media/movie player reading from MEDIA_DIR + SRT/ASS/SSA/WebVTT subtitles
│   ├── tetris/                     # Tetris app + localStorage pending-score preservation for guests
│   ├── typesite/                   # TypeSite typing test + localStorage pending-score preservation for guests
│   ├── vig/                        # VIG peer-to-peer betting UI (devOnly, client-side state only)
│   ├── u/[username]/               # Public profile page + embeddable ProfileView (movable popout window inside portal)
│   ├── account/                    # Account management page (tier, email verification, avatar, flag, bio, Preview Profile)
│   ├── login/ & signup/            # Auth pages (cool neutral #e8e8ec / #f8f8fa palette; privacy footer link)
│   └── admin/                      # Admin Console (black/white/maroon theme, strictly role === "admin")
├── public/
│   ├── og-image.png                # 1200x630 clean white B mark on #000000
│   ├── apple-touch-icon.png        # 180x180 clean white B mark on #000000
│   ├── docslogos/                  # Optimized PNG wordmarks & B marks (white & black)
│   ├── vig/                        # VIG SVG/PNG brand assets copied from vig-brand-kit/
│   └── flags/                      # 255 pixel-art 15x10 PNG flags
├── server/
│   └── local-api.ts                # Modular runtime API middleware router mounted by vite.config.ts
├── vig-brand-kit/                  # Source VIG brand guide HTML + SVG/PNG exports
├── Caddyfile                       # Example only. Use live host configuration for comparison
├── deploy.sh                       # Local checks -> git push -> SSH pull/build -> restart -> curl verify
└── vite.config.ts                  # Vite/vinext/Cloudflare plugin config (mounts server/local-api.ts)
```

<a id="behavior"></a>

### How the code fits together

1. [app/layout.tsx](app/layout.tsx) supplies global CSS, metadata and viewport. [app/page.tsx](app/page.tsx) and each dedicated application page import the portal stylesheet and render [PortalWorkspace](app/components/PortalWorkspace.tsx). Dedicated routes pass `initialApp`.
2. [apps.ts](app/workspace/apps.ts) defines IDs, names, paths and sections. [deep-link.ts](app/deep-link.ts) has its own ID union and aliases. A valid query selection can override the dedicated route. The focused window's selection updates the address through `history.replaceState`. Replacing focus does not create a browser history entry per click.
3. `AppBody` dispatches lazy client components. Array order controls stacking. Opening an existing ID restores it. Minimizing skips rendering and unmounts its body, so volatile playback, editors and timers may reset. Closing also discards initial links and selections. Store durable state explicitly. [window-state.ts](app/window-state.ts) has separately tested utilities. The active shell maintains its own window state.
4. [vite.config.ts](vite.config.ts) installs `handleLocalContentRequest` through both `configureServer` and `configurePreviewServer` before framework routing. On no match it calls `next()`. Check this handler before editing lookalike `app/api` routes.
5. [worker/index.ts](worker/index.ts), Cloudflare Vite integration, D1/R2 bindings, Drizzle and `db/` come from the build and hosting scaffold. The edge maintenance script is a separate dashboard deployment. A local build neither publishes that script nor migrates production into D1 or R2.

| Portal route · ID | Data path and state to preserve |
|---|---|
| `/intercept` · `reader` | [Reader](app/reader/ReaderApp.tsx) reads the shared public content index. [Content schema](app/lib/content-index.ts) covers seeded material, rich article blocks, extracted HTML and document metadata. Preserve `item` in links. Admin editing is in [ArticleEditor](app/admin/ArticleEditor.tsx). |
| `/shelf` · `shelf` | [Shelf](app/shelf/ShelfApp.tsx) combines [catalog metadata](app/shelf/catalog.ts), the shared index and the server file list. Playback progress is browser-local. Preserve `movie`, `play` and `t`. Time parsing supports seconds, colon notation and unit strings. |
| `/canvas` · `canvas` | [Canvas](app/canvas/CanvasApp.tsx) retrieves sequenced strokes, reacts to resets and can fetch a full snapshot. [Store](app/lib/canvas-store.ts) bounds coordinates, validates brushes, samples long paths using a 600-point target and keeps 5,000 strokes. A delta response still loads the JSON file. |
| `/tetris` · `tetris` | [Game](app/tetris/TetrisApp.tsx) opens paused. [Engine](app/tetris/engine.ts) runs locally. Server scores feed public profiles. Local high score and pending account submission have separate lifecycles. |
| `/typesite` · `typesite` | [Typing test](app/typesite/TypesiteApp.tsx) uses local word generation and server ranking. Edit `app/typesite/` for the portal. The top-level `typesite` Git link is a separate working tree. |
| `/barrongpt` · `barrongpt` | [Chat UI](app/barrongpt/BarronGptApp.tsx) retrieves availability and session independently. Conversation history is local to the browser. Admin model configuration is server-side. |
| `/highcard` · `highcard` | [Game](app/highcard/HighcardApp.tsx) runs a pure deckbuilder engine under `app/highcard/engine/` (zero React/DOM imports, directly testable in Node). Progress & Top 100 leaderboard sync to server for signed-in users. |
| `/dm` · `dust2dm` | [3D FPS](app/dm/DmApp.tsx) renders a Three.js deathmatch on Switchyard/Assault with bots, weapons, sound bank and multiplayer lobby sync (`/api/dm/lobby/*`). Also aliased from `/cs2`. |
| `/iptv` · `iptv` | [Live TV](app/iptv/IptvApp.tsx) plays HLS streams proxied through `app/lib/iptv-hub.ts` with opaque segment tokens, EPG, quick-pick bar and passphrase/account access. |
| `/vig` · `vig` *(devOnly)* | [Peer-to-peer betting UI](app/vig/VigApp.tsx) built from `vig-brand-kit/` assets (copied to `public/vig/`). Pure client-side demo state with mutual winner confirmation; no backend persistence yet. |

The admin content registry `APP_REGISTRY` describes content destinations including planned categories. It is separate from the launcher. Adding a utility does not automatically make it an upload destination. Profiles, account screens, login, signup, docs and the admin console have standalone routes. Public chat, private messages, contact, promotional dialogs and profile popouts belong to the shell.

### barronGPT rendering and inference

- A signed-in client posts JSON to `/api/barrongpt`. The handler caps the body at 24 KiB and trims the prompt to 600 characters. [Model adapter](app/lib/barrongpt.ts) selects recent valid user and assistant history, at most six entries of 400 characters each, then adds the current prompt and configured system message.
- The default CPU model is `smollm2:360m`. Defaults are temperature 1.15, top-p 0.92 and 90 generated tokens. Inspect admin settings for live overrides. The availability check uses `/api/tags` with a three-second timeout. Inference posts to Ollama `/api/chat` with `stream: false` and a 20-second abort. A responsive model listing does not prove a generation will finish in time.
- The UI receives a complete reply. Every 45 ms it reveals a longer prefix via `splitReply`, retaining spaces, tabs and newlines. Earlier splitting on whitespace and rejoining with spaces collapsed code fences, Python indentation and multiline formulas before rendering. Historical messages already flattened cannot recover lost whitespace.
- [MarkdownMessage](app/barrongpt/MarkdownMessage.tsx) separates backtick and tilde fences from inline code and math, accepts language metadata and tolerates unfinished blocks. Each paragraph iteration consumes a line even if the current prefix is malformed. Copy uses the original code text. The stylesheet allows wide code or equations to scroll within the window.
- KaTeX 0.16.22 and its CSS are bundled. Both dollar and backslash delimiters support inline and display formulas. Only KaTeX output goes into the formula HTML sink, with `trust: false`, `maxExpand: 500` and `maxSize: 20`. Parsing errors fall back to React text. Keep arbitrary reply HTML out of this sink. [Regression tests](tests/barrongpt-format.test.mjs) exercise incomplete prefixes, code, math, HTML escaping and currency.
- Local history is a convenience, not confidential storage on a shared computer. It does not sync devices. The 24-hour cleanup is application logic. Existing requests and local data can survive maintenance mode. No server-side conversation archive is documented.

<a id="site-guide"></a>

## 2b. How the Site Operates & Is Laid Out (Zero-Code Guide)

This section explains **barron47.com** purely from a visitor's and developer's perspective—no code access required.

### Visual Concept & First Visit

barron47.com is styled like a **retro-modern web desktop** wrapped in jet-black (`#000000`) and maroon (`#6d1a2c`) chrome, with neutral gray/white interior pages and a custom visual identity inside each app.

When a visitor opens the homepage for the first time in a browser tab:
1. A brief full-screen **intro animation (`PortalIntro`)** shows the white `barron47` wordmark and a sweeping maroon progress bar (`1.5s`, once per session; replays on `barron47:replay-intro`).
2. The page waits until the session check and initial images finish loading (capped at `1.2s`) before fading in the interactive desktop.

### Desktop Chrome & Always-On Elements

| Region | What the visitor sees & can do |
|---|---|
| **Top Header Bar** | Fixed black bar with a maroon bottom accent. **Left:** `barron47` white wordmark (clicking closes all open windows), a clipped Terry Davis GIF beside it, and the animated **Codebase LOC Ticker** (counts up total codebase lines and handwritten lines with the quote *"You should be linemaxxing at all times" — Dr. Christopher Bourke*; collapsible on mobile). **Right:** `SNOW: ON / OFF` toggle button, account status (`SIGN IN` / `CREATE ACCOUNT` for guests; avatar, country flag, colored username, and optional custom role badge for signed-in users), plus `DEV` and `ADMIN` pills when applicable. |
| **Left Sidebar Rail** | Lists two sections: **`* Applications *`** (`Home` + every launcher app, showing a colored status dot when an app window is open or dimmed when minimized, and a `DEV` tag for dev-only apps visible only to admins in Development Mode) and **`* System *`** (`Account`, `Admin Panel` for admins, or `Sign In` / `Create Account`, plus external link to **Docs** at `docs.barron47.com`). |
| **Desktop Canvas & Featured Icons** | Behind open windows sit large clickable **featured desktop icon tiles** (configured in Admin → Desktop Icons). By default: **HIGHCARD**, **Constant Strike 2**, and **Univision**, each with its own branded logo, background color, border, and action button (`Play Now`, `Watch Live`). |
| **Showcard Toast** | An admin-configured promotional card positioned on the desktop that auto-advances every `5.5s` (pauses on hover) with previous/next arrows, dot indicators, optional logo/badge, and a CTA button that opens a portal app directly. |
| **Bottom Footer Bar** | **Left:** `barron47.com`, **Feature Request**, and **Bug Report** buttons (open compact modal forms for signed-in users). **Right:** **Minimize resources** / **Restore desktop** toggle (hides globe, snow, GIF, intro, and showcards for low-end devices; saved in `localStorage`) and **`made by barron`** link pointing to `/u/barron`. |
| **Local Dev Bar** | Visible only in local dev / authorized view-as mode (`Alt+D` to hide/show). A draggable floating strip to quickly switch between `Guest`, `T1`, `T2`, and `Admin`, plus replay the intro animation. |

### Background 3D Earth Globe

Whenever the full desktop is active (not in `Minimize resources` mode), the background canvas renders an **interactive 3D Earth globe** (`MapLibre GL`) centered on **Lincoln, Nebraska**:
- Visitors can drag to rotate and zoom around the planet.
- The globe pulls live **Lincoln local news** (`/api/lincoln-news`) and **global news stories** (`/api/globe-news`) pinned to geographic coordinates.
- As the globe turns, **SVG leader lines** connect visible points on the Earth's surface to floating news story cards on the screen.
- Cards fade smoothly as points rotate past the horizon, avoid colliding with the header, left rail, chat window, showcard, and footer, and show up to **3 cards on desktop** (**1 on mobile**). Clicking or pinning a point holds that story card open briefly (`9s`).

### Seasonal Snowfall & Pixel Snowman

When `SNOW: ON` (default when desktop effects are enabled, or controlled via `?snow=gentle|blizzard|off`):
- Animated snowflakes drift across the desktop and accumulate at the bottom into a **4px block snow drift** alongside a **pixel-art snowman**.
- Admins with Development Mode enabled can preview the maximum snow accumulation state.
- Users can toggle it off anytime from the top header bar.

### Public Chat & Private Direct Messages (`barron47 chat`)

A persistent floating **chat window** sits in the bottom-right corner of the desktop. It can be **minimized**, **restored**, and **resized** by dragging its edge, and has two tabs:
- **Chat (public):** Open for everyone to read; signed-in **T1+** accounts can post. Displays each sender's avatar, pixel-art country flag, colored username (clickable to open their profile popout), optional custom role badge, timestamp, and profanity-filtered message text. Tracks an unread badge when minimized or viewing DMs. Capped at the latest 200 active messages; older messages are auto-archived to chat backups.
- **Messages (private DMs):** Requires a signed-in **T1+** account. Lets users search for other site accounts, browse existing conversations with unread counts, and send/receive private threads with read receipts. Messages expire on read after **3 days**. Incoming DMs to an admin trigger a Resend email notification.

### Window Manager, Profiles & Mobile Mode

- **Desktop windows:** Clicking an app in the rail, a desktop icon, or a Showcard CTA opens it as a floating window. Windows can be **dragged** by the title bar, **resized** from the corner, **snapped left/right** to half-screen (with a translucent snap preview and restore bounds), **minimized**, **maximized** (also via double-clicking the title bar), and **closed**.
- **Stacking & persistence:** Clicking a window brings it to the front. Layout order, positions, sizes, and minimized/maximized states persist in browser `localStorage` (`barron47-workspace-v1`). The focused window syncs its selection into the URL bar (`?app=...&movie=...&item=...`) without spamming browser history.
- **Profile popouts (`/u/<username>`):** Clicking any user link anywhere inside the portal opens their public profile (avatar, flag, bio, role badge, join date, last seen, Tetris/TypeSite/HIGHCARD bests) inside a **movable, minimizable floating window** so the desktop stays usable behind it.
- **Mobile (`<= 780px`):** Open windows automatically go **full-screen (`100dvh`)**, the header stays single-row (`CREATE ACCOUNT` shortens to `SIGN UP`), chat inputs use `16px` text to prevent iOS auto-zoom, and safe-area insets are respected.

### Complete Application Directory

| App | Route / Alias | Access | What it is & how it works |
|---|---|---|---|
| **The Cartesian Intercept** | `/intercept` · `?app=reader`, `tci` | Public read | Publication reader featuring **Front Page** articles, **White Papers**, and **Documents**, plus three built-in daily puzzle games: **Wordle**, **Spelling Bee** (365-day curated puzzle bank + dictionary check), and **Crossword**. |
| **Shelf** | `/shelf` · `?app=shelf`, `shf` | Public watch | Movie and video library streaming from `MEDIA_DIR` (via DNS-only `media.barron47.com` in production for byte-range seeking). Includes custom video player, browser-local resume progress, deep-linked timestamps (`?movie=&play=1&t=`), and multilingual **SRT / ASS / SSA / WebVTT** subtitle support. |
| **Tetris** | `/tetris` · `?app=tetris`, `tet` | Public play (T1+ saves) | Classic guideline Tetris (starts paused): 7-bag randomizer, SRS wall kicks, hold slot, hard drop, T-Spin Double scoring, and progressive gravity. Guests keep their pending score in `localStorage` until signing in; Top 100 leaderboard keeps 1 best per user. |
| **HIGHCARD** | `/highcard` · `?app=highcard`, `hc`, `balatro` | Public play (T1+ syncs) | Balatro-inspired roguelike poker deckbuilder built around a pure TypeScript engine: ante blind progression, boss blinds, jokers, editions/seals, spectral & planet cards, booster packs, battles, collection viewer, interactive tutorial, pixel art sprites, and synthesized audio. Syncs run progress and Top 100 leaderboard for signed-in users. |
| **TypeSite** | `/typesite` · `?app=typesite`, `type` | Public play (T1+ saves) | Minimalist typing speed & accuracy test with non-repeating word streams. Guests keep pending scores locally until signing in; Top 100 leaderboard requires `>= 75%` accuracy (1 best per user). |
| **Canvas** | `/canvas` · `?app=canvas`, `draw` | Public view / T1+ draw | Shared live `6000×4000` vector-stroke whiteboard. Uses cover-fit zoom so there are never dead margins, polls sequenced deltas (`?since=seq`), supports undo of own strokes, and provides admin-only clear + backup management. |
| **barronGPT** | `/barrongpt` · `?app=barrongpt`, `bgpt` | T1+ only | Dark ChatGPT-styled UI backed by local CPU-only Ollama (`smollm2:360m` default). Reveals replies smoothly while preserving exact whitespace, renders Markdown, copyable code fences, and KaTeX math. Keeps per-user 24-hour chat history in `localStorage`. |
| **Constant Strike 2** | `/dm` · `?app=dust2dm`, `cs2`, `dm` | Public play | 3D Three.js first-person deathmatch shooter (Switchyard / Assault arena) with bots, rotating relay & raised-deck objectives, weapon viewmodels, holographic sights, operator models, synthesized sound bank, and live multiplayer lobby sync (`/api/dm/lobby/*`). |
| **Univision** | `/iptv` · `?app=iptv`, `tv`, `univision` | Account / passphrase gated | Live IPTV streaming app with a channel browser, favorites, US sports/broadcast ranking, quick-pick channel bar, EPG program info, and an opaque-token HLS proxy hub (`app/lib/iptv-hub.ts`) that hides upstream stream URLs. Managed from Admin → Univision. |
| **VIG** *(devOnly)* | `/vig` · `?app=vig`, `book`, `bets`, `props` | Admin Dev Mode (launcher) | Minimal peer-to-peer betting UI using the `vig-brand-kit/` identity (ink `#101214`, slate `#282c30`, line lime `#c1fa42`, custom dark scrollbar). Users view **Active**, **Open**, and **Settled** bets, post direct or open challenges, and settle head-to-head bets via mutual winner confirmation (`Confirm` / `Dispute`). Currently **UI-only** (no backend/escrow yet). |

### Standalone Pages (Outside Floating Windows)

- **`/login` & `/signup`:** Clean neutral-gray authentication screens for username/password (`T1`) or email-backed (`T2`) accounts.
- **`/account`:** Profile editor (avatar, bio, pixel flag, username color), T2 email verification/upgrade, and profile preview.
- **`/u/<username>`:** Full standalone public profile page (also opened as a floating popout when clicked inside the portal).
- **`/docs` (`docs.barron47.com`) & `/docs/privacy`:** Black-and-white editorial documentation site using plain `<a>` links so Caddy subdomain rewrites work reliably.
- **`/admin`:** Admin Console (`role === "admin"` only) with tabs/editors for **Articles & Content Index** (`ArticleEditor`), **Docs**, **Subtitles** (`SubtitleEditor`), **Users**, **Custom Roles** (`RolesEditor`), **Showcards** (`ShowcardEditor`), **Desktop Icons** (`DesktopIconsEditor`), **Leaderboards** (Tetris, TypeSite, HIGHCARD), **Chat Backups**, **Canvas Backups**, **barronGPT Settings**, **Univision / IPTV** (`UnivisionEditor`), **Health Dashboard** (`HealthDashboard`), and **View As / Development Mode**.

<a id="access"></a>

## 3. Account hierarchy and access control

The site uses **two account tiers** (`t1` / `t2`) plus an orthogonal **admin role** (`user` / `admin`):

| Level | How Created | Email Stored? | Key Permissions |
|---|---|---|---|
| **Guest** (signed out) | — | No | View home portal, read Intercept/Docs, view Shelf, view Canvas (cannot draw), play **Tetris** & **TypeSite** (runs saved in `localStorage` until account created), read public `barron47 chat`, view public profiles. |
| **T1 Account** (`tier: "t1"`) | `/signup` (username + password, no email) | No | Everything Guest can do **plus**: post in `barron47 chat`, send/receive DMs, draw on **Canvas**, submit **Get in Touch** form, use **barronGPT**, auto-save **Tetris** & **TypeSite** leaderboard scores, customize avatar/flag/bio/color, per-user browser-local 24h barronGPT chat history. |
| **T2 Account** (`tier: "t2"`) | `/signup` with email, or upgrade on `/account` | Yes (`emailVerified: boolean`) | Everything T1 can do **plus**: eligible for email verification and future email notifications/announcements (only verified T2 accounts should receive outbound broadcasts). |
| **Admin** (`role: "admin"`) | Manually set `role: "admin"` in `${DATA_DIR}/users.json` | Optional | Everything T1/T2 can do **plus**: access `/admin` console, manage content/articles/docs/users/leaderboards/chat backups, clear Canvas (typed `"CLEAR"` confirmation), toggle **View As T1/T2** preview cookie, toggle **Development Mode** (`barron47_dev_mode=1` cookie), configure **barronGPT** (Ollama model, system prompt, temperature, top-p, max tokens, on/off). Receives email notifications on incoming DMs. |

### Security & Auth Rules

- Passwords hashed with Node `crypto.scryptSync` and verified via `timingSafeEqual`.
- Session cookie: `barron47_session` (HMAC-SHA256 signed with `SESSION_SECRET`, `HttpOnly`, `SameSite=Lax`, 7-day TTL, `Secure` in production/HTTPS).
- Enforce role checks server-side even if the admin controls are hidden. See the compatibility exceptions below.
- **Public profile API** (`GET /api/users/:username`) and **user search** (`GET /api/users/search`) **never** expose `email`, `passwordHash`, or `tier`.
- **Last Online tracking:** `touchUserLastSeen()` in [`user-auth.ts`](app/lib/user-auth.ts) updates `lastSeenAt` on login and throttled session checks (at most once every 5 minutes per user to minimize disk writes).

### Auth & Session Flow Details

- **Sign-up (`POST /api/auth/register`):** Validates username (`3–24` chars, `[a-zA-Z0-9._-]`) and password (`>=8` chars). Choosing T2 with an email creates a `t2` account (`emailVerified: false`) and triggers a best-effort Resend verification email containing an HMAC-signed 24h token (`GET /api/auth/verify-email?token=...`). Default registration creates a `t1` account.
- **Sign-in (`POST /api/auth/login`):** Accepts username **or** email, verifies password via `scryptSync` + `timingSafeEqual`, updates `lastSeenAt`, issues `barron47_session` cookie (HMAC-SHA256, `HttpOnly`, `SameSite=Lax`, 7-day TTL, `Secure` on HTTPS/prod).
- **View As T1/T2** uses `POST /api/admin/view-as` with the admin mutation guard. See the matrix below.
- **Guest score preservation (Tetris & TypeSite):** Guests can play immediately; qualifying runs save to `localStorage` (`barron47-tetris-pending-score-v1` / `barron47-typesite-pending-score-v1`) and auto-submit to the leaderboard upon returning signed in.

<a id="trust"></a>

### Enforcement and trust boundaries

| Control | Implementation | Limit or operator action |
|---|---|---|
| User session | [user-auth.ts](app/lib/user-auth.ts) signs a base64url payload. [user-auth-http.ts](app/lib/user-auth-http.ts) normally reloads the record for session output. | The signature detects changes. Cookie contents are readable by the holder. A missing user record can fall back to signed claims, including preview sessions. Deleting a user does not guarantee all issued tokens stop working. |
| Role-only operations | [admin-http.ts](app/lib/admin-http.ts) checks the signed user token's admin role and origin for `authorizeAdminRole`. Includes user administration, development mode, leaderboard management, admin docs, model settings and clearing Canvas. | Existing token roles can differ from a newly edited user record. Test an actual protected API, not just a rendered shell. Consider revocation or live role lookups before relying on instant deprovisioning. |
| Admin mutations (retired legacy passcode) | `authorizeAdminMutation()` now delegates directly to `authorizeAdminRole()`, checking the live `users.json` record for non-preview accounts. `/api/admin/login` returns `410 Gone`; the legacy `barron47_admin_session` passcode path no longer grants admin access. | Demoting or deleting a real admin takes effect immediately. Only synthetic `preview-*` sessions trust signed claims. |
| Browser request origin | [admin-auth.ts](app/lib/admin-auth.ts) compares the Origin host, including port, to forwarded host or Host. Missing Origin passes the helper. Auth, messaging, drawing and other handlers use this check in addition to their own authorization. | Host comparison alone does not authenticate a caller. It does not compare schemes. Keep session and resource ownership checks on the server. Verification links and thread reads also change state. |
| Rate controls | Login tracks eight failures within 15 minutes per IP. Registration consults the shared limiter but does not record every signup attempt. Compatibility admin login has a separate five-failure window. Contact allows five submissions per 15 minutes. | Memory-local counters reset on restart and do not coordinate across processes. No universal per-user budget for Ollama, Canvas or Shelf has been demonstrated. |
| Client identity | Node header normalization passes `CF-Connecting-IP`, the first `X-Forwarded-For` value and socket address to IP extraction in that priority. Caddy's `X-Real-IP` directive alone does not establish client identity. | Only trust edge-supplied identity from a verified proxy path. A shared publicly reachable origin weakens IP-based controls. Check trusted proxy configuration before using IPs for enforcement or attribution. |
| Admin extraction | [url-safety.ts](app/lib/url-safety.ts) checks public URLs and resolved addresses, private/reserved ranges and redirects. Defaults include five redirects, eight seconds and 5 MiB. | Preserve validation at every redirect. Re-run [admin tests](tests/admin-security.test.mjs) after URL, DNS or proxy changes. |
| Uploads | Admin mutation guard, decoded `X-File-Name`, sanitized filename, MIME allowlist by extension, destination containment and a streamed write. Video targets media, other files target uploads. | An extension check does not inspect file contents. A reused filename may overwrite an existing asset. Read paths are public. Keep private material out of the served directories. |
| Ingress | Cloudflare proxy on web hosts, HTTPS to Caddy under Full (strict), Caddy security headers and the main site's 25 MB body limit. | DNS-only records expose the shared address. Proxy protections cover traffic sent through Cloudflare. No origin allowlist, private SSH overlay, custom WAF policy or dedicated origin authentication was verified. |

**Operator cautions**

- A session check can write `lastSeenAt`. A thread load marks messages read. A profile exposes selected public fields and leaderboard data. Do not apply shared caching to session, messaging, account or admin responses. Neither route exclusion nor a Worker pass-through is a cache rule.
- `View As` issues a synthetic user session in the current browser. Use a separate profile for testing. Clearing preview clears the user cookie, so expect to sign in again. Preview does not create an account, but other writes can still reach live services.
- The admin user manager's rename logic propagates to Tetris and public chat on a best-effort basis. Check other displays separately. Deletion filters the user list. It is not a cascading purge of historical scores, messages, backups or local storage.
- `scripts/create-user.mjs` is a privileged offline helper. Check its target directory and runtime user first. Its positional password argument can leak through history and process listings. Prefer a controlled provisioning workflow. Never grant an admin role simply to unlock a feature.
- A disabled or busy service can produce errors without a public outage. Preserve HTTP status distinctions. Public HTML at `/admin` may be a client-side access screen. An anonymous successful HTML response alone cannot prove API access.

<a id="environment"></a>

## 4. Environment Variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `NODE_ENV` | Prod | — | Set to `production` on server. Enables `Secure` cookies and disables ephemeral dev secrets. |
| `SESSION_SECRET` | Production user signing | Falls back to `ADMIN_SESSION_SECRET` if absent | User session and email tokens. Ephemeral fallback in development only. |
| `ADMIN_SESSION_SECRET` | Production compatibility login | No user-secret fallback for this path | Separate admin signing key. Both key paths check for at least 16 characters. |
| `DATA_DIR` | Prod | `./data` | Production: `/srv/barron47/data`. Stores all JSON state files. |
| `MEDIA_DIR` | Prod | — | Production: `/srv/barron47/media`. Shelf video/media files. |
| `UPLOADS_DIR` | Prod | — | Production: `/srv/barron47/uploads`. Admin uploaded files/PDFs. |
| `RESEND_API_KEY` | For email | — | Resend API key. If unset, emails silently fail while local persistence still works. |
| `EMAIL_FROM` | Optional | `barron47 <noreply@barron47.com>` | Sender address for outbound Resend emails. |
| `CONTACT_EMAIL` | Optional | `barron47@proton.me` | Recipient fallback for Get in Touch submissions and admin DM notifications. |
| `NEXT_PUBLIC_SITE_URL` | Optional | `https://barron47.com` | Base URL for metadata/OpenGraph links. |
| `ADMIN_PASSWORD_HASH` / `ADMIN_PASSWORD` | Retired legacy login | None | Legacy passcode login at `/api/admin/login` returns `410 Gone`. Kept only for backwards-compatible logout/config helpers. |
| `TRUST_CF_HEADERS` | Optional | Unset (`false`) | Set to `1` only when the origin firewall restricts ingress to Cloudflare IPs so `CF-Connecting-IP` cannot be spoofed. |
| `USERS_JSON` | Optional override | Unset | When set, reads prefer this JSON string even though saves still target the file. An invalid override can look like an empty database. |
| `CHAT_BACKUP_DIR` | Optional | `/var/lib/barron47/chat-backups` | Falls back to `~/barron47-chat-backups` for the service account if unwritable. |
| `DEPLOY_HOST` / `DEPLOY_DIR` | Mac release | `barron@ssh.barron47.com` / `/barron47` | SSH destination and working directory. |
| `SKIP_CHECKS` | Mac release | Unset | Setting to `1` bypasses local checks. |
| `MAINTENANCE_MODE` | Worker Production | `false` | Plain text. Configured at Cloudflare, outside Ubuntu. |

Use long independent production signing keys. Changing the effective user secret invalidates existing sessions and outstanding verification tokens. The user cookie omits Domain, so signing in at the apex does not automatically sign in to every subdomain. The metadata URL does not replace trustworthy protocol and host information for verification emails.

<a id="state"></a>

## 5. Persistent data and archive locations

| File | Managed By | Retention / Cap |
|---|---|---|
| `users.json` | `app/lib/user-auth.ts` | Permanent. Includes `id, tier, username, email?, passwordHash, role, createdAt, emailVerified?, avatarUrl?, color?, flag?, bio?, lastSeenAt?`. |
| `chat.json` | `server/local-api.ts` (`/api/chat`) | Active public chat (capped at 200 messages; expired messages auto-archived via `chat-backup.ts`). |
| `chat-backup-*.json` (separate archive directory) | `app/lib/chat-backup.ts` | Non-overlapping manual and auto chat archives. |
| `messages.json` | `app/lib/messages-store.ts` | Private DMs. **Filtered on read after 3 days** (`MAX_MESSAGE_AGE_MS`). Max 5000 messages. |
| `tetris-leaderboard.json` | `app/lib/tetris-leaderboard.ts` | Top 100, **1 highest score per user**. Survives restarts. |
| `typesite-leaderboard.json` | `app/lib/typesite-leaderboard.ts` | Top 100, **1 best run per user** (`>=75%` accuracy). Survives restarts. |
| `canvas.json` | `app/lib/canvas-store.ts` | Shared `6000×4000` vector strokes with sequence numbers for delta polling. |
| `docs.json` | `app/lib/docs-store.ts` | Live-editable Markdown docs served at `/docs` and `docs.barron47.com`. |
| `barrongpt-config.json` | `app/lib/barrongpt.ts` | Ollama URL, model, enabled flag, system prompt, temperature, topP, maxTokens. |
| `highcard-leaderboard.json` | `app/lib/highcard-leaderboard.ts` | Top 100 HIGHCARD runs (1 best per user). |
| `highcard-progress.json` | `app/lib/highcard-store.ts` | Per-user HIGHCARD collection/unlock progress. |
| `showcard.json` | `app/lib/showcard-store.ts` | Admin-configured desktop Showcard slideshow items. |
| `desktop-icons.json` | `app/lib/desktop-icons-store.ts` | Featured desktop icon tiles shown on the portal canvas. |
| `roles.json` | `app/lib/roles-store.ts` | Custom user role badges (label, colors) assigned from `/admin`. |
| `iptv-config.json` & `iptv-pinned.json` | `app/lib/iptv-hub.ts` | Univision/IPTV provider settings (credentials masked) and pinned quick-pick channels. |
| `feature-requests.json` | `server/local-api.ts` | Feature Request & Bug Report submissions (max 500). Local write attempted even without `RESEND_API_KEY`. |
| `content-index.json` | `server/local-api.ts` | Shared Intercept content index (articles, whitepapers, documents). |
| `whiteboard.json` | *(legacy)* | Previously observed on disk. Confirm no dependencies before archiving. |

Chat archiving is demand-driven. Messages older than 24 hours are candidates for non-overlapping backups. Archive failures can defer pruning. The 200-entry write cap can evict recent messages before expiration. Do not promise a complete archive. The DM reader filters old entries on load and attempts to save trimmed data. TTL does not imply immediate secure erasure or deletion of prior backups.

Live state is outside the checkout. Locally `data/chat.json`, `data/content-index.json` and `data/whiteboard.json` were tracked even though an ignore rule mentions chat. Inspect tracked changes before deployment. Keep recovery copies, credentials and private data outside served paths.

<a id="api"></a>

## 6. API catalog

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
| `/api/feature-request` | `POST` | T1+ | Get in Touch form. Uses session `username` as name; optional reply `email`. Persists + emails via Resend. |
| `/api/tetris/leaderboard` | `GET`, `POST` | Public GET / T1+ POST | Persistent Top 100 Tetris scores. |
| `/api/typesite/leaderboard` | `GET`, `POST` | Public GET / T1+ POST | Persistent Top 100 TypeSite runs (`>=75%` acc). |
| `/api/canvas` | `GET`, `POST`, `DELETE` | Public GET / T1+ POST / Admin DELETE | Delta stroke polling (`?since=seq`), draw stroke, admin clear. |
| `/api/canvas/:id` | `DELETE` | Owner / Admin | Undo own stroke or admin delete. |
| `/api/barrongpt` | `GET`, `POST` | Public GET / T1+ POST | Availability check (`{ available }`) and Ollama chat (`503` when disabled/offline). |
| `/api/docs`, `/api/docs/:slug` | `GET` | Public | Live docs content for `docs.barron47.com`. |
| `/api/admin/dev-mode` | `GET`, `POST` | Admin | Toggles `barron47_dev_mode=1` HttpOnly cookie. |
| `/api/admin/view-as` | POST | Admin mutation guard | Issues or clears a synthetic preview session. |
| `/api/admin/barrongpt` | `GET`, `PUT` | Admin | Reads/writes `barrongpt-config.json`. |
| `/api/admin/users`, `/api/admin/users/:id` | `GET`, `POST`, `PATCH`, `DELETE` | Admin | User list, create, rename (best-effort Tetris and public chat updates), delete. |
| `/api/admin/leaderboard`, `/api/admin/typesite-leaderboard` | `GET`, `DELETE` | Admin | Manage/delete/clear leaderboard entries. |
| `/api/admin/docs/:slug` | `PUT`, `DELETE` | Admin | Create, update, delete docs (privacy doc protected). |
| `/api/admin/index` and `/api/admin/index/:id` | GET / POST on collection, DELETE on item | Public GET, mutation guard for writes | Public index shared by Intercept and Shelf. Never store confidential drafts here. |
| `/api/admin/upload` and `/api/admin/extract` | POST | Admin mutation guard | Raw upload or public URL extraction. |
| `/api/auth/upgrade-t2`, `/api/auth/profile` | POST | User | Add email or edit profile. Check validation before persisting. |
| `/api/admin/session`, `/api/admin/login`, `/api/admin/logout` | GET status, POST login/logout | Compatibility session | Status distinguishes role from compatibility access. Do not log cookies or passcodes. |
| `/api/admin/chat` | GET, POST | Admin mutation guard | GET reports count and archive inventory. Only `action: "backup"` selects backup-only. Other parsed actions default to clear after backup. Never use an empty POST as a probe. |
| `/api/admin/docs` | GET | Admin role | Management list. The public reader has separate routes. |
| `/api/admin/uploads/:filename` | GET, HEAD | Public | Read an allowed upload. The admin prefix does not restrict downloads. |
| `/api/shelf/files` | GET | Public | Lists filenames, sizes and MIME types. The UI joins this list with the catalog. |
| `/api/shelf/media/:filename` | GET, HEAD | Public | Production main host redirects to DNS-only media. Single byte ranges supported. |
| `/api/highcard/leaderboard`, `/api/highcard/progress` | `GET`, `POST` | Public GET / T1+ POST | HIGHCARD Top 100 runs and per-user synced progress. |
| `/api/admin/highcard-leaderboard` | `GET`, `DELETE` | Admin | Manage/delete/clear HIGHCARD leaderboard entries. |
| `/api/crossword/today`, `/api/crossword/check` | `GET`, `POST` | Public | Daily Crossword puzzle and cell check. |
| `/api/wordle/today`, `/api/wordle/guess` | `GET`, `POST` | Public | Daily Wordle puzzle and guess evaluation. |
| `/api/spelling-bee/today`, `/api/spelling-bee/guess` | `GET`, `POST` | Public | Daily Spelling Bee puzzle and dictionary-backed word validation. |
| `/api/showcard`, `/api/admin/showcard` | `GET`, `PUT` | Public GET / Admin write | Desktop Showcard slideshow slides. |
| `/api/desktop-icons`, `/api/admin/desktop-icons` | `GET`, `PUT` | Public GET / Admin write | Featured desktop icon tiles. |
| `/api/admin/roles`, `/api/admin/roles/:id` | `GET`, `POST`, `PATCH`, `DELETE` | Admin | Custom role badge CRUD. |
| `/api/admin/canvas-backups` | `GET`, `POST` | Admin | Manage Canvas backup snapshots. |
| `/api/admin/health` | `GET` | Admin | Server health metrics, disk usage, Ollama status, recent 5xx log. |
| `/api/dev/view-as` | `POST` | Local dev only | Switch local dev preview role (`guest` / `t1` / `t2` / `admin`). |
| `/api/lincoln-news`, `/api/globe-news` | `GET` | Public | Live local and global news feeds for the background 3D Earth Globe. |
| `/api/dm/lobby/*` | `GET`, `POST` | Public / Lobby | Constant Strike 2 multiplayer lobby `status`, `join`, `sync`, `event`, `leave`. |
| `/api/iptv/*`, `/api/admin/iptv/*` | `GET`, `POST`, `DELETE` | Account/TV / Admin | Univision/IPTV catalog, state, quick picks, tuning, opaque HLS proxy (`hub/manifest.m3u8`, `hub/seg`), and admin EPG/config. |

The default buffered JSON reader in `server/local-api.ts` caps requests at 10 MiB. Selected smaller limits include 16 KiB for sending DMs and score submissions, 24 KiB for inference, 32 KiB for Get in Touch, 64 KiB for extraction, 128 KiB for Canvas strokes and 512 KiB for admin documentation. Raw upload streaming uses a different path. The smallest applicable limit wins.

To trace a failed request, capture the method, hostname, path without sensitive query values, response status, timestamp and Cloudflare Ray ID if present. Match hostname and edge route first, then Caddy handler, middleware branch and backing store. Avoid copying full access logs into tickets. They can include user identifiers, query tokens and other private information.

<a id="ui"></a>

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
  - Render Markdown, copyable code and KaTeX through [MarkdownMessage](app/barrongpt/MarkdownMessage.tsx). Preserve the exact reply whitespace.
- **Canvas (`CanvasApp.tsx`):**
  - Bounded `6000×4000` pure white drawable space; `getMinZoom()` uses **cover** fit (`Math.max(vw/WORLD_WIDTH, vh/WORLD_HEIGHT)`) so no uneditable margins ever appear.
  - `ResizeObserver` always re-clamps `zoom` and `pan` via `applyView()`.
  - T1+ required to draw; guests can view/pan/zoom.
- **Standing UX rule:** Avoid adding unnecessary helper/status text where it isn't useful in the UI.

<a id="extensions"></a>

## 8. Development Mode (For Testing New Apps)

1. Register the new app in [`app/workspace/apps.ts`](app/workspace/apps.ts) with `devOnly: true`.
2. Add its ID to `DeepLinkAppId` in [`app/deep-link.ts`](app/deep-link.ts) and lazy-load it in [`PortalWorkspace.tsx`](app/components/PortalWorkspace.tsx).
3. Go to **Admin Console → View As → Enable Dev Mode**. This sets an `HttpOnly` cookie (`barron47_dev_mode=1`) recognized only for `role === "admin"`. Only launcher visibility is filtered. The direct route and query initialization can still open the app. Gate access to sensitive views and server operations separately.
4. When ready to launch, remove `devOnly: true`.

### Step-by-Step: Adding a Brand-New App

1. **Create app folder** `app/<id>/`: `<Name>App.tsx` (client component), `<id>.css`, and `page.tsx` returning `<PortalWorkspace initialApp="<id>" />`.
2. **Register app metadata** in [`app/workspace/apps.ts`](app/workspace/apps.ts) (set `devOnly: true` while testing).
3. **Add deep-link ID & alias** in [`app/deep-link.ts`](app/deep-link.ts).
4. **Wire into window manager** in [`PortalWorkspace.tsx`](app/components/PortalWorkspace.tsx) (`lazy(() => import(...))` + `switch` case inside `AppBody`).
5. **Add backend endpoints** (if needed) directly in [`server/local-api.ts`](server/local-api.ts) (mounted by `vite.config.ts`):
   - Always check `isSameOriginRequest(reqHeaders)` on mutating requests.
   - Check `getAuthSession(reqHeaders)` for T1+ features or `authorizeAdminRole(reqHeaders)` for admin features.
   - Persist state under `resolveStorageDirs().dataDir` (`process.env.DATA_DIR || "./data"`).
6. **Keep loading smooth:** Use `<AppLoadingBar name="<App>" />` before initial data resolves (no unnecessary status text).
7. Run the [development checks](#development). Test direct links, launcher visibility, mobile, minimization, browser history, guest and user access and admin restrictions. Review edge route patterns for new assets and polling.

<a id="host"></a>

## 9. Production host and service

The service definition comes from the operator handoff. Check the installed unit and overrides before making changes.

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

The previous handoff identified Ubuntu 26.04.1 LTS on x86-64 with roughly 14 GiB RAM and a CPU-only Ollama installation. Treat those as historical inventory. Inspect `uname -a`, `cat /etc/os-release`, `free -h` and `df -h` for current values. The server was previously reachable at LAN address `192.168.1.15`. Verify the router's current assignment before using it. The public residential IP is intentionally omitted.

| Listener | Expected exposure and owner |
|---|---|
| TCP 80, 443 | Public web ingress to Caddy. Maintain working ACME validation for all origin certificates. Caddy is configured for HTTP/1.1 and HTTP/2. Cloudflare's browser-side protocols are independent. |
| SSH, normally TCP 22 | Direct administration via `ssh.barron47.com`. Verify effective SSH config and host key. Keep a recovery method before changing firewall rules. |
| `127.0.0.1:3000` | Vite preview under `barron47.service`. Do not forward this port through the router. |
| `localhost:2019` | Caddy administrative API. Privileged. Keep local. |
| `127.0.0.1:11434` | Ollama HTTP API, queried by Node. Keep local. |
| `127.0.0.1:19999` | Intended Netdata web listener accessed through SSH. Verify actual binding after updates. |

The production unit uses **Vite preview**. The package's `npm start` runs `vinext start`. They are not interchangeable without checking the Vite middleware registration. Verify the unit and any drop-ins locally with `systemctl cat barron47`. Do not publish environment values. A changed unit file needs `sudo systemctl daemon-reload` and a restart. Reloading Caddy alone will not restart Node.

<a id="dns"></a>

## 10. Public DNS, TLS and email

### Delegation and records

Namecheap remains the registrar. The assigned Cloudflare authoritative nameservers were `deb.ns.cloudflare.com` and `lennox.ns.cloudflare.com`. Prior Namecheap delegation used `dns1.registrar-servers.com` and `dns2.registrar-servers.com`. Verify the current Cloudflare assignments before any future change. Edit active records in Cloudflare. Reverting nameservers without first rebuilding the old zone risks losing SSH, mail or the site.

| Name under barron47.com | Record or target | Intended proxy state | Purpose |
|---|---|---|---|
| `@` | A → current residential WAN IPv4 | Orange | Portal, internal apps and API. Proxied DNS answers normally contain Cloudflare addresses. |
| `www` | CNAME → `barron47.com` | Orange | Caddy permanently redirects to the apex while preserving URI. |
| `docs` | CNAME → `barron47.com` | Orange | Same origin process with documentation-specific rewrites. |
| `typesite` | CNAME → `barron47.com` | Verify before use | Historical DNS name. No dedicated host block or maintenance route was shown. Use `/typesite` on the main domain. |
| `ssh` | A → current WAN IPv4 | **DNS only** | SSH and the Netdata tunnel. Keep distinct from the proxied apex. |
| `media` | A → current WAN IPv4 | **DNS only** | Browser connects directly to Caddy for large transfers. |
| `send` | CNAME → `send.forge.rmta.net` | DNS only | Outbound mail provider record. Check against Resend. |
| `rsend` | CNAME → `rsend.forge.rmta.net` | DNS only | Namecheap source value. A Cloudflare screenshot showed `rmt.net` here. Verify the actual correction against the provider before relying on it. |

No active automatic DNS updater was reported. The former Namecheap record was labeled for dynamic DNS. That label did not migrate an updater. On a WAN address change, update all three A records together, keeping their proxy flags. Check any live AAAA records for stale IPv6 targets. Test external HTTPS, direct media, SSH, Netdata and email. Document router forwarding separately and verify reachability from outside the LAN. A DNS update cannot fix lost public reachability behind carrier NAT.

**Outbound mail only.** [email.ts](app/lib/email.ts) uses Resend for T2 verification, contact submissions and administrator DM notifications. Check `resend._domainkey` against Resend's full DKIM value, plus both CNAMEs and the published DMARC policy. The migration screenshot showed `p=reject`, five legacy Namecheap forwarding MX records, an SPF entry for forwarding and a malformed `v=spf -all` string. These are inventory observations, not a template. The operator does not depend on inbound forwarding. Returning replies still requires a valid destination such as the configured contact mailbox. Audit obsolete records separately. Never blindly turn the malformed text into a second SPF policy, delete provider verification records or infer mail delivery from HTTP success. Confirm provider verification and delivery to a controlled mailbox after edits. Namecheap forwarding depends on its DNS service.

### TLS and DNS checks

Cloudflare edge certificates cover the apex and first-level wildcard. Universal SSL showed **Active** and the backup certificate was issued. Operator reported completing Full (strict), Always Use HTTPS, minimum TLS 1.2, TLS 1.3 enabled and HSTS left off. Validate the current zone settings before relying on them. Full (strict) validates Caddy's origin certificate for HTTPS. The DNS-only media hostname presents Caddy's certificate directly, so it must be publicly trusted. Do not use a Cloudflare-only origin certificate on that hostname.

During migration, a recursive resolver temporarily returned an old Namecheap NXDOMAIN while a public resolver already answered correctly. Flushing a computer's cache cannot clear upstream negative caching. Compare authoritative and recursive answers and inspect the SOA TTL. DNSSEC was to be checked before switching nameservers. Its current DS and signing status have not been verified.

~~~bash
# On the operator's Mac
dig +short NS barron47.com
dig +short DS barron47.com
dig @deb.ns.cloudflare.com media.barron47.com A +noall +answer +authority
dig @1.1.1.1 ssh.barron47.com A +short
dig ssh.barron47.com A +noall +comments +answer +authority
curl -sSI https://barron47.com/
curl -sSI https://media.barron47.com/
~~~

Expect a `cf-ray` on the proxied page and a direct 404 on the media root. A 404 at that root is intentional. Test an actual file to confirm the application works. ICMP to the proxied apex now tests a different destination from a direct SSH connection.

<a id="caddy"></a>

## 11. Caddy and the origin

**The live file is `/etc/caddy/Caddyfile`.** The [repository Caddyfile](Caddyfile) still includes an example hostname and optional commented authentication, and lacks the full production configuration. Do not install it over the server file. Git deployment does not synchronize Caddy, Cloudflare or systemd. The [reference blocks](#reference) below reconstruct the reported configuration and changes. Compare against the live file before adoption.

- `www` redirects permanently to the main host. The main site compresses appropriate responses with zstd/gzip, applies a 25 MB request body cap, returns a 307 for Shelf video and proxies other traffic to `127.0.0.1:3000`. Some responses include upstream cache controls. Do not globally cache HTML or personalized APIs.
- `docs` rewrites only `/` to `/docs` and `/privacy` or `/privacy/` to `/docs/privacy`. Other requests pass through. Use ordinary anchors and `/docs/<slug>`. A bare custom slug is not automatically rewritten. The docs proxy is **not an isolated backend**. It can reach other Node paths and does not show the main site's 25 MB limit or Shelf redirect. Check host-specific behavior when revising policy. Keep the public canonical video links on the apex or media host.
- `media` matches only GET and HEAD under `/api/shelf/media/*`. The fallback returns 404. The upstream receives the original path. `handle_path` would strip a prefix and break the middleware route.
- Main and docs set nosniff, SAMEORIGIN framing, strict-origin-when-cross-origin referrers and remove the Server header. Media sets nosniff and referrer policy and removes Server. Main and media access logs go to stdout. Use journald with a narrow time range. Do not assume a separate docs access log.

**Safe configuration change on Ubuntu**

~~~bash
backup="/etc/caddy/Caddyfile.$(date -u +%Y%m%dT%H%M%SZ).bak"
sudo cp -p /etc/caddy/Caddyfile "$backup"
printf 'Backup saved at %s\n' "$backup"
sudoedit /etc/caddy/Caddyfile
sudo caddy fmt --overwrite /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
sudo systemctl is-active caddy
curl -fsS http://localhost:2019/config/ | grep -Fo 'media.barron47.com'
sudo journalctl -u caddy --since '10 minutes ago' --no-pager | grep -Ei 'tls.obtain|media\.barron47\.com|error'
~~~

Validation checks the file. Reload applies it. During setup the file validated but the running config omitted the media hostname, causing a local TLS alert. Reload added the hostname, Caddy completed an HTTP-01 challenge and a local HTTPS request returned 404. DNS on Ubuntu was still stale. These were two separate problems. If the new configuration is wrong, restore the exact timestamped backup, validate it and reload. An older `Caddyfile.pre-cloudflare` may lack current routing. Never blindly restore it.

<a id="media"></a>

## 12. Shelf video and downloads

[mediaStreamUrl](app/shelf/catalog.ts) intentionally continues to build same-origin paths. [ShelfApp](app/shelf/ShelfApp.tsx) also builds share URLs from the current origin. A Caddy redirect preserves existing links and avoids an application redeploy. No video files moved. The media hostname keeps bulk video out of Cloudflare's ordinary CDN path under its video and large-file terms. It does not increase residential bandwidth.

1. Browser requests `/api/shelf/files` on the main domain for filenames and sizes. This endpoint must stay with the app.
2. Playback, seeking or a download requests `/api/shelf/media/<encoded filename>`. The main host sends `307 Location: https://media.barron47.com{uri}`. Preserve the entire path and `?download=1`.
3. The browser follows the redirect to the direct origin. Node checks the allowed video type, resolves the filename and streams the file. The download flag sets attachment disposition. HEAD sends headers only. Normal full response is 200. A valid single range returns 206 and a content range. Invalid ranges may return 416.
4. Transfers use `Cache-Control: public, max-age=3600`. Reusing a filename can produce stale browser copies. File resolution also searches fallback media, uploads and checkout locations depending on the handler. Review allowed file types and deployment contents. No account check guards public media. The direct URL can be shared.

**Regression test from outside the home LAN.** Replace the sample if it leaves the catalog. The range cap prevents accidentally saving a large body. Check the final response as well as the redirect.

~~~bash
file=surveillancecameraman.mp4
base="https://barron47.com/api/shelf/media/$file"
curl -sSI https://media.barron47.com/
curl -fsS https://barron47.com/api/shelf/files
curl -sSIL "$base"
curl -sSL --max-filesize 1024 -r 0-1023 -D - -o /dev/null "$base"
curl -sSIL "$base?download=1"
~~~

The migration sample was 271,772,387 bytes, MIME `video/mp4`. Direct range testing returned `bytes 0-1023/271772387` and 1,024 bytes. Expect 307 → 200 for HEAD and 307 → 206 for the range. Verify download disposition, playback and a mid-file seek in a browser. A 200 for a requested range warrants checking the final host and Range forwarding. Check that a 404 applies only to disallowed paths or genuinely missing files. If the direct host fails, repair DNS or TLS before resuming streaming. Do not silently re-route bulk traffic through the proxy.

<a id="maintenance"></a>

## 13. Maintenance Worker and failure semantics

The dashboard Worker is named **barron47-maintenance**. Its purpose is to return a self-contained black maintenance page, white italic B, maroon line, retry text and link, without downloading anything from Ubuntu. This is per-request fallback. There is no standby copy of Node, background origin health daemon or replicated application database.

### Exact zone route inventory at handoff

| Route | Worker assignment |
|---|---|
| `barron47.com/*` | `barron47-maintenance` |
| `www.barron47.com/*` | `barron47-maintenance` |
| `docs.barron47.com/*` | `barron47-maintenance` |
| `barron47.com/api/*` | Disabled |
| `barron47.com/assets/*` | Disabled |
| `barron47.com/flags/*` | Disabled |
| `barron47.com/gifs/*` | Disabled |
| `barron47.com/docslogos/*` | Disabled |
| `barron47.com/posters/*` | Disabled |

The more specific exclusions bypass Worker execution. They still use Cloudflare's ordinary proxy. The exclusions apply only to the apex. Thus `docs.barron47.com/api/docs` can invoke the Worker even though its code immediately forwards the API call. An unmatched favicon, a top-level PNG or a new bundle directory can consume invocations. Do not remove the exclusions on the assumption that an early return in JavaScript avoids billing. Verify new static prefixes against production network requests.

### Decision logic

| Request or outcome | Result |
|---|---|
| Worker preview under `*.workers.dev` | Always the offline example in the supplied code. A 503 there is expected and says nothing about origin health. |
| Matched route, method other than GET, API path or no `text/html` in Accept | Direct `fetch(request)` inside the Worker. No custom timeout or offline response on that branch. |
| Qualifying navigation and production text variable `MAINTENANCE_MODE` exactly `true` | Immediate offline HTML, no request to origin. Normal value is lowercase `false` without quotes in the dashboard field. |
| Qualifying request, healthy origin | Return original response including redirects, 401, 403 and 404. |
| Qualifying request, upstream 5xx, fetch exception or eight-second deadline before headers | Return custom 503 with `Content-Type: text/html`, `Cache-Control: no-store` and `Retry-After: 30`. |
| Headers already received, later body error, broken bundle, API error or stalled media | Worker cannot retroactively replace the page. Existing tabs may continue interacting with live services. |
| DNS outage, unavailable Cloudflare edge, failure before execution or Worker quota exhaustion | Custom page is not guaranteed. Maintain independent SSH and external monitoring. |

**Maintenance is a presentation switch.** It does not stop writes, disable existing sessions, revoke users, block direct traffic, drain requests or protect database maintenance. It also does not intercept HEAD requests. `curl -I` and a plain `curl` with `Accept: */*` will not exercise that HTML branch.

### Operating the switch

1. In Cloudflare open Workers & Pages → barron47-maintenance → Settings → Variables and Secrets. Verify the Production environment. The variable is ordinary text with Secret unchecked. Record the active version and current value.
2. Change `MAINTENANCE_MODE` to `true` and deploy only for intended public maintenance. This affects qualifying page loads on all three routed hosts. Use a separate upstream write-control plan if work requires the system to be idle.
3. Check the public page with a real browser or the GET below. Expect the branded page, 503 and retry headers. Confirm the excluded public API still responds when Node is up. Avoid mutating probes.
4. Validate origin health locally. Set the production value back to `false`, deploy, then confirm a fresh request returns the portal and application APIs work. Do not leave it enabled after a failed deployment unless downtime is still intended.

~~~bash
# Mac or another external host. Use GET, even when only printing headers.
curl -sS -H 'Accept: text/html' -D - -o /dev/null https://barron47.com/
curl -sS -H 'Accept: text/html' -D - -o /dev/null https://docs.barron47.com/
curl -sS -o /dev/null -w 'files HTTP %{http_code}\n' https://barron47.com/api/shelf/files
~~~

**Non-disruptive 5xx exercise.** With the variable false, reserve an unused path, temporarily add `respond /outage-test 502` inside the apex Caddy block, validate and reload. Confirm the origin returns 502 and the public HTML request returns the branded 503 while the homepage remains 200. Remove the test directive immediately, validate and reload, then recheck. Operator reported the exercise passed. Confirm cleanup on the running host. A 502 test does not establish that a full power outage, a quota error or a slow body behaves identically.

~~~bash
# Ubuntu, inspect the local origin while the test directive is in place
curl -sS --resolve barron47.com:443:127.0.0.1 -o /dev/null -w '%{http_code}\n' https://barron47.com/outage-test
# Mac, inspect public response and branded body
curl -sS -H 'Accept: text/html' -i https://barron47.com/outage-test
~~~

For Worker changes, save a copy of the currently deployed source, variables, route list and failure policies. Test a new version separately. The preview always displays the fallback, so test pass-through on an isolated proxied test route with a functioning origin before broad changes. If broken, restore the previous Worker version and check its variable and routes separately. Removing an affected Worker association can restore direct proxy service when the origin is healthy. Changing DNS delegation is not a normal Worker rollback.

<a id="budget"></a>

## 14. Capacity and cost boundaries

### Cloudflare versus Ubuntu

The Free Workers budget at review time is **100,000 requests per account per UTC day**. Midnight UTC is 18:00 CST or 19:00 CDT on the preceding local calendar date in Lincoln. Free CPU allowance is 10 ms per HTTP invocation. Waiting for an upstream network response is distinct from executing JavaScript. The eight-second origin deadline is application logic. Free-tier proxied uploads normally have a 100 MB ceiling, while the apex Caddy policy is already 25 MB. A 272 MB video download is unrelated to that inbound upload cap.

- **Fail open** bypasses the Worker on daily quota exhaustion. It is the recommended policy here for availability. A healthy origin can continue serving, but the maintenance switch and custom fallback can be bypassed. **Fail closed** can return Cloudflare error 1027. The route screenshot did not confirm this setting. Inspect each association before depending on either behavior.
- Cloudflare zone request totals, Worker invocations, origin requests and NIC bytes answer different questions. A million apex chat API calls cause zero invocations of this Worker with the current exclusions. They can still overload the origin and encounter normal proxy limits or security rules. A page reload, bot visit or request on another hostname can still count.
- Check Workers & Pages → barron47-maintenance → Metrics for requests, CPU and errors. Compare with the account's other Workers and actual usage since 00:00 UTC. Do not equate a rolling 24-hour graph with the current allowance window. Estimate runway as remaining account requests divided by recent invocations per minute. Compare to minutes until reset. Re-evaluate during bot bursts or outages.
- The page retries every 30 seconds, roughly 120 attempts per hour per continuously refreshing tab. At that rate 35 tabs could use 100,800 requests in 24 hours before normal traffic. Browser throttling and other requests change the total. Visibility-aware exponential backoff and stopping retries after a ceiling are proposed improvements, not deployed behavior.

### Origin load model

| Component | Active condition | Nominal interval | Requests per visible hour |
|---|---|---:|---:|
| [Public chat](app/components/SiteChat.tsx) | Expanded on Chat | 3 s | 1,200 |
| [DM poll](app/components/SiteChat.tsx) | Signed in, inbox even when minimized or selected thread | 3 s | 1,200 |
| [Canvas](app/canvas/CanvasApp.tsx) | Mounted, visible and between local strokes | 1.2 s | 3,000 |

Ignoring startup and user actions, a visible guest with public chat expanded generates about 1,200 polls/hour. A signed-in visitor with public chat, DMs and Canvas active can reach about 5,400/hour, or 1.5 requests/s. Fifty such tabs imply about 75 requests/s, excluding other features. These are calculations from timer intervals, not observed user counts, benchmark results or supported capacity.

Each Canvas delta currently reads and parses the full document synchronously before filtering by sequence. At a historical 2.8 MB and 50 idle viewers that is about 117 MB/s of JSON input. The OS may cache the bytes, but parsing still occupies Node. Large synchronous JSON reads and writes, repeated user lookups, password hashing and application timers can all compete for response time. Measure before moving hot state into memory, adding push updates or adopting a transactional store.

For Shelf use measured outbound **Mbps**, not video file size alone. Average bitrate in Mbps is bytes × 8 ÷ duration in seconds ÷ 1,000,000. A hypothetical five simultaneous 8 Mbps streams need about 40 Mbps before overhead, bursts, seeks and unrelated household use. Subtract background traffic and reserve capacity for SSH and ordinary requests before estimating viewers. No upload capacity, data cap or concurrency guarantee was measured. Moving video onto its own hostname does not create a second uplink.

<a id="monitoring"></a>

## 15. Observability and operator access

Netdata was installed on Ubuntu and the operator confirmed the local dashboard opened through SSH. The intended `[web]` setting in `/etc/netdata/netdata.conf` is `bind to = 127.0.0.1`. Confirm with the socket check below. Do not expose the Agent on public DNS or forward port 19999. Closing the tunnel leaves the running Agent collecting according to its configured retention.

~~~bash
# Mac, leave this terminal open. Stop just the tunnel with Ctrl+C.
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:19999:127.0.0.1:19999 barron@ssh.barron47.com
~~~

Open [Netdata on this Mac](http://127.0.0.1:19999/). If that local port is busy, change only the first port in the forwarding rule and browser URL. If disconnected, re-establish SSH before troubleshooting the dashboard. On Ubuntu check the listeners, service states and resource pressure.

~~~bash
systemctl is-active caddy barron47 netdata
sudo ss -lntp | grep -E ':(22|80|443|2019|3000|11434|19999)\b'
uptime
nproc
free -h
df -h / /srv/barron47
df -i /srv/barron47
vmstat 1 10
ip -s link
ss -s
cat /proc/pressure/{cpu,memory,io}
~~~

| Signal | Where to inspect | Interpretation |
|---|---|---|
| CPU per core, runnable queue and process groups | Netdata, `top`, `vmstat` | One saturated Node core can delay requests despite low overall CPU. Compare with Ollama during generation and builds. |
| Available RAM, swap movement and memory stalls | Netdata, `free`, pressure files, kernel logs | Low free RAM alone can be page cache. Persistent swapping, stall time or OOM kills are stronger indicators. Ignore the first `vmstat` row for short-term rates. |
| Disk latency, free capacity and inodes | Netdata, `df`, I/O pressure | Look for slow writes, growing archives, large media and failed JSON writes. A full disk risks lost state. |
| Host egress, drops and TCP retransmits | Netdata physical NIC, `ip -s link`, `ss -s` | Distinguish loopback from the external interface. The server cannot see all router traffic. TCP retransmits are not a direct WAN packet-loss percentage. |
| Public HTTPS traffic | Cloudflare zone Analytics → Traffic | Proxy-side traffic excludes direct media and SSH. Compare requests, bandwidth and caching against origin observations. |
| Worker usage | Worker Metrics and account usage | Check invocations, CPU and error outcomes separately. A 503 response from the maintenance code can be a successful execution. |
| Origin and app failures | `journalctl` for Caddy, Node and Netdata | Match timestamps in UTC. A day of high-frequency API access logs can obscure a certificate error in a short tail. |
| Home WAN | Router counters where available and an external test | Compare measured upload capacity against all household demand. Monitoring on this machine is unreachable if power or the link fails. |

Collect at least a normal day and a busy period. Suggested initial investigation triggers, not configured alerts, include sustained CPU above 85%, available RAM below 10% with pressure, disk above 90%, upload near measured capacity, repeated restarts or Worker usage projected to exhaust before midnight UTC. Treat new OOM kills, I/O errors and unexpected listener exposure as immediate investigations. Review thresholds after measuring the actual workload.

Netdata was the only new host monitoring deployment confirmed. No external uptime monitor, notification integration, SNMP polling, Prometheus, Grafana, custom health route or Caddy metrics exporter was verified. A future external monitor should issue an HTML GET, require both a healthy status and portal content, and separately probe a small public API. A HEAD-only monitor can miss forced maintenance. Never use a full movie download for uptime checks.

<a id="deployment"></a>

## 16. Deployment and rollback

### What [deploy.sh](deploy.sh) actually does

| Phase | Behavior | Operational consequence |
|---|---|---|
| Mac checks | Bash with `set -euo pipefail`. Changes to its own directory. Runs typecheck, lint and `npm test` unless `SKIP_CHECKS=1`. | Tests build first. A failing check normally stops before pushing. Do not use the skip flag as a routine fix. |
| Git | Shows status. If changes are already staged, commits them. Otherwise, if `AUTO_COMMIT=1` (the **default**), stages all non-submodule changes with `git add -A` and commits using argument one or “Update site”. Set `AUTO_COMMIT=0` to refuse auto-staging uncommitted files. Always calls `git push`. | Dirty submodule worktrees are ignored via `--ignore-submodules=dirty`. Review untracked files and staged work first, or pass `AUTO_COMMIT=0` for stricter control. |
| Ubuntu build | SSH to `DEPLOY_HOST`, default `barron@ssh.barron47.com` in the changed script. `DEPLOY_DIR` defaults to `/barron47`. Compares lockfile SHA-256 before and after `git pull --ff-only`. Runs `npm ci` only on a changed lockfile, then `npm run build`. | Provision dependencies explicitly on a new machine. A build failure after pulling can leave changed files and partially replaced assets. This is an in-place build with no automatic rollback. |
| Restart | Second SSH session uses a TTY for `sudo systemctl restart barron47` and shows status of barron47 and Caddy. | Caddy stays running. A short 502 can occur before Node binds. Confirm recovery with retries. The script does not flip the Worker variable. |
| Public checks | Prints HTTP codes for `/` and `/admin` with plain curl. Comments expect 200 and 403. | No equality assertion. An HTTP error can still print “Done”. Default curl Accept does not request the Worker HTML branch. Check the public GET, origin and protected APIs separately. |

### Before releasing

1. Confirm a working second SSH login. Compare `git branch --show-current` and `git rev-parse HEAD` locally and remotely. Record the currently healthy remote SHA, Caddy backup and Worker version. Check disk space. Verify a recoverable data copy for any data change.
2. Inspect `git status --short`, `git diff`, `git diff --cached` and `git diff --submodule=log`. Inspect `git -C typesite status --short` if the gitlink is dirty. Preserve other work. Do not stage runtime data, installers, logs or secret files by accident. The checkout contained a locally modified deploy hostname and a dirty nested tree at review.
3. Check for an inherited `DEPLOY_HOST` override. Confirm `grep '^DEPLOY_HOST=' deploy.sh` shows the SSH host. The proxied apex cannot carry the ordinary SSH connection used here.
4. For visible maintenance, use the Worker switch manually if appropriate. Coordinate a separate write freeze for data work. Only after scope review, run this **release command** from the Mac. It commits, pushes and changes production.

~~~bash
cd ~/Desktop/barron47
./deploy.sh "Describe the reviewed change"
~~~

### After releasing

~~~bash
# Ubuntu
cd /barron47
git rev-parse HEAD
systemctl is-active barron47 caddy
curl -fsS -H 'Host: barron47.com' -o /dev/null -w 'Node %{http_code}\n' http://127.0.0.1:3000/
curl -sS --resolve barron47.com:443:127.0.0.1 -o /dev/null -w 'Caddy %{http_code}\n' https://barron47.com/
sudo journalctl -u barron47 --since '10 minutes ago' --no-pager -n 60
~~~

Compare SHA with the released commit. Restore `MAINTENANCE_MODE=false` once healthy. Repeat the public navigation, API and Shelf checks. Verify anonymous access does not return protected data at `/api/admin/users`, sign in with a test account, verify profile and chat, inspect docs, load Canvas and check a simple model reply. For a formatting change test a nested fraction, an indented fenced program, copy action and a malformed formula on desktop and mobile. Watch Netdata, Worker failures and HTTP errors after traffic returns.

### If a release fails

- Before restart, determine whether the server pulled the commit, replaced dependencies or wrote any build output. A dirty or diverged server checkout needs investigation. Do not force-push, discard local changes or assume that repeating a deployment restores the previous state.
- For an application regression, prefer a reviewed revert commit on the correct branch. Rebuild and redeploy with the matching lockfile. If an interrupted installation left dependencies inconsistent, run `npm ci` in the reviewed release directory before rebuilding. Account for downtime during replacement.
- Roll back Caddy, the Worker and DNS independently using their own known-good snapshots. Only restore data if the incident actually affected state. A code revert cannot undo a destructive data change. Verify health again before announcing recovery.
- Only one Node instance and one home connection are documented. An offline page keeps visitors informed while the application remains unavailable.

<a id="recovery"></a>

## 17. State protection and host recovery

**Failure mode.** Many stores synchronously read, parse and rewrite an entire file. Several readers substitute empty arrays or defaults on missing, unreadable or malformed JSON. An apparently blank app can therefore indicate a permissions or disk problem. Stop affected writes, preserve the suspect files and check paths before allowing an empty fallback to overwrite recoverable data.

| Recovery unit | Preserve | Verification |
|---|---|---|
| Runtime state | `/srv/barron47/data`, actual chat backup directory and any configured alternative paths | Parse copies privately, compare counts, timestamps and owner. Verify an older empty file is not replacing current state. |
| Uploaded content | `/srv/barron47/media`, `/srv/barron47/uploads` and database references in the index | Compare manifests, names, sizes and checksums. Open a document and perform a range read. |
| Host configuration | Caddyfile, systemd unit and drop-ins, encrypted copy of environment file, Netdata config, relevant SSH/firewall/network settings | Validate syntax, bind addresses, service account paths and permissions. Protect ACME account and key material if retained. |
| Edge | Zone export, current proxied flags, DNSSEC status, origin settings, Worker version and source, routes, failure modes and variable names | DNS export alone cannot reconstruct the Worker. Check direct and proxied names separately. |
| Application | Git remote, healthy SHA, lockfile, Node version, model name and required dependencies | Build on an isolated recovery target and compare to production. Browser-local data is outside server backups. |

**Recommended recovery procedure.** No automated full backup or restore drill was confirmed.

1. Keep versioned, encrypted, access-controlled off-host copies. Define acceptable data loss and recovery time. Retain deletion and privacy commitments when choosing retention, especially for DMs and verification data. Chat archives alone do not cover accounts or messages.
2. For a consistent snapshot, coordinate a maintenance window. Pause every writer or use a consistent filesystem snapshot. The Worker switch alone leaves APIs available. Preserve a separate copy of damaged state before recovery.
3. Provision the correct Node runtime and service account. Restore the matching checkout and dependencies, service configuration, data and media to a staging path. Recreate Ollama and the chosen model. Check ownership, free space, JSON parseability and references. Disable real outbound email and public access during a drill.
4. Validate the service locally, then Caddy and certificates, then direct media, then Cloudflare. Confirm SSH still works before changing any public routing. Keep the old data copy until post-restore checks pass.
5. Record the restore date, chosen snapshot, actual recovery duration, unrecoverable interval and follow-up. Treat lost signing keys or credentials as a security event requiring controlled rotation.

<a id="incident-triage"></a>

## 18. Incident triage

Start with symptoms and time. Compare one external browser, a second network when available, the direct SSH name and local server probes. Check for recent deploys and manual maintenance. The original incident included intermittent uncached page loads and failed SSH and ping. Its cause was never isolated. Network saturation, power, disk stalls, resource pressure and routing are hypotheses. No evidence established a DDoS.

| Symptom | Check in order | Interpretation and next action |
|---|---|---|
| Browser shows the branded 503 | Production switch → HTML GET → local Caddy → Node | Forced mode, a 5xx, exception or eight-second delay can look identical. A static page from the edge does not establish that the host is running. |
| Browser fails, direct API works | HTML GET with Accept → Worker metrics, active version and routes → browser console and assets | A successful page shell can still encounter broken chunks. Check client cache and app requests. |
| Cloudflare 1027 or 1102 | Account quota, failure mode and Worker CPU outcomes | Separate quota exhaustion from CPU errors. Check other Workers and unusual traffic before buying capacity. |
| Public 502, 522, 524 or TLS errors | Node loopback → Caddy with SNI → WAN reachability → Cloudflare TLS and host records | A 502 can indicate an unreachable upstream. Investigate connection versus response delays separately. Verify certificates, chain, hostname and system clock. Do not downgrade TLS as a permanent fix. |
| `curl: (6)` or NXDOMAIN | Authoritative answer → public resolver → local resolver → VPN or router cache | No HTTPS handshake occurred. If Linux uses systemd-resolved, `sudo resolvectl flush-caches` affects only local cache. Verify again after TTL. |
| TLS alert even with `--resolve` to loopback | Loaded Caddy host → ACME journal → DNS and ports 80/443 | A valid file on disk may still need a reload. Test the correct SNI hostname and do not suppress certificate validation. |
| Video error but portal works | DNS-only media A → Caddy 404 root → exact filename → redirect → 206 → browser playback | Check residential upload, media permissions, format support and original path. Check player seek separately. |
| Login, DMs or chat broken | Session status and cookies → origin host/proto → rate response → user and chat directory permissions | A 401 for a guest session can be normal. Do not disable guards or log credentials while debugging. |
| Only AI fails | Admin enable flag and model → local Ollama tags → timeout and CPU | `curl -fsS http://127.0.0.1:11434/api/tags` should list the expected model. Check the configured endpoint if overridden. The HTML maintenance Worker does not handle this API. |
| SSH and direct media both fail | Current WAN IP → router and ISP → local console or same-LAN test | Both share the direct residential path. Avoid changing working DNS on the strength of one failed ping. Netdata over the tunnel will also be unavailable. |
| Machine slow or unresponsive | Kernel logs → swap and pressure → disk errors → NIC → router upload and RTT | Capture evidence before a reboot when practical. Correlate with builds, AI requests, file growth and streaming. Use the previous boot journal if available after recovery. |

~~~bash
# Read-only Ubuntu diagnostics
date -u
sudo journalctl -k --since '1 hour ago' --no-pager | grep -Ei 'oom|out of memory|killed process|I/O error|thermal|watchdog|link is'
sudo journalctl -u barron47 -u caddy --since '15 minutes ago' --no-pager -p warning
sudo systemctl show barron47 -p ActiveState -p SubState -p NRestarts -p ExecMainStatus
curl -sSI --resolve media.barron47.com:443:127.0.0.1 https://media.barron47.com/
~~~

Caddy can emit structured error messages at a journal priority that a warning filter misses. If that query is empty, inspect recent unfiltered service logs locally, then filter by hostname and message. Redact client addresses, query strings and headers before sharing extracts.

<a id="development"></a>

## 19. Local development and verification

Use Node 22.13 or newer. Check `/usr/local/bin` on the Mac if Node is missing from PATH. Start in a clean repository root. `npm ci` replaces the installed dependency tree using the lockfile.

~~~bash
node --version
npm ci
sandbox_dir="$(mktemp -d)"
export DATA_DIR="$sandbox_dir/data" MEDIA_DIR="$sandbox_dir/media"
export UPLOADS_DIR="$sandbox_dir/uploads" CHAT_BACKUP_DIR="$sandbox_dir/chat-backups"
mkdir -p "$DATA_DIR" "$MEDIA_DIR" "$UPLOADS_DIR" "$CHAT_BACKUP_DIR"
npm run dev
~~~

Avoid production secrets, `USERS_JSON` and live email credentials. File discovery has fallback locations under the checkout. Use a clean tree without private media. After stopping the dev server with Ctrl+C, run the following checks in the same isolated environment.

~~~bash
npm run typecheck
npm run lint
npm test
bash -n deploy.sh
git diff --check
git status --short
~~~

`npm test` builds and runs Node tests with TypeScript stripping. The 23 December review reran `node --experimental-strip-types --test tests/*.test.mjs` against the existing build and observed **44 tests passing across 11 files**. The suite covers admin and URL safeguards, Canvas, chat and profanity, deep links, rendered HTML, Shelf, Tetris, TypeSite, window helpers and reply formatting. Render tests load `dist/server/index.js`. They cannot validate the live Caddyfile, production credentials, Worker routes, actual browser interactions or every preview middleware branch.

### Regression reminders

- **Route ordering in `server/local-api.ts`:** Static routes like `/api/users/search` **must** be matched before prefix routes like `/api/users/`.
- **Production vs. repo `data/` directory:** Live runtime state is in `/srv/barron47/data` (set via `DATA_DIR` in `/etc/systemd/system/barron47.service`), **not** `/barron47/data`. Avoid committing local `data/chat.json` or touching the `typesite` submodule unintentionally.
- **No cream (`#ece9d8`) on chrome/pages:** Home, Admin, Login, Signup, Account, and Profiles use jet black `#000000`, maroon `#6d1a2c`, neutral grays (`#f4f4f6`, `#f8f8fa`, `#e8e8ec`, `#d4d4d8`), and white `#ffffff`.
- **No unnecessary UI text:** Keep loading screens (`<AppLoadingBar />`) and modals clean — do not add helper/status strings unless explicitly requested.
- **Blue link leak inside apps:** `.portal-root a` sets `#0000ee`; `.portal-root .win-app-body a` resets `color: inherit; text-decoration: none;` so links inside apps such as TypeSite remain legible.
- **Docs subdomain links:** Always use plain `<a>` tags (not Next.js `<Link>`) inside `app/docs/*` so Caddy's `docs.barron47.com` rewrites resolve properly.
- **Docs flash prevention:** Both `DocsHome.tsx` and `DocsViewer.tsx` initialize client state to `null` until `/api/docs` completes so edited content never flashes old defaults.
- **Cartesian Docs placement:** Linked Docs appear exclusively under Documents, never Front Page or White Papers. `normalizeContentItem()` normalizes legacy article/PDF links on load and admin save; `matchesReaderSection()` enforces placement even for unnormalized records. Admin Docs listings use the document kind and show a fixed Documents section in the listing editor.
- **Canvas bounds & resize:** `CanvasApp.tsx` uses **cover** fit (`Math.max(vw/WORLD_WIDTH, vh/WORLD_HEIGHT)`) and re-clamps `zoom`/`pan` inside `ResizeObserver` via `applyView()`. Clearing the canvas requires typing `"CLEAR"` in the admin confirmation modal.
- **Chat & DM sync / safety:** Public chat and DMs apply `censorProfanity()` (`app/lib/profanity.ts`). DMs auto-expire after **3 days** (`messages.json`). In `SiteChat.tsx`, `activePeerIdRef` prevents stale `loadThread` responses from snapping users back into a thread after pressing **← Back**.
- **Profile popout interception:** `PortalWorkspace.tsx` intercepts `/u/<username>` clicks in the **capture phase** (`document.addEventListener("click", onClick, true)`) with `e.preventDefault()` + `e.stopPropagation()` so Next.js `<Link>` does not navigate away before the floating window opens.
- **barronGPT specifics:** T1-locked on both server (`POST /api/barrongpt` → `401`) and UI; returns `503` (`barronGPT is temporarily unavailable`) when disabled or Ollama is unreachable (no Markov fallback in production). History is scoped per user (`barron47-barrongpt-chats-v2:user:<id>` or `:guest`) with **24h TTL**. `.bgpt-history` must stay `display: flex; flex-direction: column; overflow-x: hidden;` so long chat titles never clip the delete trash can off-screen.
- **Caddy & `deploy.sh`:** `deploy.sh` never overwrites `/etc/caddy/Caddyfile`. Edit `/etc/caddy/Caddyfile` manually on the server and run `sudo systemctl reload caddy`. An immediate 502 can be a startup delay. Retry, then check the journal and port 3000 before declaring success.
- **Link preview caching:** `public/og-image.png` (`1200×630`) and `public/apple-touch-icon.png` (`180×180`) use `?v=2` in [`app/layout.tsx`](app/layout.tsx) to bust messaging-app caches. Bump the version param whenever regenerating them.
- **Header GIF clipping:** `.portal-header` has `overflow: hidden` so the Terry Davis GIF clips cleanly at the `3px solid #6d1a2c` bottom border.
- **React ESLint rules:** Avoid synchronous `setState` directly inside `useEffect` (defer with `setTimeout(..., 0)` or `requestAnimationFrame` when hydrating from `localStorage` or calling async loaders). Keep dependencies primitive where possible (e.g., `activePeerId` instead of `activePeer` object).

<a id="open"></a>

## 20. Outstanding checks and design decisions

| Priority | What to verify or change | Why |
|---|---|---|
| Before next release | Reconcile the uncommitted SSH hostname, inspect the TypeSite gitlink and review tracked runtime files. Save a sanitized configuration baseline separately from sample files. | The release script stages every change. Editing this handoff does not update production. |
| Before relying on edge failover | Record deployed Worker version, actual fail policy, route exclusions and zone TLS flags. Confirm the temporary test endpoint was removed. | A preview, a synthetic 502 and a real home outage are different tests. |
| Before an ISP address change | Document an alternate recovery path and decide whether to automate synchronized updates for apex, SSH and media. | No active DDNS process was reported. |
| Access review | Check service listeners, authenticated SSH policy, trusted proxy headers, stale signed roles, preview access, public file roots and virtual host parity. | DNS-only media requires direct access. A blanket Cloudflare-only firewall rule on shared ports could break streaming and ACME. Separate host policy or infrastructure first. |
| Data and email | Verify backups and test restore. Confirm Resend, `rsend` spelling, SPF and DNSSEC state. | Account and content loss cannot be repaired from a Git checkout. |
| Capacity | Collect Netdata baselines and Worker usage. Review retry backoff, application polling and browser visibility before scaling. | Historical calculations are not measurements. Avoid optimization based only on visitor counts. |
| Future work | Evaluate a private admin network, external probes, metrics, transactional storage and a dedicated video service as needed. | None of these should be assumed to exist during incident response. |

A previous handoff discussed an independent multiplayer WebSocket service and voice cloning. Neither appears in the reviewed production path. Treat these as ideas only.

<a id="reference"></a>

## 21. Configuration reference

These are **reconstructions for comparison**, based on the shared Caddyfile, later edits and supplied dashboard script. They are not a fresh server export. Keep newer live settings and comments. Review diffs, preserve backups and validate with the installed Caddy version before changing production. The mixed HTTP and HTTPS behavior is deliberate. A browser's HTTPS terminates at Cloudflare on proxied hosts and at Caddy on direct media. The hop to Node stays on loopback.

### Origin Caddyfile

~~~caddyfile
{
    servers {
        protocols h1 h2
    }
}

www.barron47.com {
    redir https://barron47.com{uri} permanent
}

barron47.com {
    encode zstd gzip
    redir /api/shelf/media/* https://media.barron47.com{uri} 307

    request_body {
        max_size 25MB
    }

    reverse_proxy 127.0.0.1:3000 {
        header_up X-Real-IP {remote_host}
    }

    header {
        X-Content-Type-Options nosniff
        X-Frame-Options SAMEORIGIN
        Referrer-Policy strict-origin-when-cross-origin
        -Server
    }

    log {
        output stdout
        format console
    }
}

docs.barron47.com {
    encode zstd gzip
    @root path /
    rewrite @root /docs
    @privacy path /privacy /privacy/
    rewrite @privacy /docs/privacy

    reverse_proxy 127.0.0.1:3000 {
        header_up X-Real-IP {remote_host}
    }

    header {
        X-Content-Type-Options nosniff
        X-Frame-Options SAMEORIGIN
        Referrer-Policy strict-origin-when-cross-origin
        -Server
    }
}

media.barron47.com {
    @media {
        path /api/shelf/media/*
        method GET HEAD
    }

    handle @media {
        reverse_proxy 127.0.0.1:3000 {
            header_up X-Real-IP {remote_host}
        }
    }

    handle {
        respond 404
    }

    header {
        X-Content-Type-Options nosniff
        Referrer-Policy strict-origin-when-cross-origin
        -Server
    }

    log {
        output stdout
        format console
    }
}
~~~

### Edge Worker reference module

This is a compact version of the supplied maintenance logic. It requires the production variable and route associations described in [section 13](#maintenance). Keep all fallback assets inline so a failed origin cannot break the offline page. Do not paste this into `worker/index.ts`.

~~~javascript
const page = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>barron47 · Temporarily offline</title>
<style>
body{margin:0;background:#050505;color:white;display:grid;place-items:center;
min-height:100dvh;text-align:center;font:16px Helvetica,Arial,sans-serif}
b{font:italic 900 92px/1 Helvetica,Arial,sans-serif}
hr{border:0;height:3px;width:210px;background:#851e38;margin:26px auto}
h1{font-size:21px}p{color:#bbb;font-size:14px}a{color:white}
</style></head><body>
<main><b>B</b><hr><h1>barron47 is temporarily offline.</h1>
<p id="status">Retrying shortly.</p><a href="">Try again</a></main>
<script>
(()=>{
  const status=document.getElementById("status");
  const key="b47_retry_n";
  const maxRetries=8;
  const delays=[15,30,60,120,180,300,300,300];
  let n=Number(sessionStorage.getItem(key)||0);
  if(n>=maxRetries){
    status.textContent="Still offline. Reload when ready.";
    return;
  }
  const waitSec=delays[Math.min(n,delays.length-1)];
  status.textContent="Retrying in "+waitSec+" seconds.";
  function attempt(){
    if(document.visibilityState!=="visible"){setTimeout(attempt,10000);return;}
    sessionStorage.setItem(key,String(n+1));
    location.reload();
  }
  setTimeout(attempt,waitSec*1000);
})();
</script>
</body></html>`;

function offline() {
  return new Response(page, { status: 503, headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Retry-After": "30"
  }});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname.endsWith(".workers.dev")) return offline();

    const navigation = request.method === "GET" &&
      !url.pathname.startsWith("/api/") &&
      request.headers.get("Accept")?.includes("text/html");

    if (!navigation) return fetch(request);
    if (env.MAINTENANCE_MODE === "true") return offline();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(request, { signal: controller.signal });
      return response.status >= 500 ? offline() : response;
    } catch {
      return offline();
    } finally {
      clearTimeout(timer);
    }
  }
};
~~~

### Vendor references

Recheck vendor limits, terms and dashboard labels at the time of a change.

- Cloudflare [DNS proxy status](https://developers.cloudflare.com/dns/proxy-status/), [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) and [DNS troubleshooting](https://developers.cloudflare.com/dns/troubleshooting/dns-issues/).
- Workers [route precedence](https://developers.cloudflare.com/workers/configuration/routing/routes/), [variables](https://developers.cloudflare.com/workers/configuration/environment-variables/), [limits and failure modes](https://developers.cloudflare.com/workers/platform/limits/) and [metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/).
- Cloudflare [application service terms](https://www.cloudflare.com/service-specific-terms-application-services/), [connection limits](https://developers.cloudflare.com/fundamentals/reference/connection-limits/) and [upload limits](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/4xx-client-error/error-413/).
- Caddy [automatic HTTPS](https://caddyserver.com/docs/automatic-https), [systemd operations](https://caddyserver.com/docs/running), [redirects](https://caddyserver.com/docs/caddyfile/directives/redir) and [handler groups](https://caddyserver.com/docs/caddyfile/directives/handle).
- [Netdata listener configuration](https://learn.netdata.cloud/docs/netdata-agent/configuration/securing-agents/web-server-reference), [Resend with Cloudflare](https://resend.com/docs/guides/dns/cloudflare), [Namecheap forwarding](https://www.namecheap.com/support/knowledgebase/article.aspx/308/2214/how-to-set-up-free-email-forwarding/) and [Namecheap dynamic DNS](https://www.namecheap.com/support/knowledgebase/article.aspx/33/11/what-is-dynamic-dns/).

**Keep this guide current.** When changing a route, port, file path, quota, credential flow or service, update its owner, dependency, test and rollback together. Record the revision, date, environment and what was actually verified.

### Workspace persistence and admin health

The portal saves window order, geometry, minimized and maximized states to browser-local `barron47-workspace-v1`. Home visits and reloads restore validated layouts, clamped to the viewport. Fresh direct links open the requested app. App contents and playback are not saved by this layout feature.

Admin's Health tab polls `/api/admin/health` once per minute while visible. The endpoint requires an admin role and returns no-store responses with storage file usage and filesystem capacity, latest known chat archive, Ollama availability, process uptime and the latest 30 middleware-observed HTTP 5xx events since restart. Directory scans are bounded to 10,000 entries and skip symbolic links; incomplete scans are labeled. Chat archives are not full-site backups. Host logs, framework exceptions, Caddy, Cloudflare and external uptime are not monitored by this tab.

### Hardening updates (25 December 2026)

- **API modularization:** Extracted the middleware router from `vite.config.ts` into [`server/local-api.ts`](server/local-api.ts). Keep `vite.config.ts` focused on Vite/vinext/Cloudflare plugin config.
- **Hot store caching & atomic writes:** Added [`app/lib/json-store.ts`](app/lib/json-store.ts) (`writeJsonAtomic`, `statJsonFile`, `readJsonSafe`). Updated [`app/lib/canvas-store.ts`](app/lib/canvas-store.ts) to cache reads in memory (invalidated on `mtimeMs`/`size` changes) and write atomically via temp file + rename. Canvas mutating writes refuse to overwrite an unreadable/corrupt file. `saveUsers()` in [`app/lib/user-auth.ts`](app/lib/user-auth.ts) now also writes atomically.
- **Live admin role check & legacy passcode retirement:** `hasAdminRole()` in [`app/lib/admin-http.ts`](app/lib/admin-http.ts) now checks the live `users.json` record for non-preview accounts so demoting or deleting an admin takes effect immediately instead of waiting for token expiry. `authorizeAdminMutation()` now delegates directly to `authorizeAdminRole()`, and `/api/admin/login` returns `410 Gone` so the legacy `barron47_admin_session` passcode path can no longer grant admin access.
- **Safer deploys & backup script:** [`deploy.sh`](deploy.sh) ignores dirty submodule worktrees (`--ignore-submodules=dirty`), commits already-staged files if present, or auto-stages with `git add -A` when `AUTO_COMMIT=1` (default; pass `AUTO_COMMIT=0` to refuse auto-staging). It verifies `200` on `/` (with retries) plus `401`/`403` on `/api/admin/users`. Added [`scripts/backup-data.sh`](scripts/backup-data.sh) for verified `tar.gz` snapshots of `DATA_DIR` with retention pruning and optional `RSYNC_DEST` off-host sync.
- **Maintenance Worker reference:** Updated the reference script above to use visibility-aware exponential backoff with a retry ceiling (8 attempts) instead of a fixed 30s meta-refresh. Also consider adding a Cloudflare route exclusion for `docs.barron47.com/api/*` in the dashboard to save Worker invocations.

### Security & doc hardening updates (1 January 2027)

- **Deleted-user session revocation:** `getAuthSession()` in [`app/lib/user-auth-http.ts`](app/lib/user-auth-http.ts) now checks that non-preview `session.sub` still exists in `users.json`. Deleted users receive `401 { authenticated: false }` with a cleared `barron47_session` cookie instead of falling back to signed token claims.
- **Hardened client IP extraction (anti-spoofing):** `extractClientIp()` in [`app/lib/admin-auth.ts`](app/lib/admin-auth.ts) no longer blindly trusts `CF-Connecting-IP` or the leftmost `X-Forwarded-For` entry. `CF-Connecting-IP` is only honored when `TRUST_CF_HEADERS=1` **and** the socket peer is loopback; otherwise it falls back to the rightmost `X-Forwarded-For` hop appended by the local reverse proxy (or `remoteAddress` directly).
- **Doc contradictions resolved:** Updated stale references to `vite.config.ts` (now `server/local-api.ts`), retired `barron47_admin_session` passcode wording, and `deploy.sh`'s `AUTO_COMMIT` default behavior.
- **Remaining host/architecture work:** Schedule automated off-host runs of `scripts/backup-data.sh` + test a restore drill on Ubuntu; plan a tested move off `vite preview` in `barron47.service`; configure external uptime monitoring; and later replace 1–3s chat/canvas/DM/lobby polling with SSE/WebSockets.
