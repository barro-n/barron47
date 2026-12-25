# AGENTS.md — barron47

## Overview
`barron47` is a desktop-style web portal (`vinext` on Vite 8 + React 19 + Next.js App Router conventions) hosted on a single Ubuntu machine behind Cloudflare and Caddy. Read `ARCHITECTURE.md` before making structural or ops changes.

## Commands (macOS)
Node/npm live in `/usr/local/bin`:
```bash
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
npm run typecheck
npm run lint
npm test
```
Always run these before finishing a task.

## Architecture & Conventions
- **API routes:** Most runtime API endpoints live in `server/local-api.ts` (mounted by `vite.config.ts`). Match static paths before prefix paths (e.g., `/api/users/search` before `/api/users/`). Always check `isSameOriginRequest`, auth helpers (`app/lib/admin-http.ts`, `app/lib/user-auth-http.ts`), and persist under `process.env.DATA_DIR || "./data"` using `app/lib/json-store.ts`.
- **Adding a new portal app:**
  1. Create `app/<id>/` with `<Name>App.tsx`, `<id>.css`, and `page.tsx` returning `<PortalWorkspace initialApp="<id>" />`.
  2. Register in `app/workspace/apps.ts` (use `devOnly: true` while in development).
  3. Add ID/alias in `app/deep-link.ts`.
  4. Lazy-load and wire into `AppBody` in `app/components/PortalWorkspace.tsx`.
  5. Add an icon path in `app/workspace/Icon.tsx` if needed.
- **Visual conventions:**
  - Portal chrome uses jet black `#000000`, maroon `#6d1a2c`, neutral grays (`#f4f4f6`, `#f8f8fa`, `#e8e8ec`, `#d4d4d8`), and white `#ffffff`. Do not use cream (`#ece9d8`) on new chrome or pages.
  - Keep loading states clean (`<AppLoadingBar />` without unnecessary status text).
  - Inside `app/docs/*`, always use plain `<a>` tags (not Next.js `<Link>`).
  - Avoid synchronous `setState` directly inside `useEffect` (ESLint enforces React rules).
- **HIGHCARD (`app/highcard/`):**
  - Pure game engine lives under `app/highcard/engine/` with zero React/DOM imports so Node can test it directly with `node --experimental-strip-types --test`.
  - Keep `types.ts` as the single source of truth for interfaces.
- **Do not touch without explicit instruction:**
  - `typesite/` (nested git working tree)
  - `data/chat.json` or live runtime state
  - `/etc/caddy/Caddyfile` or production secrets
  - `worker/index.ts` (referenced by `@cloudflare/vite-plugin` in `vite.config.ts`)
