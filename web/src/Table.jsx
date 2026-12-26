import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import Aurora from './components/reactbits/Aurora.jsx';
import Particles from './components/reactbits/Particles.jsx';
import ShinyText from './components/reactbits/ShinyText.jsx';
import CountUp from './components/reactbits/CountUp/CountUp.jsx';
import { Hand } from './lib/Cards.jsx';
import { useEventStream, useCountdown, money, reducedMotion } from './lib/live.js';

const PHASE = { betting: 'Place your bets', insurance: 'Dealer shows an Ace: Insurance?', playing: 'Players act: Hit, Stand, Double, Split or Surrender', dealer: 'Dealer plays', showdown: 'Showdown' };
const STATUS = { betting: 'Betting', ready: 'Bet placed', waiting: 'Waiting', insuring: 'Insurance?', acting: 'ACTING', done: 'Done', 'sitting-out': 'Sitting out', busted: 'Out' };
const OUTCOME = { win: 'WIN', lose: 'LOSE', push: 'PUSH', bust: 'BUST', blackjack: 'BLACKJACK', surrender: 'SURRENDER' };

const Chips = ({ value, className }) => (
  <CountUp className={className} to={value} from={value} prefix="$" duration={0.9} trigger="load" />
);

function Coin({ label, amt, cls, text }) {
  const ref = useRef(null), had = useRef(amt > 0);
  useLayoutEffect(() => {
    if (amt > 0 && !had.current) gsap.fromTo(ref.current, { scale: 0, y: -28, rotation: -120 }, { scale: 1, y: 0, rotation: 0, duration: 0.55, ease: 'back.out(2)' });
    had.current = amt > 0;
  }, [amt]);
  return (
    <div className={`bet ${cls}${amt > 0 ? ' has' : ''}`}>
      <div className="coin" ref={ref}>{text != null ? text : amt > 0 ? '$' + amt : '–'}</div>
      <small>{label}</small>
    </div>
  );
}

/** Pops a short label over a plate, e.g. a side-bet win or BUST. */
function Pop({ text, tone }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const t = gsap.fromTo(ref.current, { scale: 0.3, opacity: 0, y: 8 }, { scale: 1, opacity: 1, y: 0, duration: 0.45, ease: 'back.out(2.4)' });
    return () => t.kill();
  }, [text]);
  return <span className={'pop ' + (tone || '')} ref={ref}>{text}</span>;
}

/** One blackjack hand on a seat: cards, total badge, bet, and the result once settled. */
function SeatHand({ h, split }) {
  const r = h.result;
  return (
    <div className={'shand' + (h.active ? ' active' : '') + (r ? ' ' + r.outcome : '')}>
      <Hand cards={h.cards} />
      <div className="line">
        <span className={'total' + (h.total > 21 ? ' bust' : '')}>{h.total > 21 ? 'BUST' : h.cards.length === 2 && h.total === 21 && !split ? 'BJ' : h.soft && h.total < 21 ? `${h.total - 10}/${h.total}` : h.total}</span>
        <span className="hb">${h.bet}{h.doubled ? ' ×2' : ''}</span>
        {r && <span className={'net ' + (r.net > 0 ? 'pos' : r.net < 0 ? 'neg' : '')}>{r.outcome === 'bust' ? '' : OUTCOME[r.outcome] + ' '}{money(r.net)}</span>}
      </div>
    </div>
  );
}

