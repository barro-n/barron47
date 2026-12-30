import type { HandId, JokerId } from "./engine/types.ts";

export type PixelRect = { x: number; y: number; w: number; h: number; fill: string };
export type PixelSprite = { width: 16; height: 16; bg: string; border: string; rects: PixelRect[] };

const SIZE = 16;
type PixelGrid = (string | undefined)[][];
type Palette = readonly [base: string, light: string, shade: string, accent: string];
type Motif = readonly [palette: Palette, rows: string];
type Scene = "joker" | "space" | "tarot";

const gold: Palette = ["#e6a738", "#ffec9e", "#9d542f", "#fff9d7"];
const rose: Palette = ["#ec527b", "#ffb1c1", "#a72d5b", "#ffe7d7"];
const jade: Palette = ["#45bd91", "#bef0ab", "#277264", "#fbdf87"];
const ice: Palette = ["#4daee7", "#b7edff", "#285da6", "#f9f4dd"];
const violet: Palette = ["#a269dc", "#e8c0ff", "#613992", "#ffe599"];
const bone: Palette = ["#eddbc7", "#fff5df", "#86788e", "#f17089"];
const fire: Palette = ["#ee7251", "#ffb95d", "#9f3f53", "#fff0ac"];

function emptyGrid(): PixelGrid {
  return Array.from({ length: SIZE }, () => Array<string | undefined>(SIZE).fill(undefined));
}

function toSprite(grid: PixelGrid, bg: string, border: string): PixelSprite {
  const rects: PixelRect[] = [];
  for (const [y, row] of grid.entries()) {
    for (let x = 0; x < SIZE;) {
      const fill = row[x];
      let end = x + 1;
      while (end < SIZE && row[end] === fill) end++;
      if (fill) rects.push({ x, y, w: end - x, h: 1, fill });
      x = end;
    }
  }
  return { width: SIZE, height: SIZE, bg, border, rects };
}

function mix(first: string, second: string, amount: number): string {
  let color = "#";
  for (const offset of [1, 3, 5]) {
    const from = parseInt(first.slice(offset, offset + 2), 16);
    const to = parseInt(second.slice(offset, offset + 2), 16);
    color += Math.round(from + (to - from) * amount).toString(16).padStart(2, "0");
  }
  return color;
}

function makeBackdrop([base, light, shade, accent]: Palette, scene: Scene) {
  const grid = emptyGrid();
  const night = scene === "space" ? "#130f36" : "#230c31";
  const bg = mix(night, shade, 0.18);
  const haze = mix(night, base, 0.24);
  const glow = mix(night, base, 0.38);
  const trim = mix(night, light, 0.43);
  const glint = mix(night, accent, 0.67);

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = Math.abs(x - 7.5);
      const dy = Math.abs(y - 7.5);
      if (scene === "space") {
        const nebula = Math.abs(y - 0.65 * x - 2);
        if (nebula < 2) grid[y][x] = glow;
        else if (nebula < 4.5) grid[y][x] = haze;
      } else if (scene === "tarot") {
        // Stepped diamond behind the sigil, with gilt corners.
        const ring = dx + dy;
        if (ring < 7) grid[y][x] = glow;
        else if (ring === 8 || ring === 10) grid[y][x] = haze;
        if ((dx === 6.5 && dy >= 4.5) || (dy === 6.5 && dx >= 4.5)) grid[y][x] = trim;
        if ((dx === 4.5 && dy === 6.5) || (dx === 6.5 && dy === 4.5)) grid[y][x] = glint;
      } else {
        // Beveled enamel panel with a diagonal sheen.
        if (dx <= 6.5 && dy <= 6.5) grid[y][x] = haze;
        if (dx <= 5.5 && dy <= 5.5 && Math.abs(x + y - 13) < 6) grid[y][x] = glow;
        if ((y === 1 && dx <= 5.5) || (x === 1 && dy <= 5.5)) grid[y][x] = trim;
        if ((dx === 5.5 && dy === 5.5) || (dx === 6.5 && dy === 3.5)) grid[y][x] = glint;
      }
    }
  }

  if (scene === "space") {
    for (const [x, y] of [[6, 1], [12, 2], [1, 9], [4, 12], [10, 14], [14, 8]]) {
      grid[y][x] = trim;
    }
    for (const [x, y] of [[3, 3], [13, 12]]) {
      grid[y][x - 1] = grid[y][x + 1] = grid[y - 1][x] = grid[y + 1][x] = trim;
      grid[y][x] = glint;
    }
  }
  return { grid, bg, border: trim, ink: mix("#100a20", shade, 0.14) };
}

