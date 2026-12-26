import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

// Starts the real server and talks to it the way the browsers do: SSE streams + POST actions.
const PORT = 3900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;
let proc;

test.before(async () => {
  proc = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT), TURN_MS: '600', RESULT_MS: '800', DEALER_STEP_MS: '50' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { await fetch(`${base}/api/join-info`); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('server did not start');
});
test.after(() => proc.kill());

/** Minimal SSE reader: collects parsed `data:` messages. */
function stream(path) {
  const ac = new AbortController();
  const msgs = [];
  const waiters = [];
  (async () => {
    const res = await fetch(base + path, { signal: ac.signal });
    const dec = new TextDecoder();
    let buf = '';
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (line && !block.includes('event: ping')) { msgs.push(JSON.parse(line.slice(6))); waiters.splice(0).forEach((w) => w()); }
      }
    }
  })().catch(() => {});
  return {
    msgs,
    close: () => ac.abort(),
    until: async (pred, ms = 3000) => {
      const end = Date.now() + ms;
      for (;;) {
        const m = [...msgs].reverse().find(pred);
        if (m) return m;
        if (Date.now() > end) throw new Error('timed out waiting for message');
        await new Promise((r) => { waiters.push(r); setTimeout(r, 100); });
      }
    },
  };
}
const post = (body) => fetch(`${base}/api/player`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

test('table stream sends a snapshot; join and bet flow through SSE', async () => {
  const table = stream('/events/table');
  const phone = stream('/events/player?token=tok-a');
  const first = await table.until((m) => m.view === 'table');
  assert.equal(first.view, 'table');

  const j = await post({ t: 'join', token: 'tok-a', name: 'Ann' });
  assert.equal(j.ok, true);
  assert.equal(j.view.me.name, 'Ann');
  const mine = await phone.until((m) => m.view === 'player' && m.me?.name === 'Ann');
  assert.equal(mine.me.chips, 100);
  await table.until((m) => m.seats?.some((s) => s?.name === 'Ann'));

  assert.ok((await post({ t: 'bet', token: 'tok-a', main: 1000 })).error, 'oversized bet is rejected');
  assert.ok((await post({ t: 'bet', token: 'tok-a', main: 5, pp: 99 })).error, 'oversized side bet is rejected');
  await post({ t: 'leave', token: 'tok-a' }); // free the seat so it cannot hold up the next test's deal
  table.close(); phone.close();
});

test('plays a full round over SSE; the hole card never leaks before it is revealed', async () => {
  const table = stream('/events/table');
  const phone = stream('/events/player?token=tok-c');
  await post({ t: 'join', token: 'tok-c', name: 'Cy' });
  const ok = await post({ t: 'bet', token: 'tok-c', main: 5, pp: 1, t3: 1 });
  assert.equal(ok.error, undefined);
  // Either the round is over at once (a natural / dealer peek) or it is our turn.
  const dealt = await phone.until((m) => m.view === 'player' && m.hands?.length && m.phase !== 'betting');
  if (dealt.phase === 'insurance') { // the dealer shows an Ace: decline, then carry on
    assert.equal(dealt.dealer.cards[1], null, 'hole card hidden during insurance');
    assert.equal((await post({ t: 'insure', token: 'tok-c', take: false })).error, undefined);
    await phone.until((m) => m.view === 'player' && m.phase !== 'insurance' && m.round === dealt.round);
  }
  const now = [...phone.msgs].reverse().find((m) => m.view === 'player');
  if (now.phase === 'playing') {
    assert.equal(dealt.dealer.cards[1], null, 'player view hides the hole card');
    const t = await table.until((m) => m.phase === 'playing');
    assert.equal(t.dealer.cards[1], null, 'table view hides the hole card');
    const mine = await phone.until((m) => m.view === 'player' && m.moves);
    assert.ok(mine.moves.hit && mine.moves.stand);
    assert.equal((await post({ t: 'act', token: 'tok-c', move: 'stand' })).error, undefined);
  }
  const over = await phone.until((m) => m.view === 'player' && m.phase === 'showdown', 5000);
  assert.ok(over.dealer.cards.every(Boolean), 'dealer cards are all face-up at showdown');
  assert.ok(over.result && Number.isFinite(over.result.net));
  assert.ok(over.hands[0].result.outcome);
  table.close(); phone.close();
});

test('acting out of turn is rejected', async () => {
  assert.ok((await post({ t: 'act', token: 'tok-nobody', move: 'hit' })).error);
});

test('rejects bad requests and leaving works', async () => {
  assert.equal((await fetch(`${base}/events/player`)).status, 400);
  assert.ok((await post({ t: 'nope', token: 'x' })).error);
  await post({ t: 'join', token: 'tok-b', name: 'Bo' });
  const r = await post({ t: 'leave', token: 'tok-b' });
  assert.equal(r.left, true);
});
