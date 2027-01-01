export const RAPTOR_VIDEO_RATIO = 16 / 9;

export function resizeRaptorPlayer(
  targetWidth: number,
  targetHeight: number,
  extraWidth: number,
  extraHeight: number,
  maxWidth: number,
  maxHeight: number,
): { w: number; h: number } {
  const ratio = RAPTOR_VIDEO_RATIO;
  const preferredHeight = ((targetWidth - extraWidth) * ratio + targetHeight - extraHeight) / (ratio * ratio + 1);
  const minHeight = Math.max(135, (320 - extraWidth) / ratio, 240 - extraHeight);
  const limit = Math.max(1, Math.min((maxWidth - extraWidth) / ratio, maxHeight - extraHeight));
  const height = Math.min(limit, Math.max(minHeight, preferredHeight));
  return { w: Math.round(height * ratio + extraWidth), h: Math.round(height + extraHeight) };
}
