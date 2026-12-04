import { SPADES, rankOf, suitOf, type Card } from "../engine/cards";
import {
  HAND_SIZE,
  PLAYERS,
  beats,
  legalFromHand,
  othersOf,
  placeBid,
  playCard,
  revealHand,
  scorePlayer,
  type GameState,
  type Play,
  type Seat
} from "../engine/game";
import type { Rng } from "../engine/rng";
import { viewFor, type PlayerView } from "../engine/view";
import { heuristicPlay, type PlayContext } from "./heuristic";

export type Difficulty = "easy" | "normal" | "hard";
export const DIFFICULTIES: readonly Difficulty[] = ["easy", "normal", "hard"];

/** Hard's two refinements, switchable so simulations can measure each one. */
export const HARD_TUNING = { simulatedBids: true, bidInformedDeals: true };

export interface BotOptions {
  rng?: Rng;
  /** Hard only: number of sampled deals per decision. */
  samples?: number;
}

/** Index of the "out" pile in sampled deals: the one card nobody holds. */
const OUT = PLAYERS;

// ---------------------------------------------------------------- knowledge

function knownVoids(tricks: readonly Play[][]): boolean[][] {
  const voids = [0, 1, 2].map(() => [false, false, false, false]);
  for (const plays of tricks) {
    if (!plays.length) continue;
    const led = suitOf(plays[0].card);
    for (const p of plays) if (suitOf(p.card) !== led) voids[p.seat][led] = true;
  }
  return voids;
}

export function contextFromView(view: PlayerView): PlayContext {
  const played = new Array<boolean>(52).fill(false);
  for (const t of view.tricks) for (const p of t.plays) played[p.card] = true;
  for (const p of view.trick) played[p.card] = true;
  return {
    seat: view.seat,
    hand: view.hand,
    legal: view.legal,
    trick: view.trick,
    played,
    bids: view.bids.map((b) => b ?? 0),
    won: view.won,
    tricksLeft: HAND_SIZE - view.tricks.length,
    bags: view.bags,
    voids: knownVoids([...view.tricks.map((t) => t.plays), view.trick])
  };
}

// ---------------------------------------------------------------- bidding

/**
 * Expected tricks for a 17-card hand against two opponents, by honours, spade length and
 * ruffing chances. With only two players to beat, kings and queens are worth more than in
 * four-handed Spades, and the average hand takes 17 / 3 ≈ 5.7 tricks.
 */
/** Hand-written trick count: honours, spade length and ruffing chances. The input to the fitted model below. */
export function rawTricks(hand: readonly Card[]): number {
  const bySuit: number[][] = [[], [], [], []];
  for (const c of hand) bySuit[suitOf(c)].push(rankOf(c));
  for (const s of bySuit) s.sort((a, b) => b - a);
  let tricks = 0;

  for (let suit = 0; suit < 3; suit++) {
    const ranks = bySuit[suit];
    const n = ranks.length;
    const has = (r: number) => ranks.includes(r);
    if (has(12)) tricks += n >= 8 ? 0.75 : 1; // ace (a very long suit gets trumped)
    if (has(11)) tricks += n === 1 ? 0.25 : has(12) ? (n >= 7 ? 0.6 : 0.9) : n >= 7 ? 0.5 : 0.75;
    if (has(10) && n >= 3) tricks += has(12) && has(11) ? 0.7 : has(12) || has(11) ? 0.45 : n <= 6 ? 0.3 : 0.15;
    if (has(9) && n >= 4 && n <= 6 && (has(12) || has(11))) tricks += 0.2;
  }

  const spades = bySuit[SPADES];
  const ns = spades.length;
  let spadeTricks = 0;
  let usedForHonours = 0;
  const honour = (rank: number, minLength: number, worth: number) => {
    if (spades.includes(rank) && ns >= minLength) {
      spadeTricks += worth;
      usedForHonours++;
    }
  };
  honour(12, 1, 1);
  honour(11, 2, 0.95);
  honour(10, 3, 0.85);
  honour(9, 4, 0.6);
  honour(8, 5, 0.4);
  // Long spades win tricks once the others have run out (the average hand holds four or five).
  if (ns > 5) spadeTricks += (ns - 5) * 0.9;
  tricks += spadeTricks;

  // Short side suits let spareable spades trump.
  let spare = Math.max(0, ns - usedForHonours - Math.max(0, ns - 5));
  for (let suit = 0; suit < 3 && spare > 0; suit++) {
    const n = bySuit[suit].length;
    if (n === 0) {
      const use = Math.min(spare, 3);
      tricks += use * 0.75;
      spare -= use;
    } else if (n === 1) {
      const use = Math.min(spare, 2);
      tricks += 0.5 + (use - 1) * 0.4;
      spare -= use;
    } else if (n === 2 && spare >= 2) {
      tricks += 0.3;
      spare--;
    }
  }
  return tricks;
}