function compositeOutlined(grid: PixelGrid, foreground: PixelGrid, ink: string): void {
  for (const [y, row] of foreground.entries()) {
    for (const [x, fill] of row.entries()) {
      if (fill) grid[y][x] = fill;
      else if (row[x - 1] || row[x + 1] || foreground[y - 1]?.[x] || foreground[y + 1]?.[x]) {
        grid[y][x] = ink;
      }
    }
  }
}

function renderMotif([palette, bitmap]: Motif, scene: "joker" | "tarot"): PixelSprite {
  const { grid, bg, border, ink } = makeBackdrop(palette, scene);
  const foreground = emptyGrid();
  const [base, light, shade, accent] = palette;
  const highlight = mix(light, "#ffffff", 0.63);
  // 1–4 are base, light, shadow and accent. 5 is specular, 6 is reflected light, 7 is recessed ink.
  const colors = [base, light, shade, accent, highlight, mix(shade, base, 0.55), mix(ink, shade, 0.38)];
  const bevel = mix(base, light, 0.45);
  const rows = bitmap.trim().split("\n").map((row) => row.trim());
  const left = Math.floor((SIZE - Math.max(...rows.map((row) => row.length))) / 2);
  const top = Math.floor((SIZE - rows.length) / 2);
  for (const [y, row] of rows.entries()) {
    for (const [x, pixel] of Array.from(row).entries()) {
      if (pixel === ".") continue;
      const exposedToLight = !rows[y - 1]?.[x] || rows[y - 1][x] === ".";
      foreground[top + y][left + x] = pixel === "1" && exposedToLight ? bevel : colors[Number(pixel) - 1];
    }
  }
  compositeOutlined(grid, foreground, ink);
  return toSprite(grid, bg, border);
}

