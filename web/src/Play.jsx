import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import Particles from './components/reactbits/Particles.jsx';
import ShinyText from './components/reactbits/ShinyText.jsx';
import CountUp from './components/reactbits/CountUp/CountUp.jsx';
import { Hand } from './lib/Cards.jsx';
import { useEventStream, postAction, useCountdown, money, reducedMotion } from './lib/live.js';

const getToken = () => {
  let t = localStorage.bjToken;
  if (!t) t = localStorage.bjToken = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now();
  return t;
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Wraps a screen; its children rise in with a stagger whenever `k` changes. */
function Stage({ k, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(ref.current.children, { y: 26, opacity: 0, duration: 0.5, stagger: 0.07, ease: 'power3.out', clearProps: 'all' });
    }, ref);
    return () => ctx.revert();
  }, [k]);
  return <div className="pbody" ref={ref}>{children}</div>;
}

const Stepper = ({ label, value, onBump }) => (
  <div className="panel">
    <div className="muted">{label}</div>
    <div className="stepper">
      <button type="button" onClick={() => onBump(-5)}>−5</button>
      <button type="button" onClick={() => onBump(-1)}>−</button>
      <b>${value}</b>
      <button type="button" onClick={() => onBump(1)}>+</button>
      <button type="button" onClick={() => onBump(5)}>+5</button>
    </div>
  </div>
);

/** Buy-in tracker: one dot per buy-in the player is allowed, filled as they are used. */
function Buyins({ used, max }) {
  return (
    <div className={'buyins' + (used >= max ? ' last' : '')}>
      <span className="buyins-label">BUY-INS</span>
      {Array.from({ length: max }, (_, i) => <i key={i} className={i < used ? 'used' : ''} />)}
      <span className="buyins-count">{used} of {max} used{used >= max ? ' · last stack' : ''}</span>
    </div>
  );
}

function JoinForm({ initial, onJoin, onRules }) {
  const [name, setName] = useState(initial);
  return (
    <form className="pbody" autoComplete="off" onSubmit={(e) => { e.preventDefault(); onJoin(name.trim() || 'Player'); }}>
      <div className="big gold"><ShinyText text="♠ Join the table ♥" color="#c9a640" shineColor="#fff6d6" speed={3.5} /></div>
      <input id="nameInput" name="player-name" type="text" placeholder="Your name" maxLength={14} value={name}
        onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
      <button className="btn" type="submit">Take a seat</button>
      <button className="btn ghost" type="button" onClick={onRules}>How to play</button>
    </form>
  );
}

/** Progress bar that drains over the phase; turns amber/red as time runs out. */
function TimerBar({ deadline, duration, left }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!deadline || !duration || !ref.current) return;
    const remaining = Math.max(0, deadline - Date.now());
    const t = gsap.fromTo(ref.current, { scaleX: Math.min(1, remaining / duration) }, { scaleX: 0, duration: remaining / 1000, ease: 'none' });
    return () => t.kill();
  }, [deadline, duration]);
  const tone = left != null && left <= 5 ? ' crit' : left != null && left <= 10 ? ' warn' : '';
  return <div className={'tbar' + tone}><i ref={ref} /></div>;
}

/** Big centered number for the last 5 seconds. Taps pass straight through it. */
function CountdownOverlay({ left }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const t = gsap.fromTo(ref.current, { scale: 2, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(2)' });
    return () => t.kill();
  }, [left]);
  return <div className="count-overlay" aria-live="assertive"><span ref={ref}>{left}</span></div>;
}