/** Shape features of a hand, for the fitted trick model. */
export function handFeatures(hand: readonly Card[]): number[] {
  const bySuit: number[][] = [[], [], [], []];
  for (const c of hand) bySuit[suitOf(c)].push(rankOf(c));
  let aces = 0;
  let kings = 0;
  let queens = 0;
  let voids = 0;
  let singletons = 0;
  let longest = 0;
  for (let suit = 0; suit < 3; suit++) {
    const r = bySuit[suit];
    if (r.includes(12)) aces++;
    if (r.includes(11)) kings++;
    if (r.includes(10)) queens++;
    if (r.length === 0) voids++;
    if (r.length === 1) singletons++;
    longest = Math.max(longest, r.length);
  }
  const spades = bySuit[SPADES];
  const topSpades = spades.filter((r) => r >= 10).length;
  return [rawTricks(hand), spades.length, topSpades, aces, kings, queens, voids, singletons, longest, 1];
}

/**
 * Weights for handFeatures, fitted by least squares to the tricks Normal bots actually take
 * (`npx tsx scripts/calibrate.ts`). null falls back to the hand-written count plus 1.95, the
 * earlier one-number calibration.
 */
export let BID_WEIGHTS: number[] | null = [0.513, 0.611, 0.157, 0.466, 0.461, 0.325, -0.459, -0.118, 0.181, -1.231];
export function setBidWeights(w: number[] | null) {
  BID_WEIGHTS = w;
}

/** Expected tricks for a 17-card hand (the average hand takes 17 / 3 ≈ 5.7). */
export function estimateTricks(hand: readonly Card[]): number {
  if (!BID_WEIGHTS) return rawTricks(hand) + 1.95;
  const f = handFeatures(hand);
  let sum = 0;
  for (let i = 0; i < f.length; i++) sum += f[i] * BID_WEIGHTS[i];
  return sum;
}

/**
 * How safely a hand could bid nil: lower is safer. Infinity means never. With 17 cards to get rid
 * of and nobody to cover for you, nil needs a genuinely low hand.
 */
export function nilRisk(hand: readonly Card[]): number {
  const bySuit: number[][] = [[], [], [], []];
  for (const c of hand) bySuit[suitOf(c)].push(rankOf(c));
  for (const s of bySuit) s.sort((a, b) => a - b);
  const spades = bySuit[SPADES];
  if (spades.length > 4 || spades.some((r) => r >= 9)) return Infinity;
  let risk = spades.reduce((sum, r) => sum + (r >= 7 ? 1 : r >= 4 ? 0.4 : 0.1), 0);
  for (let suit = 0; suit < 3; suit++) {
    const ranks = bySuit[suit];
    if (!ranks.length) continue;
    if (ranks.includes(12)) risk += ranks.length >= 5 ? 1.2 : 2;
    // A high card is covered when enough low cards sit under it.
    const low = ranks.filter((r) => r <= 4).length;
    for (const r of ranks) {
      if (r >= 8 && r < 12) risk += Math.max(0, (r - 6) * 0.25 - low * 0.3);
    }
    if (ranks[0] >= 5) risk += 0.5; // lowest card is not low
  }
  return risk;
}

