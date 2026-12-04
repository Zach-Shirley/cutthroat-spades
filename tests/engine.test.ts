import { describe, expect, it } from "vitest";
import { CLUBS, DIAMONDS, HEARTS, SPADES, makeCard, sortHand, type Card } from "../src/engine/cards";
import {
  DEFAULT_RULES,
  HAND_SIZE,
  BLIND_NIL_VALUE,
  RuleError,
  blindNilAllowed,
  createGame,
  gameWinner,
  legalFromHand,
  legalPlays,
  nextHand,
  normalizeRules,
  placeBid,
  playCard,
  revealHand,
  scorePlayer,
  standings,
  trickWinner,
  type GameState
} from "../src/engine/game";
import { viewFor } from "../src/engine/view";

const C = (r: number) => makeCard(CLUBS, r - 2);
const D = (r: number) => makeCard(DIAMONDS, r - 2);
const H = (r: number) => makeCard(HEARTS, r - 2);
const S = (r: number) => makeCard(SPADES, r - 2);

/** Bid for every seat in turn order. */
function bidAll(g: GameState, bids: Record<number, number>): GameState {
  for (let k = 0; k < 3; k++) g = placeBid(g, g.turn, bids[g.turn]);
  return g;
}

function playOut(g: GameState): GameState {
  while (g.phase === "playing") g = playCard(g, g.turn, legalPlays(g, g.turn)[0]);
  return g;
}

describe("deal and bidding", () => {
  it("deals 17 cards to each of three seats and sets one card aside", () => {
    for (let seed = 1; seed < 30; seed++) {
      const g = createGame({}, seed);
      expect(g.hands.map((h) => h.length)).toEqual([17, 17, 17]);
      const all = [...g.hands.flat(), g.outCard];
      expect(new Set(all).size).toBe(52);
      expect(g.hands.flat()).not.toContain(g.outCard);
      expect(g.phase).toBe("bidding");
    }
    // The out card changes from deal to deal.
    const outs = new Set(Array.from({ length: 20 }, (_, i) => createGame({}, i + 1).outCard));
    expect(outs.size).toBeGreaterThan(10);
  });

  it("bids clockwise from the left of the dealer, and the deal rotates among three seats", () => {
    let g = createGame({}, 1);
    expect(g.dealer).toBe(2);
    expect(g.turn).toBe(0);
    expect(() => placeBid(g, 1, 3)).toThrow(RuleError);
    g = placeBid(g, 0, 5);
    expect(g.turn).toBe(1);
    g = placeBid(g, 1, 6);
    expect(g.phase).toBe("bidding");
    g = placeBid(g, 2, 4);
    expect(g.phase).toBe("playing");
    expect(g.leader).toBe(0);
    expect(g.turn).toBe(0);
    g = playOut(g);
    g = nextHand(g);
    expect(g.dealer).toBe(0);
    expect(g.turn).toBe(1);
    g = nextHand(playOut(bidAll(g, { 0: 5, 1: 5, 2: 5 })));
    expect(g.dealer).toBe(1);
    expect(g.turn).toBe(2);
    g = nextHand(playOut(bidAll(g, { 0: 5, 1: 5, 2: 5 })));
    expect(g.dealer).toBe(2);
    expect(g.turn).toBe(0);
  });

  it("accepts bids from 0 to 17 only, and nil only when nil is allowed", () => {
    const g = createGame({}, 3);
    expect(() => placeBid(g, 0, 18)).toThrow(RuleError);
    expect(() => placeBid(g, 0, -1)).toThrow(RuleError);
    expect(() => placeBid(g, 0, 2.5)).toThrow(RuleError);
    expect(placeBid(g, 0, 17).bids[0]).toBe(17);
    expect(placeBid(g, 0, 0).bids[0]).toBe(0);
    const noNil = createGame({ nil: false }, 3);
    expect(() => placeBid(noNil, 0, 0)).toThrow(/Nil/);
  });

  it("normalizes unknown rule input to the defaults", () => {
    expect(normalizeRules(null)).toEqual(DEFAULT_RULES);
    expect(normalizeRules({ targetScore: 777, nil: "yes", blindNil: "sometimes", mercy: true })).toEqual(DEFAULT_RULES);
    expect(normalizeRules({ targetScore: 500, nil: false })).toEqual({ targetScore: 500, nil: false, blindNil: "off" });
    expect(normalizeRules({ blindNil: "behind100" }).blindNil).toBe("behind100");
  });

  it("each view shows only that seat's hand, and never the out card mid-hand", () => {
    const g = createGame({}, 11);
    for (const s of [0, 1, 2] as const) {
      const v = viewFor(g, s);
      expect(v.hand).toEqual(g.hands[s]);
      expect(v.handCounts).toEqual([17, 17, 17]);
      const json = JSON.stringify(v);
      expect(json).not.toContain('"hands"');
      expect(json).not.toContain("outCard");
    }
    // Once the hand is over, the summary names the out card.
    const done = playOut(bidAll(g, { 0: 5, 1: 5, 2: 5 }));
    expect(viewFor(done, 0).history[0].outCard).toBe(g.outCard);
  });
});

