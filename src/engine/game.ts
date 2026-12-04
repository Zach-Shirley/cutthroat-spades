import { SPADES, fullDeck, isCard, rankOf, sortHand, suitOf, type Card, type Suit } from "./cards";
import { nextRandom } from "./rng";

/** Cutthroat Spades: three players, every one for themselves. */
export type Seat = 0 | 1 | 2;
export const SEATS: readonly Seat[] = [0, 1, 2];
export const PLAYERS = 3;
/** Each player is dealt 17 cards; the 52nd card is set aside unseen. */
export const HAND_SIZE = 17;

/** Play moves clockwise: the player to a seat's left is seat + 1. */
export const leftOf = (seat: Seat): Seat => ((seat + 1) % PLAYERS) as Seat;
export const othersOf = (seat: Seat): Seat[] => SEATS.filter((s) => s !== seat);

export interface HouseRules {
  /** Score that ends the game. */
  targetScore: number;
  /** Whether nil (bidding to take no tricks) is allowed. */
  nil: boolean;
  /**
   * Blind nil (nil bid before looking, for ±200): off, only for a player 100 or more behind the leader,
   * or always. Off by default: with no partner to cover, it is a long shot.
   */
  blindNil: BlindNilRule;
}

export type BlindNilRule = "off" | "behind100" | "always";

export const DEFAULT_RULES: HouseRules = {
  targetScore: 300,
  nil: true,
  blindNil: "off"
};

export const TARGET_OPTIONS = [200, 300, 500] as const;
export const BAG_LIMIT = 10;
export const BAG_PENALTY = 100;
export const NIL_VALUE = 100;
export const BLIND_NIL_VALUE = 200;
/** In "behind100" mode a player must trail the leader by this much to bid blind nil. */
export const BLIND_NIL_DEFICIT = 100;

export function normalizeRules(input: unknown): HouseRules {
  const raw = (typeof input === "object" && input ? input : {}) as Partial<HouseRules>;
  return {
    targetScore: TARGET_OPTIONS.includes(raw.targetScore as (typeof TARGET_OPTIONS)[number])
      ? (raw.targetScore as number)
      : DEFAULT_RULES.targetScore,
    nil: raw.nil !== false,
    blindNil: raw.blindNil === "behind100" || raw.blindNil === "always" ? raw.blindNil : "off"
  };
}

export interface Play {
  seat: Seat;
  card: Card;
}

export interface CompletedTrick {
  leader: Seat;
  plays: Play[];
  winner: Seat;
}

export interface PlayerHandResult {
  seat: Seat;
  bid: number;
  won: number;
  nil: boolean;
  /** A nil bid before looking at the cards (scores ±200). */
  blind: boolean;
  /** Made the bid (for nil: took no tricks). */
  made: boolean;
  /** +10 per bid trick when made, −10 per bid trick when set; ±100 for nil. */
  bidPoints: number;
  /** Overtricks, or every trick a nil bidder took. Each is worth 1 point. */
  bags: number;
  /** −100 for each time the running bag count reached 10 this hand. */
  bagPenalty: number;
  points: number;
}

export interface HandResult {
  handNumber: number;
  dealer: Seat;
  /** The card nobody held this hand. */
  outCard: Card;
  players: PlayerHandResult[];
  totals: number[];
  bagTotals: number[];
}

export type Phase = "bidding" | "playing" | "handOver" | "gameOver";

export interface GameState {
  rules: HouseRules;
  seed: number;
  phase: Phase;
  handNumber: number;
  dealer: Seat;
  scores: number[];
  /** Bags each player carries, always 0..9 between hands. */
  bags: number[];
  hands: Card[][];
  /** The 52nd card, out of play for the hand. Hidden from everyone until the hand ends. */
  outCard: Card;
  bids: (number | null)[];
  /** Whether each seat has looked at its cards this hand. A seat that may bid blind nil starts unrevealed. */
  revealed: boolean[];
  /** Which bids were blind nils. */
  blind: boolean[];
  leader: Seat;
  turn: Seat;
  trick: Play[];
  tricks: CompletedTrick[];
  /** Tricks each seat has won this hand. */
  won: number[];
  spadesBroken: boolean;
  history: HandResult[];
  winner: Seat | null;
}

