export const apps = {
  reader: {
    section: "Applications",
    name: "The Cartesian Intercept",
    group: "Read",
    path: "/intercept",
  },
  shelf: { section: "Applications", name: "Shelf", group: "Media", path: "/shelf" },
  news: { section: "Applications", name: "Wire", group: "Live", path: "/wire" },
  tetris: { section: "Utilities", name: "Tetris", group: "Play", path: "/tetris" },
  typesite: { section: "Utilities", name: "TypeSite", group: "Type", path: "/typesite" },
  canvas: { section: "Applications", name: "Canvas", group: "Draw", path: "/canvas" },
};
export type AppId = keyof typeof apps;
export const ids = Object.keys(apps) as AppId[];
