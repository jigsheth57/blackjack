// Table state machine. Knows nothing about sockets; the server wires `onChange`.
import {
  newShoe, handValue, isBlackjack, isBust, dealerShouldHit, canSplitCards, describeHand,
  perfectPairs, plus3, settleSide, settleHand, insuranceCost, INSURANCE_PAYS, DECKS,
} from './rules.js';

export const MAX_SEATS = 8;
export const START_CHIPS = 100;
export const MIN_BET = 1;
export const MAX_BET = 100;
export const MAX_SIDE_BET = 25;
// The shoe persists across hands and is reshuffled once this many cards (or fewer) are left (~25%).
export const RESHUFFLE_AT = Math.floor(DECKS * 52 * 0.25);
// Total buy-ins per player: the starting stack counts as the first, so one top-up when broke.
export const MAX_BUYINS = 2;
const BET_MS = 30000;
const TURN_MS = Number(process.env.TURN_MS) || 20000;
const RESULT_MS = Number(process.env.RESULT_MS) || 10000;
const INSURANCE_MS = Number(process.env.INSURANCE_MS) || 10000;
const DEALER_STEP_MS = Number(process.env.DEALER_STEP_MS ?? 900);

const MOVES = ['hit', 'stand', 'double', 'split', 'surrender'];

export class Game {
  constructor(onChange, timing = {}) {
    this.onChange = onChange;
    this.t = { bet: BET_MS, insurance: INSURANCE_MS, turn: TURN_MS, result: RESULT_MS, dealerStep: DEALER_STEP_MS, ...timing };
    this.players = new Map(); // token -> player
    // Saved {chips, buyins} for players who left or dropped, found again by browser token or by IP address.
    this.ledgerToken = new Map();
    this.ledgerIp = new Map();
    this.phase = 'betting';   // betting | insurance | playing | dealer | showdown
    this.shoe = null;
    this.shuffles = 0;        // how many times the shoe has been shuffled (drives the table animation)
    this.round = 0;
    this.dealer = null;       // {cards, revealed}
    this.turn = null;         // {token, hand} while phase === 'playing'
    this.deadline = null;
    this.duration = null;
    this.timer = null;
    this.startBetting();
  }

  get seated() { return [...this.players.values()].sort((a, b) => a.seat - b.seat); }
  inRound() { return this.seated.filter((p) => p.inRound); }

  join(token, name, ip) {
    let p = this.players.get(token);
    name = String(name || '').trim().slice(0, 14) || 'Player';
    if (p) { p.connected = true; p.leaving = false; if (name) p.name = name; if (ip) p.ip = ip; this.changed(); return { ok: true, player: p }; }
    const used = new Set(this.seated.map((x) => x.seat));
    let seat = -1;
    for (let i = 0; i < MAX_SEATS; i++) if (!used.has(i)) { seat = i; break; }
    if (seat < 0) return { ok: false, error: 'Table is full (8 players max).' };
    // Buy-ins are remembered per browser token AND per IP address, so clearing site data does not
    // grant a fresh stack. If another seated player shares this IP (NAT / proxy), only the token counts.
    const clash = !!ip && this.seated.some((x) => x.ip === ip);
    const saved = [this.ledgerToken.get(token), !clash && ip ? this.ledgerIp.get(ip) : null]
      .filter(Boolean).sort((a, b) => b.buyins - a.buyins)[0];
    p = {
      token, name, seat, chips: saved ? saved.chips : START_CHIPS, buyins: saved ? saved.buyins : 1,
      ip: ip || null, ipTracked: !!ip && !clash, busted: false, connected: true, leaving: false,
      ...this.blankRound(),
    };
    this.players.set(token, p);
    if (this.phase === 'betting') this.topUpIfBroke(p);
    this.changed();
    return { ok: true, player: p };
  }

  blankRound() {
    return { bet: null, inRound: false, hands: [], side: null, sideResult: null, insurance: null, result: null };
  }

  disconnect(token) {
    const p = this.players.get(token);
    if (!p) return;
    p.connected = false;
    // Free the seat right away if they aren't part of the current hand.
    if (!p.inRound) this.remove(p);
    this.changed();
  }

