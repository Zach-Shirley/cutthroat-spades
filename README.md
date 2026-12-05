# Cutthroat Spades

![A Cutthroat Spades hand: bidding against two bots, then the first tricks](docs/screenshots/hero.gif)

Spades for three, with no partners. Each player gets 17 cards, and the 52nd card goes face down out of play. You bid your own tricks, make them alone, and every hand you try to set the other two while they try to set you. You play two bots at Easy, Normal or Hard. The game installs as an app and plays offline. A Daily deal button on the home screen starts a game whose deals are seeded from today's local date, so everyone gets the same cards that day.

**Status: complete, deployed and playable.** Scripted browser runs and an exploratory AI tester have played it through. It has not been tried on a physical phone.

**Play it:** https://zach-shirley.github.io/cutthroat-spades/ (also https://cutthroat-spades.vercel.app)

| Bidding | A trick | Hand summary |
|---|---|---|
| ![The bid panel, with the bot's suggested bid marked](docs/screenshots/desktop-bidding.webp) | ![A trick in progress at a three-seat table](docs/screenshots/desktop-trick.webp) | ![Each player's hand scored line by line, and the card that was out of play](docs/screenshots/desktop-summary.webp) |

<img src="docs/screenshots/phone-bidding.webp" alt="Phone layout while bidding" width="270"> <img src="docs/screenshots/phone-trick.webp" alt="Phone layout during a trick" width="270">

The screenshots come from `node scripts/screenshots.mjs <url>`, and the GIF from `node scripts/hero-gif.mjs <url>`.

## How to play

**Quick start:**

1. Press **New game**. You sit at the bottom; one bot sits on each side. Everyone plays for themselves.
2. **Bid** how many of the 17 tricks you will take. The panel marks what a bot would bid with your hand. With a very weak hand you can bid **nil**: no tricks at all.
3. **Play** a card each trick. Follow the suit that was led if you can. Spades beat every other suit, but you can't lead them until one has been played.
4. Make your bid for 10 points a trick bid. Every extra trick is a **bag**, worth 1 point, and every 10 bags cost 100 points. Fall short and you lose 10 points a trick bid. When someone reaches 300, the highest score wins.

On a phone, tap a card to lift it and tap it again to play it. You can also slide a finger along your hand to pick a card and flick it up to play.

### Full rules

Standard Spades rules, cut down to three players:

- **Players:** three, every one for themselves. Tricks and scores are your own.
- **The deal:** 17 cards each. The last card of the deck is set aside face down and nobody plays it, so there is always one card you can't see that nobody holds. The hand summary shows what it was. The deal moves one seat to the left each hand.
- **Bidding:** starting left of the dealer, each player bids 1 to 17 tricks, or nil. The three bids don't have to total 17. When they total more, someone will be set.
- **Play:** the player left of the dealer leads. Follow the suit led if you can, otherwise play anything. Spades are trumps: the highest spade wins the trick; with no spade played, the highest card of the suit led wins. The winner leads next. A hand is 17 tricks of three cards.
- **Breaking spades:** nobody may lead a spade until a spade has been played on another suit, unless they hold nothing but spades.
- **Scoring:** make your bid and score 10 per trick bid, plus 1 per extra trick (a **bag**). Fall short (be *set*) and lose 10 per trick bid.
- **Nil:** +100 for taking no tricks, −100 for taking any. Every trick a nil bidder takes is also a bag. Nobody can cover a nil, and both opponents want it broken. Nil can be turned off on the home screen.
- **Blind nil** (house rule, off by default): bid nil before looking at your cards, for +200 or −200. Set it to *Always*, or *Down 100+* for a player 100 or more behind the leader. A player who may bid blind sees their hand face down and chooses **Show my cards** or **Bid blind nil**. With 17 unseen cards and no partner to cover, it rarely works, so the bots only try it when far behind a leader close to winning. It's off by default because otherwise a trailing player would get an extra click every hand for a gamble that almost never pays.
- **Bags:** every time your running bag count reaches 10, you lose 100 points and the count drops by 10.
- **End:** when anyone reaches the target (300 by default; 200 or 500 on the home screen), the highest score wins. If two players tie for the lead, another hand is played.

Cutthroat plays differently from partnership Spades. With two opponents instead of three, kings and queens win more often, and an average hand is worth five or six tricks. Nobody shares your contract, so every trick you take past your bid is your own bag. The scoreboard matters too: helping one opponent set the other is often worth a bag.

Tap a dimmed card to see why it can't be played. With a mouse, one click plays a card; on a touch screen the first tap selects it. Your hand is sorted so the suits alternate colour, with spades on the right. Short call-outs, each with its own sound, mark the big moments: spades breaking, a bid made, a player set, a nil broken. The winner gets falling suit confetti.

**First game:** three short tips appear when they help: your first bid, your first card and your first finished hand. Skip them, or bring them back from the menu. The in-game **Menu** has the full rules, the bot level for this game (change it any time; the bots switch from their next move) and a volume slider. **Scores** opens a chart of the running totals for all three players, with the target line, above the hand-by-hand table. Every sound goes through one volume control and a gentle compressor, so stacked sounds never clip; card sounds vary a little each time and come from the side of the table the card was played from.

