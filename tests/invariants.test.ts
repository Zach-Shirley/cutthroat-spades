import { describe, expect, it } from "vitest";
import { SPADES, suitOf } from "../src/engine/cards";
import { BAG_LIMIT, HAND_SIZE, SEATS, blindNilAllowed, createGame, legalPlays, nextHand, placeBid, playCard, revealHand, scorePlayer, type GameState, type HouseRules } from "../src/engine/game";
import { makeRng, type Rng } from "../src/engine/rng";
import { viewFor } from "../src/engine/view";

/** Random bids (sometimes nil) and random legal plays. */
function randomGame(seed: number, rules: Partial<HouseRules>, rng: Rng, check: (g: GameState, prev: GameState) => void) {
  let g = createGame(rules, seed);
  let guard = 0;
  // Random play piles up bags and sets, so many games never reach the target: stop after 40 hands.
  // (Bot games, which do finish, are checked in the bot tests.)
  while (g.phase !== "gameOver" && g.history.length < 40 && guard++ < 100000) {
    const prev = g;
    if (g.phase === "bidding") {
      if (blindNilAllowed(g, g.turn)) {
        g = rng() < 0.3 ? placeBid(g, g.turn, 0, true) : revealHand(g, g.turn);
        if (g.phase !== "bidding" || g.bids[prev.turn] !== null) {
          check(g, prev);
          continue;
        }
      }
      const bid = g.rules.nil && rng() < 0.12 ? 0 : 3 + Math.floor(rng() * 5);
      g = placeBid(g, g.turn, bid);
    } else if (g.phase === "playing") {
      const legal = legalPlays(g, g.turn);
      expect(legal.length).toBeGreaterThan(0);
      g = playCard(g, g.turn, legal[Math.floor(rng() * legal.length)]);
    } else if (g.phase === "handOver") {
      g = nextHand(g);
    }
    check(g, prev);
  }
  return g;
}

const RULESETS: Partial<HouseRules>[] = [{}, { targetScore: 200, blindNil: "always" }, { blindNil: "behind100" }, { nil: false, targetScore: 500 }, { nil: false, targetScore: 200 }];

describe("random-play invariants", () => {
  it("50 random games keep the rules' invariants and terminate", () => {
    let finished = 0;
    for (const rules of RULESETS) {
      for (let seed = 1; seed <= 10; seed++) {
        const rng = makeRng(seed * 7919);
        const final = randomGame(seed, rules, rng, (g, prev) => {
          // 52 cards are always accounted for: three hands, the tricks, and the out card.
          if (g.phase === "playing" || g.phase === "bidding") {
            const all = [...g.hands.flat(), ...g.tricks.flatMap((t) => t.plays.map((p) => p.card)), ...g.trick.map((p) => p.card), g.outCard];
            expect(all.length).toBe(52);
            expect(new Set(all).size).toBe(52);
            // The hands stay level: nobody holds more than one card more than the next player.
            const counts = g.hands.map((h) => h.length);
            expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
          }
          // Spades are never led before being broken unless the leader had only spades.
          if (prev.phase === "playing" && prev.trick.length === 0 && g.trick.length === 1) {
            const led = g.trick[0];
            if (suitOf(led.card) === SPADES && !prev.spadesBroken) {
              expect(prev.hands[led.seat].every((c) => suitOf(c) === SPADES)).toBe(true);
            }
          }
          // Follow suit whenever possible.
          if (prev.phase === "playing" && prev.trick.length > 0) {
            const play = g.trick.length > prev.trick.length ? g.trick[g.trick.length - 1] : g.tricks[g.tricks.length - 1]?.plays[2] ?? prev.tricks[prev.tricks.length - 1]?.plays[2];
            const seat = prev.turn;
            if (play && play.seat === seat) {
              const led = suitOf(prev.trick[0].card);
              if (prev.hands[seat].some((c) => suitOf(c) === led)) expect(suitOf(play.card)).toBe(led);
            }
          }
          // When a hand is scored: 17 tricks, bags stay in 0..9, every score recomputes.
          if (g.history.length > prev.history.length) {
            const h = g.history[g.history.length - 1];
            expect(h.players.reduce((a, p) => a + p.won, 0)).toBe(HAND_SIZE);
            expect(prev.hands.flat()).not.toContain(h.outCard);
            for (const s of SEATS) {
              expect(g.bags[s]).toBeGreaterThanOrEqual(0);
              expect(g.bags[s]).toBeLessThan(BAG_LIMIT);
              expect(g.scores[s]).toBe(prev.scores[s] + h.players[s].points);
              const again = scorePlayer(s, prev.bids[s]!, h.players[s].won, prev.bags[s], prev.blind[s]);
              expect(again.result).toEqual(h.players[s]);
              expect(again.bagsAfter).toBe(g.bags[s]);
              const r = h.players[s];
              expect(r.points).toBe(r.bidPoints + r.bags + r.bagPenalty);
            }
          }
          // No view ever leaks another seat's cards or the out card.
          if (g.phase === "bidding" || (g.phase === "playing" && g.trick.length === 0)) {
            for (const s of SEATS) {
              const v = viewFor(g, s);
              // A seat that may still bid blind nil sees no cards at all.
              expect(v.hand).toEqual(g.revealed[s] ? g.hands[s] : []);
              // Past hands' out cards are public in the history; the current one never is.
              const json = JSON.stringify({ ...v, history: [] });
              expect(json).not.toContain('"hands"');
              expect(json).not.toContain("outCard");
            }
          }
        });
        if (final.phase !== "gameOver") continue;
        finished++;
        expect(final.winner).not.toBeNull();
        const top = Math.max(...final.scores);
        expect(top).toBeGreaterThanOrEqual(final.rules.targetScore);
        expect(final.scores[final.winner!]).toBe(top);
        expect(final.scores.filter((s) => s === top).length).toBe(1);
      }
    }
    expect(finished).toBeGreaterThan(0);
  }, 300_000);
});