  leave(token) {
    const p = this.players.get(token);
    if (!p) return;
    if (p.inRound) { p.leaving = true; p.connected = false; } else this.remove(p);
    this.changed();
  }

  remove(p) {
    const entry = { chips: p.chips, buyins: p.buyins };
    this.ledgerToken.set(p.token, entry);
    if (p.ipTracked && p.ip) this.ledgerIp.set(p.ip, entry);
    this.players.delete(p.token);
  }

  /** Broke players get a fresh stack while they have buy-ins left; after that they are out. */
  topUpIfBroke(p) {
    p.rebought = false;
    if (p.chips >= MIN_BET) { p.busted = false; return; }
    if (p.buyins < MAX_BUYINS) { p.chips = START_CHIPS; p.buyins++; p.rebought = true; p.busted = false; }
    else p.busted = true;
  }

  /** Main bet plus the two optional side bets (Perfect Pairs, 21+3). Returns an error string, or null. */
  placeBet(token, main, perfectPairsBet = 0, plus3Bet = 0) {
    const p = this.players.get(token);
    if (!p || this.phase !== 'betting') return 'Betting is closed.';
    if (p.busted) return `You are out of chips and all ${MAX_BUYINS} buy-ins are used.`;
    main = Math.floor(Number(main)); perfectPairsBet = Math.floor(Number(perfectPairsBet) || 0); plus3Bet = Math.floor(Number(plus3Bet) || 0);
    if (!(main >= MIN_BET && main <= MAX_BET)) return `Bet must be ${MIN_BET}-${MAX_BET}.`;
    if (!(perfectPairsBet >= 0 && perfectPairsBet <= MAX_SIDE_BET)) return `Perfect Pairs must be 0-${MAX_SIDE_BET}.`;
    if (!(plus3Bet >= 0 && plus3Bet <= MAX_SIDE_BET)) return `21+3 must be 0-${MAX_SIDE_BET}.`;
    if (main + perfectPairsBet + plus3Bet > p.chips) return 'Not enough chips.';
    p.bet = { main, pp: perfectPairsBet, t3: plus3Bet };
    this.changed();
    if (this.seated.every((x) => x.bet || !x.connected || x.busted)) this.deal();
    return null;
  }

  clearBet(token) {
    const p = this.players.get(token);
    if (p && this.phase === 'betting') { p.bet = null; this.changed(); }
  }

  /** hit | stand | double | split for the player whose turn it is. Returns an error string, or null. */
  act(token, move) {
    if (this.phase !== 'playing' || !this.turn || this.turn.token !== token) return 'It is not your turn.';
    if (!MOVES.includes(move)) return 'Unknown move.';
    const p = this.players.get(token), h = p.hands[this.turn.hand];
    if (move === 'hit') {
      h.cards.push(this.draw());
      this.settleAfterCard(h);
    } else if (move === 'stand') {
      h.done = true;
    } else if (move === 'surrender') {
      if (p.hands.length > 1 || h.fromSplit) return 'You cannot surrender after splitting.';
      if (h.cards.length !== 2) return 'You can only surrender on your first two cards.';
      h.surrendered = true; h.done = true;
    } else if (move === 'double') {
      if (h.cards.length !== 2) return 'You can only double on your first two cards.';
      if (p.chips < h.bet) return 'Not enough chips to double.';
      p.chips -= h.bet; h.bet *= 2; h.doubled = true;
      h.cards.push(this.draw());
      h.done = true;
    } else if (move === 'split') {
      if (p.hands.length > 1) return 'You can only split once.';
      if (!canSplitCards(h.cards)) return 'You can only split a pair.';
      if (p.chips < h.bet) return 'Not enough chips to split.';
      p.chips -= h.bet;
      const aces = h.cards[0].r === 14;
      const second = { cards: [h.cards.pop()], bet: h.bet, doubled: false, done: false, fromSplit: true, splitAces: aces };
      h.fromSplit = true; h.splitAces = aces;
      p.hands.push(second);
      for (const x of p.hands) { x.cards.push(this.draw()); this.settleAfterCard(x); }
    }
    this.advance();
    return null;
  }

