import type { Card } from "./cards";
import { legalPlays, type CompletedTrick, type GameState, type HandResult, type HouseRules, type Phase, type Play, type Seat } from "./game";

/** What one seat is allowed to know. Other hands are reduced to counts, and the out card stays hidden until the hand ends. */
export interface PlayerView {
  seat: Seat;
  rules: HouseRules;
  phase: Phase;
  handNumber: number;
  dealer: Seat;
  scores: number[];
  bags: number[];
  hand: Card[];
  handCounts: number[];
  bids: (number | null)[];
  leader: Seat;
  turn: Seat;
  trick: Play[];
  tricks: CompletedTrick[];
  won: number[];
  spadesBroken: boolean;
  history: HandResult[];
  winner: Seat | null;
  legal: Card[];
}

export function viewFor(state: GameState, seat: Seat): PlayerView {
  return {
    seat,
    rules: state.rules,
    phase: state.phase,
    handNumber: state.handNumber,
    dealer: state.dealer,
    scores: [...state.scores],
    bags: [...state.bags],
    hand: [...state.hands[seat]],
    handCounts: state.hands.map((h) => h.length),
    bids: [...state.bids],
    leader: state.leader,
    turn: state.turn,
    trick: [...state.trick],
    tricks: [...state.tricks],
    won: [...state.won],
    spadesBroken: state.spadesBroken,
    history: [...state.history],
    winner: state.winner,
    legal: legalPlays(state, seat)
  };
}
