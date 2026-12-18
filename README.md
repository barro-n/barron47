# barron47

A self-hosted workspace built with React, TypeScript and vinext. The home page
starts with no open apps. Small screens show one window at a
time. The sidebar restores an open app or launches a closed one.

## Using the workspace

- Search apps with Command-K or Ctrl-K. Use the arrow keys and Enter to launch.
- Drag a title bar to either side, a corner or the top. Double-click to maximize
  or restore. Resize from any edge or corner.
- Alt + 1 through 4 opens apps in sidebar order. Alt + arrow keys snap left or
  right, maximize or restore (up), and minimize (down).
- Direct links open a single maximized app. The Cartesian Intercept uses
  `/intercept?item=…`, Shelf uses `/shelf?movie=…&play=1&t=90`, and Wire uses
  `/wire?channel=…&cat=world`. The original query links still work.
- Wire starts video when you select
  a channel or press play. Admin remains a separate page at `/admin`.

## Running locally

Use Node.js 22.13 or newer. Run `npm ci` followed by `npm run dev` and
open the URL printed by vinext. Run `npm run build` for production output.

The Vite development and preview middleware handles local media streaming,
uploads and content indexing. It defaults to `media/`, `uploads/` and
`data/content-index.json`. Set `MEDIA_DIR`, `UPLOADS_DIR` and `DATA_DIR`
to use other locations. Catalog metadata and poster images are separate
from the video files. A standalone Worker deployment needs its own storage
and streaming endpoints for local media.

## Extending the desktop

Register each app in `app/workspace/apps.ts` and its icon in `Icon.tsx`.
Add the component to the Content switch in `Workspace.tsx`. Use the
`panel` CSS container for responsive styles. Keep global keyboard handlers
scoped to the focused app. The Entry component handles incoming links,
and `layout.ts` handles window geometry relative to the desktop.

## Checks

Run `npm run typecheck`, `npm run lint` and `npm test`. The test command
builds the site before testing the rendered routes, window geometry, deep
links, admin security and app logic.

After changing Worker runtime configuration, build and then regenerate types.

```sh
WRANGLER_LOG_PATH=.wrangler/types.log npx wrangler types worker-configuration.d.ts --config dist/server/wrangler.json --include-env false
```
