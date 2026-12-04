// Fit estimateTricks to tricks actually taken by Normal bots. Usage: npx tsx scripts/calibrate.ts [hands]
import { botAct, estimateTricks, setCalibration } from "../src/bots/bots";
import { SEATS, createGame, type GameState } from "../src/engine/game";
import { makeRng } from "../src/engine/rng";

const hands = Number(process.argv[2] ?? 2000);
const rng = makeRng(7);
let pass = 0;
let scale = 1;
let bias = 0;
for (pass = 0; pass < 3; pass++) {
  setCalibration(scale, bias);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let h = 0; h < hands; h++) {
    let s: GameState = createGame({ nil: false }, 5000 + h);
    const raw = SEATS.map((seat) => (estimateTricks(s.hands[seat]) - bias) / scale);
    while (s.phase === "bidding" || s.phase === "playing") s = botAct(s, s.turn, "normal", { rng });
    const won = s.history[s.history.length - 1].players.map((p) => p.won);
    SEATS.forEach((seat) => {
      xs.push(raw[seat]);
      ys.push(won[seat]);
    });
  }
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let res = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  scale = sxy / sxx;
  bias = my - scale * mx;
  for (let i = 0; i < n; i++) res += (ys[i] - (scale * xs[i] + bias)) ** 2;
  console.log(`pass ${pass}: raw mean ${mx.toFixed(2)}, tricks mean ${my.toFixed(2)}, fit scale ${scale.toFixed(3)} bias ${bias.toFixed(3)}, rmse ${Math.sqrt(res / n).toFixed(2)}`);
}
