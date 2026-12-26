# Blackjack User Guide

How to install the game on your own computer and play it locally with friends.

## What you need

- **Node.js 20.19 or newer** (check with `node --version`; get it from https://nodejs.org).
- **A computer to host** the game and show the table on a big screen or monitor.
- **Phones (or other browsers)** for the players. Up to 8 can sit at the table.
- For phones to connect, the host computer and phones must be on the **same Wi-Fi network**.

## Install

```bash
git clone https://github.com/jigsheth57/blackjack.git
cd blackjack
npm install
```

## Start the game

```bash
./start.sh
```

The script checks your Node version, installs dependencies on the first run, builds, and starts the server. `npm start` does the same build and start if you prefer.

This builds the front end and starts the server. You should see:

```
Table screen : http://localhost:8080/table.html
Players join : http://192.168.x.x:8080/play.html  (scan the QR code on the table screen)
```

To use a different port: `./start.sh 9000` (or `PORT=9000 npm start`). Stop the game with `Ctrl+C`.

## Host: set up the table

1. On the host computer, open **http://localhost:8080/table.html** in a browser. Put it full screen (`F11` or `Ctrl/Cmd+Shift+F`) on the display everyone can see.
2. The right side shows a **QR code** and a join URL. The QR points at your computer's local network address, not `localhost`, so phones can reach it.

## Players: join from a phone

1. Connect the phone to the same Wi-Fi as the host.
2. Scan the QR code on the table screen (or type the URL shown under it).
3. Enter a name and tap **Take a seat**.
4. Tap **? Rules** (top bar) or **How to play** at any time for a quick rules and strategy overview.

## How a round works

1. **Bet (30 s).** Set your main bet. Optionally add the **Bonus Play** side bets, *Perfect Pairs* and *21+3*. Tap **Place bet**. The deal starts when everyone has bet or the timer runs out. Use **Change bet** if you change your mind before the deal.
2. **Insurance (10 s, only when the dealer shows an Ace).** Pay half your bet to insure; it pays 2:1 if the dealer has blackjack and is lost otherwise. Not answering counts as declining.
3. **Play (20 s per decision).** When it is your turn, your phone shows the buttons and the table highlights your seat:
   - **Hit**: take another card.
   - **Stand**: keep your hand.
   - **Double**: double your bet, take exactly one card, then stand (first two cards only).
   - **Split**: with a pair, split into two hands (once per round). Needs chips equal to your bet.
   - **Surrender**: on your first two cards (not after a split), give up the hand and get half your bet back.
   Running out of time stands automatically.
4. **Dealer plays** and stands on every 17. Results show on the table and your phone, then the next round begins.

Payouts: win 1:1, blackjack 3:2, push returns your bet. Side bets pay immediately on the deal. See `README.md` for the full paytables.

## Chips and buy-ins

Everyone starts with **$100**. If you run out you get one top-up to $100 (2 buy-ins in total). After that you can keep watching, but you are out of the game. The Standings panel ranks players by **profit after buy-ins** (chips minus $100 for each buy-in), so a player who rebought must win that back first; the most profitable player is the winner. Buy-ins are remembered per browser and per network address, so leaving and rejoining keeps your chips.

## Playing on one computer (testing or solo)

You can try it without any phones:

- Open `http://localhost:8080/table.html` for the table.
- Open `http://localhost:8080/play.html` in **separate private/incognito windows or different browsers** for each player. Normal tabs in the same browser share one saved identity and would be the same player.

## Settings (optional)

Set these before `npm start`, for example `TURN_MS=30000 npm start`.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 8080 | Server port |
| `PUBLIC_URL` | auto | Force the URL encoded in the QR code (for a reverse proxy or tunnel) |
| `TURN_MS` | 20000 | Time per player decision |
| `INSURANCE_MS` | 10000 | Time to answer the insurance offer |
| `RESULT_MS` | 10000 | How long results stay on screen |
| `DEALER_STEP_MS` | 900 | Pause between dealer cards |

## Troubleshooting

- **Phone can't open the page.** Check that it is on the same Wi-Fi (guest networks often isolate devices), and that your computer's firewall allows incoming connections to Node on port 8080. Try opening the join URL from the table screen in the phone's browser.
- **QR code shows the wrong address.** The server picks the first network interface it finds. Set it yourself: `PUBLIC_URL=http://192.168.1.50:8080 npm start`.
- **"Table is full".** The table seats 8 players. Someone needs to leave first.
- **Port already in use.** Choose another: `PORT=3001 npm start`.
- **"Reconnecting…" banner.** The phone lost its connection. It reconnects on its own and keeps your seat for a few seconds; mid-hand seats are held.
- **Everything is stuck on a blank page.** Run `npm run build` once more and reload.
- **Game state resets.** All state lives in memory, so restarting the server clears the table and everyone's chips.

## Developing

```bash
npm test         # unit and end-to-end tests
npm run dev      # Vite dev server on :5173 (also run `node server.js`)
```

See `CLAUDE.md` for the architecture.
