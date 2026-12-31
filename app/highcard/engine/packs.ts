import { createStandardDeck, JOKER_DEFS } from "./content.ts";
import { createSeededRng, pickRandom, shuffle } from "./rng.ts";
import { PLANET_DEFS, TAROT_DEFS, type ConsumableOffer, type ShopOffer } from "./shop.ts";
import { SPECTRAL_DEFS } from "./spectral.ts";
import type { Card, Edition, Enhancement, HandId, JokerDef, JokerId, Seal } from "./types.ts";

export type PackKind = "arcana" | "celestial" | "buffoon" | "standard" | "spectral";

export type PackOffer = {
  id: string;
  kind: PackKind;
  name: string;
  cost: number;
  description: string;
  choiceCount: number;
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
const CARD_EDITIONS: readonly Exclude<Edition, "base" | "negative">[] = ["foil", "holographic", "polychrome"];
const SEALS: readonly Exclude<Seal, "none">[] = ["gold", "red", "blue", "purple"];

function discountPrice(cost: number, discount: number): number {
  return Math.max(1, Math.floor(cost * (1 - discount)));
}

const PACK_WEIGHTS: Record<PackKind, number> = {
  arcana: 4,
  celestial: 4,
  standard: 4,
  buffoon: 3,
  spectral: 1,
};

export function rollShopPacks(seed: string | number, options: { discount?: number } = {}): PackOffer[] {
  const rng = createSeededRng(JSON.stringify(["packs", seed]));
  const pool = Object.values(PACK_DEFS);
  const picked: Array<Omit<PackOffer, "id">> = [];
  for (let slot = 0; slot < 2 && pool.length > 0; slot++) {
    const totalWeight = pool.reduce((sum, pack) => sum + PACK_WEIGHTS[pack.kind], 0);
    let roll = rng() * totalWeight;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= PACK_WEIGHTS[pool[i].kind];
      if (roll < 0) {
        idx = i;
        break;
      }
    }
    const [chosen] = pool.splice(idx, 1);
    picked.push(chosen);
  }
  return picked.map((pack) => ({
    ...pack,
    id: JSON.stringify(["pack", seed, pack.kind]),
    cost: discountPrice(pack.cost, options.discount ?? 0),
  }));
}

export function rollPackChoices(
  seed: string | number,
  kind: PackKind,
  options: {
    playedHands?: readonly HandId[];
    ownedJokers?: readonly JokerId[];
    ownedConsumables?: readonly ConsumableOffer[];
    grosMichelExtinct?: boolean;
  } = {},
): Array<ShopOffer | Card> {
  const rng = createSeededRng(JSON.stringify(["pack-choices", seed, kind]));
  const { choiceCount } = PACK_DEFS[kind];
  const choiceId = (slot: number) => JSON.stringify(["pack-choice", seed, kind, slot]);

  switch (kind) {
    case "arcana": {
      const tarots = TAROT_DEFS.filter(
        (tarot) => !options.ownedConsumables?.some((card) => card.kind === "tarot" && card.tarotId === tarot.tarotId),
      );
      const soulDef = SPECTRAL_DEFS.find((s) => s.spectralId === "soul");
      return shuffle(tarots, rng).slice(0, choiceCount).map((tarot, slot) => {
        if (soulDef && rng() < 0.003) {
          return {
            kind: "spectral" as const,
            id: choiceId(slot),
            spectralId: soulDef.spectralId,
            name: soulDef.name,
            cost: soulDef.cost,
            description: soulDef.description,
            secret: true,
          };
        }
        return { ...tarot, effect: { ...tarot.effect }, kind: "tarot" as const, id: choiceId(slot) };
      });
    }
    case "celestial": {
      const planets = PLANET_DEFS.filter(
        (planet) =>
          (!planet.secret || options.playedHands?.includes(planet.handId)) &&
          !options.ownedConsumables?.some((card) => card.kind === "planet" && card.handId === planet.handId),
      );
      return shuffle(planets, rng).slice(0, choiceCount).map((planet, slot) => ({
        ...planet, kind: "planet", id: choiceId(slot),
      }));
    }
    case "buffoon": {
      const jokers = Object.values(JOKER_DEFS).filter(
        (joker): joker is JokerDef & { rarity: Exclude<JokerDef["rarity"], "legendary"> } =>
          joker.rarity !== "legendary" &&
          (joker.id !== "cavendish" || options.grosMichelExtinct === true) &&
          (joker.id !== "gros_michel" || options.grosMichelExtinct !== true) &&
          !options.ownedJokers?.includes(joker.id),
      );
      return shuffle(jokers, rng).slice(0, choiceCount).map((joker, slot) => {
        const edRoll = rng();
        const edition: Edition = edRoll < 0.003 ? "negative" : edRoll < 0.006 ? "polychrome" : edRoll < 0.02 ? "holographic" : edRoll < 0.04 ? "foil" : "base";
        return {
          kind: "joker", id: choiceId(slot), jokerId: joker.id,
          name: joker.name, rarity: joker.rarity, edition, cost: joker.cost,
        };
      });
    }
    case "standard":
      return shuffle(createStandardDeck(), rng).slice(0, choiceCount).map((card, slot) => ({
        ...card,
        id: choiceId(slot),
        enhancement: rng() < 0.4 ? pickRandom(ENHANCEMENTS, rng) : "none",
        edition: rng() < 0.08 ? pickRandom(CARD_EDITIONS, rng) : "base",
        seal: rng() < 0.2 ? pickRandom(SEALS, rng) : "none",
      }));
    case "spectral": {
      const regular = SPECTRAL_DEFS.filter((s) => !s.secret);
      const soulDef = SPECTRAL_DEFS.find((s) => s.spectralId === "soul");
      return shuffle(regular, rng).slice(0, choiceCount).map((spec, slot) => {
        const chosen = soulDef && rng() < 0.003 ? soulDef : spec;
        return {
          kind: "spectral" as const,
          id: choiceId(slot),
          spectralId: chosen.spectralId,
          name: chosen.name,
          cost: chosen.cost,
          description: chosen.description,
          secret: chosen.secret,
        };
      });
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