function Seat({ s, i }) {
  const ang = Math.PI * (0.95 - (0.9 * i) / 7); // seats sit on an arc around the lower half of the table
  const style = { left: 50 + 41 * Math.cos(ang) + '%', top: 10 + 72 * Math.sin(ang) + '%' };
  const plate = useRef(null);
  const won = !!(s && s.result && s.result.net > 0);
  useLayoutEffect(() => {
    if (!won || !plate.current) return;
    const t = gsap.fromTo(plate.current, { scale: 1 }, { scale: 1.07, yoyo: true, repeat: 3, duration: 0.28, ease: 'sine.inOut' });
    return () => t.kill();
  }, [won]);

  if (!s) return <div className="seat empty" style={style}><div className="plate"><div className="name">Seat {i + 1}</div></div></div>;
  const bt = s.bet || { main: 0, pp: 0, t3: 0 };
  const sd = s.side || {};
  const split = s.hands.length > 1;
  const r = s.result;
  return (
    <div className={`seat ${s.status}${won ? ' win' : ''}`} style={style}>
      <div className="plate" ref={plate}>
        <div className="name">{s.name}{s.connected ? '' : ' (away)'}</div>
        <Chips className="chips" value={s.chips} />
        {s.hands.map((h, k) => <SeatHand key={k} h={h} split={split} />)}
        {/* chips are shown while betting; once cards are out the bet moves into the hand line to keep plates compact */}
        {!s.hands.length && (
          <div className="bets">
            <Coin label="Bet" amt={bt.main} cls="ante" />
            <Coin label="Perfect Pairs" amt={bt.pp} cls="pp" />
            <Coin label="21+3" amt={bt.t3} cls="t3" />
          </div>
        )}
        {(sd.pp || sd.t3 || sd.ins) && (
          <div className="sides">
            {sd.pp && <Pop key={'pp' + sd.pp.label} text={`PP: ${sd.pp.label} ${money(sd.pp.net)}`} tone={sd.pp.net > 0 ? 'pos' : 'neg'} />}
            {sd.ins && <Pop key={'in' + sd.ins.label} text={`${sd.ins.label} ${money(sd.ins.net)}`} tone={sd.ins.net > 0 ? 'pos' : 'neg'} />}
            {sd.t3 && <Pop key={'t3' + sd.t3.label} text={`21+3: ${sd.t3.label} ${money(sd.t3.net)}`} tone={sd.t3.net > 0 ? 'pos' : 'neg'} />}
          </div>
        )}
        {!r && <div className="status">{STATUS[s.status]}</div>}
        {r && <div className="res">Total <span className={'net ' + (r.net > 0 ? 'pos' : r.net < 0 ? 'neg' : '')}>{money(r.net)}</span></div>}
      </div>
    </div>
  );
}

