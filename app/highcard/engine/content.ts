import { createSeededRng, pickRandom } from "./rng.ts";
import type {
  BossBlindDef,
  BossBlindId,
  Card,
  DeckDef,
  DeckId,
  HandId,
  HandStats,
  JokerDef,
  JokerId,
  Rank,
  StakeDef,
  StakeId,
  Suit,
} from "./types.ts";

/** Exact base Chips, Mult, and Planet level-up increments from Balatro. */
export const HAND_TABLE: Record<HandId, HandStats> = {
  high_card: { id: "high_card", name: "High Card", baseChips: 5, baseMult: 1, levelChips: 10, levelMult: 1 },
  pair: { id: "pair", name: "Pair", baseChips: 10, baseMult: 2, levelChips: 15, levelMult: 1 },
  two_pair: { id: "two_pair", name: "Two Pair", baseChips: 20, baseMult: 2, levelChips: 20, levelMult: 1 },
  three_of_a_kind: { id: "three_of_a_kind", name: "Three of a Kind", baseChips: 30, baseMult: 3, levelChips: 20, levelMult: 2 },
  straight: { id: "straight", name: "Straight", baseChips: 30, baseMult: 4, levelChips: 30, levelMult: 3 },
  flush: { id: "flush", name: "Flush", baseChips: 35, baseMult: 4, levelChips: 15, levelMult: 2 },
  full_house: { id: "full_house", name: "Full House", baseChips: 40, baseMult: 4, levelChips: 25, levelMult: 2 },
  four_of_a_kind: { id: "four_of_a_kind", name: "Four of a Kind", baseChips: 60, baseMult: 7, levelChips: 30, levelMult: 3 },
  straight_flush: { id: "straight_flush", name: "Straight Flush", baseChips: 100, baseMult: 8, levelChips: 40, levelMult: 4 },
  five_of_a_kind: { id: "five_of_a_kind", name: "Five of a Kind", baseChips: 120, baseMult: 12, levelChips: 35, levelMult: 3, secret: true },
  flush_house: { id: "flush_house", name: "Flush House", baseChips: 140, baseMult: 14, levelChips: 40, levelMult: 4, secret: true },
  flush_five: { id: "flush_five", name: "Flush Five", baseChips: 160, baseMult: 16, levelChips: 50, levelMult: 3, secret: true },
};

export const HAND_ORDER: readonly HandId[] = [
  "flush_five",
  "flush_house",
  "five_of_a_kind",
  "straight_flush",
  "four_of_a_kind",
  "full_house",
  "flush",
  "straight",
  "three_of_a_kind",
  "two_pair",
  "pair",
  "high_card",
];

export function createInitialHandLevels(): Record<HandId, number> {
  return {
    high_card: 1,
    pair: 1,
    two_pair: 1,
    three_of_a_kind: 1,
    straight: 1,
    flush: 1,
    full_house: 1,
    four_of_a_kind: 1,
    straight_flush: 1,
    five_of_a_kind: 1,
    flush_house: 1,
    flush_five: 1,
  };
}

export function getHandStatsForLevel(handId: HandId, level: number): { chips: number; mult: number } {
  const def = HAND_TABLE[handId];
  const lv = Math.max(1, Math.floor(level));
  return {
    chips: def.baseChips + (lv - 1) * def.levelChips,
    mult: def.baseMult + (lv - 1) * def.levelMult,
  };
}

/** Standard White Stake base Small Blind chip requirements (Antes 1–8). */
const ANTE_BASE_CHIPS: readonly number[] = [
  300, // Ante 1
  800, // Ante 2
  2000, // Ante 3
  5000, // Ante 4
  11000, // Ante 5
  20000, // Ante 6
  35000, // Ante 7
  50000, // Ante 8
];

export function getBaseAnteTarget(ante: number): number {
  const level = Math.floor(ante);
  if (level < 1) return 100;
  if (level <= ANTE_BASE_CHIPS.length) return ANTE_BASE_CHIPS[level - 1];
  const k = 0.75;
  const a = 50000;
  const b = 1.6;
  const c = level - 8;
  const d = 1 + 0.2 * c;
  const amount = Math.floor(a * Math.pow(b + Math.pow(k * c, d), c));
  const step = Math.pow(10, Math.floor(Math.log10(amount) - 1));
  return amount - (amount % step);
}

