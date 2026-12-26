import * as THREE from "three";
import type { MaterialId } from "./types.ts";

export interface TextureLibrary {
  materials: Record<MaterialId, THREE.MeshStandardMaterial>;
  skyTexture: THREE.CanvasTexture;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG & seamless tileable 2D value noise
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = x * 374761393 + y * 668265263 + seed * 1442695041;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function tileableNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);

  const n00 = hash2D(x0, y0, period, seed);
  const n10 = hash2D(x0 + 1, y0, period, seed);
  const n01 = hash2D(x0, y0 + 1, period, seed);
  const n11 = hash2D(x0 + 1, y0 + 1, period, seed);

  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function tileableFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let value = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    value += tileableNoise(u, v, period, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return value / norm;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context for procedural texture.");
  }
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  maxAnisotropy: number,
  wrap = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.max(1, Math.min(maxAnisotropy, 8));
  tex.needsUpdate = true;
  return tex;
}

interface PbrMaps {
  albedo: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
}

const TEX_SIZE = 512;

// ---------------------------------------------------------------------------
// 1. sandstone_wall: warm desert limestone blocks with mortar & dust wear
// ---------------------------------------------------------------------------
function generateSandstoneWall(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const rows = 8;
  const cols = 4;
  const mortarWidth = 0.022;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = Math.floor(v * rows);
    const rv = v * rows - row;
    const stagger = (row % 2) * 0.5;
    // Lower dust darkening & slight top edge wear
    const lowerDust = Math.pow(Math.max(0, v - 0.62) / 0.38, 1.5);
    const topWear = Math.pow(Math.max(0, 0.14 - v) / 0.14, 1.6);

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const su = (u * cols + stagger) % cols;
      const col = Math.floor(su);
      const cu = su - col;

      const blockHash = hash2D(col, row, 16, 101);
      const blockTint = (blockHash - 0.5) * 26;
      const nFine = tileableFbm(u, v, 16, 3, 211);
      const nMacro = tileableFbm(u, v, 4, 3, 307);
      const strata = Math.sin(v * Math.PI * 22 + nMacro * 3.5) * 4.5;

      // Slightly irregular mortar edge
      const jitter = (nFine - 0.5) * 0.018;
      const distY = Math.min(rv, 1 - rv) + jitter;
      const distX = Math.min(cu, 1 - cu) * 0.5 + jitter;
      const isMortar = distY < mortarWidth * 1.4 || distX < mortarWidth;

      let r: number;
      let g: number;
      let b: number;
      let hVal: number;
      let roughVal: number;

      if (isMortar) {
        const m = 0.85 + nFine * 0.15;
        r = 166 * m;
        g = 142 * m;
        b = 112 * m;
        hVal = 65 + nFine * 25;
        roughVal = 240;
      } else {
        // Warm desert limestone (#d9c3a0 / #cbb08a / #bfa078)
        const base = nMacro * 18 - 9 + strata + blockTint + (nFine - 0.5) * 14;
        r = 211 + base - lowerDust * 18 + topWear * 10;
        g = 186 + base * 0.9 - lowerDust * 20 + topWear * 8;
        b = 149 + base * 0.78 - lowerDust * 22 + topWear * 6;

        // Subtle bevel near mortar edge
        const edgeFactor = Math.min(1, Math.min(distY / (mortarWidth * 3.2), distX / (mortarWidth * 2.2)));
        r -= (1 - edgeFactor) * 18;
        g -= (1 - edgeFactor) * 16;
        b -= (1 - edgeFactor) * 12;

        hVal = 135 + edgeFactor * 60 + (nFine - 0.5) * 42 + blockHash * 22;
        roughVal = 195 + (nFine - 0.5) * 35 + lowerDust * 25;
      }

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(hVal);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(roughVal);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Tiny plaster chips & grit speckles
  const rand = mulberry32(4201);
  for (let i = 0; i < 65; i++) {
    const px = rand() * TEX_SIZE;
    const py = rand() * TEX_SIZE;
    const rx = 2 + rand() * 7;
    const ry = 1.5 + rand() * 5;
    const bright = rand() > 0.45;
    aCtx.fillStyle = bright ? "rgba(232, 214, 182, 0.28)" : "rgba(148, 120, 86, 0.24)";
    aCtx.beginPath();
    aCtx.ellipse(px, py, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    aCtx.fill();

    bCtx.fillStyle = bright ? "rgba(100,100,100,0.45)" : "rgba(215,215,215,0.35)";
    bCtx.beginPath();
    bCtx.ellipse(px, py, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    bCtx.fill();
  }

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 2. sandstone_plaster: warm cream stucco with terracotta wainscot trim
// ---------------------------------------------------------------------------
function generateSandstonePlaster(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const isTrimBand = v > 0.78 && v < 0.805;
    const isWainscot = v >= 0.805;

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const nFine = tileableFbm(u, v, 24, 3, 503);
      const nMacro = tileableFbm(u, v, 6, 3, 617);
      const trowel = (nMacro - 0.5) * 18 + (nFine - 0.5) * 12;

      let r: number;
      let g: number;
      let b: number;
      let hVal = 155 + (nFine - 0.5) * 48 + (nMacro - 0.5) * 24;
      let roughVal = 212 + (nFine - 0.5) * 28;

      if (isTrimBand) {
        r = 168 + trowel * 0.5;
        g = 112 + trowel * 0.4;
        b = 78 + trowel * 0.35;
        hVal = 195 + (nFine - 0.5) * 20;
        roughVal = 205;
      } else if (isWainscot) {
        const bottomDirt = Math.pow((v - 0.805) / 0.195, 1.4);
        r = 198 + trowel * 0.7 - bottomDirt * 24;
        g = 156 + trowel * 0.65 - bottomDirt * 22;
        b = 118 + trowel * 0.55 - bottomDirt * 18;
        roughVal = 225 + bottomDirt * 15;
      } else {
        // Warm cream stucco (#e5d5b7)
        r = 229 + trowel;
        g = 213 + trowel * 0.92;
        b = 183 + trowel * 0.82;
      }

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(hVal);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(roughVal);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle hairline plaster cracks
  const rand = mulberry32(7331);
  aCtx.strokeStyle = "rgba(130, 108, 82, 0.22)";
  bCtx.strokeStyle = "rgba(80, 80, 80, 0.35)";
  for (let i = 0; i < 6; i++) {
    let cx = rand() * TEX_SIZE;
    let cy = rand() * TEX_SIZE * 0.72;
    aCtx.lineWidth = 1;
    bCtx.lineWidth = 1.2;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (rand() - 0.5) * 24;
      cy += rand() * 18;
      aCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 3. dust_ground: compacted sandy stone & dusty dirt with cobblestone hints
// ---------------------------------------------------------------------------
function generateDustGround(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const stoneGrid = 8;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const nMacro = tileableFbm(u, v, 4, 3, 809);
      const nMid = tileableFbm(u, v, 12, 3, 919);
      const nFine = tileableNoise(u, v, 64, 1013);
      const sandDrift = Math.sin((u * 3 + v * 1.5 + nMacro * 1.4) * Math.PI * 2) * 0.5 + 0.5;

      // Subtle buried cobblestones peeking through compacted dust
      const row = Math.floor(v * stoneGrid);
      const rv = v * stoneGrid - row;
      const su = (u * stoneGrid + (row % 2) * 0.5) % stoneGrid;
      const col = Math.floor(su);
      const cu = su - col;
      const stoneMask = nMacro > 0.44 ? 1 - Math.min(1, Math.hypot(cu - 0.5, rv - 0.5) * 2.1) : 0;
      const stoneSeam = Math.min(cu, 1 - cu, rv, 1 - rv) < 0.06;
      const stoneHash = hash2D(col, row, stoneGrid, 1117);

      // Base warm sun-baked sand (#c8ae84 / #bfa174)
      let r = 196 + (nMid - 0.5) * 26 + (nFine - 0.5) * 18 + sandDrift * 8;
      let g = 169 + (nMid - 0.5) * 23 + (nFine - 0.5) * 16 + sandDrift * 7;
      let b = 127 + (nMid - 0.5) * 19 + (nFine - 0.5) * 13 + sandDrift * 5;

      let hVal = 122 + (nMid - 0.5) * 44 + (nFine - 0.5) * 28;
      let roughVal = 228 + (nFine - 0.5) * 22;

      if (stoneMask > 0.1) {
        const sStrength = stoneMask * (stoneSeam ? 0.15 : 0.48);
        const sTone = (stoneHash - 0.5) * 22;
        r = r * (1 - sStrength) + (182 + sTone) * sStrength;
        g = g * (1 - sStrength) + (158 + sTone * 0.9) * sStrength;
        b = b * (1 - sStrength) + (122 + sTone * 0.78) * sStrength;
        hVal += sStrength * 42;
        roughVal -= sStrength * 28;
      }

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(hVal);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(roughVal);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Fine pebble grit dots
  const rand = mulberry32(2207);
  for (let i = 0; i < 420; i++) {
    const px = rand() * TEX_SIZE;
    const py = rand() * TEX_SIZE;
    const rad = 0.8 + rand() * 1.8;
    aCtx.fillStyle = rand() > 0.5 ? "rgba(130, 104, 72, 0.35)" : "rgba(224, 200, 160, 0.32)";
    aCtx.fillRect(px, py, rad, rad);
  }

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 4. crate_wood: iconic Dust II wooden bomb-site crates with cross-brace
// ---------------------------------------------------------------------------
function generateCrateWood(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  // Base horizontal planks
  const planks = 6;
  const plankH = TEX_SIZE / planks;
  const rand = mulberry32(3191);

  for (let i = 0; i < planks; i++) {
    const y0 = i * plankH;
    const tone = (rand() - 0.5) * 20;
    const r = clampByte(158 + tone);
    const g = clampByte(115 + tone * 0.78);
    const b = clampByte(70 + tone * 0.55);
    aCtx.fillStyle = `rgb(${r},${g},${b})`;
    aCtx.fillRect(0, y0, TEX_SIZE, plankH);

    bCtx.fillStyle = "rgb(145,145,145)";
    bCtx.fillRect(0, y0, TEX_SIZE, plankH);

    rCtx.fillStyle = "rgb(198,198,198)";
    rCtx.fillRect(0, y0, TEX_SIZE, plankH);

    // Wood grain streaks
    for (let s = 0; s < 18; s++) {
      const sy = y0 + rand() * plankH;
      const alpha = 0.08 + rand() * 0.14;
      aCtx.strokeStyle = rand() > 0.5 ? `rgba(88, 56, 28, ${alpha})` : `rgba(196, 152, 98, ${alpha * 0.8})`;
      aCtx.lineWidth = 1 + rand() * 2;
      aCtx.beginPath();
      aCtx.moveTo(0, sy);
      aCtx.bezierCurveTo(
        TEX_SIZE * 0.33,
        sy + (rand() - 0.5) * 8,
        TEX_SIZE * 0.66,
        sy + (rand() - 0.5) * 8,
        TEX_SIZE,
        sy + (rand() - 0.5) * 5,
      );
      aCtx.stroke();

      bCtx.strokeStyle = `rgba(120,120,120,${alpha})`;
      bCtx.beginPath();
      bCtx.moveTo(0, sy);
      bCtx.lineTo(TEX_SIZE, sy);
      bCtx.stroke();
    }

    // Dark plank seam
    aCtx.fillStyle = "rgba(42, 26, 12, 0.75)";
    aCtx.fillRect(0, y0, TEX_SIZE, 3);
    aCtx.fillStyle = "rgba(210, 168, 114, 0.2)";
    aCtx.fillRect(0, y0 + 3, TEX_SIZE, 2);

    bCtx.fillStyle = "rgb(55,55,55)";
    bCtx.fillRect(0, y0, TEX_SIZE, 4);
  }

  // Subtle industrial stencil hazard stripes near bottom plank
  aCtx.save();
  aCtx.globalAlpha = 0.22;
  aCtx.fillStyle = "#2b2218";
  aCtx.fillRect(68, TEX_SIZE - 118, 120, 14);
  aCtx.fillStyle = "#d4a448";
  for (let i = 0; i < 6; i++) {
    aCtx.fillRect(74 + i * 20, TEX_SIZE - 118, 9, 14);
  }
  aCtx.restore();

  // Diagonal cross-brace frame
  const drawFrameBeam = (drawFn: (ctx: CanvasRenderingContext2D) => void) => {
    aCtx.save();
    aCtx.fillStyle = "#7d5631";
    aCtx.strokeStyle = "#422a14";
    aCtx.lineWidth = 4;
    drawFn(aCtx);
    aCtx.restore();

    bCtx.save();
    bCtx.fillStyle = "rgb(220,220,220)";
    bCtx.strokeStyle = "rgb(75,75,75)";
    bCtx.lineWidth = 4;
    drawFn(bCtx);
    bCtx.restore();

    rCtx.save();
    rCtx.fillStyle = "rgb(185,185,185)";
    drawFn(rCtx);
    rCtx.restore();
  };

  // Diagonal brace
  drawFrameBeam((ctx) => {
    ctx.beginPath();
    ctx.moveTo(42, 72);
    ctx.lineTo(86, 42);
    ctx.lineTo(TEX_SIZE - 42, TEX_SIZE - 72);
    ctx.lineTo(TEX_SIZE - 86, TEX_SIZE - 42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // Outer bevel frame borders
  const border = 46;
  drawFrameBeam((ctx) => {
    ctx.fillRect(0, 0, TEX_SIZE, border);
    ctx.strokeRect(2, 2, TEX_SIZE - 4, border - 2);
    ctx.fillRect(0, TEX_SIZE - border, TEX_SIZE, border);
    ctx.strokeRect(2, TEX_SIZE - border, TEX_SIZE - 4, border - 2);
    ctx.fillRect(0, border, border, TEX_SIZE - border * 2);
    ctx.strokeRect(2, border, border - 2, TEX_SIZE - border * 2);
    ctx.fillRect(TEX_SIZE - border, border, border, TEX_SIZE - border * 2);
    ctx.strokeRect(TEX_SIZE - border, border, border - 2, TEX_SIZE - border * 2);
  });

  // Highlight inner bevel edges for crisp readability
  aCtx.strokeStyle = "rgba(218, 178, 126, 0.25)";
  aCtx.lineWidth = 2;
  aCtx.strokeRect(border + 2, border + 2, TEX_SIZE - border * 2 - 4, TEX_SIZE - border * 2 - 4);

  // Corner nail heads
  const nails: Array<[number, number]> = [
    [22, 22], [TEX_SIZE - 22, 22],
    [22, TEX_SIZE - 22], [TEX_SIZE - 22, TEX_SIZE - 22],
    [TEX_SIZE * 0.5, 22], [TEX_SIZE * 0.5, TEX_SIZE - 22],
    [22, TEX_SIZE * 0.5], [TEX_SIZE - 22, TEX_SIZE * 0.5],
    [76, 76], [TEX_SIZE - 76, TEX_SIZE - 76],
  ];
  for (const [nx, ny] of nails) {
    aCtx.fillStyle = "#2b241d";
    aCtx.beginPath();
    aCtx.arc(nx, ny, 4.5, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.fillStyle = "rgba(180, 165, 145, 0.45)";
    aCtx.beginPath();
    aCtx.arc(nx - 1.2, ny - 1.2, 1.5, 0, Math.PI * 2);
    aCtx.fill();

    bCtx.fillStyle = "rgb(250,250,250)";
    bCtx.beginPath();
    bCtx.arc(nx, ny, 5, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Slight weathered bottom grime
  const grime = aCtx.createLinearGradient(0, TEX_SIZE * 0.72, 0, TEX_SIZE);
  grime.addColorStop(0, "rgba(40, 28, 14, 0)");
  grime.addColorStop(1, "rgba(40, 28, 14, 0.28)");
  aCtx.fillStyle = grime;
  aCtx.fillRect(0, TEX_SIZE * 0.72, TEX_SIZE, TEX_SIZE * 0.28);

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 5. metal_door: olive-slate CS:GO double doors with rivets & rust streaks
// ---------------------------------------------------------------------------
function generateMetalDoor(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  // Base olive-slate brushed metal (#55605a / #47524c)
  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const nMacro = tileableFbm(u, v, 6, 3, 4409);
      const nBrush = tileableNoise(u * 0.4, v * 4, 32, 4441);
      const grain = (nMacro - 0.5) * 18 + (nBrush - 0.5) * 10;

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(82 + grain);
      aImg.data[idx + 1] = clampByte(93 + grain);
      aImg.data[idx + 2] = clampByte(87 + grain);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(145 + (nBrush - 0.5) * 20);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(138 + (nMacro - 0.5) * 48);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Two recessed vertical panels per door texture
  const panels = [
    { x: 26, y: 26, w: 204, h: 460 },
    { x: 282, y: 26, w: 204, h: 460 },
  ];
  for (const p of panels) {
    aCtx.strokeStyle = "rgba(30, 35, 32, 0.72)";
    aCtx.lineWidth = 6;
    aCtx.strokeRect(p.x, p.y, p.w, p.h);

    aCtx.fillStyle = "rgba(62, 71, 66, 0.35)";
    aCtx.fillRect(p.x + 18, p.y + 22, p.w - 36, 190);
    aCtx.fillRect(p.x + 18, p.y + 236, p.w - 36, 200);
    aCtx.strokeStyle = "rgba(128, 140, 134, 0.25)";
    aCtx.lineWidth = 2;
    aCtx.strokeRect(p.x + 18, p.y + 22, p.w - 36, 190);
    aCtx.strokeRect(p.x + 18, p.y + 236, p.w - 36, 200);

    bCtx.strokeStyle = "rgb(75,75,75)";
    bCtx.lineWidth = 7;
    bCtx.strokeRect(p.x, p.y, p.w, p.h);

    // Rivets along outer edge of each panel
    for (let ry = p.y + 16; ry < p.y + p.h; ry += 38) {
      for (const rx of [p.x + 9, p.x + p.w - 9]) {
        aCtx.fillStyle = "#363d39";
        aCtx.beginPath();
        aCtx.arc(rx, ry, 3.2, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.fillStyle = "rgba(170,180,174,0.45)";
        aCtx.beginPath();
        aCtx.arc(rx - 0.8, ry - 0.8, 1.2, 0, Math.PI * 2);
        aCtx.fill();

        bCtx.fillStyle = "rgb(240,240,240)";
        bCtx.beginPath();
        bCtx.arc(rx, ry, 3.6, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  // Center double-door seam
  aCtx.fillStyle = "#1d221f";
  aCtx.fillRect(TEX_SIZE / 2 - 4, 0, 8, TEX_SIZE);
  bCtx.fillStyle = "rgb(20,20,20)";
  bCtx.fillRect(TEX_SIZE / 2 - 5, 0, 10, TEX_SIZE);

  // Door handles / lock plates
  for (const hx of [TEX_SIZE / 2 - 28, TEX_SIZE / 2 + 16]) {
    aCtx.fillStyle = "#323834";
    aCtx.fillRect(hx, 250, 12, 46);
    aCtx.fillStyle = "#8a928d";
    aCtx.fillRect(hx + 3, 260, 6, 26);
    bCtx.fillStyle = "rgb(235,235,235)";
    bCtx.fillRect(hx, 250, 12, 46);
  }

  // Subtle rust streaks near bottom
  const rand = mulberry32(5501);
  for (let i = 0; i < 24; i++) {
    const rx = rand() * TEX_SIZE;
    const rh = 30 + rand() * 110;
    const rw = 4 + rand() * 14;
    const grad = aCtx.createLinearGradient(0, TEX_SIZE - rh, 0, TEX_SIZE);
    grad.addColorStop(0, "rgba(116, 66, 36, 0)");
    grad.addColorStop(1, `rgba(112, 62, 32, ${0.18 + rand() * 0.24})`);
    aCtx.fillStyle = grad;
    aCtx.fillRect(rx, TEX_SIZE - rh, rw, rh);

    rCtx.fillStyle = "rgba(235,235,235,0.45)";
    rCtx.fillRect(rx, TEX_SIZE - rh * 0.7, rw, rh * 0.7);
  }

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 6. tile_floor: warm interior tunnel stone tiles with dusty grout
// ---------------------------------------------------------------------------
function generateTileFloor(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const tiles = 4;
  const grout = 0.024;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const ty = Math.floor(v * tiles);
    const fv = v * tiles - ty;

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const tx = Math.floor(u * tiles);
      const fu = u * tiles - tx;

      const tHash = hash2D(tx, ty, tiles, 6007);
      const nFine = tileableFbm(u, v, 16, 3, 6037);
      const isGrout = Math.min(fu, 1 - fu, fv, 1 - fv) < grout;

      let r: number;
      let g: number;
      let b: number;
      let hVal: number;
      let roughVal: number;

      if (isGrout) {
        r = 128 + (nFine - 0.5) * 18;
        g = 116 + (nFine - 0.5) * 16;
        b = 98 + (nFine - 0.5) * 14;
        hVal = 65;
        roughVal = 242;
      } else {
        const checker = (tx + ty) % 2 === 0 ? 8 : -8;
        const delta = checker + (tHash - 0.5) * 20 + (nFine - 0.5) * 20;
        // #9e917e / #857968
        r = 148 + delta;
        g = 136 + delta * 0.92;
        b = 118 + delta * 0.85;
        hVal = 158 + (nFine - 0.5) * 32;
        roughVal = 178 + (nFine - 0.5) * 40;
      }

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(hVal);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(roughVal);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 7. terracotta_roof: warm clay barrel tiles (#a85d3c / #8c482c)
// ---------------------------------------------------------------------------
function generateTerracottaRoof(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  const rows = 8;
  const cols = 10;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = Math.floor(v * rows);
    const rv = v * rows - row;
    const lipShadow = rv > 0.84 ? (rv - 0.84) / 0.16 : 0;

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const su = (u * cols + (row % 2) * 0.5) % cols;
      const col = Math.floor(su);
      const cu = su - col;

      const arch = Math.sin(cu * Math.PI);
      const tHash = hash2D(col, row, 16, 7001);
      const nFine = tileableFbm(u, v, 16, 2, 7039);

      const shade = (arch - 0.5) * 44 - lipShadow * 52 + (tHash - 0.5) * 26 + (nFine - 0.5) * 14;
      const r = 160 + shade;
      const g = 88 + shade * 0.62;
      const b = 56 + shade * 0.45;

      const hVal = 70 + arch * 145 - lipShadow * 60 + (nFine - 0.5) * 18;
      const roughVal = 205 + (nFine - 0.5) * 30 + lipShadow * 25;

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(hVal);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(roughVal);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 8. concrete_trim: weathered sandstone-concrete (#b5a894)
// ---------------------------------------------------------------------------
function generateConcreteTrim(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const seam = v < 0.014 || v > 0.986 || Math.abs(v - 0.5) < 0.008;

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const nMacro = tileableFbm(u, v, 6, 3, 8111);
      const nFine = tileableNoise(u, v, 64, 8147);
      const delta = (nMacro - 0.5) * 20 + (nFine - 0.5) * 14 - (seam ? 22 : 0);

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(181 + delta);
      aImg.data[idx + 1] = clampByte(168 + delta * 0.94);
      aImg.data[idx + 2] = clampByte(148 + delta * 0.88);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(148 + (nFine - 0.5) * 45 - (seam ? 68 : 0));
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(214 + (nFine - 0.5) * 26);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 9. asphalt_dark: shaded tunnel asphalt/stone (#5c5852)
// ---------------------------------------------------------------------------
function generateAsphaltDark(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const rImg = rCtx.createImageData(TEX_SIZE, TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const nMacro = tileableFbm(u, v, 5, 3, 9001);
      const nFine = tileableNoise(u, v, 64, 9043);
      const speck = (nFine - 0.5) * 26 + (nMacro - 0.5) * 18;
      // Subtle dusty patch
      const dust = Math.max(0, nMacro - 0.56) * 28;

      const idx = (y * TEX_SIZE + x) * 4;
      aImg.data[idx] = clampByte(92 + speck + dust);
      aImg.data[idx + 1] = clampByte(88 + speck + dust * 0.88);
      aImg.data[idx + 2] = clampByte(82 + speck + dust * 0.72);
      aImg.data[idx + 3] = 255;

      const bByte = clampByte(130 + (nFine - 0.5) * 70);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      const rByte = clampByte(226 + (nFine - 0.5) * 24);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// 10. spawn_gate: dark iron barred grate with subtle amber/red warning strip
// ---------------------------------------------------------------------------
function generateSpawnGate(): PbrMaps {
  const [albedo, aCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [bump, bCtx] = createCanvas(TEX_SIZE, TEX_SIZE);
  const [roughness, rCtx] = createCanvas(TEX_SIZE, TEX_SIZE);

  // Dark backing behind grate
  aCtx.fillStyle = "#181414";
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = "rgb(30,30,30)";
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = "rgb(235,235,235)";
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Subtle warm ember/warning glow bleeding behind the bars
  const glow = aCtx.createLinearGradient(0, 0, 0, TEX_SIZE);
  glow.addColorStop(0, "rgba(180, 56, 24, 0.25)");
  glow.addColorStop(0.5, "rgba(120, 28, 16, 0.42)");
  glow.addColorStop(1, "rgba(210, 88, 22, 0.3)");
  aCtx.fillStyle = glow;
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Horizontal iron crossbars
  for (const hy of [36, 172, 340, 476]) {
    aCtx.fillStyle = "#34373a";
    aCtx.fillRect(0, hy - 14, TEX_SIZE, 28);
    aCtx.fillStyle = "#52575c";
    aCtx.fillRect(0, hy - 14, TEX_SIZE, 4);

    bCtx.fillStyle = "rgb(190,190,190)";
    bCtx.fillRect(0, hy - 14, TEX_SIZE, 28);
    rCtx.fillStyle = "rgb(125,125,125)";
    rCtx.fillRect(0, hy - 14, TEX_SIZE, 28);
  }

  // Vertical iron bars
  const barCount = 8;
  const step = TEX_SIZE / barCount;
  for (let i = 0; i < barCount; i++) {
    const bx = i * step + step * 0.5 - 10;
    const barGrad = aCtx.createLinearGradient(bx, 0, bx + 20, 0);
    barGrad.addColorStop(0, "#1f2225");
    barGrad.addColorStop(0.45, "#4c5157");
    barGrad.addColorStop(1, "#1e2023");
    aCtx.fillStyle = barGrad;
    aCtx.fillRect(bx, 0, 20, TEX_SIZE);

    bCtx.fillStyle = "rgb(235,235,235)";
    bCtx.fillRect(bx, 0, 20, TEX_SIZE);
    rCtx.fillStyle = "rgb(110,110,110)";
    rCtx.fillRect(bx, 0, 20, TEX_SIZE);
  }

  // Top amber/red hazard stripe strip
  aCtx.save();
  aCtx.beginPath();
  aCtx.rect(0, 0, TEX_SIZE, 26);
  aCtx.clip();
  aCtx.fillStyle = "#b83c24";
  aCtx.fillRect(0, 0, TEX_SIZE, 26);
  aCtx.fillStyle = "#e8a234";
  for (let sx = -32; sx < TEX_SIZE + 32; sx += 44) {
    aCtx.beginPath();
    aCtx.moveTo(sx, 26);
    aCtx.lineTo(sx + 20, 0);
    aCtx.lineTo(sx + 38, 0);
    aCtx.lineTo(sx + 18, 26);
    aCtx.closePath();
    aCtx.fill();
  }
  aCtx.restore();

  return { albedo, bump, roughness };
}

// ---------------------------------------------------------------------------
// Desert sky dome texture (equirectangular 1024x512)
// ---------------------------------------------------------------------------
function generateSkyCanvas(): HTMLCanvasElement {
  const width = 1024;
  const height = 512;
  const [canvas, ctx] = createCanvas(width, height);

  // Vertical atmospheric gradient: cerulean zenith -> dusty blue -> hazy golden horizon
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, "#5fa0d8");
  grad.addColorStop(0.24, "#86b8e0");
  grad.addColorStop(0.42, "#c2d4e0");
  grad.addColorStop(0.50, "#ebd5b0");
  grad.addColorStop(0.58, "#dfbe8f");
  grad.addColorStop(1.0, "#c8a373");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle high wispy desert clouds
  const rand = mulberry32(9907);
  for (let i = 0; i < 28; i++) {
    const cx = rand() * width;
    const cy = 65 + rand() * 145;
    const rx = 55 + rand() * 120;
    const ry = 6 + rand() * 16;
    const alpha = 0.05 + rand() * 0.1;
    const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    cg.addColorStop(0, `rgba(255, 248, 235, ${alpha})`);
    cg.addColorStop(1, "rgba(255, 248, 235, 0)");
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft glowing golden afternoon sun disc positioned to match key light direction
  const sunX = width * 0.32;
  const sunY = height * 0.33;

  const outerGlow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 175);
  outerGlow.addColorStop(0, "rgba(255, 248, 224, 0.85)");
  outerGlow.addColorStop(0.18, "rgba(255, 232, 180, 0.42)");
  outerGlow.addColorStop(0.55, "rgba(245, 210, 155, 0.12)");
  outerGlow.addColorStop(1, "rgba(245, 210, 155, 0)");
  ctx.fillStyle = outerGlow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 175, 0, Math.PI * 2);
  ctx.fill();

  const coreGlow = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, 28);
  coreGlow.addColorStop(0, "rgba(255, 255, 245, 1)");
  coreGlow.addColorStop(0.65, "rgba(255, 242, 204, 0.88)");
  coreGlow.addColorStop(1, "rgba(255, 230, 172, 0)");
  ctx.fillStyle = coreGlow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 28, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function createSiteDecalTexture(letter: "A" | "B"): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // Soft red spray overspray halo
  const halo = ctx.createRadialGradient(cx, cy, 40, cx, cy, 220);
  halo.addColorStop(0, "rgba(185, 26, 20, 0.18)");
  halo.addColorStop(1, "rgba(185, 26, 20, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 220, 0, Math.PI * 2);
  ctx.fill();

  // Distressed spray-painted stencil ring
  ctx.save();
  ctx.strokeStyle = "rgba(182, 28, 22, 0.82)";
  ctx.lineWidth = 24;
  ctx.setLineDash([180, 32, 190, 28]);
  ctx.beginPath();
  ctx.arc(cx, cy, 186, -0.3, Math.PI * 2 - 0.3);
  ctx.stroke();
  ctx.restore();

  // Bold CS-style spray-painted letter
  ctx.save();
  ctx.font = "900 290px Impact, 'Arial Black', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(196, 28, 22, 0.88)";
  ctx.fillText(letter, cx, cy + 16);

  // Subtle darker outline for crisp readability against dusty sand
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(92, 14, 12, 0.5)";
  ctx.strokeText(letter, cx, cy + 16);
  ctx.restore();

  // Spray speckles & slight dust scuffs
  const rand = mulberry32(letter === "A" ? 1337 : 7331);
  for (let i = 0; i < 160; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 60 + rand() * 175;
    const px = cx + Math.cos(ang) * dist;
    const py = cy + Math.sin(ang) * dist;
    ctx.fillStyle = `rgba(176, 24, 18, ${0.15 + rand() * 0.45})`;
    ctx.beginPath();
    ctx.arc(px, py, 1 + rand() * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureTexture(canvas, THREE.SRGBColorSpace, 4, false);
}

export function createProceduralTextureLibrary(maxAnisotropy = 4): TextureLibrary {
  const textures: THREE.CanvasTexture[] = [];
  const matList: THREE.MeshStandardMaterial[] = [];

  const buildMaterial = (
    maps: PbrMaps,
    opts: {
      roughness: number;
      metalness: number;
      bumpScale: number;
      emissive?: number;
      emissiveIntensity?: number;
    },
  ): THREE.MeshStandardMaterial => {
    const albedoTex = configureTexture(maps.albedo, THREE.SRGBColorSpace, maxAnisotropy);
    const bumpTex = configureTexture(maps.bump, THREE.NoColorSpace, maxAnisotropy);
    const roughTex = configureTexture(maps.roughness, THREE.NoColorSpace, maxAnisotropy);
    textures.push(albedoTex, bumpTex, roughTex);

    const mat = new THREE.MeshStandardMaterial({
      map: albedoTex,
      bumpMap: bumpTex,
      bumpScale: opts.bumpScale,
      roughnessMap: roughTex,
      roughness: opts.roughness,
      metalness: opts.metalness,
      ...(opts.emissive !== undefined
        ? { emissive: opts.emissive, emissiveIntensity: opts.emissiveIntensity ?? 0.35 }
        : {}),
    });
    matList.push(mat);
    return mat;
  };

  const materials: Record<MaterialId, THREE.MeshStandardMaterial> = {
    sandstone_wall: buildMaterial(generateSandstoneWall(), {
      roughness: 0.92,
      metalness: 0.02,
      bumpScale: 0.06,
    }),
    sandstone_plaster: buildMaterial(generateSandstonePlaster(), {
      roughness: 0.88,
      metalness: 0.02,
      bumpScale: 0.035,
    }),
    dust_ground: buildMaterial(generateDustGround(), {
      roughness: 0.95,
      metalness: 0.0,
      bumpScale: 0.045,
    }),
    crate_wood: buildMaterial(generateCrateWood(), {
      roughness: 0.82,
      metalness: 0.04,
      bumpScale: 0.055,
    }),
    metal_door: buildMaterial(generateMetalDoor(), {
      roughness: 0.56,
      metalness: 0.62,
      bumpScale: 0.04,
    }),
    tile_floor: buildMaterial(generateTileFloor(), {
      roughness: 0.78,
      metalness: 0.05,
      bumpScale: 0.04,
    }),
    terracotta_roof: buildMaterial(generateTerracottaRoof(), {
      roughness: 0.86,
      metalness: 0.02,
      bumpScale: 0.07,
    }),
    concrete_trim: buildMaterial(generateConcreteTrim(), {
      roughness: 0.88,
      metalness: 0.03,
      bumpScale: 0.04,
    }),
    asphalt_dark: buildMaterial(generateAsphaltDark(), {
      roughness: 0.94,
      metalness: 0.02,
      bumpScale: 0.05,
    }),
    spawn_gate: buildMaterial(generateSpawnGate(), {
      roughness: 0.48,
      metalness: 0.72,
      bumpScale: 0.05,
      emissive: 0x5c180c,
      emissiveIntensity: 0.45,
    }),
  };

  const skyTexture = configureTexture(generateSkyCanvas(), THREE.SRGBColorSpace, maxAnisotropy, false);
  textures.push(skyTexture);

  return {
    materials,
    skyTexture,
    dispose() {
      for (const tex of textures) {
        tex.dispose();
      }
      for (const mat of matList) {
        mat.dispose();
      }
    },
  };
}