export default function Play() {
  const token = useMemo(getToken, []);
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [main, setMain] = useState(5);
  const [pp, setPp] = useState(0);
  const [t3, setT3] = useState(0);
  const [showRules, setShowRules] = useState(false);
  const [initialName] = useState(() => localStorage.bjName || '');
  const toastTimer = useRef();

  const showToast = (msg) => { setToast(msg); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(null), 2500); };
  // Actions go out as HTTP POSTs; the resulting state arrives on the event stream.
  const send = useCallback(async (o) => {
    const r = await postAction({ ...o, token });
    if (o.t === 'join') {
      if (r.error) { localStorage.removeItem('bjName'); setState(null); setError(r.error); }
      else if (r.view) { setState(r.view); setError(null); }
    } else if (r.left) { localStorage.removeItem('bjName'); setState(null); }
    else if (r.error) showToast(r.error);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const connected = useEventStream(`/events/player?token=${encodeURIComponent(token)}`, {
    // (Re)join whenever the stream (re)connects; the server restores the same seat and chips.
    onOpen: () => { const n = localStorage.bjName; if (n) send({ t: 'join', name: n }); },
    onMessage: (m) => { if (m.view === 'player') { setState(m); setError(null); } },
  });
  const left = useCountdown(state?.deadline);
  // Only nag when the player still has something to do this phase.
  const urgent = !!state && left != null && left > 0 && left <= 5 &&
    ((state.phase === 'betting' && !state.bet) || (state.phase === 'deciding' && state.inRound && !state.decision));
  const join = (name) => { localStorage.bjName = name; send({ t: 'join', name }); };

  let screen;
  if (error) {
    screen = (
      <Stage k="error">
        <div className="panel big">{error}</div>
        <button className="btn" onClick={() => setError(null)}>Try again</button>
      </Stage>
    );
  } else if (!state) {
    screen = <JoinForm initial={initialName} onJoin={join} onRules={() => setShowRules(true)} />;
  } else {
    const k = `${state.phase}-${state.round}-${state.bet ? 1 : 0}-${state.inRound ? 1 : 0}`;
    screen = (
      <Stage k={k}>
        {state.phase === 'betting' && <Betting state={state} send={send} v={{ main, pp, t3 }} set={{ main: setMain, pp: setPp, t3: setT3 }} />}
        {state.phase === 'insurance' && <Insurance state={state} send={send} />}
        {(state.phase === 'playing' || state.phase === 'dealer') && <Playing state={state} send={send} />}
        {state.phase === 'showdown' && <Showdown state={state} />}
      </Stage>
    );
  }

  return (
    <>
      <div className="bg" aria-hidden="true">
        <Particles particleCount={120} particleSpread={10} speed={0.06} particleColors={['#e6c35c', '#9fe8c4', '#ffffff']} particleBaseSize={80}
          moveParticlesOnHover={false} clickBurst={false} glow={0.7} twinkle={0.5} drift="up" paused={reducedMotion()} />
      </div>
      <div className="app">
        <header className="phead">
          <div className="pbar">
            <span>{state ? `${state.me.name} · seat ${state.me.seat + 1}` : 'Blackjack'}</span>
            <button type="button" className="rules-pill" onClick={() => setShowRules(true)} aria-label="How to play">? Rules</button>
            {state && <span className="gold"><CountUp to={state.me.chips} from={state.me.chips} prefix="$" duration={0.9} trigger="load" /></span>}
            {state && left != null && (
              <span className={'timer-pill' + (left <= 5 ? ' crit' : left <= 10 ? ' warn' : '')}>{left}s</span>
            )}
          </div>
          {state && <Buyins used={state.me.buyins} max={state.me.maxBuyins} />}
          {state && left != null && <TimerBar deadline={state.deadline} duration={state.duration} left={left} />}
        </header>
        {urgent && <CountdownOverlay left={left} />}
        {screen}
        {!connected && <div className="conn-banner">Reconnecting…</div>}
        {toast && <div className="toast">{toast}</div>}
        {showRules && <Rules onClose={() => setShowRules(false)} />}
      </div>
    </>
  );
}

const RULES = [
  ['The goal', ['Beat the dealer by getting closer to 21 without going over. Go over 21 and you bust and lose.', 'Cards: 2-10 are face value, J/Q/K are 10, an Ace is 1 or 11. "Soft" means an Ace is counting as 11.']],
  ['A round', ['1. Bet. Set your main bet; side bets are optional.', '2. You get two cards. The dealer shows one and hides the other.', '3. On your turn: Hit (take a card), Stand (keep your hand), Double (double your bet, take one card, then stand), Split (a pair becomes two hands, once per round) or Surrender (first two cards only: give up the hand and get half your bet back).', '4. The dealer reveals and must hit until 17 or more, standing on all 17s.']],
  ['Payouts', ['Win: 1 to 1. Push (tie): bet back. Blackjack (Ace + 10-value on the deal): 3 to 2. 21 after a split is only 1 to 1. If the dealer has blackjack you lose unless you have one too.', 'Insurance: if the dealer shows an Ace you may pay half your bet. It pays 2:1 if the dealer has blackjack, otherwise it is lost. Surrender is allowed after the dealer has checked for blackjack, and not after a split.', 'Run out of time on your turn and you stand automatically.']],
  ['Bonus play (optional side bets)', ['Paid right on the deal, win or lose the hand.', 'Perfect Pairs (your first two cards): mixed pair 5:1, same color 12:1, exact match 25:1.', '21+3 (your two cards plus the dealer upcard as a poker hand): flush 5:1, straight 10:1, three of a kind 30:1, straight flush 40:1, suited three of a kind 100:1.']],
  ['Basic strategy', ['Always split Aces and 8s. Never split 10s or 5s. Skip insurance: over time it costs more than it pays.', 'Hard 17 or more: stand. Hard 12-16: stand if the dealer shows 2-6, otherwise hit. 11: double. 10: double unless the dealer shows 10 or Ace. 9: double against 3-6.', 'Soft 18 or less (Ace + 7 or lower): hit, or double against a weak dealer card (4-6). Soft 19+: stand. Surrender hard 16 against a dealer 9, 10 or Ace, and hard 15 against a 10.', 'Side bets pay big but favor the house, so keep them small. Leave chips in reserve so you can double and split.']],
];

function Rules({ onClose }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const t = gsap.fromTo(ref.current, { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: 'power3.out' });
    return () => t.kill();
  }, []);
  return (
    <div className="rules-overlay" role="dialog" aria-modal="true" aria-label="How to play" onClick={onClose}>
      <div className="rules-sheet" ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="rules-top"><b>How to play Blackjack</b><button type="button" className="rules-x" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="rules-body" data-lenis-prevent>
          {RULES.map(([h, lines]) => (
            <section key={h}><h3>{h}</h3>{lines.map((l, i) => <p key={i}>{l}</p>)}</section>
          ))}
        </div>
        <button type="button" className="btn" onClick={onClose}>Got it</button>
      </div>
    </div>
  );
}

