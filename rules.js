// Pure blackjack logic: shoe, hand values, dealer rule, side bets, settlement. No state, no I/O.
import { randomInt } from 'node:crypto';

export const SUITS = ['S', 'H', 'D', 'C'];
export const DECKS = 6;
export const BLACKJACK_PAYS = 1.5; // 3:2, rounded down to whole chips
export const INSURANCE_PAYS = 2;   // 2:1, offered when the dealer shows an Ace; costs half the main bet

/** Insurance stake: half the main bet, rounded down (0 means the bet is too small to insure). */
export const insuranceCost = (bet) => Math.floor(bet / 2);

// Side bets ("bonus play"). Both are judged on the initial deal and paid immediately.
export const PERFECT_PAIRS_PAYS = { mixed: 5, colored: 12, perfect: 25 };
export const PLUS3_PAYS = { flush: 5, straight: 10, trips: 30, straightFlush: 40, suitedTrips: 100 };
export const PERFECT_PAIRS_NAME = { mixed: 'Mixed Pair', colored: 'Colored Pair', perfect: 'Perfect Pair' };
export const PLUS3_NAME = { flush: 'Flush', straight: 'Straight', trips: 'Three of a Kind', straightFlush: 'Straight Flush', suitedTrips: 'Suited Trips' };

export function newShoe(decks = DECKS) {
  const shoe = [];
  for (let d = 0; d < decks; d++) for (const s of SUITS) for (let r = 2; r <= 14; r++) shoe.push({ r, s });
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

/** Blackjack value of one card: 2-10 face value, J/Q/K = 10, Ace = 11 (reduced to 1 in handValue). */
export const cardValue = (c) => (c.r === 14 ? 11 : c.r >= 10 ? 10 : c.r);
const isRed = (c) => c.s === 'H' || c.s === 'D';

/** {total, soft}: aces count 11 and drop to 1 as needed. `soft` = an ace is still counted as 11. */
export function handValue(cards) {
  let total = 0, aces = 0;
  for (const c of cards) { total += cardValue(c); if (c.r === 14) aces++; }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

/** A natural: exactly two cards making 21 on a hand that did not come from a split. */
export const isBlackjack = (cards, fromSplit = false) => !fromSplit && cards.length === 2 && handValue(cards).total === 21;
export const isBust = (cards) => handValue(cards).total > 21;

/** Dealer stands on every 17, soft ones included. */
export const dealerShouldHit = (cards) => handValue(cards).total < 17;

/** A pair may be split when both cards have the same blackjack value (K-Q counts, like most casinos). */
export const canSplitCards = (cards) => cards.length === 2 && cardValue(cards[0]) === cardValue(cards[1]);

export function describeHand(cards) {
  const { total, soft } = handValue(cards);
  if (total > 21) return `Bust (${total})`;
  if (isBlackjack(cards)) return 'Blackjack';
  return soft && total < 21 ? `Soft ${total}` : String(total);
}

// ---- side bets ----

/** Perfect Pairs on the player's first two cards. Returns {kind, label, pays} or null. */
export function perfectPairs(cards) {
  const [a, b] = cards;
  if (!a || !b || a.r !== b.r) return null;
  const kind = a.s === b.s ? 'perfect' : isRed(a) === isRed(b) ? 'colored' : 'mixed';
  return { kind, label: PERFECT_PAIRS_NAME[kind], pays: PERFECT_PAIRS_PAYS[kind] };
}

/** 21+3: the player's two cards plus the dealer's upcard read as a three-card poker hand. */
export function plus3(cards) {
  if (cards.length !== 3) return null;
  const rs = cards.map((c) => c.r).sort((x, y) => x - y);
  const flush = cards.every((c) => c.s === cards[0].s);
  const trips = rs[0] === rs[2];
  const run = new Set(rs).size === 3 && (rs[2] - rs[0] === 2 || (rs[2] === 14 && rs[0] === 2 && rs[1] === 3)); // A-2-3 low; Q-K-A high
  const qka = rs[0] === 12 && rs[1] === 13 && rs[2] === 14;
  const straight = run || qka;
  let kind = null;
  if (trips && flush) kind = 'suitedTrips';
  else if (straight && flush) kind = 'straightFlush';
  else if (trips) kind = 'trips';
  else if (straight) kind = 'straight';
  else if (flush) kind = 'flush';
  return kind ? { kind, label: PLUS3_NAME[kind], pays: PLUS3_PAYS[kind] } : null;
}

/** Net result of a side bet: win `stake * pays`, or lose the stake. Returns {label, net} (null if no bet). */
export function settleSide(stake, hit) {
  if (!stake) return null;
  return hit ? { label: hit.label, net: stake * hit.pays } : { label: 'No win', net: -stake };
}

// ---- main bet ----

/**
 * Settle one finished hand against the finished dealer hand.
 * hand = {cards, bet, fromSplit}. Returns {outcome, net}; the chips to give back are `bet + net`.
 * Outcomes: blackjack | win | lose | push | bust | surrender.
 * A surrendered hand (late surrender) forfeits half the bet, rounded against the player.
 */
export function settleHand(hand, dealerCards) {
  const { bet, cards, fromSplit } = hand;
  if (hand.surrendered) return { outcome: 'surrender', net: -Math.ceil(bet / 2) };
  const me = handValue(cards).total, dealer = handValue(dealerCards).total;
  const bj = isBlackjack(cards, fromSplit), dealerBj = isBlackjack(dealerCards);
  if (me > 21) return { outcome: 'bust', net: -bet };
  if (bj && dealerBj) return { outcome: 'push', net: 0 };
  if (bj) return { outcome: 'blackjack', net: Math.floor(bet * BLACKJACK_PAYS) };
  if (dealerBj) return { outcome: 'lose', net: -bet };
  if (dealer > 21 || me > dealer) return { outcome: 'win', net: bet };
  if (me === dealer) return { outcome: 'push', net: 0 };
  return { outcome: 'lose', net: -bet };
}
