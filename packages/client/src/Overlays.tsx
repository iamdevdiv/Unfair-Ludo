import { Children, useEffect, useRef, useState } from 'react';
import { CARDS, EMOJIS, EVENT_NAMES, type CardId, type PrivateState, type PublicState } from '@ludo/engine';
import { Icon } from './icons';
import { COLORS, Token } from './shapes';
import { CardArt, EventArt, TimerPie } from './ui';
import { send, sendIntent, leaveRoom, type LobbyView } from './store';
import { sfx } from './audio';
import { CARD_TEXT, EVENT_TEXT } from './text';

export function waitText(names: string[], what: string) {
  if (!names.length) return 'Almost there…';
  // one line on every board size: a name when it's one player, a count otherwise
  void what;
  return names.length === 1 ? `Waiting for ${names[0]}` : `Waiting for ${names.length} players`;
}

/** Keeps the last overlay on screen for a moment after it goes away so it can animate out instead of vanishing. */
export function Presence({ children }: { children: React.ReactNode }) {
  const last = useRef<React.ReactNode[] | null>(null);
  const [expired, setExpired] = useState(false);
  const kids = Children.toArray(children);
  const has = kids.length > 0;
  useEffect(() => {
    if (has) { setExpired(false); return; }
    const t = setTimeout(() => { setExpired(true); last.current = null; }, 130);
    return () => clearTimeout(t);
  }, [has]);
  if (has) last.current = kids;
  const leaving = !has && !!last.current && !expired;
  // one stable wrapper and no gap render, so the overlay is never remounted when it starts leaving
  return <div className={leaving ? 'leaving' : 'present'}>{has ? kids : leaving ? last.current : null}</div>;
}

export function Sheet({ children, onClose, center, cls = '' }: { children: React.ReactNode; onClose?: () => void; center?: boolean; cls?: string }) {
  const bottomClosable = !!onClose && !center;
  return (
    <div className={`overlay ${center ? 'center' : 'bottom'}`} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`sheet ${cls}`}>
        {children}
        {bottomClosable && (
          <button className="btn wide sheet-close" onClick={onClose}><Icon name="x" size={22} /><span>Close</span></button>
        )}
      </div>
    </div>
  );
}

