import type { Card, HandEvaluation, HandEvaluationOptions, HandId, Rank, Suit } from "./types.ts";
import { HAND_TABLE } from "./content.ts";

const ALL_SUITS: readonly Suit[] = ["spades", "hearts", "clubs", "diamonds"];

export function isStoneCard(card: Card): boolean {
  return card.enhancement === "stone";
}

export function isWildCard(card: Card): boolean {
  return card.enhancement === "wild" && !card.debuffed;
}

export function isFaceCard(card: Card, pareidolia = false): boolean {
  if (isStoneCard(card)) return false;
  if (pareidolia) return true;
  return card.rank === 11 || card.rank === 12 || card.rank === 13;
}

export function cardMatchesSuit(card: Card, suit: Suit, smeared = false): boolean {
  if (isStoneCard(card)) return false;
  if (isWildCard(card)) return true;
  if (smeared) {
    const isRed = card.suit === "hearts" || card.suit === "diamonds";
    const targetRed = suit === "hearts" || suit === "diamonds";
    return isRed === targetRed;
  }
  return card.suit === suit;
}

/** Exact base chip value of a card rank in Balatro. */
export function getRankChips(rank: Rank): number {
  if (rank === 14) return 11;
  if (rank >= 11) return 10;
  return rank;
}

function getRankGroups(cards: Card[]): Map<Rank, Card[]> {
  const groups = new Map<Rank, Card[]>();
  for (const card of cards) {
    if (isStoneCard(card)) continue;
    const list = groups.get(card.rank) ?? [];
    list.push(card);
    groups.set(card.rank, list);
  }
  return groups;
}

function findFlushCards(cards: Card[], minCount: number, smeared = false): Card[] | null {
  const nonStone = cards.filter((c) => !isStoneCard(c));
  if (nonStone.length < minCount) return null;

  let best: Card[] | null = null;
  for (const suit of ALL_SUITS) {
    const matched = nonStone.filter((c) => cardMatchesSuit(c, suit, smeared));
    if (matched.length >= minCount) {
      if (!best || matched.length > best.length) {
        best = matched;
      }
    }
  }
  return best;
}

function findStraightCards(
  cards: Card[],
  minCount: number,
  shortcut: boolean,
): Card[] | null {
  const nonStone = cards.filter((c) => !isStoneCard(c));
  if (nonStone.length < minCount) return null;

  // Map distinct ranks, duplicating Ace (14) as low value 1 for wheel straights.
  const rankMap = new Map<number, Card[]>();
  for (const card of nonStone) {
    const list = rankMap.get(card.rank) ?? [];
    list.push(card);
    rankMap.set(card.rank, list);
    if (card.rank === 14) {
      const lowList = rankMap.get(1) ?? [];
      lowList.push(card);
      rankMap.set(1, lowList);
    }
  }

  const maxGap = shortcut ? 2 : 1;
  const distinct = [...rankMap.keys()].sort((a, b) => b - a);
  if (distinct.length < minCount) return null;

  // Search descending so the highest valid straight wins.
  for (let start = 0; start <= distinct.length - minCount; start++) {
    const chain: number[] = [distinct[start]];
    for (let i = start + 1; i < distinct.length; i++) {
      const prev = chain[chain.length - 1];
      const curr = distinct[i];
      const gap = prev - curr;
      if (gap >= 1 && gap <= maxGap) {
        chain.push(curr);
      } else if (gap > maxGap) {
        break;
      }
    }
    if (chain.length >= minCount) {
      const chosenIds = new Set<string>();
      for (const r of chain) {
        const group = rankMap.get(r) ?? [];
        for (const c of group) chosenIds.add(c.id);
      }
      return nonStone.filter((c) => chosenIds.has(c.id));
    }
  }

  return null;
}

function buildEvaluation(
  handId: HandId,
  playedCards: Card[],
  contributing: Card[],
): HandEvaluation {
  const contributingIds = new Set(contributing.map((c) => c.id));
  const scoringCards: Card[] = [];
  const unscoredCards: Card[] = [];

  for (const card of playedCards) {
    // Stone cards always score even when they don't contribute to the hand type.
    if (contributingIds.has(card.id) || isStoneCard(card)) {
      scoringCards.push(card);
    } else {
      unscoredCards.push(card);
    }
  }

  return {
    handId,
    name: HAND_TABLE[handId].name,
    scoringCards,
    unscoredCards,
  };
}

/**
 * Evaluate the best poker hand formed by `playedCards` (1–5 cards) using exact
 * Balatro hand precedence, including secret hands (Five of a Kind, Flush House,
 * Flush Five), Wild cards, Stone cards, and optional Four Fingers / Shortcut rules.
 */
