export type SnowMode = "gentle" | "blizzard" | "off";

export type SnowDriftOptions = {
  binWidth?: number;
  maxHeight?: number;
  warmupSeconds?: number;
  rampSeconds?: number;
  maxAccumulationSeconds?: number;
  meltRate?: number;
};

export type SnowDriftState = {
  width: number;
  binWidth: number;
  maxHeight: number;
  warmupSeconds: number;
  rampSeconds: number;
  maxAccumulationSeconds: number;
  meltRate: number;
  activeSeconds: number;
  heights: Float32Array;
  caps: Float32Array;
  phases: [number, number, number];
  relaxReverse: boolean;
};

const DEPOSIT_KERNEL = [0.22, 0.58, 1, 0.58, 0.22] as const;
const MAX_SLOPE_PER_BIN = 1.6;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function buildCapProfile(
  cols: number,
  maxHeight: number,
  phases: [number, number, number],
  random: () => number,
): Float32Array {
  const caps = new Float32Array(cols);
  const [p1, p2, p3] = phases;
  for (let i = 0; i < cols; i++) {
    const u = cols > 1 ? i / (cols - 1) : 0;
    const wave =
      0.45 * Math.sin(u * Math.PI * 2.4 + p1) +
      0.35 * Math.sin(u * Math.PI * 6.1 + p2) +
      0.2 * Math.sin(u * Math.PI * 13.7 + p3);
    const normalized = clamp((wave + 1) * 0.5, 0, 1);
    const jitter = 0.85 + random() * 0.3;
    caps[i] = clamp(maxHeight * (0.2 + 0.8 * normalized) * jitter, maxHeight * 0.16, maxHeight);
  }
  return caps;
}

/** Create a horizontal heightmap state for natural random snow accumulation. */
export function createSnowDrift(
  width: number,
  options: SnowDriftOptions = {},
  random: () => number = Math.random,
): SnowDriftState {
  const binWidth = Math.max(2, options.binWidth ?? 4);
  const maxHeight = Math.max(4, options.maxHeight ?? 20);
  const warmupSeconds = Math.max(0, options.warmupSeconds ?? 18);
  const rampSeconds = Math.max(0.1, options.rampSeconds ?? 20);
  const maxAccumulationSeconds = Math.max(
    warmupSeconds + rampSeconds + 1,
    options.maxAccumulationSeconds ?? 150,
  );
  const cols = Math.max(1, Math.ceil(Math.max(1, width) / binWidth));
  const phases: [number, number, number] = [
    random() * Math.PI * 2,
    random() * Math.PI * 2,
    random() * Math.PI * 2,
  ];
  return {
    width: Math.max(1, width),
    binWidth,
    maxHeight,
    warmupSeconds,
    rampSeconds,
    maxAccumulationSeconds,
    meltRate: Math.max(0.1, options.meltRate ?? 5),
    activeSeconds: 0,
    heights: new Float32Array(cols),
    caps: buildCapProfile(cols, maxHeight, phases, random),
    phases,
    relaxReverse: false,
  };
}

/** Resize the snow drift heightmap while preserving existing accumulated snow proportionally. */
export function resizeSnowDrift(
  drift: SnowDriftState,
  nextWidth: number,
  random: () => number = Math.random,
): void {
  const clampedWidth = Math.max(1, nextWidth);
  const nextCols = Math.max(1, Math.ceil(clampedWidth / drift.binWidth));
  if (nextCols === drift.heights.length) {
    drift.width = clampedWidth;
    return;
  }

  const prevHeights = drift.heights;
  const nextHeights = new Float32Array(nextCols);
  const prevCols = prevHeights.length;
  for (let i = 0; i < nextCols; i++) {
    const srcIdx = Math.min(prevCols - 1, Math.floor((i / nextCols) * prevCols));
    nextHeights[i] = prevHeights[srcIdx];
  }

  drift.width = clampedWidth;
  drift.heights = nextHeights;
  drift.caps = buildCapProfile(nextCols, drift.maxHeight, drift.phases, random);
}

/** Return the stickiness factor in [0, 1] after the initial sit-on-page delay and before the time cap. */
export function getSnowStickiness(drift: SnowDriftState, mode: SnowMode): number {
  if (mode === "off") return 0;
  const effectiveWarmup = mode === "blizzard" ? drift.warmupSeconds * 0.5 : drift.warmupSeconds;
  if (drift.activeSeconds <= effectiveWarmup || drift.activeSeconds >= drift.maxAccumulationSeconds) {
    return 0;
  }
  const rampIn = clamp((drift.activeSeconds - effectiveWarmup) / drift.rampSeconds, 0, 1);
  const taperWindow = Math.min(24, Math.max(1, (drift.maxAccumulationSeconds - effectiveWarmup) * 0.3));
  const rampOut = clamp((drift.maxAccumulationSeconds - drift.activeSeconds) / taperWindow, 0, 1);
  return rampIn * rampOut;
}

