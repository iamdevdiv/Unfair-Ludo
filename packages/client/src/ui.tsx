import { useMemo } from 'react';
import { CARDS, type CardId, type EventId, type PublicPlayer } from '@ludo/engine';
import { CAT_COLOR, Icon } from './icons';
import { COLORS, Token } from './shapes';

/** CSS timing for a drain animation. It always spans the timer's full length (`of`) and starts already `of - ms` in, so a timer that is drawn late
 *  (the screen was rebuilt, the page reloaded, the player came back from another app) shows where the clock really is instead of restarting full
 *  and running out early. `ms` is what is left at the moment the snapshot was taken; `delay` is the wait before it counts down (negative once under way). */
export function drainTiming(ms: number, of: number | undefined, delay: number) {
  const total = Math.max(ms, of ?? ms);
  return { d: Math.max(1, total), delay: delay - Math.max(0, total - ms) };
}
/** timing frozen per timer id: every snapshot re-sends a smaller `ms`, and re-timing a running animation makes it jump ahead (and finish early) */
export function useDrain(id: string | number, ms: number, of: number | undefined, delay: number) {
  return useMemo(() => drainTiming(ms, of, delay), [id]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Drain-style timer ring/pie built only from rotating half discs (transform animation only). */
export function TimerPie({ size, color, ms, of, delay = 0, wipe = '#2b3163', id }: { size: number; color: string; ms: number; of?: number; delay?: number; wipe?: string; id: string | number }) {
  const f = useDrain(id, ms, of, delay);
  const st = { width: size, height: size, ['--pc' as any]: color, ['--wipe' as any]: wipe, ['--d' as any]: `${f.d}ms`, ['--delay' as any]: `${f.delay}ms` };
  return (
    <div className="pie" style={st} key={id} aria-hidden>
      <div className="pie-bg" />
      <div className="half r"><i className="wipe wr" /></div>
      <div className="half l"><i className="wipe wl" /></div>
    </div>
  );
}

/** Horizontal drain bar: shrinks left-to-right over the timer's duration (transform animation only). */
export function TimerBar({ ms, of, delay = 0, id, color = 'var(--accent)' }: { ms: number; of?: number; delay?: number; id: string | number; color?: string }) {
  const f = useDrain(id, ms, of, delay);
  return (
    <span className="tbar" key={id} aria-hidden style={{ ['--pc' as any]: color, ['--d' as any]: `${f.d}ms`, ['--delay' as any]: `${f.delay}ms` }}><i /></span>
  );
}

/** Drain ring: a circle that empties clockwise over the timer's duration (delay and duration frozen per timer id, like the bar). */
export function TimerRing({ ms, of, delay = 0, id, color = 'var(--accent)' }: { ms: number; of?: number; delay?: number; id: string | number; color?: string }) {
  const f = useDrain(id, ms, of, delay);
  return (
    <svg className="tring" viewBox="0 0 64 64" aria-hidden key={id}>
      <circle cx="32" cy="32" r="29" className="tring-bg" />
      <circle cx="32" cy="32" r="29" className="tring-fg" pathLength={100} style={{ ['--pc' as any]: color, ['--d' as any]: `${f.d}ms`, ['--delay' as any]: `${f.delay}ms` }} />
    </svg>
  );
}

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export function Pips({ n }: { n: number }) {
  return (
    <div className={`pips n${n}`}>
      {Array.from({ length: 9 }, (_, i) => <span key={i} className={PIPS[n]?.includes(i) ? 'on' : ''} />)}
    </div>
  );
}

export function CardArt({ card, size = 56, locked }: { card: CardId; size?: number; locked?: boolean }) {
  const cat = CARDS[card].cat;
  return (
    <div className="card-art" style={{ width: size, height: size * 1.32, ['--cat' as any]: CAT_COLOR[cat] }}>
      <span className="card-top"><Icon name={card} size={size * 0.52} color="#fff" /></span>
      <span className="card-name">{CARDS[card].name}</span>
      {locked && <span className="card-lock"><Icon name="lock" size={14} /></span>}
    </div>
  );
}

export function EventArt({ id, size = 56 }: { id: EventId; size?: number }) {
  return (
    <div className="card-art event" style={{ width: size, height: size * 1.1, ['--cat' as any]: CAT_COLOR.event }}>
      <span className="card-top"><Icon name={id} size={size * 0.52} color="#fff" /></span>
    </div>
  );
}

export function Avatar({ p, active, selectable, dim, timer, onTap, me, size = 40, compact, flip }: {
  compact?: boolean; flip?: boolean;
  p: PublicPlayer; active: boolean; selectable?: boolean; dim?: boolean; me?: boolean; size?: number;
  timer?: { id: number | string; ms: number; of?: number; delay: number } | null; onTap?: () => void;
}) {
  const color = COLORS[p.colorShape];
  const out = p.left || !p.connected;
  return (
    <button
      className={`avatar${compact ? 'compact' : ''} ${flip ? 'flip' : ''} ${active ? 'active' : ''} ${selectable ? 'selectable' : ''} ${dim || out ? 'dim' : ''} ${me ? 'me' : ''}`}
      data-anchor={`avatar:${p.id}`} onClick={onTap} style={{ ['--seat' as any]: color }} aria-label={p.name}
    >
      <span className="av-ring" style={{ width: size + 18, height: size + 18 }}>
        {active && timer ? <TimerPie size={size + 18} color="#ffd23f" wipe="#0d0f22" ms={timer.ms} of={timer.of} delay={timer.delay} id={timer.id} /> : <span className="pie-static" style={{ width: size + 18, height: size + 18 }} />}
      </span>
      <span className="av-face" style={{ width: size, height: size, top: 9 }}>
        <Token shape={p.colorShape} size={size - 6} />
      </span>
      <span className="av-badges">
        {p.frozen && <span className="badge ice"><Icon name="freeze" size={12} color="#7fd8ff" /></span>}
        {p.thawImmune && <span className="badge"><Icon name="shield" size={12} color="#7dffb6" /></span>}
        {p.afk && !p.left && <span className="badge"><Icon name="zzz" size={12} color="#9aa1d6" /></span>}
        {p.left && <span className="badge"><Icon name="leave" size={12} color="#ff4d5e" /></span>}
        {!p.connected && !p.left && <span className="badge"><Icon name="wifioff" size={12} color="#ffc93c" /></span>}
      </span>
      <span className="av-name"><span className="av-nm">{p.name}</span>{p.handCount > 0 && <b className="av-cards"><i className="mini-card" />{p.handCount}</b>}</span>
    </button>
  );
}

/** one player in the roster strip above the board: shape, full name, card count, turn timer ring */
export function PlayerChip({ p, active, selectable, threat, dim, timer, wait, onTap, me, short }: {
  short?: string; p: PublicPlayer; active: boolean; selectable?: boolean; threat?: boolean; dim?: boolean; me?: boolean;
  timer?: { id: number | string; ms: number; of?: number; delay: number } | null; wait?: { id: number | string; ms: number; of?: number; delay: number } | null; onTap?: () => void;
}) {
  const color = COLORS[p.colorShape];
  const out = p.left || !p.connected;
  const R = 34;
  return (
    <button
      className={`pchip ${active ? 'active' : ''} ${selectable ? 'selectable' : ''} ${threat ? 'threat' : ''} ${dim || out ? 'dim' : ''} ${me ? 'me' : ''}`}
      data-anchor={`avatar:${p.id}`} onClick={onTap} style={{ ['--seat' as any]: color }} aria-label={p.name}
    >
      <span className="pc-face">
        <span className="pc-ring">{active && timer ? <TimerPie size={R + 8} color="#ffd23f" wipe="#0d0f22" ms={timer.ms} of={timer.of} delay={timer.delay} id={timer.id} /> : null}</span>
        <span className="pc-token"><Token shape={p.colorShape} size={R - 8} flat /></span>
      </span>
      <span className="pc-info">
        <span className="pc-name">{short ?? p.name}</span>
        <span className="pc-meta">
          {p.handCount > 0 && <b className="av-cards"><i className="mini-card" />{p.handCount}</b>}
          {p.frozen && <Icon name="freeze" size={13} color="#7fd8ff" />}
          {p.thawImmune && <Icon name="shield" size={13} color="#7dffb6" />}
          {p.afk && !p.left && <Icon name="zzz" size={13} color="#9aa1d6" />}
          {p.left && <Icon name="leave" size={13} color="#ff4d5e" />}
          {!p.connected && !p.left && <Icon name="wifioff" size={13} color="#ffc93c" />}
        </span>
      </span>
      {wait && <TimerBar id={wait.id} ms={wait.ms} of={wait.of} delay={wait.delay} color="#ffd23f" />}
    </button>
  );
}
