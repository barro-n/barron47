import { parseDeepLink } from "../deep-link";
import { apps, type AppId } from "./apps";
import Workspace from "./Workspace";
import { parseWorkspaceLink } from "./workspace-link";

export type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function Entry({ searchParams, app }: PageProps & { app?: AppId }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries((await searchParams) ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) params.set(key, first);
  }
  const workspaceLink = parseWorkspaceLink(params.toString());
  if (workspaceLink) return <Workspace workspaceLink={workspaceLink} />;
  const state = parseDeepLink(params.toString());
  const target = app ?? state.app;
  const start = target && Object.hasOwn(apps, target) ? (target as AppId) : undefined;
  return (
    <Workspace
      start={start}
      initialLink={
        start
          ? { ...state, app: start, key: 1 }
          : undefined
      }
    />
  );
}
