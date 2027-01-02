# barron47

Self-hosted multi-app web server built on React 19, TypeScript, Vite 8, and `vinext` (Next.js App Router conventions). Runs on a single Node/Ubuntu host behind Caddy and Cloudflare.

## Stack

- **Frontend:** React 19, TypeScript 5.9, CSS (no component library)
- **Bundler / Router:** Vite 8, `vinext` (`@cloudflare/vite-plugin` target config in `vite.config.ts`)
- **Runtime API:** `server/local-api.ts` (mounted by `vite.config.ts` in dev and preview/start)
- **3D / Media:** `three`, `hls.js`
- **Persistence:** JSON files on disk via `app/lib/json-store.ts` (atomic writes)
- **Tests:** Node built-in test runner (`node --experimental-strip-types --test`)

## Requirements

- Node.js >= 22.13.0
- npm

## Local Development

```sh
npm ci
npm run dev
```

Open the local URL printed by `vinext`. Production build and start:

```sh
npm run build
npm run start
```

## Checks & Tests

```sh
npm run typecheck
npm run lint
npm test
```

`npm test` runs `npm run build` followed by `node --experimental-strip-types --test tests/*.test.mjs`.

If Worker runtime configuration changes, regenerate types after building:

```sh
WRANGLER_LOG_PATH=.wrangler/types.log npx wrangler types worker-configuration.d.ts --config dist/server/wrangler.json --include-env false
```

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATA_DIR` | `./data` | Directory for JSON stores (users, chat, content index, leaderboards, IPTV config, feature requests/bug reports) |
| `CROSSWORD_USA_TODAY_ENABLED` | `0` | Enable the authorized USA TODAY daily crossword import on the server |
| `CROSSWORD_NYT_MINI_ENABLED` | `0` | Enable the authorized New York Times Mini daily import on the server |
| `CROSSWORD_XWORD_DL` | `xword-dl` | Path to the installed xword-dl executable |
| `MEDIA_DIR` | `./media` | Video files served by Shelf |
| `UPLOADS_DIR` | `./uploads` | Chunked upload staging directory |
| `SESSION_SECRET` | — | HMAC signing secret (16+ chars) for user/admin sessions |
| `RESEND_API_KEY` | — | Optional email delivery for Tier 2 verification and feedback forms |
| `IPTV_SERVER` | — | Optional fallback Xtream server URL if `data/iptv-config.json` is absent |
| `IPTV_USERNAME` | — | Optional fallback Xtream username |
| `IPTV_PASSWORD` | — | Optional fallback Xtream password |

Runtime files under `data/` and `media/` are excluded from version control and should not be edited directly while the server is running.

## Routes & Apps

| Route | Directory | Notes |
| --- | --- | --- |
| `/` | `app/page.tsx`, `app/components/PortalWorkspace.tsx` | Main windowing shell with a unified black desktop and optional falling snow |
| `/intercept` | `app/reader/` | Articles/PDFs, Wordle, Spelling Bee, daily Crossword & Mini |
| `/shelf` | `app/shelf/` | Video library, chunked uploads, subtitle import (SRT/ASS/SSA/VTT), custom player |
| `/iptv` | `app/iptv/` | Univision single-channel HLS relay (verified Tier 2 / admin gated) |
| `/dm` | `app/dm/` | Constant Strike 2 — procedural Three.js Switchyard map, procedural weapon viewmodels and bot rigs, public HTTP-polled Deathmatch lobby (`public-dm`) and bot mode (`bots`) |
| `/highcard` | `app/highcard/` | Pure TS game engine under `app/highcard/engine/` (zero React/DOM imports) + React UI |
| `/tetris` | `app/tetris/` | Tetris with SRS kicks, hold, 7-bag RNG, and leaderboard |
| `/typesite` | `app/typesite/` | Typing test and leaderboard |
| `/canvas` | `app/canvas/` | Shared stroke-based drawing board |
| `/barrongpt` | `app/barrongpt/` | Chat client backed by configured Ollama endpoint |
| `/docs` | `app/docs/` | Markdown/document viewer (plain `<a>` links inside `app/docs/*`) |
| `/account`, `/login`, `/signup`, `/u/:username` | `app/account/`, `app/login/`, `app/signup/`, `app/u/` | Auth, Tier 2 email verification, user profiles |
| `/admin` | `app/admin/` | User management, content index, Shelf uploads, Univision source/channel picker + preview, showcards, health |

Deep links accept `?app=<id>` and app-specific parameters defined in `app/deep-link.ts` (for example `/shelf?movie=<id>&play=1&t=90` and `/intercept?item=<id>`).

## API Structure

Most endpoints live in `server/local-api.ts`. Static paths must be matched before prefix paths (e.g., `/api/users/search` before `/api/users/`). Mutations enforce `isSameOriginRequest`, and admin routes enforce `authorizeAdminRole` / `authorizeAdminMutation` from `app/lib/admin-http.ts`.

Selected endpoint groups:

- **Auth & users:** `/api/auth/{session,login,logout,register,profile,upgrade,verify-email}`, `/api/users/*`, `/api/admin/users/*`
- **Content & media:** `/api/admin/index`, `/api/shelf/*`, `/api/admin/showcards`
- **Legacy news feed (not used by the desktop):** `GET /api/globe-news` (BBC World + NPR World RSS, 15 min cache, country coordinate matching)
- **Daily games:** `/api/wordle/{today,guess}`, `/api/spelling-bee/{today,guess}`, `/api/crossword/{today,check}` (rolls daily at 12:00 PM CST / 18:00 UTC)
- **Constant Strike 2 lobby:** `GET /api/dm/lobby/status`, `POST /api/dm/lobby/{join,sync,event,leave}` (single in-memory Deathmatch room, max 12 players, 8s idle prune, no WebSockets required)
- **Univision HLS relay:** `/api/admin/iptv`, `/api/admin/iptv/{catalog,channel,epg}`, `/api/iptv/{state,tune,leave,quick-picks,switch,hub/manifest.m3u8,hub/seg}`
- **Feedback:** `POST /api/feature-request` (`kind: "feature" | "bug"`, persisted to `data/feature-requests.json`)

## Adding an App

1. Create `app/<id>/` with `<Name>App.tsx`, `<id>.css`, and `page.tsx` returning `<PortalWorkspace initialApp="<id>" />`.
2. Register metadata in `app/workspace/apps.ts` (use `devOnly: true` while in progress).
3. Add the app ID and any aliases in `app/deep-link.ts`.
4. Lazy-load and mount it inside `AppBody` in `app/components/PortalWorkspace.tsx`.
5. Add an icon entry in `app/workspace/Icon.tsx` if needed.

## Architecture Notes

- `app/highcard/engine/` and `app/dm/engine/lobby-store.ts` contain zero React or DOM imports so Node can test them directly without a browser.
- Switchyard (`app/dm/engine/switchyard.ts`, `app/dm/engine/switchyard-scene.ts`) and all CS2 weapon/operator models (`app/cs2/engine/viewmodels.ts`, `app/dm/engine/dm-game.ts`) are procedural Three.js geometry with no `.glb` assets. Audio files live under `public/audio/`.
- `typesite/` is a nested git working tree; keep edits out of it unless working directly in that repository.
- `worker/index.ts` is referenced by `@cloudflare/vite-plugin` in `vite.config.ts`.
- Read `ARCHITECTURE.md` before changing server topology, storage paths, or reverse-proxy behavior.

## Daily USA TODAY crossword and New York Times Mini (authorized syndication)

The Cartesian Crossword and Mini support the daily USA TODAY and New York Times Mini puzzles when the operator has permission to republish them. USA TODAY uses the MIT-licensed [xword-dl](https://github.com/thisisparker/xword-dl) (for example, `uv tool install xword-dl`). The NYT Mini uses the authorized dated JSON endpoint directly, without `xword-dl` or a login token. Configure the barron47 service environment:

```ini
CROSSWORD_USA_TODAY_ENABLED=1
CROSSWORD_NYT_MINI_ENABLED=1
CROSSWORD_XWORD_DL=/absolute/path/to/xword-dl
```

Use the actual executable path accessible to the service user (for example, the output of `command -v xword-dl`) for USA TODAY only. Restart the service to activate the importers; no external downloads happen unless enabled. At startup and at the existing 18:00 UTC reset, the running server downloads each enabled dated puzzle once, validates it, and persists the selected puzzle independently under `${DATA_DIR}/crossword-usa/` (`.puz` data) or `${DATA_DIR}/crossword-nyt-mini/` (NYT JSON). Previously cached Mini `.puz` selections remain readable. Requests also recover a reset missed during downtime. A failed import pins that variant's original daily puzzle for the calendar cycle to avoid switching puzzles during play. Imported solutions are never included in the public puzzle payload. Scrambled files and rebus puzzles are not supported; they trigger the fallback. The automated tests use synthetic puzzles, not live publisher requests.
