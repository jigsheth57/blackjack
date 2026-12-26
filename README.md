# Blackjack

A casino-style multiplayer Blackjack game with **Bonus Play** side bets. Put the table screen on a big display; up to 8 players join from their phones by scanning a QR code. Built on the same architecture as the sibling Three Card Poker project.

```bash
npm install
npm start        # builds the front end, then serves on http://localhost:3000
```

Open `http://localhost:3000/table.html` on the big screen and scan the QR code with phones on the same network. `PORT=4000 npm start` changes the port; `PUBLIC_URL=https://example.com` forces the URL in the QR code.

## How to play

1. **Bet** (30 s). Set your main bet and, if you like, the two optional Bonus Play side bets.
2. **Deal.** Everyone gets two cards; the dealer shows one and hides the hole card.
3. **Play** (20 s per decision, in seat order): Hit, Stand, Double or Split. Running out of time stands.
4. **Dealer plays** and stands on every 17. Hands are settled and the next round starts.

Everyone starts with $100 and gets one top-up if they go broke (2 buy-ins total).

### Rules

| | |
|---|---|
| Decks | 6, reshuffled when about 25% is left |
| Blackjack | pays 3:2 (rounded down to whole chips) |
| Dealer | stands on all 17s, soft included; peeks for blackjack on an Ace or ten |
| Double | any first two cards, also after a split (needs the chips) |
| Split | one split per round, equal-value cards (K-Q counts); split aces get one card each |
| 21 after a split | pays 1:1, not 3:2 |
| Insurance / surrender | not offered |

### Bonus Play (optional side bets, $1-$25 each)

Paid immediately on the deal, whatever happens to your hand afterwards.

**Perfect Pairs** - your first two cards

| Hand | Pays |
|---|---|
| Mixed pair (different colors) | 5:1 |
| Colored pair (same color, different suit) | 12:1 |
| Perfect pair (same rank and suit) | 25:1 |

**21+3** - your two cards plus the dealer's upcard, read as a three-card poker hand

| Hand | Pays |
|---|---|
| Flush | 5:1 |
| Straight (A-2-3 and Q-K-A count) | 10:1 |
| Three of a kind | 30:1 |
| Straight flush | 40:1 |
| Suited three of a kind | 100:1 |

## Development

```bash
npm test         # rules, game state machine, and an end-to-end SSE round
npm run dev      # Vite on :5173 (also run `node server.js`)
```

See `CLAUDE.md` for the architecture.
