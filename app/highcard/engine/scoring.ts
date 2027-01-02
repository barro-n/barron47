import { getHandStatsForLevel, JOKER_DEFS } from "./content.ts";
import {
  cardMatchesSuit,
  evaluateHand,
  evaluationContains,
  getRankChips,
  isFaceCard,
  isStoneCard,
} from "./hands.ts";
import type {
  BossBlindId,
  Card,
  Edition,
  Joker,
  JokerId,
  ScoreStep,
  ScoreStepKind,
  ScoreStepSource,
  ScoringContext,
  ScoringResult,
} from "./types.ts";

/** Apply a Boss Blind debuff check to a card. */
export function isCardDebuffedByBoss(
  card: Card,
  bossBlind?: BossBlindId | null,
  playedCardIdsThisAnte?: readonly string[],
  options?: { smeared?: boolean; pareidolia?: boolean },
): boolean {
  if (bossBlind === "verdant_leaf" || card.debuffed || (bossBlind === "the_pillar" && playedCardIdsThisAnte?.includes(card.id))) return true;
  if (!bossBlind || isStoneCard(card)) return false;
  switch (bossBlind) {
    case "the_window":
      return cardMatchesSuit(card, "diamonds", options?.smeared);
    case "the_head":
      return cardMatchesSuit(card, "hearts", options?.smeared);
    case "the_club":
      return cardMatchesSuit(card, "clubs", options?.smeared);
    case "the_goad":
      return cardMatchesSuit(card, "spades", options?.smeared);
    case "the_plant":
      return isFaceCard(card, options?.pareidolia);
    default:
      return false;
  }
}

/**
 * Resolve Blueprint / Brainstorm copying chains with cycle protection.
 * Returns the effective JokerId being triggered, or null if it copies nothing / loops.
 */
function resolveJoker(jokers: Joker[], index: number): Joker | null {
  const visited = new Set<number>();
  let cursor = index;

  while (cursor >= 0 && cursor < jokers.length) {
    if (visited.has(cursor)) return null;
    visited.add(cursor);
    const current = jokers[cursor];
    if (current.disabled) return null;
    if (current.id === "blueprint") {
      cursor = cursor + 1;
      continue;
    }
    if (current.id === "brainstorm") {
      cursor = 0;
      continue;
    }
    return current;
  }
  return null;
}

export function resolveEffectiveJokerId(jokers: Joker[], index: number): JokerId | null {
  return resolveJoker(jokers, index)?.id ?? null;
}

/** Jokers whose abilities cannot be copied by Blueprint or Brainstorm. */
const NON_COPYABLE_JOKERS: ReadonlySet<JokerId> = new Set<JokerId>([
  "chicot",
  "golden_joker",
  "delayed_gratification",
  "faceless_joker",
  "egg",
  "cloud_9",
  "rocket",
  "mail_in_rebate",
  "satellite",
  "to_the_moon",
  "chaos_the_clown",
  "splash",
  "four_fingers",
  "shortcut",
  "oops_all_6s",
  "smeared_joker",
  "pareidolia",
  "mr_bones",
  "luchador",
  "diet_cola",
  "showman",
]);

export type CopyCompatibility = "compatible" | "incompatible" | "none";

/**
 * Determine whether a Blueprint or Brainstorm at `index` currently copies a valid Joker.
 */
export function getCopyCompatibility(jokers: Joker[], index: number): CopyCompatibility {
  const joker = jokers[index];
  if (!joker || (joker.id !== "blueprint" && joker.id !== "brainstorm")) return "none";
  const targetId = resolveEffectiveJokerId(jokers, index);
  if (!targetId || NON_COPYABLE_JOKERS.has(targetId)) return "incompatible";
  return "compatible";
}

export type EndOfRoundStep = {
  cardId: string;
  jokerInstanceId?: string;
  kind: "gold" | "blue_seal" | "retrigger" | "joker_money";
  label: string;
  value: number;
};

export type EndOfRoundResult = {
  steps: EndOfRoundStep[];
  moneyEarned: number;
  blueSealTriggers: Array<{ cardId: string }>;
};

/**
 * Evaluate held-in-hand end-of-round effects strictly left-to-right.
 * Respects boss debuffs, Red Seal retriggers, and Mime (including Blueprint/Brainstorm copying Mime).
 */
