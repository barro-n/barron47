import { createStandardDeck, JOKER_DEFS } from "./content.ts";
import { createSeededRng, pickRandom, shuffle } from "./rng.ts";
import { EDITION_COST, PLANET_DEFS, rollEdition, rollJokerStickers, TAROT_DEFS, type ConsumableOffer, type ShopOffer } from "./shop.ts";
import { SPECTRAL_DEFS } from "./spectral.ts";
import type { Card, Enhancement, HandId, JokerDef, JokerId, Seal, StakeId } from "./types.ts";

export type PackKind = "arcana" | "celestial" | "buffoon" | "standard" | "spectral";

export type PackVariant = "normal" | "jumbo" | "mega";

export type PackOffer = {
  id: string;
  kind: PackKind;
  variant?: PackVariant;
  name: string;
  cost: number;
  description: string;
  choiceCount: number;
  pickCount?: number;
};

export type VoucherId =
  // 16 Base Vouchers (available immediately)
  | "overstock"
  | "clearance_sale"
  | "hone"
  | "reroll_surplus"
  | "crystal_ball"
  | "telescope"
  | "grabber"
  | "wasteful"
  | "tarot_merchant"
  | "planet_merchant"
  | "seed_money"
  | "blank"
  | "magic_trick"
  | "hieroglyph"
  | "directors_cut"
  | "paint_brush"
  // 16 Upgraded Vouchers (unlocked after owning paired base voucher in current run)
  | "overstock_plus"
  | "liquidation"
  | "glow_up"
  | "reroll_glut"
  | "omen_globe"
  | "observatory"
  | "nacho_tong"
  | "recyclomancy"
  | "tarot_tycoon"
  | "planet_tycoon"
  | "money_tree"
  | "antimatter"
  | "illusion"
  | "petroglyph"
  | "retcon"
  | "palette";

export type VoucherDef = {
  id: VoucherId;
  name: string;
  cost: number;
  description: string;
  /** If set, this upgraded voucher only enters the pool once `requires` is owned this run. */
  requires?: VoucherId;
};