/** Advance drift timers, relax steep slopes, or gently melt snow when turned off. */
export function stepSnowDrift(drift: SnowDriftState, mode: SnowMode, dt: number): void {
  const safeDt = Math.max(0, dt);
  if (mode === "off") {
    let remaining = 0;
    const melt = drift.meltRate * safeDt;
    for (let i = 0; i < drift.heights.length; i++) {
      if (drift.heights[i] > 0) {
        drift.heights[i] = Math.max(0, drift.heights[i] - melt);
        if (drift.heights[i] > remaining) remaining = drift.heights[i];
      }
    }
    if (remaining === 0) {
      drift.activeSeconds = 0;
    }
    return;
  }

  drift.activeSeconds = Math.min(
    drift.maxAccumulationSeconds,
    drift.activeSeconds + safeDt * (mode === "blizzard" ? 1.5 : 1),
  );

  const cols = drift.heights.length;
  if (cols < 2) return;

  // Alternate sweep direction each frame so avalanche settling has no horizontal bias.
  const start = drift.relaxReverse ? cols - 2 : 0;
  const end = drift.relaxReverse ? -1 : cols - 1;
  const step = drift.relaxReverse ? -1 : 1;
  drift.relaxReverse = !drift.relaxReverse;

  for (let i = start; i !== end; i += step) {
    const a = drift.heights[i];
    const b = drift.heights[i + 1];
    const diff = a - b;
    if (diff > MAX_SLOPE_PER_BIN) {
      const shift = (diff - MAX_SLOPE_PER_BIN) * 0.35;
      drift.heights[i] = a - shift;
      drift.heights[i + 1] = Math.min(drift.caps[i + 1], b + shift);
    } else if (-diff > MAX_SLOPE_PER_BIN) {
      const shift = (-diff - MAX_SLOPE_PER_BIN) * 0.35;
      drift.heights[i + 1] = b - shift;
      drift.heights[i] = Math.min(drift.caps[i], a + shift);
    }
  }
}

/** Deposit a landing snowflake into nearby columns if snow has warmed up. */
export function depositSnowflake(
  drift: SnowDriftState,
  x: number,
  radius: number,
  mode: SnowMode,
  random: () => number = Math.random,
): boolean {
  const stickiness = getSnowStickiness(drift, mode);
  if (stickiness <= 0) return false;

  const cols = drift.heights.length;
  const center = clamp(Math.floor(x / drift.binWidth), 0, cols - 1);
  const modeMult = mode === "blizzard" ? 1.55 : 1.05;
  const widthScale = clamp(drift.width / 550, 0.45, 2.2);
  const baseDeposit = Math.max(0.5, radius) * modeMult * stickiness * widthScale * (0.75 + random() * 0.5);

  let deposited = false;
  for (let offset = -2; offset <= 2; offset++) {
    const idx = center + offset;
    if (idx < 0 || idx >= cols) continue;
    const cap = Math.min(drift.maxHeight, drift.caps[idx] * (mode === "blizzard" ? 1.08 : 1));
    const current = drift.heights[idx];
    if (current >= cap) continue;
    const headroom = Math.pow(clamp((cap - current) / cap, 0, 1), 0.7);
    const delta = baseDeposit * DEPOSIT_KERNEL[offset + 2] * headroom;
    if (delta > 0) {
      drift.heights[idx] = Math.min(cap, current + delta);
      deposited = true;
    }
  }
  return deposited;
}

/** Fill every column of the drift to its natural cap profile. */
export function fillSnowDriftToMax(drift: SnowDriftState): void {
  for (let i = 0; i < drift.heights.length; i++) {
    drift.heights[i] = drift.caps[i];
  }
  drift.activeSeconds = drift.maxAccumulationSeconds;
}

/** Return true when the snow drift has accumulated to its maximum extent. */
export function isSnowDriftMaxed(drift: SnowDriftState): boolean {
  const cols = drift.heights.length;
  if (cols === 0) return false;
  if (drift.activeSeconds >= drift.maxAccumulationSeconds) return true;
  let totalH = 0;
  let totalCap = 0;
  for (let i = 0; i < cols; i++) {
    totalH += drift.heights[i];
    totalCap += drift.caps[i];
  }
  return totalCap > 0 && totalH / totalCap >= 0.9;
}

/** Return the Y coordinate of the snow surface at horizontal position x. */
export function getSnowSurfaceY(drift: SnowDriftState, x: number, canvasHeight: number): number {
  const cols = drift.heights.length;
  const idx = clamp(Math.floor(x / drift.binWidth), 0, cols - 1);
  return canvasHeight - drift.heights[idx];
}

export type SnowDriftPalette = {
  subtle: string;
  body: string;
  crest: string;
};

const DEFAULT_SNOW_PALETTE: SnowDriftPalette = {
  subtle: "rgba(255, 255, 255, 0.45)",
  body: "rgba(218, 228, 240, 0.68)",
  crest: "rgba(255, 255, 255, 0.9)",
};

/** Render the accumulated snowdrift along the bottom edge of a 2D canvas. */
export function drawSnowDrift(
  ctx: CanvasRenderingContext2D,
  drift: SnowDriftState,
  canvasHeight: number,
  palette: SnowDriftPalette = DEFAULT_SNOW_PALETTE,
): void {
  const cols = drift.heights.length;
  const bw = drift.binWidth;

  for (let i = 0; i < cols; i++) {
    const h = drift.heights[i];
    if (h < 0.35) continue;

    const x = i * bw;
    const drawW = i === cols - 1 ? Math.max(bw, drift.width - x) : bw;

    if (h < 1.4) {
      ctx.fillStyle = palette.subtle;
      ctx.fillRect(x, canvasHeight - 1, drawW, 1);
      continue;
    }

    const bodyH = Math.round(h);
    const topY = canvasHeight - bodyH;
    ctx.fillStyle = palette.body;
    ctx.fillRect(x, topY, drawW, bodyH);

    const crestH = Math.min(2, bodyH);
    ctx.fillStyle = palette.crest;
    ctx.fillRect(x, topY, drawW, crestH);
  }
}