export function evaluateEndOfRound(ctx: {
  heldCards: Card[];
  jokers: Joker[];
  bossBlind?: BossBlindId | null;
  playedCardIdsThisAnte?: readonly string[];
}): EndOfRoundResult {
  const resolvedJokerIds = ctx.jokers.map((_, i) => resolveEffectiveJokerId(ctx.jokers, i));
  const mimeCount = resolvedJokerIds.filter((id) => id === "mime").length;

  const steps: EndOfRoundStep[] = [];
  let moneyEarned = 0;
  const blueSealTriggers: Array<{ cardId: string }> = [];

  for (const card of ctx.heldCards) {
    if (isCardDebuffedByBoss(card, ctx.bossBlind, ctx.playedCardIdsThisAnte)) continue;
    const retriggers = (card.seal === "red" ? 1 : 0) + mimeCount;
    const totalRuns = 1 + retriggers;

    for (let run = 0; run < totalRuns; run++) {
      let triggered = false;
      const announceRetrigger = () => {
        if (run > 0 && !triggered) {
          triggered = true;
          steps.push({ cardId: card.id, kind: "retrigger", label: "Again!", value: run });
        }
      };

      if (card.enhancement === "gold") {
        announceRetrigger();
        moneyEarned += 3;
        steps.push({ cardId: card.id, kind: "gold", label: "+$3", value: 3 });
      }

      if (card.seal === "blue") {
        announceRetrigger();
        blueSealTriggers.push({ cardId: card.id });
        steps.push({ cardId: card.id, kind: "blue_seal", label: "Planet!", value: 1 });
      }
    }
  }

  return { steps, moneyEarned, blueSealTriggers };
}

/**
 * Execute the exact Balatro scoring pipeline and return both the final score
 * and an ordered `ScoreStep[]` queue ready for animated playback.
 */
/** Shared, deterministic evaluation. Never roll Lucky, Glass or other scoring effects for previews. */
export function evaluateSelection(ctx: Pick<ScoringContext,
  "playedCards" | "jokers" | "handLevels" | "bossBlind" | "playedCardIdsThisAnte" | "handOptions"
>) {
  const hasChicot = ctx.jokers.some((j) => !j.disabled && j.id === "chicot");
  const effectiveBoss = hasChicot ? null : ctx.bossBlind;

  const handOptions = {
    fourFingers: ctx.handOptions?.fourFingers || ctx.jokers.some((j) => !j.disabled && j.id === "four_fingers"),
    shortcut: ctx.handOptions?.shortcut || ctx.jokers.some((j) => !j.disabled && j.id === "shortcut"),
    smeared: ctx.handOptions?.smeared || ctx.jokers.some((j) => !j.disabled && j.id === "smeared_joker"),
    pareidolia: ctx.handOptions?.pareidolia || ctx.jokers.some((j) => !j.disabled && j.id === "pareidolia"),
  };
  // Apply boss debuffs to copies without mutating caller state.
  const playedCards = ctx.playedCards.map((c) => ({
    ...c,
    debuffed: isCardDebuffedByBoss(c, effectiveBoss, ctx.playedCardIdsThisAnte, handOptions),
  }));
  const rawHand = evaluateHand(playedCards, handOptions);
  const hand = ctx.jokers.some((j) => !j.disabled && j.id === "splash")
    ? { ...rawHand, scoringCards: playedCards, unscoredCards: [] }
    : rawHand;
  const level = Math.max(1, (ctx.handLevels[hand.handId] ?? 1) - Number(effectiveBoss === "the_arm"));
  const baseStats = getHandStatsForLevel(hand.handId, level);

  const flint = effectiveBoss === "the_flint";
  const chips = flint ? Math.max(1, Math.floor(baseStats.chips / 2)) : baseStats.chips;
  const mult = flint ? Math.max(1, Math.floor(baseStats.mult / 2)) : baseStats.mult;
  return { effectiveBoss, playedCards, handOptions, hand, level, baseStats, chips, mult };
}