export function getBlindTarget(
  ante: number,
  kind: "small" | "big" | "boss",
  bossDef?: BossBlindDef,
): number {
  const base = getBaseAnteTarget(ante);
  if (kind === "small") return base;
  if (kind === "big") return Math.round(base * 1.5);
  return Math.round(base * (bossDef?.scoreMultiplier ?? 2));
}

export const BOSS_BLINDS: Record<BossBlindId, BossBlindDef> = {
  the_hook: { id: "the_hook", name: "The Hook", description: "Discards 2 random cards per hand played.", minAnte: 1, scoreMultiplier: 2 },
  the_ox: { id: "the_ox", name: "The Ox", description: "Playing your most played hand sets money to $0.", minAnte: 6, scoreMultiplier: 2 },
  the_wall: { id: "the_wall", name: "The Wall", description: "Extra large blind.", minAnte: 2, scoreMultiplier: 4 },
  the_water: { id: "the_water", name: "The Water", description: "Start with 0 discards.", minAnte: 2, scoreMultiplier: 2 },
  the_window: { id: "the_window", name: "The Window", description: "All Diamond cards are debuffed.", minAnte: 1, scoreMultiplier: 2 },
  the_head: { id: "the_head", name: "The Head", description: "All Heart cards are debuffed.", minAnte: 1, scoreMultiplier: 2 },
  the_club: { id: "the_club", name: "The Club", description: "All Club cards are debuffed.", minAnte: 1, scoreMultiplier: 2 },
  the_goad: { id: "the_goad", name: "The Goad", description: "All Spade cards are debuffed.", minAnte: 1, scoreMultiplier: 2 },
  the_plant: { id: "the_plant", name: "The Plant", description: "All face cards are debuffed.", minAnte: 4, scoreMultiplier: 2 },
  the_psychic: { id: "the_psychic", name: "The Psychic", description: "Must play 5 cards (scores 0 otherwise).", minAnte: 1, scoreMultiplier: 2 },
  the_needle: { id: "the_needle", name: "The Needle", description: "Play only 1 hand.", minAnte: 2, scoreMultiplier: 1 },
  the_eye: { id: "the_eye", name: "The Eye", description: "No repeat hand types this round.", minAnte: 3, scoreMultiplier: 2 },
  the_mouth: { id: "the_mouth", name: "The Mouth", description: "Play only 1 hand type this round.", minAnte: 2, scoreMultiplier: 2 },
  the_flint: { id: "the_flint", name: "The Flint", description: "Base Chips and Mult are halved.", minAnte: 2, scoreMultiplier: 2 },
  violet_vessel: { id: "violet_vessel", name: "Violet Vessel", description: "Very large blind.", minAnte: 8, scoreMultiplier: 6, finisher: true },
  // 9 additional standard Boss Blinds (23 standard total)
  the_arm: { id: "the_arm", name: "The Arm", description: "Decrease level of played poker hand.", minAnte: 2, scoreMultiplier: 2 },
  the_serpent: { id: "the_serpent", name: "The Serpent", description: "After Play or Discard, always draw 3 cards.", minAnte: 5, scoreMultiplier: 2 },
  the_pillar: { id: "the_pillar", name: "The Pillar", description: "Cards played previously this Ante are debuffed.", minAnte: 1, scoreMultiplier: 2 },
  the_house: { id: "the_house", name: "The House", description: "First hand is drawn face down.", minAnte: 2, scoreMultiplier: 2 },
  the_mark: { id: "the_mark", name: "The Mark", description: "All face cards are drawn face down.", minAnte: 2, scoreMultiplier: 2 },
  the_wheel: { id: "the_wheel", name: "The Wheel", description: "1 in 7 cards get drawn face down.", minAnte: 2, scoreMultiplier: 2 },
  the_fish: { id: "the_fish", name: "The Fish", description: "Cards drawn face down after each hand played.", minAnte: 2, scoreMultiplier: 2 },
  the_tooth: { id: "the_tooth", name: "The Tooth", description: "Lose $1 per card played.", minAnte: 3, scoreMultiplier: 2 },
  the_manacle: { id: "the_manacle", name: "The Manacle", description: "-1 Hand Size.", minAnte: 1, scoreMultiplier: 2 },
  // 4 additional Finisher Boss Blinds (5 finishers total, reserved for Ante 8, 16, 24, ...)
  amber_acorn: { id: "amber_acorn", name: "Amber Acorn", description: "Flips and shuffles all Joker cards.", minAnte: 8, scoreMultiplier: 2, finisher: true },
  verdant_leaf: { id: "verdant_leaf", name: "Verdant Leaf", description: "All cards debuffed until 1 Joker sold.", minAnte: 8, scoreMultiplier: 2, finisher: true },
  crimson_heart: { id: "crimson_heart", name: "Crimson Heart", description: "One random Joker disabled every hand.", minAnte: 8, scoreMultiplier: 2, finisher: true },
  cerulean_bell: { id: "cerulean_bell", name: "Cerulean Bell", description: "Forces 1 card to always be selected.", minAnte: 8, scoreMultiplier: 2, finisher: true },
};