export function evaluateHand(
  playedCards: Card[],
  options: HandEvaluationOptions = {},
): HandEvaluation {
  if (playedCards.length === 0) {
    return { handId: "high_card", name: HAND_TABLE.high_card.name, scoringCards: [], unscoredCards: [] };
  }

  const nonStone = playedCards.filter((c) => !isStoneCard(c));
  if (nonStone.length === 0) {
    // All Stone cards: scores as High Card with every Stone card scoring +50 Chips.
    return buildEvaluation("high_card", playedCards, []);
  }

  const minFlushStraight = options.fourFingers ? 4 : 5;
  const shortcut = Boolean(options.shortcut);
  const smeared = Boolean(options.smeared);

  const flushCards = findFlushCards(playedCards, minFlushStraight, smeared);
  const straightCards = findStraightCards(playedCards, minFlushStraight, shortcut);

  const groups = getRankGroups(playedCards);
  const sortedGroups = [...groups.values()].sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    return b[0].rank - a[0].rank;
  });

  const largest = sortedGroups[0] ?? [];
  const second = sortedGroups[1] ?? [];

  const isFlush = flushCards !== null;
  const isStraight = straightCards !== null;
  const isFiveOfKind = largest.length >= 5;
  const isFourOfKind = largest.length >= 4;
  const isThreeOfKind = largest.length >= 3;
  const isFullHouse = largest.length === 3 && second.length === 2;
  const isTwoPair = largest.length === 2 && second.length === 2;
  const isPair = largest.length === 2;

  if (isFiveOfKind && isFlush) {
    return buildEvaluation("flush_five", playedCards, largest);
  }
  if (isFullHouse && isFlush) {
    return buildEvaluation("flush_house", playedCards, [...largest, ...second]);
  }
  if (isFiveOfKind) {
    return buildEvaluation("five_of_a_kind", playedCards, largest);
  }
  if (isStraight && isFlush) {
    const unionIds = new Set([...straightCards, ...flushCards].map((c) => c.id));
    return buildEvaluation(
      "straight_flush",
      playedCards,
      nonStone.filter((c) => unionIds.has(c.id)),
    );
  }
  if (isFourOfKind) {
    return buildEvaluation("four_of_a_kind", playedCards, largest);
  }
  if (isFullHouse) {
    return buildEvaluation("full_house", playedCards, [...largest, ...second]);
  }
  if (isFlush) {
    return buildEvaluation("flush", playedCards, flushCards);
  }
  if (isStraight) {
    return buildEvaluation("straight", playedCards, straightCards);
  }
  if (isThreeOfKind) {
    return buildEvaluation("three_of_a_kind", playedCards, largest);
  }
  if (isTwoPair) {
    return buildEvaluation("two_pair", playedCards, [...largest, ...second]);
  }
  if (isPair) {
    return buildEvaluation("pair", playedCards, largest);
  }

  // High Card: only the single highest-ranked non-Stone card scores (plus any Stone cards).
  const highest = nonStone.reduce((best, c) => (c.rank > best.rank ? c : best), nonStone[0]);
  return buildEvaluation("high_card", playedCards, [highest]);
}

/** Check whether a hand evaluation satisfies a higher-level hand condition (for Duo/Trio/etc.). */
export function evaluationContains(
  playedCards: Card[],
  handId: HandId,
  target: "pair" | "two_pair" | "three_of_a_kind" | "straight" | "flush" | "four_of_a_kind",
  options: HandEvaluationOptions = {},
): boolean {
  const groups = getRankGroups(playedCards);
  const sizes = [...groups.values()].map((g) => g.length).sort((a, b) => b - a);
  const minFS = options.fourFingers ? 4 : 5;

  switch (target) {
    case "pair":
      return (sizes[0] ?? 0) >= 2;
    case "two_pair":
      return (sizes[0] ?? 0) >= 2 && (sizes[1] ?? 0) >= 2;
    case "three_of_a_kind":
      return (sizes[0] ?? 0) >= 3;
    case "four_of_a_kind":
      return (sizes[0] ?? 0) >= 4;
    case "flush":
      return (
        handId === "flush" ||
        handId === "straight_flush" ||
        handId === "flush_house" ||
        handId === "flush_five" ||
        findFlushCards(playedCards, minFS, Boolean(options.smeared)) !== null
      );
    case "straight":
      return (
        handId === "straight" ||
        handId === "straight_flush" ||
        findStraightCards(playedCards, minFS, Boolean(options.shortcut)) !== null
      );
  }
}
