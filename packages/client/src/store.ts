import { COLORS } from './shapes';
import { useSyncExternalStore } from 'react';
import { Client, Room } from 'colyseus.js';
import type { Intent, PrivateState, PublicState, Settings } from '@ludo/engine';
import { Director } from './director';
import { sfx } from './audio';

export interface LobbyPlayer { id: string; name: string; colorShape: number; ready: boolean; connected: boolean }
export interface LobbyView { code: string; hostId: string; settings: Settings; started: boolean; players: LobbyPlayer[] }
export interface ChatMsg { id: number; from: string; name: string; text: string; t: number }

export interface AppState {
  status: 'idle' | 'connecting' | 'online' | 'offline';
  error: string | null;
  playerId: string;
  code: string;
  lobby: LobbyView | null;
  pub: PublicState | null;
  me: PrivateState | null;
  chat: ChatMsg[];
  unread: number;
  pulse: { id: number; color: string } | null;
  chatOpen: boolean;
  lobbyToast: string | null;
  rejectAt: number;
  pubAt: number;
}

const initial: AppState = {
  status: 'idle', error: null, playerId: '', code: '', lobby: null, pub: null, me: null, chat: [], unread: 0, pulse: null, chatOpen: false, lobbyToast: null, rejectAt: 0, pubAt: 0,
};
let state: AppState = initial;
const subs = new Set<() => void>();
export function setState(p: Partial<AppState>) { state = { ...state, ...p }; subs.forEach((f) => f()); }
export const getState = () => state;
export function useApp(): AppState { return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state); }

export const director = new Director();

const dev = location.port === '5173' || location.port === '5174';
export const httpBase = dev ? `http://${location.hostname}:2567` : location.origin;
const wsBase = dev ? `ws://${location.hostname}:2567` : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
const client = new Client(wsBase);
let room: Room | null = null;
let leaving = false;
const SESSION = 'unfairludo.session';
/** the last room this browser was in: lets a new tab (or a reopened browser) offer a one-tap rejoin */
const LAST = 'unfairludo.last';
const LAST_MAX_AGE = 30 * 60 * 1000;
/** the seat itself: lets us get back into a game after the server restarted (the connection token dies with the server, this does not) */
const SEAT = 'unfairludo.seat';
const SEAT_MAX_AGE = 3 * 60 * 60 * 1000; // as long as the server keeps a saved room
function savedSeat(): { code: string; pid: string; secret: string } | null {
  try {
    // this tab's own seat first (two tabs in one browser can be two different players), then the browser's last one
    const l = JSON.parse(sessionStorage.getItem(SEAT) || localStorage.getItem(SEAT) || 'null');
    if (l && l.code && l.pid && l.secret && Date.now() - l.at < SEAT_MAX_AGE) return l;
  } catch { /* */ }
  return null;
}
/** get back into the room: the connection token while the server is still the same one, else the seat (the server restarted and restored the game) */
async function reenter(token: string | null): Promise<Room> {
  if (token) { try { return await client.reconnect(token); } catch { /* the room is gone from this server: try the seat */ } }
  const seat = savedSeat();
  if (!seat) throw new Error('no_seat');
  const res = await fetch(`${httpBase}/api/room/${seat.code}`);
  if (!res.ok) throw new Error('not_found');
  const { roomId } = await res.json();
  return await client.joinById(roomId, { resume: { pid: seat.pid, secret: seat.secret } });
}
export function lastSession(): { token: string; code: string } | null {
  try {
    const l = JSON.parse(localStorage.getItem(LAST) || 'null');
    if (l && l.token && Date.now() - l.at < LAST_MAX_AGE) return { token: l.token, code: l.code ?? '' };
  } catch { /* */ }
  const seat = savedSeat();
  return seat ? { token: '', code: seat.code } : null;
}

function attach(r: Room) {
  room = r;
  // ignore anything a room says after we've left it (the server still sends a last snapshot while the socket closes)
  const on = (type: string, fn: (m: any) => void) => r.onMessage(type, (m: any) => { if (room === r) fn(m); });
  sessionStorage.setItem(SESSION, JSON.stringify({ token: r.reconnectionToken }));
  localStorage.setItem(LAST, JSON.stringify({ token: r.reconnectionToken, code: state.code, at: Date.now() }));
  on('hello', (m: { playerId: string; code: string; secret?: string }) => {
    director.viewerId = m.playerId;
    if (m.secret) {
      const seat = JSON.stringify({ code: m.code, pid: m.playerId, secret: m.secret, at: Date.now() });
      sessionStorage.setItem(SEAT, seat);
      localStorage.setItem(SEAT, seat);
    }
    setState({ playerId: m.playerId, code: m.code, status: 'online', error: null });
    localStorage.setItem(LAST, JSON.stringify({ token: r.reconnectionToken, code: m.code, at: Date.now() }));
  });
  on('lobby', (m: LobbyView) => setState({ lobby: m, code: m.code }));
  on('reset', () => { director.syncShown(director.pub ?? ({ pawns: [], dice: null } as any)); setState({ pub: null, me: null, chat: [], unread: 0 }); });
  on('snap', (m: { pub: PublicState; me: PrivateState | null; events: any[]; snapshot: boolean; playerId: string }) => {
    director.viewerId = m.playerId;
    director.push(m.pub, m.events, m.snapshot);
    setState({ pub: m.pub, me: m.me, playerId: m.playerId, status: 'online', pubAt: performance.now() });
  });
  on('chat', (m: ChatMsg) => {
    const s = state;
    if (s.chat.some((c) => c.id === m.id)) return;
    setState({ chat: [...s.chat.slice(-49), m], unread: s.chatOpen || m.from === s.playerId ? s.unread : s.unread + 1 });
  });
  on('emoji', (m: { fromId: string; toId: string; emoji: string }) => {
    const pl = state.pub?.players ?? [];
    const from = pl.find((p) => p.id === m.fromId), to = pl.find((p) => p.id === m.toId);
    director.flight(`base:${m.fromId}`, `base:${m.toId}`, m.emoji, from && to ? `${from.name} → ${to.name}` : undefined);
    if (m.toId === state.playerId) {
      sfx.pop();
      // the screen pulse lands when the emoji does
      setTimeout(() => setState({ pulse: { id: Date.now(), color: from ? COLORS[from.colorShape] : '#ffd23f' } }), 1800);
    }
  });
  on('rickroll', () => { location.href = RICKROLL; });
  on('rejected', () => { sfx.error(); setState({ rejectAt: Date.now() }); });
  on('toast', (m: { icon: string }) => setState({ lobbyToast: m.icon }));
  r.onLeave((code: number) => {
    if (leaving) return;
    if (code === 1000) { reset(); return; }
    setState({ status: 'offline' });
    void reconnectLoop();
  });
  r.onError(() => {});
}

