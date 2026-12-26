import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from './game.js';

const C = (str) => str.split(' ').map((x) => {
  const s = x.slice(-1), r = x.slice(0, -1);
  return { r: { J: 11, Q: 12, K: 13, A: 14 }[r] || Number(r), s };
});
const fast = { bet: 60000, turn: 60000, result: 60000, dealerStep: 1 };

/** Table with one player 'a' who has bet; the shoe is rigged so cards come out in the order given. */
function rig(cards, { main = 10, pp = 0, t3 = 0, timing = fast } = {}) {
  const g = new Game(() => {}, timing);
  g.join('a', 'Ann');
  g.shoe = [...Array(60)].map(() => C('2C')[0]).concat(C(cards).reverse()); // pop() takes from the end
  assert.equal(g.placeBet('a', main, pp, t3), null);
  return g;
}
const stop = (g) => clearTimeout(g.timer);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// deal order: player, dealer up, player, dealer hole, then draws

test('natural blackjack pays 3:2 and skips the player turn', async () => {
  const g = rig('AS 9H KS 8D'); // player A,K; dealer 9,8 (17)
  assert.equal(g.phase, 'dealer');
  await wait(30);
  assert.equal(g.phase, 'showdown');
  assert.equal(g.players.get('a').chips, 100 + 15);
  assert.equal(g.players.get('a').hands[0].result.outcome, 'blackjack');
  stop(g);
});

test('the hole card is hidden while the player acts', () => {
  const g = rig('10S 9H 7D KC');
  assert.equal(g.phase, 'playing');
  for (const v of [g.tableView(), g.playerView('a')]) {
    assert.equal(v.dealer.cards[1], null);
    assert.deepEqual(v.dealer.cards[0], { r: 9, s: 'H' });
  }
  assert.ok(!JSON.stringify(g.tableView()).includes('"r":13'), 'hole card rank is not on the wire');
  stop(g);
});

test('hit and bust loses the bet; dealer does not draw when everyone busted', async () => {
  const g = rig('10S 6H 6D 5C KH'); // player 10,6 -> hits K = bust; dealer 6,5 would hit
  assert.equal(g.act('a', 'hit'), null);
  await wait(30);
  const p = g.players.get('a');
  assert.equal(g.phase, 'showdown');
  assert.equal(g.dealer.cards.length, 2, 'dealer showed cards but did not draw');
  assert.equal(p.chips, 90);
  stop(g);
});

test('dealer draws to 17 and stands on soft 17', async () => {
  const g = rig('10S 6H 10D AC 6S'); // dealer 6, A = soft 17 -> stands
  g.act('a', 'stand');
  await wait(30);
  assert.equal(g.dealer.cards.length, 2);
  assert.equal(g.players.get('a').hands[0].result.outcome, 'win');
  assert.equal(g.players.get('a').chips, 110);
  stop(g);
});

test('double takes one card and doubles the stake', async () => {
  const g = rig('5S 10H 6D 6C 10S 7H'); // player 5,6 doubles on 10 -> 21; dealer 10,6 draws 7 -> 23 bust
  assert.deepEqual(g.playerView('a').moves, { hit: true, stand: true, double: true, split: false, surrender: true });
  assert.equal(g.act('a', 'double'), null);
  await wait(30);
  const p = g.players.get('a');
  assert.equal(p.hands[0].bet, 20);
  assert.equal(p.chips, 120);
  stop(g);
});

test('cannot double or split without the chips', () => {
  const g = rig('8S 10H 8D 6C', { main: 60 }); // chips 100, bet 60: 40 left, cannot cover another 60
  assert.deepEqual(g.playerView('a').moves, { hit: true, stand: true, double: false, split: false, surrender: true });
  assert.ok(g.act('a', 'double'));
  assert.ok(g.act('a', 'split'));
  stop(g);
});