/** Ranked list; rows glide to their new position (FLIP) when the order changes. */
function Standings({ rows }) {
  const ref = useRef(null), prev = useRef(new Map());
  useLayoutEffect(() => {
    ref.current.querySelectorAll('li[data-k]').forEach((li) => {
      const top = li.offsetTop, p = prev.current.get(li.dataset.k);
      if (p === undefined) gsap.from(li, { opacity: 0, x: 24, duration: 0.45 });
      else if (p !== top) gsap.fromTo(li, { y: p - top }, { y: 0, duration: 0.7, ease: 'power3.out' });
      prev.current.set(li.dataset.k, top);
    });
  });
  return (
    <ol className="standings" ref={ref}>
      {rows.length === 0 && <li className="none">Waiting for players…</li>}
      {rows.map((p, i) => (
        <li key={p.seat} data-k={p.seat}>
          <span className="rank">{i + 1}</span>
          <span className="nm">{p.name}{p.buyins > 1 && <small className="bi" title="Total buy-ins">{p.buyins} buy-ins</small>}</span>
          <Chips className="amt" value={p.chips} />
          <span className={'dl ' + (p.profit > 0 ? 'pos' : p.profit < 0 ? 'neg' : '')}>{p.profit ? (p.profit > 0 ? '+' : '-') + Math.abs(p.profit) : '0'}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The shoe's reshuffle show (GSAP): the outer decks lift and riffle into one stack, the stack
 * bursts into a wide card arc, then everything sweeps back into the three decks while a light
 * sweeps across the felt.
 */
function playShuffle(root) {
  const decks = [...root.querySelectorAll('.deck')];
  const layer = root.querySelector('.fx');
  const label = root.querySelector('.shuffle-label');
  const sweep = root.closest('.felt')?.querySelector('.felt-sweep');
  gsap.set(decks, { clearProps: 'all' });
  layer.replaceChildren();

  const L = layer.getBoundingClientRect();
  const C = decks.map((d) => { const r = d.getBoundingClientRect(); return { x: r.left - L.left + r.width / 2, y: r.top - L.top + r.height / 2 }; });
  const mid = { x: C.reduce((s, c) => s + c.x, 0) / C.length, y: C.reduce((s, c) => s + c.y, 0) / C.length }; // centre of the stack
  const N = 30, side = (i) => ({ x: mid.x + (i % 2 ? 44 : -44), y: mid.y }); // the pile is cut in two
  const cards = Array.from({ length: N }, () => { const el = document.createElement('div'); el.className = 'fxcard'; layer.append(el); return el; });
  gsap.set(cards, { xPercent: -50, yPercent: -50, x: mid.x, y: mid.y, opacity: 0, rotation: 0 });
  const rnd = gsap.utils.random;

  const tl = gsap.timeline({ onComplete: () => { layer.replaceChildren(); gsap.set(decks, { clearProps: 'all' }); } });
  tl.to(label, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out' }, 0)
    .fromTo(sweep, { left: '-40%', opacity: 1 }, { left: '110%', duration: 1.6, ease: 'power2.inOut' }, 0.1)
    .to(sweep, { opacity: 0, duration: 0.2 }, 1.7)
    .to(decks, { opacity: 0.3, duration: 0.2 }, 0)
    // 1. the pile is cut: cards peel off to the left and right
    .to(cards, { opacity: 1, duration: 0.08, stagger: 0.008 }, 0.1)
    .to(cards, { y: (i) => side(i).y - (i % 4) * 3, x: (i) => side(i).x, rotation: (i) => (i % 2 ? 1 : -1) * 22, duration: 0.4, ease: 'power2.out' }, 0.2)
    // 2. riffle: the two halves interleave into the middle stack
    .to(cards, { x: mid.x, y: (i) => mid.y - i * 0.5, rotation: () => rnd(-3, 3), duration: 0.3, ease: 'power2.in', stagger: 0.02 }, 0.65)
    // 3. burst into a wide arc across the felt
    .to(cards, { x: (i) => mid.x + (i - N / 2) * 12, y: (i) => mid.y + 22 + Math.sin((i / (N - 1)) * Math.PI) * 46, rotation: (i) => (i - N / 2) * 4.5, duration: 0.45, ease: 'power3.out', stagger: 0.008 }, '>0')
    // 4. sweep back into the three decks
    .to(cards, { x: (i) => C[i % C.length].x, y: (i) => C[i % C.length].y, rotation: 0, duration: 0.4, ease: 'power3.in', stagger: 0.008 }, '>0.3')
    .to(decks, { opacity: 1, duration: 0.2 }, '<0.25')
    .to(cards, { opacity: 0, duration: 0.15 }, '>-0.05')
    .fromTo(decks, { scale: 1 }, { scale: 1.16, yoyo: true, repeat: 1, duration: 0.12, stagger: 0.05, ease: 'back.out(3)' }, '<')
    .to(label, { opacity: 0, y: -6, duration: 0.4 }, '>0.2');
  return tl;
}

/** The dealer's shoe: three 52-card decks. Persists across hands; does the show when reshuffled. */
function Shoe({ shoe }) {
  const PILE = Math.min(3, shoe.decks); // drawn as a short stack; the caption gives the real deck count
  const ref = useRef(null), prev = useRef(null), tl = useRef(null);
  useLayoutEffect(() => {
    const changed = prev.current !== null && prev.current !== shoe.shuffles;
    prev.current = shoe.shuffles;
    if (!changed || reducedMotion()) return;
    tl.current?.kill();
    tl.current = playShuffle(ref.current);
  }, [shoe.shuffles]);
  useLayoutEffect(() => () => tl.current?.kill(), []);
  return (
    <div className="shoe" ref={ref}>
      <div className="decks">
        {Array.from({ length: PILE }, (_, i) => (
          <div className="deck" key={i} style={{ bottom: i * 12 }}>{i === PILE - 1 && <b>{shoe.decks}×52</b>}</div>
        ))}
      </div>
      <div className="shoe-cap">{shoe.decks} DECKS · {shoe.total} CARDS</div>
      <div className="shoe-left">{shoe.left} left</div>
      <div className="shuffle-label"><ShinyText text="SHUFFLING…" color="#e6c35c" shineColor="#ffffff" speed={1.2} /></div>
      <div className="fx" aria-hidden="true" />
    </div>
  );
}

function PhaseBanner({ text }) {
  const ref = useRef(null);
  useLayoutEffect(() => { gsap.fromTo(ref.current, { y: -14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out' }); }, [text]);
  return <span ref={ref}>{text}</span>;
}

export default function Table() {
  const [state, setState] = useState(null);
  const [join, setJoin] = useState(null);
  const root = useRef(null);
  const connected = useEventStream('/events/table', { onMessage: (m) => m.view === 'table' && setState(m) });
  const left = useCountdown(state?.deadline);
  const paused = reducedMotion();

  useEffect(() => { fetch('/api/join-info').then((r) => r.json()).then(setJoin).catch(() => {}); }, []);
  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from('.topbar', { y: -50, opacity: 0, duration: 0.7, ease: 'power3.out' });
      gsap.from('.rail', { y: 60, opacity: 0, scale: 0.96, duration: 1, ease: 'power3.out', delay: 0.1 });
      gsap.from('.side', { x: 60, opacity: 0, duration: 0.8, ease: 'power3.out', stagger: 0.15, delay: 0.3 });
    }, root);
    return () => ctx.revert();
  }, []);

  const d = state?.dealer;
  return (
    <>
      <div className="bg" aria-hidden="true">
        <Aurora colorStops={['#0b6b49', '#e6c35c', '#13324f']} amplitude={1.1} blend={0.6} speed={0.6} height={0.55} glow={0.7} layers={2} mouseInteraction={false} paused={paused} />
        <Particles className="bg-particles" particleCount={90} particleColors={['#e6c35c', '#ffffff']} speed={0.05} particleBaseSize={70} moveParticlesOnHover={false} clickBurst={false} glow={0.6} twinkle={0.5} paused={paused} />
      </div>
      {!connected && <div className="conn-banner">Reconnecting…</div>}
      <div className="app" ref={root}>
        <div className="topbar">
          <h1><ShinyText text="♠ BLACKJACK ♥" color="#c9a640" shineColor="#fff6d6" speed={3.5} /></h1>
          <div className="phase">
            {state && <PhaseBanner text={PHASE[state.phase]} />}
            {left != null && <span className="timer">{left}s</span>}
          </div>
          <div className="muted">{state?.round ? `Hand #${state.round}` : ''}</div>
        </div>
        <div className="main">
          <div className="tablewrap"><div className="rail"><div className="felt">
            <div className="felt-sweep" aria-hidden="true" />
            <div className="arc a1">Blackjack pays 3:2 · Dealer stands on all 17s</div>
            <div className="arc a2">Perfect Pairs 5 · 12 · 25 to 1 &nbsp;|&nbsp; 21+3: Flush 5 · Str 10 · Trips 30 · Str Fl 40 · Suited Trips 100</div>
            <div className="dealer">
              <div className="label">Dealer{d && d.total != null ? ` · ${d.revealed ? d.text : d.total}` : ''}</div>
              {d ? <Hand key={state.round} cards={d.cards} /> : <div className="cards" />}
              <div className="hand">{d && d.revealed && d.total > 21 ? 'DEALER BUSTS' : ''}</div>
            </div>
            {state && <Shoe shoe={state.shoe} />}
            {state && state.seats.map((s, i) => <Seat key={i} s={s} i={i} />)}
          </div></div></div>
          <div className="sidecol">
            <aside className="side">
              <h2>STANDINGS</h2>
              <Standings rows={state?.standings || []} />
              <div className="muted">Ranked by profit after buy-ins</div>
            </aside>
            <aside className="side">
              <h2>SCAN TO JOIN</h2>
              {join && <img src={join.qr} alt="Join QR code" />}
              <div className="url">{join?.url}</div>
              <div className="muted">{state ? state.seats.filter(Boolean).length : 0} / 8 players</div>
            </aside>
          </div>
        </div>
      </div>
    </>
  );
}