let looping = false;
let kick: (() => void) | null = null;
/** The server holds a seat for several minutes, so keep trying that long. A wake-up (tab visible, network back, Retry button) cuts the wait. */
async function reconnectLoop() {
  if (looping) return;
  looping = true;
  const started = Date.now();
  let tries = 0;
  try {
    while (!leaving && Date.now() - started < 9.5 * 60 * 1000) {
      await new Promise<void>((res) => { const t = setTimeout(res, tries < 20 ? 1500 : 4000); kick = () => { clearTimeout(t); res(); }; });
      kick = null;
      tries++;
      try {
        const saved = JSON.parse(sessionStorage.getItem(SESSION) || 'null');
        if (!saved && !savedSeat()) break;
        const r = await reenter(saved?.token ?? null);
        attach(r);
        return;
      } catch { /* keep trying */ }
    }
    if (!leaving) reset('Connection lost');
  } finally { looping = false; }
}

/** Called when the tab becomes visible again, the network returns, or the player taps Retry. */
export function wake() {
  if (leaving) return;
  if (room && !looping && room.connection && !room.connection.isOpen) { setState({ status: 'offline' }); void reconnectLoop(); }
  kick?.();
}

export function reset(error: string | null = null) {
  sessionStorage.removeItem(SESSION);
  localStorage.removeItem(LAST);
  localStorage.removeItem(SEAT);
  sessionStorage.removeItem(SEAT);
  room = null;
  director.syncShown({ pawns: [], dice: null } as any);
  setState({ ...initial, error });
}

function readable(e: any): string {
  const msg = String(e?.message ?? e);
  if (/in progress/i.test(msg)) return 'Game in progress';
  if (/full/i.test(msg)) return 'Room is full';
  if (/server busy/i.test(msg)) return 'Server busy, try later';
  if (/too many rooms/i.test(msg)) return 'Too many new rooms. Wait a bit.';
  if (/not.?found|not_found|locked|invalid/i.test(msg)) return 'Room not found';
  return 'Could not connect';
}

export async function createRoom(name: string) {
  setState({ status: 'connecting', error: null });
  leaving = false;
  try { attach(await client.create('ludo', { name })); } catch (e) { setState({ status: 'idle', error: readable(e) }); }
}

const RICKROLL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
/** KCIR is never handed out as a room code; anyone who opens or types it gets rickrolled */
export function trollCode(code: string | null | undefined): boolean {
  if ((code ?? '').toUpperCase() !== 'KCIR') return false;
  location.href = RICKROLL;
  return true;
}

/** TRUH is also never handed out, but opening a link with it loads the page normally: the rickroll happens when Join is pressed */
const JOIN_TROLL = 'TRUH';

export async function joinRoom(code: string, name: string) {
  if (trollCode(code)) return;
  if (code.toUpperCase() === JOIN_TROLL) { location.href = RICKROLL; return; }
  setState({ status: 'connecting', error: null });
  leaving = false;
  try {
    const res = await fetch(`${httpBase}/api/room/${code.toUpperCase()}`);
    if (!res.ok) throw new Error('not_found');
    const { roomId } = await res.json();
    attach(await client.joinById(roomId, { name }));
  } catch (e) { setState({ status: 'idle', error: readable(e) }); }
}

let resuming = false;
export async function tryResume() {
  if (resuming || room) return;
  resuming = true;
  const saved = JSON.parse(sessionStorage.getItem(SESSION) || 'null');
  if (!saved) { resuming = false; return; }
  setState({ status: 'connecting' });
  leaving = false;
  try { attach(await reenter(saved.token)); } catch { if (!room) { sessionStorage.removeItem(SESSION); setState({ status: 'idle' }); } }
  resuming = false;
}

/** one-tap rejoin from the home page (a new tab or a reopened browser) */
export async function rejoinLast() {
  const l = lastSession();
  if (!l || room) return;
  setState({ status: 'connecting', error: null });
  leaving = false;
  try { attach(await reenter(l.token || null)); }
  catch { localStorage.removeItem(LAST); localStorage.removeItem(SEAT); setState({ status: 'idle', error: 'That game is no longer available' }); }
}

export function leaveRoom() {
  leaving = true;
  const r = room;
  if (r) { try { r.send('intent', { type: 'LEAVE' }); } catch { /* */ } r.leave(true); }
  reset();
}

export const send = (type: string, payload: unknown = {}) => { room?.send(type, payload); };
export const sendIntent = (i: Intent) => { room?.send('intent', i); };