test('split makes two hands, each with its own bet; split aces get one card', async () => {
  const g = rig('8S 10H 8D 7C 3H 10D', { main: 10 }); // split 8s: hands 8+3, 8+10
  assert.equal(g.playerView('a').moves.split, true);
  assert.equal(g.act('a', 'split'), null);
  const p = g.players.get('a');
  assert.equal(p.hands.length, 2);
  assert.equal(p.chips, 80);
  assert.equal(g.turn.hand, 0);
  g.act('a', 'stand'); g.act('a', 'stand');
  await wait(30);
  assert.equal(g.phase, 'showdown'); // dealer 17: 11 loses, 18 wins
  assert.equal(p.chips, 80 + 20);
  stop(g);

  const a = rig('AS 10H AD 7C 9H KD');
  assert.equal(a.act('a', 'split'), null);
  assert.ok(a.players.get('a').hands.every((h) => h.done), 'split aces: one card each, then done');
  await wait(30);
  assert.equal(a.phase, 'showdown');
  assert.notEqual(a.players.get('a').hands[0].result.outcome, 'blackjack', '21 after a split is not a blackjack');
  stop(a);
});

test('dealer peek: dealer blackjack ends the round, player blackjack pushes', async () => {
  const g = rig('10S KH 9D AC'); // dealer K,A: ten upcard, so no insurance, straight to the peek
  await wait(30);
  assert.equal(g.phase, 'showdown');
  assert.equal(g.players.get('a').chips, 90);
  stop(g);
  const p = rig('AS AH KD KC'); // dealer Ace upcard: insurance is offered first
  assert.equal(p.phase, 'insurance');
  p.insure('a', false);
  await wait(30);
  assert.equal(p.players.get('a').chips, 100);
  stop(p);
});

test('side bets pay on the deal, even when the hand later busts', async () => {
  // player 8H 8D (colored pair 12:1); dealer up 8S: 8H 8D 8S = trips 30:1
  const g = rig('8H 8S 8D 9C 10H', { main: 10, pp: 5, t3: 5 });
  const p = g.players.get('a');
  assert.equal(p.sideResult.pp.net, 60);
  assert.equal(p.sideResult.t3.net, 150);
  assert.equal(p.chips, 100 - 20 + 5 + 60 + 5 + 150);
  g.act('a', 'hit'); // 8+8+10 = 26, bust
  g.act('a', 'stand');
  await wait(30);
  assert.equal(p.chips, 100 - 20 + 5 + 60 + 5 + 150 - 0);
  assert.equal(p.result.net, -10 + 60 + 150);
  stop(g);
});

test('bet validation', () => {
  const g = new Game(() => {}, fast);
  g.join('a', 'Ann'); g.join('b', 'Bo');
  assert.ok(g.placeBet('a', 0));
  assert.ok(g.placeBet('a', 101));
  assert.ok(g.placeBet('a', 90, 20));
  assert.ok(g.placeBet('a', 10, 26));
  assert.equal(g.placeBet('a', 10, 5, 5), null);
  assert.equal(g.phase, 'betting', 'waits for the other seated player');
  stop(g);
});

test('a timed-out turn auto-stands', async () => {
  const g = rig('10S 9H 7D KC', { timing: { ...fast, turn: 20 } });
  await wait(120);
  assert.notEqual(g.phase, 'playing');
  stop(g);
});

test('only the active player can act', () => {
  const g = new Game(() => {}, fast);
  g.join('a', 'Ann'); g.join('b', 'Bo');
  g.shoe = [...Array(60)].map(() => C('2C')[0]).concat(C('10S 10H 9H 7D 8S KC').reverse());
  g.placeBet('a', 5); g.placeBet('b', 5);
  assert.equal(g.turn.token, 'a');
  assert.ok(g.act('b', 'hit'), 'b must wait');
  g.act('a', 'stand');
  assert.equal(g.turn.token, 'b');
  assert.equal(g.playerView('b').turn.mine, true);
  assert.equal(g.playerView('a').turn.name, 'Bo');
  stop(g);
});

test('insurance is only offered on an Ace upcard', () => {
  const g = rig('10S 9H 7D KC');
  assert.equal(g.phase, 'playing');
  assert.ok(g.insure('a', true));
  stop(g);
});

