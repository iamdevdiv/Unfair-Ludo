import { useEffect, useState } from 'react';
import { RulebookDrawer, SettingsDrawer } from './Drawers';
import { Presence } from './Overlays';
import { PACKS, type PackId } from '@ludo/engine';
import { Icon } from './icons';
import { COLORS, Token } from './shapes';
import { createRoom, joinRoom, lastSession, leaveRoom, rejoinLast, send, useApp } from './store';

const PACK_NAME: Record<PackId, string> = { classic: 'Classic', chaos: 'Chaos', anarchy: 'Anarchy' };
const PACK_TEXT: Record<PackId, string> = {
  classic: 'Almost normal Ludo. Only 4 gentle cards (Shield, Reroll, Turbo, Revive). No wild die, no events.',
  chaos: 'All 12 cards, a rare wild die, and a random event every few rounds.',
  anarchy: 'Pure mayhem. Attack cards (Hijack, Recoil, Freeze, Steal) show up more, you pick 2 cards, hold 4, and events come often.',
};
const PACK_ICON: Record<PackId, string> = { classic: 'shield', chaos: 'bolt', anarchy: 'mine' };

export function Home() {
  const app = useApp();
  const [name, setName] = useState('');
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '');
  const [tab, setTab] = useState<'create' | 'join'>(() => (new URLSearchParams(location.search).get('room') ? 'join' : 'create'));
  const busy = app.status === 'connecting';
  const [last, setLast] = useState(() => lastSession());
  const [drawer, setDrawer] = useState<'rules' | 'settings' | null>(null);
  const nm = name.trim().slice(0, 14);
  const remember = () => localStorage.setItem('unfairludo.name', nm);
  return (
    <div className="home">
      <button className="btn icon round home-corner left" onClick={() => setDrawer('rules')} aria-label="rules"><Icon name="book" size={24} /></button>
      <button className="btn icon round home-corner right" onClick={() => setDrawer('settings')} aria-label="settings"><Icon name="gear" size={24} /></button>
      <div className="logo">
        <div className="logo-pawns">{[0, 1, 2, 3].map((i) => <Token key={i} shape={i} size={44} />)}</div>
        <h1><span>UNFAIR</span><span className="l2">LUDO</span></h1>
      </div>
      {last && !busy && (
        <div className="rejoin">
          <span>Rejoin room <b>{last.code}</b></span>
          <button className="btn primary" onClick={() => { void rejoinLast(); }}>Rejoin</button>
          <button className="btn icon round" aria-label="dismiss" onClick={() => { localStorage.removeItem('unfairludo.last'); setLast(null); }}><Icon name="x" size={16} /></button>
        </div>
      )}
      <input className="field" value={name} maxLength={14} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="off" />
      <div className="seg home-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'create'} className={tab === 'create' ? 'on' : ''} onClick={() => setTab('create')}><Icon name="plus" size={20} /><span>Create</span></button>
        <button role="tab" aria-selected={tab === 'join'} className={tab === 'join' ? 'on' : ''} onClick={() => setTab('join')}><Icon name="users" size={20} /><span>Join</span></button>
      </div>
      {tab === 'create' ? (
        <>
          <div className="tab-note">Start a new game and share the room code with your friends.</div>
          <button className="btn primary wide big" disabled={!nm || busy} onClick={() => { remember(); void createRoom(nm); }}>
            <Icon name="plus" size={26} color="#1a1d3b" /><span>Create room</span>
          </button>
          {!nm ? <div className="hint">Type your name first</div> : null}
        </>
      ) : (
        <>
          <div className="tab-note">Got a code from a friend? Enter it to jump in.</div>
          <input className="field code" value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} placeholder="ABCD" autoCapitalize="characters" />
          <button className={`btn wide big ${nm && code.length === 4 && !busy ? 'primary' : ''}`} disabled={!nm || code.length !== 4 || busy} onClick={() => { remember(); void joinRoom(code, nm); }}>
            <Icon name="users" size={26} /><span>Join room</span>
          </button>
          {!nm || code.length !== 4 ? <div className="hint">{!nm ? 'Type your name first' : 'Enter the 4-letter room code'}</div> : null}
        </>
      )}
      {app.error && <div className="err"><Icon name="nomove" size={20} color="var(--bad)" /> {app.error}</div>}
      <Presence>
        {drawer === 'rules' && <RulebookDrawer focus={null} onClose={() => setDrawer(null)} />}
        {drawer === 'settings' && <SettingsDrawer inGame={false} onClose={() => setDrawer(null)} />}
      </Presence>
    </div>
  );
}