export const VOUCHER_DEFS: Record<VoucherId, VoucherDef> = {
  // 16 Base Vouchers
  overstock: { id: "overstock", name: "Overstock", cost: 10, description: "+1 card slot in the shop." },
  clearance_sale: { id: "clearance_sale", name: "Clearance Sale", cost: 10, description: "Get 25% off shop prices." },
  hone: { id: "hone", name: "Hone", cost: 10, description: "Foil, Holo, and Polychrome appear 2X more often." },
  reroll_surplus: { id: "reroll_surplus", name: "Reroll Surplus", cost: 10, description: "Shop rerolls cost $2 less." },
  crystal_ball: { id: "crystal_ball", name: "Crystal Ball", cost: 10, description: "+1 consumable slot." },
  telescope: { id: "telescope", name: "Telescope", cost: 10, description: "Celestial Packs always contain your most played hand." },
  grabber: { id: "grabber", name: "Grabber", cost: 10, description: "+1 hand per round." },
  wasteful: { id: "wasteful", name: "Wasteful", cost: 10, description: "+1 discard per round." },
  tarot_merchant: { id: "tarot_merchant", name: "Tarot Merchant", cost: 10, description: "Tarot cards appear 2X more frequently in the shop." },
  planet_merchant: { id: "planet_merchant", name: "Planet Merchant", cost: 10, description: "Planet cards appear 2X more frequently in the shop." },
  seed_money: { id: "seed_money", name: "Seed Money", cost: 10, description: "Raise the interest cap to $10." },
  blank: { id: "blank", name: "Blank", cost: 10, description: "Does nothing...?" },
  magic_trick: { id: "magic_trick", name: "Magic Trick", cost: 10, description: "Playing cards can be purchased from the shop." },
  hieroglyph: { id: "hieroglyph", name: "Hieroglyph", cost: 10, description: "-1 Ante, -1 hand each round." },
  directors_cut: { id: "directors_cut", name: "Director's Cut", cost: 10, description: "Reroll Boss Blind 1 time per Ante ($10)." },
  paint_brush: { id: "paint_brush", name: "Paint Brush", cost: 10, description: "+1 hand size." },
  // 16 Upgraded Vouchers
  overstock_plus: { id: "overstock_plus", name: "Overstock Plus", cost: 10, description: "+1 card slot in the shop.", requires: "overstock" },
  liquidation: { id: "liquidation", name: "Liquidation", cost: 10, description: "All cards and packs in shop are 50% off.", requires: "clearance_sale" },
  glow_up: { id: "glow_up", name: "Glow Up", cost: 10, description: "Foil, Holo, and Polychrome appear 4X more often.", requires: "hone" },
  reroll_glut: { id: "reroll_glut", name: "Reroll Glut", cost: 10, description: "Rerolls cost an additional $2 less.", requires: "reroll_surplus" },
  omen_globe: { id: "omen_globe", name: "Omen Globe", cost: 10, description: "Spectral cards may appear in Arcana Packs.", requires: "crystal_ball" },
  observatory: { id: "observatory", name: "Observatory", cost: 10, description: "Planet cards in consumable area give X1.5 Mult for their hand.", requires: "telescope" },
  nacho_tong: { id: "nacho_tong", name: "Nacho Tong", cost: 10, description: "+1 additional hand per round.", requires: "grabber" },
  recyclomancy: { id: "recyclomancy", name: "Recyclomancy", cost: 10, description: "+1 additional discard per round.", requires: "wasteful" },
  tarot_tycoon: { id: "tarot_tycoon", name: "Tarot Tycoon", cost: 10, description: "Tarot cards appear 4X more frequently in the shop.", requires: "tarot_merchant" },
  planet_tycoon: { id: "planet_tycoon", name: "Planet Tycoon", cost: 10, description: "Planet cards appear 4X more frequently in the shop.", requires: "planet_merchant" },
  money_tree: { id: "money_tree", name: "Money Tree", cost: 10, description: "Raise the interest cap to $20.", requires: "seed_money" },
  antimatter: { id: "antimatter", name: "Antimatter", cost: 10, description: "+1 Joker slot.", requires: "blank" },
  illusion: { id: "illusion", name: "Illusion", cost: 10, description: "Playing cards in shop may have Enhancement, Edition, or Seal.", requires: "magic_trick" },
  petroglyph: { id: "petroglyph", name: "Petroglyph", cost: 10, description: "-1 Ante, -1 discard each round.", requires: "hieroglyph" },
  retcon: { id: "retcon", name: "Retcon", cost: 10, description: "Reroll Boss Blind unlimited times ($10).", requires: "directors_cut" },
  palette: { id: "palette", name: "Palette", cost: 10, description: "+1 additional hand size.", requires: "paint_brush" },
};

const PACK_DEFS: Record<PackKind, Omit<PackOffer, "id">> = {
  arcana: { kind: "arcana", name: "Arcana Pack", cost: 4, description: "Choose 1 of 3 Tarot cards.", choiceCount: 3 },
  celestial: { kind: "celestial", name: "Celestial Pack", cost: 4, description: "Choose 1 of 3 Planet cards.", choiceCount: 3 },
  buffoon: { kind: "buffoon", name: "Buffoon Pack", cost: 4, description: "Choose 1 of 2 Jokers.", choiceCount: 2 },
  standard: { kind: "standard", name: "Standard Pack", cost: 4, description: "Choose 1 of 3 playing cards.", choiceCount: 3 },
  spectral: { kind: "spectral", name: "Spectral Pack", cost: 4, description: "Choose 1 of 2 Spectral cards.", choiceCount: 2 },
};

const ENHANCEMENTS: readonly Exclude<Enhancement, "none">[] = [
  "bonus", "mult", "wild", "glass", "steel", "stone", "gold", "lucky",
];
const SEALS: readonly Exclude<Seal, "none">[] = ["gold", "red", "blue", "purple"];

function discountPrice(cost: number, discount: number): number {
  return Math.max(1, Math.floor(cost * (1 - discount)));
}

type PackTemplate = Omit<PackOffer, "id"> & { weight: number };