test('insurance wins 2:1 when the dealer has blackjack (main bet loses)', async () => {
  const g = rig('10S AH 9D KC', { main: 10 }); // dealer A,K
  assert.equal(g.phase, 'insurance');
  assert.deepEqual(g.playerView('a').insurance, { cost: 5, decided: false, taken: 0, canAfford: true });
  assert.equal(g.tableView().dealer.cards[1], null, 'hole card still hidden while insurance is offered');
  assert.equal(g.insure('a', true), null);
  await wait(30);
  const p = g.players.get('a');
  assert.equal(g.phase, 'showdown');
  assert.equal(p.chips, 100, 'lose 10 main, win 10 on 5 insurance at 2:1');
  assert.equal(p.result.net, 0);
  assert.equal(p.sideResult.ins.net, 10);
  stop(g);
});

test('insurance is lost when the dealer has no blackjack, and play continues', () => {
  const g = rig('10S AH 9D 6C', { main: 10 }); // dealer A,6
  g.insure('a', true);
  assert.equal(g.phase, 'playing');
  assert.equal(g.players.get('a').chips, 85);
  assert.equal(g.players.get('a').sideResult.ins.net, -5);
  stop(g);
});

test('insurance: odd tiny bets cannot insure; declining and timeout both continue', async () => {
  const g = rig('10S AH 9D 6C', { main: 1 });
  assert.equal(g.playerView('a').insurance.canAfford, false);
  assert.ok(g.insure('a', true));
  assert.equal(g.insure('a', false), null);
  assert.equal(g.phase, 'playing');
  stop(g);
  const t = rig('10S AH 9D 6C', { timing: { ...fast, insurance: 20 } });
  assert.equal(t.phase, 'insurance');
  await wait(120);
  assert.equal(t.phase, 'playing', 'no answer counts as declining');
  assert.equal(t.players.get('a').chips, 90);
  stop(t);
});

test('late surrender returns half the bet and ends the hand', async () => {
  const g = rig('10S 9H 6D KC', { main: 10 });
  assert.equal(g.playerView('a').moves.surrender, true);
  assert.equal(g.act('a', 'surrender'), null);
  await wait(30);
  const p = g.players.get('a');
  assert.equal(g.dealer.cards.length, 2, 'dealer does not draw against a surrendered hand');
  assert.equal(p.hands[0].result.outcome, 'surrender');
  assert.equal(p.chips, 95);
  stop(g);
  const odd = rig('10S 9H 6D KC', { main: 5 });
  odd.act('a', 'surrender');
  await wait(30);
  assert.equal(odd.players.get('a').chips, 97, 'odd bet: the house keeps the extra chip');
  stop(odd);
});

test('surrender is not available after hitting or splitting', () => {
  const g = rig('8S 9H 8D 6C 2D', { main: 10 });
  assert.equal(g.act('a', 'split'), null);
  assert.equal(g.playerView('a').moves.surrender, false);
  assert.ok(g.act('a', 'surrender'));
  stop(g);
  const h = rig('2S 9H 3D 6C 2D 2H');
  g.act && h.act('a', 'hit');
  assert.equal(h.playerView('a').moves.surrender, false);
  assert.ok(h.act('a', 'surrender'));
  stop(h);
});

test('standings rank by profit after buy-ins, not by chip count', () => {
  const g = new Game(() => {}, fast);
  g.join('a', 'Ann'); g.join('b', 'Bo'); g.join('c', 'Cy');
  const A = g.players.get('a'), B = g.players.get('b'), Cc = g.players.get('c');
  A.chips = 150; A.buyins = 2; // rebought: $200 put in, so down $50 despite the biggest stack
  B.chips = 90;                // one buy-in, down $10
  Cc.chips = 130;              // one buy-in, up $30
  const s = g.tableView().standings;
  stop(g);
  assert.deepEqual(s.map((x) => x.name), ['Cy', 'Bo', 'Ann']);
  assert.deepEqual(s.map((x) => x.profit), [30, -10, -50]);
  assert.equal(s[2].buyins, 2);
});
