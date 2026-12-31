"use client";

import { useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Card, Rank, Suit } from "@/app/highcard/engine/types";

const SUIT_COLOR: Record<Suit, string> = {
  spades: "#171d29",
  hearts: "#d12238",
  clubs: "#14532d",
  diamonds: "#d95f02",
};

// Crisp 7x7 pixel bitmaps for each suit
const SUIT_BITMAPS: Record<Suit, readonly string[]> = {
  spades: [
    "...#...",
    "..###..",
    ".#####.",
    "#######",
    "#######",
    "..###..",
    ".#####.",
  ],
  hearts: [
    ".##.##.",
    "#######",
    "#######",
    "#######",
    ".#####.",
    "..###..",
    "...#...",
  ],
  clubs: [
    "..###..",
    "..###..",
    "##.#.##",
    "#######",
    "##.#.##",
    "...#...",
    "..###..",
  ],
  diamonds: [
    "...#...",
    "..###..",
    ".#####.",
    "#######",
    ".#####.",
    "..###..",
    "...#...",
  ],
};

// Palette for 16x20 multi-tone court & Ace pixel art (suit color injected as "S")
const COURT_PALETTE: Record<string, string> = {
  K: "#171d29", // dark outline / eyes
  D: "#4a2e19", // hair / beard / wood
  H: "#f1c29b", // warm skin
  h: "#d89c74", // skin shadow
  G: "#e5a000", // gold
  Y: "#facc15", // bright gold highlight
  W: "#ffffff", // white collar / ermine / highlights
  R: "#dc2626", // ruby accent / feather / lips
  B: "#2563eb", // sapphire jewel
  L: "#94a3b8", // steel blade
};

// Crisp 16x20 pixel-art portraits for court cards (J, Q, K) and Ace
const COURT_BITMAPS: Partial<Record<Rank, readonly string[]>> = {
  11: [
    ".....KK......K..",
    "....KRRK....KWK.",
    "...KRYRK...KWLK.",
    "..KRRKKK...KWLLK",
    ".KSSSSSSKK..KLLK",
    ".KSSSSSSSSK..KLK",
    ".KGGGGGGGGK..K..",
    "..KDDDDDDDK..K..",
    "..KDHHHHHHK..K..",
    "..KHKHHKHHK..K..",
    "..KHHHhHHHK..K..",
    "..KHHhDhHHK..K..",
    "...KHHHHHK...K..",
    "..KWWWWWWWK..K..",
    ".KWWKWGWKWKHHK..",
    ".KSSSWGWWSSKHK..",
    ".KSSSSGSSSSKKK..",
    ".KSSGSGSGSSSK...",
    ".KSSSGKGSSSSK...",
    "..KKKKKKKKKKK...",
  ],
  12: [
    "..K....KK....K..",
    "..KY..KYYK..YK..",
    "..KYK.KRRK.KYK..",
    "..KGGKGGGGKGGK..",
    "..KGBGGRRGGBGK..",
    "..KGGGGGGGGGGK..",
    ".KDDDDDDDDDDDDK.",
    ".KDDHHHHHHHHDDK.",
    ".KDDHKHHHHKHDDK.",
    ".KDDHHHHHHHHDDK.",
    ".KDDHHHhhHHHDDK.",
    ".KDDHHHRRHHHDDK.",
    ".KDDDHHHHHHDDDK.",
    "..KWWWKGGKWWWK..",
    ".KWWSSKRRKSSWWK.",
    ".KSSSSGGGGSSSSK.",
    ".KSSSGSSSSGSSSK.",
    "KSSSSGSSSSGSSSSK",
    "KSSSGSSSSSSGSSSK",
    ".KKKKKKKKKKKKKK.",
  ],
  13: [
    "......KKKK......",
    ".KK..KYYYYK..KK.",
    ".KYKKYYRRYYKKYK.",
    ".KGGKGGGGGGKGGK.",
    ".KGRGGBBBBGGRGK.",
    ".KYYYYYYYYYYYYK.",
    "..KDDDDDDDDDDK..",
    ".KDDHHHHHHHHDDK.",
    ".KDDHKHHHHKHDDK.",
    ".KDDHHHhhHHHDDK.",
    ".KDDKDDDDDDKDDK.",
    ".KDDDDhHHhDDDDK.",
    "..KDDDDDDDDDDK..",
    ".KWKKDDDDDDK.GK.",
    "KWWKSSKGGKSSKYYK",
    "KWKSSSSGGSSSKRYK",
    "KWWSSSSGGSSSKGGK",
    "KWWSSSSGGSSSSKGK",
    "KWWSSSSGGSSSSKGK",
    ".KKKKKKKKKKKKKK.",
  ],
  14: [
    "..K....KK....K..",
    "..KY..KYYK..YK..",
    "..KYK.KRRK.KYK..",
    "..KGGGGGGGGGGK..",
    "..KYYYYYYYYYYK..",
    "...KKKKKKKKKK...",
    "......KKKK......",
    ".....KSSSSK.....",
    "....KSWSSWSK....",
    "...KSSSKKSSSK...",
    "...KSSK..KSSK...",
    "..KSSSK..KSSSK..",
    "..KSSSSSSSSSSK..",
    "..KSGGGGGGGGSK..",
    ".KSSSKKKKKKSSSK.",
    ".KSSSK....KSSSK.",
    "KSSSSK....KSSSSK",
    "KSSSSK....KSSSSK",
    "KGGGGK....KGGGGK",
    ".KKKK......KKKK.",
  ],
};

