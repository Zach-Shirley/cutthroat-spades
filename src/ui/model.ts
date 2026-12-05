import type { Difficulty } from "../bots/bots";
import type { Card } from "../engine/cards";
import type { PlayerView } from "../engine/view";

export interface SeatDisplay {
  name: string;
  kind: "you" | "bot";
}

/** Everything the table needs from the local game. */
export interface TableModel {
  view: PlayerView;
  seats: SeatDisplay[];
  difficulty: Difficulty;
  /** Solo only: change the bots' level mid-game (takes effect from their next move). */
  setDifficulty?(d: Difficulty): void;
  /** Solo games: the id the finished game was recorded under, for the game-over record lines. */
  recordId?: string | null;
  bid(bid: number, blind?: boolean): void;
  /** Look at your cards (gives up the chance to bid blind nil). */
  reveal(): void;
  play(card: Card): void;
  ready(): void;
  newGame(): void;
  leave(): void;
}

/** Table positions relative to the viewer: 0 bottom (you), 1 left, 2 right. */
export function relativePosition(seat: number, you: number) {
  return (seat - you + 3) % 3;
}

export const POSITION_NAMES = ["bottom", "left", "right"] as const;

/** "You" for the viewer, the seat's name for everyone else. */
export function seatName(seats: SeatDisplay[], seat: number, you: number): string {
  return seat === you ? "You" : seats[seat].name;
}