function Betting({ state, send, v, set }) {
  const L = state.limits, chips = state.me.chips;
  // Keep the three bets within the stack: main first, then each side bet gets what is left.
  const main = clamp(v.main, L.minBet, Math.max(L.minBet, Math.min(L.maxBet, chips)));
  const pp = Math.min(v.pp, L.maxSide, Math.max(0, chips - main));
  const t3 = Math.min(v.t3, L.maxSide, Math.max(0, chips - main - pp));
  return (
    <>
      {state.me.rebought && (
        <div className="panel">
          <div className="gold">Buy-in {state.me.buyins} of {state.me.maxBuyins}: you were topped up to $100.</div>
          {state.me.buyins >= state.me.maxBuyins && <div className="muted">That was your last buy-in. Make it count!</div>}
        </div>
      )}
      {state.me.busted ? (
        <div className="panel">
          <div className="big">You&rsquo;re out</div>
          <div className="muted">You&rsquo;re out of chips and all {state.me.maxBuyins} buy-ins are used. You can keep watching the table.</div>
        </div>
      ) : state.bet ? (
        <>
          <div className="panel">
            <div className="big gold">Bet placed ✓</div>
            <div>Bet ${state.bet.main}{state.bet.pp ? ` · Perfect Pairs $${state.bet.pp}` : ''}{state.bet.t3 ? ` · 21+3 $${state.bet.t3}` : ''}</div>
            <div className="muted">Waiting for the deal…</div>
          </div>
          <button className="btn ghost" onClick={() => send({ t: 'unbet' })}>Change bet</button>
        </>
      ) : (
        <>
          <Stepper label="BET" value={main} onBump={(d) => set.main(clamp(main + d, L.minBet, Math.max(L.minBet, Math.min(L.maxBet, chips))))} />
          <div className="bonus-head"><ShinyText text="✦ BONUS PLAY · optional side bets ✦" color="#c9a640" shineColor="#fff6d6" speed={3.5} /></div>
          <Stepper label="PERFECT PAIRS · your first two cards" value={pp} onBump={(d) => set.pp(clamp(pp + d, 0, Math.min(L.maxSide, Math.max(0, chips - main - t3))))} />
          <Stepper label="21+3 · your two cards + dealer upcard" value={t3} onBump={(d) => set.t3(clamp(t3 + d, 0, Math.min(L.maxSide, Math.max(0, chips - main - pp))))} />
          <div className="muted">Doubling or splitting needs extra chips, so leave some in reserve. Side bets are paid right on the deal.</div>
          <button className="btn" onClick={() => send({ t: 'bet', main, pp, t3 })}>Place bet · ${main + pp + t3}</button>
          <div className="paytable">
            Blackjack pays 3:2. Dealer stands on all 17s. Perfect Pairs: Mixed 5:1 · Colored 12:1 · Perfect 25:1.
            21+3: Flush 5:1 · Straight 10:1 · Three of a Kind 30:1 · Straight Flush 40:1 · Suited Trips 100:1.
          </div>
        </>
      )}
      <button className="btn ghost" onClick={() => confirm('Leave the table?') && send({ t: 'leave' })}>Leave table</button>
    </>
  );
}