export function formatRank(rank: Rank): string {
  if (rank === 14) return "A";
  if (rank === 13) return "K";
  if (rank === 12) return "Q";
  if (rank === 11) return "J";
  return String(rank);
}

const ENHANCEMENT_TAG: Record<Card["enhancement"], string> = {
  none: "",
  bonus: "+30",
  mult: "+4M",
  wild: "WILD",
  glass: "X2",
  steel: "X1.5",
  stone: "STN",
  gold: "$3",
  lucky: "LCK",
};

const SEAL_COLOR: Record<Card["seal"], string> = {
  none: "",
  red: "#d62828",
  gold: "#e5a000",
  blue: "#1d6fd6",
  purple: "#7c3aed",
};

const ENHANCEMENT_INFO: Record<Exclude<Card["enhancement"], "none">, { label: string; desc: string }> = {
  bonus: { label: "Bonus", desc: "+30 Chips" },
  mult: { label: "Mult", desc: "+4 Mult" },
  wild: { label: "Wild", desc: "Counts as every suit" },
  glass: { label: "Glass", desc: "X2 Mult, 1 in 4 chance to shatter" },
  steel: { label: "Steel", desc: "X1.5 Mult while held in hand" },
  stone: { label: "Stone", desc: "+50 Chips, no rank or suit" },
  gold: { label: "Gold", desc: "+$3 if held in hand at end of round" },
  lucky: { label: "Lucky", desc: "1 in 5: +20 Mult · 1 in 15: +$20" },
};

const EDITION_INFO: Record<Exclude<Card["edition"], "base">, { label: string; desc: string }> = {
  foil: { label: "Foil", desc: "+50 Chips" },
  holographic: { label: "Holographic", desc: "+10 Mult" },
  polychrome: { label: "Polychrome", desc: "X1.5 Mult" },
  negative: { label: "Negative", desc: "+1 Slot" },
};

const SEAL_INFO: Record<Exclude<Card["seal"], "none">, { label: string; desc: string }> = {
  gold: { label: "Gold Seal", desc: "+$3 when scored" },
  red: { label: "Red Seal", desc: "Retrigger this card 1 time" },
  blue: { label: "Blue Seal", desc: "Creates Planet if held at end of round" },
  purple: { label: "Purple Seal", desc: "Creates Tarot when discarded" },
};

export function getCardModifierLines(card: Card): Array<{ label: string; desc: string }> {
  const lines: Array<{ label: string; desc: string }> = [];
  if (card.enhancement !== "none") {
    lines.push(ENHANCEMENT_INFO[card.enhancement]);
  }
  if (card.edition !== "base") {
    lines.push(EDITION_INFO[card.edition]);
  }
  if (card.seal !== "none") {
    lines.push(SEAL_INFO[card.seal]);
  }
  if (card.debuffed) {
    lines.push({ label: "Debuffed", desc: "abilities & chips disabled" });
  }
  return lines;
}

function PixelSuit({ suit, size = 12, color }: { suit: Suit; size?: number; color: string }) {
  const rows = SUIT_BITMAPS[suit];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="hc-px-svg"
    >
      {rows.map((row, y) =>
        row.split("").map((ch, x) =>
          ch === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={color} /> : null,
        ),
      )}
    </svg>
  );
}

function PixelCourt({ rank, color, compact }: { rank: Rank; color: string; compact: boolean }) {
  const rows = COURT_BITMAPS[rank];
  if (!rows) return null;
  return (
    <svg
      width={compact ? 30 : 40}
      height={compact ? 38 : 50}
      viewBox="0 0 16 20"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="hc-px-svg"
    >
      {rows.map((row, y) =>
        row.split("").map((ch, x) => {
          if (ch === ".") return null;
          const fill = ch === "S" ? color : COURT_PALETTE[ch];
          if (!fill) return null;
          return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />;
        }),
      )}
    </svg>
  );
}

