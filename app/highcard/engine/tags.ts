import { createSeededRng, pickRandom } from "./rng.ts";

export type TagId =
  | "uncommon"
  | "rare"
  | "negative"
  | "foil"
  | "holographic"
  | "polychrome"
  | "investment"
  | "voucher"
  | "boss"
  | "standard"
  | "charm"
  | "meteor"
  | "buffoon"
  | "handy"
  | "garbage"
  | "ethereal"
  | "coupon"
  | "double"
  | "juggle"
  | "d6"
  | "top_up"
  | "speed"
  | "economy"
  | "orbital";

export type TagDef = {
  id: TagId;
  name: string;
  description: string;
  minAnte: number;
  shortLabel: string;
};

export const TAG_DEFS: Record<TagId, TagDef> = {
  // --- minAnte: 1 (15 tags) ---
  uncommon: {
    id: "uncommon",
    name: "Uncommon Tag",
    description: "Shop has a free Uncommon Joker",
    minAnte: 1,
    shortLabel: "UNC",
  },
  rare: {
    id: "rare",
    name: "Rare Tag",
    description: "Shop has a free Rare Joker",
    minAnte: 1,
    shortLabel: "RARE",
  },
  foil: {
    id: "foil",
    name: "Foil Tag",
    description: "Next base edition shop Joker is free and becomes Foil",
    minAnte: 1,
    shortLabel: "FOIL",
  },
  holographic: {
    id: "holographic",
    name: "Holographic Tag",
    description: "Next base edition shop Joker is free and becomes Holographic",
    minAnte: 1,
    shortLabel: "HOLO",
  },
  polychrome: {
    id: "polychrome",
    name: "Polychrome Tag",
    description: "Next base edition shop Joker is free and becomes Polychrome",
    minAnte: 1,
    shortLabel: "POLY",
  },
  investment: {
    id: "investment",
    name: "Investment Tag",
    description: "After defeating the Boss Blind, gain $25",
    minAnte: 1,
    shortLabel: "+$25",
  },
  voucher: {
    id: "voucher",
    name: "Voucher Tag",
    description: "Adds one Voucher to the next shop",
    minAnte: 1,
    shortLabel: "VCHR",
  },
  boss: {
    id: "boss",
    name: "Boss Tag",
    description: "Rerolls the Boss Blind",
    minAnte: 1,
    shortLabel: "BOSS",
  },
  charm: {
    id: "charm",
    name: "Charm Tag",
    description: "Gives a free Mega Arcana Pack",
    minAnte: 1,
    shortLabel: "ARCA",
  },
  handy: {
    id: "handy",
    name: "Handy Tag",
    description: "Gives $1 per played hand this run",
    minAnte: 1,
    shortLabel: "HND$",
  },
  ethereal: {
    id: "ethereal",
    name: "Ethereal Tag",
    description: "Gives a free Spectral Pack",
    minAnte: 1,
    shortLabel: "SPEC",
  },
  coupon: {
    id: "coupon",
    name: "Coupon Tag",
    description: "Initial cards and booster packs in next shop are free",
    minAnte: 1,
    shortLabel: "FREE",
  },
  double: {
    id: "double",
    name: "Double Tag",
    description: "Gives a copy of the next selected Tag",
    minAnte: 1,
    shortLabel: "2xTAG",
  },
  juggle: {
    id: "juggle",
    name: "Juggle Tag",
    description: "+3 hand size next round",
    minAnte: 1,
    shortLabel: "+3HND",
  },
  d6: {
    id: "d6",
    name: "D6 Tag",
    description: "Rerolls in next shop start at $0",
    minAnte: 1,
    shortLabel: "D6",
  },

  // --- minAnte: 2 (9 tags) ---
  negative: {
    id: "negative",
    name: "Negative Tag",
    description: "Next base edition shop Joker is free and becomes Negative",
    minAnte: 2,
    shortLabel: "NEG",
  },
  standard: {
    id: "standard",
    name: "Standard Tag",
    description: "Gives a free Mega Standard Pack",
    minAnte: 2,
    shortLabel: "STD",
  },
  meteor: {
    id: "meteor",
    name: "Meteor Tag",
    description: "Gives a free Mega Celestial Pack",
    minAnte: 2,
    shortLabel: "CEL",
  },
  buffoon: {
    id: "buffoon",
    name: "Buffoon Tag",
    description: "Gives a free Mega Buffoon Pack",
    minAnte: 2,
    shortLabel: "BUFF",
  },
  garbage: {
    id: "garbage",
    name: "Garbage Tag",
    description: "Gives $1 per unused discard this run",
    minAnte: 2,
    shortLabel: "DSC$",
  },
  top_up: {
    id: "top_up",
    name: "Top-up Tag",
    description: "Create up to 2 Common Jokers (Must have room)",
    minAnte: 2,
    shortLabel: "2JKR",
  },
  speed: {
    id: "speed",
    name: "Speed Tag",
    description: "Gives $5 per skipped Blind this run",
    minAnte: 2,
    shortLabel: "SPD$",
  },
  economy: {
    id: "economy",
    name: "Economy Tag",
    description: "Doubles your money (Max of $40)",
    minAnte: 2,
    shortLabel: "2x$",
  },
  orbital: {
    id: "orbital",
    name: "Orbital Tag",
    description: "Upgrade a random poker hand by 3 levels",
    minAnte: 2,
    shortLabel: "+3LVL",
  },
};

const ALL_TAG_DEFS: readonly TagDef[] = Object.values(TAG_DEFS);

/** Return all tag definitions eligible at the given ante. */
export function getEligibleTags(ante: number): TagDef[] {
  return ALL_TAG_DEFS.filter((tag) => tag.minAnte <= ante);
}

/** Deterministically roll a skip tag for a Small or Big Blind. */
export function rollBlindTag(
  seed: string | number,
  ante: number,
  blind: "small" | "big",
  excludeId?: TagId,
): TagDef {
  const rng = createSeededRng(`${seed}:tag:${ante}:${blind}`);
  const eligible = getEligibleTags(ante);
  const pool =
    excludeId !== undefined && eligible.length > 1
      ? eligible.filter((tag) => tag.id !== excludeId)
      : eligible;
  return pickRandom(pool, rng);
}

/** Look up a tag definition by its ID. */
export function getTagDef(id: TagId): TagDef {
  return TAG_DEFS[id];
}