const JOKER_ART: Partial<Record<JokerId, Motif>> & Record<string, Motif> = {
  // Jester cap and bells
  joker: [["#e34f79", "#59d6b8", "#942e60", "#ffe88b"], `
    .5......5..
    .11.4..22..
    151.2.252.5
    113.22222.1
    16732262161
    .333222111.
    ..4544544..
    ...16771...
    ...4.4.4...
  `],
  greedy_joker: [jade, `
    ...52522...
    ..2121212..
    .251616252.
    22222222225
    .131121131.
    ..3612163..
    ...31213...
    ....323....
    .....3.....
  `],
  lusty_joker: [rose, `
    .525...222.
    22112.21113
    25111111163
    21111111133
    .111111663.
    ..1111133..
    ...11633...
    ....133....
    .....3.....
  `],
  wrathful_joker: [ice, `
    ..........5
    .........23
    ........213
    .......213.
    ......263..
    ..4..213...
    ...4513....
    ...342.....
    ..314.4....
    .314...4...
    547........
  `],
  // Club-shaped rim over a goblet
  gluttonous_joker: [gold, `
    ....524....
    ...22214...
    .252111252.
    22111111122
    .361111163.
    ..3111113..
    ...37673...
    .....1.....
    .....3.....
    ...52163...
    ..3333333..
  `],
  jolly_joker: [gold, `
    ...22222...
    .251111122.
    .211111113.
    21171117113
    21131113113
    26111111163
    .217111716.
    .211777163.
    ..3111113..
    ...33333...
  `],
  zany_joker: [fire, `
    ....22.....
    ...2513....
    ...4133....
    .....5.....
    .22.....22.
    2513...2513
    4133...4133
    ..4.....4..
    ...45444...
    ....333....
  `],
  mad_joker: [rose, `
    5252...2525
    2133...2331
    2173...2371
    3333...3333
    .....4.....
    ....54.....
    2522.44.2252
    2313....2313
    2716....2716
    3333....3333
  `],
  crazy_joker: [violet, `
    .........52
    .......2213
    .....221133
    ...25116333
    .25166337..
    2213333....
    13333......
    333........
    ..4...4....
    ...454.....
  `],
  droll_joker: [ice, `
    ...52522...
    ..2311132..
    .231717132.
    23111111132
    23177777132
    23123532132
    .231111132.
    ..2366632..
    ...22222...
  `],
  sly_joker: [ice, `
    52522.52522
    21113.21113
    21513.21513
    21143.21413
    26163.26163
    33333.33333
    ...........
    ...47774...
    ....444....
  `],
  wily_joker: [jade, `
    ....525....
    .2..414..2.
    .54.717.54.
    .13.333.13.
    .33.....33.
    ....454....
    ..4477744..
    ...43334...
    ....444....
  `],
  clever_joker: [violet, `
    .525...525.
    21113.21113
    21513.21513
    21113.21113
    .337454733.
    ...44.44...
    .252...252.
    21113.21113
    21463.21463
    21113.21113
    .333...333.
  `],
  devious_joker: [jade, `
    ........525
    ......22232
    ....2526637
    ..2223333..
    2526637....
    33333......
    33....44...
    .......54..
    .....44444.
  `],
  crafty_joker: [violet, `
    ...22222...
    ..2522222..
    ..2266622..
    .111111111.
    73333333337
    ...44444...
    ..4577754..
    .44.....44.
    ....444....
  `],
  half_joker: [rose, `
    ...525.3...
    ..2111..3..
    .21111..3..
    .21511...6.
    211711..7..
    211111..3..
    .21311...3.
    .21177..3..
    ..3616..3..
    ...333.3...
  `],
  banner: [fire, `
    .52........
    .2511111113
    .215411163.
    .21144113..
    .214411663.
    .2111111113
    .2337663333
    .2.........
    .3.........
    537........
  `],
  mystic_summit: [violet, `
    .....4.....
    ....454....
    .....4.....
    .....2.....
    ....212....
    ...25131...
    ..2111331..
    .216116331.
    21666673331
    77333333377
  `],
  fibonacci: [jade, `
    ....52522..
    ..22211122.
    .2511111622
    .2113333112
    22117..3112
    21113.53112
    21117771162
    21111111122
    2266111622.
    .22222222..
  `],
  scary_face: [bone, `
    ...52522...
    ..2211122..
    .251111163.
    .211111133.
    .277177163.
    .277777163.
    ..1161613..
    ...17171...
    ...13133...
    ...33333...
  `],
  even_steven: [ice, `
    ..525.525..
    .2111321113
    .2171321713
    ..222.222..
    ..252.252..
    .2171321713
    .2111321113
    ..333.333..
    ...54544...
    ...44444...
  `],
  odd_todd: [fire, `
    ..52522..
    .2111113.
    .....163.
    ....113..
    .....513.
    .....163.
    .2111113.
    ..33333..
    .........
    ....5....
    ....4....
  `],
  scholar: [ice, `
    .....5.....
    ...22122...
    .251111152.
    21111111113
    .3366666335
    ...33333..4
    .52.....5.4
    .212...213.
    .2162.2613.
    .211121113.
    .733323337.
  `],
  abstract_joker: [violet, `
    ..22.....4.
    ..525...54.
    ..2122..444
    ..21652....
    ..211162...
    ..2222222..
    .....6363..
    ....356333.
    ....366337.
    .....3333..
  `],
  baron: [gold, `
    .....5.....
    5...252...5
    21..212..12
    21622122612
    .211111111.
    .215141516.
    .266666663.
    ..5252522..
    ..3333333..
  `],
  shoot_the_moon: [ice, `
    .....525...
    ...222.....
    ..251......
    .221....4..
    .251...454.
    .211....4..
    .2611......
    ..11111..2.
    ...166152..
    .....333...
  `],
  sock_and_buskin: [bone, `
    52522.......
    27272.......
    25122.51116.
    24742.17171.
    .252..11716.
    .373..17776.
    .......131..
    .......333..
  `],
  hack: [fire, `
    ..3........
    ..35.......
    ...32......
    ....36.....
    ....432....
    .....432...
    .....15733.
    ....1614637
    ...16614737
    ...7333337.
  `],
  mime: [bone, `
    ..6363333..
    .251111163.
    73333333337
    .252222252.
    .217111712.
    .231111132.
    .211151162.
    ..2111112..
    ...17771...
    ....333....
  `],
  dusk: [fire, `
    .....5.....
    ...44444...
    ..4554444..
    ..2522222..
    .111111111.
    77733333377
    ...25222...
    .161611....
    ....333333.
  `],
  photograph: [ice, `
    ...5252....
    ..211113...
    .252222252.
    26111111513
    21177771163
    21752527163
    21721527163
    21722627163
    21177771163
    .333333333.
  `],
  the_duo: [gold, `
    .525...525.
    21113.21113
    21513.21513
    26163.26163
    .333...333.
    ...4...4...
    ...44.44...
    ....454....
  `],
  the_trio: [rose, `
    ....525....
    ...21113...
    ...21513...
    ...26163...
    ...33333...
    .525...525.
    21113.21113
    21513.21513
    26163.26163
    .333...333.
  `],
  the_family: [gold, `
    .52.....52.
    2513...2513
    .33.....33.
    21113.21113
    21663.21663
    .....5.....
    ..52...52..
    ..33...33..
    .2113.2113.
    .7333.7333.
  `],
  the_order: [jade, `
    .........54.
    .......2244.
    .....252364.
    ...22233344.
    .2523663344.
    223333...44.
    333......44.
    .......45444
    .........3..
    .........7..
  `],
  the_tribe: [violet, `
    .....5.....
    ....444....
    ...25152...
    ..2111112..
    .261111162.
    21175757112
    .211111112.
    ..2611162..
    ...33333...
    ....333....
  `],
  gros_michel: [gold, `
    ........73.
    .......23..
    ......213..
    .....2513..
    ....2113...
    ...2163....
    ..2113.....
    .2133......
    733........
    ...........
    ...........
  `],
  cavendish: [gold, `
    .........73
    ........22.
    ........52.
    ........21.
    .......521.
    ......2213.
    .....52163.
    7...52163..
    .2526163...
    ..16637....
    ...333.....
  `],
  blackboard: [jade, `
    63633363633
    37111111173
    31141114113
    31454145413
    31444147413
    31141114113
    37666666673
    73333523737
    .3.......3.
  `],
  acrobat: [fire, `
    .5.......5.
    ..2.....2..
    ...45454...
    ..11...11..
    ..16.52.16.
    ...162161..
    ....111....
    ....76.....
    .....31....
    ......37...
  `],
  blueprint: [["#326abe", "#76bdfc", "#23417b", "#e1f9ff"], `
    52522222525
    27127127172
    21544444512
    21421121412
    21421544412
    21421421112
    21544444512
    27127127472
    22522222522
  `],
  brainstorm: [rose, `
    ..525.525..
    .211121112.
    25161716163
    21216716213
    26112121163
    .311121113.
    ..7374733..
    ....44.....
    ...4544....
    .....44....
    ....54.....
    ...4.......
  `],
};