const SHOP_PACK_VARIANTS: readonly PackTemplate[] = [
  { kind: "arcana", variant: "normal", name: "Arcana Pack", cost: 4, description: "Choose 1 of up to 3 Tarot cards.", choiceCount: 3, pickCount: 1, weight: 4 },
  { kind: "arcana", variant: "jumbo", name: "Jumbo Arcana Pack", cost: 6, description: "Choose 1 of up to 5 Tarot cards.", choiceCount: 5, pickCount: 1, weight: 2 },
  { kind: "arcana", variant: "mega", name: "Mega Arcana Pack", cost: 8, description: "Choose 2 of up to 5 Tarot cards.", choiceCount: 5, pickCount: 2, weight: 0.5 },
  { kind: "celestial", variant: "normal", name: "Celestial Pack", cost: 4, description: "Choose 1 of up to 3 Planet cards.", choiceCount: 3, pickCount: 1, weight: 4 },
  { kind: "celestial", variant: "jumbo", name: "Jumbo Celestial Pack", cost: 6, description: "Choose 1 of up to 5 Planet cards.", choiceCount: 5, pickCount: 1, weight: 2 },
  { kind: "celestial", variant: "mega", name: "Mega Celestial Pack", cost: 8, description: "Choose 2 of up to 5 Planet cards.", choiceCount: 5, pickCount: 2, weight: 0.5 },
  { kind: "standard", variant: "normal", name: "Standard Pack", cost: 4, description: "Choose 1 of up to 3 Playing cards.", choiceCount: 3, pickCount: 1, weight: 4 },
  { kind: "standard", variant: "jumbo", name: "Jumbo Standard Pack", cost: 6, description: "Choose 1 of up to 5 Playing cards.", choiceCount: 5, pickCount: 1, weight: 2 },
  { kind: "standard", variant: "mega", name: "Mega Standard Pack", cost: 8, description: "Choose 2 of up to 5 Playing cards.", choiceCount: 5, pickCount: 2, weight: 0.5 },
  { kind: "buffoon", variant: "normal", name: "Buffoon Pack", cost: 4, description: "Choose 1 of up to 2 Joker cards.", choiceCount: 2, pickCount: 1, weight: 1.2 },
  { kind: "buffoon", variant: "jumbo", name: "Jumbo Buffoon Pack", cost: 6, description: "Choose 1 of up to 4 Joker cards.", choiceCount: 4, pickCount: 1, weight: 0.6 },
  { kind: "buffoon", variant: "mega", name: "Mega Buffoon Pack", cost: 8, description: "Choose 2 of up to 4 Joker cards.", choiceCount: 4, pickCount: 2, weight: 0.15 },
  { kind: "spectral", variant: "normal", name: "Spectral Pack", cost: 4, description: "Choose 1 of up to 2 Spectral cards.", choiceCount: 2, pickCount: 1, weight: 0.6 },
  { kind: "spectral", variant: "jumbo", name: "Jumbo Spectral Pack", cost: 6, description: "Choose 1 of up to 4 Spectral cards.", choiceCount: 4, pickCount: 1, weight: 0.3 },
  { kind: "spectral", variant: "mega", name: "Mega Spectral Pack", cost: 8, description: "Choose 2 of up to 4 Spectral cards.", choiceCount: 4, pickCount: 2, weight: 0.07 },
];

export function rollShopPacks(seed: string | number, options: { discount?: number } = {}): PackOffer[] {
  const rng = createSeededRng(JSON.stringify(["packs", seed]));
  const pool = [...SHOP_PACK_VARIANTS];
  const picked: PackTemplate[] = [];
  for (let slot = 0; slot < 2 && pool.length > 0; slot++) {
    const totalWeight = pool.reduce((sum, pack) => sum + pack.weight, 0);
    let roll = rng() * totalWeight;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= pool[i].weight;
      if (roll < 0) {
        idx = i;
        break;
      }
    }
    const [chosen] = pool.splice(idx, 1);
    picked.push(chosen);
  }
  return picked.map((pack, slot) => ({
    kind: pack.kind,
    variant: pack.variant,
    name: pack.name,
    cost: discountPrice(pack.cost, options.discount ?? 0),
    description: pack.description,
    choiceCount: pack.choiceCount,
    pickCount: pack.pickCount,
    id: JSON.stringify(["pack", seed, pack.kind, pack.variant, slot]),
  }));
}