  // ---- phases ----
  setTimer(ms, fn) {
    clearTimeout(this.timer);
    this.deadline = Date.now() + ms;
    this.duration = ms; // phase length, so clients can draw a progress bar
    this.timer = setTimeout(fn, ms);
  }

  clearTimer() { clearTimeout(this.timer); this.timer = null; this.deadline = null; this.duration = null; }

  reshuffle() { this.shoe = newShoe(); this.shuffles++; }
  draw() { if (!this.shoe.length) this.reshuffle(); return this.shoe.pop(); }

  /** A hand that reaches 21 or busts is finished; split aces take exactly one card. */
  settleAfterCard(h) {
    if (isBust(h.cards) || handValue(h.cards).total === 21) h.done = true;
    if (h.splitAces && h.cards.length >= 2) h.done = true;
  }

  startBetting() {
    this.phase = 'betting';
    this.dealer = null;
    this.turn = null;
    if (!this.shoe || this.shoe.length <= RESHUFFLE_AT) this.reshuffle();
    for (const p of [...this.players.values()]) {
      if (p.leaving || !p.connected) { this.remove(p); continue; }
      Object.assign(p, this.blankRound());
      this.topUpIfBroke(p);
    }
    this.setTimer(this.t.bet, () => this.deal());
    this.changed();
  }

  deal() {
    const bettors = this.seated.filter((p) => p.bet && p.connected);
    if (!bettors.length) { this.startBetting(); return; } // nobody bet: restart the clock
    this.round++;
    this.phase = 'playing';
    for (const p of this.seated) {
      if (p.bet && p.connected) {
        p.inRound = true;
        p.chips -= p.bet.main + p.bet.pp + p.bet.t3;
        p.hands = [{ cards: [], bet: p.bet.main, doubled: false, done: false, fromSplit: false }];
        p.side = { pp: p.bet.pp, t3: p.bet.t3 };
      } else { p.bet = null; p.inRound = false; p.hands = []; }
    }
    const players = this.inRound();
    this.dealer = { cards: [], revealed: false };
    // Casino order: one card to each player, dealer's upcard, a second card to each, dealer's hole card.
    for (const p of players) p.hands[0].cards.push(this.draw());
    this.dealer.cards.push(this.draw());
    for (const p of players) p.hands[0].cards.push(this.draw());
    this.dealer.cards.push(this.draw());

    // Side bets are judged on the initial deal and paid immediately.
    const up = this.dealer.cards[0];
    for (const p of players) {
      const first = p.hands[0].cards;
      const pp = settleSide(p.side.pp, perfectPairs(first));
      const t3 = settleSide(p.side.t3, plus3([...first, up]));
      p.sideResult = { pp, t3 };
      if (pp && pp.net > 0) p.chips += p.side.pp + pp.net; // stake back plus winnings
      if (t3 && t3.net > 0) p.chips += p.side.t3 + t3.net;
      if (isBlackjack(first)) p.hands[0].done = true;
    }

    // An Ace upcard offers insurance before the dealer peeks; otherwise go straight to the peek.
    if (up.r === 14) {
      this.phase = 'insurance';
      this.setTimer(this.t.insurance, () => this.resolveInsurance());
      this.changed();
      this.autoDeclineAway();
      return;
    }
    this.peekAndPlay();
  }

  /** Insurance: half the main bet, pays 2:1 if the dealer has blackjack. take=false declines. */
  insure(token, take) {
    const p = this.players.get(token);
    if (!p || this.phase !== 'insurance' || !p.inRound) return 'Insurance is not being offered.';
    if (p.insurance !== null) return null; // already decided
    if (take) {
      const cost = insuranceCost(p.bet.main);
      if (cost < 1) return 'Your bet is too small to insure.';
      if (p.chips < cost) return 'Not enough chips for insurance.';
      p.chips -= cost;
      p.insurance = cost;
    } else p.insurance = 0;
    this.changed();
    if (this.inRound().every((x) => x.insurance !== null)) this.resolveInsurance();
    return null;
  }

