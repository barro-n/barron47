export type ContrastBoxColors = {
  color: string;
  backgroundColor: string;
  borderColor: string;
};

function parseHexRgb(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    return [r, g, b];
  }
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const LIGHT_BG: [number, number, number] = [241, 245, 249]; // #f1f5f9
const DARK_BG: [number, number, number] = [15, 23, 42]; // #0f172a
const LIGHT_LUM = relativeLuminance(LIGHT_BG);
const DARK_LUM = relativeLuminance(DARK_BG);

/**
 * Given a user's custom name color (hex), returns inline style colors with
 * whichever pill background (light or dark) gives higher WCAG contrast.
 */
export function getContrastBoxColors(
  rawColor: string | null | undefined,
  fallbackColor = "#f8fafc",
): ContrastBoxColors {
  const chosen = rawColor?.trim() || fallbackColor;
  const rgb = parseHexRgb(chosen);
  if (!rgb) {
    return {
      color: chosen,
      backgroundColor: "#0f172a",
      borderColor: "rgba(255, 255, 255, 0.2)",
    };
  }
  const lum = relativeLuminance(rgb);
  const lightRatio = contrastRatio(lum, LIGHT_LUM);
  const darkRatio = contrastRatio(lum, DARK_LUM);
  if (lightRatio >= darkRatio) {
    return {
      color: chosen,
      backgroundColor: "#f1f5f9",
      borderColor: "rgba(15, 23, 42, 0.22)",
    };
  }
  return {
    color: chosen,
    backgroundColor: "#0f172a",
    borderColor: "rgba(255, 255, 255, 0.22)",
  };
}