describe("trick play", () => {
  it("does not let spades be led until broken, unless the hand is all spades", () => {
    expect(legalFromHand([S(14), H(2)], null, false)).toEqual([H(2)]);
    expect(legalFromHand([S(14), S(3)], null, false)).toEqual([S(14), S(3)]);
    expect(legalFromHand([S(14), H(2)], null, true)).toEqual([S(14), H(2)]);
  });

  it("requires following suit, and allows anything when void", () => {
    expect(legalFromHand([H(9), H(3), S(2), C(5)], HEARTS, false)).toEqual([H(9), H(3)]);
    expect(legalFromHand([S(2), C(5)], HEARTS, false)).toEqual([S(2), C(5)]);
  });

  it("three cards to a trick: the highest spade wins, else the highest of the suit led", () => {
    expect(trickWinner([{ seat: 0, card: H(9) }, { seat: 1, card: H(14) }, { seat: 2, card: C(14) }])).toBe(1);
    expect(trickWinner([{ seat: 1, card: H(9) }, { seat: 2, card: S(2) }, { seat: 0, card: H(14) }])).toBe(2);
    expect(trickWinner([{ seat: 2, card: D(5) }, { seat: 0, card: S(3) }, { seat: 1, card: S(12) }])).toBe(1);
  });

  it("plays 17 tricks of three cards, winner leads, then scores", () => {
    let g = bidAll(createGame({}, 5), { 0: 5, 1: 6, 2: 4 });
    let tricks = 0;
    while (g.phase === "playing") {
      const before = g.tricks.length;
      g = playCard(g, g.turn, legalPlays(g, g.turn)[0]);
      if (g.tricks.length > before) {
        tricks++;
        const t = g.tricks[g.tricks.length - 1];
        expect(t.plays.length).toBe(3);
        if (g.phase === "playing") expect(g.turn).toBe(t.winner);
      }
    }
    expect(tricks).toBe(HAND_SIZE);
    expect(g.history[0].players.reduce((s, p) => s + p.won, 0)).toBe(17);
  });

  it("explains illegal plays", () => {
    const g = bidAll(createGame({}, 8), { 0: 5, 1: 5, 2: 5 });
    const spade = g.hands[0].find((c) => c >= 39);
    const side = g.hands[0].some((c) => c < 39);
    if (spade !== undefined && side) expect(() => playCard(g, 0, spade)).toThrow(/broken/);
    expect(() => playCard(g, 1, g.hands[1][0])).toThrow(/turn/);
  });
});