export function getJokerSprite(id: JokerId): PixelSprite {
  const motif = JOKER_ART[id] ?? unknownTarotMotif(`joker-${id}`);
  return renderMotif(motif, "joker");
}

type PlanetStyle = {
  radius: number;
  palette: Palette;
  surface: "craters" | "bands" | "clouds" | "continents" | "rift" | "storm" | "ice";
  ringSlope?: number;
};

const PLANET_ART: Record<HandId, PlanetStyle> = {
  high_card: { radius: 3.5, palette: ["#ad8e9d", "#e6d1c8", "#624d72", "#dcaa8d"], surface: "ice" }, // Pluto
  pair: { radius: 4, palette: ["#a99588", "#d8c7b3", "#655e67", "#80736f"], surface: "craters" }, // Mercury
  two_pair: { radius: 4.5, palette: ["#60bdc2", "#baf6e7", "#337a97", "#82cfdd"], surface: "bands", ringSlope: -1.2 }, // Uranus
  three_of_a_kind: { radius: 5, palette: ["#d9954f", "#ffda91", "#a6603f", "#f6b463"], surface: "clouds" }, // Venus
  straight: { radius: 4.5, palette: ["#c99a5e", "#ffe2a6", "#89573d", "#e9bd81"], surface: "bands", ringSlope: -0.35 }, // Saturn
  flush: { radius: 6, palette: ["#c78869", "#ffdeae", "#92594e", "#cc563c"], surface: "storm" }, // Jupiter
  full_house: { radius: 5.5, palette: ["#3e91d8", "#c9f2fa", "#285697", "#6ec384"], surface: "continents" }, // Earth
  four_of_a_kind: { radius: 4.5, palette: ["#c8644c", "#ffb488", "#813c43", "#b84845"], surface: "rift" }, // Mars
  straight_flush: { radius: 5, palette: ["#4b66df", "#9fabff", "#292e8d", "#3431ab"], surface: "storm" }, // Neptune
  five_of_a_kind: { radius: 5.5, palette: ["#8c4db7", "#e6adff", "#4a2867", "#db74e0"], surface: "rift" }, // Planet X
  flush_house: { radius: 3.5, palette: ["#7d8488", "#cbd1d0", "#474e5d", "#a8b6bc"], surface: "craters" }, // Ceres
  flush_five: { radius: 4, palette: ["#a2b6dc", "#ebf4ff", "#53668e", "#b299e3"], surface: "ice" }, // Eris
};

