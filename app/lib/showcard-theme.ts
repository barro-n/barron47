import type { CSSProperties } from "react";

export const DEFAULT_SHOWCARD_ACCENT = "#6d1a2c";

export function sanitizeShowcardAccent(value: unknown): string | undefined {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim())
    ? value.trim().toLowerCase()
    : undefined;
}

export function showcardAccentStyle(value: unknown): CSSProperties {
  const accent = sanitizeShowcardAccent(value) ?? DEFAULT_SHOWCARD_ACCENT;
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = parseInt(accent.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return {
    "--showcard-accent": accent,
    "--showcard-accent-text": luminance > Math.sqrt(0.05 * 1.05) - 0.05 ? "#000000" : "#ffffff",
  } as CSSProperties;
}
