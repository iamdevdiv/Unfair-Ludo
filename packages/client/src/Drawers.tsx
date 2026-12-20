import { Fragment, useEffect, useRef, useState } from 'react';
import { CARDS, CHAT_CHIPS, EVENT_IDS, EVENT_NAMES, type CardId, type EventId, type LogEntry } from '@ludo/engine';
import { CARD_TEXT, EVENT_TEXT } from './text';
import { Icon } from './icons';
import { Sheet } from './Overlays';
import { CardArt, EventArt } from './ui';
import { DemoPlayer } from './Demo';
import { prefs, setPref, sfx, subscribePrefs } from './audio';
import { leaveRoom, send, setState, type ChatMsg } from './store';
import { COLORS, Token } from './shapes';
import { useSyncExternalStore } from 'react';

// ───────────────── history ─────────────────
function Who({ id, players }: { id?: string; players: { id: string; name: string; colorShape: number }[] }) {
  const p = players.find((q) => q.id === id);
  if (!p) return <b>someone</b>;
  return <span className="who"><Token shape={p.colorShape} size={16} /><b>{p.name}</b></span>;
}
function LogRow({ e, players }: { e: LogEntry; players: { id: string; name: string; colorShape: number }[] }) {
  const by = <Who id={e.by} players={players} />, to = <Who id={e.to} players={players} />;
  const cardName = e.card ? (CARDS[e.card as CardId]?.name ?? e.card) : '';
  let icon: JSX.Element, text: JSX.Element, sub: string | null = null;
  switch (e.type) {
    case 'capture': icon = <Icon name="capture" size={30} color="#ff6b6b" />; text = <>{by} sent {to}'s pawn home</>; break;
    case 'bullied': icon = <Icon name="bully" size={30} color="#ff6b6b" />; text = <>{by} bullied {to}'s pawn home</>; break;
    case 'mine': icon = <Icon name="mine" size={30} color="#ff6b6b" />; text = <>{to}'s pawn hit {by}'s mine</>; break;
    case 'finish': icon = <Icon name="trophy" size={30} color="#ffd23f" />; text = <>{by} got a pawn to the finish</>; break;
    case 'card': icon = e.card && e.card in CARDS ? <CardArt card={e.card as CardId} size={34} /> : <Icon name="card" size={30} />; text = <>{by} played <b>{cardName}</b>{e.to ? <> on {to}</> : null}</>; break;
    case 'dodge': icon = <Icon name="dodge" size={30} color="#7ee0ff" />; text = <>{by} dodged {to}'s <b>{cardName}</b></>; break;
    case 'sixes': icon = <Icon name="die" size={30} />; text = <>{by} rolled three sixes</>; break;
    case 'afk': icon = <Icon name="zzz" size={30} />; text = <>{by} went away</>; break;
    case 'left': icon = <Icon name="leave" size={30} />; text = <>{by} left the game</>; break;
    case 'frozen': icon = <Icon name="freeze" size={30} color="#7ee0ff" />; text = <>{by} missed a turn, frozen</>; break;
    default: icon = <EventArt id={e.event!} size={36} />; text = <><b>{EVENT_NAMES[e.event!]}</b></>; sub = e.auto ? 'Picked by the game' : 'Won the vote'; break;
  }
  return (
    <div className="log-row">
      <span className="log-icon">{icon}</span>
      <span className="log-text"><span>{text}</span>{sub && <span className="log-sub">{sub}</span>}</span>
    </div>
  );
}

// ───────────────── chat ─────────────────
export function ChatDrawer({ chat, log, playerId, players, onClose }: { chat: ChatMsg[]; log: LogEntry[]; playerId: string; players: { id: string; name: string; colorShape: number }[]; onClose: () => void }) {
  const [text, setText] = useState('');
  const [tab, setTab] = useState<'chat' | 'history'>('chat');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { setState({ chatOpen: true, unread: 0 }); return () => setState({ chatOpen: false }); }, []);
  // keyed on the newest message, not the count: the history is capped, so once it is full the length never changes again
  useEffect(() => { if (tab === 'chat') list.current?.scrollTo({ top: 1e9 }); }, [chat[chat.length - 1]?.id, tab]);
  const sendText = (t: string) => { const v = t.trim(); if (v) { send('chat', { text: v }); setText(''); } };
  return (
    <Sheet onClose={onClose} cls="drawer chat">
      <div className="seg chat-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}><Icon name="chat" size={20} /><span>Chat</span></button>
        <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}><Icon name="book" size={20} /><span>History</span></button>
      </div>
      {/* both tabs share one grid cell, so the sheet keeps the Chat tab's height whichever one is showing */}
      <div className="chat-panes">
        <div className={`pane chat-pane ${tab === 'chat' ? '' : 'off'}`} aria-hidden={tab !== 'chat'}>
          <div className="chat-list" ref={list}>
            {chat.map((m) => {
              const pl = players.find((p) => p.id === m.from);
              return (
                <div key={m.id} className={`msg ${m.from === playerId ? 'mine' : ''}`}>
                  {pl && <Token shape={pl.colorShape} size={22} />}
                  <span className="bubble"><b>{m.name}</b> {m.text}</span>
                </div>
              );
            })}
          </div>
          <div className="chips">
            {CHAT_CHIPS.map((c) => <button key={c} className="chip" tabIndex={tab === 'chat' ? 0 : -1} onClick={() => sendText(c)}>{c}</button>)}
          </div>
          <form className="chat-input" onSubmit={(e) => { e.preventDefault(); sendText(text); }}>
            <input value={text} maxLength={200} tabIndex={tab === 'chat' ? 0 : -1} onChange={(e) => setText(e.target.value)} placeholder="…" enterKeyHint="send" />
            <button className="btn primary icon" type="submit" tabIndex={tab === 'chat' ? 0 : -1} aria-label="send"><Icon name="check" size={22} color="#1a1d3b" /></button>
          </form>
        </div>
        <div className={`pane hist-pane ${tab === 'history' ? '' : 'off'}`} aria-hidden={tab !== 'history'}>
          <div className="chat-list event-log">
            {log.length === 0 && <span className="log-empty">Nothing has happened yet</span>}
            {[...log].reverse().map((e, i, all) => (
              <Fragment key={e.id}>
                {(i === 0 || all[i - 1].round !== e.round) && <span className="log-round">Round {e.round}</span>}
                <LogRow e={e} players={players} />
              </Fragment>
            ))}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

