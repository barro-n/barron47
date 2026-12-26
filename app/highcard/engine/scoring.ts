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
export function isCardDebuffedByBoss(card: Card, bossBlind?: BossBlindId | null): boolean {
  if (card.debuffed) return true;
  if (!bossBlind || isStoneCard(card)) return false;
  switch (bossBlind) {
    case "the_window":
      return cardMatchesSuit(card, "diamonds");
    case "the_head":
      return cardMatchesSuit(card, "hearts");
    case "the_club":
      return cardMatchesSuit(card, "clubs");
    case "the_goad":
      return cardMatchesSuit(card, "spades");
    case "the_plant":
      return isFaceCard(card);
    default:
      return false;
  }
}

/**
 * Resolve Blueprint / Brainstorm copying chains with cycle protection.
 * Returns the effective JokerId being triggered, or null if it copies nothing / loops.
 */
function resolveEffectiveJokerId(jokers: Joker[], index: number): JokerId | null {
  const visited = new Set<number>();
  let cursor = index;

  while (cursor >= 0 && cursor < jokers.length) {
    if (visited.has(cursor)) return null;
    visited.add(cursor);
    const current = jokers[cursor];
    if (current.id === "blueprint") {
      cursor = cursor + 1;
      continue;
    }
    if (current.id === "brainstorm") {
      cursor = 0;
      continue;
    }
    return current.id;
  }
  return null;
}

/**
 * Execute the exact Balatro scoring pipeline and return both the final score
 * and an ordered `ScoreStep[]` queue ready for animated playback.
 */
export function scoreHand(ctx: ScoringContext): ScoringResult {
  const rng = ctx.rng ?? Math.random;
  const probMult = Math.max(1, ctx.probabilityMultiplier ?? 1);
  const handsRemaining = ctx.handsRemaining ?? 1;
  const discardsRemaining = ctx.discardsRemaining ?? 0;

  // Apply boss debuffs to copies without mutating caller state.
  const playedCards = ctx.playedCards.map((c) => ({
    ...c,
    debuffed: isCardDebuffedByBoss(c, ctx.bossBlind),
  }));
  const heldCards = ctx.heldCards.map((c) => ({
    ...c,
    debuffed: isCardDebuffedByBoss(c, ctx.bossBlind),
  }));

  const hand = evaluateHand(playedCards, ctx.handOptions);
  const level = Math.max(1, ctx.handLevels[hand.handId] ?? 1);
  const baseStats = getHandStatsForLevel(hand.handId, level);

  let chips = baseStats.chips;
  let mult = baseStats.mult;
  let moneyEarned = 0;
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
  if (ctx.bossBlind === "the_flint") {
    chips = Math.max(1, Math.floor(chips / 2));
    mult = Math.max(1, Math.floor(mult / 2));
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

  // Pre-compute first face card ID for Photograph.
  const firstFaceCardId = hand.scoringCards.find((c) => !c.debuffed && isFaceCard(c))?.id ?? null;

  const countCardRetriggers = (card: Card, inHand: boolean): number => {
    if (card.debuffed) return 0;
    let triggers = 0;
    if (card.seal === "red") triggers += 1;

    for (const jId of resolvedJokerIds) {
      if (!jId) continue;
      if (inHand) {
        if (jId === "mime") triggers += 1;
      } else {
        if (jId === "sock_and_buskin" && isFaceCard(card)) triggers += 1;
        if (jId === "hack" && !isStoneCard(card) && card.rank >= 2 && card.rank <= 5) triggers += 1;
        if (jId === "dusk" && handsRemaining === 1) triggers += 1;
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
          if (cardMatchesSuit(card, "diamonds")) {
            mult += 3;
            push("joker", "mult", joker.instanceId, `${name}: +3 Mult`, 3);
          }
          break;
        case "lusty_joker":
          if (cardMatchesSuit(card, "hearts")) {
            mult += 3;
            push("joker", "mult", joker.instanceId, `${name}: +3 Mult`, 3);
          }
          break;
        case "wrathful_joker":
          if (cardMatchesSuit(card, "spades")) {
            mult += 3;
            push("joker", "mult", joker.instanceId, `${name}: +3 Mult`, 3);
          }
          break;
        case "gluttonous_joker":
          if (cardMatchesSuit(card, "clubs")) {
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
          if (isFaceCard(card)) {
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
        if (rng() < Math.min(1, probMult / 5)) {
          mult += 20;
          push("card", "mult", card.id, "Lucky +20 Mult", 20);
        }
        if (rng() < Math.min(1, probMult / 15)) {
          moneyEarned += 20;
          push("card", "money", card.id, "Lucky +$20", 20);
        }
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
    (c) => !isStoneCard(c) && (cardMatchesSuit(c, "spades") || cardMatchesSuit(c, "clubs")),
  );

  const has = (target: "pair" | "two_pair" | "three_of_a_kind" | "straight" | "flush" | "four_of_a_kind") =>
    evaluationContains(playedCards, hand.handId, target, ctx.handOptions);

  for (let i = 0; i < ctx.jokers.length; i++) {
    const joker: Joker = ctx.jokers[i];
    const ownName = JOKER_DEFS[joker.id].name;

    // A Joker's own edition always triggers in its own slot (even on Blueprint/Brainstorm).
    applyEdition("joker", joker.instanceId, ownName, joker.edition);

    const effId = resolvedJokerIds[i];
    if (!effId) continue;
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
      case "acrobat":
        if (handsRemaining === 1) {
          mult *= 3;
          push("joker", "x_mult", joker.instanceId, `${effName}: X3 Mult`, 3);
        }
        break;
    }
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
    steps,
  };
}
