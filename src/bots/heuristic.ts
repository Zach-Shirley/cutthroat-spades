import { SPADES, rankOf, suitOf, type Card, type Suit } from "../engine/cards";
import { PLAYERS, beats, winningPlay, type Play, type Seat } from "../engine/game";

/**
 * The minimum a policy needs to choose a card. Live games (through PlayerView) and the Hard
 * bot's fast simulations both build one of these.
 */
export interface PlayContext {
  seat: Seat;
  hand: readonly Card[];
  legal: readonly Card[];
  trick: readonly Play[];
  /** played[c] is true once card c has been played (including the current trick). */
  played: ArrayLike<boolean>;
  bids: readonly number[];
  won: readonly number[];
  /** Tricks still to be played, counting the current one. */
  tricksLeft: number;
  /** voids[seat][suit]: that seat has shown out of the suit. */
  voids: readonly (readonly boolean[])[];
  /** Bags each player carried into this hand, when known. */
  bags?: readonly number[];
}

/** How many spare tricks an opponent may have before a player who has made their bid stops trying to set them. */
export let SET_SLACK = 1;
export function setSetSlack(v: number) {
  SET_SLACK = v;
}

// ------------------------------------------------------------------ small helpers

/** Ordering value: spades are worth more than any side card of the same rank. */
const value = (c: Card) => rankOf(c) + (suitOf(c) === SPADES ? 13 : 0);
const lowest = (cards: readonly Card[]) => cards.reduce((a, b) => (value(b) < value(a) ? b : a));
const highest = (cards: readonly Card[]) => cards.reduce((a, b) => (value(b) > value(a) ? b : a));

/** How many more tricks a player wants for their bid (0 for nil or a made bid). */
export function need(ctx: Pick<PlayContext, "bids" | "won">, s: number): number {
  return ctx.bids[s] > 0 ? Math.max(0, ctx.bids[s] - ctx.won[s]) : 0;
}

/** A nil bidder who has not yet taken a trick. */
const liveNil = (ctx: Pick<PlayContext, "bids" | "won">, s: number) => ctx.bids[s] === 0 && ctx.won[s] === 0;

const opponents = (me: Seat) => [0, 1, 2].filter((s) => s !== me) as Seat[];

/** Whether `card` is the highest card of its suit still out (every higher one played or held). */
function isTopCard(ctx: PlayContext, card: Card): boolean {
  const suit = suitOf(card);
  for (let r = rankOf(card) + 1; r < 13; r++) {
    const c = suit * 13 + r;
    if (!ctx.played[c] && !ctx.hand.includes(c)) return false;
  }
  return true;
}

/** Whether any unplayed spade is outside this hand. */
function spadesOut(ctx: PlayContext): boolean {
  for (let c = SPADES * 13; c < 52; c++) if (!ctx.played[c] && !ctx.hand.includes(c)) return true;
  return false;
}

/** Players still to act in this trick after me. */
function laterSeats(ctx: PlayContext): Seat[] {
  const out: Seat[] = [];
  for (let k = 1; k < PLAYERS - ctx.trick.length; k++) out.push(((ctx.seat + k) % PLAYERS) as Seat);
  return out;
}

/** Whether a card now winning the trick is safe from the players who still have to play. */
function holds(ctx: PlayContext, card: Card, led: Suit, after: Seat[]): boolean {
  if (after.length === 0) return true;
  const suit = suitOf(card);
  for (const s of after) {
    for (let c = 0; c < 52; c++) {
      if (ctx.played[c] || ctx.hand.includes(c)) continue;
      if (!beats(c, card, led)) continue;
      const cs = suitOf(c);
      if (cs === led && ctx.voids[s][led]) continue;
      // A spade can only beat a non-spade if the player is void in the led suit.
      if (cs === SPADES && suit !== SPADES && led !== SPADES && !ctx.voids[s][led]) {
        // They may be void without having shown it; count it as a threat only late in the hand.
        if (ctx.tricksLeft > 8) continue;
      }
      if (cs === SPADES && ctx.voids[s][SPADES]) continue;
      return false;
    }
  }
  return true;
}

// ------------------------------------------------------------------ policies

type Goal = "win" | "duck";

/** The heuristic policy. Normal plays it directly; Hard uses it for every seat in its simulations. */
export function heuristicPlay(ctx: PlayContext): Card {
  const legal = ctx.legal;
  if (legal.length === 1) return legal[0];
  const me = ctx.seat;
  if (liveNil(ctx, me)) return nilPlay(ctx);

  const opps = opponents(me);
  const oppNils = opps.filter((s) => liveNil(ctx, s));
  const myNeed = need(ctx, me);
  // Past my bid, every trick I take is a bag. It is still worth taking tricks to set an
  // opponent who needs nearly every trick left (counting what the third player still needs).
  const bagRoom = ctx.bags ? ctx.bags[me] <= 5 : true;
  const chaseSet = opps.some((s) => {
    const n = need(ctx, s);
    if (n === 0) return false;
    const other = opps.find((o) => o !== s)!;
    const spare = ctx.tricksLeft - myNeed - need(ctx, other) - n;
    return spare >= 0 && spare <= SET_SLACK + (bagRoom ? 1 : 0);
  });
  const goal: Goal = myNeed > 0 || chaseSet ? "win" : "duck";

  if (ctx.trick.length === 0) return lead(ctx, goal, oppNils);
  return follow(ctx, goal, oppNils, myNeed);
}