describe("scoring", () => {
  it("made bid: 10 per bid trick, 1 per overtrick (a bag)", () => {
    const { result, bagsAfter } = scorePlayer(0, 6, 8, 0);
    expect(result).toMatchObject({ made: true, bidPoints: 60, bags: 2, bagPenalty: 0, points: 62 });
    expect(bagsAfter).toBe(2);
  });

  it("exact bid scores no bags", () => {
    expect(scorePlayer(1, 5, 5, 3).result).toMatchObject({ made: true, points: 50, bags: 0 });
  });

  it("set bid: −10 per bid trick and no bags", () => {
    const { result, bagsAfter } = scorePlayer(2, 7, 6, 4);
    expect(result).toMatchObject({ made: false, bidPoints: -70, bags: 0, points: -70 });
    expect(bagsAfter).toBe(4);
  });

  it("reaching 10 bags costs 100 and the count wraps (also landing exactly on 10)", () => {
    expect(scorePlayer(0, 4, 7, 8)).toMatchObject({ result: { bags: 3, bagPenalty: -100, points: 40 + 3 - 100 }, bagsAfter: 1 });
    expect(scorePlayer(0, 4, 6, 8)).toMatchObject({ result: { bagPenalty: -100 }, bagsAfter: 0 });
    expect(scorePlayer(0, 4, 5, 8)).toMatchObject({ result: { bagPenalty: 0 }, bagsAfter: 9 });
  });

  it("can take two bag penalties in one hand", () => {
    expect(scorePlayer(0, 1, 17, 5)).toMatchObject({ result: { bags: 16, bagPenalty: -200, points: 10 + 16 - 200 }, bagsAfter: 1 });
  });

  it("nil made is +100; nil broken is −100 and each trick taken is a bag", () => {
    expect(scorePlayer(0, 0, 0, 2)).toMatchObject({ result: { nil: true, made: true, points: 100, bags: 0 }, bagsAfter: 2 });
    expect(scorePlayer(0, 0, 3, 8)).toMatchObject({ result: { nil: true, made: false, bidPoints: -100, bags: 3, bagPenalty: -100, points: -197 }, bagsAfter: 1 });
  });

  it("a full hand updates every player's score, bags and history consistently", () => {
    let g = bidAll(createGame({}, 21), { 0: 5, 1: 0, 2: 6 });
    g = playOut(g);
    expect(g.phase).toBe("handOver");
    const h = g.history[0];
    expect(h.players.map((p) => p.bid)).toEqual([5, 0, 6]);
    for (const p of h.players) {
      const again = scorePlayer(p.seat, p.bid, p.won, 0);
      expect(again.result).toEqual(p);
      expect(g.scores[p.seat]).toBe(p.points);
      expect(g.bags[p.seat]).toBe(again.bagsAfter);
    }
    expect(h.totals).toEqual(g.scores);
    expect(h.bagTotals).toEqual(g.bags);
  });
});

describe("game end", () => {
  const rules = { ...DEFAULT_RULES, targetScore: 300 };

  it("ends when anyone reaches the target; the highest score wins", () => {
    expect(gameWinner([299, 120, 250], rules)).toBeNull();
    expect(gameWinner([300, 120, 250], rules)).toBe(0);
    // Reaching the target is not enough when someone else ends higher.
    expect(gameWinner([310, 330, 100], rules)).toBe(1);
  });

  it("a tie for the top plays on, whatever the third player has", () => {
    expect(gameWinner([320, 320, 100], rules)).toBeNull();
    expect(gameWinner([320, 320, 330], rules)).toBe(2);
  });

  it("standings order the players best first", () => {
    expect(standings([120, 340, 200])).toEqual([1, 2, 0]);
    expect(standings([100, 100, 50])).toEqual([0, 1, 2]);
  });

  it("the game reaches gameOver and refuses further play", () => {
    // Seat 0 starts the hand far past the target, so whatever happens this hand ends the game.
    let g: GameState = { ...createGame({ targetScore: 200 }, 4), scores: [400, 0, 0] };
    g = playOut(bidAll(g, { 0: 1, 1: 1, 2: 1 }));
    expect(g.phase).toBe("gameOver");
    expect(g.winner).not.toBeNull();
    expect(g.scores[g.winner!]).toBe(Math.max(...g.scores));
    expect(() => nextHand(g)).toThrow(RuleError);
    expect(() => placeBid(g, 0, 3)).toThrow(RuleError);
  });

  it("a hand dealt from a rigged state keeps sorted hands", () => {
    const g = createGame({}, 2);
    for (const h of g.hands) expect(h).toEqual(sortHand(h as Card[]));
  });
});

