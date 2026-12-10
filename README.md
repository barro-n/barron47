# barron47

A self-hostable personal OS foundation for a home server portal. This version
leans into a black-and-white Windows 95-style desktop with movable application
windows, app launch icons, a bottom taskbar, a start menu, and starter apps for
projects, console actions, and system status.

## What is built

- Desktop-style shell with clickable app icons.
- Draggable, focusable, closable, minimizable, and maximizable windows.
- Bottom taskbar with start button, running app buttons, and clock.
- Desktop applications:
  - Projects
  - Console
  - Systems
- Interactive ASCII desktop cat and wallpaper.
- Responsive layout for smaller screens.
- Industrial system font stack for the main UI, with monospace reserved for
  app codes, terminal text, and the ASCII wallpaper.

## Preview

```bash
npm install
npm run dev
```

Then open `http://localhost:3000/`.

## Build

```bash
npm run build
```

The app is built with vinext and can be adapted for your preferred self-hosting
target. Projects and Systems remain front-end placeholders for future server
integrations.

## Quality checks

- `npm run typecheck` checks application and Worker types.
- `npm run lint` checks the maintained source files.
- `npm test` builds the production site and checks server rendering, console
  commands, viewport bounds, and window layering.
- After changing the Worker runtime configuration, regenerate its types with
  `WRANGLER_LOG_PATH=.wrangler/types.log npx wrangler types worker-configuration.d.ts --config dist/server/wrangler.json --include-env false`
  after a build.