export function rollPackChoices(
  seed: string | number,
  kind: PackKind,
  options: {
    choiceCount?: number;
    playedHands?: readonly HandId[];
    mostPlayedHand?: HandId;
    ownedJokers?: readonly JokerId[];
    ownedConsumables?: readonly ConsumableOffer[];
    vouchers?: readonly VoucherId[];
    grosMichelExtinct?: boolean;
    stake?: StakeId;
    showman?: boolean;
  } = {},
): Array<ShopOffer | Card> {
  const rng = createSeededRng(JSON.stringify(["pack-choices", seed, kind]));
  const choiceCount = options.choiceCount ?? PACK_DEFS[kind].choiceCount;
  const vouchers = options.vouchers ?? [];
  const editionRate = vouchers.includes("glow_up") ? 4 : vouchers.includes("hone") ? 2 : 1;
  const choiceId = (slot: number) => JSON.stringify(["pack-choice", seed, kind, slot]);

  const allowDupes = Boolean(options.showman);
  switch (kind) {
    case "arcana": {
      const tarots = shuffle(
        TAROT_DEFS.filter(
          (tarot) => allowDupes || !options.ownedConsumables?.some((card) => card.kind === "tarot" && card.tarotId === tarot.tarotId),
        ),
        rng,
      );
      const regularSpectrals = shuffle(
        SPECTRAL_DEFS.filter(
          (s) => !s.secret && (allowDupes || !options.ownedConsumables?.some((card) => card.kind === "spectral" && card.spectralId === s.spectralId)),
        ),
        rng,
      );
      const soulDef = SPECTRAL_DEFS.find((s) => s.spectralId === "soul");
      const hasOmenGlobe = vouchers.includes("omen_globe");
      let soulRolled = false;
      const results: Array<ShopOffer | Card> = [];

      for (let slot = 0; slot < choiceCount; slot++) {
        if (!soulRolled && soulDef && rng() < 0.003) {
          soulRolled = true;
          results.push({
            kind: "spectral" as const,
            id: choiceId(slot),
            spectralId: soulDef.spectralId,
            name: soulDef.name,
            cost: soulDef.cost,
            description: soulDef.description,
            secret: true,
          });
          continue;
        }
        if (hasOmenGlobe && regularSpectrals.length > 0 && rng() < 0.2) {
          const spec = regularSpectrals.shift()!;
          results.push({
            kind: "spectral" as const,
            id: choiceId(slot),
            spectralId: spec.spectralId,
            name: spec.name,
            cost: spec.cost,
            description: spec.description,
            secret: spec.secret,
          });
          continue;
        }
        const tarot = tarots.shift();
        if (!tarot) break;
        results.push({ ...tarot, effect: { ...tarot.effect }, kind: "tarot" as const, id: choiceId(slot) });
      }
      return results;
    }
    case "celestial": {
      const planets = PLANET_DEFS.filter(
        (planet) =>
          (!planet.secret || options.playedHands?.includes(planet.handId)) &&
          (allowDupes || !options.ownedConsumables?.some((card) => card.kind === "planet" && card.handId === planet.handId)),
      );
      const blackHoleDef = SPECTRAL_DEFS.find((s) => s.spectralId === "black_hole");
      const results: ShopOffer[] = [];
      let blackHoleRolled = false;

      let telescopeUsed = false;
      if (vouchers.includes("telescope")) {
        const targetHand = options.mostPlayedHand ?? "high_card";
        const idx = planets.findIndex((p) => p.handId === targetHand);
        if (idx >= 0) {
          const [p] = planets.splice(idx, 1);
          results.push({ ...p, kind: "planet", id: choiceId(0) });
          telescopeUsed = true;
        } else {
          const fallback = PLANET_DEFS.find((p) => p.handId === targetHand);
          if (fallback) {
            results.push({ ...fallback, kind: "planet", id: choiceId(0) });
            telescopeUsed = true;
          }
        }
      }

      const shuffled = shuffle(planets, rng);
      for (let slot = telescopeUsed ? 1 : 0; slot < choiceCount; slot++) {
        if (!blackHoleRolled && blackHoleDef && rng() < 0.003) {
          blackHoleRolled = true;
          results.push({
            kind: "spectral" as const,
            id: choiceId(slot),
            spectralId: blackHoleDef.spectralId,
            name: blackHoleDef.name,
            cost: blackHoleDef.cost,
            description: blackHoleDef.description,
            secret: true,
          });
          continue;
        }
        const planet = shuffled.shift();
        if (!planet) break;
        results.push({ ...planet, kind: "planet", id: choiceId(slot) });
      }
      return results;
    }
    case "buffoon": {
      const pool = Object.values(JOKER_DEFS).filter(
        (joker): joker is JokerDef & { rarity: Exclude<JokerDef["rarity"], "legendary"> } =>
          joker.rarity !== "legendary" &&
          (joker.id !== "cavendish" || options.grosMichelExtinct === true) &&
          (joker.id !== "gros_michel" || options.grosMichelExtinct !== true) &&
          (allowDupes || !options.ownedJokers?.includes(joker.id)),
      );
      const results: ShopOffer[] = [];
      for (let slot = 0; slot < choiceCount && pool.length > 0; slot++) {
        const roll = rng();
        const rarity = roll < 0.70 ? "common" : roll < 0.95 ? "uncommon" : "rare";
        const matching = pool.filter((j) => j.rarity === rarity);
        const joker = pickRandom(matching.length > 0 ? matching : pool, rng);
        pool.splice(pool.indexOf(joker), 1);
        const edition = rollEdition(rng, editionRate);
        const stickers = rollJokerStickers(rng, options.stake, joker.id);
        results.push({
          kind: "joker",
          id: choiceId(slot),
          jokerId: joker.id,
          name: joker.name,
          rarity: joker.rarity,
          edition,
          cost: stickers.rental ? 1 : joker.cost + EDITION_COST[edition],
          ...stickers,
        });
      }
      return results;
    }
    case "standard": {
      const deck = createStandardDeck();
      return Array.from({ length: choiceCount }, (_, slot) => {
        const base = pickRandom(deck, rng);
        const rolledEdition = rollEdition(rng, editionRate, false);
        return {
          ...base,
          id: choiceId(slot),
          enhancement: rng() < 0.4 ? pickRandom(ENHANCEMENTS, rng) : "none",
          edition: rolledEdition === "negative" ? "base" : rolledEdition,
          seal: rng() < 0.2 ? pickRandom(SEALS, rng) : "none",
        };
      });
    }
    case "spectral": {
      const regular = shuffle(
        SPECTRAL_DEFS.filter(
          (s) => !s.secret && (allowDupes || !options.ownedConsumables?.some((card) => card.kind === "spectral" && card.spectralId === s.spectralId)),
        ),
        rng,
      );
      const soulDef = SPECTRAL_DEFS.find((s) => s.spectralId === "soul");
      const blackHoleDef = SPECTRAL_DEFS.find((s) => s.spectralId === "black_hole");
      let soulRolled = false;
      let blackHoleRolled = false;
      const results: ShopOffer[] = [];
      for (let slot = 0; slot < choiceCount; slot++) {
        if (!soulRolled && soulDef && rng() < 0.003) {
          soulRolled = true;
          results.push({
            kind: "spectral" as const,
            id: choiceId(slot),
            spectralId: soulDef.spectralId,
            name: soulDef.name,
            cost: soulDef.cost,
            description: soulDef.description,
            secret: soulDef.secret,
          });
          continue;
        }
        if (!blackHoleRolled && blackHoleDef && rng() < 0.003) {
          blackHoleRolled = true;
          results.push({
            kind: "spectral" as const,
            id: choiceId(slot),
            spectralId: blackHoleDef.spectralId,
            name: blackHoleDef.name,
            cost: blackHoleDef.cost,
            description: blackHoleDef.description,
            secret: blackHoleDef.secret,
          });
          continue;
        }
        const spec = regular.shift();
        if (!spec) break;
        results.push({
          kind: "spectral" as const,
          id: choiceId(slot),
          spectralId: spec.spectralId,
          name: spec.name,
          cost: spec.cost,
          description: spec.description,
          secret: spec.secret,
        });
      }
      return results;
    }
  }
}

export function getEligibleVouchers(owned: readonly VoucherId[] = []): VoucherDef[] {
  return Object.values(VOUCHER_DEFS).filter(
    (v) => !owned.includes(v.id) && (!v.requires || owned.includes(v.requires)),
  );
}

export function rollAnteVoucher(
  seed: string | number,
  ante: number,
  owned: readonly VoucherId[] = [],
): VoucherDef | null {
  const rng = createSeededRng(JSON.stringify(["voucher", seed, ante]));
  const eligible = getEligibleVouchers(owned);
  const voucher = shuffle(eligible, rng)[0];
  return voucher ? { ...voucher } : null;
}

export function applyVoucherDiscount(cost: number, owned?: readonly VoucherId[]): number {
  if (owned?.includes("liquidation")) return discountPrice(cost, 0.5);
  return owned?.includes("clearance_sale") ? discountPrice(cost, 0.25) : cost;
}