/** Normal and Hard: look at the hand, the bids so far and the bag count, then bid. */
export let BID_SHADE = -0.8;
export function setBidShade(v: number) {
  BID_SHADE = v;
}

export function strategicBid(view: PlayerView): number {
  const hand = view.hand;
  const est = estimateTricks(hand);

  if (view.rules.nil) {
    const risk = nilRisk(hand);
    if (risk <= 1.0 && est < 3.4) return 0;
  }

  let bid = Math.round(est + BID_SHADE);
  // Bags matter: a player close to 10 bags shades up, never down.
  if (view.bags[view.seat] >= 7 && est - bid > 0.3) bid += 1;
  bid = Math.max(1, Math.min(HAND_SIZE, bid));
  // When the bids already made leave too few tricks, someone will be set: shade down a little.
  const others = view.bids.reduce<number>((sum, b, s) => (s === view.seat || b === null ? sum : sum + b), 0);
  if (others + bid > HAND_SIZE) bid = Math.max(1, Math.min(bid, Math.round(bid - (others + bid - HAND_SIZE) / 2)));
  return bid;
}

export function botBid(view: PlayerView, difficulty: Difficulty, options: BotOptions = {}): number {
  const rng = options.rng ?? Math.random;
  if (difficulty === "easy") {
    const est = estimateTricks(view.hand) + (rng() - 0.5) * 2.6;
    return Math.max(1, Math.min(HAND_SIZE, Math.round(est)));
  }
  if (difficulty === "hard" && HARD_TUNING.simulatedBids) return monteCarloBid(view, rng, Math.max(16, Math.round((options.samples ?? 48) / 2)));
  return strategicBid(view);
}

/**
 * Hard bidding: try the formula's bid and its neighbours (and nil, when the hand is close to one)
 * on sampled deals. The seats still to bid answer with the formula, then everyone plays the hand
 * out with the heuristic, and the bid with the best average result wins.
 */
export function monteCarloBid(view: PlayerView, rng: Rng, samples: number): number {
  const base = strategicBid(view);
  const est = Math.round(estimateTricks(view.hand));
  const candidates = new Set<number>();
  for (const b of [base - 1, base, base + 1, est]) if (b >= 1 && b <= HAND_SIZE) candidates.add(b);
  if (view.rules.nil && (base === 0 || nilRisk(view.hand) < 2.4)) candidates.add(0);
  if (base === 0) candidates.add(0);
  if (candidates.size <= 1) return base;

  const order = [1, 2, 3].map((k) => ((view.dealer + k) % PLAYERS) as Seat);
  const later = order.slice(order.indexOf(view.seat) + 1);
  const leader = order[0];
  const totals = new Map<number, number>();
  for (const c of candidates) totals.set(c, 0);
  const noVoids = [0, 1, 2].map(() => [false, false, false, false]);

  for (let i = 0; i < samples; i++) {
    const hands = sampleDeal(view, rng, noVoids, new Set());
    for (const mine of candidates) {
      const bids = view.bids.map((b) => b ?? 0);
      bids[view.seat] = mine;
      const asked = [...view.bids];
      asked[view.seat] = mine;
      for (const s of later) {
        const b = strategicBid({ ...view, seat: s, hand: hands[s], bids: asked, revealed: true });
        bids[s] = b;
        asked[s] = b;
      }
      const sim: SimState = {
        hands: hands.slice(0, PLAYERS).map((h) => [...h]),
        trick: [],
        tricksDone: 0,
        spadesBroken: false,
        played: new Array<boolean>(52).fill(false),
        won: [0, 0, 0],
        voids: noVoids.map((v) => [...v]),
        turn: leader
      };
      while (sim.tricksDone < HAND_SIZE) simPlay(sim, heuristicPlay(simContext(sim, bids)));
      totals.set(mine, totals.get(mine)! + simUtility(view, sim.won, bids));
    }
  }
  // Ties (and near-ties) go to the formula's bid.
  let best = base;
  let bestValue = totals.get(base) ?? -Infinity;
  for (const [c, v] of totals) {
    if (v > bestValue + samples * 2) {
      best = c;
      bestValue = v;
    }
  }
  return best;
}