**Your record:** every finished solo game goes into a record kept on this device. Open it with **Your record** on the home screen. It shows games, wins and win rate at each bot level, your current and best win streak, best final score, best single hand, your bids made, nils, blind nils and how often you finish first, second and third. The game-over screen shows your record at that bot level and flags a new best score, best hand or win streak. You can reset the record from the same screen.

## Bots

- **Easy** bids from a rough count of its hand, takes a trick whenever it can, and plays a random legal card one time in four.
- **Normal** bids from a trick count fitted to 17-card hands, shaded down a little because a set costs far more than a bag (see below). It shades further when the bids already made leave too few tricks, and up when it is close to 10 bags. It wins tricks while it still needs them, and after that it ducks to avoid bags. The exception is an opponent who needs nearly every trick left: then it keeps winning to set them. It wins cheaply as last to play, trumps in with its lowest winning spade, and saves winners when it can't hold the trick. As a nil bidder it sheds its highest card that still loses. Against a nil it leads low into the nil bidder and lets them win.
- **Hard** chooses every bid and every card by simulation. To bid, it tries the Normal bid, its neighbours and nil on sampled deals, has the later bidders answer as Normal would, and plays each hand out. To play a card, it deals the unseen cards 128 times (fewer on a slow device, down to 32, so a move never freezes the page for long). Side cards respect the suits each player has shown out of, and one card always goes to the out pile. It then resamples those deals by how well they fit each bid: a player who bid nil probably holds no high spades. It plays each legal card out to the end of the hand with the Normal policy for all three seats, and picks the card with the best average result. Results are scored exactly (bid, nil, bags and the bag penalty) as its own points minus the other two's, weighted a little towards whoever is leading.

### Calibrating the trick count

Four-handed bidding formulas undercount a 17-card hand badly. `npx tsx scripts/calibrate.ts` plays 3,000 Normal-bot hands and fits a least-squares model of the tricks each player actually took. The model combines the hand-written count with a few shape features: spade length, top spades, side aces, kings and queens, voids, singletons, and the longest side suit. Its average error is about 1.0 trick, against 1.1 for the first one-number calibration (count + 1.95).

The script then plays one bot with the new estimate against two bots with the old one, and sweeps how far the bid is shaded below the estimate. A set costs ten times what an overtrick earns, so shading down pays. The current bidding, the fitted model shaded down by 0.8, won 48% of 600 such games (an even game is 33%).

### Simulation

`npm run sim -- <games> <samples>` plays full games (to 300) of one bot against two copies of another. The lineup rotates one seat every game, so nobody gets the first bid more often. An even game would give each player 33%. Measured on 2026-12-04:

| Match | Games | Win rate | Points per hand | Bids made | Bags per hand |
|---|---|---|---|---|---|
| Normal vs two Easy | 300 | Normal **79%** | 37.2 vs 2.2 / 9.9 | 89% vs 55% / 61% | 1.06 vs 0.46 / 0.56 |
| Hard (128 samples) vs two Normal | 40 | Hard **73%** | 49.0 vs 32.4 / 27.0 | 95% vs 84% / 80% | 1.24 vs 0.77 / 0.78 |
| Three Normal (control) | 300 | 36% / 28% / 36% | 38.7 / 37.5 / 39.6 | 89–90% | 0.85–0.88 |

Before the fitted bidding (first release): Normal beat two Easys 71%, and Hard beat two of that older Normal 78%. Normal is now much stronger, so Hard's margin over it is smaller.

## How it works

| Part | Where | Notes |
|---|---|---|
| Rules engine | `src/engine/` | Pure functions over immutable state: the three-way deal and out card (seeded PRNG), bidding, legal plays, tricks, scoring (`scorePlayer`), bags, game end and standings. `viewFor` builds what one seat may see; the out card stays hidden until the hand is scored. |
| Bots | `src/bots/` | `heuristic.ts` is the Normal play policy (and the rollout policy). `bots.ts` holds bidding, Easy, and Hard's Monte Carlo search. `simulate.ts` runs three-bot matches. |
| Client | `src/App.tsx`, `src/ui/` | React + Vite. Card faces, suit shapes and card backs are SVG drawn for the project; sounds are synthesised with the Web Audio API. |
| PWA | `vite.config.ts`, `public/manifest.webmanifest` | The build writes `sw.js`, which precaches every file so the game plays offline. Cache names carry the scope. |

### Base path (Foundry Arcade)

The same build works at a domain root and under a sub-path. Routing, the manifest, the icons and the service worker are all relative to the base:

```powershell
npx vite build --base=/play/cutthroat-spades/
$env:BASE_PATH="/play/cutthroat-spades/"; npm run build
```

Under Git Bash, prefix the command with `MSYS_NO_PATHCONV=1`.

### Hosting

GitHub Pages, built and deployed by `.github/workflows/pages.yml` on every push to `main` with base path `/cutthroat-spades/`. The repo is also connected to Vercel (`cutthroat-spades.vercel.app`, built at the domain root). There is no server: everything runs in the browser.

