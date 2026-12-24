import { randomBytes } from 'node:crypto';
import { Client, Room, ServerError } from '@colyseus/core';
import { deleteRoom, saveRoom, type SavedRoom } from './persist';
import {
  EMOJIS, ROOM_LETTERS, createGame, publicView, privateView, reduce, shuffle,
  type Action, type GameState, type GEvent, type Intent, type Rng, type Settings,
} from '@ludo/engine';

const cryptoRng: Rng = { next: () => randomBytes(4).readUInt32LE(0) / 4294967296 };

export const codeToRoom = new Map<string, string>();

/** Saved games the server itself is bringing back. A browser can send `restore` when it creates a room, but never one of these objects. */
export const trustedSaves = new WeakSet<SavedRoom>();

function makeCode(): string {
  for (let tries = 0; tries < 200; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += ROOM_LETTERS[Math.floor(cryptoRng.next() * ROOM_LETTERS.length)];
    if (c !== 'KCIR' && c !== 'TRUH' && !codeToRoom.has(c)) return c; // KCIR and TRUH are reserved: the client sends them to a rickroll
  }
  throw new Error('no room codes left');
}

/** `secret` proves a returning player owns their seat after a server restart; it is only ever sent to that player */
interface LobbyPlayer { id: string; name: string; colorShape: number; ready: boolean; connected: boolean; joined: number; secret: string }
interface ChatMsg { id: number; from: string; name: string; text: string; t: number }

const liveRooms = new Set<LudoRoom>();
let shuttingDown = false;
/** save every room right now (called when the process is told to stop) */
export function flushAllRooms() {
  shuttingDown = true;
  for (const r of liveRooms) r.saveNow();
}

/** how long a restored room waits for its players before giving up */
const RESTORE_WAIT_SEC = 600;

const INTENTS = new Set(['ROLL', 'PICK_WILD', 'MOVE', 'CAPTURE_PICK', 'PLAY_CARD', 'CARD_MODE', 'DODGE', 'DRAFT_PICK', 'VOTE', 'DISCARD', 'DISCARD_CARD', 'BACK', 'LEAVE']);

export class LudoRoom extends Room {
  maxClients = 8;
  code = '';
  hostId = '';
  settings: Settings = { pack: 'chaos', timerSec: 30, maxPlayers: 8 };
  lobby: LobbyPlayer[] = [];
  game: GameState | null = null;
  armedId = -1;
  armedAt = 0;
  timerHandle: NodeJS.Timeout | null = null;
  chat: ChatMsg[] = [];
  chatSeq = 0;
  lastChatAt = new Map<string, number>();
  lastEmojiAt = new Map<string, number>();
  /** /rig: whatever these players type in the chat is replaced by the message set for them */
  rigged = new Map<string, string>();
  /** /rig: when the host presses Start, everyone (the host too) is sent to the rickroll and the game does not start */
  rickroll = false;
  joinSeq = 0;
  /** connection id → the player it plays as. They differ only after a restart, when a player comes back on a fresh connection. */
  seatOf = new Map<string, string>();
  graceTimers = new Map<string, NodeJS.Timeout>();
  idleTimer: NodeJS.Timeout | null = null;
  saveTimer: NodeJS.Timeout | null = null;

  /** a message the handlers cannot make sense of is logged and ignored, rather than stopping the server */
  onUncaughtException(e: Error, method: string) { console.error('error in', method, e.message); }

  pid(client: Client) { return this.seatOf.get(client.sessionId) ?? client.sessionId; }