export class RuleError extends Error {}

export function createGame(rules: Partial<HouseRules> = {}, seed = 1): GameState {
  const state: GameState = {
    rules: normalizeRules({ ...DEFAULT_RULES, ...rules }),
    seed: seed >>> 0,
    phase: "bidding",
    handNumber: 0,
    dealer: 2,
    scores: [0, 0, 0],
    bags: [0, 0, 0],
    hands: [[], [], []],
    outCard: 0,
    bids: [null, null, null],
    revealed: [true, true, true],
    blind: [false, false, false],
    leader: 0,
    turn: 0,
    trick: [],
    tricks: [],
    won: [0, 0, 0],
    spadesBroken: false,
    history: [],
    winner: null
  };
  return dealHand(state, 0);
}

export function cloneState(state: GameState): GameState {
  return {
    ...state,
    scores: [...state.scores],
    bags: [...state.bags],
    hands: state.hands.map((h) => [...h]),
    bids: [...state.bids],
    revealed: [...state.revealed],
    blind: [...state.blind],
    trick: [...state.trick],
    tricks: [...state.tricks],
    won: [...state.won],
    history: [...state.history]
  };
}

function dealHand(base: GameState, handNumber: number): GameState {
  const state = cloneState(base);
  const deck = fullDeck();
  let seed = state.seed;
  for (let i = deck.length - 1; i > 0; i--) {
    const [r, next] = nextRandom(seed);
    seed = next;
    const j = Math.floor(r * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  state.seed = seed;
  state.handNumber = handNumber;
  // Seat 0 bids first in the first hand; the deal moves one seat clockwise each hand.
  state.dealer = ((PLAYERS - 1 + handNumber) % PLAYERS) as Seat;
  state.hands = SEATS.map((s) => sortHand(deck.slice(s * HAND_SIZE, (s + 1) * HAND_SIZE)));
  state.outCard = deck[PLAYERS * HAND_SIZE];
  state.bids = [null, null, null];
  state.revealed = SEATS.map((s) => !blindNilEligible(state, s));
  state.blind = [false, false, false];
  state.trick = [];
  state.tricks = [];
  state.won = [0, 0, 0];
  state.spadesBroken = false;
  state.phase = "bidding";
  state.leader = leftOf(state.dealer);
  state.turn = state.leader;
  return state;
}

/** The score condition for blind nil, ignoring whether the seat has looked at its cards. */
export function blindNilEligible(state: Pick<GameState, "rules" | "scores">, seat: Seat): boolean {
  if (!state.rules.nil || state.rules.blindNil === "off") return false;
  if (state.rules.blindNil === "always") return true;
  const leader = Math.max(...othersOf(seat).map((s) => state.scores[s]));
  return leader - state.scores[seat] >= BLIND_NIL_DEFICIT;
}

/** Whether `seat` may still choose blind nil (rules allow it, it trails enough, and it has not looked). */
export function blindNilAllowed(state: Pick<GameState, "rules" | "scores" | "revealed">, seat: Seat): boolean {
  return !state.revealed[seat] && blindNilEligible(state, seat);
}

/** Look at your cards. After this the seat can no longer bid blind nil. */
export function revealHand(base: GameState, seat: Seat): GameState {
  if (base.phase !== "bidding") throw new RuleError("Bidding is over.");
  if (base.revealed[seat]) return base;
  const state = cloneState(base);
  state.revealed[seat] = true;
  return state;
}

/** Bid 0 (nil) to 17 tricks. `blind` marks a blind nil, which must be bid before looking. */
export function placeBid(base: GameState, seat: Seat, bid: number, blind = false): GameState {
  if (base.phase !== "bidding") throw new RuleError("Bidding is over.");
  if (base.turn !== seat) throw new RuleError("It is not your turn to bid.");
  if (!Number.isInteger(bid) || bid < 0 || bid > HAND_SIZE) throw new RuleError(`Bid between 0 and ${HAND_SIZE} tricks.`);
  if (bid === 0 && !base.rules.nil) throw new RuleError("Nil bids are turned off at this table.");
  if (blind) {
    if (bid !== 0) throw new RuleError("Only nil can be bid blind.");
    if (!blindNilAllowed(base, seat)) {
      throw new RuleError(base.revealed[seat] ? "You have already looked at your cards." : "Blind nil is not allowed right now.");
    }
  }
  const state = cloneState(base);
  state.bids[seat] = bid;
  state.blind[seat] = blind;
  if (!blind) state.revealed[seat] = true;
  if (state.bids.every((b) => b !== null)) {
    state.revealed = [true, true, true];
    state.phase = "playing";
    state.leader = leftOf(state.dealer);
    state.turn = state.leader;
  } else {
    state.turn = leftOf(seat);
  }
  return state;
}

/** Cards `seat` may legally play right now (empty if it is not their turn). */
export function legalPlays(state: GameState, seat: Seat): Card[] {
  if (state.phase !== "playing" || state.turn !== seat) return [];
  return legalFromHand(state.hands[seat], state.trick.length ? suitOf(state.trick[0].card) : null, state.spadesBroken);
}

/** Pure legality used by the engine and by the bots' simulations. */
export function legalFromHand(hand: readonly Card[], ledSuit: Suit | null, spadesBroken: boolean): Card[] {
  if (hand.length === 0) return [];
  if (ledSuit === null) {
    if (spadesBroken) return [...hand];
    const others = hand.filter((c) => suitOf(c) !== SPADES);
    return others.length ? others : [...hand];
  }
  const following = hand.filter((c) => suitOf(c) === ledSuit);
  return following.length ? following : [...hand];
}

/** The highest spade wins; with no spade, the highest card of the suit led. */
export function trickWinner(plays: readonly Play[]): Seat {
  return winningPlay(plays).seat;
}

export function winningPlay(plays: readonly Play[]): Play {
  const led = suitOf(plays[0].card);
  let best = plays[0];
  for (const play of plays) {
    if (beats(play.card, best.card, led)) best = play;
  }
  return best;
}

/** Whether `a` beats `b` in a trick where `led` was led. */
export function beats(a: Card, b: Card, led: Suit): boolean {
  const sa = suitOf(a);
  const sb = suitOf(b);
  if (sa === sb) return rankOf(a) > rankOf(b);
  if (sa === SPADES) return true;
  if (sb === SPADES) return false;
  return sa === led;
}

export function playCard(base: GameState, seat: Seat, card: Card): GameState {
  if (base.phase !== "playing") throw new RuleError("Cards are not being played right now.");
  if (base.turn !== seat) throw new RuleError("It is not your turn.");
  if (!isCard(card) || !base.hands[seat].includes(card)) throw new RuleError("That card is not in your hand.");
  if (!legalPlays(base, seat).includes(card)) throw new RuleError(illegalReason(base, seat, card));

  const state = cloneState(base);
  state.hands[seat] = state.hands[seat].filter((c) => c !== card);
  state.trick.push({ seat, card });
  if (suitOf(card) === SPADES) state.spadesBroken = true;

  if (state.trick.length < PLAYERS) {
    state.turn = leftOf(seat);
    return state;
  }

  const winner = trickWinner(state.trick);
  state.tricks.push({ leader: state.leader, plays: state.trick, winner });
  state.won[winner]++;
  state.trick = [];
  state.leader = winner;
  state.turn = winner;

  if (state.tricks.length === HAND_SIZE) scoreHand(state);
  return state;
}

export function illegalReason(state: Pick<GameState, "trick" | "hands" | "spadesBroken">, seat: Seat, card: Card): string {
  if (state.trick.length === 0) {
    if (suitOf(card) === SPADES && !state.spadesBroken) return "Spades haven't been broken yet.";
  } else {
    const led = suitOf(state.trick[0].card);
    if (suitOf(card) !== led && state.hands[seat].some((c) => suitOf(c) === led)) return "You must follow suit.";
  }
  return "That card cannot be played now.";
}

/**
 * Score one player's hand.
 *
 * - Nil: +100 if they take no tricks, −100 if they take any (blind nil ±200). Every trick a nil bidder takes is a bag.
 * - Otherwise made: +10 per bid trick and +1 per overtrick (a bag). Set: −10 per bid trick.
 * - Every time a player's running bag count reaches 10 they lose 100 and the count drops by 10.
 */
export function scorePlayer(seat: Seat, bid: number, won: number, bagsBefore: number, blind = false): { result: PlayerHandResult; bagsAfter: number } {
  const nil = bid === 0;
  let made: boolean;
  let bidPoints: number;
  let bags: number;
  if (nil) {
    made = won === 0;
    const value = blind ? BLIND_NIL_VALUE : NIL_VALUE;
    bidPoints = made ? value : -value;
    bags = won;
  } else {
    made = won >= bid;
    bidPoints = made ? 10 * bid : -10 * bid;
    bags = made ? won - bid : 0;
  }
  let running = bagsBefore + bags;
  let bagPenalty = 0;
  while (running >= BAG_LIMIT) {
    running -= BAG_LIMIT;
    bagPenalty -= BAG_PENALTY;
  }
  return {
    result: { seat, bid, won, nil, blind: nil && blind, made, bidPoints, bags, bagPenalty, points: bidPoints + bags + bagPenalty },
    bagsAfter: running
  };
}

function scoreHand(state: GameState) {
  const players = SEATS.map((s) => scorePlayer(s, state.bids[s] ?? 0, state.won[s], state.bags[s], state.blind[s]));
  state.scores = SEATS.map((s) => state.scores[s] + players[s].result.points);
  state.bags = players.map((p) => p.bagsAfter);
  state.history.push({
    handNumber: state.handNumber,
    dealer: state.dealer,
    outCard: state.outCard,
    players: players.map((p) => p.result),
    totals: [...state.scores],
    bagTotals: [...state.bags]
  });
  const winner = gameWinner(state.scores, state.rules);
  if (winner !== null) {
    state.winner = winner;
    state.phase = "gameOver";
  } else {
    state.phase = "handOver";
  }
}

/**
 * The game ends when anyone reaches the target. The highest score wins; if two players
 * share the highest score, play goes on.
 */
export function gameWinner(scores: readonly number[], rules: HouseRules): Seat | null {
  if (!scores.some((s) => s >= rules.targetScore)) return null;
  const top = Math.max(...scores);
  const leaders = SEATS.filter((s) => scores[s] === top);
  return leaders.length === 1 ? leaders[0] : null;
}

/** Final places, best first (ties share the order they sit in). */
export function standings(scores: readonly number[]): Seat[] {
  return [...SEATS].sort((a, b) => scores[b] - scores[a] || a - b);
}

export function nextHand(base: GameState): GameState {
  if (base.phase !== "handOver") throw new RuleError("The hand is not over.");
  return dealHand(base, base.handNumber + 1);
}

/** Seats that owe an action, for "who is to act" displays. */
export function seatsToAct(state: GameState): Seat[] {
  if (state.phase === "bidding" || state.phase === "playing") return [state.turn];
  return [];
}

export function cardsPlayed(state: Pick<GameState, "tricks" | "trick">): Card[] {
  return [...state.tricks.flatMap((t) => t.plays.map((p) => p.card)), ...state.trick.map((p) => p.card)];
}