## Run locally

```bash
npm install
npm run dev               # http://127.0.0.1:4297
npm test                  # unit, invariant and bot tests
npm run build             # type-check and build (with the service worker)
npm run sim -- 40 32      # bot simulation (games, samples per Hard move)
```

## Verification

Automated (`npm test`, 36 tests, Vitest):

- **Engine:**
  - the deal: 17 cards to each of three seats, one card set aside, all 52 accounted for
  - bidding order and the dealer rotating among three seats
  - bids limited to 0–17, and nil only when allowed
  - blind nil: off by default; face-down hands only for eligible players; looking ends the option; only nil can be blind; ±200 scoring; every hand shown once bidding ends
  - legal plays: spades can't be led before they break (except from an all-spade hand), and you must follow suit
  - trick winners for three-card tricks, and 17 tricks with the winner leading
  - scoring: an exact bid, overtricks, a set, the 10-bag penalty (including landing exactly on 10, and two penalties in one hand), nil made, and nil broken with its bags
  - a full hand's bookkeeping
  - game end: the highest score wins even when another player also passed the target, and a tie for the lead plays on
  - standings, and that no view shows another hand or the out card
- **Random-play invariants:** 60 random games across four rule sets. Each checks card conservation (counting the out card), level hand sizes, follow suit, spades never led early, 17 tricks per hand, and bags always 0–9. Each hand's scores are recomputed independently, no view may leak a hand or the out card, and a finished game must have a single top score.
- **Bots:**
  - every difficulty plays complete legal games and bids 0–17
  - the trick count averages about a third of 17
  - nil is bid on a very low hand, and never with high spades
  - bids shade down when the table is overbid
  - a nil bidder ducks, and a bot wins cheaply as last to play
  - a bot past its bid ducks, but chases a set when an opponent needs every trick left
  - Hard's sampled deals respect voids and always set one card aside, and its bid-weighted deals keep high spades away from a nil bidder
  - Normal beats two Easy bots

Browser checks:

- `node scripts/e2e.mjs solo <url> desktop|phone [difficulty]` plays a full game to the end by clicking like a player and fails on any console error. At phone size it plays with touch, including one card flicked up with real touch events.
- An exploratory AI tester (Claude Haiku) played the live site on 2026-12-04: two desktop hands, one of them on nil, and one phone hand by touch. It hand-checked every player's scoring and that the tricks totalled 17. It confirmed the out card was never played, and replayed each recorded hand through its own rules check (follow suit, spade leads, trick winners). The illegal-play hints, the 13+ bid menu and two-tap play on the phone all worked. It found no rule or scoring bugs and no console errors. Once, its own driver sat idle at the start of a hand and could not reproduce it; thousands of simulated bot hands have never stalled. It did not reach the bag penalty or the end of a game, which the unit tests cover.

Never tested: a physical phone or tablet, Safari or Firefox, and how the sounds actually sound on different devices.

## Known limitations

- Bots only: there is no online play.
- Hard runs on the main thread. It takes tens of milliseconds per card on a laptop, and a little longer for its bid. It thinks before the bot's usual pause ends, so the thinking time comes out of the pause, and it cuts its sample count when a move takes longer than 180 ms.
- At phone width all 17 cards fit in one row, so each card shows only a narrow strip until the hand thins out. Tap-to-select and sliding along the hand make the strips easy to pick.

## Story

Cutthroat Spades is the usual way to play Spades with three. This version is a copy of Zach's [Spades](https://github.com/Zach-Shirley/spades), rebuilt for three players. The changes:

- the engine now deals 17 cards each and sets one aside
- scoring is per player, so the scoreboard and summaries show three players
- the bots were reworked for play with no partner, and the trick count was refitted for 17-card hands
- online play was removed

It was built in one session as part of Foundry's batch of card and board games for the Foundry Arcade.

## AI assistance and Zach's role

This was built by Claude Code (Anthropic's Claude Opus 5.5) working in Zach's environment: the three-player engine, the bots and their calibration, the client changes, the tests, the simulations, browser testing and deployment, starting from the Spades project that the same tools built earlier. Zach chose to make Cutthroat Spades, set the scope (bots only, offline install, hosting in the Foundry Arcade) and decided how it is published. As of publication Zach has not yet play-tested this version; problems found in that play-test will be fixed in later commits.

## Attribution

- Spades and its three-player cutthroat form are traditional card games; their rules are not owned by anyone.
- Fonts: [Fraunces](https://github.com/undercasetype/Fraunces) and [Inter](https://github.com/rsms/inter), both under the SIL Open Font License 1.1, bundled through the Fontsource packages.
- Libraries: React, Vite, TypeScript, Vitest, Playwright and tsx, each under its own license (MIT or Apache-2.0).
- The card faces, suit shapes, card backs, court emblems, icons and all sounds were made for this project and its Spades and Hearts predecessors. No third-party art or audio is used.

## License

No license has been chosen yet. All rights reserved; source is public to read.
