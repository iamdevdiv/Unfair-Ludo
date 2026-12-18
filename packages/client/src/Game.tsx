import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CARDS, EMOJIS, EVENT_NAMES, PACKS, type CardId, type PackId, type PublicState, type TargetSpec } from '@ludo/engine';
import { Board } from './Board';
import { DieView } from './Die';
import { FxLayer } from './FxLayer';
import { Icon } from './icons';
import { Avatar, CardArt, Pips, TimerPie, TimerBar, TimerRing } from './ui';
import { DraftOverlay, EmojiRing, GameOver, PickRow, Presence, VoteOverlay } from './Overlays';
import { ChatDrawer, RulebookDrawer, SettingsDrawer } from './Drawers';
import { director, send, sendIntent, useApp } from './store';
import { haptic, prefs, sfx, subscribePrefs } from './audio';
import { CARD_TEXT } from './text';
import { Token } from './shapes';

interface Mode { card: CardId; spec: TargetSpec; picks: string[]; tile: number | null; player: string | null }
type Drawer = 'chat' | 'rules' | 'settings' | null;

const REASON_ICON: Record<string, string> = { wait: 'hourglass', wild: 'die', used: 'lock', roll: 'die', target: 'nomove', reaction: 'dodge', fog: 'eye' };

function useLongPress(onLong: () => void, onTap: () => void) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  return {
    onPointerDown: () => { fired.current = false; t.current = setTimeout(() => { fired.current = true; haptic(12); onLong(); }, 480); },
    onPointerUp: () => { if (t.current) clearTimeout(t.current); },
    onPointerLeave: () => { if (t.current) clearTimeout(t.current); },
    onClick: () => { if (!fired.current) onTap(); },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

function HandCard({ card, state, selected, discarding, onTap, onLong, timer, reason, trash }: {
  card: CardId; state: 'ok' | 'no' | 'react'; selected?: boolean; discarding?: boolean; onTap: () => void; onLong: () => void;
  timer?: { id: number; ms: number; of?: number; delay: number } | null; reason?: string | null;
  /** throw-away badge on the card: first tap arms it, the second tap discards */
  trash?: { armed: boolean; onTap: () => void } | null;
}) {
  const lp = useLongPress(onLong, onTap);
  return (
    <button className={`hand-card ${state} ${selected ? 'selected' : ''} ${discarding ? 'discard' : ''} ${reason ? 'shake' : ''}`} data-anchor={`card:${card}`} {...lp}>
      <CardArt card={card} size={48} />
      {timer && <span className="card-timer"><TimerPie size={26} color="#2fd07b" ms={timer.ms} of={timer.of} delay={timer.delay} id={timer.id} /></span>}
      {reason && <span className="reason"><Icon name={REASON_ICON[reason] ?? 'nomove'} size={18} color="#fff" /></span>}
      {trash && (
        <span role="button" aria-label={trash.armed ? 'tap again to discard' : 'discard'} className={`trash-badge ${trash.armed ? 'armed' : ''}`}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); trash.onTap(); }}>
          <Icon name={trash.armed ? 'check' : 'trash'} size={trash.armed ? 16 : 15} color="#fff" />
        </span>
      )}
    </button>
  );
}

