// Bot-vs-bot simulation, one bot against two copies of another. Usage: npm run sim -- [games] [samples] [only]
import { simulate } from "../src/bots/simulate";
import type { Difficulty } from "../src/bots/bots";

const games = Number(process.argv[2] ?? 40);
const samples = Number(process.argv[3] ?? 32);
const only = process.argv[4];
const lineups: [Difficulty, Difficulty, Difficulty][] = [
  ["normal", "easy", "easy"],
  ["hard", "easy", "easy"],
  ["hard", "normal", "normal"],
  ["normal", "normal", "normal"]
];

for (const lineup of lineups) {
  const name = `${lineup[0]}-vs-${lineup[1]}`;
  if (only && name !== only) continue;
  const started = Date.now();
  const r = simulate(lineup, games, { seed: 2026, samples });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\n${lineup[0]} vs ${lineup[1]} ×2  —  ${games} games, ${secs}s (an even game is 33%)`);
  r.stats.forEach((s, i) => {
    console.log(
      `  ${(lineup[i] + "#" + i).padEnd(9)} wins ${((s.wins / s.games) * 100).toFixed(1).padStart(5)}%   ${(s.points / s.hands).toFixed(1).padStart(6)} pts/hand   ` +
        `bids made ${((s.bidsMade / Math.max(1, s.contracts)) * 100).toFixed(0)}%   miss ${(s.bidError / Math.max(1, s.contracts)).toFixed(2)}   nil ${s.nilsMade}/${s.nilsBid}   ` +
        `${(s.bags / s.hands).toFixed(2)} bags/hand`
    );
  });
}
