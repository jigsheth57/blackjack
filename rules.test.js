import test from 'node:test';
import assert from 'node:assert/strict';
import { handValue, isBlackjack, dealerShouldHit, canSplitCards, perfectPairs, plus3, settleSide, settleHand, newShoe, describeHand, insuranceCost } from './rules.js';

const C = (str) => str.split(' ').map((x) => {
  const s = x.slice(-1), r = x.slice(0, -1);
  return { r: { J: 11, Q: 12, K: 13, A: 14 }[r] || Number(r), s };
});

test('shoe has 6 full decks', () => {
  const shoe = newShoe();
  assert.equal(shoe.length, 312);
  assert.equal(shoe.filter((c) => c.r === 14 && c.s === 'S').length, 6);
});

test('hand values and soft aces', () => {
  assert.deepEqual(handValue(C('AS 9H')), { total: 20, soft: true });
  assert.deepEqual(handValue(C('AS AH 9D')), { total: 21, soft: true });
  assert.deepEqual(handValue(C('AS 9H 5D')), { total: 15, soft: false });
  assert.deepEqual(handValue(C('KS QH 5D')), { total: 25, soft: false });
  assert.equal(describeHand(C('AS 6H')), 'Soft 17');
  assert.equal(describeHand(C('KS QH 5D')), 'Bust (25)');
});

test('blackjack is two-card 21, never after a split', () => {
  assert.ok(isBlackjack(C('AS KH')));
  assert.ok(!isBlackjack(C('AS KH'), true));
  assert.ok(!isBlackjack(C('7S 7H 7D')));
});

test('dealer stands on all 17s, hits 16', () => {
  assert.ok(dealerShouldHit(C('10S 6H')));
  assert.ok(!dealerShouldHit(C('AS 6H')));
  assert.ok(!dealerShouldHit(C('10S 7H')));
});

test('split needs equal values', () => {
  assert.ok(canSplitCards(C('8S 8H')));
  assert.ok(canSplitCards(C('KS QH')));
  assert.ok(!canSplitCards(C('9S 8H')));
});

test('Perfect Pairs', () => {
  assert.equal(perfectPairs(C('8S 8S')).kind, 'perfect');
  assert.equal(perfectPairs(C('8H 8D')).kind, 'colored');
  assert.equal(perfectPairs(C('8S 8H')).kind, 'mixed');
  assert.equal(perfectPairs(C('8S 9S')), null);
  assert.equal(perfectPairs(C('8S 8S')).pays, 25);
});

test('21+3', () => {
  assert.equal(plus3(C('5S 5S 5S')).kind, 'suitedTrips');
  assert.equal(plus3(C('5S 5H 5D')).kind, 'trips');
  assert.equal(plus3(C('5S 6S 7S')).kind, 'straightFlush');
  assert.equal(plus3(C('5S 6H 7S')).kind, 'straight');
  assert.equal(plus3(C('AS 2H 3S')).kind, 'straight');
  assert.equal(plus3(C('QS KH AS')).kind, 'straight');
  assert.equal(plus3(C('KS AH 2S')), null, 'no wrap-around');
  assert.equal(plus3(C('2S 9S KS')).kind, 'flush');
  assert.equal(plus3(C('2S 9H KS')), null);
  assert.equal(plus3(C('5S 5H 6D')), null, 'a pair is not a win');
});

test('side bet settlement', () => {
  assert.deepEqual(settleSide(0, null), null);
  assert.deepEqual(settleSide(10, plus3(C('5S 5H 5D'))), { label: 'Three of a Kind', net: 300 });
  assert.deepEqual(settleSide(10, null), { label: 'No win', net: -10 });
});

test('insurance cost and surrender settlement', () => {
  assert.equal(insuranceCost(10), 5);
  assert.equal(insuranceCost(5), 2);
  assert.equal(insuranceCost(1), 0);
  assert.deepEqual(settleHand({ cards: C('10S 6H'), bet: 10, surrendered: true }, C('10S 9D')), { outcome: 'surrender', net: -5 });
  assert.deepEqual(settleHand({ cards: C('10S 6H'), bet: 5, surrendered: true }, C('10S 9D')), { outcome: 'surrender', net: -3 });
});

test('main bet settlement', () => {
  const h = (cards, bet = 10, fromSplit = false) => ({ cards: C(cards), bet, fromSplit });
  assert.deepEqual(settleHand(h('AS KH'), C('10S 9H')), { outcome: 'blackjack', net: 15 });
  assert.deepEqual(settleHand(h('AS KH', 5), C('10S 9H')), { outcome: 'blackjack', net: 7 }, '3:2 rounds down');
  assert.deepEqual(settleHand(h('AS KH'), C('AH QD')), { outcome: 'push', net: 0 }, 'BJ vs BJ pushes');
  assert.deepEqual(settleHand(h('10S 5H 8D'), C('10S 9H')), { outcome: 'bust', net: -10 });
  assert.deepEqual(settleHand(h('10S 9H'), C('10S 6H 9D')), { outcome: 'win', net: 10 }, 'dealer busts');
  assert.deepEqual(settleHand(h('10S 9H'), C('10S 9D')), { outcome: 'push', net: 0 });
  assert.deepEqual(settleHand(h('10S 8H'), C('10S 9D')), { outcome: 'lose', net: -10 });
  assert.deepEqual(settleHand(h('7S 7H 7D'), C('AS KD')), { outcome: 'lose', net: -10 }, 'dealer blackjack beats 21');
  assert.deepEqual(settleHand(h('AS KH', 10, true), C('10S 9D')), { outcome: 'win', net: 10 }, 'split 21 is just a win');
  assert.deepEqual(settleHand(h('5S 6H', 20), C('10S 9D')), { outcome: 'lose', net: -20 }, 'doubled bet counts double');
});