function DealerPanel({ dealer }) {
  return (
    <div className="panel">
      <div className="muted">DEALER{dealer.total != null ? ` · ${dealer.revealed ? dealer.text : dealer.total}` : ''}</div>
      <Hand cards={dealer.cards} />
    </div>
  );
}

const SideLines = ({ side }) => (
  <>
    {side?.pp && <div className="bonus-line"><span>Perfect Pairs: {side.pp.label}</span><b className={'net ' + (side.pp.net > 0 ? 'pos' : 'neg')}>{money(side.pp.net)}</b></div>}
    {side?.t3 && <div className="bonus-line"><span>21+3: {side.t3.label}</span><b className={'net ' + (side.t3.net > 0 ? 'pos' : 'neg')}>{money(side.t3.net)}</b></div>}
    {side?.ins && <div className="bonus-line"><span>{side.ins.label}</span><b className={'net ' + (side.ins.net > 0 ? 'pos' : 'neg')}>{money(side.ins.net)}</b></div>}
  </>
);

function HandsPanel({ state }) {
  return (
    <div className="panel">
      {state.hands.map((h, i) => (
        <div key={i} className={'myhand' + (h.active ? ' active' : '')}>
          {state.hands.length > 1 && <div className="muted">Hand {i + 1} · ${h.bet}{h.doubled ? ' (doubled)' : ''}{h.active ? ' · playing' : ''}</div>}
          <Hand cards={h.cards} />
          <div className={'big ' + (h.total > 21 ? 'bust' : 'gold')}>{h.text}</div>
        </div>
      ))}
    </div>
  );
}