  autoDeclineAway() {
    for (const p of this.inRound()) if (!p.connected && p.insurance === null) p.insurance = 0;
    if (this.inRound().every((x) => x.insurance !== null)) this.resolveInsurance();
  }

  /** Settle insurance against the (still hidden) hole card, then peek and continue. */
  resolveInsurance() {
    if (this.phase !== 'insurance') return;
    const bj = isBlackjack(this.dealer.cards);
    for (const p of this.inRound()) {
      const stake = p.insurance || 0;
      if (!stake) continue;
      if (bj) p.chips += stake + stake * INSURANCE_PAYS; // stake back plus 2:1
      p.sideResult = { ...p.sideResult, ins: { label: bj ? 'Insurance wins' : 'Insurance lost', net: bj ? stake * INSURANCE_PAYS : -stake } };
    }
    this.phase = 'playing';
    this.peekAndPlay();
  }

  /** Dealer peek: with an Ace or ten-value upcard, a dealer blackjack ends the round before anyone acts. */
  peekAndPlay() {
    const players = this.inRound();
    const peek = handValue([this.dealer.cards[0]]).total >= 10 && isBlackjack(this.dealer.cards);
    if (peek) { for (const p of players) for (const h of p.hands) h.done = true; }
    this.changed();
    this.advance();
  }

  /** Move to the next hand that still needs a decision, or on to the dealer. */
  advance() {
    for (const p of this.inRound()) {
      const idx = p.hands.findIndex((h) => !h.done);
      if (idx < 0) continue;
      // A disconnected player does not hold the table up.
      if (!p.connected) { for (const h of p.hands) h.done = true; continue; }
      this.turn = { token: p.token, hand: idx };
      this.setTimer(this.t.turn, () => this.standAll(p.token));
      this.changed();
      return;
    }
    this.turn = null;
    this.startDealer();
  }

  standAll(token) {
    const p = this.players.get(token);
    if (!p || this.phase !== 'playing') return;
    for (const h of p.hands) h.done = true;
    this.advance();
  }

  startDealer() {
    this.clearTimer();
    this.phase = 'dealer';
    this.dealer.revealed = true;
    this.changed();
    this.timer = setTimeout(() => this.dealerStep(), this.t.dealerStep);
  }

  /** Dealer draws one card per step (so the table can animate it); stands on all 17s. */
  dealerStep() {
    const live = this.inRound().some((p) => p.hands.some((h) => !h.surrendered && !isBust(h.cards) && !isBlackjack(h.cards, h.fromSplit)));
    if (live && dealerShouldHit(this.dealer.cards)) {
      this.dealer.cards.push(this.draw());
      this.changed();
      this.timer = setTimeout(() => this.dealerStep(), this.t.dealerStep);
    } else this.showdown();
  }

  showdown() {
    this.phase = 'showdown';
    for (const p of this.inRound()) {
      let net = 0;
      for (const h of p.hands) {
        h.result = settleHand(h, this.dealer.cards);
        p.chips += h.bet + h.result.net;
        net += h.result.net;
      }
      const side = (p.sideResult?.pp?.net || 0) + (p.sideResult?.t3?.net || 0) + (p.sideResult?.ins?.net || 0);
      p.result = { net: net + side, handsNet: net, sideNet: side };
    }
    this.setTimer(this.t.result, () => this.startBetting());
    this.changed();
  }

  // ---- views (hidden info is stripped here, never on the client) ----
  changed() { this.onChange(); }

  /** Dealer's cards as the clients may see them: the hole card is null until it is revealed. */
  dealerCards() {
    if (!this.dealer) return null;
    return this.dealer.revealed ? this.dealer.cards : this.dealer.cards.map((c, i) => (i === 0 ? c : null));
  }

  dealerInfo() {
    if (!this.dealer) return null;
    const cards = this.dealerCards();
    const shown = cards.filter(Boolean);
    return {
      cards, revealed: this.dealer.revealed,
      total: shown.length ? handValue(shown).total : null,
      text: this.dealer.revealed ? describeHand(this.dealer.cards) : null,
    };
  }

