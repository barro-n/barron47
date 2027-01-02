export type DeckId =
  | "red"
  | "blue"
  | "yellow"
  | "green"
  | "black"
  | "abandoned"
  | "checkered"
  | "magic"
  | "nebula"
  | "ghost"
  | "zodiac"
  | "painted"
  | "anaglyph"
  | "plasma"
  | "erratic";

export type DeckDef = {
  id: DeckId;
  name: string;
  description: string;
};

export type StakeId = "white" | "red" | "green" | "black" | "blue" | "purple" | "orange" | "gold";

export type StakeDef = {
  id: StakeId;
  name: string;
  description: string;
  targetMultiplier: number;
};

export type Suit = "spades" | "hearts" | "clubs" | "diamonds";

/** 2..10 = pip cards, 11 = J, 12 = Q, 13 = K, 14 = A */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export type Enhancement =
  | "none"
  | "bonus" // +30 Chips
  | "mult" // +4 Mult
  | "wild" // counts as every suit
  | "glass" // x2 Mult, 1/4 chance to break after scoring
  | "steel" // x1.5 Mult while held in hand
  | "stone" // +50 Chips, no rank/suit, always scores when played
  | "gold" // $3 if held in hand at end of round
  | "lucky"; // 1/5 +20 Mult, 1/15 +$20

export type Edition = "base" | "foil" | "holographic" | "polychrome" | "negative";

export type Seal = "none" | "gold" | "red" | "blue" | "purple";

export type Card = {
  id: string;
  suit: Suit;
  rank: Rank;
  enhancement: Enhancement;
  edition: Edition;
  seal: Seal;
  debuffed?: boolean;
  faceDown?: boolean;
  bonusChips?: number;
};

export type HandId =
  | "high_card"
  | "pair"
  | "two_pair"
  | "three_of_a_kind"
  | "straight"
  | "flush"
  | "full_house"
  | "four_of_a_kind"
  | "straight_flush"
  | "five_of_a_kind"
  | "flush_house"
  | "flush_five";

export type HandStats = {
  id: HandId;
  name: string;
  baseChips: number;
  baseMult: number;
  levelChips: number;
  levelMult: number;
  secret?: boolean;
};

export type HandEvaluationOptions = {
  fourFingers?: boolean;
  shortcut?: boolean;
  smeared?: boolean;
  pareidolia?: boolean;
};

export type HandEvaluation = {
  handId: HandId;
  name: string;
  /** Played cards that actually score (left-to-right order, includes Stone cards). */
  scoringCards: Card[];
  /** Played cards that do not contribute to the hand. */
  unscoredCards: Card[];
};

export type JokerRarity = "common" | "uncommon" | "rare" | "legendary";

export type JokerId =
  | "joker"
  | "greedy_joker"
  | "lusty_joker"
  | "wrathful_joker"
  | "gluttonous_joker"
  | "jolly_joker"
  | "zany_joker"
  | "mad_joker"
  | "crazy_joker"
  | "droll_joker"
  | "sly_joker"
  | "wily_joker"
  | "clever_joker"
  | "devious_joker"
  | "crafty_joker"
  | "half_joker"
  | "banner"
  | "mystic_summit"
  | "fibonacci"
  | "scary_face"
  | "even_steven"
  | "odd_todd"
  | "scholar"
  | "abstract_joker"
  | "baron"
  | "shoot_the_moon"
  | "sock_and_buskin"
  | "hack"
  | "mime"
  | "dusk"
  | "photograph"
  | "the_duo"
  | "the_trio"
  | "the_family"
  | "the_order"
  | "the_tribe"
  | "gros_michel"
  | "cavendish"
  | "blackboard"
  | "acrobat"
  | "blueprint"
  | "brainstorm"
  // Legendary Jokers (Phase 3 — unlocked via The Soul)
  | "canio"
  | "triboulet"
  | "yorick"
  | "chicot"
  | "perkeo"
  // Wave 1 Econ & Utility Jokers (Phase 4)
  | "golden_joker"
  | "delayed_gratification"
  | "business_card"
  | "faceless_joker"
  | "egg"
  | "cloud_9"
  | "rocket"
  | "mail_in_rebate"
  | "satellite"
  | "to_the_moon"
  | "chaos_the_clown"
  | "splash"
  | "four_fingers"
  | "shortcut"
  | "oops_all_6s"
  // Wave 2 Jokers (Phase 4)
  | "smeared_joker"
  | "pareidolia"
  | "hanging_chad"
  | "bloodstone"
  | "arrowhead"
  | "onyx_agate"
  | "rough_gem"
  | "misprint"
  | "bull"
  | "bootstraps"
  | "blue_joker"
  | "stencil"
  // Wave 3 Scaling & Synergy Jokers (Phase 5)
  | "green_joker"
  | "ride_the_bus"
  | "runner"
  | "square_joker"
  | "spare_trousers"
  | "constellation"
  | "hologram"
  | "steel_joker"
  | "glass_joker"
  | "lucky_cat"
  | "card_sharp"
  | "driver_license"
  // Wave 4 Utility & Clutch Jokers (Phase 6)
  | "mr_bones"
  | "luchador"
  | "diet_cola"
  | "showman";

