import { buildDeepLinkSearch, parseDeepLink, type DeepLinkState } from "../deep-link.ts";
import { apps, type AppId } from "./apps.ts";
import type { Position } from "./layout.ts";

export type LinkedPane = {
  id: AppId;
  position: Position;
  restore?: Position;
  hidden?: boolean;
};

export type WorkspaceLink = {
  panes: LinkedPane[];
  selections: Partial<Record<AppId, DeepLinkState>>;
};

function parsePosition(value: string | null): Position | undefined {
  if (!value) return undefined;
  if (value === "full" || value === "left" || value === "right" ||
      value === "nw" || value === "ne" || value === "sw" || value === "se") return value;

  const parts = value.split(",");
  if (parts.length !== 4 || parts.some(part => !/^\d{1,5}$/.test(part))) return undefined;
  const [x, y, width, height] = parts.map(Number);
  if (width < 1 || height < 1) return undefined;
  return { x, y, width, height };
}

function encodePosition(position: Position): string {
  if (typeof position === "string") return position;
  return [position.x, position.y, position.width, position.height]
    .map(value => Math.max(0, Math.round(value))).join(",");
}

/** The ordered window list is also the stacking order, from back to front. */
export function parseWorkspaceLink(search: string): WorkspaceLink | undefined {
  const params = new URLSearchParams(search);
  const rawWindows = params.get("windows");
  if (rawWindows === null) return undefined;

  const panes: LinkedPane[] = [];
  const selections: WorkspaceLink["selections"] = {};
  const minimized = new Set((params.get("minimized") ?? "").split(","));
  const selection = parseDeepLink(search);
  for (const name of rawWindows.split(",")) {
    if (!Object.hasOwn(apps, name)) continue;
    const id = name as AppId;
    if (panes.some(pane => pane.id === id)) continue;
    const restore = parsePosition(params.get(id + "-restore"));
    panes.push({
      id,
      position: parsePosition(params.get(id + "-window")) ?? "full",
      ...(restore ? { restore } : {}),
      ...(minimized.has(id) ? { hidden: true } : {}),
    });
    if (id === "reader") selections[id] = { app: id, item: selection.item };
    else if (id === "shelf") selections[id] = { app: id, movie: selection.movie, play: selection.play, t: selection.t };
    else if (id === "news") selections[id] = { app: id, channel: selection.channel, cat: selection.cat };
  }
  return { panes, selections };
}

export function buildWorkspacePath({ panes, selections }: WorkspaceLink): string {
  if (!panes.length) return "/";
  const [only] = panes;
  if (panes.length === 1 && only.position === "full" && !only.hidden && !only.restore) {
    const selection = selections[only.id] ?? { app: only.id };
    return apps[only.id].path + buildDeepLinkSearch(selection, { includeApp: false });
  }

  const params = new URLSearchParams();
  params.set("windows", panes.map(pane => pane.id).join(","));
  const minimized = panes.filter(pane => pane.hidden).map(pane => pane.id);
  if (minimized.length) params.set("minimized", minimized.join(","));
  for (const pane of panes) {
    if (pane.position !== "full") params.set(pane.id + "-window", encodePosition(pane.position));
    if (pane.restore) params.set(pane.id + "-restore", encodePosition(pane.restore));
    const selection = selections[pane.id];
    if (!selection) continue;
    const selectionParams = new URLSearchParams(buildDeepLinkSearch(selection, { includeApp: false }));
    for (const [key, value] of selectionParams) params.set(key, value);
  }
  return "/?" + params.toString();
}