export function Lobby() {
  const app = useApp();
  const lobby = app.lobby;
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  useEffect(() => { if (app.lobbyToast) { const t = setTimeout(() => (app as any), 1500); return () => clearTimeout(t); } }, [app.lobbyToast]);
  if (!lobby) return <div className="home"><Icon name="hourglass" size={36} /></div>;
  const me = lobby.players.find((p) => p.id === app.playerId);
  const host = lobby.hostId === app.playerId;
  const readyAll = lobby.players.filter((p) => p.connected).every((p) => p.ready || p.id === lobby.hostId);
  const share = `${location.origin}${location.pathname}?room=${lobby.code}`;
  const set = (patch: object) => send('settings', patch);
  return (
    <div className="lobby">
      <div className="lobby-top">
        <button className="btn icon round" onClick={leaveRoom} aria-label="leave"><Icon name="back" size={20} /></button>
        <button className="code-pill" onClick={() => { navigator.clipboard?.writeText(lobby.code).catch(() => {}); setCopied('code'); setTimeout(() => setCopied(null), 1200); }} aria-label="copy room code">
          {copied === 'code' ? <span className="cp-done">Code copied</span> : <><span className="cp-lbl">Room</span>{lobby.code.split('').map((c, i) => <b key={i}>{c}</b>)}</>}
        </button>
        <button className="btn primary share-btn" onClick={async () => {
          const data = { title: 'Unfair Ludo', text: `Join my Unfair Ludo game! Room ${lobby.code}`, url: share };
          try {
            if (navigator.share) { await navigator.share(data); return; }
          } catch { return; } // user closed the share sheet
          navigator.clipboard?.writeText(share).catch(() => {});
          setCopied('link'); setTimeout(() => setCopied(null), 1600);
        }}>
          <Icon name={copied === 'link' ? 'check' : 'share'} size={18} color="#1a1d3b" /><span>{copied === 'link' ? 'Copied' : 'Invite'}</span>
        </button>
      </div>

      {host && (
        <div className="settings-box">
          <div className="lbl">Card set</div>
          <div className="seg">
            {(Object.keys(PACKS) as PackId[]).map((p) => (
              <button key={p} className={lobby.settings.pack === p ? 'on' : ''} onClick={() => set({ pack: p })}><Icon name={PACK_ICON[p]} size={20} /><span>{PACK_NAME[p]}</span></button>
            ))}
          </div>
          <div className="pack-info"><Icon name={PACK_ICON[lobby.settings.pack]} size={20} color="var(--accent)" /><span>{PACK_TEXT[lobby.settings.pack]}</span></div>
          <div className="two">
            <div>
              <div className="lbl">Seconds per turn</div>
              <div className="seg">
                {[20, 30, 45].map((s) => <button key={s} className={lobby.settings.timerSec === s ? 'on' : ''} onClick={() => set({ timerSec: s })}><span>{s}</span></button>)}
              </div>
            </div>
            <div>
              <div className="lbl">Max players</div>
              <div className="seg">
                {[2, 3, 4, 5, 6, 7, 8].map((n) => <button key={n} className={lobby.settings.maxPlayers === n ? 'on' : ''} onClick={() => set({ maxPlayers: n })}><span>{n}</span></button>)}
              </div>
            </div>
          </div>
          <div className="lbl">Head start</div>
          <div className="seg">
            <button className={!lobby.settings.headStart ? 'on' : ''} onClick={() => set({ headStart: false })}><span>Off</span></button>
            <button className={lobby.settings.headStart ? 'on' : ''} onClick={() => set({ headStart: true })}><span>1 pawn out</span></button>
          </div>
        </div>
      )}
      {!host && (
        <div className="settings-box ro">
          <div className="pack-info"><Icon name={PACK_ICON[lobby.settings.pack]} size={20} color="var(--accent)" /><span>{PACK_TEXT[lobby.settings.pack]}</span></div>
          <span className="ro-pill"><Icon name={PACK_ICON[lobby.settings.pack]} size={18} />{PACK_NAME[lobby.settings.pack]} cards</span>
          <span className="ro-pill"><Icon name="hourglass" size={18} />{lobby.settings.timerSec}s per turn</span>
          {lobby.settings.headStart && <span className="ro-pill"><Icon name="bolt" size={18} />Head start</span>}
          <span className="ro-pill"><Icon name="users" size={18} />up to {lobby.settings.maxPlayers}</span>
        </div>
      )}

      {/* players come last: the list grows downward, so nothing above it (settings) ever moves */}
      <div className="lbl players-lbl">Players <span className="count">{lobby.players.length}/{lobby.settings.maxPlayers}</span></div>
      <div className="plist dense">
        {lobby.players.map((p) => (
          <div key={p.id} className={`prow ${p.connected ? '' : 'off'} ${p.id === app.playerId ? 'me' : ''}`} style={{ ['--seat' as any]: COLORS[p.colorShape] }}>
            <Token shape={p.colorShape} size={30} />
            <span className="pname">{p.name}</span>
            {p.id === lobby.hostId && <Icon name="crown" size={20} color="#ffd23f" />}
            {p.id !== lobby.hostId && <Icon name={p.ready ? 'check' : 'hourglass'} size={20} color={p.ready ? 'var(--good)' : 'var(--ink-dim)'} />}
          </div>
        ))}
        {lobby.players.length < lobby.settings.maxPlayers && <div className="prow empty"><span className="empty-dot" /><span className="pname">Waiting…</span></div>}
      </div>

      <div className="lobby-foot">
      <div className="foot-hint">{host ? (lobby.players.filter((p) => p.connected).length < 2 ? 'Waiting for another player' : !readyAll ? 'Waiting for everyone to get ready' : '') : (me?.ready ? 'Waiting for the host to start' : '')}</div>
      {host ? (
        <button className="btn primary wide big" disabled={lobby.players.filter((p) => p.connected).length < 2 || !readyAll} onClick={() => send('start')}>
          <Icon name="die" size={22} color="#1a1d3b" /><span>Start game</span>
        </button>
      ) : (
        <button className={`btn wide big ${me?.ready ? 'good' : 'primary'}`} onClick={() => send('ready', { ready: !me?.ready })}>
          <Icon name="check" size={28} color={me?.ready ? '#fff' : '#1a1d3b'} /><span>{me?.ready ? "I'm ready" : 'Ready'}</span>
        </button>
      )}
      </div>
    </div>
  );
}