// The surface pattern selects a material. The light on the sphere shades each material separately.
type Material = "ground" | "bright" | "feature" | "recess";

function planetMaterial({ surface, radius }: PlanetStyle, x: number, y: number): Material {
  switch (surface) {
    case "craters": {
      const crater = Math.min(
        Math.hypot(x + 1.5, y - 0.5),
        Math.hypot(x - 1.5, y + 1.5) + 0.3,
        Math.hypot(x - 1.5, y - 2.5) + 0.5,
      );
      if (crater < 1.1) return "recess";
      if (crater < 1.6) return "bright";
      break;
    }
    case "bands": {
      const latitude = y + (x * x) / 24;
      if (Math.abs(latitude + 1.6) < 0.55 || Math.abs(latitude - 2.1) < 0.5) return "feature";
      if (Math.abs(latitude - 0.5) < 0.65) return "bright";
      if (latitude > 2.6) return "recess";
      break;
    }
    case "clouds": {
      const latitude = y - Math.sin(x * 0.7) * 0.8;
      if (Math.abs(latitude + 2.3) < 0.6 || Math.abs(latitude - 0.9) < 0.65) return "bright";
      if (Math.abs(latitude - 2.4) < 0.65) return "feature";
      break;
    }
    case "continents":
      if (Math.abs(y) > 3.5 || (y === 1.5 && x >= 0.5 && x <= 2.5)) return "bright";
      if (Math.abs(x + 1.5) + Math.abs(y + x / 2) < 3 ||
          Math.abs(x - 2.5) + Math.abs(y - 2) < 2.5) return "feature";
      if (x === -0.5 && y === 2.5) return "feature";
      break;
    case "rift": {
      const fault = y + x / 2 - Math.sin(x);
      if (Math.abs(fault) < 0.65) return "feature";
      if (fault >= 0.65 && fault < 1.4) return "recess";
      if ((x > 1 && y < -1.5) || (x < -1.5 && y > 1.5)) return "bright";
      break;
    }
    case "storm": {
      const storm = Math.hypot((x - 1.5) / 1.7, y - 1.5);
      const latitude = y + (x * x) / 22;
      if (storm < 0.65) return "recess";
      if (storm < 1.45) return "feature";
      if (Math.abs(latitude + 2.1) < 0.65 || Math.abs(latitude - 0.4) < 0.65) return "bright";
      if (Math.abs(latitude - 2.8) < 0.65) return "feature";
      break;
    }
    case "ice": {
      const frostLine = radius > 3.5 ? Math.abs(x + y * 0.5) : Math.abs(x + 1);
      if (y < -1.5 || (y > 0 && x < 0 && frostLine < 1.65)) return "bright";
      if (frostLine < 1.6 || y > 1.5) return "feature";
      break;
    }
  }
  return "ground";
}