  handView(p, h, i) {
    const active = this.phase === 'playing' && this.turn?.token === p.token && this.turn.hand === i;
    const { total, soft } = handValue(h.cards);
    return {
      cards: h.cards, bet: h.bet, doubled: h.doubled, surrendered: !!h.surrendered, total, soft, active, done: h.done,
      text: describeHand(h.cards), result: h.result || null,
    };
  }

  /** Which moves the player may make right now. */
  movesFor(p) {
    if (this.phase !== 'playing' || this.turn?.token !== p.token) return null;
    const h = p.hands[this.turn.hand];
    const first = h.cards.length === 2;
    return {
      hit: true, stand: true,
      double: first && p.chips >= h.bet,
      split: p.hands.length === 1 && canSplitCards(h.cards) && p.chips >= h.bet,
      surrender: first && p.hands.length === 1 && !h.fromSplit,
    };
  }

  tableView() {
    const seats = Array.from({ length: MAX_SEATS }, (_, i) => {
      const p = this.seated.find((x) => x.seat === i);
      if (!p) return null;
      let status = 'waiting';
      if (this.phase === 'betting') status = p.bet ? 'ready' : 'betting';
      else if (p.inRound && this.phase === 'insurance') status = p.insurance === null ? 'insuring' : 'waiting';
      else if (p.inRound) status = this.turn?.token === p.token ? 'acting' : p.hands.every((h) => h.done) ? 'done' : 'waiting';
      else status = 'sitting-out';
      if (p.busted) status = 'busted';
      return {
        seat: i, name: p.name, chips: p.chips, status, connected: p.connected,
        bet: p.inRound || p.bet ? p.bet : null,
        hands: p.inRound ? p.hands.map((h, k) => this.handView(p, h, k)) : [],
        side: p.inRound ? p.sideResult : null,
        result: this.phase === 'showdown' && p.result ? p.result : null,
      };
    });
    // Ranked by profit, not chip count: every buy-in put $START_CHIPS into play, so a player who rebought
    // has to win that back before counting as ahead. The most profitable player is the winner.
    const standings = this.seated.map((p) => ({ name: p.name, chips: p.chips, seat: p.seat, buyins: p.buyins, profit: p.chips - START_CHIPS * p.buyins }))
      .sort((a, b) => b.profit - a.profit || b.chips - a.chips || a.seat - b.seat);
    return {
      view: 'table', phase: this.phase, round: this.round, deadline: this.deadline, duration: this.duration,
      turnSeat: this.turn ? this.players.get(this.turn.token)?.seat ?? null : null,
      seats, standings, startChips: START_CHIPS,
      shoe: { decks: DECKS, total: DECKS * 52, left: this.shoe.length, reshuffleAt: RESHUFFLE_AT, shuffles: this.shuffles },
      dealer: this.dealerInfo(),
    };
  }

  playerView(token) {
    const p = this.players.get(token);
    if (!p) return null;
    const turnPlayer = this.turn ? this.players.get(this.turn.token) : null;
    return {
      view: 'player', phase: this.phase, deadline: this.deadline, duration: this.duration, round: this.round,
      me: { seat: p.seat, name: p.name, chips: p.chips, rebought: !!p.rebought, buyins: p.buyins, maxBuyins: MAX_BUYINS, busted: !!p.busted },
      bet: p.bet, inRound: p.inRound,
      hands: p.inRound ? p.hands.map((h, k) => this.handView(p, h, k)) : [],
      moves: this.movesFor(p),
      turn: turnPlayer ? { name: turnPlayer.name, seat: turnPlayer.seat, mine: turnPlayer.token === token } : null,
      side: p.inRound ? p.sideResult : null,
      insurance: this.phase === 'insurance' && p.inRound ? { cost: insuranceCost(p.bet.main), decided: p.insurance !== null, taken: p.insurance || 0, canAfford: p.chips >= insuranceCost(p.bet.main) && insuranceCost(p.bet.main) >= 1 } : null,
      result: this.phase === 'showdown' && p.inRound ? p.result : null,
      dealer: this.dealerInfo(),
      limits: { minBet: MIN_BET, maxBet: MAX_BET, maxSide: MAX_SIDE_BET },
    };
  }
}