/** Core 42-Joker catalog matching Balatro's exact mechanics and rarities. */
export const JOKER_DEFS: Record<JokerId, JokerDef> = {
  joker: { id: "joker", name: "Joker", rarity: "common", cost: 2, description: "+4 Mult." },
  greedy_joker: { id: "greedy_joker", name: "Greedy Joker", rarity: "common", cost: 5, description: "Played Diamonds give +3 Mult when scored." },
  lusty_joker: { id: "lusty_joker", name: "Lusty Joker", rarity: "common", cost: 5, description: "Played Hearts give +3 Mult when scored." },
  wrathful_joker: { id: "wrathful_joker", name: "Wrathful Joker", rarity: "common", cost: 5, description: "Played Spades give +3 Mult when scored." },
  gluttonous_joker: { id: "gluttonous_joker", name: "Gluttonous Joker", rarity: "common", cost: 5, description: "Played Clubs give +3 Mult when scored." },
  jolly_joker: { id: "jolly_joker", name: "Jolly Joker", rarity: "common", cost: 3, description: "+8 Mult if played hand contains a Pair." },
  zany_joker: { id: "zany_joker", name: "Zany Joker", rarity: "common", cost: 4, description: "+12 Mult if played hand contains a Three of a Kind." },
  mad_joker: { id: "mad_joker", name: "Mad Joker", rarity: "common", cost: 4, description: "+10 Mult if played hand contains a Two Pair." },
  crazy_joker: { id: "crazy_joker", name: "Crazy Joker", rarity: "common", cost: 4, description: "+12 Mult if played hand contains a Straight." },
  droll_joker: { id: "droll_joker", name: "Droll Joker", rarity: "common", cost: 4, description: "+10 Mult if played hand contains a Flush." },
  sly_joker: { id: "sly_joker", name: "Sly Joker", rarity: "common", cost: 3, description: "+50 Chips if played hand contains a Pair." },
  wily_joker: { id: "wily_joker", name: "Wily Joker", rarity: "common", cost: 4, description: "+100 Chips if played hand contains a Three of a Kind." },
  clever_joker: { id: "clever_joker", name: "Clever Joker", rarity: "common", cost: 4, description: "+80 Chips if played hand contains a Two Pair." },
  devious_joker: { id: "devious_joker", name: "Devious Joker", rarity: "common", cost: 4, description: "+100 Chips if played hand contains a Straight." },
  crafty_joker: { id: "crafty_joker", name: "Crafty Joker", rarity: "common", cost: 4, description: "+80 Chips if played hand contains a Flush." },
  half_joker: { id: "half_joker", name: "Half Joker", rarity: "common", cost: 5, description: "+20 Mult if played hand contains 3 or fewer cards." },
  banner: { id: "banner", name: "Banner", rarity: "common", cost: 5, description: "+30 Chips for each remaining discard." },
  mystic_summit: { id: "mystic_summit", name: "Mystic Summit", rarity: "common", cost: 5, description: "+15 Mult when 0 discards remaining." },
  fibonacci: { id: "fibonacci", name: "Fibonacci", rarity: "uncommon", cost: 8, description: "Each played A, 2, 3, 5, or 8 gives +8 Mult when scored." },
  scary_face: { id: "scary_face", name: "Scary Face", rarity: "common", cost: 4, description: "Played face cards give +30 Chips when scored." },
  even_steven: { id: "even_steven", name: "Even Steven", rarity: "common", cost: 4, description: "Played even ranks (10, 8, 6, 4, 2) give +4 Mult when scored." },
  odd_todd: { id: "odd_todd", name: "Odd Todd", rarity: "common", cost: 4, description: "Played odd ranks (A, 9, 7, 5, 3) give +31 Chips when scored." },
  scholar: { id: "scholar", name: "Scholar", rarity: "common", cost: 4, description: "Played Aces give +20 Chips and +4 Mult when scored." },
  abstract_joker: { id: "abstract_joker", name: "Abstract Joker", rarity: "common", cost: 4, description: "+3 Mult for each Joker card." },
  baron: { id: "baron", name: "Baron", rarity: "rare", cost: 8, description: "Each King held in hand gives X1.5 Mult." },
  shoot_the_moon: { id: "shoot_the_moon", name: "Shoot the Moon", rarity: "common", cost: 5, description: "Each Queen held in hand gives +13 Mult." },
  sock_and_buskin: { id: "sock_and_buskin", name: "Sock and Buskin", rarity: "uncommon", cost: 6, description: "Retrigger all played face cards." },
  hack: { id: "hack", name: "Hack", rarity: "uncommon", cost: 6, description: "Retrigger each played 2, 3, 4, or 5." },
  mime: { id: "mime", name: "Mime", rarity: "uncommon", cost: 5, description: "Retrigger all card held in hand abilities." },
  dusk: { id: "dusk", name: "Dusk", rarity: "uncommon", cost: 5, description: "Retrigger all played cards in final hand of round." },
  photograph: { id: "photograph", name: "Photograph", rarity: "common", cost: 5, description: "First played face card gives X2 Mult when scored." },
  the_duo: { id: "the_duo", name: "The Duo", rarity: "rare", cost: 8, description: "X2 Mult if played hand contains a Pair." },
  the_trio: { id: "the_trio", name: "The Trio", rarity: "rare", cost: 8, description: "X3 Mult if played hand contains a Three of a Kind." },
  the_family: { id: "the_family", name: "The Family", rarity: "rare", cost: 8, description: "X4 Mult if played hand contains a Four of a Kind." },
  the_order: { id: "the_order", name: "The Order", rarity: "rare", cost: 8, description: "X3 Mult if played hand contains a Straight." },
  the_tribe: { id: "the_tribe", name: "The Tribe", rarity: "rare", cost: 8, description: "X2 Mult if played hand contains a Flush." },
  gros_michel: { id: "gros_michel", name: "Gros Michel", rarity: "common", cost: 5, description: "+15 Mult. 1 in 6 chance destroyed at end of round." },
  cavendish: { id: "cavendish", name: "Cavendish", rarity: "common", cost: 4, description: "X3 Mult." },
  blackboard: { id: "blackboard", name: "Blackboard", rarity: "uncommon", cost: 6, description: "X3 Mult if all cards held in hand are Spades or Clubs." },
  acrobat: { id: "acrobat", name: "Acrobat", rarity: "uncommon", cost: 6, description: "X3 Mult on final hand of round." },
  blueprint: { id: "blueprint", name: "Blueprint", rarity: "rare", cost: 10, description: "Copies ability of Joker to the right." },
  brainstorm: { id: "brainstorm", name: "Brainstorm", rarity: "rare", cost: 10, description: "Copies the ability of leftmost Joker." },
  // Legendary Jokers (unlocked via The Soul spectral card)
  canio: { id: "canio", name: "Canio", rarity: "legendary", cost: 20, description: "Gains X1 Mult when a face card is destroyed." },
  triboulet: { id: "triboulet", name: "Triboulet", rarity: "legendary", cost: 20, description: "Played Kings and Queens each give X2 Mult when scored." },
  yorick: { id: "yorick", name: "Yorick", rarity: "legendary", cost: 20, description: "Gains X1 Mult every 23 cards discarded." },
  chicot: { id: "chicot", name: "Chicot", rarity: "legendary", cost: 20, description: "Disables effect of every Boss Blind." },
  perkeo: { id: "perkeo", name: "Perkeo", rarity: "legendary", cost: 20, description: "Creates a Negative copy of 1 random consumable when leaving shop." },
  // Wave 1 Econ & Utility Jokers (Phase 4)
  golden_joker: { id: "golden_joker", name: "Golden Joker", rarity: "common", cost: 4, description: "Earn $4 at end of round." },
  delayed_gratification: { id: "delayed_gratification", name: "Delayed Gratification", rarity: "common", cost: 4, description: "Earn $2 per discard if no discards are used by end of round." },
  business_card: { id: "business_card", name: "Business Card", rarity: "common", cost: 4, description: "Played face cards have a 1 in 2 chance to give $2 when scored." },
  faceless_joker: { id: "faceless_joker", name: "Faceless Joker", rarity: "common", cost: 4, description: "Earn $5 if 3 or more face cards are discarded at the same time." },
  egg: { id: "egg", name: "Egg", rarity: "common", cost: 4, description: "Gains $3 of sell value at end of round." },
  cloud_9: { id: "cloud_9", name: "Cloud 9", rarity: "uncommon", cost: 7, description: "Earn $1 for each 9 in your full deck at end of round." },
  rocket: { id: "rocket", name: "Rocket", rarity: "uncommon", cost: 6, description: "Earn $1 at end of round. Payout increases by $2 when Boss Blind is defeated." },
  mail_in_rebate: { id: "mail_in_rebate", name: "Mail-In Rebate", rarity: "common", cost: 4, description: "Earn $5 for each discarded Ace." },
  satellite: { id: "satellite", name: "Satellite", rarity: "uncommon", cost: 6, description: "Earn $1 at end of round per unique hand leveled up this run." },
  to_the_moon: { id: "to_the_moon", name: "To the Moon", rarity: "uncommon", cost: 5, description: "Earn an extra $1 of interest for every $5 you have at end of round." },
  chaos_the_clown: { id: "chaos_the_clown", name: "Chaos the Clown", rarity: "common", cost: 4, description: "1 free Reroll per shop." },
  splash: { id: "splash", name: "Splash", rarity: "common", cost: 3, description: "Every played card counts in scoring." },
  four_fingers: { id: "four_fingers", name: "Four Fingers", rarity: "uncommon", cost: 7, description: "All Flushes and Straights can be made with 4 cards." },
  shortcut: { id: "shortcut", name: "Shortcut", rarity: "uncommon", cost: 7, description: "Allows Straights to be made with gaps of 1 rank." },
  oops_all_6s: { id: "oops_all_6s", name: "Oops! All 6s", rarity: "uncommon", cost: 4, description: "Doubles all listed probabilities (e.g. 1 in 4 → 2 in 4)." },
  // Wave 2 Jokers (Phase 4)
  smeared_joker: { id: "smeared_joker", name: "Smeared Joker", rarity: "uncommon", cost: 7, description: "Hearts and Diamonds count as the same suit; Spades and Clubs count as the same suit." },
  pareidolia: { id: "pareidolia", name: "Pareidolia", rarity: "uncommon", cost: 5, description: "All cards are considered face cards." },
  hanging_chad: { id: "hanging_chad", name: "Hanging Chad", rarity: "common", cost: 4, description: "Retrigger first played card used in scoring 2 additional times." },
  bloodstone: { id: "bloodstone", name: "Bloodstone", rarity: "uncommon", cost: 7, description: "1 in 2 chance for played Hearts to give X1.5 Mult when scored." },
  arrowhead: { id: "arrowhead", name: "Arrowhead", rarity: "uncommon", cost: 7, description: "Played Spades give +50 Chips when scored." },
  onyx_agate: { id: "onyx_agate", name: "Onyx Agate", rarity: "uncommon", cost: 7, description: "Played Clubs give +7 Mult when scored." },
  rough_gem: { id: "rough_gem", name: "Rough Gem", rarity: "uncommon", cost: 7, description: "Played Diamonds earn $1 when scored." },
  misprint: { id: "misprint", name: "Misprint", rarity: "common", cost: 4, description: "+0 to +23 Mult." },
  bull: { id: "bull", name: "Bull", rarity: "uncommon", cost: 6, description: "+2 Chips for each $1 you have." },
  bootstraps: { id: "bootstraps", name: "Bootstraps", rarity: "uncommon", cost: 7, description: "+2 Mult for every $5 you have." },
  blue_joker: { id: "blue_joker", name: "Blue Joker", rarity: "common", cost: 5, description: "+2 Chips for each remaining card in your deck." },
  stencil: { id: "stencil", name: "Joker Stencil", rarity: "uncommon", cost: 8, description: "X1 Mult for each empty Joker slot (Joker Stencil included)." },
  // Wave 3 Scaling & Synergy Jokers (Phase 5)
  green_joker: { id: "green_joker", name: "Green Joker", rarity: "common", cost: 4, description: "+1 Mult per hand played, -1 Mult per discard." },
  ride_the_bus: { id: "ride_the_bus", name: "Ride the Bus", rarity: "common", cost: 6, description: "+1 Mult per consecutive hand played without a scoring face card." },
  runner: { id: "runner", name: "Runner", rarity: "common", cost: 5, description: "Gains +15 Chips if played hand contains a Straight." },
  square_joker: { id: "square_joker", name: "Square Joker", rarity: "common", cost: 4, description: "Gains +4 Chips if played hand has exactly 4 cards." },
  spare_trousers: { id: "spare_trousers", name: "Spare Trousers", rarity: "uncommon", cost: 6, description: "Gains +2 Mult if played hand contains a Two Pair." },
  constellation: { id: "constellation", name: "Constellation", rarity: "uncommon", cost: 6, description: "Gains X0.1 Mult every time a Planet card is used." },
  hologram: { id: "hologram", name: "Hologram", rarity: "uncommon", cost: 7, description: "Gains X0.25 Mult every time a playing card is added to your deck." },
  steel_joker: { id: "steel_joker", name: "Steel Joker", rarity: "uncommon", cost: 7, description: "Gives X0.2 Mult for each Steel Card in your full deck." },
  glass_joker: { id: "glass_joker", name: "Glass Joker", rarity: "uncommon", cost: 6, description: "Gains X0.75 Mult for every Glass Card that is destroyed." },
  lucky_cat: { id: "lucky_cat", name: "Lucky Cat", rarity: "uncommon", cost: 6, description: "Gains X0.25 Mult every time a Lucky card successfully triggers." },
  card_sharp: { id: "card_sharp", name: "Card Sharp", rarity: "uncommon", cost: 6, description: "X3 Mult if played poker hand has already been played this round." },
  driver_license: { id: "driver_license", name: "Driver's License", rarity: "rare", cost: 7, description: "X3 Mult if you have at least 16 Enhanced cards in your full deck." },
  // Wave 4 Utility & Clutch Jokers (Phase 6)
  mr_bones: { id: "mr_bones", name: "Mr. Bones", rarity: "uncommon", cost: 5, description: "Prevents Death if chips scored are at least 25% of required chips (self-destructs)." },
  luchador: { id: "luchador", name: "Luchador", rarity: "uncommon", cost: 5, description: "Sell this card to disable the current Boss Blind." },
  diet_cola: { id: "diet_cola", name: "Diet Cola", rarity: "uncommon", cost: 6, description: "Sell this card to create a free Double Tag." },
  showman: { id: "showman", name: "Showman", rarity: "uncommon", cost: 5, description: "Joker, Tarot, Planet, and Spectral cards may appear multiple times." },
};

