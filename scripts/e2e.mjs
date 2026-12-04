// Browser play-through against a running client (local or deployed).
//   node scripts/e2e.mjs solo <url> [desktop|phone] [difficulty]
// Clicks like a player (random legal cards), records console errors, saves screenshots to
// e2e-output/ (git-ignored), and exits non-zero if anything goes wrong.
import { chromium, devices } from "playwright";
import { mkdirSync } from "node:fs";

const [mode = "solo", url = "http://127.0.0.1:4297", layout = "desktop", difficulty = "hard"] = process.argv.slice(2);
const out = "e2e-output";
mkdirSync(out, { recursive: true });
const errors = [];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function contextOptions(kind) {
  return kind === "phone" ? { ...devices["Pixel 7"] } : { viewport: { width: 1366, height: 820 } };
}

async function newPlayer(browser, kind, name, label, rules = { targetScore: 200, nil: true }) {
  const ctx = await browser.newContext(contextOptions(kind));
  await ctx.addInitScript(
    ([n, d, r]) => {
      if (!localStorage.getItem("cutthroat-spades.settings")) {
        localStorage.setItem("cutthroat-spades.settings", JSON.stringify({ difficulty: d, playerName: n, pace: 0.5, rules: r }));
      }
      localStorage.setItem("cutthroat-spades.muted", "1");
    },
    [name, difficulty, rules]
  );
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/WebSocket connection|ERR_CONNECTION|Failed to load resource/.test(m.text())) errors.push(`${label} console: ${m.text()}`);
  });
  return { ctx, page, label };
}

/** Take one action if one is due. Returns "over" when the game-over dialog is up. */
const flicked = new WeakSet();

async function step(page, label) {
  const over = page.getByRole("dialog").filter({ hasText: /You win!|Game over/ });
  if (await over.count()) return "over";
  const deal = page.getByRole("button", { name: /Deal next hand/ });
  if ((await deal.count()) && (await deal.isEnabled())) {
    await page.screenshot({ path: `${out}/${label}-summary.png` });
    await deal.click({ timeout: 5000 });
    return "deal";
  }
  // Bidding: usually the suggested bid, sometimes a random one.
  const grid = page.locator(".bid-grid button.bid-btn");
  if (await grid.count()) {
    const suggested = page.locator(".bid-grid .bid-btn.is-suggested");
    const pick = (await suggested.count()) && Math.random() < 0.7 ? suggested.first() : grid.nth(Math.floor(Math.random() * 9));
    await pick.click({ timeout: 5000 });
    await page.locator(".bid-panel .primary-btn.wide").click({ timeout: 5000 });
    return "bid";
  }
  const playable = page.locator(".me.is-turn .hand-card.is-playable");
  const n = await playable.count();
  if (n) {
    const before = await page.locator(".hand .hand-card").count();
    if (!flicked.has(page) && (await page.evaluate(() => matchMedia("(pointer: coarse)").matches))) {
      // Touch: flick a card upward to play it, using real touch events.
      flicked.add(page);
      const box = await playable.first().boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const x = box.x + 6;
      const y = box.y + box.height / 2;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let k = 1; k <= 6; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - k * 18 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(400);
      const after = await page.locator(".hand .hand-card").count();
      if (after !== before - 1) throw new Error(`flick did not play a card (${before} -> ${after})`);
      log(label, "flick-to-play works");
      return "play";
    }
    await playable.nth(Math.floor(Math.random() * n)).click({ force: true, timeout: 5000, position: { x: 8, y: 24 } });
    // On touch screens the first tap selects; the second plays.
    const selected = page.locator(".hand-card.is-selected");
    if (await selected.count()) await selected.click({ force: true, timeout: 5000, position: { x: 20, y: 30 } });
    return "play";
  }
  return "idle";
}

async function playUntil(page, label, done, timeoutMs) {
  const started = Date.now();
  let plays = 0;
  let idleSince = Date.now();
  while (Date.now() - started < timeoutMs) {
    const r = await step(page, label).catch((e) => `error:${e.message.split("\n")[0]}`);
    if (r.startsWith("error")) {
      log(label, r);
      await page.screenshot({ path: `${out}/${label}-error.png` }).catch(() => {});
    }
    if (r === "play") plays++;
    if (r !== "idle") idleSince = Date.now();
    if (Date.now() - idleSince > 90_000) throw new Error(`${label}: nothing happened for 90s`);
    if (r === "over" || (await done())) return plays;
    await page.waitForTimeout(r === "idle" ? 200 : 120);
  }
  throw new Error(`${label}: timed out`);
}

async function solo() {
  const browser = await chromium.launch();
  const p = await newPlayer(browser, layout, "Tester", `solo-${layout}`);
  await p.page.goto(url);
  await p.page.screenshot({ path: `${out}/${p.label}-home.png` });
  await p.page.getByRole("button", { name: /New game/ }).click();
  await p.page.waitForSelector(".hand-card");
  await p.page.waitForTimeout(1200);
  await p.page.screenshot({ path: `${out}/${p.label}-bidding.png` });
  let shotMid = false;
  const plays = await playUntil(
    p.page,
    p.label,
    async () => {
      if (!shotMid && (await p.page.locator(".trick-card").count()) >= 3) {
        shotMid = true;
        await p.page.screenshot({ path: `${out}/${p.label}-trick.png` });
      }
      return false;
    },
    25 * 60_000
  );
  await p.page.waitForTimeout(1000);
  await p.page.screenshot({ path: `${out}/${p.label}-gameover.png` });
  const text = await p.page.getByRole("dialog").innerText();
  log(p.label, `finished after ${plays} plays:`, text.replace(/\s+/g, " ").slice(0, 200));
  // Scoreboard after the game.
  await p.page.getByRole("button", { name: "Main menu" }).click();
  await browser.close();
}

try {
  await solo();
  if (errors.length) {
    console.error("Console errors:\n" + errors.join("\n"));
    process.exitCode = 1;
  } else log("OK, no console errors");
} catch (e) {
  console.error("FAILED:", e.message);
  if (errors.length) console.error(errors.join("\n"));
  process.exitCode = 1;
}