export type Joker = {
  faceDown?: boolean;
  disabled?: boolean;
  eternal?: boolean;
  perishable?: boolean;
  perishTally?: number;
  rental?: boolean;
  instanceId: string;
  id: JokerId;
  edition: Edition;
  /** Dynamic value for scaling jokers (e.g., extra chips/mult). */
  counter?: number;
  discardProgress?: number;
  sellValue: number;
};

export type JokerDef = {
  id: JokerId;
  name: string;
  rarity: JokerRarity;
  cost: number;
  description: string;
};

export type BossBlindId =
  | "the_hook"
  | "the_ox"
  | "the_wall"
  | "the_water"
  | "the_window"
  | "the_head"
  | "the_club"
  | "the_goad"
  | "the_plant"
  | "the_psychic"
  | "the_needle"
  | "the_eye"
  | "the_mouth"
  | "the_flint"
  // 9 additional standard Boss Blinds (23 standard total)
  | "the_arm"
  | "the_serpent"
  | "the_pillar"
  | "the_house"
  | "the_mark"
  | "the_wheel"
  | "the_fish"
  | "the_tooth"
  | "the_manacle"
  // 5 Finisher Boss Blinds (reserved solely for Ante 8, 16, 24, ...)
  | "violet_vessel"
  | "amber_acorn"
  | "verdant_leaf"
  | "crimson_heart"
  | "cerulean_bell";

export type BossBlindDef = {
  id: BossBlindId;
  name: string;
  description: string;
  minAnte: number;
  scoreMultiplier: number;
  finisher?: boolean;
};

export type ScoreStepSource = "hand" | "card" | "held" | "joker" | "consumable" | "boss";

export type ScoreStepKind =
  | "base"
  | "chips"
  | "mult"
  | "x_mult"
  | "money"
  | "retrigger"
  | "debuffed"
  | "shatter"
  | "boss_mod";

export type ScoreStep = {
  source: ScoreStepSource;
  kind: ScoreStepKind;
  sourceId: string;
  label: string;
  value: number;
  /** Running totals immediately after this step executes. */
  chipsAfter: number;
  multAfter: number;
  moneyAfter: number;
};

export type ScoringContext = {
  playedCardIdsThisAnte?: readonly string[];
  playedCards: Card[];
  heldCards: Card[];
  jokers: Joker[];
  handLevels: Record<HandId, number>;
  handsRemaining?: number;
  discardsRemaining?: number;
  bossBlind?: BossBlindId | null;
  handOptions?: HandEvaluationOptions;
  /** Override lucky/glass odds (e.g., Oops! All 6s doubles numerator to 2). */
  probabilityMultiplier?: number;
  /** Held Planet handIds that trigger Observatory (X1.5 Mult if matching played hand). */
  observatoryHandIds?: readonly HandId[];
  /** Plasma Deck balances Chips and Mult before final multiplication. */
  plasmaDeck?: boolean;
  money?: number;
  drawPileCount?: number;
  maxJokers?: number;
  steelCardCount?: number;
  enhancedCardCount?: number;
  roundHands?: readonly HandId[];
  rng?: () => number;
};

export type ScoringResult = {
  hand: HandEvaluation;
  level: number;
  baseChips: number;
  baseMult: number;
  chips: number;
  mult: number;
  total: number;
  moneyEarned: number;
  shatteredCardIds: string[];
  luckyTriggers?: number;
  notAllowed?: boolean;
  steps: ScoreStep[];
};