  onCreate(options?: { restore?: SavedRoom }) {
    liveRooms.add(this);
    const saved = options?.restore && trustedSaves.has(options.restore) ? options.restore : undefined;
    if (saved) this.restore(saved); else this.code = makeCode();
    codeToRoom.set(this.code, this.roomId);
    this.setMetadata({ code: this.code } as any);
    this.setSeatReservationTime(20);

    this.onMessage('ready', (client, m: { ready: boolean }) => {
      const p = this.lp(this.pid(client));
      if (!p || this.game) return;
      const next = this.pid(client) === this.hostId ? true : !!m?.ready;
      if (p.ready === next) return;
      p.ready = next;
      this.sendLobby();
    });
    this.onMessage('slot', (client, m: { colorShape: number }) => {
      const p = this.lp(this.pid(client));
      if (!p || this.game) return;
      const v = Number(m?.colorShape);
      if (!Number.isInteger(v) || v < 0 || v > 7 || this.lobby.some((q) => q.colorShape === v)) return;
      p.colorShape = v;
      this.sendLobby();
    });
    this.onMessage('settings', (client, m: Partial<Settings>) => {
      if (this.pid(client) !== this.hostId || this.game) return;
      if (m.pack && ['classic', 'chaos', 'anarchy'].includes(m.pack)) this.settings.pack = m.pack;
      if (m.timerSec && [20, 30, 45].includes(m.timerSec)) this.settings.timerSec = m.timerSec as 20 | 30 | 45;
      if (m.maxPlayers && m.maxPlayers >= 2 && m.maxPlayers <= 8) this.settings.maxPlayers = Math.max(m.maxPlayers, this.lobby.length);
      if (typeof m.headStart === 'boolean') this.settings.headStart = m.headStart;
      this.sendLobby();
    });
    this.onMessage('start', (client) => {
      if (this.pid(client) !== this.hostId || this.game) return;
      const here = this.lobby.filter((p) => p.connected);
      if (here.length < 2) return client.send('toast', { icon: 'users' });
      if (!here.every((p) => p.ready || p.id === this.hostId)) return client.send('toast', { icon: 'check' });
      if (this.rickroll) { this.clients.forEach((c) => c.send('rickroll')); return; }
      this.startGame(here);
    });
    this.onMessage('rematch', (client) => {
      if (this.pid(client) !== this.hostId || !this.game || this.game.phase !== 'GAME_OVER') return;
      this.endGameToLobby();
    });
    this.onMessage('intent', (client, m: Intent) => {
      if (!this.game || !m || typeof m.type !== 'string' || !INTENTS.has(m.type)) return;
      const action = { ...m, playerId: this.pid(client) } as Action;
      this.dispatch(action, client);
    });
    this.onMessage('chat', (client, m: { text: string }) => {
      const p = this.lp(this.pid(client));
      const text = String(m?.text ?? '').trim().slice(0, 200);
      if (!p || !text) return;
      const now = Date.now();
      if (now - (this.lastChatAt.get(p.id) ?? 0) < 1000) return;
      this.lastChatAt.set(p.id, now);
      const msg: ChatMsg = { id: ++this.chatSeq, from: p.id, name: p.name, text: this.rigged.get(p.id) ?? text, t: now };
      this.chat.push(msg);
      if (this.chat.length > 50) this.chat.shift();
      this.broadcast('chat', msg);
      this.markDirty();
    });
    this.onMessage('emoji', (client, m: { toId: string; emoji: string }) => {
      const now = Date.now();
      const from = this.pid(client);
      if (now - (this.lastEmojiAt.get(from) ?? 0) < 2000) return;
      if (!EMOJIS.includes(m?.emoji) || !this.lp(m?.toId)) return;
      this.lastEmojiAt.set(from, now);
      this.broadcast('emoji', { fromId: from, toId: m.toId, emoji: m.emoji, n: ++this.chatSeq });
    });
    this.onMessage('sync', (client) => this.sendSnapshot(client, true));

    if (saved) {
      // nobody is connected yet: wait for them to come back, and keep the room alive meanwhile
      this.autoDispose = false;
      this.idleTimer = setTimeout(() => { if (this.clients.length === 0) this.disconnect(); }, RESTORE_WAIT_SEC * 1000);
      for (const p of this.lobby) this.startGrace(p.id);
      if (this.game?.timer) {
        // the clock carries on from where it was, but players get a few seconds to reconnect first
        const total = this.game.timer.lead + this.game.timer.ms;
        this.armTimer(Math.max(total - saved.elapsed, 8000));
      }
    }
  }

  onAuth(_client: Client, options: any) {
    const rs = options?.resume;
    if (rs && typeof rs === 'object') {
      // a player coming back to their seat (after a server restart): proven by the secret they were given when they joined
      const p = typeof rs.pid === 'string' ? this.lp(rs.pid) : undefined;
      const inGame = this.game?.players.find((x) => x.id === p?.id);
      if (!p || !p.secret || typeof rs.secret !== 'string' || rs.secret !== p.secret || inGame?.left) throw new ServerError(4004, 'Seat not found');
      return { resume: p.id };
    }
    if (this.game) throw new ServerError(4002, 'Game in progress');
    if (this.lobby.length >= this.settings.maxPlayers) throw new ServerError(4003, 'Room is full');
    return true;
  }

