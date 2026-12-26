# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
./start.sh                 # one-step: checks Node, installs on first run, builds, serves on 8080 (./start.sh 9000 for another port)
npm install
npm start                 # `prestart` runs `vite build`, then `node server.js` (port 8080, PORT to override)
npm test                  # node --test (rules.test.js, game.test.js, server.test.js)
node --test --test-name-pattern="split"   # run a single test by name
npm run build             # vite build -> dist/
npm run dev               # Vite dev server on :5173; proxies /api and /events to :8080, so also run `node server.js`
```

There is no linter. Requires Node 20.19+ (Vite 8).

Env vars: `PORT`, `PUBLIC_URL` (forces the QR code URL), `TURN_MS` (per-decision timer, default 20000), `RESULT_MS` (how long showdown stays up, default 10000), `INSURANCE_MS` (insurance offer, default 10000), `DEALER_STEP_MS` (pause between dealer cards, default 900), `DROP_GRACE_MS`. Set them low when scripting a full hand.

## Architecture

A casino-style multiplayer Blackjack game, modelled on the sibling `../threecardpoker` project: one **table screen** (`/table.html`, big display) plus up to 8 **phones** (`/play.html`, joined via QR code), all talking to one in-memory game. Live state is pushed over **Server-Sent Events** (`GET /events/table`, `GET /events/player?token=`); player actions are plain HTTP `POST /api/player`:
`{t:'join'|'bet'|'unbet'|'insure'|'act'|'leave', token, ...}`, where `bet` carries `{main, pp, t3}`, `insure` carries `{take: boolean}` and `act` carries `{move:'hit'|'stand'|'double'|'split'|'surrender'}`.

**Server (plain ESM at the repo root):**
- `rules.js` is pure logic: 6-deck shoe, `handValue`, `isBlackjack`, dealer rule (stands on all 17s), side bets (`perfectPairs`, `plus3`, `settleSide`) and `settleHand`. No state, no I/O.
- `game.js` is the table state machine (`Game`): phases `betting -> (insurance) -> playing -> dealer -> showdown -> betting`; the `insurance` phase only happens when the dealer upcard is an Ace. Unlike three card poker, play is **turn-based**: `this.turn = {token, hand}` is the one active hand, with a `TURN_MS` timer per decision (timeout or a disconnected player auto-stands). The dealer phase draws one card per `DEALER_STEP_MS` step so the table can animate it. It knows nothing about the transport; `server.js` passes an `onChange` callback and re-broadcasts on every change.
- `server.js` wires Express (serves `dist/`, `/api/join-info` for the QR code) and the SSE streams. One `Game` per process; all state is in memory.

**Rules implemented:** blackjack pays 3:2 (rounded down to whole chips); dealer stands on all 17s; dealer peeks for blackjack on an Ace/ten upcard (round ends before anyone acts); double on any first two cards (also after a split); split once only (equal blackjack values, so K-Q splits); split aces get one card each; 21 after a split is not a blackjack. Insurance (half the main bet, 2:1) is offered on an Ace upcard *before* the dealer peeks, with an `INSURANCE_MS` timer (no answer = decline); it is settled against the still-hidden hole card. Late surrender (first two cards of an unsplit hand, after the peek) returns half the bet, rounded in the house's favour (`h.surrendered`, outcome `surrender`).

**Bonus play (side bets), both optional, settled on the initial deal even if the hand later busts:** Perfect Pairs on the player's first two cards (mixed 5:1, colored 12:1, perfect 25:1) and 21+3 on the player's two cards plus the dealer upcard (flush 5, straight 10, trips 30, straight flush 40, suited trips 100). Chips for all bets are taken at the deal; doubles/splits take extra chips and are refused if the player cannot cover them.

**Hidden information is stripped server-side** in `tableView`/`playerView` via `Game.dealerCards()`: the dealer's hole card is `null` until the dealer phase. A `null` card renders face-down and flips when it becomes a card. `server.test.js` and `game.test.js` assert this.

**Front end (`web/`, Vite multi-page -> `dist/`):** `table.html` + `src/Table.jsx`, `play.html` + `src/Play.jsx`, shared `src/lib/live.js` (SSE hook with reconnect, countdown) and `src/lib/Cards.jsx` (`Hand` sizes itself to `cards.length`, overlaps when more than 3 cards). Visual components under `src/components/reactbits/` are copied from React Bits; animation is GSAP.

**Buy-ins:** everyone starts with $100 and gets one top-up (`MAX_BUYINS = 2`) when broke; remembered per browser token and per IP so clearing site data does not reset it. Table standings rank by profit = chips - START_CHIPS * buyins (so rebuying never helps the ranking).

## Testing notes

`game.test.js` rigs the shoe (`rig()` in that file: cards come out in deal order player, dealer upcard, player, dealer hole, then draws) to test peek, double, split, side bets and timeouts deterministically.