export const DECK_DEFS: Record<DeckId, DeckDef> = {
  red: { id: "red", name: "Red Deck", description: "+1 discard every round." },
  blue: { id: "blue", name: "Blue Deck", description: "+1 hand every round." },
  yellow: { id: "yellow", name: "Yellow Deck", description: "Start with extra $10." },
  green: { id: "green", name: "Green Deck", description: "No interest; +$2/hand & +$1/discard left." },
  black: { id: "black", name: "Black Deck", description: "+1 Joker slot, -1 hand every round." },
  abandoned: { id: "abandoned", name: "Abandoned Deck", description: "Start with no face cards (J, Q, K)." },
  checkered: { id: "checkered", name: "Checkered Deck", description: "Start with 26 Spades and 26 Hearts." },
  magic: { id: "magic", name: "Magic Deck", description: "Start with Crystal Ball voucher and 2 copies of The Fool." },
  nebula: { id: "nebula", name: "Nebula Deck", description: "Start with Telescope voucher, -1 consumable slot." },
  ghost: { id: "ghost", name: "Ghost Deck", description: "Spectral cards may appear in shop; start with a Hex card." },
  zodiac: { id: "zodiac", name: "Zodiac Deck", description: "Start with Tarot Merchant, Planet Merchant, and Overstock." },
  painted: { id: "painted", name: "Painted Deck", description: "+2 hand size, -1 Joker slot." },
  anaglyph: { id: "anaglyph", name: "Anaglyph Deck", description: "After defeating each Boss Blind, gain a Double Tag." },
  plasma: { id: "plasma", name: "Plasma Deck", description: "Balance Chips and Mult when scoring; 2× base Blind size." },
  erratic: { id: "erratic", name: "Erratic Deck", description: "All Ranks and Suits in deck are randomized." },
};