// ---------------------------------------------------------------- playing

function easyPlay(view: PlayerView, rng: Rng): Card {
  const legal = view.legal;
  if (legal.length === 1) return legal[0];
  if (rng() < 0.25) return legal[Math.floor(rng() * legal.length)];
  const byRank = [...legal].sort((a, b) => rankOf(a) - rankOf(b));
  if (view.trick.length === 0) return byRank[byRank.length - 1];
  const led = suitOf(view.trick[0].card);
  let best = view.trick[0];
  for (const p of view.trick) if (beats(p.card, best.card, led)) best = p;
  const winners = byRank.filter((c) => beats(c, best.card, led));
  // Take the trick when it can, else throw the lowest card.
  return winners.length && rng() < 0.7 ? winners[0] : byRank[0];
}

export function botPlay(view: PlayerView, difficulty: Difficulty, options: BotOptions = {}): Card {
  const rng = options.rng ?? Math.random;
  if (view.legal.length === 0) throw new Error("No legal play.");
  if (difficulty === "easy") return easyPlay(view, rng);
  if (difficulty === "normal" || view.legal.length === 1) return heuristicPlay(contextFromView(view));
  return monteCarloPlay(view, rng, options.samples ?? 48);
}

// ---------------------------------------------------------------- Hard: Monte Carlo

/**
 * Deal the unseen cards consistently with the voids each player has shown. Index 3 of the result
 * is the out pile: the one card nobody holds.
 */
export function sampleDeal(view: PlayerView, rng: Rng, voids: boolean[][], played: Set<Card>): Card[][] {
  const mine = new Set(view.hand);
  const unknown: Card[] = [];
  for (let c = 0; c < 52; c++) if (!played.has(c) && !mine.has(c)) unknown.push(c);
  const piles = [0, 1, 2, OUT];
  const canTake = (s: number, card: Card, ignoreVoids: boolean) => s !== view.seat && (s === OUT || ignoreVoids || !voids[s][suitOf(card)]);

  for (let attempt = 0; attempt < 30; attempt++) {
    const hands: Card[][] = [[], [], [], []];
    const capacity = [...view.handCounts.map((n, s) => (s === view.seat ? 0 : n)), 1];
    hands[view.seat] = [...view.hand];
    const ignoreVoids = attempt >= 25;
    const order = unknown
      .map((card) => ({ card, key: rng(), eligible: piles.filter((s) => canTake(s, card, ignoreVoids)).length }))
      .sort((a, b) => a.eligible - b.eligible || a.key - b.key);
    let ok = true;
    for (const { card } of order) {
      const options: number[] = [];
      for (const s of piles) {
        if (capacity[s] > 0 && canTake(s, card, ignoreVoids)) {
          for (let k = 0; k < capacity[s]; k++) options.push(s);
        }
      }
      if (!options.length) {
        ok = false;
        break;
      }
      const s = options[Math.floor(rng() * options.length)];
      hands[s].push(card);
      capacity[s]--;
    }
    if (ok) return hands.map((h) => h.sort((a, b) => a - b));
  }
  throw new Error("Could not sample a deal.");
}

/**
 * Sample deals, then keep the ones that fit the bids: a seat that bid 7 probably holds about seven
 * tricks, and a nil bidder probably holds a nil-shaped hand. Draws three times as many deals as
 * needed and resamples them by that likelihood, so the bids shape what the bot expects to see.
 */