export function getPlanetSprite(handId: HandId): PixelSprite {
  const style = PLANET_ART[handId];
  const [base, light, shade, accent] = style.palette;
  const { grid, bg, border, ink } = makeBackdrop(style.palette, "space");
  const foreground = emptyGrid();
  const atmosphere = mix(light, base, 0.22);
  const specular = mix(light, "#ffffff", 0.65);
  const umbra = mix(ink, shade, 0.52);
  const ringBack = mix(shade, accent, 0.55);
  const ringFront = mix(light, accent, 0.28);
  const materials = { ground: base, bright: light, feature: accent, recess: shade };
  const ramps = Object.fromEntries(
    Object.entries(materials).map(([material, color]) => [material, [
      mix(umbra, color, 0.35),
      mix(shade, color, 0.62),
      color,
      mix(color, light, 0.5),
    ]]),
  );
  const angle = Math.atan(style.ringSlope ?? 0);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      const x = column - 7.5;
      const y = row - 7.5;
      const distance = Math.hypot(x, y);
      const inOrb = distance <= style.radius;
      if (style.ringSlope !== undefined) {
        const along = x * cos + y * sin;
        const across = -x * sin + y * cos;
        const ringDistance = Math.hypot(along, across * 2.8);
        // The far arc passes behind the disc. Ink in the near arc separates the two bands.
        if (ringDistance >= 5 && ringDistance <= 7.7 && (!inOrb || across > 0)) {
          const broadBand = ringDistance < 6.35;
          const division = ringDistance >= 6.35 && ringDistance < 6.85;
          foreground[row][column] = division ? ink : across < 0 ? ringBack : broadBand ? ringFront : accent;
          continue;
        }
      }
      if (!inOrb) continue;

      // Project the pixel onto a sphere and light it from the upper left.
      const depth = Math.sqrt(style.radius ** 2 - distance ** 2);
      const illumination = (-0.5 * x - 0.65 * y + 0.57 * depth) / style.radius;
      if (distance >= style.radius - 0.8 && illumination > 0.35) {
        foreground[row][column] = illumination > 0.66 ? specular : atmosphere;
        continue;
      }
      const tone = illumination < -0.15 ? 0 : illumination < 0.22 ? 1 : illumination < 0.75 ? 2 : 3;
      foreground[row][column] = ramps[planetMaterial(style, x, y)][tone];
    }
  }
  compositeOutlined(grid, foreground, ink);
  return toSprite(grid, bg, border);
}

const TAROT_ART: Readonly<Record<string, Motif>> = {
  // Wand and spark
  magician: [violet, `
    ........4..
    ....5...4..
    ...25244544
    ....2...4..
    .......514.
    ......213..
    .....213...
    .5..263....
    ...213.....
    ..213......
    .737.......
  `],
  // Crown and pendant
  empress: [rose, `
    .....5.....
    5...252...5
    12..212..21
    11221212211
    .161417161.
    .252222252.
    ..3333333..
    .....2.....
    ....252....
    .....3.....
  `],
  // Three-bar staff and crossed keys
  hierophant: [gold, `
    .....5.....
    ....222....
    .....2.....
    ...25252...
    .....2.....
    ..2525252..
    .4...2...4.
    474.454.474
    .44..2..44.
    ...44244...
    ..45.7.54..
  `],
  lovers: [rose, `
    .52.52.....
    2212113....
    2511163....
    .11113.....
    ..163.52.52
    ...3.221211
    .....251116
    ......11113
    .......163.
    ........3..
  `],
  // Chariot under a canopy
  chariot: [ice, `
    ...52525...
    ..2266622..
    .237777732.
    .2...4...2.
    .2..454..2.
    .2...4...2.
    25111111152
    .736666637.
    .252...252.
    .333...333.
  `],
  justice: [gold, `
    .....5.....
    .252222252.
    .2...1...2.
    .6...6...6.
    2.2..1..2.2
    454..1..454
    .7...6...7.
    .....1.....
    ....252....
    ...33333...
  `],
  tower: [ice, `
    ......54...
    .....44....
    .....4544..
    .2.2.2.4...
    .25252.54..
    ..111.4....
    ..1516.....
    ..1663.....
    ..1716.....
    ..1311.....
    .733337....
  `],
  devil: [fire, `
    2.........2
    52.......25
    .21.....12.
    .251111152.
    ..1611161..
    ..1511151..
    ..1711171..
    ...11111...
    ...17771...
    ....161....
    .....3.....
  `],
  // Scythe
  death: [bone, `
    ...5252222.
    .2511116633
    251166337.7
    26377.....6
    .........33
    ........33.
    .......63..
    ......33...
    .....63....
    ....33.....
    ...73......
  `],
  // Raised fist
  strength: [fire, `
    ..5.5.5....
    .2212122...
    .25161612..
    .21166112..
    .21111112..
    251611663..
    .3611663...
    ..31113....
    ...111.....
    ...737.....
  `],
  // Hood and lantern
  hermit: [violet, `
    ...525.....
    ..21112....
    .2517112...
    .2177712...
    ..33333..2.
    .3611163252
    .3616113.5.
    .3111113242
    36161673242
    77333333737
  `],
  // Pour from one cup into another
  temperance: [ice, `
    525222.....
    .2163......
    ..23.......
    .52354.....
    ....44.....
    .....54....
    .....44....
    ....525222.
    .....2163..
    ......23...
    .....5237..
  `],
  sun: [gold, `
    .....4.....
    .5...4...5.
    ..4.222.4..
    ...25122...
    ..2517123..
    45216161354
    ..2117633..
    ...23333...
    ..4.333.4..
    .5...4...5.
    .....4.....
  `],
  moon: [violet, `
    ....5252...
    ...222.....
    ..252..4...
    .251..454..
    .221...4...
    .2516......
    .22111.....
    ..221617.5.
    ...216152..
    ....3333...
  `],
  star: [gold, `
    .....5.....
    .....2.....
    ....212....
    25222522252
    .215111163.
    ..2111113..
    ...21663...
    ..2163163..
    ..213.313..
    .237...733.
  `],
  // Globe with latitude and longitude lines
  world: [jade, `
    ....525....
    ..2512152..
    .211121112.
    .216161612.
    25222222252
    21161616163
    22522222523
    .212121213.
    .216161163.
    ..3312133..
    ....737....
  `],
};