export function HighcardCard({
  card,
  selected = false,
  locked = false,
  scoring = false,
  unscored = false,
  compact = false,
  disabled = false,
  draggable = false,
  onClick,
  onDragStart,
  onDragOver,
  onDrop,
  popup,
}: {
  card: Card;
  selected?: boolean;
  locked?: boolean;
  scoring?: boolean;
  unscored?: boolean;
  compact?: boolean;
  disabled?: boolean;
  draggable?: boolean;
  onClick?: () => void;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
  popup?: { label: string; tone: "chips" | "mult" | "xmult" | "money" | "retrigger" | "bad" } | null;
}) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, mx: 50, my: 50 });

  const isStone = card.enhancement === "stone";
  const rankLabel = formatRank(card.rank);
  const color = SUIT_COLOR[card.suit];
  const enhTag = ENHANCEMENT_TAG[card.enhancement];
  const isCourt = card.rank >= 11;

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 14,
      ry: (px - 0.5) * 16,
      mx: px * 100,
      my: py * 100,
    });
  };

  const resetTilt = () => setTilt({ rx: 0, ry: 0, mx: 50, my: 50 });

  const classes = [
    "hc-card",
    selected ? "selected" : "",
    scoring ? "scoring" : "",
    unscored ? "unscored" : "",
    compact ? "compact" : "",
    card.faceDown ? "face-down" : "",
    card.debuffed && !card.faceDown ? "debuffed" : "",
    !card.faceDown && card.edition !== "base" ? `ed-${card.edition}` : "",
    !card.faceDown && card.enhancement !== "none" ? `enh-${card.enhancement}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const modifierLines = card.faceDown ? [] : getCardModifierLines(card);
  const cardTitle = card.faceDown ? "Face-down card" : isStone ? "Stone Card" : `${rankLabel} of ${card.suit}`;

  const modParts = card.faceDown
    ? []
    : [
        card.enhancement !== "none" ? `${card.enhancement} enhancement` : null,
        card.edition !== "base" ? `${card.edition} edition` : null,
        card.seal !== "none" ? `${card.seal} seal` : null,
        card.debuffed ? "debuffed" : null,
      ].filter(Boolean);
  const titleText = `${cardTitle}${
    modParts.length > 0 ? ` — ${modParts.join(", ")}` : ""
  }`;

  return (
    <button
      type="button"
      className={classes}
      disabled={disabled}
      draggable={draggable}
      aria-pressed={selected}
      aria-label={`${cardTitle}${locked ? ", locked" : ""}${unscored ? ", does not score" : ""}`}
      title={titleText}
      onClick={onClick}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      style={
        {
          "--rx": `${tilt.rx}deg`,
          "--ry": `${tilt.ry}deg`,
          "--mx": `${tilt.mx.toFixed(1)}%`,
          "--my": `${tilt.my.toFixed(1)}%`,
          color: card.faceDown ? "#ffffff" : isStone ? "#374151" : color,
        } as React.CSSProperties
      }
    >
      {modifierLines.length > 0 && (
        <span className="hc-card-hover-tip" role="tooltip">
          <strong className="hc-card-hover-tip-title">{cardTitle}</strong>
          {modifierLines.map((line) => (
            <span key={line.label} className="hc-card-hover-tip-line">
              <span className="hc-card-hover-tip-label">{line.label}:</span> {line.desc}
            </span>
          ))}
        </span>
      )}

      {popup && (
        <span className={`hc-popup tone-${popup.tone}`} aria-live="polite">
          {popup.label}
        </span>
      )}

      {locked && <span className="hc-forced-card" aria-hidden="true">LOCK</span>}
      <span className="hc-card-sheen" aria-hidden="true" />
      <span className="hc-card-frame" aria-hidden="true" />

      {card.faceDown ? (
        <div className="hc-card-back" aria-hidden="true">
          <span className="hc-card-back-inner">?</span>
        </div>
      ) : (
        <>
          {card.seal !== "none" && (
            <span
              className="hc-seal"
              style={{ background: SEAL_COLOR[card.seal] }}
              title={`${card.seal} seal`}
            />
          )}

          {isStone ? (
            <div className="hc-stone-face">
              <svg width="26" height="26" viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden="true">
                <rect x="1" y="1" width="7" height="7" fill="#6b7280" />
                <rect x="2" y="2" width="5" height="5" fill="#9ca3af" />
                <rect x="2" y="2" width="2" height="2" fill="#d1d5db" />
                <rect x="5" y="5" width="2" height="2" fill="#4b5563" />
              </svg>
              <span className="hc-stone-num">+50</span>
            </div>
          ) : (
            <>
              <div className="hc-corner hc-corner-tl">
                <span className="hc-rank">{rankLabel}</span>
                <PixelSuit suit={card.suit} size={10} color={color} />
              </div>

              <div className="hc-center">
                {isCourt ? (
                  <PixelCourt rank={card.rank} color={color} compact={compact} />
                ) : (
                  <PixelSuit suit={card.suit} size={compact ? 22 : 28} color={color} />
                )}
                {enhTag && <span className="hc-enh-tag">{enhTag}</span>}
              </div>

              <div className="hc-corner hc-corner-br" aria-hidden="true">
                <span className="hc-rank">{rankLabel}</span>
                <PixelSuit suit={card.suit} size={10} color={color} />
              </div>
            </>
          )}

          {card.debuffed && <span className="hc-debuff-x" aria-hidden="true">×</span>}
        </>
      )}
    </button>
  );
}
