export type SpectralId =
  | "familiar"
  | "grim"
  | "incantation"
  | "talisman"
  | "aura"
  | "wraith"
  | "sigil"
  | "ouija"
  | "ectoplasm"
  | "immolate"
  | "ankh"
  | "deja_vu"
  | "hex"
  | "trance"
  | "medium"
  | "cryptid"
  | "soul"
  | "black_hole";

export type SpectralEffect =
  | { kind: "add_enhanced_face"; count: 3 }
  | { kind: "add_enhanced_aces"; count: 2 }
  | { kind: "add_enhanced_numbers"; count: 4 }
  | { kind: "seal"; seal: "gold" | "red" | "blue" | "purple"; maxCards: 1 }
  | { kind: "edition"; maxCards: 1 }
  | { kind: "rare_joker_zero_money" }
  | { kind: "all_one_suit" }
  | { kind: "all_one_rank_minus_hand" }
  | { kind: "negative_joker_minus_hand" }
  | { kind: "destroy_random_money"; destroyCount: 5; money: 20 }
  | { kind: "copy_joker_destroy_others" }
  | { kind: "polychrome_joker_destroy_others" }
  | { kind: "copy_card"; copies: 2; maxCards: 1 }
  | { kind: "legendary_joker" }
  | { kind: "upgrade_all_hands" };

export type SpectralDef = {
  spectralId: SpectralId;
  name: string;
  cost: number;
  description: string;
  effect: SpectralEffect;
  secret?: boolean;
};

const SPECTRAL_CATALOG = [
  {
    spectralId: "familiar",
    name: "Familiar",
    description: "Destroy 1 random card in your hand, add 3 random Enhanced face cards to your hand",
    effect: { kind: "add_enhanced_face", count: 3 },
  },
  {
    spectralId: "grim",
    name: "Grim",
    description: "Destroy 1 random card in your hand, add 2 random Enhanced Aces to your hand",
    effect: { kind: "add_enhanced_aces", count: 2 },
  },
  {
    spectralId: "incantation",
    name: "Incantation",
    description: "Destroy 1 random card in your hand, add 4 random Enhanced numbered cards to your hand",
    effect: { kind: "add_enhanced_numbers", count: 4 },
  },
  {
    spectralId: "talisman",
    name: "Talisman",
    description: "Add a Gold Seal to 1 selected card in your hand",
    effect: { kind: "seal", seal: "gold", maxCards: 1 },
  },
  {
    spectralId: "aura",
    name: "Aura",
    description: "Add Foil, Holographic, or Polychrome effect to 1 selected card in hand",
    effect: { kind: "edition", maxCards: 1 },
  },
  {
    spectralId: "wraith",
    name: "Wraith",
    description: "Creates a random Rare Joker, sets money to $0",
    effect: { kind: "rare_joker_zero_money" },
  },
  {
    spectralId: "sigil",
    name: "Sigil",
    description: "Converts all cards in hand to a single random suit",
    effect: { kind: "all_one_suit" },
  },
  {
    spectralId: "ouija",
    name: "Ouija",
    description: "Converts all cards in hand to a single random rank, -1 hand size",
    effect: { kind: "all_one_rank_minus_hand" },
  },
  {
    spectralId: "ectoplasm",
    name: "Ectoplasm",
    description: "Add Negative to a random Joker, -1 hand size",
    effect: { kind: "negative_joker_minus_hand" },
  },
  {
    spectralId: "immolate",
    name: "Immolate",
    description: "Destroys 5 random cards in hand, gain $20",
    effect: { kind: "destroy_random_money", destroyCount: 5, money: 20 },
  },
  {
    spectralId: "ankh",
    name: "Ankh",
    description: "Create a copy of a random Joker, destroy all other Jokers",
    effect: { kind: "copy_joker_destroy_others" },
  },
  {
    spectralId: "deja_vu",
    name: "Deja Vu",
    description: "Add a Red Seal to 1 selected card in your hand",
    effect: { kind: "seal", seal: "red", maxCards: 1 },
  },
  {
    spectralId: "hex",
    name: "Hex",
    description: "Add Polychrome to a random Joker, destroy all other Jokers",
    effect: { kind: "polychrome_joker_destroy_others" },
  },
  {
    spectralId: "trance",
    name: "Trance",
    description: "Add a Blue Seal to 1 selected card in your hand",
    effect: { kind: "seal", seal: "blue", maxCards: 1 },
  },
  {
    spectralId: "medium",
    name: "Medium",
    description: "Add a Purple Seal to 1 selected card in your hand",
    effect: { kind: "seal", seal: "purple", maxCards: 1 },
  },
  {
    spectralId: "cryptid",
    name: "Cryptid",
    description: "Create 2 copies of 1 selected card in your hand",
    effect: { kind: "copy_card", copies: 2, maxCards: 1 },
  },
  {
    spectralId: "soul",
    name: "The Soul",
    description: "Creates a Legendary Joker",
    effect: { kind: "legendary_joker" },
    secret: true,
  },
  {
    spectralId: "black_hole",
    name: "Black Hole",
    description: "Upgrade every poker hand by 1 level",
    effect: { kind: "upgrade_all_hands" },
    secret: true,
  },
] satisfies readonly Omit<SpectralDef, "cost">[];

export const SPECTRAL_DEFS: readonly SpectralDef[] = SPECTRAL_CATALOG.map((spectral) => ({
  ...spectral,
  cost: 4,
}));

export function getSpectralDef(id: string): SpectralDef | undefined {
  return SPECTRAL_DEFS.find((spectral) => spectral.spectralId === id);
}
