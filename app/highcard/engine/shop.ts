import { createStandardDeck, HAND_TABLE, JOKER_DEFS } from "./content.ts";
import { createSeededRng, pickRandom } from "./rng.ts";
import type { Card, Edition, Enhancement, HandId, JokerDef, JokerId, JokerRarity, Suit } from "./types.ts";

const PLANET_NAMES: Record<HandId, string> = {
  high_card: "Pluto",
  pair: "Mercury",
  two_pair: "Uranus",
  three_of_a_kind: "Venus",
  straight: "Saturn",
  flush: "Jupiter",
  full_house: "Earth",
  four_of_a_kind: "Mars",
  straight_flush: "Neptune",
  five_of_a_kind: "Planet X",
  flush_house: "Ceres",
  flush_five: "Eris",
};

type PlanetDef = {
  handId: HandId;
  name: string;
  cost: number;
  secret: boolean;
};

export const PLANET_DEFS: readonly PlanetDef[] = Object.values(HAND_TABLE).map((hand) => ({
  handId: hand.id,
  name: PLANET_NAMES[hand.id],
  cost: 3,
  secret: hand.secret ?? false,
}));

type TarotEffect =
  | { kind: "enhance"; enhancement: Enhancement; maxCards: number }
  | { kind: "suit"; suit: Suit; maxCards: number }
  | { kind: "rank_up"; maxCards: number }
  | { kind: "copy" }
  | { kind: "double_money" }
  | { kind: "joker_value" }
  | { kind: "destroy"; maxCards: number }
  | { kind: "last_consumable" }
  | { kind: "spawn_planets"; count: number }
  | { kind: "spawn_tarots"; count: number }
  | { kind: "wheel_edition" }
  | { kind: "spawn_joker" };

type TarotDef = {
  tarotId: string;
  name: string;
  cost: number;
  effect: TarotEffect;
};

const TAROT_CATALOG = [
  { tarotId: "fool", name: "The Fool", effect: { kind: "last_consumable" } },
  { tarotId: "magician", name: "The Magician", effect: { kind: "enhance", enhancement: "lucky", maxCards: 2 } },
  { tarotId: "high_priestess", name: "The High Priestess", effect: { kind: "spawn_planets", count: 2 } },
  { tarotId: "empress", name: "The Empress", effect: { kind: "enhance", enhancement: "mult", maxCards: 2 } },
  { tarotId: "emperor", name: "The Emperor", effect: { kind: "spawn_tarots", count: 2 } },
  { tarotId: "hierophant", name: "The Hierophant", effect: { kind: "enhance", enhancement: "bonus", maxCards: 2 } },
  { tarotId: "lovers", name: "The Lovers", effect: { kind: "enhance", enhancement: "wild", maxCards: 1 } },
  { tarotId: "chariot", name: "The Chariot", effect: { kind: "enhance", enhancement: "steel", maxCards: 1 } },
  { tarotId: "justice", name: "Justice", effect: { kind: "enhance", enhancement: "glass", maxCards: 1 } },
  { tarotId: "hermit", name: "The Hermit", effect: { kind: "double_money" } },
  { tarotId: "wheel_of_fortune", name: "Wheel of Fortune", effect: { kind: "wheel_edition" } },
  { tarotId: "strength", name: "Strength", effect: { kind: "rank_up", maxCards: 2 } },
  { tarotId: "hanged_man", name: "The Hanged Man", effect: { kind: "destroy", maxCards: 2 } },
  { tarotId: "death", name: "Death", effect: { kind: "copy" } },
  { tarotId: "temperance", name: "Temperance", effect: { kind: "joker_value" } },
  { tarotId: "devil", name: "The Devil", effect: { kind: "enhance", enhancement: "gold", maxCards: 1 } },
  { tarotId: "tower", name: "The Tower", effect: { kind: "enhance", enhancement: "stone", maxCards: 1 } },
  { tarotId: "star", name: "The Star", effect: { kind: "suit", suit: "diamonds", maxCards: 3 } },
  { tarotId: "moon", name: "The Moon", effect: { kind: "suit", suit: "clubs", maxCards: 3 } },
  { tarotId: "sun", name: "The Sun", effect: { kind: "suit", suit: "hearts", maxCards: 3 } },
  { tarotId: "judgement", name: "Judgement", effect: { kind: "spawn_joker" } },
  { tarotId: "world", name: "The World", effect: { kind: "suit", suit: "spades", maxCards: 3 } },
] satisfies readonly Omit<TarotDef, "cost">[];

export const TAROT_DEFS: readonly TarotDef[] = TAROT_CATALOG.map((tarot) => ({ ...tarot, cost: 3 }));

export type ConsumableOffer =
  | (PlanetDef & { kind: "planet"; id: string; negative?: boolean })
  | (TarotDef & { kind: "tarot"; id: string; negative?: boolean })
  | {
      kind: "spectral";
      id: string;
      spectralId: string;
      name: string;
      cost: number;
      description: string;
      secret?: boolean;
      negative?: boolean;
    };

