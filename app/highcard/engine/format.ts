/**
 * Numeric formatting helpers for HighCard scores, targets, chips, and mult.
 * Switches to scientific notation starting at 1e11 (100,000,000,000) so large
 * numbers stay compact and never overflow the sidebar box.
 */
export const SCIENTIFIC_THRESHOLD = 1e11;

export function formatScore(value: number): string {
  if (!Number.isFinite(value)) return "∞";
  const abs = Math.abs(value);
  if (abs >= SCIENTIFIC_THRESHOLD) {
    return value.toExponential(2).replace("+", "");
  }
  return Math.floor(value).toLocaleString("en-US");
}

export function formatMult(value: number): string {
  if (!Number.isFinite(value)) return "∞";
  const abs = Math.abs(value);
  if (abs >= SCIENTIFIC_THRESHOLD) {
    return value.toExponential(2).replace("+", "");
  }
  return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toFixed(1);
}
