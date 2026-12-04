import { PLAYERS, SEATS, createGame, nextHand, type GameState, type HouseRules, type Seat } from "../engine/game";
import { makeRng } from "../engine/rng";
import { botAct, type Difficulty } from "./bots";

export interface PlayerStats {
  games: number;
  wins: number;
  hands: number;
  points: number;
  bidsMade: number;
  contracts: number;
  nilsBid: number;
  nilsMade: number;
  bags: number;
  /** Sum of |tricks − bid| over non-nil bids, to judge bidding accuracy. */
  bidError: number;
}

export interface MatchResult {
  lineup: [Difficulty, Difficulty, Difficulty];
  games: number;
  /** Stats per lineup slot (0, 1, 2), whatever seat that slot sat in. */
  stats: PlayerStats[];
}

const empty = (): PlayerStats => ({ games: 0, wins: 0, hands: 0, points: 0, bidsMade: 0, contracts: 0, nilsBid: 0, nilsMade: 0, bags: 0, bidError: 0 });

/**
 * Play `games` full games with three bots. The lineup rotates one seat every game, so the first
 * bid and the first lead favour nobody. With one strong bot against two copies of a weaker one,
 * an even game would give it a 33% win rate.
 */
export function simulate(lineup: [Difficulty, Difficulty, Difficulty], games: number, options: { seed?: number; samples?: number; rules?: Partial<HouseRules> } = {}): MatchResult {
  const rng = makeRng(options.seed ?? 1);
  const stats = [empty(), empty(), empty()];
  for (let g = 0; g < games; g++) {
    // Lineup slot i sits in seat (i + g) % 3.
    const slotOf = (seat: Seat) => (seat - (g % PLAYERS) + PLAYERS) % PLAYERS;
    let state: GameState = createGame(options.rules ?? {}, (options.seed ?? 1) * 1000 + g);
    let guard = 0;
    while (state.phase !== "gameOver" && guard++ < 8000) {
      if (state.phase === "handOver") {
        state = nextHand(state);
        continue;
      }
      const seat = state.turn;
      state = botAct(state, seat, lineup[slotOf(seat)], { rng, samples: options.samples });
    }
    for (const seat of SEATS) {
      const s = stats[slotOf(seat)];
      s.games++;
      if (state.winner === seat) s.wins++;
      for (const h of state.history) {
        const r = h.players[seat];
        s.hands++;
        s.points += r.points;
        s.bags += r.bags;
        if (r.nil) {
          s.nilsBid++;
          if (r.made) s.nilsMade++;
        } else {
          s.contracts++;
          if (r.made) s.bidsMade++;
          s.bidError += Math.abs(r.won - r.bid);
        }
      }
    }
  }
  return { lineup, games, stats };
}
