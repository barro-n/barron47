"use client";

import { useMemo, useState, type FormEvent } from "react";
import { CURRENT_USER, INITIAL_BETS, SITE_USERS } from "./mockData";
import type { BetOutcome, PeerBet, VigTab } from "./types";
import "./vig.css";

function formatMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const formatted = Number.isInteger(abs) ? `$${abs}` : `$${abs.toFixed(2)}`;
  return safe < 0 ? `−${formatted}` : formatted;
}

function outcomeLabel(bet: PeerBet, outcome: BetOutcome): string {
  if (outcome === "push") return "Push";
  if (outcome === "creator") return bet.creator;
  return bet.opponent ?? "Opponent";
}

function resolveMutualStatus(
  creator: BetOutcome | null,
  opponent: BetOutcome | null,
): { status: PeerBet["status"]; winner?: BetOutcome } {
  if (creator && opponent) {
    if (creator === opponent) {
      return { status: "settled", winner: creator };
    }
    return { status: "disputed" };
  }
  if (creator || opponent) {
    return { status: "confirming" };
  }
  return { status: "active" };
}

export default function VigApp() {
  const [tab, setTab] = useState<VigTab>("active");
  const [scope, setScope] = useState<"all" | "mine">("all");
  const [search, setSearch] = useState("");
  const [bets, setBets] = useState<PeerBet[]>(INITIAL_BETS);
  const [callingId, setCallingId] = useState<string | null>(null);

  // New bet modal
  const [modalOpen, setModalOpen] = useState(false);
  const [opponent, setOpponent] = useState("@ethan");
  const [title, setTitle] = useState("");
  const [tag, setTag] = useState("Site");
  const [creatorSide, setCreatorSide] = useState("Yes");
  const [opponentSide, setOpponentSide] = useState("No");
  const [creatorStake, setCreatorStake] = useState("25");
  const [opponentStake, setOpponentStake] = useState("25");
  const [resolvesAt, setResolvesAt] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const active = bets.filter(
      (b) => b.status === "active" || b.status === "confirming" || b.status === "disputed",
    ).length;
    const open = bets.filter((b) => b.status === "open" || b.status === "incoming").length;
    const settled = bets.filter((b) => b.status === "settled").length;
    return { active, open, settled };
  }, [bets]);

  const record = useMemo(() => {
    let wins = 0;
    let losses = 0;
    let net = 0;
    for (const bet of bets) {
      if (bet.status !== "settled" || !bet.winner || bet.winner === "push") continue;
      const isCreator = bet.creator === CURRENT_USER;
      const isOpponent = bet.opponent === CURRENT_USER;
      if (!isCreator && !isOpponent) continue;
      const won =
        (isCreator && bet.winner === "creator") || (isOpponent && bet.winner === "opponent");
      if (won) {
        wins += 1;
        net += isCreator ? bet.opponentStake : bet.creatorStake;
      } else {
        losses += 1;
        net -= isCreator ? bet.creatorStake : bet.opponentStake;
      }
    }
    return { wins, losses, net };
  }, [bets]);

  const visibleBets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bets.filter((bet) => {
      if (tab === "active") {
        if (bet.status !== "active" && bet.status !== "confirming" && bet.status !== "disputed") {
          return false;
        }
      } else if (tab === "open") {
        if (bet.status !== "open" && bet.status !== "incoming") return false;
      } else if (bet.status !== "settled") {
        return false;
      }

      if (scope === "mine" && bet.creator !== CURRENT_USER && bet.opponent !== CURRENT_USER) {
        return false;
      }

      if (!q) return true;
      return (
        bet.title.toLowerCase().includes(q) ||
        bet.creator.toLowerCase().includes(q) ||
        (bet.opponent ?? "").toLowerCase().includes(q) ||
        bet.tag.toLowerCase().includes(q)
      );
    });
  }, [bets, tab, scope, search]);

  function acceptBet(id: string) {
    setBets((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
              ...b,
              opponent: b.opponent ?? CURRENT_USER,
              status: "active",
            }
          : b,
      ),
    );
  }

  function declineBet(id: string) {
    setBets((prev) => prev.map((b) => (b.id === id ? { ...b, status: "declined" } : b)));
  }

  function castWinner(id: string, role: "creator" | "opponent", outcome: BetOutcome) {
    setBets((prev) =>
      prev.map((b) => {
        if (b.id !== id) return b;
        const nextConfirmations = {
          ...b.confirmations,
          [role]: outcome,
        };
        const resolved = resolveMutualStatus(
          nextConfirmations.creator,
          nextConfirmations.opponent,
        );
        return {
          ...b,
          confirmations: nextConfirmations,
          status: resolved.status,
          winner: resolved.winner,
        };
      }),
    );
    setCallingId(null);
  }

  function handleCreateBet(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError("Enter a bet statement.");
      return;
    }
    const stakeA = Number(creatorStake);
    const stakeB = Number(opponentStake);
    if (!Number.isFinite(stakeA) || stakeA <= 0 || !Number.isFinite(stakeB) || stakeB <= 0) {
      setFormError("Stakes must be greater than $0.");
      return;
    }

    const next: PeerBet = {
      id: `bet-${Date.now()}`,
      creator: CURRENT_USER,
      opponent: opponent === "open" ? null : opponent,
      title: cleanTitle,
      tag: tag.trim() || "Custom",
      creatorSide: creatorSide.trim() || "Yes",
      opponentSide: opponentSide.trim() || "No",
      creatorStake: stakeA,
      opponentStake: stakeB,
      resolvesAt: resolvesAt.trim() || "TBD",
      createdAt: "Just now",
      status: "open",
      confirmations: { creator: null, opponent: null },
    };

    setBets((prev) => [next, ...prev]);
    setModalOpen(false);
    setTitle("");
    setResolvesAt("");
    setFormError(null);
    setTab("open");
  }

  return (
    <div className="vig-root">
      <header className="vig-header">
        <div className="vig-header-left">
          <button
            type="button"
            className="vig-logo-btn"
            onClick={() => setTab("active")}
            aria-label="VIG"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/vig/VIG.svg" alt="VIG" />
          </button>

          <nav className="vig-tabs" aria-label="VIG sections">
            <button
              type="button"
              className={`vig-tab${tab === "active" ? " is-active" : ""}`}
              onClick={() => setTab("active")}
            >
              Active
              {counts.active > 0 && <span className="vig-tab-count">{counts.active}</span>}
            </button>
            <button
              type="button"
              className={`vig-tab${tab === "open" ? " is-active" : ""}`}
              onClick={() => setTab("open")}
            >
              Open
              {counts.open > 0 && <span className="vig-tab-count">{counts.open}</span>}
            </button>
            <button
              type="button"
              className={`vig-tab${tab === "settled" ? " is-active" : ""}`}
              onClick={() => setTab("settled")}
            >
              Settled
            </button>
          </nav>
        </div>

        <div className="vig-header-right">
          <div className="vig-stat-pill">
            <span>
              {record.wins}W–{record.losses}L
            </span>
            <span className="vig-stat-sep">|</span>
            <span className={record.net > 0 ? "is-pos" : record.net < 0 ? "is-neg" : ""}>
              {record.net > 0 ? `+${formatMoney(record.net)}` : formatMoney(record.net)}
            </span>
          </div>
          <button
            type="button"
            className="vig-new-btn"
            onClick={() => {
              setFormError(null);
              setModalOpen(true);
            }}
          >
            + New bet
          </button>
        </div>
      </header>

      <main className="vig-main">
        <div className="vig-container">
          <div className="vig-toolbar">
            <div className="vig-filter-group">
              <button
                type="button"
                className={`vig-chip${scope === "all" ? " is-active" : ""}`}
                onClick={() => setScope("all")}
              >
                All
              </button>
              <button
                type="button"
                className={`vig-chip${scope === "mine" ? " is-active" : ""}`}
                onClick={() => setScope("mine")}
              >
                Mine
              </button>
            </div>
            <input
              type="search"
              className="vig-search"
              placeholder="Search users or bets..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search bets"
            />
          </div>

          {visibleBets.length === 0 ? (
            <div className="vig-empty">No bets here yet.</div>
          ) : (
            <div className="vig-list">
              {visibleBets.map((bet) => {
                const pot = bet.creatorStake + bet.opponentStake;
                const isCreator = bet.creator === CURRENT_USER;
                const isOpponent = bet.opponent === CURRENT_USER;
                const isParticipant = isCreator || isOpponent;
                const myRole: "creator" | "opponent" | null = isCreator
                  ? "creator"
                  : isOpponent
                    ? "opponent"
                    : null;
                const otherRole: "creator" | "opponent" | null =
                  myRole === "creator" ? "opponent" : myRole === "opponent" ? "creator" : null;
                const otherPick = otherRole ? bet.confirmations[otherRole] : null;
                const myPick = myRole ? bet.confirmations[myRole] : null;
                const badgeLabel =
                  bet.status === "confirming"
                    ? "Confirming"
                    : bet.status === "settled"
                      ? `Settled · ${bet.winner ? outcomeLabel(bet, bet.winner) : ""}`
                      : bet.status;

                return (
                  <article
                    key={bet.id}
                    className={`vig-card${
                      bet.status === "confirming"
                        ? " is-confirming"
                        : bet.status === "disputed"
                          ? " is-disputed"
                          : ""
                    }`}
                  >
                    <div className="vig-card-top">
                      <div className="vig-matchup">
                        <span>{bet.creator}</span>
                        <span className="vig-vs">vs</span>
                        {bet.opponent ? (
                          <span>{bet.opponent}</span>
                        ) : (
                          <span className="vig-open-slot">Open</span>
                        )}
                      </div>

                      <div className="vig-badges">
                        <span className="vig-badge">{bet.tag}</span>
                        <span className={`vig-badge is-${bet.status}`}>{badgeLabel}</span>
                      </div>
                    </div>

                    <div className="vig-card-body">
                      <div className="vig-card-info">
                        <h2 className="vig-card-title">{bet.title}</h2>
                        <div className="vig-sides">
                          <span
                            className={`vig-side${
                              bet.winner === "creator" ? " is-winner" : ""
                            }`}
                          >
                            <strong>{bet.creator}</strong>
                            <span>{bet.creatorSide}</span>
                          </span>
                          <span
                            className={`vig-side${
                              bet.winner === "opponent" ? " is-winner" : ""
                            }`}
                          >
                            <strong>{bet.opponent ?? "Challenger"}</strong>
                            <span>{bet.opponentSide}</span>
                          </span>
                        </div>
                      </div>

                      <div className="vig-pot">
                        <div className="vig-pot-main">{formatMoney(pot)}</div>
                        <div className="vig-pot-sub">
                          {formatMoney(bet.creatorStake)} / {formatMoney(bet.opponentStake)}
                        </div>
                      </div>
                    </div>

                    <div className="vig-card-foot">
                      <div className="vig-confirms">
                        {(bet.status === "active" ||
                          bet.status === "confirming" ||
                          bet.status === "disputed" ||
                          bet.status === "settled") &&
                        bet.opponent ? (
                          <>
                            <span
                              className={`vig-confirm-pill${
                                bet.status === "disputed"
                                  ? " is-mismatch"
                                  : bet.confirmations.creator
                                    ? " is-done"
                                    : ""
                              }`}
                            >
                              {bet.confirmations.creator
                                ? `✓ ${bet.creator} → ${outcomeLabel(bet, bet.confirmations.creator)}`
                                : `${bet.creator} · Pending`}
                            </span>
                            <span
                              className={`vig-confirm-pill${
                                bet.status === "disputed"
                                  ? " is-mismatch"
                                  : bet.confirmations.opponent
                                    ? " is-done"
                                    : ""
                              }`}
                            >
                              {bet.confirmations.opponent
                                ? `✓ ${bet.opponent} → ${outcomeLabel(bet, bet.confirmations.opponent)}`
                                : `${bet.opponent} · Pending`}
                            </span>
                          </>
                        ) : (
                          <span className="vig-meta-time">
                            {bet.resolvesAt} · {bet.createdAt}
                          </span>
                        )}
                      </div>

                      <div className="vig-actions">
                        {bet.status === "incoming" && (
                          <>
                            <button
                              type="button"
                              className="vig-btn is-primary"
                              onClick={() => acceptBet(bet.id)}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="vig-btn is-ghost"
                              onClick={() => declineBet(bet.id)}
                            >
                              Decline
                            </button>
                          </>
                        )}

                        {bet.status === "open" && bet.creator !== CURRENT_USER && (
                          <button
                            type="button"
                            className="vig-btn is-primary"
                            onClick={() => acceptBet(bet.id)}
                          >
                            Take bet
                          </button>
                        )}

                        {bet.status === "open" && bet.creator === CURRENT_USER && (
                          <span className="vig-meta-time">Waiting</span>
                        )}

                        {isParticipant &&
                          myRole &&
                          (bet.status === "active" ||
                            bet.status === "confirming" ||
                            bet.status === "disputed") &&
                          callingId !== bet.id && (
                            <>
                              {bet.status === "confirming" && otherPick && !myPick && (
                                <>
                                  <button
                                    type="button"
                                    className="vig-btn is-primary"
                                    onClick={() => castWinner(bet.id, myRole, otherPick)}
                                  >
                                    Confirm {outcomeLabel(bet, otherPick)}
                                  </button>
                                  <button
                                    type="button"
                                    className="vig-btn is-danger"
                                    onClick={() => setCallingId(bet.id)}
                                  >
                                    Dispute
                                  </button>
                                </>
                              )}

                              {(bet.status === "active" ||
                                bet.status === "disputed" ||
                                (bet.status === "confirming" && Boolean(myPick))) && (
                                <button
                                  type="button"
                                  className={`vig-btn${bet.status === "active" ? " is-primary" : ""}`}
                                  onClick={() => setCallingId(bet.id)}
                                >
                                  {myPick ? "Change call" : "Call winner"}
                                </button>
                              )}
                            </>
                          )}

                        {isParticipant && myRole && callingId === bet.id && (
                          <>
                            <button
                              type="button"
                              className="vig-btn is-primary"
                              onClick={() => castWinner(bet.id, myRole, "creator")}
                            >
                              {bet.creator}
                            </button>
                            <button
                              type="button"
                              className="vig-btn is-primary"
                              onClick={() => castWinner(bet.id, myRole, "opponent")}
                            >
                              {bet.opponent}
                            </button>
                            <button
                              type="button"
                              className="vig-btn"
                              onClick={() => castWinner(bet.id, myRole, "push")}
                            >
                              Push
                            </button>
                            <button
                              type="button"
                              className="vig-btn is-ghost"
                              onClick={() => setCallingId(null)}
                            >
                              Cancel
                            </button>
                          </>
                        )}

                        {bet.status === "settled" && (
                          <span className="vig-meta-time">{bet.resolvesAt}</span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {modalOpen && (
        <div
          className="vig-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="New bet"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form className="vig-modal" onSubmit={handleCreateBet}>
            <div className="vig-modal-head">
              <h3>New bet</h3>
              <button
                type="button"
                className="vig-close-btn"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="vig-form-grid">
              <div className="vig-field">
                <label htmlFor="vig-opponent">Opponent</label>
                <select
                  id="vig-opponent"
                  value={opponent}
                  onChange={(e) => setOpponent(e.target.value)}
                >
                  {SITE_USERS.map((user) => (
                    <option key={user} value={user}>
                      {user}
                    </option>
                  ))}
                  <option value="open">Open to anyone</option>
                </select>
              </div>

              <div className="vig-field">
                <label htmlFor="vig-tag">Tag</label>
                <input
                  id="vig-tag"
                  type="text"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  placeholder="Site, CS2, NFL..."
                />
              </div>

              <div className="vig-field is-full">
                <label htmlFor="vig-title">Bet</label>
                <input
                  id="vig-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What are you betting on?"
                />
              </div>

              <div className="vig-field">
                <label htmlFor="vig-side-a">Your side</label>
                <input
                  id="vig-side-a"
                  type="text"
                  value={creatorSide}
                  onChange={(e) => setCreatorSide(e.target.value)}
                />
              </div>

              <div className="vig-field">
                <label htmlFor="vig-side-b">Their side</label>
                <input
                  id="vig-side-b"
                  type="text"
                  value={opponentSide}
                  onChange={(e) => setOpponentSide(e.target.value)}
                />
              </div>

              <div className="vig-field">
                <label htmlFor="vig-stake-a">Your stake ($)</label>
                <input
                  id="vig-stake-a"
                  type="number"
                  min={1}
                  step={1}
                  value={creatorStake}
                  onChange={(e) => setCreatorStake(e.target.value)}
                />
              </div>

              <div className="vig-field">
                <label htmlFor="vig-stake-b">Their stake ($)</label>
                <input
                  id="vig-stake-b"
                  type="number"
                  min={1}
                  step={1}
                  value={opponentStake}
                  onChange={(e) => setOpponentStake(e.target.value)}
                />
              </div>

              <div className="vig-field is-full">
                <label htmlFor="vig-resolves">Resolves</label>
                <input
                  id="vig-resolves"
                  type="text"
                  value={resolvesAt}
                  onChange={(e) => setResolvesAt(e.target.value)}
                  placeholder="Fri 11:59 PM"
                />
              </div>
            </div>

            {formError && <p className="vig-form-error">{formError}</p>}

            <div className="vig-modal-actions">
              <button type="button" className="vig-btn is-ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="vig-btn is-primary">
                Post bet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