/** Notice text: keeps its normal size when it fits, shrinks only as much as a long message needs, and wraps to two lines before it gets tiny (never cut off). */
function ToastText({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // while a notice that just grew is being "written", `partial` is the part shown so far (null = show it all)
  const [typing, setTyping] = useState<{ full: string; partial: string } | null>(null);
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove('two');
    el.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 0.5 && fs > 11) { fs -= 0.5; el.style.fontSize = `${fs}px`; }
    if (el.scrollWidth > el.clientWidth + 0.5) {
      // too long even at a small size: go onto two lines (still shrinking only as much as needed) rather than get tiny
      el.classList.add('two');
      fs = 13; el.style.fontSize = `${fs}px`;
      while (el.scrollHeight > el.clientHeight + 1 && fs > 9) { fs -= 0.5; el.style.fontSize = `${fs}px`; }
    }
  }, []);
  useLayoutEffect(() => {
    fit(); // sized for the whole sentence first, so the size doesn't jump while it is being written
    const old = prev.current;
    prev.current = text;
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    const was = old.split(' '), words = text.split(' ');
    const grew = old !== '' && words.length > was.length && was.every((w, i) => w === words[i]);
    if (!grew || ref.current?.closest('.reduced, .lite')) { setTyping(null); return; }
    // two notices merged into one: the new part is written onto the end, letter by letter
    let n = old.length;
    setTyping({ full: text, partial: text.slice(0, n) });
    timer.current = setInterval(() => {
      n++;
      if (n >= text.length) { if (timer.current) clearInterval(timer.current); timer.current = null; setTyping(null); }
      else setTyping({ full: text, partial: text.slice(0, n) });
    }, 30);
  }, [text, fit]);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  useEffect(() => { window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit); }, [fit]);
  return <span className="toast-text" ref={ref}>{typing && typing.full === text ? typing.partial : text}</span>;
}

