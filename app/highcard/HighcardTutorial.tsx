"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { HighcardCard } from "./HighcardCard";
import { JOKER_DEFS } from "./engine/content";
import { buyShopItem, createRun, discardSelected, nextRound, playSelectedHand, selectBlind } from "./engine/run";
import { getJokerSprite } from "./pixel-art";
import { PixelSpriteView } from "./PixelSpriteView";
import { TUTORIAL_SEED } from "./tutorial";

const LESSONS = ["blind", "discard", "flush", "score", "shop", "packs", "complete"] as const;
type Lesson = (typeof LESSONS)[number] | "offer";

export function HighcardTutorial({
  firstPlay,
  onAccept,
  onPlay,
  onExit,
}: {
  firstPlay: boolean;
  uiScale?: number;
  onAccept: () => void;
  onPlay: () => void;
  onExit: () => void;
}) {
  const [lesson, setLesson] = useState<Lesson>(firstPlay ? "offer" : "blind");
  const [practice, setPractice] = useState(() => createRun(TUTORIAL_SEED));
  const [selected, setSelected] = useState<string[]>([]);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, [lesson]);

  const choosingCards = lesson === "discard" || lesson === "flush";
  const practicingDiscard = lesson === "discard";
  const canDiscard =
    selected.length === 1 &&
    practice.hand.some((card) => card.id === selected[0] && card.suit !== "hearts");
  const canPlayFlush =
    selected.length === 5 &&
    practice.hand
      .filter((card) => selected.includes(card.id))
      .every((card) => card.suit === "hearts");

  function toggleCard(id: string) {
    setSelected((previous) => {
      if (previous.includes(id)) return previous.filter((cardId) => cardId !== id);
      if (practicingDiscard) return [id];
      return previous.length < 5 ? [...previous, id] : previous;
    });
  }

  let title: string;
  let instructions: ReactNode;
  let action: ReactNode;
  switch (lesson) {
    case "offer":
      title = "Welcome to HIGHCARD";
      instructions = (
        <p>
          Learn blinds, scoring, the shop, booster packs, and your collection in a quick interactive walkthrough.
        </p>
      );
      action = (
        <>
          <button
            type="button"
            className="hc-btn-play"
            onClick={() => {
              onAccept();
              setLesson("blind");
            }}
          >
            Start tutorial
          </button>
          <button type="button" className="hc-btn-sub" onClick={onPlay}>
            Skip & play
          </button>
        </>
      );
      break;
    case "blind":
      title = "1. Beat the blind";
      instructions = (
        <p>
          Each round (Blind) has a score target. Select the <strong>Small Blind</strong> and score at least{" "}
          <strong>{practice.target}</strong> before running out of hands. Small & Big Blinds can also be skipped for tags!
        </p>
      );
      action = (
        <button
          type="button"
          className="hc-btn-play"
          onClick={() => {
            setPractice(selectBlind(practice));
            setLesson("discard");
          }}
        >
          Select Small Blind
        </button>
      );
      break;
    case "discard":
      title = "2. Discard to draw better";
      instructions = (
        <p>
          You have four hearts. Pick one non-heart card and click <strong>Discard</strong> to draw a replacement. Use{" "}
          <strong>Deck</strong> anytime to see your remaining suits and cards!
        </p>
      );
      action = (
        <button
          type="button"
          className="hc-btn-discard"
          disabled={!canDiscard}
          onClick={() => {
            setPractice(discardSelected(practice, selected));
            setSelected([]);
            setLesson("flush");
          }}
        >
          Discard
        </button>
      );
      break;
    case "flush":
      title = "3. Play a Flush";
      instructions = (
        <p>
          Now you have five hearts! Select all five to form a <strong>Flush</strong>. You can drag cards and Jokers to
          reorder them, or use keys <strong>1–8</strong>, <strong>Enter</strong>, <strong>D</strong>, <strong>R</strong>,{" "}
          <strong>S</strong>.
        </p>
      );
      action = (
        <button
          type="button"
          className="hc-btn-play"
          disabled={!canPlayFlush}
          onClick={() => {
            setPractice(playSelectedHand(practice, selected));
            setLesson("score");
          }}
        >
          Play Hand
        </button>
      );
      break;
    case "score": {
      const score = practice.lastScoreResult;
      title = "4. Chips × Mult";
      instructions = (
        <>
          <p>
            Hands score left-to-right: <strong>base hand → played cards → held cards → Jokers</strong>. Put{" "}
            <strong>+Mult</strong> Jokers to the left of <strong>X-Mult</strong> Jokers for huge scores!
          </p>
          {score && (
            <p className="hc-tutorial-readout">
              <strong>
                {score.chips} Chips × {score.mult} Mult = {score.total}
              </strong>
              <span>Target {practice.target} cleared!</span>
            </p>
          )}
        </>
      );
      action = (
        <button
          type="button"
          className="hc-btn-play"
          onClick={() => {
            setPractice(nextRound(practice));
            setLesson("shop");
          }}
        >
          Cash Out → Shop
        </button>
      );
      break;
    }
    case "shop": {
      const joker = practice.shop?.offers.find((offer) => offer.kind === "joker");
      title = "5. The Shop & Jokers";
      instructions = (
        <>
          <p>
            After beating any blind, click <strong>Cash Out → Shop</strong> to buy Jokers, Planets (level up hands), and
            Tarots (enhance cards).
          </p>
          {joker && (
            <div className="hc-tutorial-readout" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <PixelSpriteView sprite={getJokerSprite(joker.jokerId)} size={32} />
              <div>
                <strong>
                  {joker.name} · ${joker.cost}
                </strong>
                <div>{JOKER_DEFS[joker.jokerId].description}</div>
                <small>Bank ${practice.money}</small>
              </div>
            </div>
          )}
        </>
      );
      action = joker ? (
        <button
          type="button"
          className="hc-btn-play"
          onClick={() => {
            setPractice(buyShopItem(practice, joker.id));
            setLesson("packs");
          }}
        >
          Buy {joker.name}
        </button>
      ) : (
        <button type="button" className="hc-btn-play" onClick={() => setLesson("packs")}>
          Next
        </button>
      );
      break;
    }
    case "packs":
      title = "6. Packs, Vouchers & Collection";
      instructions = (
        <>
          <p>
            Every shop also stocks <strong>2 Booster Packs</strong> (Arcana, Celestial, Buffoon, or Standard) and{" "}
            <strong>1 Ante Voucher</strong> for permanent run upgrades like +1 Hand or 25% shop discounts.
          </p>
          <p>
            Every Joker, Planet, and Tarot you find is saved to your <strong>Collection (69 items)</strong> and{" "}
            <strong>11 Badges</strong> — synced automatically to your <strong>barron47</strong> account!
          </p>
        </>
      );
      action = (
        <button type="button" className="hc-btn-play" onClick={() => setLesson("complete")}>
          Finish tutorial
        </button>
      );
      break;
    case "complete":
      title = "Ready to deal!";
      instructions = (
        <p>
          Beat Small, Big, and Boss Blinds to climb from Ante 1 to Ante 8 (and push further in{" "}
          <strong>Endless Mode</strong>). Tweak <strong>UI Scale</strong>, <strong>Music</strong>, and{" "}
          <strong>SFX</strong> anytime from the Settings gear!
        </p>
      );
      action = (
        <button type="button" className="hc-btn-play" onClick={firstPlay ? onPlay : onExit}>
          {firstPlay ? "Start your run" : "Back to menu"}
        </button>
      );
      break;
  }

  return (
    <div className="hc-root hc-tutorial-screen">
      <section className="hc-tutorial" aria-labelledby={headingId}>
        {lesson !== "offer" && (
          <div className="hc-tutorial-step">
            Tutorial · {LESSONS.indexOf(lesson) + 1} of {LESSONS.length}
          </div>
        )}
        <h1 id={headingId} ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {instructions}
        {choosingCards && (
          <>
            <div className="hc-tutorial-hand" role="group" aria-label="Practice hand">
              {practice.hand.map((card) => (
                <HighcardCard
                  key={card.id}
                  card={card}
                  compact
                  selected={selected.includes(card.id)}
                  onClick={() => toggleCard(card.id)}
                />
              ))}
            </div>
            <p className="hc-tutorial-counts" aria-live="polite">
              Hands {practice.handsRemaining} · Discards {practice.discardsRemaining} · Selected {selected.length}
            </p>
          </>
        )}
        <div className="hc-tutorial-actions">
          {action}
          {(lesson !== "complete" || firstPlay) && (
            <button type="button" className="hc-btn-sub" onClick={onExit}>
              Back to menu
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
