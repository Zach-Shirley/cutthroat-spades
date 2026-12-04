// Fit the bots' trick estimate to tricks Normal bots actually take, then compare old and new
// bidding head to head. Usage: npx tsx scripts/calibrate.ts [hands] [games]
import { BID_SHADE, BID_WEIGHTS, botAct, handFeatures, setBidShade, setBidWeights } from "../src/bots/bots";
import { SEATS, createGame, nextHand, type GameState } from "../src/engine/game";
import { makeRng } from "../src/engine/rng";

const hands = Number(process.argv[2] ?? 3000);
const games = Number(process.argv[3] ?? 400);
const rng = makeRng(7);
const original = BID_WEIGHTS;
const originalShade = BID_SHADE;
// Optional: shades to try for the new model in the head-to-head (comma list), and pre-set weights to skip the fit.
const shades = (process.env.SHADES ?? String(BID_SHADE)).split(",").map(Number);
const preset = process.env.WEIGHTS ? (JSON.parse(process.env.WEIGHTS) as number[]) : null;

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c || M[c][c] === 0) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function fit(): { w: number[]; rmse: number; rawRmse: number } {
  const X: number[][] = [];
  const y: number[] = [];
  for (let h = 0; h < hands; h++) {
    let s: GameState = createGame({ nil: false }, 5000 + h);
    const feats = s.hands.map((hand) => handFeatures(hand));
    while (s.phase === "bidding" || s.phase === "playing") s = botAct(s, s.turn, "normal", { rng });
    const won = s.history[s.history.length - 1].players.map((p) => p.won);
    SEATS.forEach((seat) => {
      X.push(feats[seat]);
      y.push(won[seat]);
    });
  }
  const k = X[0].length;
  const A = Array.from({ length: k }, () => new Array(k).fill(0));
  const b = new Array(k).fill(0);
  for (let i = 0; i < X.length; i++) for (let a = 0; a < k; a++) {
    b[a] += X[i][a] * y[i];
    for (let c = 0; c < k; c++) A[a][c] += X[i][a] * X[i][c];
  }
  for (let a = 0; a < k - 1; a++) A[a][a] += 1e-6;
  const w = solve(A, b);
  let se = 0;
  let rawSe = 0;
  for (let i = 0; i < X.length; i++) {
    const p = X[i].reduce((sum, f, j) => sum + f * w[j], 0);
    se += (y[i] - p) ** 2;
    rawSe += (y[i] - X[i][0]) ** 2;
  }
  return { w, rmse: Math.sqrt(se / X.length), rawRmse: Math.sqrt(rawSe / X.length) };
}

let w: number[] = [];
for (let pass = 0; pass < (preset ? 0 : 2); pass++) {
  const r = fit();
  w = r.w;
  setBidWeights(w);
  console.log(`pass ${pass}: rmse ${r.rmse.toFixed(3)} (hand-written count ${r.rawRmse.toFixed(3)})`);
}
if (preset) w = preset;
console.log("weights:", JSON.stringify(w.map((x) => Number(x.toFixed(3)))));

// Head to head: one new-model Normal against two old-model Normals, rotating seats (even = 33%).
const fitted = w.map((x) => Number(x.toFixed(3)));
for (const shade of shades) {
let newWins = 0;
let newPts = 0;
let oldPts = 0;
let handsPlayed = 0;
for (let g = 0; g < games; g++) {
  const newSeat = g % 3;
  let s: GameState = createGame({}, 90000 + g);
  let guard = 0;
  while (s.phase !== "gameOver" && guard++ < 8000) {
    if (s.phase === "handOver") {
      s = nextHand(s);
      continue;
    }
    const mine = s.turn === newSeat;
    setBidWeights(mine ? fitted : original);
    setBidShade(mine ? shade : originalShade);
    s = botAct(s, s.turn, "normal", { rng });
  }
  if (s.winner === newSeat) newWins++;
  for (const h of s.history) {
    newPts += h.players[newSeat].points;
    oldPts += h.players.filter((p) => p.seat !== newSeat).reduce((a, p) => a + p.points, 0) / 2;
    handsPlayed++;
  }
}
console.log(`shade ${shade}: new vs old bidding (Normal, 1 vs 2): new wins ${((newWins / games) * 100).toFixed(1)}% of ${games} (even 33%); pts/hand ${(newPts / handsPlayed).toFixed(1)} vs ${(oldPts / handsPlayed).toFixed(1)}`);
}