function Insurance({ state, send }) {
  if (!state.inRound) return (<><div className="panel big">Insurance offered</div><DealerPanel dealer={state.dealer} /><div className="muted">You’ll be dealt in next round.</div></>);
  const ins = state.insurance;
  return (
    <>
      <DealerPanel dealer={state.dealer} />
      <HandsPanel state={state} />
      {ins.decided ? (
        <div className="panel big gold">{ins.taken ? `Insured: $${ins.taken}` : 'No insurance'}<div className="muted">Waiting for other players…</div></div>
      ) : (
        <>
          <div className="panel">
            <div className="big gold">Insurance?</div>
            <div>The dealer shows an Ace. Pay <b>${ins.cost}</b> (half your bet) and win 2:1 if the dealer has blackjack.</div>
            {!ins.canAfford && <div className="muted">{ins.cost < 1 ? 'Your bet is too small to insure.' : 'Not enough chips to insure.'}</div>}
          </div>
          <div className="row playrow">
            <button className="btn play" disabled={!ins.canAfford} onClick={() => send({ t: 'insure', take: true })}>INSURE<small>${ins.cost}</small></button>
            <button className="btn fold" onClick={() => send({ t: 'insure', take: false })}>NO THANKS</button>
          </div>
        </>
      )}
    </>
  );
}

function Playing({ state, send }) {
  if (!state.inRound) return (<><div className="panel big">Hand in progress</div><DealerPanel dealer={state.dealer} /><div className="muted">You’ll be dealt in next round.</div></>);
  const m = state.moves;
  return (
    <>
      <DealerPanel dealer={state.dealer} />
      <HandsPanel state={state} />
      {(state.side?.pp || state.side?.t3 || state.side?.ins) && <div className="panel"><SideLines side={state.side} /></div>}
      {m ? (
        <>
          <div className="row playrow">
            <button className="btn play" onClick={() => send({ t: 'act', move: 'hit' })}>HIT</button>
            <button className="btn stand" onClick={() => send({ t: 'act', move: 'stand' })}>STAND</button>
          </div>
          <div className="row playrow">
            <button className="btn dbl" disabled={!m.double} onClick={() => send({ t: 'act', move: 'double' })}>DOUBLE</button>
            <button className="btn split" disabled={!m.split} onClick={() => send({ t: 'act', move: 'split' })}>SPLIT</button>
          </div>
          {m.surrender && <button className="btn fold surr" onClick={() => confirm('Surrender and get half your bet back?') && send({ t: 'act', move: 'surrender' })}>SURRENDER<small>get half your bet back</small></button>}
        </>
      ) : (
        <div className="panel big gold">
          {state.phase === 'dealer' ? 'Dealer plays…' : state.turn ? `Waiting for ${state.turn.name}` : 'Waiting…'}
        </div>
      )}
    </>
  );
}

function Showdown({ state }) {
  if (!state.inRound) return (<><div className="panel big">Showdown</div><DealerPanel dealer={state.dealer} /></>);
  const r = state.result;
  return (
    <>
      <DealerPanel dealer={state.dealer} />
      <HandsPanel state={state} />
      <div className="panel">
        <div className={'big ' + (r.net > 0 ? 'gold' : '')}>
          {r.net > 0 ? 'You win ' : r.net < 0 ? 'You lose ' : 'Push'}
          {r.net !== 0 && <CountUp to={Math.abs(r.net)} from={0} prefix="$" duration={1.1} trigger="load" />}
        </div>
        <div className="lines">
          {state.hands.map((h, i) => (
            <div key={i}><span>{state.hands.length > 1 ? `Hand ${i + 1}: ` : ''}{h.result.outcome === 'blackjack' ? 'Blackjack 3:2' : { win: 'Win', lose: 'Lose', push: 'Push', bust: 'Bust', surrender: 'Surrendered' }[h.result.outcome]}</span>
              <b className={h.result.net > 0 ? 'net pos' : h.result.net < 0 ? 'net neg' : ''}>{money(h.result.net)}</b></div>
          ))}
          <SideLines side={state.side} />
        </div>
      </div>
      <div className="muted">Next hand starting soon…</div>
    </>
  );
}
