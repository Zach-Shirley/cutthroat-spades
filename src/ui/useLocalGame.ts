import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { botAct, type Difficulty } from "../bots/bots";
import type { Card } from "../engine/cards";
import { SEATS, createGame, nextHand, normalizeRules, placeBid, playCard, revealHand, type GameState, type HouseRules } from "../engine/game";
import { randomSeed } from "../engine/rng";
import { viewFor } from "../engine/view";
import type { TableModel } from "./model";
import { gameId, recordGame, summarize } from "./stats";
import { dailySeed, markDailyPlayed } from "./daily";
import { load, save } from "./storage";

export const BOT_NAMES_SOLO = ["You", "Marlow", "Juniper"];

export interface SoloSettings {
  difficulty: Difficulty;
  rules: HouseRules;
  playerName: string;
  /** Bot pace: 1 = normal, 0.5 = fast. */
  pace: number;
}

interface SavedGame {
  version: 2;
  state: GameState;
  difficulty: Difficulty;
  /** Set for a Daily deal game: the local date ("YYYY-MM-DD") its seed came from. */
  daily?: string;
}

const SAVE_KEY = "cutthroat-spades.solo.game";
export const TRICK_PAUSE_MS = 1250;
const BOT_DELAY_MS = 620;
const HARD_SAMPLES = 128;
/** Hard bots shrink their search on a slow device so a move never freezes the page for long. */
const MIN_SAMPLES = 32;
const SLOW_THINK_MS = 180;
const FAST_THINK_MS = 60;

export function savedSoloGame(): SavedGame | null {
  const saved = load<SavedGame | null>(SAVE_KEY, null);
  if (!saved || saved.version !== 2 || !saved.state?.hands || saved.state.phase === "gameOver") return null;
  // Games saved before blind nil existed have no reveal or blind flags: everyone has looked, nobody bid blind.
  const st = saved.state;
  st.rules = normalizeRules(st.rules);
  if (!Array.isArray(st.revealed)) st.revealed = [true, true, true];
  if (!Array.isArray(st.blind)) st.blind = [false, false, false];
  st.history = st.history.map((h) => ({ ...h, players: h.players.map((p) => ({ ...p, blind: p.blind ?? false })) }));
  return saved;
}

export function clearSoloGame() {
  save(SAVE_KEY, null);
}

export function useLocalGame(settings: SoloSettings, resume: boolean, onExit: () => void, dailyStart?: string): TableModel & { daily?: string } {
  const [game, setGame] = useState<{ state: GameState; difficulty: Difficulty; daily?: string }>(() => {
    const saved = resume ? savedSoloGame() : null;
    if (saved) return { state: saved.state, difficulty: saved.difficulty, daily: saved.daily };
    if (dailyStart) return { state: createGame(settings.rules, dailySeed(dailyStart)), difficulty: settings.difficulty, daily: dailyStart };
    return { state: createGame(settings.rules, randomSeed()), difficulty: settings.difficulty };
  });
  const { state, difficulty, daily } = game;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const samples = useRef(HARD_SAMPLES);

  useEffect(() => {
    save(SAVE_KEY, { version: 2, state, difficulty, daily } satisfies SavedGame);
  }, [state, difficulty, daily]);

  const update = useCallback((fn: (s: GameState) => GameState) => {
    setGame((g) => {
      try {
        return { ...g, state: fn(g.state) };
      } catch (error) {
        // A stale click (e.g. a double tap) is simply ignored; the engine refused it.
        console.warn(error);
        return g;
      }
    });
  }, []);

  // Bots bid and play after a short pause (longer after a trick so it can be seen).
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if ((state.phase === "bidding" || state.phase === "playing") && state.turn !== 0) {
      const justFinished = state.phase === "playing" && state.trick.length === 0 && state.tricks.length > 0;
      const delay = (BOT_DELAY_MS + (justFinished ? TRICK_PAUSE_MS : 0)) * settings.pace;
      const started = performance.now();
      // Think first, then show the move once the usual pause is up: thinking time comes out of the pause
      // instead of adding to it.
      timer.current = setTimeout(() => {
        const t0 = performance.now();
        let next: GameState;
        try {
          next = botAct(state, state.turn, difficulty, { samples: samples.current });
        } catch (error) {
          console.warn(error);
          return;
        }
        const took = performance.now() - t0;
        if (difficulty === "hard") {
          if (took > SLOW_THINK_MS) samples.current = Math.max(MIN_SAMPLES, Math.round(samples.current * 0.7));
          else if (took < FAST_THINK_MS) samples.current = Math.min(HARD_SAMPLES, samples.current + 16);
        }
        const wait = Math.max(0, delay - (performance.now() - started));
        timer.current = setTimeout(() => update((s) => (s === state ? next : s)), wait);
      }, 40);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [state, difficulty, settings.pace, update]);

  // A finished game goes into your record once (the record ignores an id it has already counted).
  useEffect(() => {
    if (state.phase === "gameOver") {
      recordGame(summarize(state, difficulty));
      if (daily) markDailyPlayed(daily);
    }
  }, [state, difficulty, daily]);

  const view = useMemo(() => viewFor(state, 0), [state]);

  return {
    view,
    daily,
    seats: SEATS.map((s) => ({
      name: s === 0 ? settings.playerName || "You" : BOT_NAMES_SOLO[s],
      kind: s === 0 ? "you" : "bot"
    })),
    difficulty,
    recordId: state.phase === "gameOver" ? gameId(state) : null,
    setDifficulty: (d: Difficulty) => setGame((g) => ({ ...g, difficulty: d })),
    bid: (bid: number, blind = false) => update((s) => placeBid(s, 0, bid, blind)),
    reveal: () => update((s) => revealHand(s, 0)),
    play: (card: Card) => update((s) => playCard(s, 0, card)),
    ready: () => update((s) => (s.phase === "handOver" ? nextHand(s) : s)),
    // A new game keeps this game's rules and difficulty.
    newGame: () => setGame((g) => ({ state: createGame(g.state.rules, randomSeed()), difficulty: g.difficulty })),
    leave: onExit
  };
}