export function informedDeals(view: PlayerView, rng: Rng, voids: boolean[][], played: Set<Card>, samples: number): Card[][][] {
  const playedBy: Card[][] = [[], [], []];
  for (const t of view.tricks) for (const p of t.plays) playedBy[p.seat].push(p.card);
  for (const p of view.trick) playedBy[p.seat].push(p.card);
  const pool: { hands: Card[][]; w: number }[] = [];
  let total = 0;
  for (let i = 0; i < samples * 3; i++) {
    const hands = sampleDeal(view, rng, voids, played);
    let w = 1;
    for (let s = 0; s < PLAYERS; s++) {
      const bid = view.bids[s];
      if (s === view.seat || bid === null) continue;
      const full = [...hands[s], ...playedBy[s]];
      if (bid === 0) {
        // A blind nil says nothing about the hand.
        if (!view.blind[s]) w *= nilLikelihood(full);
      } else {
        const d = estimateTricks(full) - bid;
        w *= Math.exp(-(d * d) / (2 * 2 * 2));
      }
    }
    pool.push({ hands, w });
    total += w;
  }
  // Systematic resampling.
  const out: Card[][][] = [];
  const step = total / samples;
  let u = rng() * step;
  let acc = 0;
  let k = 0;
  for (const p of pool) {
    acc += p.w;
    while (k < samples && u < acc) {
      out.push(p.hands);
      u += step;
      k++;
    }
  }
  while (out.length < samples) out.push(pool[out.length % pool.length].hands);
  return out;
}

/** How plausible it is that a player who bid nil holds this hand: few spades and no high ones. */
function nilLikelihood(hand: readonly Card[]): number {
  const risk = nilRisk(hand);
  if (risk !== Infinity) return Math.exp(-risk / 2);
  const spades = hand.filter((c) => suitOf(c) === SPADES);
  const high = spades.filter((c) => rankOf(c) >= 9).length;
  return 0.25 * Math.exp(-1.2 * high - 0.4 * Math.max(0, spades.length - 4));
}

interface SimState {
  hands: Card[][];
  trick: Play[];
  tricksDone: number;
  spadesBroken: boolean;
  played: boolean[];
  won: number[];
  voids: boolean[][];
  turn: Seat;
}

function simPlay(sim: SimState, card: Card) {
  const seat = sim.turn;
  const hand = sim.hands[seat];
  hand.splice(hand.indexOf(card), 1);
  if (sim.trick.length && suitOf(card) !== suitOf(sim.trick[0].card)) sim.voids[seat][suitOf(sim.trick[0].card)] = true;
  sim.trick.push({ seat, card });
  sim.played[card] = true;
  if (suitOf(card) === SPADES) sim.spadesBroken = true;
  if (sim.trick.length < PLAYERS) {
    sim.turn = ((seat + 1) % PLAYERS) as Seat;
    return;
  }
  const led = suitOf(sim.trick[0].card);
  let best = sim.trick[0];
  for (const p of sim.trick) if (beats(p.card, best.card, led)) best = p;
  sim.won[best.seat]++;
  sim.trick = [];
  sim.tricksDone++;
  sim.turn = best.seat;
}

function simContext(sim: SimState, bids: number[]): PlayContext {
  const seat = sim.turn;
  const hand = sim.hands[seat];
  return {
    seat,
    hand,
    legal: legalFromHand(hand, sim.trick.length ? suitOf(sim.trick[0].card) : null, sim.spadesBroken),
    trick: sim.trick,
    played: sim.played,
    bids,
    won: sim.won,
    tricksLeft: HAND_SIZE - sim.tricksDone,
    voids: sim.voids
  };
}

function cloneSim(sim: SimState): SimState {
  return {
    hands: sim.hands.map((h) => [...h]),
    trick: [...sim.trick],
    tricksDone: sim.tricksDone,
    spadesBroken: sim.spadesBroken,
    played: [...sim.played],
    won: [...sim.won],
    voids: sim.voids.map((v) => [...v]),
    turn: sim.turn
  };
}

