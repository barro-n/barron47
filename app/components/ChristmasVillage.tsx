"use client";

import { useEffect, useRef } from "react";

const BASE_SCENE_H = 132;
let H = 300;
let GROUND_Y = 276;
let ROAD_Y = 285;

type Walker = {
  x: number;
  dir: 1 | -1;
  speed: number;
  coat: string;
  hat: string;
  scarf: string;
  phase: number;
};

type Flake = {
  x: number;
  y: number;
  speed: number;
  drift: number;
  size: 1 | 2;
};

type Car = {
  x: number;
  dir: 1 | -1;
  speed: number;
  color: string;
};

export function ChristmasVillage() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Dynamic internal width at ~3px per pixel so it spans edge-to-edge without stretching
    let W = 480;

    let walkers: Walker[] = [];
    let cars: Car[] = [];
    let flakes: Flake[] = [];
    let stars: Array<[number, number]> = [];

    function seedScene(width: number, height: number) {
      W = width;
      H = Math.max(BASE_SCENE_H, height);
      GROUND_Y = H - 24;
      ROAD_Y = H - 15;
      canvas!.width = W;
      canvas!.height = H;

      const walkerCount = Math.max(10, Math.floor(W / 38));
      const coats = ["#c41e3a", "#2b5b84", "#f5f0e1", "#2d6a4f", "#5a3d7a", "#d97706", "#1d3557", "#b91c1c"];
      const hats = ["#fff8e7", "#c41e3a", "#ffd166", "#1e3a8a", "#ffffff", "#e63946"];
      const scarves = ["#ffd166", "#ffffff", "#c41e3a", "#90e0ef", "#ffadad", "#ffe066"];
      walkers = Array.from({ length: walkerCount }, (_, i) => ({
        x: ((i + 0.5) / walkerCount) * W,
        dir: i % 2 === 0 ? 1 : -1,
        speed: 4.5 + (i % 5) * 1.1,
        coat: coats[i % coats.length],
        hat: hats[i % hats.length],
        scarf: scarves[i % scarves.length],
        phase: i * 1.17,
      }));

      const carCount = Math.max(3, Math.floor(W / 180));
      const carColors = ["#c41e3a", "#e5e7eb", "#3b82f6", "#f59e0b", "#10b981"];
      cars = Array.from({ length: carCount }, (_, i) => ({
        x: ((i + 0.25) / carCount) * W,
        dir: i % 2 === 0 ? 1 : -1,
        speed: 14 + (i % 3) * 5,
        color: carColors[i % carColors.length],
      }));

      const flakeCount = Math.max(90, Math.floor((W * H) / 1400));
      flakes = Array.from({ length: flakeCount }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        speed: 10 + Math.random() * 14,
        drift: (Math.random() - 0.5) * 4,
        size: Math.random() > 0.84 ? 2 : 1,
      }));

      const starCount = Math.max(40, Math.floor((W * Math.max(60, H - 110)) / 1800));
      stars = Array.from({ length: starCount }, (_, i) => [
        Math.floor(((i * 97 + 13) % Math.max(1, W - 8)) + 4),
        Math.floor((i * 41 + 7) % Math.max(40, H - 90)) + 4,
      ]);
    }

    function px(x: number, y: number, w: number, h: number, color: string) {
      ctx!.fillStyle = color;
      ctx!.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    }

    function winGrid(
      x: number,
      y: number,
      cols: number,
      rows: number,
      gw: number,
      gh: number,
      gapX: number,
      gapY: number,
      litSeed: number,
      warm = "#ffe28a",
      dark = "#1f2a3d",
    ) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const hash = (r * 17 + c * 31 + litSeed * 13) % 7;
          const color = hash === 0 ? "#ffd166" : hash < 4 ? warm : hash === 5 ? "#9cc5e8" : dark;
          px(x + c * (gw + gapX), y + r * (gh + gapY), gw, gh, color);
        }
      }
    }

    function drawBackgroundFill() {
      // Soft distant downtown infill across the whole width so nothing looks sparse
      for (let bx = 0; bx < W; bx += 22) {
        const hash = (bx * 37) % 5;
        const bh = 16 + hash * 5;
        px(bx, GROUND_Y - bh, 19, bh, "#16223d");
        px(bx, GROUND_Y - bh, 19, 1, "#4c5d7e");
        if (hash % 2 === 0) {
          winGrid(bx + 3, GROUND_Y - bh + 4, 3, 2, 2, 2, 3, 3, bx, "#8fa8cc", "#111a30");
        }
      }
    }

    function drawHaymarket(originX: number, t: number) {
      // Water tower
      const wx = originX;
      px(wx + 2, 78, 1, 30, "#2b303a");
      px(wx + 11, 78, 1, 30, "#2b303a");
      px(wx + 6, 78, 1, 30, "#1f242c");
      px(wx + 3, 88, 8, 1, "#2b303a");
      px(wx + 3, 98, 8, 1, "#2b303a");
      px(wx, 64, 14, 14, "#6f7782");
      px(wx + 1, 64, 12, 14, "#838c99");
      px(wx + 2, 69, 10, 4, "#c41e3a");
      px(wx + 2, 61, 10, 3, "#495057");
      px(wx + 4, 59, 6, 2, "#f4f7fb");
      px(wx + 6, 57, 2, 2, "#ffffff");

      // Brick Warehouse 1
      const b1 = originX + 16;
      px(b1, 80, 26, 28, "#7f342d");
      px(b1, 79, 26, 2, "#f1f5f9");
      winGrid(b1 + 3, 84, 5, 3, 2, 3, 2, 2, 2);
      px(b1 + 1, 97, 24, 2, "#c41e3a");
      px(b1 + 1, 98, 24, 1, "#f8fafc");
      px(b1 + 4, 101, 5, 7, "#ffe28a");
      px(b1 + 12, 101, 4, 7, "#3b1f1c");
      px(b1 + 18, 101, 5, 7, "#ffe28a");

      // Brick Warehouse 2
      const b2 = originX + 44;
      px(b2, 84, 24, 24, "#63322d");
      px(b2, 83, 24, 2, "#f1f5f9");
      px(b2 + 6, 79, 12, 5, "#783f38");
      px(b2 + 7, 78, 10, 1, "#ffffff");
      winGrid(b2 + 3, 88, 4, 2, 2, 3, 3, 3, 5);
      for (let i = 0; i < 6; i++) {
        const c = (Math.floor(t * 2.5) + i) % 3 === 0 ? "#ffd166" : i % 2 === 0 ? "#ff4d4f" : "#52c41a";
        px(b1 + 3 + i * 4, 96, 1, 1, c);
      }
      px(b2 + 4, 101, 5, 7, "#ffd166");
      px(b2 + 15, 101, 5, 7, "#ffd166");
    }

    function drawDowntownCluster(originX: number) {
      // Terminal Building
      px(originX, 68, 24, 40, "#b7a58b");
      px(originX, 67, 24, 2, "#f1f5f9");
      px(originX + 3, 62, 18, 5, "#c7b69d");
      px(originX + 3, 61, 18, 1, "#ffffff");
      winGrid(originX + 3, 72, 4, 6, 2, 3, 2, 2, 4, "#ffe599", "#2c3545");
      px(originX + 7, 101, 10, 7, "#ffd166");

      // US Bank glass office tower
      const tx = originX + 27;
      px(tx, 54, 26, 54, "#324459");
      px(tx + 2, 52, 22, 2, "#dbeafe");
      px(tx, 54, 2, 54, "#243242");
      px(tx + 24, 54, 2, 54, "#465c75");
      winGrid(tx + 4, 58, 5, 9, 2, 3, 2, 2, 9, "#ffe9a8", "#1d2939");
      px(tx + 12, 48, 1, 4, "#94a3b8");
      px(tx + 12, 47, 1, 1, "#ff4d4f");
    }

    // Redesigned architectural Art Deco Nebraska State Capitol (broad stepped ziggurat base, fluted tower, flat crown, shallow gold dome)
    function drawCapitol(cx: number) {
      const base = GROUND_Y;

      // Broad horizontal limestone podium wings (classic square civic footprint)
      px(cx - 42, base - 14, 84, 14, "#cbbba0");
      px(cx - 43, base - 15, 86, 2, "#f4f7fb"); // snow cornice
      px(cx - 42, base - 13, 84, 1, "#9c8d74");
      // Colonnade arched windows along wings
      for (let i = -38; i <= 34; i += 6) {
        if (Math.abs(i) < 9) continue;
        px(cx + i, base - 10, 3, 5, "#ffe599");
        px(cx + i, base - 11, 3, 1, "#6f624f");
      }
      // Corner pavilions
      px(cx - 42, base - 18, 12, 4, "#d8cab2");
      px(cx - 43, base - 19, 14, 1, "#ffffff");
      px(cx + 30, base - 18, 12, 4, "#d8cab2");
      px(cx + 29, base - 19, 14, 1, "#ffffff");

      // Grand stepped central entrance pediment
      px(cx - 10, base - 18, 20, 18, "#dfd2bb");
      px(cx - 11, base - 19, 22, 1, "#ffffff");
      px(cx - 6, base - 12, 12, 12, "#2f2a22");
      px(cx - 4, base - 10, 8, 10, "#ffd166");
      px(cx - 1, base - 10, 2, 10, "#8f6d24");

      // Strong stepped Art Deco ziggurat setbacks
      px(cx - 28, base - 23, 56, 5, "#d4c5aa");
      px(cx - 29, base - 24, 58, 1, "#ffffff");
      px(cx - 20, base - 29, 40, 6, "#dcd0b9");
      px(cx - 21, base - 30, 42, 1, "#f8fafc");
      for (let i = -16; i <= 14; i += 5) {
        px(cx + i, base - 27, 2, 3, "#ffe28a");
      }

      // Fluted wide central tower (square-shouldered civic mass)
      px(cx - 11, base - 72, 22, 43, "#e3d7c3");
      // Vertical Art Deco pilasters / ribs
      px(cx - 11, base - 72, 2, 43, "#b8a383");
      px(cx - 6, base - 72, 1, 43, "#c9b799");
      px(cx + 5, base - 72, 1, 43, "#c9b799");
      px(cx + 9, base - 72, 2, 43, "#efe6d5");
      // Crisp dark-mullioned recessed window bands
      for (let y = base - 69; y < base - 31; y += 4) {
        px(cx - 9, y, 2, 2, y % 8 === 0 ? "#ffe599" : "#2f3542");
        px(cx - 4, y, 2, 2, "#ffe599");
        px(cx - 1, y, 2, 2, y % 12 === 0 ? "#2f3542" : "#ffe599");
        px(cx + 2, y, 2, 2, "#ffe599");
        px(cx + 7, y, 2, 2, y % 8 === 0 ? "#2f3542" : "#ffe599");
      }

      // Broad flat stepped observation crown (eliminates rounded tip)
      px(cx - 13, base - 75, 26, 3, "#d4c5aa");
      px(cx - 14, base - 76, 28, 1, "#ffffff");
      px(cx - 10, base - 81, 20, 5, "#cbbba0");
      px(cx - 8, base - 80, 2, 3, "#ffe28a");
      px(cx - 4, base - 80, 2, 3, "#ffe28a");
      px(cx + 2, base - 80, 2, 3, "#ffe28a");
      px(cx + 6, base - 80, 2, 3, "#ffe28a");
      px(cx - 11, base - 82, 22, 1, "#f8fafc");

      // Low, wide faceted gold dome seated flat inside the crown
      px(cx - 8, base - 84, 16, 2, "#c69214");
      px(cx - 6, base - 86, 12, 2, "#eab308");
      px(cx - 4, base - 87, 8, 1, "#fde047");

      // Square lantern pedestal + small Sower silhouette
      px(cx - 2, base - 90, 4, 3, "#b8860b");
      px(cx, base - 93, 1, 3, "#f5d76e");
      px(cx + 1, base - 92, 1, 1, "#f5d76e");
    }

    function drawEastBlock(originX: number) {
      px(originX, 78, 22, 30, "#8c5a4c");
      px(originX, 77, 22, 2, "#f8fafc");
      winGrid(originX + 3, 81, 4, 4, 2, 3, 2, 2, 3);
      px(originX + 5, 101, 12, 7, "#ffd166");

      px(originX + 25, 72, 18, 36, "#4b5563");
      px(originX + 25, 71, 18, 2, "#e2e8f0");
      winGrid(originX + 28, 75, 3, 6, 2, 3, 2, 2, 7);
    }

    function drawStadium(sx: number, t: number) {
      const base = GROUND_Y;
      // Floodlights
      for (const lx of [sx + 4, sx + 54]) {
        px(lx, base - 38, 1, 38, "#64748b");
        px(lx - 3, base - 41, 7, 4, "#334155");
        px(lx - 2, base - 40, 5, 2, "#fff9c4");
        ctx!.fillStyle = "rgba(255, 249, 196, 0.13)";
        ctx!.fillRect(lx - 6, base - 44, 13, 10);
      }

      // Limestone facade
      px(sx, base - 24, 58, 24, "#d6ccc0");
      px(sx - 1, base - 25, 60, 2, "#ffffff");
      // Press box
      px(sx + 8, base - 30, 42, 6, "#c4b8aa");
      px(sx + 7, base - 31, 44, 1, "#f8fafc");
      winGrid(sx + 10, base - 29, 9, 1, 3, 3, 1, 0, 1, "#fff3b0", "#223047");

      // Arched bays & scarlet banners
      for (let i = 3; i <= 53; i += 6) {
        px(sx + i, base - 19, 4, 13, "#2b303a");
        px(sx + i + 1, base - 18, 2, 9, "#c41e3a");
      }

      // Crisp scarlet N emblem
      px(sx + 23, base - 23, 12, 11, "#fff8f0");
      px(sx + 25, base - 22, 2, 9, "#d00000");
      px(sx + 31, base - 22, 2, 9, "#d00000");
      px(sx + 27, base - 20, 1, 2, "#d00000");
      px(sx + 28, base - 18, 1, 2, "#d00000");
      px(sx + 29, base - 16, 1, 2, "#d00000");
      px(sx + 30, base - 15, 1, 2, "#d00000");

      // Scoreboard pulse
      const glow = Math.sin(t * 2.2) > 0 ? "#ff4d4f" : "#ff8a80";
      px(sx + 46, base - 22, 8, 4, "#111827");
      px(sx + 47, base - 21, 6, 2, glow);
    }

    // Omaha, NE skyline anchored on the right side
    function drawOmahaSkyline(ox: number, t: number) {
      const base = GROUND_Y;

      // Central Park Plaza (paired glass towers)
      px(ox, base - 44, 16, 44, "#2f4156");
      px(ox, base - 45, 16, 1, "#dbeafe");
      winGrid(ox + 2, base - 41, 3, 8, 2, 3, 2, 2, 11, "#ffe8a3", "#1d2939");
      px(ox + 18, base - 38, 15, 38, "#3a4f66");
      px(ox + 18, base - 39, 15, 1, "#dbeafe");
      winGrid(ox + 20, base - 35, 3, 7, 2, 3, 2, 2, 17, "#d6ecff", "#1d2939");

      // WoodmenLife Tower (tall dark vertical-ribbed slab with glowing top beacon)
      const wx = ox + 36;
      px(wx, base - 64, 24, 64, "#2b2f36");
      px(wx, base - 64, 2, 64, "#1c1f24");
      px(wx + 22, base - 64, 2, 64, "#404652");
      for (let rx = wx + 4; rx < wx + 21; rx += 4) {
        px(rx, base - 61, 1, 58, "#4b5563");
      }
      winGrid(wx + 3, base - 58, 5, 11, 2, 3, 2, 2, 23, "#ffdca8", "#181b20");
      // Top band & subtle blinking beacon
      px(wx + 2, base - 67, 20, 3, "#374151");
      px(wx + 1, base - 68, 22, 1, "#e5e7eb");
      const blink = Math.sin(t * 2.8) > 0 ? "#ff4d4f" : "#7f1d1d";
      px(wx + 11, base - 73, 1, 5, "#9ca3af");
      px(wx + 11, base - 74, 1, 1, blink);

      // First National Bank Tower (Omaha's tallest — stepped silver-blue granite & glass spire)
      const fx = ox + 64;
      px(fx, base - 70, 26, 70, "#4c6278");
      px(fx, base - 70, 3, 70, "#344659");
      px(fx + 23, base - 70, 3, 70, "#6e88a3");
      winGrid(fx + 4, base - 66, 5, 12, 2, 3, 2, 2, 31, "#e0f2fe", "#233447");
      // Iconic stepped crown & spire
      px(fx + 2, base - 82, 22, 12, "#5b738c");
      px(fx + 1, base - 83, 24, 1, "#f1f5f9");
      winGrid(fx + 5, base - 79, 4, 2, 2, 3, 2, 2, 37, "#fff3b0", "#233447");
      px(fx + 5, base - 90, 16, 8, "#708aa6");
      px(fx + 8, base - 94, 10, 4, "#93aec9");
      px(fx + 12, base - 101, 2, 7, "#dbeafe");
      px(fx + 12, base - 102, 2, 1, Math.sin(t * 3.1) > 0 ? "#ff4d4f" : "#ffffff");

      // NEW Mutual of Omaha Headquarters Tower (677 ft — Omaha's tallest! Sleek angled glass crown & glowing fin)
      const mx = ox + 94;
      // Wide lower podium terrace base
      px(mx - 2, base - 22, 28, 22, "#304861");
      px(mx - 3, base - 23, 30, 1, "#e0f2fe");
      winGrid(mx + 1, base - 19, 5, 3, 2, 3, 2, 2, 43, "#dbeafe", "#172b40");
      // Main tall soaring glass curtain wall
      px(mx, base - 88, 24, 66, "#2c5a82");
      px(mx, base - 88, 3, 66, "#1b3d5c"); // shadow edge
      px(mx + 21, base - 88, 3, 66, "#6aa8d6"); // sunlit glass highlight
      winGrid(mx + 4, base - 84, 4, 13, 2, 3, 2, 2, 41, "#e0f2fe", "#18334d");
      // Crisp sky-lobby horizontal glass band
      px(mx + 1, base - 52, 22, 2, "#93c5fd");
      // Iconic angled sloping glass crown (tallest peak in Omaha!)
      px(mx, base - 90, 22, 2, "#3b74a3");
      px(mx + 2, base - 92, 18, 2, "#4f8ec2");
      px(mx + 5, base - 94, 14, 2, "#6cb0e0");
      px(mx + 9, base - 96, 10, 2, "#93cdf2");
      px(mx + 13, base - 98, 6, 2, "#bae6fd");
      // Bright vertical glowing edge fin along crown
      px(mx + 19, base - 97, 2, 10, "#e0f2fe");
      px(mx + 19, base - 99, 1, 2, Math.sin(t * 2.6) > 0 ? "#ffffff" : "#93c5fd");

      // Old Market historic brick flank
      const bx = ox + 120;
      px(bx, base - 26, 26, 26, "#7c322b");
      px(bx, base - 27, 26, 2, "#f1f5f9");
      winGrid(bx + 3, base - 22, 5, 3, 2, 3, 2, 2, 13);
      px(bx + 4, base - 7, 5, 7, "#ffe28a");
      px(bx + 17, base - 7, 5, 7, "#ffe28a");
      px(bx + 28, base - 34, 18, 34, "#5f4b3c");
      px(bx + 28, base - 35, 18, 1, "#e2e8f0");
      winGrid(bx + 31, base - 30, 3, 5, 2, 3, 2, 2, 19);
    }

    // I-80 corridor between Lincoln & Omaha: SAC Aerospace Museum, SR-71 pedestal, I-80 shield & UP freight train
    function drawI80Corridor(startX: number, endX: number, t: number) {
      const span = endX - startX;
      if (span < 96) return;
      const base = GROUND_Y;
      const midX = Math.round((startX + endX) / 2);

      // Union Pacific yellow diesel freight train rolling quietly in the background
      const trackY = base - 2;
      px(startX, trackY, span, 1, "#475569");
      const trainLen = 78;
      const travel = span + trainLen;
      const trainX = startX - trainLen + ((t * 14) % travel);
      const drawTrainCar = (x: number, w: number, h: number, color: string, stripe?: string) => {
        if (x + w < startX || x > endX) return;
        const cx = Math.max(startX, Math.round(x));
        const cw = Math.min(endX, Math.round(x + w)) - cx;
        if (cw <= 0) return;
        px(cx, trackY - h, cw, h, color);
        if (stripe) px(cx, trackY - h + 2, cw, 1, stripe);
        px(cx + 1, trackY - 1, Math.max(1, Math.min(2, cw)), 1, "#111827");
      };
      // Boxcars trailing behind
      drawTrainCar(trainX, 16, 5, "#8c2d2d");
      drawTrainCar(trainX + 18, 16, 5, "#6b7280", "#f8fafc");
      drawTrainCar(trainX + 36, 16, 5, "#2f5d50");
      drawTrainCar(trainX + 54, 14, 5, "#92400e");
      // Iconic yellow UP locomotive leading right
      drawTrainCar(trainX + 70, 12, 6, "#f5c400", "#cc0000");
      if (trainX + 78 >= startX && trainX + 82 <= endX) {
        px(trainX + 78, trackY - 5, 3, 2, "#dbeafe"); // cab window
        px(trainX + 82, trackY - 3, 1, 1, "#fff9c4"); // headlight
      }

      // SAC Aerospace Museum (Ashland, NE) — iconic arched glass atrium + snow cap
      const sacX = midX - 24;
      px(sacX, base - 16, 48, 16, "#94a3b8");
      px(sacX + 2, base - 19, 44, 3, "#cbd5e1");
      px(sacX + 6, base - 21, 36, 2, "#e2e8f0");
      px(sacX + 12, base - 22, 24, 1, "#ffffff"); // snow arch peak
      // Glowing glass atrium windows inside hangar
      for (let gx = sacX + 5; gx < sacX + 43; gx += 5) {
        px(gx, base - 13, 3, 11, "#ffe8a3");
        px(gx + 1, base - 13, 1, 11, "#64748b");
      }

      // Tiny SR-71 / jet silhouette mounted on a pedestal outside SAC
      const jx = sacX - 16;
      px(jx + 5, base - 7, 1, 7, "#64748b"); // pedestal post
      px(jx + 2, base - 10, 8, 2, "#1f2937"); // fuselage
      px(jx + 9, base - 11, 4, 1, "#94a3b8"); // sleek nose
      px(jx + 1, base - 12, 3, 2, "#374151"); // tail fin

      // Classic I-80 interstate shield sign on right side of corridor
      const sx = Math.min(endX - 18, sacX + 56);
      px(sx + 3, base - 11, 1, 11, "#64748b");
      px(sx, base - 17, 7, 6, "#1d4ed8");
      px(sx, base - 18, 7, 1, "#dc2626");
      px(sx + 1, base - 15, 5, 2, "#ffffff"); // tiny "80" stripe
    }

    function drawPineTree(cx: number, baseY: number, t: number, seed: number) {
      px(cx, baseY - 3, 1, 3, "#5c3a21");
      const widths = [9, 7, 5, 3, 1];
      for (let i = 0; i < widths.length; i++) {
        const w = widths[i];
        px(cx - Math.floor(w / 2), baseY - 4 - i * 2, w, 2, i % 2 === 0 ? "#1b5e20" : "#256d2a");
        if (i > 0 && i < 4) px(cx - Math.floor(w / 2), baseY - 5 - i * 2, w, 1, "#dce8f5");
      }
      const palette = ["#ff4d4f", "#ffd166", "#52c41a", "#69c0ff"];
      const idx = Math.floor(t * 2.5 + seed);
      px(cx - 2, baseY - 5, 1, 1, palette[idx % 4]);
      px(cx + 2, baseY - 6, 1, 1, palette[(idx + 1) % 4]);
      px(cx, baseY - 9, 1, 1, palette[(idx + 2) % 4]);
      px(cx, baseY - 13, 1, 1, "#ffe58f");
    }

    function drawLamp(x: number, baseY: number) {
      px(x, baseY - 12, 1, 12, "#1f2937");
      px(x - 1, baseY - 13, 3, 2, "#ffe58f");
      ctx!.fillStyle = "rgba(255, 229, 143, 0.14)";
      ctx!.fillRect(x - 4, baseY - 16, 9, 9);
    }

    let frame = 0;
    let last = 0;
    let elapsed = 0;

    function draw(now: number) {
      if (document.hidden) {
        frame = 0;
        last = 0;
        return;
      }
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      if (!motion.matches) elapsed += dt;

      // Darkest sky (#091026) extends all the way to the very top of the screen
      px(0, 0, W, H, "#091026");
      px(0, GROUND_Y - 102, W, 28, "#101c3d");
      px(0, GROUND_Y - 74, W, 28, "#1b2c59");
      px(0, GROUND_Y - 46, W, 46, "#2c4070");

      // Stars
      for (let i = 0; i < stars.length; i++) {
        const [sx, sy] = stars[i];
        const bright = Math.sin(elapsed * 2.1 + i * 1.3) > -0.15;
        px(sx, sy, 1, 1, bright ? "#ffffff" : "#7c8fb5");
      }

      // Crescent moon
      const moonX = W - 36;
      px(moonX, 10, 9, 9, "#fff4c2");
      px(moonX + 3, 10, 7, 7, "#091026");

      // Wait — anchor landmarks relative to GROUND_Y by translating down
      ctx!.save();
      ctx!.translate(0, GROUND_Y - 108);
      const savedGround = GROUND_Y;
      GROUND_Y = 108;

      // Distant city infill spanning edge-to-edge
      drawBackgroundFill();

      // Anchor all major Lincoln landmarks tightly on the left (orange-box footprint),
      // while the distant skyline, road, sidewalk, trees, lamps, cars & pedestrians extend across the whole width.
      const lincolnLeft = 8;
      drawHaymarket(lincolnLeft, elapsed);
      drawDowntownCluster(lincolnLeft + 74);
      drawCapitol(lincolnLeft + 178);
      drawEastBlock(lincolnLeft + 226);
      drawStadium(lincolnLeft + 276, elapsed);

      // Omaha skyscrapers anchored on the right side (when screen is wide enough)
      if (W >= 540) {
        const omahaX = W - 174;
        drawI80Corridor(lincolnLeft + 340, omahaX - 8, elapsed);
        drawOmahaSkyline(omahaX, elapsed);
      }
      GROUND_Y = savedGround;
      ctx!.restore();

      // Snowbanks, sidewalk & O Street spanning 100% edge-to-edge
      px(0, GROUND_Y, W, H - GROUND_Y, "#edf2f7");
      px(0, GROUND_Y, W, 1, "#ffffff");
      px(0, ROAD_Y, W, 10, "#2f3640");
      px(0, ROAD_Y - 1, W, 1, "#c6d3e1");
      px(0, ROAD_Y + 10, W, H - (ROAD_Y + 10), "#dce6f2");
      for (let rx = 4; rx < W; rx += 14) {
        px(rx, ROAD_Y + 4, 7, 1, "#e2c86b");
      }

      // Evenly spaced pine trees & streetlamps all the way across
      for (let tx = 20; tx < W; tx += 62) {
        drawPineTree(tx, GROUND_Y + 2, elapsed, tx);
      }
      for (let lx = 44; lx < W; lx += 52) {
        drawLamp(lx, GROUND_Y + 6);
      }

      // Tiny wandering pedestrians across the full width
      for (const v of walkers) {
        if (!motion.matches) {
          v.x += v.dir * v.speed * dt;
          if (v.x < 4) {
            v.x = 4;
            v.dir = 1;
          } else if (v.x > W - 6) {
            v.x = W - 6;
            v.dir = -1;
          }
        }
        const bob = Math.abs(Math.sin(elapsed * 9 + v.phase)) > 0.55 ? 1 : 0;
        const vx = Math.round(v.x);
        const vy = GROUND_Y + 6 - bob;
        px(vx, GROUND_Y + 7, 3, 1, "rgba(0,0,0,0.2)");
        px(vx, vy, 1, 1, "#1f2937");
        px(vx + 2, vy + (bob ? 1 : 0), 1, 1, "#1f2937");
        px(vx, vy - 2, 3, 2, v.coat);
        px(vx, vy - 3, 3, 1, v.scarf);
        px(vx + 1, vy - 4, 1, 1, "#ffd7b5");
        px(vx, vy - 5, 3, 1, v.hat);
      }

      // Cars cruising full width on O Street
      for (const car of cars) {
        if (!motion.matches) {
          car.x += car.dir * car.speed * dt;
          if (car.dir === 1 && car.x > W + 16) car.x = -16;
          if (car.dir === -1 && car.x < -16) car.x = W + 16;
        }
        const cx = Math.round(car.x);
        const cy = car.dir === 1 ? ROAD_Y + 6 : ROAD_Y + 1;
        px(cx, cy, 10, 3, car.color);
        px(cx + 2, cy - 2, 6, 2, "#dbeafe");
        px(cx + 1, cy + 3, 2, 1, "#111");
        px(cx + 7, cy + 3, 2, 1, "#111");
        if (car.dir === 1) {
          px(cx + 10, cy + 1, 1, 1, "#fff59d");
          ctx!.fillStyle = "rgba(255, 245, 157, 0.25)";
          ctx!.fillRect(cx + 11, cy, 6, 3);
          px(cx - 1, cy + 1, 1, 1, "#ff4d4f");
        } else {
          px(cx - 1, cy + 1, 1, 1, "#fff59d");
          ctx!.fillStyle = "rgba(255, 245, 157, 0.25)";
          ctx!.fillRect(cx - 7, cy, 6, 3);
          px(cx + 10, cy + 1, 1, 1, "#ff4d4f");
        }
      }

      // Falling snow
      for (const f of flakes) {
        if (!motion.matches) {
          f.y += f.speed * dt;
          f.x += (f.drift + Math.sin(elapsed + f.y * 0.08) * 3) * dt;
          if (f.y > H) {
            f.y = -2;
            f.x = Math.random() * W;
          }
          if (f.x < -2) f.x = W + 1;
          if (f.x > W + 2) f.x = -1;
        }
        px(f.x, f.y, f.size, f.size, f.size === 2 ? "rgba(255,255,255,0.9)" : "#ffffff");
      }

      if (!motion.matches) frame = requestAnimationFrame(draw);
    }

    const resize = () => {
      const nextW = Math.max(320, Math.round(wrap.clientWidth / 2.5));
      const nextH = Math.max(BASE_SCENE_H, Math.round(wrap.clientHeight / 2.5));
      if (nextW !== W || nextH !== H || stars.length === 0) {
        seedScene(nextW, nextH);
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const onVis = () => {
      if (!document.hidden && !frame && !motion.matches) {
        last = 0;
        frame = requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    frame = requestAnimationFrame(draw);

    return () => {
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={wrapRef} className="portal-village" aria-label="8-bit winter Lincoln Nebraska skyline">
      <canvas ref={canvasRef} />
    </div>
  );
}