type ShopRarity = Exclude<JokerRarity, "legendary">;

type ShopEdition = Edition;

export type ShopOffer =
  | ConsumableOffer
  | { kind: "card"; id: string; card: Card; cost: number }
  | {
      kind: "joker";
      id: string;
      jokerId: JokerId;
      name: string;
      rarity: ShopRarity;
      edition: ShopEdition;
      cost: number;
    };

type ShopOptions = {
  playedHands?: readonly HandId[];
  ownedJokers?: readonly JokerId[];
  ownedConsumables?: readonly ConsumableOffer[];
  grosMichelExtinct?: boolean;
  extraSlots?: number;
  magicTrick?: boolean;
  illusion?: boolean;
};

const EDITION_COST: Record<ShopEdition, number> = {
  base: 0,
  foil: 2,
  holographic: 3,
  polychrome: 5,
  negative: 5,
};

function rollEdition(rng: () => number): ShopEdition {
  const roll = rng();
  if (roll < 0.003) return "negative";
  if (roll < 0.006) return "polychrome";
  if (roll < 0.020) return "holographic";
  if (roll < 0.040) return "foil";
  return "base";
}

export function rollShopOffers(seed: string | number, options: ShopOptions = {}): ShopOffer[] {
  const rng = createSeededRng(seed);
  const jokers = Object.values(JOKER_DEFS)
    .filter((joker): joker is JokerDef & { rarity: ShopRarity } => joker.rarity !== "legendary")
    .filter((joker) => joker.id !== "cavendish" || options.grosMichelExtinct === true)
    .filter((joker) => joker.id !== "gros_michel" || options.grosMichelExtinct !== true)
    .filter((joker) => !options.ownedJokers?.includes(joker.id));
  const planets = PLANET_DEFS.filter((planet) =>
    (!planet.secret || options.playedHands?.includes(planet.handId)) &&
    !options.ownedConsumables?.some((card) => card.kind === "planet" && card.handId === planet.handId),
  );
  const tarots = TAROT_DEFS.filter((tarot) =>
    !options.ownedConsumables?.some((card) => card.kind === "tarot" && card.tarotId === tarot.tarotId),
  );

  const slotCount = 2 + Math.max(0, options.extraSlots ?? 0);
  const offers: ShopOffer[] = [];
  for (let slot = 0; slot < slotCount; slot++) {
    const id = JSON.stringify([seed, slot]);
    const jokerWeight = jokers.length > 0 ? 5 : 0;
    const tarotWeight = tarots.length > 0 ? 2 : 0;
    const planetWeight = planets.length > 0 ? 2 : 0;
    const totalWeight = jokerWeight + tarotWeight + planetWeight + (options.magicTrick ? 2 : 0);
    if (totalWeight === 0) break;

    const slotRoll = rng() * totalWeight;
    if (slotRoll < jokerWeight) {
      const roll = rng();
      const rarity = roll < 0.70 ? "common" : roll < 0.95 ? "uncommon" : "rare";
      const matching = jokers.filter((joker) => joker.rarity === rarity);
      const joker = pickRandom(matching.length > 0 ? matching : jokers, rng);
      jokers.splice(jokers.indexOf(joker), 1);
      const edition = rollEdition(rng);
      offers.push({
        kind: "joker", id, jokerId: joker.id, name: joker.name, rarity: joker.rarity,
        edition, cost: joker.cost + EDITION_COST[edition],
      });
    } else if (slotRoll >= jokerWeight + tarotWeight + planetWeight) {
      const card = { ...pickRandom(createStandardDeck(), rng), id };
      if (options.illusion) {
        if (rng() < 0.4) card.enhancement = pickRandom(["bonus", "mult", "wild", "glass", "steel", "stone", "gold", "lucky"] as const, rng);
        if (rng() < 0.08) card.edition = pickRandom(["foil", "holographic", "polychrome"] as const, rng);
        if (rng() < 0.2) card.seal = pickRandom(["red", "blue", "gold", "purple"] as const, rng);
      }
      offers.push({ kind: "card", id, card, cost: 1 + Math.floor(rng() * 3) });
    } else if (slotRoll >= jokerWeight + tarotWeight) {
      const index = Math.floor(rng() * planets.length);
      const [planet] = planets.splice(index, 1);
      offers.push({ ...planet, kind: "planet", id });
    } else {
      const index = Math.floor(rng() * tarots.length);
      const [tarot] = tarots.splice(index, 1);
      offers.push({ ...tarot, kind: "tarot", id });
    }
  }
  return offers;
}

export function getRerollCost(paidRerolls: number, discount = 0): number {
  return Math.max(0, 5 + paidRerolls - discount);
}

export function calculateInterest(money: number, cap = 5): number {
  return Math.max(0, Math.min(cap, Math.floor(money / 5)));
}

export function getSellValue(cost: number): number {
  return Math.max(1, Math.floor(cost / 2));
}