function unknownTarotMotif(id: string): Motif {
  let seed = 0;
  for (const character of id) {
    seed = (Math.imul(seed, 31) + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  const palettes = [gold, rose, jade, ice, violet, bone, fire];
  const palette = palettes[seed % palettes.length];
  const rune = ["1", "2", "3", "4"];
  const rows = [
    "....2....",
    "...212...",
    "..21112..",
    `.21${rune[(seed >>> 2) & 3]}${rune[(seed >>> 4) & 3]}${rune[(seed >>> 6) & 3]}12.`,
    `211${rune[(seed >>> 8) & 3]}4${rune[(seed >>> 10) & 3]}113`,
    `.31${rune[(seed >>> 12) & 3]}${rune[(seed >>> 14) & 3]}${rune[(seed >>> 16) & 3]}13.`,
    "..31113..",
    "...313...",
    "....3....",
  ];
  return [palette, rows.join("\n")];
}

export function getTarotSprite(tarotId: string): PixelSprite {
  const motif = Object.hasOwn(TAROT_ART, tarotId) ? TAROT_ART[tarotId] : unknownTarotMotif(tarotId);
  return renderMotif(motif, "tarot");
}

export function getSpectralSprite(spectralId: string): PixelSprite {
  const motif = spectralId === "soul"
    ? ([violet, `
      ...5252...
      ..211112..
      .21567512.
      2157117512
      2161441612
      .21511512.
      ..231132..
      ...3333...
      ....77....
    `] as Motif)
    : unknownTarotMotif(`spec-${spectralId}`);
  return renderMotif(motif, "tarot");
}

export function getTagSprite(tagId: string): PixelSprite {
  let seed = 0;
  for (const ch of tagId) seed = (Math.imul(seed, 37) + (ch.codePointAt(0) ?? 0)) >>> 0;
  const palettes = [gold, rose, jade, ice, violet, fire, bone];
  const palette = palettes[seed % palettes.length];
  const inner = ["1", "2", "4", "6"];
  const c1 = inner[(seed >>> 2) & 3];
  const c2 = inner[(seed >>> 4) & 3];
  const c3 = inner[(seed >>> 6) & 3];
  const motif: Motif = [palette, [
    "...22222...",
    "..2115112..",
    `.211${c1}${c2}112.`,
    `.21${c2}44${c3}12.`,
    `.21${c3}44${c1}12.`,
    `.211${c1}${c2}112.`,
    "..2311132..",
    "...23332...",
    "....333....",
  ].join("\n")];
  return renderMotif(motif, "joker");
}
