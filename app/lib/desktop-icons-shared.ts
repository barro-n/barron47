import type { AppId } from "../workspace/apps";

export type DesktopIconItem = {
  id: string;
  appId: AppId;
  label: string;
  logoUrl: string;
  bgColor: string;
  borderColor: string;
  buttonBg: string;
  buttonText: string;
  enabled: boolean;
};

export const DEFAULT_DESKTOP_ICONS: DesktopIconItem[] = [
  {
    id: "highcard",
    appId: "highcard",
    label: "HIGHCARD",
    logoUrl: "/highcard-logo-v2.png",
    bgColor: "#103022",
    borderColor: "#facc15",
    buttonBg: "#6d1a2c",
    buttonText: "Play Now",
    enabled: true,
  },
  {
    id: "cs2",
    appId: "dust2dm",
    label: "Constant Strike 2",
    logoUrl: "/constant-strike-2-official.png",
    bgColor: "#1c202a",
    borderColor: "#f59e0b",
    buttonBg: "#b45309",
    buttonText: "Play Now",
    enabled: true,
  },
  {
    id: "univision",
    appId: "iptv",
    label: "Univision",
    logoUrl: "/univision/univisiontext.png",
    bgColor: "#2b0d24",
    borderColor: "#ff1ea1",
    buttonBg: "#ff1ea1",
    buttonText: "Watch Live",
    enabled: true,
  },
];