function lead(ctx: PlayContext, goal: Goal, oppNils: Seat[]): Card {
  const legal = ctx.legal;
  const sideCards = legal.filter((c) => suitOf(c) !== SPADES);
  const opps = opponents(ctx.seat);
  const safeTop = legal.filter((c) => {
    if (!isTopCard(ctx, c)) return false;
    if (suitOf(c) === SPADES) return true;
    // A side-suit winner is only sure if no opponent can trump it.
    return !opps.some((s) => ctx.voids[s][suitOf(c)] && !ctx.voids[s][SPADES]) || !spadesOut(ctx);
  });

  if (oppNils.length && goal !== "win") {
    // Lead low into the nil bidder, in a suit they still hold.
    const nil = oppNils[0];
    const options = legal.filter((c) => !ctx.voids[nil][suitOf(c)]);
    return lowest(options.length ? options : legal);
  }

  if (goal === "win") {
    const sideTop = safeTop.filter((c) => suitOf(c) !== SPADES);
    if (sideTop.length) return highest(sideTop);
    // Pull trumps with the top spade when the hand is spade-rich.
    const spades = legal.filter((c) => suitOf(c) === SPADES);
    if (spades.length >= 5 && safeTop.some((c) => suitOf(c) === SPADES)) return highest(safeTop.filter((c) => suitOf(c) === SPADES));
    if (oppNils.length) {
      const nil = oppNils[0];
      const options = legal.filter((c) => !ctx.voids[nil][suitOf(c)] && suitOf(c) !== SPADES);
      if (options.length) return lowest(options);
    }
    // Lead a short side suit to create a void we can trump into, else the low card of the longest.
    if (sideCards.length) {
      const holding = ctx.hand.filter((c) => suitOf(c) === SPADES).length;
      const bySuit = groupBySuit(sideCards);
      if (holding > 0) {
        const singleton = bySuit.find((g) => g.length === 1 && rankOf(g[0]) < 11);
        if (singleton) return singleton[0];
      }
      const longest = bySuit.sort((a, b) => b.length - a.length)[0];
      return lowest(longest);
    }
    return lowest(legal);
  }

  // Ducking: lead the lowest side card.
  return lowest(sideCards.length ? sideCards : legal);
}

function follow(ctx: PlayContext, goal: Goal, oppNils: Seat[], myNeed: number): Card {
  const legal = ctx.legal;
  const led = suitOf(ctx.trick[0].card);
  const best = winningPlay(ctx.trick);
  const after = laterSeats(ctx);
  const winners = legal.filter((c) => beats(c, best.card, led));
  const losers = legal.filter((c) => !beats(c, best.card, led));
  const lastToPlay = after.length === 0;

  // Set an opponent's nil: let them win tricks they are winning.
  const nilWinning = oppNils.includes(best.seat);
  if (nilWinning && myNeed < ctx.tricksLeft) {
    return losers.length ? highestBelow(losers) : lowest(legal);
  }
  if (oppNils.length && !nilWinning) {
    const nilStillToPlay = after.some((s) => oppNils.includes(s));
    if (nilStillToPlay && goal === "duck") return losers.length ? lowest(losers) : lowest(legal);
  }

  if (goal === "duck") {
    // Shed the highest card that still loses; if every card wins, win with the highest
    // (unless someone still to play can overtake a lower one).
    if (losers.length) return highestBelow(losers);
    if (!lastToPlay) return lowest(legal);
    return highest(legal);
  }

  // Goal: win the trick.
  if (!winners.length) return discard(ctx, legal);
  if (lastToPlay) return lowest(winners);
  // Take it with a card that will hold, else play low and save the winners.
  const holding = winners.filter((c) => holds(ctx, c, led, after));
  if (holding.length) return lowest(holding);
  if (ctx.trick.length === 0 || suitOf(winners[0]) === led) return discard(ctx, losers.length ? losers : legal);
  // Trumping in: use the lowest spade that wins.
  const trumps = winners.filter((c) => suitOf(c) === SPADES && led !== SPADES);
  if (trumps.length) return lowest(trumps);
  return highest(winners);
}

/** The play of a seat that bid nil and has not taken a trick. */
function nilPlay(ctx: PlayContext): Card {
  const legal = ctx.legal;
  if (ctx.trick.length === 0) {
    // Lead the lowest side card; spades only when nothing else is left.
    const side = legal.filter((c) => suitOf(c) !== SPADES);
    return lowest(side.length ? side : legal);
  }
  const led = suitOf(ctx.trick[0].card);
  const best = winningPlay(ctx.trick);
  const losers = legal.filter((c) => !beats(c, best.card, led));
  if (losers.length) return highestBelow(losers);
  // Every card wins right now.
  const after = laterSeats(ctx);
  if (after.length === 0) return highest(legal);
  return lowest(legal);
}

/** Among cards that lose, the most dangerous one to keep: the highest, side suits before spades. */
function highestBelow(losers: readonly Card[]): Card {
  const side = losers.filter((c) => suitOf(c) !== SPADES);
  return highest(side.length ? side : losers);
}

/** Throw a card that will not win: the lowest, keeping spades when possible. */
function discard(ctx: PlayContext, cards: readonly Card[]): Card {
  const side = cards.filter((c) => suitOf(c) !== SPADES);
  const pool = side.length ? side : cards;
  // Prefer emptying a short suit, to make a void for later trumping.
  const counts = [0, 0, 0, 0];
  for (const c of ctx.hand) counts[suitOf(c)]++;
  return pool.reduce((a, b) => {
    const va = rankOf(a) + counts[suitOf(a)] * 0.5;
    const vb = rankOf(b) + counts[suitOf(b)] * 0.5;
    return vb < va ? b : a;
  });
}

function groupBySuit(cards: readonly Card[]): Card[][] {
  const groups: Card[][] = [[], [], [], []];
  for (const c of cards) groups[suitOf(c)].push(c);
  return groups.filter((g) => g.length);
}