  onJoin(client: Client, options: { name?: string }) {
    const back = (client.auth as { resume?: string } | undefined)?.resume;
    if (back) { this.comeBack(client, back); return; }
    this.seatOf.set(client.sessionId, client.sessionId);
    let name = String(options?.name ?? '').trim().slice(0, 14) || 'Player';
    const base = name;
    let n = 2;
    while (this.lobby.some((p) => p.name.toLowerCase() === name.toLowerCase())) name = `${base} ${n++}`.slice(0, 14);
    const free = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !this.lobby.some((p) => p.colorShape === i)) ?? 0;
    const isFirst = this.lobby.length === 0;
    this.lobby.push({ id: client.sessionId, name, colorShape: free, ready: isFirst, connected: true, joined: ++this.joinSeq, secret: randomBytes(18).toString('hex') });
    if (isFirst) this.hostId = client.sessionId;
    client.send('hello', { playerId: client.sessionId, code: this.code, secret: this.lp(client.sessionId)!.secret });
    this.sendLobby();
    for (const m of this.chat) client.send('chat', m);
  }

  /** a player returning to their seat on a new connection (after a server restart) */
  comeBack(client: Client, id: string) {
    this.seatOf.set(client.sessionId, id);
    this.cancelGrace(id);
    this.keepAlive();
    const p = this.lp(id);
    if (p) p.connected = true;
    if (this.game) this.dispatch({ type: 'SET_CONN', playerId: id, connected: true });
    else this.sendLobby();
    client.send('hello', { playerId: id, code: this.code, secret: p?.secret });
    client.send('lobby', this.lobbyView());
    this.sendSnapshot(client, true);
    for (const m of this.chat) client.send('chat', m);
  }

  /** the room was restored and has players again: from here on it disposes itself like any other room */
  keepAlive() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.autoDispose = true;
  }

  startGrace(id: string) {
    this.cancelGrace(id);
    this.graceTimers.set(id, setTimeout(() => {
      this.graceTimers.delete(id);
      if (this.lp(id)?.connected) return;
      this.dropSeat(id);
    }, (this.game ? 300 : RESTORE_WAIT_SEC) * 1000));
  }
  cancelGrace(id: string) {
    const t = this.graceTimers.get(id);
    if (t) clearTimeout(t);
    this.graceTimers.delete(id);
  }
  /** nobody came back for this player: a game goes on without them, a lobby simply loses them */
  dropSeat(id: string) {
    if (this.game) this.dispatch({ type: 'MARK_AFK', playerId: id });
    else this.removePlayer(id);
  }

  async onLeave(client: Client, consented: boolean) {
    const id = this.pid(client);
    // the same player is already back on another connection: this one is just a stale socket
    if (this.clients.some((c) => c !== client && this.pid(c) === id)) return;
    if (consented) { this.removePlayer(id); return; }
    const p = this.lp(id);
    if (p) p.connected = false;
    if (this.game) this.dispatch({ type: 'SET_CONN', playerId: id, connected: false });
    else this.sendLobby();
    try {
      // hold the seat for minutes, not seconds: a backgrounded phone or a flaky connection can be gone a while
      const back = await this.allowReconnection(client, this.game ? 300 : 600);
      const q = this.lp(id);
      if (q) q.connected = true;
      if (this.game) this.dispatch({ type: 'SET_CONN', playerId: id, connected: true });
      else this.sendLobby();
      back.send('hello', { playerId: id, code: this.code, secret: q?.secret });
      back.send('lobby', this.lobbyView());
      this.sendSnapshot(back, true);
      for (const m of this.chat) back.send('chat', m);
    } catch {
      // they may have come back on a fresh connection meanwhile (after a restart): then they are not gone
      if (this.clients.some((c) => this.pid(c) === id)) return;
      this.dropSeat(id);
    }
  }

  onDispose() {
    liveRooms.delete(this);
    codeToRoom.delete(this.code);
    if (this.timerHandle) clearTimeout(this.timerHandle);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    for (const t of this.graceTimers.values()) clearTimeout(t);
    if (!shuttingDown) deleteRoom(this.code); // a room that ended on purpose is not restored
  }

  // ───────── saving ─────────
  /** save soon (not on every keystroke of a burst of actions) */
  markDirty() {
    if (this.saveTimer || shuttingDown) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.saveNow(); }, 250);
  }

  saveNow() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const g = this.game;
    saveRoom({
      v: 1,
      savedAt: Date.now(),
      code: this.code,
      hostId: this.hostId,
      settings: this.settings,
      lobby: this.lobby.map(({ id, name, colorShape, ready, joined, secret }) => ({ id, name, colorShape, ready, joined, secret })),
      game: g,
      chat: this.chat,
      chatSeq: this.chatSeq,
      joinSeq: this.joinSeq,
      rigged: [...this.rigged],
      elapsed: g?.timer ? Math.max(0, Date.now() - this.armedAt) : 0,
    });
  }

  restore(s: SavedRoom) {
    this.code = s.code;
    this.hostId = s.hostId;
    this.settings = s.settings;
    this.lobby = s.lobby.map((p) => ({ ...p, connected: false }));
    this.game = s.game;
    if (this.game) for (const p of this.game.players) p.connected = false;
    this.chat = s.chat;
    this.chatSeq = s.chatSeq;
    this.joinSeq = s.joinSeq;
    this.rigged = new Map(s.rigged);
  }

  // ───────── lobby helpers ─────────
  lp(id: string) { return this.lobby.find((p) => p.id === id); }

  removePlayer(id: string) {
    if (this.game) {
      this.dispatch({ type: 'LEAVE', playerId: id });
      const p = this.lp(id);
      if (p) p.connected = false;
      return;
    }
    this.lobby = this.lobby.filter((p) => p.id !== id);
    if (this.hostId === id) {
      const next = this.lobby.filter((p) => p.connected).sort((a, b) => a.joined - b.joined)[0];
      this.hostId = next?.id ?? '';
      if (next) next.ready = true;
    }
    this.sendLobby();
  }

  lobbyView() {
    return {
      code: this.code, hostId: this.hostId, settings: this.settings, started: !!this.game,
      players: this.lobby.map(({ id, name, colorShape, ready, connected }) => ({ id, name, colorShape, ready, connected })),
    };
  }
  sendLobby() { this.broadcast('lobby', this.lobbyView()); this.markDirty(); }

  // ───────── game ─────────
  startGame(here: LobbyPlayer[]) {
    const order = shuffle(cryptoRng, here);
    const { state, events } = createGame(
      { players: order.map((p) => ({ id: p.id, name: p.name, colorShape: p.colorShape })), settings: { ...this.settings } },
      cryptoRng,
    );
    // dev only: LUDO_START_HAND=recoil (or 'recoil,swap') puts those cards in everyone's starting hand
    const give = (process.env.LUDO_START_HAND ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (give.length) for (const p of state.players) p.hand.push(...(give as typeof p.hand));
    // lobby members that were not connected simply do not play
    this.lobby = this.lobby.filter((p) => here.includes(p));
    this.game = state;
    this.armedId = -1;
    this.sendLobby();
    this.afterChange(events, false);
  }

  endGameToLobby() {
    if (this.timerHandle) clearTimeout(this.timerHandle);
    this.timerHandle = null;
    this.game = null;
    this.armedId = -1;
    this.lobby = this.lobby.filter((p) => p.connected);
    for (const p of this.lobby) p.ready = p.id === this.hostId;
    if (!this.lp(this.hostId)) this.hostId = this.lobby[0]?.id ?? '';
    this.chat = [];
    this.broadcast('reset', {});
    this.sendLobby();
  }

  dispatch(action: Action, from?: Client) {
    if (!this.game) return;
    // a card play keeps the turn clock running: tell the engine how much of it is already used (never trust the client for this)
    if (action.type === 'PLAY_CARD' || action.type === 'DODGE') action.elapsed = this.game.timer ? Math.max(0, Date.now() - this.armedAt - this.game.timer.lead) : 0;
    let res;
    try { res = reduce(this.game, action, cryptoRng); } catch (e) {
      console.error('reduce failed', action, e);
      from?.send('rejected', { reason: 'error' });
      return;
    }
    if (res.error) {
      if (from && action.type !== 'TIMEOUT') from.send('rejected', { reason: res.error, type: action.type });
      return;
    }
    this.game = res.state;
    this.afterChange(res.events, false);
  }

  afterChange(events: GEvent[], snapshot: boolean) {
    this.armTimer();
    this.markDirty();
    for (const client of this.clients) this.sendSnapshot(client, snapshot, events);
  }

  /** `remaining`: arm for less than the timer's full length (a restored room picks its clock up part-way) */
  armTimer(remaining?: number) {
    const g = this.game;
    if (!g || !g.timer) {
      if (this.timerHandle) clearTimeout(this.timerHandle);
      this.timerHandle = null;
      this.armedId = -1;
      return;
    }
    if (g.timer.id === this.armedId) return;
    if (this.timerHandle) clearTimeout(this.timerHandle);
    this.armedId = g.timer.id;
    const total = g.timer.lead + g.timer.ms;
    const wait = remaining ?? total;
    this.armedAt = Date.now() - (total - wait);
    const id = g.timer.id;
    this.timerHandle = setTimeout(() => this.dispatch({ type: 'TIMEOUT', timerId: id }), wait);
  }

  sendSnapshot(client: Client, snapshot: boolean, events: GEvent[] = []) {
    const g = this.game;
    if (!g) { client.send('lobby', this.lobbyView()); return; }
    const pub = publicView(g);
    if (pub.timer) {
      const elapsed = Math.max(0, Date.now() - this.armedAt);
      const lead = Math.max(0, pub.timer.lead - elapsed);
      const spent = Math.max(0, elapsed - pub.timer.lead);
      pub.timer = { ...pub.timer, lead, ms: Math.max(0, pub.timer.ms - spent) };
    }
    const me = this.pid(client);
    const isPlayer = g.players.some((p) => p.id === me);
    client.send('snap', {
      pub,
      me: isPlayer ? privateView(g, me) : null,
      events: snapshot ? [] : events,
      snapshot,
      playerId: me,
    });
  }
}