export const STAKE_DEFS: Record<StakeId, StakeDef> = {
  white: { id: "white", name: "White Stake", description: "Base difficulty.", targetMultiplier: 1 },
  red: { id: "red", name: "Red Stake", description: "Small Blind gives no reward money.", targetMultiplier: 1 },
  green: { id: "green", name: "Green Stake", description: "Required score scales faster (1.35×).", targetMultiplier: 1.35 },
  black: { id: "black", name: "Black Stake", description: "Shop Jokers can be Eternal (1.7×).", targetMultiplier: 1.7 },
  blue: { id: "blue", name: "Blue Stake", description: "-1 Discard per round (1.7×).", targetMultiplier: 1.7 },
  purple: { id: "purple", name: "Purple Stake", description: "Required score scales faster (2.1×).", targetMultiplier: 2.1 },
  orange: { id: "orange", name: "Orange Stake", description: "Shop Jokers can be Perishable; rerolls start at $6.", targetMultiplier: 2.1 },
  gold: { id: "gold", name: "Gold Stake", description: "Shop Jokers can be Rental; 2.6× targets, -1 hand size.", targetMultiplier: 2.6 },
};

export function createDeckForType(deckId: DeckId = "red", seed: string | number = "HIGHCARD"): Card[] {
  const base = createStandardDeck();
  if (deckId === "abandoned") {
    return base.filter((card) => card.rank < 11 || card.rank === 14);
  }
  if (deckId === "checkered") {
    return base.map((card) => {
      if (card.suit === "clubs") return { ...card, suit: "spades", id: `spades-c-${card.rank}` };
      if (card.suit === "diamonds") return { ...card, suit: "hearts", id: `hearts-d-${card.rank}` };
      return card;
    });
  }
  if (deckId === "erratic") {
    const rng = createSeededRng(JSON.stringify(["erratic", seed]));
    const suits: readonly Suit[] = ["spades", "hearts", "clubs", "diamonds"];
    const ranks: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    return base.map((card, i) => ({
      ...card,
      id: `erratic-${i}`,
      suit: pickRandom(suits, rng),
      rank: pickRandom(ranks, rng),
    }));
  }
  return base;
}

/** Create a standard 52-card deck with deterministic card IDs. */
export function createStandardDeck(): Card[] {
  const suits: readonly Suit[] = ["spades", "hearts", "clubs", "diamonds"];
  const ranks: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  const deck: Card[] = [];
  for (const suit of suits) {
    for (const rank of ranks) {
      deck.push({
        id: `${suit}-${rank}`,
        suit,
        rank,
        enhancement: "none",
        edition: "base",
        seal: "none",
      });
    }
  }
  return deck;
}
