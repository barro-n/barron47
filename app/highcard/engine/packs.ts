import { createStandardDeck, JOKER_DEFS } from "./content.ts";
import { createSeededRng, pickRandom, shuffle } from "./rng.ts";
import { PLANET_DEFS, TAROT_DEFS, type ConsumableOffer, type ShopOffer } from "./shop.ts";
import type { Card, Edition, Enhancement, HandId, JokerDef, JokerId, Seal } from "./types.ts";

export type PackKind = "arcana" | "celestial" | "buffoon" | "standard";

export type PackOffer = {
  id: string;
  kind: PackKind;
  name: string;
  cost: number;
  description: string;
  choiceCount: number;
};

export type VoucherId =
  | "overstock"
  | "seed_money"
  | "grabber"
  | "wasteful"
  | "crystal_ball"
  | "reroll_surplus"
  | "clearance_sale"
  | "paint_brush";

export type VoucherDef = {
  id: VoucherId;
  name: string;
  cost: number;
  description: string;
};

export const VOUCHER_DEFS: Record<VoucherId, VoucherDef> = {
  overstock: { id: "overstock", name: "Overstock", cost: 10, description: "+1 card slot in the shop." },
  seed_money: { id: "seed_money", name: "Seed Money", cost: 10, description: "Raise the interest cap to $10." },
  grabber: { id: "grabber", name: "Grabber", cost: 10, description: "+1 hand per round." },
  wasteful: { id: "wasteful", name: "Wasteful", cost: 10, description: "+1 discard per round." },
  crystal_ball: { id: "crystal_ball", name: "Crystal Ball", cost: 10, description: "+1 consumable slot." },
  reroll_surplus: { id: "reroll_surplus", name: "Reroll Surplus", cost: 10, description: "Shop rerolls cost $2 less." },
  clearance_sale: { id: "clearance_sale", name: "Clearance Sale", cost: 10, description: "Get 25% off shop prices." },
  paint_brush: { id: "paint_brush", name: "Paint Brush", cost: 10, description: "+1 hand size." },
};

const PACK_DEFS: Record<PackKind, Omit<PackOffer, "id">> = {
  arcana: { kind: "arcana", name: "Arcana Pack", cost: 4, description: "Choose 1 of 3 Tarot cards.", choiceCount: 3 },
  celestial: { kind: "celestial", name: "Celestial Pack", cost: 4, description: "Choose 1 of 3 Planet cards.", choiceCount: 3 },
  buffoon: { kind: "buffoon", name: "Buffoon Pack", cost: 4, description: "Choose 1 of 2 Jokers.", choiceCount: 2 },
  standard: { kind: "standard", name: "Standard Pack", cost: 4, description: "Choose 1 of 3 playing cards.", choiceCount: 3 },
};

const ENHANCEMENTS: readonly Exclude<Enhancement, "none">[] = [
  "bonus", "mult", "wild", "glass", "steel", "stone", "gold", "lucky",
];
const EDITIONS: readonly Exclude<Edition, "base" | "negative">[] = ["foil", "holographic", "polychrome"];
const SEALS: readonly Exclude<Seal, "none">[] = ["gold", "red", "blue", "purple"];

function discountPrice(cost: number, discount: number): number {
  return Math.max(1, Math.floor(cost * (1 - discount)));
}

export function rollShopPacks(seed: string | number, options: { discount?: number } = {}): PackOffer[] {
  const rng = createSeededRng(JSON.stringify(["packs", seed]));
  return shuffle(Object.values(PACK_DEFS), rng).slice(0, 2).map((pack) => ({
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
      return shuffle(tarots, rng).slice(0, choiceCount).map((tarot, slot) => ({
        ...tarot, effect: { ...tarot.effect }, kind: "tarot", id: choiceId(slot),
      }));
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
      return shuffle(jokers, rng).slice(0, choiceCount).map((joker, slot) => ({
        kind: "joker", id: choiceId(slot), jokerId: joker.id,
        name: joker.name, rarity: joker.rarity, edition: "base", cost: joker.cost,
      }));
    }
    case "standard":
      return shuffle(createStandardDeck(), rng).slice(0, choiceCount).map((card, slot) => ({
        ...card,
        id: choiceId(slot),
        enhancement: rng() < 0.4 ? pickRandom(ENHANCEMENTS, rng) : "none",
        edition: rng() < 0.08 ? pickRandom(EDITIONS, rng) : "base",
        seal: rng() < 0.2 ? pickRandom(SEALS, rng) : "none",
      }));
  }
}

export function rollAnteVoucher(
  seed: string | number,
  ante: number,
  owned: readonly VoucherId[] = [],
): VoucherDef | null {
  const rng = createSeededRng(JSON.stringify(["voucher", seed, ante]));
  const voucher = shuffle(Object.values(VOUCHER_DEFS), rng).find(({ id }) => !owned.includes(id));
  return voucher ? { ...voucher } : null;
}

export function applyVoucherDiscount(cost: number, owned?: readonly VoucherId[]): number {
  return owned?.includes("clearance_sale") ? discountPrice(cost, 0.25) : cost;
}
