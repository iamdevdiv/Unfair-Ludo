import { useCallback, useEffect, useState } from 'react';
import { httpBase } from './store';

interface RigPlayer { id: string; name: string; rig: string }

/** /rig: enter a room code, pick a player, set the message that replaces whatever they type in the chat (empty = stop) */
export function Rig() {
  const [code, setCode] = useState('');
  const [players, setPlayers] = useState<RigPlayer[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const [rick, setRick] = useState(false);

  const call = useCallback(async (c: string, body?: { playerId: string; text: string } | { rickroll: boolean }) => {
    try {
      const res = await fetch(`${httpBase}/api/rig/${c}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
      if (!res.ok) { setPlayers(null); setNote(res.status === 404 ? 'Room not found' : 'Something went wrong'); return null; }
      const data: { players: RigPlayer[]; rickroll: boolean } = await res.json();
      setPlayers(data.players); setRick(data.rickroll); setNote(null);
      return data.players;
    } catch { setPlayers(null); setNote('Could not reach the server'); return null; }
  }, []);

  // the list loads as soon as the code is complete
  useEffect(() => {
    setSel(null); setText('');
    if (code.length === 4) void call(code); else { setPlayers(null); setNote(null); }
  }, [code, call]);

  const pick = (p: RigPlayer) => { setSel(p.id); setText(p.rig); setNote(null); };
  const save = async () => {
    if (!sel) return;
    const list = await call(code, { playerId: sel, text });
    if (list) setNote(text.trim() ? 'Set. Their next message will be replaced.' : 'Cleared. They can chat normally.');
  };

  return (
    <div className="phone" style={{ overflowY: 'auto', padding: '28px 20px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h1 style={{ fontFamily: 'var(--font-display, inherit)', fontSize: 34, margin: 0, textAlign: 'center' }}>RIG</h1>
      <input className="field code" value={code} maxLength={4} autoFocus autoCapitalize="characters" autoComplete="off" placeholder="ABCD"
        onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
      {players && (
        <>
          <div style={{ display: 'grid', gap: 8 }}>
            {players.map((p) => (
              <button key={p.id} className={`btn ${sel === p.id ? 'primary' : ''}`} onClick={() => pick(p)} style={{ justifyContent: 'start', display: 'grid', gridTemplateColumns: '1fr auto', textAlign: 'left', gap: 10, padding: '8px 16px', minHeight: 52 }}>
                <span>{p.name}</span>
                {p.rig && <span style={{ fontSize: 13, opacity: 0.8, maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>“{p.rig}”</span>}
              </button>
            ))}
            {!players.length && <div style={{ textAlign: 'center', opacity: 0.7 }}>Nobody in the room yet</div>}
          </div>
          {sel && (
            <>
              <input className="field" value={text} maxLength={200} placeholder="Message to send instead" autoComplete="off"
                onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} />
              <button className="btn primary" onClick={() => void save()} style={{ minHeight: 54 }}>{text.trim() ? 'Set message' : 'Clear message'}</button>
            </>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 6px', fontWeight: 800, fontSize: 17 }}>
            <input type="checkbox" checked={rick} style={{ width: 24, height: 24, accentColor: '#ffd23f' }}
              onChange={async (e) => { const on = e.target.checked; setRick(on); const l = await call(code, { rickroll: on }); if (l) setNote(on ? 'Armed: when the host starts, everyone gets rickrolled.' : 'Rickroll off.'); }} />
            Rickroll
          </label>
          <button className="btn" onClick={() => void call(code)} style={{ minHeight: 44 }}>Refresh players</button>
        </>
      )}
      {note && <div role="status" style={{ textAlign: 'center', fontWeight: 800, color: 'var(--accent)' }}>{note}</div>}
    </div>
  );
}