// ───────────────── draft ─────────────────
export function DraftOverlay({ pub, me, timer }: { pub: PublicState; me: PrivateState | null; timer: { id: number; ms: number; of?: number; delay: number } | null }) {
  const [discard, setDiscard] = useState<number | null>(null);
  const [shake, setShake] = useState(0);
  const d = me?.draft;
  useEffect(() => setDiscard(null), [d?.picksLeft, pub.phase]);
  if (!d) return null; // waiting for others is shown as a toast over the board, not a sheet
  const pick = (i: number) => {
    if (d.handFull && discard === null) { setShake((s) => s + 1); sfx.error(); return; }
    sfx.pop();
    sendIntent({ type: 'DRAFT_PICK', index: i, discard: discard ?? undefined });
  };
  return (
    <Sheet cls="draft">
      <div className="sheet-top">
        {timer && <TimerPie size={30} color="var(--accent)" ms={timer.ms} of={timer.of} delay={timer.delay} id={timer.id} />}
        <div className="sheet-title"><Icon name="card" size={22} color="var(--accent)" /><span>{d.picksLeft > 1 ? `Pick ${d.picksLeft} cards` : 'Pick a card'}</span></div>
        {d.canSkip && <button className="btn icon ghost" onClick={() => sendIntent({ type: 'DRAFT_PICK', index: 'skip' })} aria-label="skip"><Icon name="x" size={22} /></button>}
      </div>
      <div className="draft-cards">
        {d.options.map((c, i) => (
          <button key={c + i} className="card-btn big" onClick={() => pick(i)}>
            <CardArt card={c} size={86} />
            <span className="card-desc">{CARD_TEXT[c]}</span>
          </button>
        ))}
      </div>
      {d.handFull && <div className="draft-hint">Hand full: tap a card to drop</div>}
      {d.handFull && (
        <div className={`hand-discard ${shake ? 'shake' : ''}`} key={shake}>
          <Icon name="x" size={16} color="var(--bad)" />
          {me!.hand.map((c, i) => (
            <button key={c + i} className={`card-btn mini ${discard === i ? 'chosen' : ''}`} onClick={() => setDiscard(i)}><CardArt card={c} size={40} /></button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

// ───────────────── event vote ─────────────────
export function VoteOverlay({ pub, me, timer }: { pub: PublicState; me: PrivateState | null; timer: { id: number; ms: number; of?: number; delay: number } | null }) {
  const v = pub.vote;
  const [wheel, setWheel] = useState<number | null>(null);
  const res = v?.result;
  useEffect(() => {
    if (!res) { setWheel(null); return; }
    if (res.tied.length <= 1) { setWheel(null); return; }
    let i = 0;
    setWheel(res.tied[0]);
    const t0 = performance.now();
    const win = v!.options.indexOf(res.eventId);
    const h = setInterval(() => {
      i = (i + 1) % res.tied.length;
      if (performance.now() - t0 > 1200) { setWheel(win); clearInterval(h); return; }
      setWheel(res.tied[i]);
      sfx.tick();
    }, 110);
    return () => clearInterval(h);
  }, [res?.eventId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const mine = me?.myVote ?? null;
  const winIdx = res ? v.options.indexOf(res.eventId) : -1;
  return (
    <Sheet cls="vote">
      <div className="sheet-top">
        {timer && !res && <TimerPie size={30} color="var(--accent)" ms={timer.ms} of={timer.of} delay={timer.delay} id={timer.id} />}
      </div>
      <div className="sheet-title vote-title">
        <Icon name={v.auto ? 'die' : res ? 'check' : 'users'} size={22} color="var(--accent)" />
        <span>{v.auto ? 'The game picks the next event!' : res ? 'The votes are in!' : mine !== null ? 'Waiting for the others to vote' : 'Vote for the next event'}</span>
      </div>
      <div className="vote-cards">
        {v.options.map((e, i) => (
          <button key={e} disabled={!!res} className={`vote-opt ${mine === i ? 'mine' : ''} ${res && winIdx === i && wheel === null ? 'win' : ''} ${wheel === i ? 'spin' : ''} ${res && winIdx !== i && wheel === null ? 'lose' : ''}`}
            onClick={() => { sfx.vote(); sendIntent({ type: 'VOTE', index: i }); }}>
            <EventArt id={e} size={84} />
            <span className="vote-name">{EVENT_NAMES[e]}</span>
            <span className="card-desc">{EVENT_TEXT[e]}</span>
            {res && !v.auto && <span className="vote-count">{res.counts[i]}</span>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

// ───────────────── game over ─────────────────
export function GameOver({ pub, playerId, lobby }: { pub: PublicState; playerId: string; lobby: LobbyView | null }) {
  const order = pub.ranking.map((id) => pub.players.find((p) => p.id === id)!).filter(Boolean);
  const host = lobby?.hostId === playerId;
  return (
    <Sheet center cls="over">
      <div className="podium">
        {order.slice(0, 3).map((p, i) => (
          <div key={p.id} className={`pod p${i}`}>
            {i === 0 && <Icon name="crown" size={28} color="#ffd23f" />}
            <Token shape={p.colorShape} size={i === 0 ? 72 : 54} />
            <span className="pod-name">{p.name}</span>
            <span className="pod-step">{i + 1}</span>
          </div>
        ))}
      </div>
      <div className="rest">
        {order.slice(3).map((p, i) => <span key={p.id} className="rest-item"><b>{i + 4}</b><Token shape={p.colorShape} size={22} /></span>)}
      </div>
      <div className="row gap">
        {host && <button className="btn primary" onClick={() => send('rematch')}><Icon name="refresh" size={24} /><span>Play again</span></button>}
        <button className="btn" onClick={leaveRoom}><Icon name="leave" size={24} /><span>Leave</span></button>
      </div>
    </Sheet>
  );
}

// ───────────────── ambiguous pawn picker ─────────────────
export function PickRow({ items, pub, onPick, title }: { items: string[][]; pub: PublicState; onPick: (idx: number) => void; onClose?: () => void; title: string }) {
  return (
    <div className="pick-inline" role="group" aria-label={title}>
      <span className="pick-title">{title}</span>
      <div className="picker-row">
        {items.map((ids, i) => {
          const pw = pub.pawns.find((p) => p.id === ids[0])!;
          const owner = pub.players.find((p) => p.id === pw.ownerId)!;
          const frac = Math.min(1, pw.progress / (pub.T + 5));
          return (
            <button key={ids[0]} className="pick-token" onClick={() => onPick(i)} style={{ ['--seat' as any]: COLORS[owner.colorShape] }}>
              <Token shape={owner.colorShape} size={48} />
              {ids.length > 1 && <span className="x-badge">×{ids.length}</span>}
              <span className="prog"><i style={{ transform: `scaleX(${frac})` }} /></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ───────────────── emoji picker ─────────────────
export function EmojiRing({ target, onClose }: { target: { id: string; shape: number; name: string }; onClose: () => void }) {
  return (
    <Sheet center onClose={onClose} cls="emoji">
      <div className="emoji-to"><span>Send to</span><Token shape={target.shape} size={34} /><b>{target.name}</b></div>
      <div className="emoji-grid">
        {EMOJIS.map((e) => (
          <button key={e} className="emo" onClick={() => { send('emoji', { toId: target.id, emoji: e }); onClose(); }}>{e}</button>
        ))}
      </div>
    </Sheet>
  );
}

export function cardName(c: CardId) { return CARDS[c].name; }
