export type VigTab = "active" | "open" | "settled";

export type BetStatus =
  | "open"
  | "incoming"
  | "active"
  | "confirming"
  | "disputed"
  | "settled"
  | "declined";

export type BetOutcome = "creator" | "opponent" | "push";

export type BetConfirmation = {
  creator: BetOutcome | null;
  opponent: BetOutcome | null;
};

export type PeerBet = {
  id: string;
  creator: string;
  opponent: string | null; // null = open to any site user
  title: string;
  tag: string;
  creatorSide: string;
  opponentSide: string;
  creatorStake: number;
  opponentStake: number;
  resolvesAt: string;
  createdAt: string;
  status: BetStatus;
  confirmations: BetConfirmation;
  winner?: BetOutcome;
};
