import { useEffect, useRef, useState } from 'react';
import { CARDS, CHAT_CHIPS, EVENT_IDS, EVENT_NAMES, type CardId, type EventId } from '@ludo/engine';
import { CARD_TEXT, EVENT_TEXT } from './text';
import { Icon } from './icons';
import { Sheet } from './Overlays';
import { CardArt, EventArt } from './ui';
import { DemoPlayer } from './Demo';
import { prefs, setPref, sfx, subscribePrefs } from './audio';
import { leaveRoom, send, setState, type ChatMsg } from './store';
import { COLORS, Token } from './shapes';
import { useSyncExternalStore } from 'react';

// ───────────────── chat ─────────────────
export function ChatDrawer({ chat, playerId, players, onClose }: { chat: ChatMsg[]; playerId: string; players: { id: string; colorShape: number }[]; onClose: () => void }) {
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { setState({ chatOpen: true, unread: 0 }); return () => setState({ chatOpen: false }); }, []);
  useEffect(() => { list.current?.scrollTo({ top: 1e9 }); }, [chat.length]);
  const sendText = (t: string) => { const v = t.trim(); if (v) { send('chat', { text: v }); setText(''); } };
  return (
    <Sheet onClose={onClose} cls="drawer chat">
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
        {CHAT_CHIPS.map((c) => <button key={c} className="chip" onClick={() => sendText(c)}>{c}</button>)}
      </div>
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); sendText(text); }}>
        <input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="…" enterKeyHint="send" />
        <button className="btn primary icon" type="submit" aria-label="send"><Icon name="check" size={22} color="#1a1d3b" /></button>
      </form>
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
              <EventArt id={e} size={34} /><span className="rule-cap">{EVENT_NAMES[e]}</span>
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
