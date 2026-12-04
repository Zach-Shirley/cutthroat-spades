import { describe, expect, it } from "vitest";
import { CLUBS, DIAMONDS, HEARTS, SPADES, makeCard, sortHand, type Card } from "../src/engine/cards";
import { HAND_SIZE, createGame, nextHand, placeBid, playCard, type GameState } from "../src/engine/game";
import { makeRng } from "../src/engine/rng";
import { viewFor } from "../src/engine/view";
import { DIFFICULTIES, botAct, botBid, botPlay, contextFromView, estimateTricks, informedDeals, monteCarloBid, nilRisk, sampleDeal, strategicBid } from "../src/bots/bots";
import { heuristicPlay, type PlayContext } from "../src/bots/heuristic";
import { simulate } from "../src/bots/simulate";

const C = (r: number) => makeCard(CLUBS, r - 2);
const D = (r: number) => makeCard(DIAMONDS, r - 2);
const H = (r: number) => makeCard(HEARTS, r - 2);
const S = (r: number) => makeCard(SPADES, r - 2);

/** A game in the play phase with rigged hands and bids, seat 0 to lead. */
function rigged(fixed: Card[][], bids: number[]): GameState {
  const used = new Set(fixed.flat());
  const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c));
  const hands = fixed.map((h) => {
    const out = [...h];
    while (out.length < HAND_SIZE) out.push(rest.shift()!);
    return sortHand(out);
  });
  let g = createGame({}, 3);
  g = { ...g, hands, outCard: rest.shift()! };
  for (let k = 0; k < 3; k++) g = placeBid(g, g.turn, bids[g.turn]);
  return g;
}

const noVoids = () => [0, 1, 2].map(() => [false, false, false, false]);