/**
 * What a hand is worth to me: my score minus the average of the other two, with bags and the bag
 * penalty counted exactly. Against the leader it weighs a little more, since only one player wins.
 */
function simUtility(view: PlayerView, won: number[], bids: number[]): number {
  const pts = [0, 1, 2].map((s) => scorePlayer(s as Seat, bids[s], won[s], view.bags[s], view.blind[s]).result.points);
  const me = view.seat;
  const others = [0, 1, 2].filter((s) => s !== me);
  const leader = others.reduce((a, b) => (view.scores[b] > view.scores[a] ? b : a));
  const other = others.find((s) => s !== leader)!;
  return pts[me] - 0.6 * pts[leader] - 0.4 * pts[other];
}

export function monteCarloPlay(view: PlayerView, rng: Rng, samples: number): Card {
  const legal = view.legal;
  if (legal.length === 1) return legal[0];
  const ctx = contextFromView(view);
  const bids = ctx.bids as number[];
  const played = new Set<Card>();
  for (let c = 0; c < 52; c++) if (ctx.played[c]) played.add(c);
  const voids = ctx.voids as boolean[][];
  const totals = new Map<Card, number>();
  for (const c of legal) totals.set(c, 0);

  const deals = HARD_TUNING.bidInformedDeals ? informedDeals(view, rng, voids, played, samples) : Array.from({ length: samples }, () => sampleDeal(view, rng, voids, played));
  for (const dealt of deals) {
    const base: SimState = {
      hands: dealt.slice(0, PLAYERS),
      trick: [...view.trick],
      tricksDone: view.tricks.length,
      spadesBroken: view.spadesBroken,
      played: [...(ctx.played as boolean[])],
      won: [...view.won],
      voids: voids.map((v) => [...v]),
      turn: view.turn
    };
    for (const card of legal) {
      const sim = cloneSim(base);
      simPlay(sim, card);
      while (sim.tricksDone < HAND_SIZE) simPlay(sim, heuristicPlay(simContext(sim, bids)));
      totals.set(card, totals.get(card)! + simUtility(view, sim.won, bids));
    }
  }

  // Ties go to the heuristic's choice, so equal-valued lines are played the natural way.
  const preferred = heuristicPlay(ctx);
  let best = preferred;
  let bestValue = totals.get(preferred)!;
  for (const card of legal) {
    const v = totals.get(card)!;
    if (v > bestValue + 1e-9) {
      bestValue = v;
      best = card;
    }
  }
  return best;
}

// ---------------------------------------------------------------- driver

/** Perform whatever action `seat` owes in `state` (bid or play). */
/**
 * Whether a bot that has not looked should gamble on blind nil. With no partner to cover, 17 unseen
 * cards almost never take zero tricks, so it is a last resort: far behind with the leader about to win.
 */
export function wantsBlindNil(view: PlayerView): boolean {
  if (!view.canBlindNil) return false;
  const leader = Math.max(...othersOf(view.seat).map((s) => view.scores[s]));
  return leader - view.scores[view.seat] >= 250 && leader >= view.rules.targetScore - 60;
}

export function botAct(state: GameState, seat: Seat, difficulty: Difficulty, options: BotOptions = {}): GameState {
  if (state.phase === "bidding" && state.turn === seat) {
    const view = viewFor(state, seat);
    if (!view.revealed) {
      if (difficulty !== "easy" && wantsBlindNil(view)) return placeBid(state, seat, 0, true);
      state = revealHand(state, seat);
    }
    return placeBid(state, seat, botBid(viewFor(state, seat), difficulty, options));
  }
  if (state.phase === "playing" && state.turn === seat) return playCard(state, seat, botPlay(viewFor(state, seat), difficulty, options));
  return state;
}
