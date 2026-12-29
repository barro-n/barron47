"use client";

import type { CSSProperties } from "react";
import type { RoleBadgeData } from "@/app/lib/roles-store";

export function RoleBadge({
  role,
  size = "sm",
  style,
}: {
  role: RoleBadgeData | null | undefined;
  size?: "xs" | "sm" | "md";
  style?: CSSProperties;
}) {
  if (!role || !role.name) return null;

  const isOutline = role.style === "outline";
  const isRainbow = Boolean(role.rainbow);
  const borderColor = role.borderColor || role.color;
  const radius = role.style === "tag" ? "2px" : "999px";
  const fontSize = size === "xs" ? "9px" : size === "md" ? "11px" : "9.5px";
  const padding =
    size === "xs" ? "1px 4px" : size === "md" ? "2px 8px" : "1px 5px";

  const rainbowClass = isRainbow
    ? isOutline
      ? "role-badge-rainbow-outline"
      : "role-badge-rainbow"
    : undefined;

  return (
    <span
      title={role.name}
      className={rainbowClass}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "3px",
        padding,
        borderRadius: radius,
        fontSize,
        lineHeight: 1.25,
        letterSpacing: role.uppercase ? "0.05em" : "0.01em",
        fontWeight: role.bold ? 800 : 500,
        textTransform: role.uppercase ? "uppercase" : "none",
        ...(isRainbow
          ? isOutline
            ? { border: `1px solid ${borderColor}` }
            : { color: role.textColor, border: `1px solid rgba(255, 255, 255, 0.35)` }
          : {
              background: isOutline ? "transparent" : role.color,
              color: isOutline ? role.color : role.textColor,
              border: `1px solid ${borderColor}`,
            }),
        whiteSpace: "nowrap",
        verticalAlign: "middle",
        flexShrink: 0,
        ...style,
      }}
    >
      {role.icon ? <span aria-hidden="true">{role.icon}</span> : null}
      <span>{role.name}</span>
    </span>
  );
}