describe("bots", () => {
  it("every difficulty only makes legal moves through full games", () => {
    for (const d of DIFFICULTIES) {
      const rng = makeRng(5);
      let g: GameState = createGame({ targetScore: 200, blindNil: "always" }, 17);
      let guard = 0;
      while (g.phase !== "gameOver" && guard++ < 5000) {
        if (g.phase === "handOver") {
          g = nextHand(g);
          continue;
        }
        // botAct goes through placeBid / playCard, which throw on anything illegal.
        g = botAct(g, g.turn, d, { rng, samples: 6 });
      }
      expect(g.phase).toBe("gameOver");
    }
  }, 60_000);

  it("bids a whole number between 0 and 17", () => {
    for (let seed = 1; seed < 30; seed++) {
      const g = createGame({}, seed);
      for (const d of DIFFICULTIES) {
        const b = botBid(viewFor(g, 0), d, { rng: makeRng(seed), samples: 8 });
        expect(Number.isInteger(b)).toBe(true);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(17);
      }
    }
  });

  it("counts tricks sensibly for 17-card hands", () => {
    const monster = [S(14), S(13), S(12), S(11), S(10), S(9), S(8), H(14), H(13), D(14), D(13), C(14), C(13), C(12), H(2), D(2), C(2)];
    expect(estimateTricks(monster)).toBeGreaterThan(12);
    const junk = [S(2), S(3), H(2), H(3), H(4), H(5), H(6), D(2), D(3), D(4), D(5), C(2), C(3), C(4), C(5), C(6), C(7)];
    expect(estimateTricks(junk)).toBeLessThan(3);
    // An average hand is worth about a third of the 17 tricks.
    let sum = 0;
    for (let seed = 1; seed <= 200; seed++) sum += estimateTricks(createGame({}, seed).hands[0]);
    expect(sum / 200).toBeGreaterThan(5);
    expect(sum / 200).toBeLessThan(6.4);
  });

  it("bids nil on a very low hand and never with high spades", () => {
    const low = [S(2), S(4), H(2), H(3), H(4), H(6), D(2), D(3), D(4), D(6), C(2), C(3), C(4), C(5), C(7), H(5), D(5)];
    expect(nilRisk(low)).toBeLessThan(1);
    const view = { ...viewFor(createGame({}, 1), 0), hand: low };
    expect(strategicBid(view)).toBe(0);
    expect(nilRisk([S(14), ...low.slice(1)])).toBe(Infinity);
    expect(strategicBid({ ...view, rules: { ...view.rules, nil: false } })).toBeGreaterThanOrEqual(1);
  });

  it("shades down when the bids already made leave too few tricks", () => {
    const g = createGame({}, 9);
    const v = viewFor(g, 0);
    const free = strategicBid(v);
    const crowded = strategicBid({ ...v, bids: [null, 9, 8] });
    expect(crowded).toBeLessThanOrEqual(free);
  });

  it("a nil bidder ducks under the winning card", () => {
    // Seat 1 bid nil. Seat 0 leads the 10♥; seat 1 holds K♥, 9♥, 2♥ and must keep under.
    let g = rigged([[H(10), C(2)], [H(13), H(9), H(2)], [H(14)]], [5, 0, 6]);
    g = playCard(g, 0, H(10));
    expect(botPlay(viewFor(g, 1), "normal")).toBe(H(9));
  });

  it("takes a trick it needs with the cheapest winner as last to play", () => {
    let g = rigged([[H(4)], [H(5)], [H(11), H(14), H(2)]], [5, 5, 6]);
    g = playCard(g, 0, H(4));
    g = playCard(g, 1, H(5));
    expect(botPlay(viewFor(g, 2), "normal")).toBe(H(11));
  });

  it("past its bid it ducks rather than collect a bag", () => {
    const ctx: PlayContext = {
      seat: 2,
      hand: [D(14), D(3), C(4), H(5)],
      legal: [D(14), D(3)],
      trick: [
        { seat: 0, card: D(9) },
        { seat: 1, card: D(10) }
      ],
      played: Array.from({ length: 52 }, (_, c) => c === D(9) || c === D(10)),
      bids: [4, 4, 3],
      won: [2, 3, 3],
      tricksLeft: 6,
      voids: noVoids()
    };
    expect(heuristicPlay(ctx)).toBe(D(3));
  });

  it("chases a set when an opponent needs nearly every trick left", () => {
    const ctx = (oppWon: number): PlayContext => ({
      seat: 2,
      hand: [D(14), D(3), C(4), H(5), C(6)],
      legal: [D(14), D(3)],
      trick: [
        { seat: 0, card: D(9) },
        { seat: 1, card: D(10) }
      ],
      played: Array.from({ length: 52 }, (_, c) => c === D(9) || c === D(10)),
      bids: [3, 8, 3],
      won: [3, oppWon, 3],
      tricksLeft: 5,
      voids: noVoids()
    });
    // Seat 1 needs 5 of the last 5: win the trick and set them.
    expect(heuristicPlay(ctx(3))).toBe(D(14));
    // Seat 1 needs 1 of 5: they will make it, so a win only adds a bag. Duck.
    expect(heuristicPlay(ctx(7))).toBe(D(3));
  });

  it("samples deals consistent with known voids, with one card set aside", () => {
    // Seat 1 holds every spade plus four minor cards: no hearts at all.
    const seat1 = [...Array.from({ length: 13 }, (_, i) => S(i + 2)), C(3), C(5), D(2), D(3)];
    let g = rigged([[H(4), C(9)], seat1, [H(5)]], [5, 5, 5]);
    g = playCard(g, 0, H(4));
    const v1 = g.hands[1][0];
    g = playCard(g, 1, v1);
    const view = viewFor(g, 2);
    const ctx = contextFromView(view);
    const played = new Set<Card>([H(4), v1]);
    for (let i = 0; i < 20; i++) {
      const deal = sampleDeal(view, makeRng(i), ctx.voids as boolean[][], played);
      expect(deal[2]).toEqual(view.hand);
      expect(deal.slice(0, 3).map((h) => h.length)).toEqual(view.handCounts);
      expect(deal[3]).toHaveLength(1);
      expect(new Set(deal.flat()).size).toBe(52 - 2);
      expect(deal[1].some((c) => c >= 26 && c < 39)).toBe(false);
    }
  });

  it("Hard bids by simulation and returns a sensible bid", () => {
    for (let seed = 1; seed < 8; seed++) {
      let g = createGame({}, seed);
      g = placeBid(g, 0, 6);
      g = placeBid(g, 1, 6);
      const view = viewFor(g, 2);
      const b = monteCarloBid(view, makeRng(seed), 10);
      expect(Number.isInteger(b)).toBe(true);
      expect(Math.abs(b - strategicBid(view))).toBeLessThanOrEqual(Math.max(2, Math.abs(Math.round(estimateTricks(view.hand)) - strategicBid(view))) + 1);
    }
  });

  it("reads the bids when it imagines the hidden hands", () => {
    // Seat 1 bid nil: the deals Hard imagines should give seat 1 fewer top spades than blind sampling does.
    let g = createGame({}, 21);
    g = placeBid(g, 0, 6);
    g = placeBid(g, 1, 0);
    g = placeBid(g, 2, 6);
    const view = viewFor(g, 0);
    const topSpades = (hands: Card[][][]) => hands.reduce((n, h) => n + h[1].filter((c) => c >= S(12)).length, 0) / hands.length;
    const rng = makeRng(4);
    const informed = informedDeals(view, rng, noVoids(), new Set(), 300);
    const blind = Array.from({ length: 300 }, () => sampleDeal(view, rng, noVoids(), new Set()));
    expect(informed).toHaveLength(300);
    expect(topSpades(informed)).toBeLessThan(topSpades(blind) * 0.6);
  });

  it("Normal beats two Easy bots", () => {
    const r = simulate(["normal", "easy", "easy"], 30, { seed: 11 });
    expect(r.stats[0].wins).toBeGreaterThan(r.stats[1].wins + r.stats[2].wins);
  });
});

describe("blind nil bots", () => {
  it("only gamble on blind nil when far behind a leader close to winning", async () => {
    const { wantsBlindNil } = await import("../src/bots/bots");
    const { viewFor } = await import("../src/engine/view");
    const base = createGame({ blindNil: "always" }, 9);
    const at = (scores: number[]) => viewFor({ ...base, scores }, base.turn);
    const me = base.turn;
    const sc = (mine: number, lead: number) => [0, 1, 2].map((s) => (s === me ? mine : s === (me + 1) % 3 ? lead : 0));
    expect(wantsBlindNil(at(sc(0, 0)))).toBe(false);
    expect(wantsBlindNil(at(sc(0, 200)))).toBe(false);
    expect(wantsBlindNil(at(sc(-10, 260)))).toBe(true);
    expect(wantsBlindNil(viewFor({ ...base, scores: sc(-10, 260), revealed: [true, true, true] }, me))).toBe(false);
  });
});