// ───────────────── rulebook ─────────────────
const RULE_CARDS = (Object.keys(CARDS) as CardId[]).filter((c) => c !== 'dodge' || true);
function ruleName(id: string): string {
  if (id === 'capture') return 'Capture';
  if (id in CARDS) return CARDS[id as CardId].name;
  return EVENT_NAMES[id as EventId] ?? id;
}
function ruleText(id: string): string {
  if (id === 'capture') return "Land exactly on an opponent's pawn to send it back to their base. You roll again.";
  if (id in CARD_TEXT) return CARD_TEXT[id as CardId];
  return EVENT_TEXT[id as EventId] ?? '';
}

export function RulebookDrawer({ focus, onClose }: { focus: string | null; onClose: () => void }) {
  const [sel, setSel] = useState<string>(focus && focus !== 'capture' ? focus : 'hijack');
  return (
    <Sheet onClose={onClose} cls="drawer rules">
      <div className="demo-wrap"><DemoPlayer key={sel} id={sel} /></div>
      <div className="rule-info">
        <span className="rule-title">{ruleName(sel)}</span>
        <span className="rule-desc">{ruleText(sel)}</span>
      </div>
      <div className="rule-scroll">
        <div className="lbl">Cards <small>(in your hand)</small></div>
        <div className="rule-grid">
          {RULE_CARDS.map((c) => (
            <button key={c} className={`rule-btn ${sel === c ? 'on' : ''}`} onClick={() => setSel(c)} aria-label={CARDS[c].name}>
              <CardArt card={c} size={34} />
            </button>
          ))}
        </div>
        <div className="lbl">Events <small>(happen to everyone)</small></div>
        <div className="rule-grid">
          {EVENT_IDS.map((e) => (
            <button key={e} className={`rule-btn event ${sel === e ? 'on' : ''}`} onClick={() => setSel(e)} aria-label={EVENT_NAMES[e]}>
              <EventArt id={e} size={34} />
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

// ───────────────── settings ─────────────────
function useP() { return useSyncExternalStore(subscribePrefs, () => JSON.stringify(prefs)); }
export function SettingsDrawer({ onClose, inGame }: { onClose: () => void; inGame: boolean }) {
  useP();
  const [sure, setSure] = useState(false);
  const cycle = <K extends 'lite' | 'reduced'>(k: K) => setPref(k, (prefs[k] === 'auto' ? 'on' : prefs[k] === 'on' ? 'off' : 'auto') as any);
  return (
    <Sheet onClose={onClose} cls="drawer settings">
      <div className="set-row">
        <button className={`toggle ${prefs.sound ? 'on' : ''}`} onClick={() => { setPref('sound', !prefs.sound); if (!prefs.sound) sfx.pop(); }}><Icon name="sound" size={26} /><small>Sound {prefs.sound ? 'on' : 'off'}</small></button>
        <button className={`toggle ${prefs.haptics ? 'on' : ''}`} onClick={() => { setPref('haptics', !prefs.haptics); sfx.tick(); }}><Icon name="vibrate" size={26} /><small>Vibrate {prefs.haptics ? 'on' : 'off'}</small></button>
        <button className={`toggle tri ${prefs.lite}`} onClick={() => cycle('lite')}><Icon name="bolt" size={26} /><small>Fewer effects: {prefs.lite}</small></button>
        <button className={`toggle tri ${prefs.reduced}`} onClick={() => cycle('reduced')}><Icon name="eye" size={26} /><small>Less motion: {prefs.reduced}</small></button>
      </div>
      {inGame && (
        <div className="set-row">
          {!sure
            ? <button className="btn danger wide" onClick={() => setSure(true)}><Icon name="leave" size={22} /><span>Leave game</span></button>
            : <><button className="btn danger wide" onClick={() => { leaveRoom(); }}><Icon name="check" size={22} color="#fff" /><span>Yes, leave</span></button><button className="btn wide" onClick={() => setSure(false)}><Icon name="x" size={22} /><span>Stay</span></button></>}
        </div>
      )}
    </Sheet>
  );
}

export { COLORS };