describe("blind nil", () => {
  /** A fresh hand after setting the scores, so the deal decides who starts face down. */
  function dealWithScores(rules: Parameters<typeof createGame>[0], scores: number[]): GameState {
    let g = playOut(bidAll(createGame(rules, 5), { 0: 4, 1: 4, 2: 4 }));
    g = { ...g, scores, phase: "handOver", winner: null };
    return nextHand(g);
  }

  it("is off by default, so every hand starts face up", () => {
    const g = dealWithScores({}, [0, 150, 0]);
    expect(g.revealed).toEqual([true, true, true]);
    expect(() => placeBid(g, g.turn, 0, true)).toThrow(RuleError);
  });

  it("in 'behind100' mode, only players 100+ behind the leader start face down", () => {
    const g = dealWithScores({ blindNil: "behind100" }, [20, 150, 60]);
    expect(g.revealed).toEqual([false, true, true]);
    expect(blindNilAllowed(g, 0)).toBe(true);
    expect(blindNilAllowed(g, 2)).toBe(false);
    expect(viewFor(g, 0).hand).toEqual([]);
    expect(viewFor(g, 0).canBlindNil).toBe(true);
    expect(viewFor(g, 2).canBlindNil).toBe(false);
    expect(viewFor(g, 1).hand).toHaveLength(HAND_SIZE);
  });

  it("'always' lets anyone go blind until they look, and needs nil allowed", () => {
    const g = dealWithScores({ blindNil: "always" }, [0, 0, 0]);
    expect(g.revealed).toEqual([false, false, false]);
    const looked = revealHand(g, g.turn);
    expect(blindNilAllowed(looked, g.turn)).toBe(false);
    expect(() => placeBid(looked, g.turn, 0, true)).toThrow(RuleError);
    expect(() => placeBid(g, g.turn, 3, true)).toThrow(RuleError);
    const noNil = dealWithScores({ blindNil: "always", nil: false }, [0, 0, 0]);
    expect(noNil.revealed).toEqual([true, true, true]);
  });

  it("scores ±200 and reveals every hand once bidding ends", () => {
    let g = dealWithScores({ blindNil: "always" }, [0, 0, 0]);
    const blindSeat = g.turn;
    g = placeBid(g, blindSeat, 0, true);
    expect(g.blind[blindSeat]).toBe(true);
    expect(g.revealed[blindSeat]).toBe(false);
    while (g.phase === "bidding") g = placeBid(g, g.turn, 5);
    expect(g.revealed).toEqual([true, true, true]);
    expect(viewFor(g, blindSeat).hand).toHaveLength(HAND_SIZE);
    expect(scorePlayer(0, 0, 0, 0, true).result).toMatchObject({ blind: true, made: true, bidPoints: BLIND_NIL_VALUE });
    expect(scorePlayer(0, 0, 2, 0, true).result).toMatchObject({ blind: true, made: false, bidPoints: -BLIND_NIL_VALUE, bags: 2 });
    expect(scorePlayer(0, 4, 4, 0, true).result.blind).toBe(false);
    g = playOut(g);
    const r = g.history[g.history.length - 1].players[blindSeat];
    expect(r.blind).toBe(true);
    expect(Math.abs(r.bidPoints)).toBe(BLIND_NIL_VALUE);
  });
});
