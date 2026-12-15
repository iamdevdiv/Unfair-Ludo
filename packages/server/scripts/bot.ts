// Dev helper (not a test): fills a room with simple bots so you can play the UI alone.
//   npx tsx scripts/bot.ts ABCD 3        -> 3 bots join room ABCD
import { Client } from 'colyseus.js';

const [code = '', count = '1'] = process.argv.slice(2);
const base = process.env.SERVER ?? 'http://localhost:2567';
const names = ['Robo', 'Beep', 'Zap', 'Tango', 'Kiwi', 'Moss', 'Pixel'];
const r = (n: number) => Math.floor(Math.random() * n);

async function spawn(i: number) {
  const res = await fetch(`${base}/api/room/${code.toUpperCase()}`);
  if (!res.ok) throw new Error('room not found');
  const { roomId } = await res.json();
  const client = new Client(base.replace('http', 'ws'));
  const room = await client.joinById(roomId, { name: names[i % names.length] });
  let busy = false;
  room.send('ready', { ready: true });
  room.onMessage('lobby', (l: any) => { if (!l.started) room.send('ready', { ready: true }); });
  room.onMessage('snap', (m: any) => {
    const { pub, me } = m;
    if (!me || busy) return;
    const L = me.legal;
    const act = (fn: () => void, ms = 500 + r(900)) => { busy = true; setTimeout(() => { busy = false; try { fn(); } catch { /* */ } }, ms); };
    const send = (x: any) => room.send('intent', x);
    if (pub.phase === 'DRAFT' && me.draft) return act(() => send({ type: 'DRAFT_PICK', index: r(3), discard: 0 }), 600);
    if (pub.phase === 'EVENT_VOTE' && me.myVote === null) return act(() => send({ type: 'VOTE', index: r(3) }), 800);
    if (pub.phase === 'DISCARD' && pub.discardId === room.sessionId) return act(() => send({ type: 'DISCARD', index: 0 }));
    if (pub.phase === 'CAPTURE' && L.captureOptions?.length) return act(() => send({ type: 'CAPTURE_PICK', pawnId: L.captureOptions[r(L.captureOptions.length)] }), 400);
    if (pub.phase === 'REACTION' && L.canDodge) return act(() => send({ type: 'DODGE' }), 300);
    if (L.canRoll) return act(() => send({ type: 'ROLL' }));
    if (L.wild) return act(() => send({ type: 'PICK_WILD', value: 1 + r(6) }));
    if (L.moves.length > 1) {
      const playable = Object.entries(L.cards).filter(([, c]: any) => c.ok);
      if (playable.length && Math.random() < 0.3) {
        const [card, info]: any = playable[r(playable.length)];
        const s = info.spec; let targets: any = {};
        if (s.kind === 'pawn') targets = { pawnIds: [s.classes[r(s.classes.length)][0]] };
        else if (s.kind === 'swap') targets = { pawnIds: s.pairs[r(s.pairs.length)] };
        else if (s.kind === 'player') targets = { playerId: s.ids[r(s.ids.length)] };
        else if (s.kind === 'tile') targets = { tile: s.tiles[r(s.tiles.length)] };
        return act(() => send({ type: 'PLAY_CARD', card, targets }));
      }
      const mv = L.moves[r(L.moves.length)];
      return act(() => send({ type: 'MOVE', pawnId: mv.pawnIds[0] }));
    }
  });
  room.onError((c: number, msg?: string) => console.log('bot error', c, msg));
  return room;
}

for (let i = 0; i < Number(count); i++) await spawn(i);
console.log(`${count} bot(s) joined ${code}`);
