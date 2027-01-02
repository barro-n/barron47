export type AppMeta = {
  section: string;
  name: string;
  group: string;
  path: string;
  /** When true, only visible to signed-in admins with Development Mode enabled. */
  devOnly?: boolean;
};

export const apps = {
  reader: {
    section: "Applications",
    name: "The Cartesian Intercept",
    group: "Read",
    path: "/intercept",
  },
  tetris: { section: "Utilities", name: "Tetris", group: "Play", path: "/tetris" },
  highcard: {
    section: "Utilities",
    name: "HIGHCARD",
    group: "Play",
    path: "/highcard",
  },
  typesite: { section: "Utilities", name: "TypeSite", group: "Type", path: "/typesite" },
  canvas: { section: "Applications", name: "Canvas", group: "Draw", path: "/canvas" },
  barrongpt: {
    section: "Applications",
    name: "barronGPT",
    group: "Chat",
    path: "/barrongpt",
  },
  dust2dm: {
    section: "Utilities",
    name: "Constant Strike 2",
    group: "Play",
    path: "/dm",
  },
  iptv: {
    section: "Applications",
    name: "Univision",
    group: "Media",
    path: "/iptv",
  },
  vig: {
    section: "Applications",
    name: "VIG",
    group: "Play",
    path: "/vig",
  },
  multivision: {
    section: "Applications",
    name: "Multivision",
    group: "Media",
    path: "/multivision",
  },
  shop: {
    section: "System",
    name: "Shop",
    group: "System",
    path: "/shop",
    devOnly: true,
  },
} satisfies Record<string, AppMeta>;
export type AppId = keyof typeof apps;
export const ids = Object.keys(apps) as AppId[];

export function isDevOnlyApp(id: AppId): boolean {
  return Boolean((apps[id] as AppMeta).devOnly);
}