export function scoreHand(ctx: ScoringContext): ScoringResult {
  const rng = ctx.rng ?? Math.random;
  const oopsCount = ctx.jokers.filter((j) => !j.disabled && j.id === "oops_all_6s").length;
  const probMult = Math.max(1, ctx.probabilityMultiplier ?? 1) * Math.pow(2, oopsCount);
  const handsRemaining = ctx.handsRemaining ?? 1;
  const discardsRemaining = ctx.discardsRemaining ?? 0;

  const selection = evaluateSelection(ctx);
  const { effectiveBoss, playedCards, handOptions, hand, level, baseStats } = selection;
  const heldCards = ctx.heldCards.map((c) => ({
    ...c,
    debuffed: isCardDebuffedByBoss(c, effectiveBoss, ctx.playedCardIdsThisAnte, handOptions),
  }));

  let chips = baseStats.chips;
  let mult = baseStats.mult;
  let moneyEarned = 0;
  let luckyTriggers = 0;
  const steps: ScoreStep[] = [];
  const shatteredCardIds: string[] = [];

  const push = (
    source: ScoreStepSource,
    kind: ScoreStepKind,
    sourceId: string,
    label: string,
    value: number,
  ) => {
    steps.push({
      source,
      kind,
      sourceId,
      label,
      value,
      chipsAfter: chips,
      multAfter: mult,
      moneyAfter: moneyEarned,
    });
  };

  push("hand", "base", hand.handId, `${hand.name} (Lv.${level})`, 0);

  // Boss Blind: The Flint halves base Chips and Mult before cards score.
  if (effectiveBoss === "the_flint") {
    chips = selection.chips;
    mult = selection.mult;
    push("boss", "boss_mod", "the_flint", "The Flint: Base Chips & Mult halved", 0.5);
  }

  const resolvedJokerIds = ctx.jokers.map((_, i) => resolveEffectiveJokerId(ctx.jokers, i));

  const applyEdition = (source: ScoreStepSource, sourceId: string, label: string, edition: Edition) => {
    if (edition === "foil") {
      chips += 50;
      push(source, "chips", sourceId, `${label} (Foil)`, 50);
    } else if (edition === "holographic") {
      mult += 10;
      push(source, "mult", sourceId, `${label} (Holo)`, 10);
    } else if (edition === "polychrome") {
      mult *= 1.5;
      push(source, "x_mult", sourceId, `${label} (Polychrome)`, 1.5);
    }
  };

  // Pre-compute first face card ID for Photograph and first scoring card for Hanging Chad.
  const firstFaceCardId = hand.scoringCards.find((c) => !c.debuffed && isFaceCard(c, handOptions.pareidolia))?.id ?? null;
  const firstScoringCardId = hand.scoringCards[0]?.id ?? null;

  const countCardRetriggers = (card: Card, inHand: boolean): number => {
    if (card.debuffed) return 0;
    let triggers = 0;
    if (card.seal === "red") triggers += 1;

    for (const jId of resolvedJokerIds) {
      if (!jId) continue;
      if (inHand) {
        if (jId === "mime") triggers += 1;
      } else {
        if (jId === "sock_and_buskin" && isFaceCard(card, handOptions.pareidolia)) triggers += 1;
        if (jId === "hack" && !isStoneCard(card) && card.rank >= 2 && card.rank <= 5) triggers += 1;
        if (jId === "dusk" && handsRemaining === 1) triggers += 1;
        if (jId === "hanging_chad" && firstScoringCardId && card.id === firstScoringCardId) triggers += 2;
      }
    }
    return triggers;
  };

  const applyOnScoreJokers = (card: Card) => {
    for (let j = 0; j < ctx.jokers.length; j++) {
      const jId = resolvedJokerIds[j];
      const joker = ctx.jokers[j];
      if (!jId) continue;
      const name = JOKER_DEFS[jId].name;

      switch (jId) {
        case "greedy_joker":
          if (cardMatchesSuit(card, "diamonds", handOptions.smeared)) {
            mult += 3;
            push("joker", "mult", joker.instanceId, `${name}: +3 Mult`, 3);
          }
          break;
        case "lusty_joker":
          if (cardMatchesSuit(card, "hearts", handOptions.smeared)) {
            mult += 3;
            push("joker", "mult", joker.instanceId, `${name}: +3 Mult`, 3);
          }
          break;
        case "wrathful_joker":
          if (cardMatchesSuit(card, "spades", handOptions.smeared)) {
            mult += 3;
            push("joker", "mult", joker.instanceId, `${name}: +3 Mult`, 3);
          }
          break;
        case "gluttonous_joker":
          if (cardMatchesSuit(card, "clubs", handOptions.smeared)) {
            mult += 3;
            push("joker", "mult", joker.instanceId, `${name}: +3 Mult`, 3);
          }
          break;
        case "fibonacci":
          if (!isStoneCard(card) && (card.rank === 14 || card.rank === 2 || card.rank === 3 || card.rank === 5 || card.rank === 8)) {
            mult += 8;
            push("joker", "mult", joker.instanceId, `${name}: +8 Mult`, 8);
          }
          break;
        case "scary_face":
          if (isFaceCard(card, handOptions.pareidolia)) {
            chips += 30;
            push("joker", "chips", joker.instanceId, `${name}: +30 Chips`, 30);
          }
          break;
        case "even_steven":
          if (!isStoneCard(card) && card.rank <= 10 && card.rank % 2 === 0) {
            mult += 4;
            push("joker", "mult", joker.instanceId, `${name}: +4 Mult`, 4);
          }
          break;
        case "odd_todd":
          if (!isStoneCard(card) && (card.rank === 14 || (card.rank <= 9 && card.rank % 2 === 1))) {
            chips += 31;
            push("joker", "chips", joker.instanceId, `${name}: +31 Chips`, 31);
          }
          break;
        case "scholar":
          if (!isStoneCard(card) && card.rank === 14) {
            chips += 20;
            push("joker", "chips", joker.instanceId, `${name}: +20 Chips`, 20);
            mult += 4;
            push("joker", "mult", joker.instanceId, `${name}: +4 Mult`, 4);
          }
          break;
        case "photograph":
          if (firstFaceCardId && card.id === firstFaceCardId) {
            mult *= 2;
            push("joker", "x_mult", joker.instanceId, `${name}: X2 Mult`, 2);
          }
          break;
        case "triboulet":
          if (!isStoneCard(card) && (card.rank === 12 || card.rank === 13)) {
            mult *= 2;
            push("joker", "x_mult", joker.instanceId, `${name}: X2 Mult`, 2);
          }
          break;
        case "business_card":
          if (isFaceCard(card, handOptions.pareidolia) && rng() < Math.min(1, probMult / 2)) {
            moneyEarned += 2;
            push("joker", "money", joker.instanceId, `${name}: +$2`, 2);
          }
          break;
        case "bloodstone":
          if (cardMatchesSuit(card, "hearts", handOptions.smeared) && rng() < Math.min(1, probMult / 2)) {
            mult *= 1.5;
            push("joker", "x_mult", joker.instanceId, `${name}: X1.5 Mult`, 1.5);
          }
          break;
        case "arrowhead":
          if (cardMatchesSuit(card, "spades", handOptions.smeared)) {
            chips += 50;
            push("joker", "chips", joker.instanceId, `${name}: +50 Chips`, 50);
          }
          break;
        case "onyx_agate":
          if (cardMatchesSuit(card, "clubs", handOptions.smeared)) {
            mult += 7;
            push("joker", "mult", joker.instanceId, `${name}: +7 Mult`, 7);
          }
          break;
        case "rough_gem":
          if (cardMatchesSuit(card, "diamonds", handOptions.smeared)) {
            moneyEarned += 1;
            push("joker", "money", joker.instanceId, `${name}: +$1`, 1);
          }
          break;
      }
    }
  };

  // 1. Score played scoring cards left-to-right (with retriggers).
  for (const card of hand.scoringCards) {
    if (card.debuffed) {
      push("card", "debuffed", card.id, "Debuffed", 0);
      continue;
    }

    const totalRuns = 1 + countCardRetriggers(card, false);
    for (let run = 0; run < totalRuns; run++) {
      if (run > 0) {
        push("card", "retrigger", card.id, "Again!", run);
      }

      // Base card chips (+ permanent hiker bonusChips if any)
      const baseCardChips = isStoneCard(card) ? 50 : getRankChips(card.rank) + (card.bonusChips ?? 0);
      chips += baseCardChips;
      push(
        "card",
        "chips",
        card.id,
        isStoneCard(card) ? "Stone +50" : `+${baseCardChips}`,
        baseCardChips,
      );

      // Card enhancement
      if (card.enhancement === "bonus") {
        chips += 30;
        push("card", "chips", card.id, "Bonus +30", 30);
      } else if (card.enhancement === "mult") {
        mult += 4;
        push("card", "mult", card.id, "Mult +4", 4);
      } else if (card.enhancement === "glass") {
        mult *= 2;
        push("card", "x_mult", card.id, "Glass X2", 2);
      } else if (card.enhancement === "lucky") {
        let cardLuckyHit = false;
        if (rng() < Math.min(1, probMult / 5)) {
          mult += 20;
          cardLuckyHit = true;
          push("card", "mult", card.id, "Lucky +20 Mult", 20);
        }
        if (rng() < Math.min(1, probMult / 15)) {
          moneyEarned += 20;
          cardLuckyHit = true;
          push("card", "money", card.id, "Lucky +$20", 20);
        }
        if (cardLuckyHit) luckyTriggers += 1;
      }

      // Card edition
      applyEdition("card", card.id, "Card", card.edition);

      // Gold Seal pays out $3 when scored (retriggers apply).
      if (card.seal === "gold") {
        moneyEarned += 3;
        push("card", "money", card.id, "Gold Seal +$3", 3);
      }

      // On-score Joker effects triggered by this card
      applyOnScoreJokers(card);
    }

    // Glass shatter check occurs once per played Glass card after it finishes scoring.
    if (card.enhancement === "glass" && rng() < Math.min(1, probMult / 4)) {
      shatteredCardIds.push(card.id);
      push("card", "shatter", card.id, "Shattered!", 0);
    }
  }

  // 2. Score cards held in hand left-to-right (Steel, Baron, Shoot the Moon + retriggers).
  for (const card of heldCards) {
    if (card.debuffed) continue;

    const totalRuns = 1 + countCardRetriggers(card, true);
    for (let run = 0; run < totalRuns; run++) {
      let triggered = false;
      const announceRetrigger = () => {
        if (run > 0 && !triggered) {
          triggered = true;
          push("held", "retrigger", card.id, "Again!", run);
        }
      };

      if (card.enhancement === "steel") {
        announceRetrigger();
        mult *= 1.5;
        push("held", "x_mult", card.id, "Steel X1.5", 1.5);
      }

      for (let j = 0; j < ctx.jokers.length; j++) {
        const jId = resolvedJokerIds[j];
        const joker = ctx.jokers[j];
        if (!jId) continue;

        if (jId === "baron" && !isStoneCard(card) && card.rank === 13) {
          announceRetrigger();
          mult *= 1.5;
          push("held", "x_mult", joker.instanceId, "Baron: X1.5 Mult", 1.5);
        } else if (jId === "shoot_the_moon" && !isStoneCard(card) && card.rank === 12) {
          announceRetrigger();
          mult += 13;
          push("held", "mult", joker.instanceId, "Shoot the Moon: +13 Mult", 13);
        }
      }
    }
  }

  // 3. Evaluate Joker slots left-to-right (edition first, then main effect).
  const allHeldDark = heldCards.every(
    (c) => !isStoneCard(c) && (cardMatchesSuit(c, "spades", handOptions.smeared) || cardMatchesSuit(c, "clubs", handOptions.smeared)),
  );

  const has = (target: "pair" | "two_pair" | "three_of_a_kind" | "straight" | "flush" | "four_of_a_kind") =>
    evaluationContains(playedCards, hand.handId, target, handOptions);

  for (let i = 0; i < ctx.jokers.length; i++) {
    const joker: Joker = ctx.jokers[i];
    if (joker.disabled) continue;
    const ownName = JOKER_DEFS[joker.id].name;

    // A Joker's Foil/Holo triggers before its main effect; Polychrome triggers after.
    if (joker.edition === "foil" || joker.edition === "holographic") {
      applyEdition("joker", joker.instanceId, ownName, joker.edition);
    }

    const effId = resolvedJokerIds[i];
    if (effId) {
      const effName = effId === joker.id ? ownName : `${ownName} (${JOKER_DEFS[effId].name})`;

      switch (effId) {
      case "joker":
        mult += 4;
        push("joker", "mult", joker.instanceId, `${effName}: +4 Mult`, 4);
        break;
      case "jolly_joker":
        if (has("pair")) {
          mult += 8;
          push("joker", "mult", joker.instanceId, `${effName}: +8 Mult`, 8);
        }
        break;
      case "zany_joker":
        if (has("three_of_a_kind")) {
          mult += 12;
          push("joker", "mult", joker.instanceId, `${effName}: +12 Mult`, 12);
        }
        break;
      case "mad_joker":
        if (has("two_pair")) {
          mult += 10;
          push("joker", "mult", joker.instanceId, `${effName}: +10 Mult`, 10);
        }
        break;
      case "crazy_joker":
        if (has("straight")) {
          mult += 12;
          push("joker", "mult", joker.instanceId, `${effName}: +12 Mult`, 12);
        }
        break;
      case "droll_joker":
        if (has("flush")) {
          mult += 10;
          push("joker", "mult", joker.instanceId, `${effName}: +10 Mult`, 10);
        }
        break;
      case "sly_joker":
        if (has("pair")) {
          chips += 50;
          push("joker", "chips", joker.instanceId, `${effName}: +50 Chips`, 50);
        }
        break;
      case "wily_joker":
        if (has("three_of_a_kind")) {
          chips += 100;
          push("joker", "chips", joker.instanceId, `${effName}: +100 Chips`, 100);
        }
        break;
      case "clever_joker":
        if (has("two_pair")) {
          chips += 80;
          push("joker", "chips", joker.instanceId, `${effName}: +80 Chips`, 80);
        }
        break;
      case "devious_joker":
        if (has("straight")) {
          chips += 100;
          push("joker", "chips", joker.instanceId, `${effName}: +100 Chips`, 100);
        }
        break;
      case "crafty_joker":
        if (has("flush")) {
          chips += 80;
          push("joker", "chips", joker.instanceId, `${effName}: +80 Chips`, 80);
        }
        break;
      case "half_joker":
        if (playedCards.length <= 3) {
          mult += 20;
          push("joker", "mult", joker.instanceId, `${effName}: +20 Mult`, 20);
        }
        break;
      case "banner":
        if (discardsRemaining > 0) {
          const bonus = discardsRemaining * 30;
          chips += bonus;
          push("joker", "chips", joker.instanceId, `${effName}: +${bonus} Chips`, bonus);
        }
        break;
      case "mystic_summit":
        if (discardsRemaining === 0) {
          mult += 15;
          push("joker", "mult", joker.instanceId, `${effName}: +15 Mult`, 15);
        }
        break;
      case "abstract_joker": {
        const bonus = ctx.jokers.length * 3;
        mult += bonus;
        push("joker", "mult", joker.instanceId, `${effName}: +${bonus} Mult`, bonus);
        break;
      }
      case "the_duo":
        if (has("pair")) {
          mult *= 2;
          push("joker", "x_mult", joker.instanceId, `${effName}: X2 Mult`, 2);
        }
        break;
      case "the_trio":
        if (has("three_of_a_kind")) {
          mult *= 3;
          push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        }
        break;
      case "the_family":
        if (has("four_of_a_kind")) {
          mult *= 4;
          push("joker", "x_mult", joker.instanceId, `${effName}: X4 Mult`, 4);
        }
        break;
      case "the_order":
        if (has("straight")) {
          mult *= 3;
          push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        }
        break;
      case "the_tribe":
        if (has("flush")) {
          mult *= 2;
          push("joker", "x_mult", joker.instanceId, `${effName}: X2 Mult`, 2);
        }
        break;
      case "gros_michel":
        mult += 15;
        push("joker", "mult", joker.instanceId, `${effName}: +15 Mult`, 15);
        break;
      case "cavendish":
        mult *= 3;
        push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        break;
      case "blackboard":
        if (allHeldDark) {
          mult *= 3;
          push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        }
        break;
      case "canio":
      case "yorick": {
        const xMult = 1 + (resolveJoker(ctx.jokers, i)?.counter ?? 0);
        if (xMult > 1) {
          mult *= xMult;
          push("joker", "x_mult", joker.instanceId, `${effName}: X${xMult} Mult`, xMult);
        }
        break;
      }
      case "acrobat":
        if (handsRemaining === 1) {
          mult *= 3;
          push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        }
        break;
      case "misprint": {
        const bonus = Math.floor(rng() * 24);
        if (bonus > 0) {
          mult += bonus;
          push("joker", "mult", joker.instanceId, `${effName}: +${bonus} Mult`, bonus);
        }
        break;
      }
      case "bull": {
        const bonus = Math.max(0, (ctx.money ?? 0) * 2);
        if (bonus > 0) {
          chips += bonus;
          push("joker", "chips", joker.instanceId, `${effName}: +${bonus} Chips`, bonus);
        }
        break;
      }
      case "bootstraps": {
        const bonus = Math.max(0, Math.floor((ctx.money ?? 0) / 5) * 2);
        if (bonus > 0) {
          mult += bonus;
          push("joker", "mult", joker.instanceId, `${effName}: +${bonus} Mult`, bonus);
        }
        break;
      }
      case "blue_joker": {
        const bonus = Math.max(0, (ctx.drawPileCount ?? 0) * 2);
        if (bonus > 0) {
          chips += bonus;
          push("joker", "chips", joker.instanceId, `${effName}: +${bonus} Chips`, bonus);
        }
        break;
      }
      case "stencil": {
        const stencilCount = resolvedJokerIds.filter((id) => id === "stencil").length;
        const emptySlots = Math.max(0, (ctx.maxJokers ?? 5) - ctx.jokers.length) + stencilCount;
        if (emptySlots > 1) {
          mult *= emptySlots;
          push("joker", "x_mult", joker.instanceId, `${effName}: X${emptySlots} Mult`, emptySlots);
        }
        break;
      }
      case "green_joker":
      case "ride_the_bus":
      case "spare_trousers": {
        const bonus = resolveJoker(ctx.jokers, i)?.counter ?? 0;
        if (bonus > 0) {
          mult += bonus;
          push("joker", "mult", joker.instanceId, `${effName}: +${bonus} Mult`, bonus);
        }
        break;
      }
      case "runner":
      case "square_joker": {
        const bonus = resolveJoker(ctx.jokers, i)?.counter ?? 0;
        if (bonus > 0) {
          chips += bonus;
          push("joker", "chips", joker.instanceId, `${effName}: +${bonus} Chips`, bonus);
        }
        break;
      }
      case "constellation":
      case "hologram":
      case "glass_joker":
      case "lucky_cat": {
        const step = effId === "constellation" ? 0.1 : effId === "glass_joker" ? 0.75 : 0.25;
        const rawCounter = resolveJoker(ctx.jokers, i)?.counter ?? 0;
        const totalCounter = effId === "lucky_cat" ? rawCounter + luckyTriggers : rawCounter;
        const xMult = Math.round((1 + totalCounter * step) * 100) / 100;
        if (xMult > 1) {
          mult *= xMult;
          push("joker", "x_mult", joker.instanceId, `${effName}: X${xMult} Mult`, xMult);
        }
        break;
      }
      case "steel_joker": {
        const xMult = Math.round((1 + (ctx.steelCardCount ?? 0) * 0.2) * 100) / 100;
        if (xMult > 1) {
          mult *= xMult;
          push("joker", "x_mult", joker.instanceId, `${effName}: X${xMult} Mult`, xMult);
        }
        break;
      }
      case "card_sharp":
        if (ctx.roundHands?.includes(hand.handId)) {
          mult *= 3;
          push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        }
        break;
      case "driver_license":
        if ((ctx.enhancedCardCount ?? 0) >= 16) {
          mult *= 3;
          push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        }
        break;
      }
    }

    if (joker.edition === "polychrome") {
      applyEdition("joker", joker.instanceId, ownName, "polychrome");
    }
  }

  // Observatory voucher: each held Planet matching the played hand gives X1.5 Mult.
  for (const planetHandId of ctx.observatoryHandIds ?? []) {
    if (planetHandId === hand.handId) {
      mult *= 1.5;
      push("consumable", "x_mult", "observatory", "Observatory: X1.5 Mult", 1.5);
    }
  }

  // Plasma Deck balances Chips and Mult at the final scoring step.
  if (ctx.plasmaDeck) {
    const balanced = Math.floor((chips + mult) / 2);
    chips = balanced;
    mult = balanced;
    push("hand", "boss_mod", "plasma", `Plasma Deck: Balanced to ${balanced}`, balanced);
  }

  return {
    hand,
    level,
    baseChips: baseStats.chips,
    baseMult: baseStats.mult,
    chips,
    mult,
    total: Math.floor(chips * mult),
    moneyEarned,
    shatteredCardIds,
    luckyTriggers,
    steps,
  };
}