export function Game() {
  const app = useApp();
  const { pub, me, playerId, lobby } = app;
  const shown = useSyncExternalStore(director.subscribe, director.getSnapshot);
  const rootRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [trash, setTrash] = useState<{ card: CardId; armed: boolean } | null>(null); // the card whose throw-away badge is showing
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [rulesFocus, setRulesFocus] = useState<string | null>(null);
  const [picker, setPicker] = useState<number[] | null>(null);
  const [emoji, setEmoji] = useState<string | null>(null);
  const [reactOpen, setReactOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [shake, setShake] = useState<{ card: CardId; reason: string; n: number } | null>(null);
  const [, bump] = useState(0);
  useSyncExternalStore(subscribePrefs, () => JSON.stringify(prefs));

  useEffect(() => { director.root = rootRef.current; });

  // adaptive "lite" mode: drop glows/pulses when frames drop
  const [lite, setLite] = useState(false);
  useEffect(() => {
    let raf = 0, last = performance.now(), slow = 0, frames = 0, acc = 0;
    const loop = (t: number) => {
      const dt = t - last; last = t;
      if (dt > 500) { raf = requestAnimationFrame(loop); return; } // the tab was in the background: that gap is not a slow frame
      acc += dt; frames++;
      if (acc > 2000) { slow = acc / frames > 26 ? slow + 1 : 0; frames = 0; acc = 0; if (slow >= 2) setLite(true); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const liteOn = prefs.lite === 'on' || (prefs.lite === 'auto' && lite);

  // chat bubbles over the chat button: at most 2 at a time, newest closest to the button.
  // A third message pushes the oldest one out at once; the rest fade after a few seconds.
  type Bub = { id: number; name: string; text: string; shape: number; out?: boolean };
  const [stack, setStack] = useState<Bub[]>([]);
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => { const f = () => setVisible(document.visibilityState !== 'hidden'); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, []);
  const seenChat = useRef(0);
  const settledHand = useRef<CardId[]>([]);
  const clock = useRef<{ id: number; ms: number; of: number; lead: number; at: number } | null>(null);
  const hold = useRef<{ id: number; frac: number } | null>(null);
  const lastChat = app.chat[app.chat.length - 1];
  useEffect(() => {
    if (!lastChat || lastChat.id <= seenChat.current) return;
    seenChat.current = lastChat.id;
    const { id, from, name, text, t: sentAt } = lastChat;
    if (Math.abs(Date.now() - sentAt) > 6000) return; // history replayed on reconnect
    const shape = players.find((p) => p.id === from)?.colorShape ?? 0;
    setStack((s) => {
      const next = [...s, { id, name, text, shape }];
      const live = next.filter((x) => !x.out);
      const drop = new Set(live.slice(0, Math.max(0, live.length - 2)).map((x) => x.id));
      return drop.size ? next.map((x) => (drop.has(x.id) ? { ...x, out: true } : x)) : next;
    });
    setTimeout(() => setStack((s) => s.map((x) => (x.id === id ? { ...x, out: true } : x))), 4500);
    setTimeout(() => setStack((s) => s.filter((x) => !x.out)), 4800);
    setTimeout(() => setStack((s) => s.filter((x) => !x.out)), 400);
  }, [lastChat?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const legal = me?.legal;
  const iAmActive = !!pub && pub.activeId === playerId;
  const ready = shown.settled && director.inSync();
  const turnPhase = pub?.phase === 'TURN_ROLL' || pub?.phase === 'TURN_ACT';

  // ── leave card mode when it no longer makes sense ──
  useEffect(() => {
    if (!mode) return;
    const info = legal?.cards[mode.card];
    if (!iAmActive || !turnPhase || !info?.ok) setMode(null);
  }, [mode, legal, iAmActive, turnPhase]);
  // the throw-away badge only lives on your own turn, and an armed one relaxes after a moment
  useEffect(() => { if (trash && (!iAmActive || !turnPhase)) setTrash(null); }, [trash, iAmActive, turnPhase]);
  useEffect(() => { if (!trash?.armed) return; const t = setTimeout(() => setTrash((s) => (s ? { ...s, armed: false } : s)), 3000); return () => clearTimeout(t); }, [trash?.armed]);

  // phase overlays win: close user-opened overlays
  // the vote result (and the tie spinner) stays on screen for a full 2.3s even if the next phase's update lands right behind it
  const heldVote = useRef<{ vote: NonNullable<PublicState['vote']>; at: number } | null>(null);
  const [, bumpHold] = useState(0);
  if (pub?.phase === 'EVENT_VOTE' && pub.vote?.result) { if (!heldVote.current) heldVote.current = { vote: pub.vote, at: performance.now() }; else heldVote.current.vote = pub.vote; }
  else if (pub?.phase === 'EVENT_VOTE') heldVote.current = null;
  const holdLeft = heldVote.current && pub?.phase !== 'EVENT_VOTE' ? 2300 - (performance.now() - heldVote.current.at) : 0;
  const holding = holdLeft > 0 && pub?.phase !== 'GAME_OVER';
  useEffect(() => {
    if (!holding) { if (pub?.phase !== 'EVENT_VOTE') heldVote.current = null; return; }
    const h = setTimeout(() => bumpHold((n) => n + 1), holdLeft + 20);
    return () => clearTimeout(h);
  }, [holding, holdLeft > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const phaseOverlay = !pub ? null : pub.phase === 'GAME_OVER' ? 'over' : (pub.phase === 'DRAFT' ? 'draft' : pub.phase === 'EVENT_VOTE' || holding ? 'vote' : null);
  useEffect(() => { setPicker(null); }, [pub?.phase, pub?.activeId]);
  useEffect(() => { if (phaseOverlay) { setDrawer(null); setPicker(null); setEmoji(null); setMode(null); } }, [phaseOverlay]);

  // finger hint after 3s idle on my roll
  const canRoll = !!legal?.canRoll && !mode && ready;
  useEffect(() => {
    setHint(false);
    if (!canRoll) return;
    const t = setTimeout(() => setHint(true), 3000);
    return () => clearTimeout(t);
  }, [canRoll, pub?.cyc.n, pub?.activeId]);

  // ── choices on the board ──
  const choices: string[][] = useMemo(() => {
    if (!pub || !legal || !ready) return [];
    if (mode) {
      const s = mode.spec;
      if (s.kind === 'pawn') return s.classes;
      if (s.kind === 'swap') {
        if (mode.picks.length === 0) return [...new Set(s.pairs.flat())].map((id) => [id]);
        const a = mode.picks[0];
        const partners = s.pairs.filter(([x, y]) => x === a || y === a).map(([x, y]) => (x === a ? y : x));
        return [[a], ...partners.map((id) => [id])];
      }
      return [];
    }
    // the only move plays itself: nothing to choose, so show no choices while it waits
    if (iAmActive && pub.phase === 'TURN_ACT') return pub.timer?.kind === 'automove' ? [] : legal.moves.map((m) => m.pawnIds);
    if (pub.phase === 'CAPTURE') return legal.captureOptions.map((id) => [id]); // only the player who picks has any (the mover, or the Bully)
    return [];
  }, [pub, legal, mode, ready, iAmActive]);
  const tiles = mode?.spec.kind === 'tile' && ready ? mode.spec.tiles : undefined;

  const startMode = (card: CardId, spec: TargetSpec) => {
    const m: Mode = { card, spec, picks: [], tile: null, player: null };
    if (spec.kind === 'pawn' && spec.classes.length === 1) m.picks = [spec.classes[0][0]];
    if (spec.kind === 'swap' && spec.pairs.length === 1) m.picks = [...spec.pairs[0]]; // only one possible swap: nothing to choose
    if (spec.kind === 'player' && spec.ids.length === 1) m.player = spec.ids[0];
    setMode(m);
    if (pub?.phase === 'TURN_ACT') sendIntent({ type: 'CARD_MODE', active: true });
    sfx.pop();
  };
  const cancelMode = () => {
    if (pub?.phase === 'TURN_ACT') sendIntent({ type: 'CARD_MODE', active: false });
    setMode(null);
    setTrash(null);
  };
  const modeReady = !!mode && (
    mode.spec.kind === 'auto' || (mode.spec.kind === 'pawn' && mode.picks.length === 1) || (mode.spec.kind === 'swap' && mode.picks.length === 2) ||
    (mode.spec.kind === 'player' && !!mode.player) || (mode.spec.kind === 'tile' && mode.tile !== null)
  );
  const confirm = () => {
    if (!mode || !modeReady) return;
    const targets = mode.spec.kind === 'tile' ? { tile: mode.tile! } : mode.spec.kind === 'player' ? { playerId: mode.player! } : mode.spec.kind === 'auto' ? {} : { pawnIds: mode.picks };
    sendIntent({ type: 'PLAY_CARD', card: mode.card, targets });
    sfx.card();
    setMode(null);
  };

  const pickChoice = (idx: number) => {
    const ids = choices[idx];
    if (!ids) return;
    setPicker(null);
    if (!mode) { sendIntent(pub?.phase === 'CAPTURE' ? { type: 'CAPTURE_PICK', pawnId: ids[0] } : { type: 'MOVE', pawnId: ids[0] }); sfx.tick(); return; }
    sfx.tick();
    if (mode.spec.kind === 'pawn') setMode({ ...mode, picks: [ids[0]] });
    else if (mode.spec.kind === 'swap') {
      if (mode.picks[0] === ids[0]) setMode({ ...mode, picks: [] });
      else if (mode.picks.length === 0) {
        // one possible partner: take it too, so a single tap is enough
        const partners = mode.spec.pairs.filter(([x, y]) => x === ids[0] || y === ids[0]).map(([x, y]) => (x === ids[0] ? y : x));
        setMode({ ...mode, picks: partners.length === 1 ? [ids[0], partners[0]] : [ids[0]] });
      }
      else setMode({ ...mode, picks: [mode.picks[0], ids[0]] });
    }
  };

  const onCardTap = (card: CardId) => {
    if (!legal || !pub) return;
    if (pub.phase === 'REACTION' && card === 'dodge' && legal.canDodge) { sendIntent({ type: 'DODGE' }); sfx.pop(); return; }
    if (pub.phase === 'DISCARD' && pub.discardId === playerId) return;
    if (mode?.card === card) { cancelMode(); return; }
    const myTurn = pub.activeId === playerId && (pub.phase === 'TURN_ROLL' || pub.phase === 'TURN_ACT');
    const info = legal.cards[card];
    if (!info?.ok || !info.spec) {
      if (myTurn) setTrash({ card, armed: false }); // a card that can't be played right now can still be thrown away
      setShake({ card, reason: info?.reason ?? 'wait', n: Date.now() });
      sfx.error();
      setTimeout(() => setShake((s) => (s && Date.now() - s.n >= 850 ? null : s)), 900);
      return;
    }
    if (mode) sendIntent({ type: 'CARD_MODE', active: false });
    startMode(card, info.spec);
    setTrash({ card, armed: false });
  };
  const onTrashTap = (card: CardId) => {
    if (!trash || trash.card !== card) return;
    if (!trash.armed) { setTrash({ card, armed: true }); sfx.tick(); haptic(8); return; }
    if (mode) cancelMode();
    sendIntent({ type: 'DISCARD_CARD', card });
    setTrash(null);
    sfx.pop();
  };

  if (!pub) return null;
  const players = pub.players;
  const me_ = players.find((p) => p.id === playerId);
  const tv = pub.timer ? { id: pub.timer.id, kind: pub.timer.kind, ms: pub.timer.ms, of: pub.timer.of ?? pub.timer.ms, delay: pub.timer.lead - (performance.now() - app.pubAt) } : null;
  // the turn clock freezes (instead of restarting or hiding) while a card's Dodge window / discard / capture pick is on
  let baseTimer: { id: number | string; ms: number; of?: number; delay: number; hold?: number; wait?: boolean } | null = null;
  if (tv && pub.phase !== 'GAME_OVER') {
    if (tv.kind === 'turn' || tv.kind === 'countdown') {
      clock.current = { id: tv.id, ms: tv.ms, of: tv.of, lead: pub.timer!.lead, at: app.pubAt };
      baseTimer = { id: tv.id, ms: tv.ms, of: tv.of, delay: tv.delay, wait: !shown.settled || !visible };
    } else if (tv.kind === 'reaction' && clock.current) {
      // the Dodge window is the victim's business: everyone's turn line just keeps draining (the engine takes the window's time off the clock)
      const k = clock.current;
      baseTimer = { id: k.id, ms: k.ms, of: k.of, delay: 0 };
    } else if (tv.kind === 'reaction' || tv.kind === 'discard' || tv.kind === 'capture') {
      if (hold.current?.id !== tv.id) {
        const k = clock.current;
        hold.current = { id: tv.id, frac: k ? Math.max(0, Math.min(1, (k.ms - Math.max(0, performance.now() - k.at - k.lead)) / k.of)) : 0 };
      }
      baseTimer = { id: tv.id, ms: tv.ms, delay: 0, hold: hold.current.frac };
    }
  }
  // a card you just won (card tile, draft, event) only appears in the hand once the animation that earned it has finished
  const liveHand = me?.hand ?? [];
  if (shown.settled) settledHand.current = liveHand;
  const hand = (() => {
    if (shown.settled) return liveHand;
    // mid-animation: keep the cards you already had (minus any you played), hide the newly added ones
    const left = [...liveHand], out: CardId[] = [];
    for (const c of settledHand.current) { const k = left.indexOf(c); if (k >= 0) { out.push(c); left.splice(k, 1); } }
    return out;
  })();
  const discarding = pub.phase === 'DISCARD' && pub.discardId === playerId;
  const reacting = pub.phase === 'REACTION';
  const small = players.length >= 7;
  const avatarSelectable = (id: string) => mode?.spec.kind === 'player' && mode.spec.ids.includes(id);

  const onAvatar = (id: string) => {
    if (mode?.spec.kind === 'player') { if (mode.spec.ids.includes(id)) { setMode({ ...mode, player: id }); sfx.tick(); } return; }
    if (id === playerId || phaseOverlay) return;
    setEmoji(id);
    setDrawer(null);
  };

  const overlay = phaseOverlay ?? (emoji ? 'emoji' : drawer ? 'drawer' : null);
  // before the roll, the resting die/dice already match the round: two dice during Double, one otherwise
  const diceWant = pub.activeEvent?.id === 'double' && !pub.activeEvent.served.includes(pub.activeId) ? 2 : 1;
  const restDice = pub.phase === 'TURN_ROLL' && shown.settled && (!shown.dice || shown.dice.length !== diceWant)
    ? Array.from({ length: diceWant }, (_, i) => shown.dice?.[i] ?? shown.dice?.[0] ?? { face: 1 as const, value: 1 })
    : shown.dice;
  const wildRow = !!legal?.wild && iAmActive;
  const dieTap = () => {
    if (legal?.canRoll && !mode) { sendIntent({ type: 'ROLL' }); haptic(10); }
    bump((n) => n + 1);
  };
  // a capture pick is on: the die shows it (target + draining ring for the player picking, hourglass for everyone else)
  const capWait = pub.phase === 'CAPTURE' && !!pub.capture && ready;
  const capMine = capWait && pub.capture?.by === playerId;
  const dieCls = capWait ? 'waiting' : !iAmActive ? 'faded' : canRoll ? 'pulse' : '';
  const emojiTarget = emoji ?players.find((p) => p.id === emoji) : null;

  return (
    <div className={`game ${liteOn ? 'lite' : ''} ${prefs.reduced === 'on' ? 'reduced' : ''}`} ref={rootRef}
      onPointerDownCapture={() => { if (players.find((q) => q.id === playerId)?.afk) sendIntent({ type: 'BACK' }); }}>
      {app.pulse && <div className="screen-pulse" key={app.pulse.id} style={{ ['--pc' as any]: app.pulse.color }} />}
      {/* ───── top strip: rules, notices, settings ───── */}
      <div className="top">
        <button className="btn icon round" onClick={() => { setRulesFocus(null); setDrawer('rules'); }} aria-label="rules" disabled={!!phaseOverlay}><Icon name="book" size={24} /></button>
        <div className="top-mid">
          {pub.activeEvent && <EventChip id={pub.activeEvent.id} onLong={() => { setRulesFocus(pub.activeEvent!.id); setDrawer('rules'); }} />}
          {app.status === 'offline' && <span className="chip-off"><Icon name="wifioff" size={18} color="var(--accent)" /></span>}
          {pub.phase === 'DRAFT' && !me?.draft && !!pub.draft?.waiting.length && (() => {
            // you have picked: the game waits for the others (shown here instead of a sheet)
            const names = pub.draft!.waiting.map((id) => players.find((q) => q.id === id)?.name ?? 'Someone');
            return (
              <div className="toast wait-toast"><Icon name="card" size={22} color="var(--accent)" />
                <ToastText text={names.length === 1 ? `Waiting for ${names[0]} to pick a card` : `Waiting for ${names.length} players to pick a card`} />
                {tv?.kind === 'draft' && <TimerBar ms={tv.ms} of={tv.of} delay={tv.delay} id={tv.id} />}
              </div>
            );
          })()}
          {shown.toast && <div className="toast" key={shown.toast.id} style={{ ['--tc' as any]: shown.toast.color, ['--tms' as any]: `${shown.toast.ms}ms` }}><Icon name={shown.toast.icon} size={26} color={shown.toast.color} />{shown.toast.text && <ToastText text={shown.toast.text} />}</div>}
        </div>
        <button className="btn icon round" onClick={() => setDrawer('settings')} aria-label="settings" disabled={!!phaseOverlay}><Icon name="gear" size={24} /></button>
      </div>

      {/* ───── board ───── */}
      <div className="board-area">
        <Board
          pub={pub} shown={shown} viewerId={playerId}
          choices={choices} tiles={tiles}
          turnTimer={baseTimer}
          plates={{
            onTap: onAvatar,
            selectable: avatarSelectable,
            dim: (id) => !!mode && mode.spec.kind === 'player' && !avatarSelectable(id),
            threat: (id) => !!pub.capture && pub.capture.options.some((o) => pub.pawns.find((w) => w.id === o)?.ownerId === id),
            wait: (id) => (tv && ((tv.kind === 'draft' && pub.draft?.waiting?.includes(id)) || (tv.kind === 'capture' && id === pub.capture?.by && id !== playerId)) ? { id: tv.id, ms: tv.ms, of: tv.of, delay: tv.delay } : null),
          }}
          selected={mode?.picks} selectedTile={mode?.tile}
          mineTile={me?.mine?.tile ?? null}
          onPickChoice={pickChoice}
          onAmbiguous={(idxs) => setPicker(idxs)}
          onPickTile={(t) => { if (mode) { setMode({ ...mode, tile: t }); sfx.tick(); } }}
        />
      </div>

      {/* ───── bottom bar: react / cancel · die · chat / confirm ───── */}
      <div className="die-row">
        {mode && <span className="mode-text">{mode.spec.kind === 'swap' && mode.spec.pairs.length > 1 ? (mode.picks.length === 0 ? 'Tap the first pawn to swap' : mode.picks.length === 1 ? 'Now tap the pawn to swap it with' : 'Tap ✓ to swap, or tap a pawn to change') : CARD_TEXT[mode.card]}</span>}
        <div className="side left">
          {mode ? (
            <button className="btn round bad" onClick={cancelMode} aria-label="cancel"><Icon name="x" size={24} color="#fff" /></button>
          ) : (
            <div className="react-wrap">
              {reactOpen && (
                <div className="react-pop" role="menu">
                  {EMOJIS.map((e) => (
                    <button key={e} className="emo" onClick={() => {
                      send('chat', { text: e });
                      setReactOpen(false);
                    }}>{e}</button>
                  ))}
                </div>
              )}
              <button className="btn icon round" onClick={() => setReactOpen((o) => !o)} aria-label="reactions" disabled={!!phaseOverlay}><Icon name="smile" size={24} /></button>
            </div>
          )}
        </div>
        <div className="die-zone">
          <button className={`die-btn ${dieCls}`} onClick={dieTap} disabled={!canRoll && !director.busy} aria-label="die" data-anchor="die">
            <DieView dice={restDice} hideSum={pub.phase === 'TURN_ROLL'} seq={shown.rollSeq} instant={shown.rollInstant} settled={shown.settled} size={42} />
          </button>
          {capWait && (
            <span className={`die-wait ${capMine ? 'me' : ''}`} role="img" aria-label={capMine ? 'Tap a pawn to send home' : 'Waiting for the capture pick'}>
              {capMine && tv?.kind === 'capture' && <TimerRing ms={tv.ms} of={tv.of} delay={tv.delay} id={tv.id} color="#ff4d5e" />}
              <Icon name={capMine ? 'capture' : 'hourglass'} size={capMine ? 34 : 30} color={capMine ? '#ff4d5e' : '#fff'} />
            </span>
          )}
          {hint && canRoll && <span className="finger-hint"><Icon name="finger" size={34} color="#fff" /></span>}
        </div>
        <div className="side right">
          {mode ? (
            <button className={`btn round good ${modeReady ? '' : 'off'}`} onClick={confirm} disabled={!modeReady} aria-label="confirm"><Icon name="check" size={26} color="#fff" /></button>
          ) : (
            <div className="chat-wrap">
              {drawer !== 'chat' && stack.length > 0 && (
                <div className="chat-stack" aria-live="polite">
                  {stack.map((b) => (
                    <div key={b.id} className={`cbub ${b.out ? 'out' : ''}`}>
                      <span className="cb-text"><Token shape={b.shape} size={13} flat /><b>{b.name}</b> {b.text}</span>
                    </div>
                  ))}
                </div>
              )}
              <button className="btn icon round badge-host" onClick={() => setDrawer('chat')} aria-label="chat" disabled={!!phaseOverlay}>
                <Icon name="chat" size={24} />{app.unread > 0 && <span className="unread">{app.unread}</span>}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ───── hand row ───── */}
      <div className="hand-row">
        {mode ? null : (() => { const c = shake?.card; return c ? <span className="hand-tip">{CARD_TEXT[c]}</span> : null; })()}
        {picker && !phaseOverlay ? (
          <PickRow items={picker.map((i) => choices[i]).filter(Boolean)} pub={pub} title={pub.phase === 'CAPTURE' ? 'Send which pawn home?' : 'Which pawn?'} onClose={() => setPicker(null)} onPick={(k) => pickChoice(picker[k])} />
        ) : wildRow ? (
          <div className="wild-row">
            {[1, 2, 3, 4, 5, 6].map((v) => (
              <button key={v} className="wild-btn" onClick={() => { sendIntent({ type: 'PICK_WILD', value: v }); sfx.tick(); }} aria-label={String(v)}><Pips n={v} /></button>
            ))}
          </div>
        ) : (
          <div className={`hand ${iAmActive || reacting || discarding ? '' : 'inert'}`}>
            {hand.length === 0 && <span className="hand-empty" />}
            {hand.map((c, i) => {
              const info = legal?.cards[c];
              const isDodge = c === 'dodge';
              const st: 'ok' | 'no' | 'react' = isDodge && reacting && legal?.canDodge ? 'react' : info?.ok ? 'ok' : 'no';
              return (
                <HandCard key={c + i} card={c} state={st} selected={mode?.card === c} discarding={discarding}
                  timer={st === 'react' ? (tv?.kind === 'reaction' ? tv : null) : null}
                  reason={shake?.card === c ? shake.reason : null}
                  trash={trash && iAmActive && trash.card === c && hand.indexOf(c) === i ? { armed: trash.armed, onTap: () => onTrashTap(c) } : null}
                  onTap={() => { if (discarding) { sendIntent({ type: 'DISCARD', index: i }); sfx.pop(); } else onCardTap(c); }}
                  onLong={() => { setRulesFocus(c); setDrawer('rules'); }} />
              );
            })}
          </div>
        )}
      </div>
      <div className="safe" />

      <FxLayer director={director} shown={shown} root={rootRef} />

      {/* ───── overlays (one at a time) ───── */}
      <Presence>
        {overlay === 'draft' && <DraftOverlay pub={pub} me={me} timer={tv && tv.kind === 'draft' ? tv : null} />}
        {overlay === 'vote' && <VoteOverlay pub={holding && heldVote.current ? { ...pub, phase: 'EVENT_VOTE', vote: heldVote.current.vote } : pub} me={me} timer={tv && tv.kind === 'vote' ? tv : null} />}
        {overlay === 'over' && <GameOver pub={pub} playerId={playerId} lobby={lobby} />}
        {overlay === 'emoji' && emojiTarget && <EmojiRing target={{ id: emojiTarget.id, shape: emojiTarget.colorShape, name: emojiTarget.name }} onClose={() => setEmoji(null)} />}
        {overlay === 'drawer' && drawer === 'chat' && <ChatDrawer chat={app.chat} playerId={playerId} players={players} onClose={() => setDrawer(null)} />}
        {overlay === 'drawer' && drawer === 'rules' && <RulebookDrawer focus={rulesFocus} onClose={() => setDrawer(null)} />}
        {overlay === 'drawer' && drawer === 'settings' && <SettingsDrawer inGame onClose={() => setDrawer(null)} />}
      </Presence>
      {void me_}
    </div>
  );
}

function EventChip({ id, onLong }: { id: any; onLong: () => void }) {
  const lp = useLongPress(onLong, () => {});
  return <button className="event-chip" {...lp}><Icon name={id} size={20} color="#c9a8ff" /><span>{EVENT_NAMES[id as keyof typeof EVENT_NAMES]}</span></button>;
}

export { CARDS };
export const _unused = useCallback;
