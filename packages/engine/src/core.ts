import { CARDS, EVENT_IDS, EVENT_LASTING, EVENT_MINE, PACKS, TIMING } from './constants';
import { armsFor, isCardTile, isSafeTile, progressForTile, seatWedges, tileArm, trackTile } from './board';
import { pickWeighted, rint, shuffle } from './rng';
import type {
  Action, CardId, CardInfo, Cycle, EventId, Face, GameState, GEvent, Legal, LogEntry, MoveClass, Pawn, Player, Rng,
  Settings, TargetSpec, Targets, TimerKind,
} from './types';

// ───────────────────────── context ─────────────────────────
interface Ctx { S: GameState; ev: GEvent[]; rng: Rng; emit(type: string, data?: Record<string, any>): void }

const FINISH_OFFSET = 5;

export const P = (S: GameState, id: string): Player => S.players.find((p) => p.id === id)!;
export const activeP = (S: GameState): Player => S.players[S.activeSeat];
export const livePawns = (S: GameState): Pawn[] => S.pawns.filter((p) => !p.gone);
export const finishProgress = (S: GameState) => S.T + FINISH_OFFSET;
/** the event that applies to the active player's turn right now: an event works once on each player's turn, so a player who already had it
 *  (a Switch can bring them round again) plays that turn normally */
const evId = (S: GameState): EventId | null => (S.activeEvent && !S.activeEvent.served.includes(activeP(S).id) ? S.activeEvent.id : null);

export function tileOf(S: GameState, pawn: Pawn): number | null {
  if (pawn.gone || pawn.progress < 1 || pawn.progress >= S.T) return null;
  return trackTile(P(S, pawn.ownerId).start, pawn.progress, S.T);
}
export function pawnsAtTile(S: GameState, tile: number): Pawn[] {
  return livePawns(S).filter((p) => tileOf(S, p) === tile);
}
export const scoreOf = (S: GameState, pid: string) =>
  livePawns(S).filter((p) => p.ownerId === pid).reduce((s, p) => s + p.progress, 0);
const activePlayers = (S: GameState) => S.players.filter((p) => !p.left);

// ───────────────────────── creation ─────────────────────────
export function newCycle(n: number): Cycle {
  return { n, cardPlayed: false, cardMode: false, moved: false, hasSix: false, capture: false, finish: false, mine: false, noMove: false, modeGranted: false, held: null };
}

/** `forId`: who the card is for. A player with no pawn in the base is never dealt a Revive: it could not be played. */
export function drawCard(rng: Rng, S: Pick<GameState, 'pack' | 'pawns'>, exclude: CardId[] = [], forId?: string): CardId {
  const noRevive = forId !== undefined && !S.pawns.some((p) => p.ownerId === forId && !p.gone && p.progress === 0);
  const skip = noRevive ? [...exclude, 'resurrect' as CardId] : exclude;
  let from = S.pack.pool.filter((c) => !skip.includes(c));
  if (!from.length) from = S.pack.pool.filter((c) => !exclude.includes(c));
  const items = from
    .map((c) => ({ item: c, w: CARDS[c].weight * (S.pack.boost.includes(c) ? 2 : 1) }));
  return pickWeighted(rng, items);
}
function drawOptions(rng: Rng, S: GameState, n = 3): CardId[] {
  const out: CardId[] = [];
  while (out.length < n && out.length < S.pack.pool.length) out.push(drawCard(rng, S, out));
  return out;
}

export function createGame(
  init: { players: { id: string; name: string; colorShape: number }[]; settings: Settings },
  rng: Rng,
): { state: GameState; events: GEvent[] } {
  const n = init.players.length;
  const wedges = seatWedges(n);
  const arms = armsFor(n);
  const T = 13 * arms;
  const pack = PACKS[init.settings.pack];
  const players: Player[] = init.players.map((p, i) => ({
    id: p.id, seat: i, name: p.name, colorShape: p.colorShape, wedge: wedges[i], start: 13 * wedges[i],
    hand: [], sixDrought: 0, frozen: false, thawImmune: false, afk: false, left: false, connected: true, missedTurns: 0,
  }));
  const pawns: Pawn[] = [];
  for (const pl of players) for (let k = 0; k < 4; k++) pawns.push({ id: `${pl.id}:${k}`, ownerId: pl.id, progress: k === 0 && init.settings.headStart ? 1 : 0, shield: 0, gone: false });
  const S: GameState = {
    phase: 'DRAFT', round: 0, activeSeat: 0, dir: 1, consecutiveSixes: 0, dice: null, roll: null, wildPending: false,
    cyc: newCycle(1), players, pawns, mines: [], activeEvent: null, lastEventId: null, log: [], eventSlots: 0, votedEvents: [],
    lastHijackVictimId: null, lastRecoilVictimId: null, settings: init.settings, pack, arms, T,
    draft: null, vote: null, reaction: null, discard: null, capture: null, timer: null, timerSeq: 0, eventSeq: 0,
    turnTimedOut: false, winner: null, ranking: [],
  };
  const c = mkCtx(S, rng);
  c.emit('game_start', { seats: players.map((p) => p.id) });
  S.draft = { kind: 'start', entries: {} };
  for (const p of players) S.draft.entries[p.id] = { options: drawOptions(rng, S), picksLeft: pack.draftPicks, done: false };
  setTimer(c, 'draft', TIMING.draftMs, 0);
  return { state: S, events: c.ev };
}

export const LOG_KEPT = 150;
export const LOG_SHOWN = 80;
const ownerOf = (S: GameState, pawnId: string) => S.pawns.find((p) => p.id === pawnId)?.ownerId;

/** the events worth keeping in the history: things that happen to someone and are easy to miss */
function logLine(S: GameState, e: GEvent): LogEntry | null {
  const base = { id: e.id, round: S.round };
  switch (e.type) {
    case 'capture': return { ...base, type: 'capture', by: ownerOf(S, e.byPawnId), to: e.ownerId };
    case 'bullied': return { ...base, type: 'bullied', by: e.bullyId, to: e.ownerId };
    case 'mine_explode': return { ...base, type: 'mine', by: e.mineOwners?.[0], to: e.ownerId };
    case 'finish': return { ...base, type: 'finish', by: e.ownerId };
    case 'card_play': {
      const to = e.targetId ?? (e.pawnIds?.length ? ownerOf(S, e.pawnIds[0]) : undefined);
      return { ...base, type: 'card', by: e.playerId, to: to && to !== e.playerId ? to : undefined, card: e.card };
    }
    case 'dodge': return { ...base, type: 'dodge', by: e.playerId, to: e.actorId, card: e.card };
    case 'three_sixes': return { ...base, type: 'sixes', by: e.playerId };
    case 'afk': return { ...base, type: 'afk', by: e.playerId };
    case 'left': return { ...base, type: 'left', by: e.playerId };
    case 'turn_skipped': return e.reason === 'frozen' ? { ...base, type: 'frozen', by: e.playerId } : null;
    case 'event_start': return { ...base, type: 'event', event: e.eventId, auto: !!e.auto };
    default: return null;
  }
}

function mkCtx(S: GameState, rng: Rng): Ctx {
  const ev: GEvent[] = [];
  return {
    S, ev, rng,
    emit(type, data = {}) {
      const e = { id: ++S.eventSeq, type, ...data };
      ev.push(e);
      const l = logLine(S, e);
      if (l) { S.log.push(l); if (S.log.length > LOG_KEPT) S.log.shift(); }
    },
  };
}

// ───────────────────────── timers ─────────────────────────
function animLead(c: Ctx): number {
  let ms = 0;
  for (const e of c.ev) {
    if (e.type === 'roll') ms += TIMING.rollLead;
    else if (e.type === 'move') ms += Math.min(Math.abs(e.to - e.from), 12) * 140;
    else if (e.type === 'capture' || e.type === 'mine_explode' || e.type === 'bullied') ms += 520;
    else if (e.type === 'card_play') ms += 450;
    else if (e.type === 'displace') ms += 500;
  }
  return Math.min(ms, 2200);
}
function setTimer(c: Ctx, kind: TimerKind, ms: number, lead = 0, of = ms) {
  c.S.timerSeq++;
  c.S.timer = { id: c.S.timerSeq, kind, ms, lead, of };
}
/** the Dodge window is not a pause: the time it took comes off the turn clock the card play set aside */
function spendHeld(S: GameState, ms: number) {
  const h = S.cyc.held;
  if (h) h.ms = Math.max(1500, h.ms - Math.max(0, Math.min(ms, TIMING.reactionMs + 450)));
}
/** a turn/countdown timer that resumes the clock left when a card was played (a new roll or a new turn starts a fresh one) */
function setTurnTimer(c: Ctx, kind: 'turn' | 'countdown', ms: number, lead: number) {
  const h = c.S.cyc?.held;
  if (h) setTimer(c, kind, h.ms, lead, h.of); else setTimer(c, kind, ms, lead);
}
function clearTimer(c: Ctx) { c.S.timer = null; }
const turnMs = (S: GameState) => S.settings.timerSec * 1000;

// ───────────────────────── moves ─────────────────────────
/** destination progress for a dice-move of `amount` by `pawn`, or null if illegal */
function moveDest(S: GameState, pawn: Pawn, amount: number, mode: 'normal' | 'turbo'): number | null {
  if (pawn.gone) return null;
  const p = pawn.progress;
  let to: number;
  if (evId(S) === 'reverse') {
    if (p <= 1 || p >= S.T) return null;
    to = Math.max(1, p - amount);
  } else if (p === 0) {
    if (mode !== 'normal' || !S.cyc.hasSix) return null;
    // a six lets the pawn out onto the start tile; whatever the other dice show (Double) is walked on from there
    to = 1 + Math.max(0, amount - 6);
  } else {
    to = p + amount;
    if (to > S.T + FINISH_OFFSET) return null;
  }
  return to;
}

function groupClasses(pawns: Pawn[], to: (p: Pawn) => number | null, kind: 'own' | 'hijack'): MoveClass[] {
  const map = new Map<string, MoveClass>();
  for (const p of pawns) {
    const d = to(p);
    if (d === null) continue;
    const key = `${p.ownerId}|${p.progress}`;
    const m = map.get(key);
    if (m) m.pawnIds.push(p.id);
    else map.set(key, { pawnIds: [p.id], ownerId: p.ownerId, to: d, kind });
  }
  return [...map.values()];
}

export function ownMoves(S: GameState, pid: string): MoveClass[] {
  if (S.roll === null) return [];
  const amount = S.roll;
  return groupClasses(livePawns(S).filter((p) => p.ownerId === pid), (p) => moveDest(S, p, amount, 'normal'), 'own');
}
function hijackTargets(S: GameState, actorId: string, antiGrief: boolean): MoveClass[] {
  if (S.roll === null) return [];
  const amount = S.roll;
  return groupClasses(
    livePawns(S).filter((p) =>
      p.ownerId !== actorId && !P(S, p.ownerId).left && p.progress >= 1 && p.progress < S.T && p.shield === 0 &&
      !(antiGrief && p.ownerId === S.lastHijackVictimId)),
    (p) => moveDest(S, p, amount, 'normal'), 'hijack');
}
export function allMoves(S: GameState, pid: string): MoveClass[] {
  const own = ownMoves(S, pid);
  return evId(S) === 'hijackday' ? [...own, ...hijackTargets(S, pid, false)] : own;
}

function sendHome(c: Ctx, q: Pawn, by: Pawn, tile: number) {
  q.progress = 0;
  c.S.cyc.capture = true;
  c.emit('capture', { pawnId: q.id, ownerId: q.ownerId, byPawnId: by.id, tile });
  // comeback help: a capturer with an empty hand is dealt a card
  const cap = P(c.S, by.ownerId);
  if (!cap.hand.length && c.S.pack.pool.length) {
    cap.hand.push(drawCard(c.rng, c.S, [], cap.id));
    c.emit('card_draw', { playerId: cap.id, reason: 'capture', tile });
  }
}

/** mines and card tiles, after captures on a non-finish landing are settled */
function finishLanding(c: Ctx, pawn: Pawn, t: number) {
  const S = c.S;
  if (!isSafeTile(t)) {
    const hit = S.mines.filter((m) => m.tile === t && m.ownerId !== pawn.ownerId);
    if (hit.length) {
      S.mines = S.mines.filter((m) => !hit.includes(m));
      const owner = P(S, pawn.ownerId);
      if (pawn.shield > 0) c.emit('mine_fizzle', { tile: t, pawnId: pawn.id });
      else if (owner.hand.includes('dodge')) {
        // a Dodge in hand fires on its own and takes the blast (the mine is spent too)
        owner.hand.splice(owner.hand.indexOf('dodge'), 1);
        c.emit('dodge', { playerId: owner.id, actorId: hit[0].ownerId, card: 'mine', pawnIds: [pawn.id] });
      } else {
        pawn.progress = 0;
        S.cyc.mine = true;
        c.emit('mine_explode', { tile: t, pawnId: pawn.id, ownerId: pawn.ownerId, mineOwners: hit.map((m) => m.ownerId) });
      }
    }
  }
  // card tile: the mover draws a random card (nothing happens if their hand is full, or if the pawn was just sent home)
  if (isCardTile(t) && pawn.progress >= 1) {
    const me = activeP(S);
    if (S.pack.pool.length) {
      if (me.hand.length >= S.pack.handLimit) c.emit('card_tile', { playerId: me.id, pawnId: pawn.id, tile: t, full: true });
      else {
        me.hand.push(drawCard(c.rng, S, [], me.id));
        c.emit('card_tile', { playerId: me.id, pawnId: pawn.id, tile: t, full: false });
      }
    }
  }
}

/** Lands a pawn. If enemy pawns of two or more players stand on the tile the mover must choose
 *  whom to send home: the state goes to CAPTURE and callers must stop (S.capture is set). */
function landPawn(c: Ctx, pawn: Pawn, to: number, kind: 'normal' | 'hijack' | 'turbo') {
  const S = c.S;
  const from = pawn.progress;
  pawn.progress = to;
  c.emit('move', { pawnId: pawn.id, ownerId: pawn.ownerId, from, to, kind, actorId: activeP(S).id });
  S.cyc.moved = true;
  if (to >= 1 && to < S.T) {
    const t = trackTile(P(S, pawn.ownerId).start, to, S.T);
    if (!isSafeTile(t)) {
      const e = evId(S);
      if (e !== 'peace' && e !== 'reverse') {
        // normal Ludo: landing on enemy pawns sends one home. Stacked pawns give no protection.
        const byOwner = new Map<string, Pawn[]>();
        for (const q of pawnsAtTile(S, t)) {
          if (q.ownerId !== pawn.ownerId && q.shield === 0) byOwner.set(q.ownerId, [...(byOwner.get(q.ownerId) ?? []), q]);
        }
        if (byOwner.size >= 2) {
          S.capture = { pawnId: pawn.id, tile: t, options: [...byOwner.values()].map((g) => g[0].id) };
          S.phase = 'CAPTURE';
          setTimer(c, 'capture', TIMING.captureMs, animLead(c));
          c.emit('capture_choice', { playerId: activeP(S).id, pawnId: pawn.id, tile: t, options: S.capture.options });
          return;
        }
        for (const group of byOwner.values()) sendHome(c, group[rint(c.rng, group.length)], pawn, t);
      }
    }
    finishLanding(c, pawn, t);
  } else if (to === finishProgress(S)) {
    S.cyc.finish = true;
    c.emit('finish', { pawnId: pawn.id, ownerId: pawn.ownerId });
  }
}

/** the mover chose (or the timer chose) which enemy pawn goes home */
/** Bully: the other players' pawns on the track in the bully's own arm, the one their home lane runs down (both side columns and the tip: 13 tiles). Shields protect; safe tiles do not. */
function bullyTargets(S: GameState, bullyId: string): Pawn[] {
  const arm = P(S, bullyId).wedge;
  return livePawns(S).filter((p) => {
    if (p.ownerId === bullyId || P(S, p.ownerId).left || p.shield > 0 || !onTrack(S, p)) return false;
    return tileArm(trackTile(P(S, p.ownerId).start, p.progress, S.T), S.arms).arm === arm;
  });
}

/** the bully's pick (or a timeout): the pawn goes home, then the round's first turn starts */
function resolveBully(c: Ctx, victimId: string | null) {
  const S = c.S;
  const cap = S.capture!;
  S.capture = null;
  S.phase = 'TURN_ROLL';
  clearTimer(c);
  const victim = victimId ? S.pawns.find((p) => p.id === victimId) : null;
  if (victim && !victim.gone) {
    const tile = trackTile(P(S, victim.ownerId).start, victim.progress, S.T);
    victim.progress = 0;
    c.emit('bullied', { pawnId: victim.id, ownerId: victim.ownerId, bullyId: cap.by, tile });
  }
  beginTurn(c);
}

function resolveCapture(c: Ctx, victimId: string | null) {
  const S = c.S;
  const cap = S.capture!;
  if (cap.bully) { resolveBully(c, victimId); return; }
  S.capture = null;
  S.phase = 'TURN_ACT';
  clearTimer(c);
  const mover = S.pawns.find((p) => p.id === cap.pawnId)!;
  const victim = victimId ? S.pawns.find((p) => p.id === victimId) : null;
  if (victim && !victim.gone) sendHome(c, victim, mover, cap.tile);
  finishLanding(c, mover, cap.tile);
  finishCycle(c);
}

function displace(c: Ctx, pawn: Pawn, to: number, kind: string) {
  const from = pawn.progress;
  pawn.progress = to;
  c.emit('displace', { pawnId: pawn.id, ownerId: pawn.ownerId, from, to, kind });
}

function bestOwn(S: GameState, moves: MoveClass[]): MoveClass | null {
  const own = moves.filter((m) => m.kind === 'own');
  if (!own.length) return null;
  const score = (m: MoveClass) => {
    const pawn = S.pawns.find((p) => p.id === m.pawnIds[0])!;
    let s = m.to;
    if (m.to === finishProgress(S)) s += 500;
    if (m.to >= 1 && m.to < S.T && evId(S) !== 'peace' && evId(S) !== 'reverse') {
      const t = trackTile(P(S, pawn.ownerId).start, m.to, S.T);
      if (!isSafeTile(t) && pawnsAtTile(S, t).some((q) => q.ownerId !== pawn.ownerId && q.shield === 0)) s += 1000;
    }
    return s;
  };
  return own.slice().sort((a, b) => score(b) - score(a))[0];
}

// ───────────────────────── cards ─────────────────────────
const classKey = (p: Pawn) => `${p.ownerId}|${p.progress}`;
function toClasses(pawns: Pawn[], collapse: boolean): string[][] {
  if (!collapse) return pawns.map((p) => [p.id]);
  const m = new Map<string, string[]>();
  for (const p of pawns) {
    const k = classKey(p);
    if (m.has(k)) m.get(k)!.push(p.id);
    else m.set(k, [p.id]);
  }
  return [...m.values()];
}
const onTrack = (S: GameState, p: Pawn) => !p.gone && p.progress >= 1 && p.progress < S.T;

export function cardInfo(S: GameState, pid: string, card: CardId): CardInfo {
  if (card === 'dodge') return { ok: false, reason: 'reaction' };
  if ((S.phase !== 'TURN_ROLL' && S.phase !== 'TURN_ACT') || activeP(S).id !== pid) return { ok: false, reason: 'wait' };
  if (S.wildPending) return { ok: false, reason: 'wild' };
  if (S.cyc.cardPlayed || S.cyc.moved) return { ok: false, reason: 'used' };
  if (CARDS[card].timing === 'POST' && S.roll === null) return { ok: false, reason: 'roll' };
  const me = P(S, pid);
  const mine = livePawns(S).filter((p) => p.ownerId === pid);
  const amount = S.roll ?? 0;
  const fail: CardInfo = { ok: false, reason: 'target' };
  // Fog: other players' pawns can't be seen, so a card that picks one of them can't be played
  if (S.activeEvent?.id === 'fog' && (card === 'hijack' || card === 'recoil' || card === 'swap')) return { ok: false, reason: 'fog' };
  const pawnSpec = (classes: string[][]): CardInfo => (classes.length ? { ok: true, spec: { kind: 'pawn', classes } } : fail);
  switch (card) {
    case 'hijack': {
      const t = hijackTargets(S, pid, true);
      return pawnSpec(t.map((m) => m.pawnIds));
    }
    case 'recoil': {
      const cands = livePawns(S).filter((p) =>
        p.ownerId !== pid && !P(S, p.ownerId).left && !p.gone && p.progress >= 2 && p.progress < finishProgress(S) && p.shield === 0 && // track or home lane, not yet home
        p.ownerId !== S.lastRecoilVictimId);
      return pawnSpec(toClasses(cands, false));
    }
    case 'turbo': {
      const cands = mine.filter((p) => p.progress >= 1 && moveDest(S, p, amount * 2, 'turbo') !== null);
      return pawnSpec(toClasses(cands, true));
    }
    case 'reroll': return { ok: true, spec: { kind: 'auto' } };
    case 'swap': {
      const el = livePawns(S).filter((p) => onTrack(S, p) && p.shield === 0 && !P(S, p.ownerId).left);
      const pairs: [string, string][] = [];
      for (let i = 0; i < el.length; i++) for (let j = i + 1; j < el.length; j++) {
        const a = el[i], b = el[j];
        if (a.ownerId === b.ownerId) continue;
        const ta = tileOf(S, a)!, tb = tileOf(S, b)!;
        const na = progressForTile(P(S, a.ownerId).start, tb, S.T);
        const nb = progressForTile(P(S, b.ownerId).start, ta, S.T);
        if (na >= S.T || nb >= S.T) continue;
        pairs.push([a.id, b.id]);
      }
      return pairs.length ? { ok: true, spec: { kind: 'swap', pairs } } : fail;
    }
    case 'shield': return pawnSpec(toClasses(mine.filter((p) => onTrack(S, p) && p.shield === 0), false));
    case 'freeze': {
      const ids = S.players.filter((p) => p.id !== pid && !p.left && !p.afk && !p.frozen && !p.thawImmune).map((p) => p.id);
      return ids.length ? { ok: true, spec: { kind: 'player', ids } } : fail;
    }
    case 'steal': {
      const ids = S.players.filter((p) => p.id !== pid && !p.left && p.hand.length > 0).map((p) => p.id);
      return ids.length ? { ok: true, spec: { kind: 'player', ids } } : fail;
    }
    case 'mine': {
      const tiles: number[] = [];
      for (let t = 0; t < S.T; t++) if (!isSafeTile(t) && pawnsAtTile(S, t).length === 0) tiles.push(t);
      return tiles.length ? { ok: true, spec: { kind: 'tile', tiles } } : fail;
    }
    case 'resurrect': {
      const inBase = mine.filter((p) => p.progress === 0);
      return pawnSpec(inBase.length ? [inBase.map((p) => p.id)] : []);
    }
    case 'switch': return S.players.filter((p) => !p.left).length >= 3 ? { ok: true, spec: { kind: 'auto' } } : fail;
  }
  void me;
  return fail;
}

function normalizeTargets(S: GameState, spec: TargetSpec, t: Targets | undefined): Targets | null {
  t = t ?? {};
  switch (spec.kind) {
    case 'auto': return {};
    case 'pawn': {
      const id = t.pawnIds?.[0];
      const cls = spec.classes.find((cl) => id !== undefined && cl.includes(id));
      return cls ? { pawnIds: [cls[0]] } : null;
    }
    case 'swap': {
      const [a, b] = t.pawnIds ?? [];
      return spec.pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a)) ? { pawnIds: [a, b] } : null;
    }
    case 'player': return t.playerId && spec.ids.includes(t.playerId) ? { playerId: t.playerId } : null;
    case 'tile': return t.tile !== undefined && spec.tiles.includes(t.tile) ? { tile: t.tile } : null;
  }
}

function affectedPlayers(S: GameState, card: CardId, t: Targets, actorId: string): string[] {
  const owners = (t.pawnIds ?? []).map((id) => S.pawns.find((p) => p.id === id)!.ownerId);
  let ids: string[] = [];
  if (card === 'hijack' || card === 'recoil' || card === 'swap') ids = owners;
  else if (card === 'freeze' || card === 'steal') ids = t.playerId ? [t.playerId] : [];
  return [...new Set(ids)].filter((id) => id !== actorId && !P(S, id).left);
}

function applyCard(c: Ctx, actorId: string, card: CardId, t: Targets) {
  const S = c.S;
  const pawn = t.pawnIds ? S.pawns.find((p) => p.id === t.pawnIds![0])! : null;
  const amount = S.roll ?? 0;
  switch (card) {
    case 'hijack': {
      const to = moveDest(S, pawn!, amount, 'normal');
      if (to === null) return;
      S.lastHijackVictimId = pawn!.ownerId;
      landPawn(c, pawn!, to, 'hijack');
      break;
    }
    case 'recoil': {
      displace(c, pawn!, Math.max(1, pawn!.progress - amount), 'recoil');
      S.lastRecoilVictimId = pawn!.ownerId;
      // the pushed-back pawn lands like any other: it takes the tile and sends an enemy pawn there home (safe tiles, shields and Peace/Reverse still protect)
      if (pawn!.progress >= 1 && pawn!.progress < S.T) {
        const tl = trackTile(P(S, pawn!.ownerId).start, pawn!.progress, S.T);
        const e = evId(S);
        if (!isSafeTile(tl) && e !== 'peace' && e !== 'reverse') {
          const byOwner = new Map<string, Pawn[]>();
          for (const q of pawnsAtTile(S, tl)) if (q.ownerId !== pawn!.ownerId && q.shield === 0) byOwner.set(q.ownerId, [...(byOwner.get(q.ownerId) ?? []), q]);
          if (byOwner.size) {
            const groups = [...byOwner.values()];
            const g = groups[rint(c.rng, groups.length)];
            const keep = S.cyc.capture; // a capture by the pushed pawn is not the mover's capture: no bonus for the card player
            sendHome(c, g[rint(c.rng, g.length)], pawn!, tl);
            S.cyc.capture = keep;
          }
        }
      }
      break;
    }
    case 'turbo': {
      const to = moveDest(S, pawn!, amount * 2, 'turbo');
      if (to === null) return;
      landPawn(c, pawn!, to, 'turbo');
      break;
    }
    case 'swap': {
      const a = pawn!, b = S.pawns.find((p) => p.id === t.pawnIds![1])!;
      const ta = tileOf(S, a)!, tb = tileOf(S, b)!;
      displace(c, a, progressForTile(P(S, a.ownerId).start, tb, S.T), 'swap');
      displace(c, b, progressForTile(P(S, b.ownerId).start, ta, S.T), 'swap');
      break;
    }
    case 'shield': {
      pawn!.shield = 2;
      c.emit('shield_on', { pawnId: pawn!.id, turns: 2 });
      break;
    }
    case 'freeze': {
      P(S, t.playerId!).frozen = true;
      c.emit('freeze', { playerId: t.playerId });
      break;
    }
    case 'steal': {
      const victim = P(S, t.playerId!);
      if (!victim.hand.length) break;
      const i = rint(c.rng, victim.hand.length);
      const [card2] = victim.hand.splice(i, 1);
      P(S, actorId).hand.push(card2);
      c.emit('steal', { fromId: victim.id, toId: actorId });
      break;
    }
    case 'mine': {
      S.mines = S.mines.filter((m) => m.ownerId !== actorId);
      S.mines.push({ tile: t.tile!, ownerId: actorId, roundsLeft: 10 });
      c.emit('mine_placed', { playerId: actorId });
      break;
    }
    case 'resurrect': {
      displace(c, pawn!, 1, 'resurrect');
      break;
    }
    case 'switch': {
      S.dir = S.dir === 1 ? -1 : 1;
      c.emit('switch', { playerId: actorId, dir: S.dir });
      break;
    }
    default: break;
  }
}

// ───────────────────────── legal info ─────────────────────────
export function legalFor(S: GameState, pid: string): Legal {
  const me = P(S, pid);
  const isActive = activeP(S).id === pid && !me.left;
  const canRoll = isActive && S.phase === 'TURN_ROLL';
  const wild = isActive && S.phase === 'TURN_ACT' && S.wildPending;
  const moves = isActive && S.phase === 'TURN_ACT' && !S.wildPending && !S.cyc.moved ? allMoves(S, pid) : [];
  const cards: Legal['cards'] = {};
  let cardsPlayable = 0;
  for (const card of new Set(me.hand)) {
    const info = cardInfo(S, pid, card);
    cards[card] = info;
    if (info.ok) cardsPlayable++;
  }
  const canDodge = S.phase === 'REACTION' && !!S.reaction && S.reaction.affected.includes(pid) && me.hand.includes('dodge');
  const captureOptions = S.phase === 'CAPTURE' && S.capture && (S.capture.by ?? activeP(S).id) === pid && !me.left ? S.capture.options : [];
  return { canRoll, wild, moves, cards, canDodge, captureOptions, cardsPlayable };
}

// ───────────────────────── turn flow ─────────────────────────
function nextSeat(S: GameState): { seat: number; wrapped: boolean } | null {
  const n = S.players.length;
  for (let i = 1; i <= n; i++) {
    const raw = S.activeSeat + S.dir * i;
    const idx = ((raw % n) + n) % n;
    if (!S.players[idx].left) return { seat: idx, wrapped: raw >= n || raw < 0 };
  }
  return null;
}

function gameOver(c: Ctx, winnerId: string) {
  const S = c.S;
  S.phase = 'GAME_OVER';
  S.winner = winnerId;
  const fin = (id: string) => livePawns(S).filter((p) => p.ownerId === id && p.progress === finishProgress(S)).length;
  const rest = S.players.filter((p) => p.id !== winnerId).sort((a, b) => {
    if (a.left !== b.left) return a.left ? 1 : -1;
    return fin(b.id) - fin(a.id) || scoreOf(S, b.id) - scoreOf(S, a.id);
  });
  S.ranking = [winnerId, ...rest.map((p) => p.id)];
  S.draft = S.vote = S.reaction = S.discard = null;
  clearTimer(c);
  c.emit('game_over', { winnerId, ranking: S.ranking });
}

function checkWinner(c: Ctx): boolean {
  const S = c.S;
  for (const pl of activePlayers(S)) {
    const ps = livePawns(S).filter((p) => p.ownerId === pl.id);
    if (ps.length && ps.every((p) => p.progress === finishProgress(S))) { gameOver(c, pl.id); return true; }
  }
  return false;
}

function enterRoll(c: Ctx, lead: number) {
  const S = c.S;
  S.phase = 'TURN_ROLL';
  S.roll = null;
  S.wildPending = false;
  setTurnTimer(c, 'turn', turnMs(S), lead);
}

function beginTurn(c: Ctx, depth = 0) {
  const S = c.S;
  const p = activeP(S);
  S.consecutiveSixes = 0;
  S.turnTimedOut = false;
  S.cyc = newCycle(1);
  S.reaction = null; S.discard = null; S.draft = null;
  c.emit('turn_start', { playerId: p.id, seat: p.seat, round: S.round });
  const everyoneAfk = activePlayers(S).every((q) => q.afk);
  if (p.frozen) {
    p.frozen = false;
    p.thawImmune = true;
    c.emit('turn_skipped', { playerId: p.id, reason: 'frozen' });
    serveEvent(c, p);
    advance(c, depth + 1);
    return;
  }
  for (const pw of livePawns(S)) if (pw.ownerId === p.id && pw.shield > 0) {
    pw.shield--;
    if (pw.shield === 0) c.emit('shield_off', { pawnId: pw.id });
  }
  if (p.afk && !everyoneAfk && depth < 20) {
    c.emit('turn_skipped', { playerId: p.id, reason: 'afk' });
    serveEvent(c, p);
    advance(c, depth + 1);
    return;
  }
  enterRoll(c, animLead(c));
}

/** An event lasts one turn for every player, not a number of rounds: a Switch can send the turn order back over players who already had it
 *  and skip ones who did not. It ends once every player still in the game has had their turn under it (a skipped turn counts). */
function serveEvent(c: Ctx, p: Player) {
  const S = c.S, ev = S.activeEvent;
  if (!ev) return;
  if (!ev.served.includes(p.id)) ev.served.push(p.id);
  if (activePlayers(S).every((q) => ev.served.includes(q.id))) {
    c.emit('event_end', { eventId: ev.id });
    S.activeEvent = null;
  }
}

function advance(c: Ctx, depth = 0) {
  const S = c.S;
  const nx = nextSeat(S);
  if (!nx) return;
  S.activeSeat = nx.seat;
  if (nx.wrapped) {
    startRound(c);
    if (S.phase === 'EVENT_VOTE' || S.phase === 'GAME_OVER') return;
  }
  beginTurn(c, depth);
}

function endTurn(c: Ctx) {
  const S = c.S;
  const p = activeP(S);
  if (S.turnTimedOut) {
    p.missedTurns++;
    if (p.missedTurns >= 2 && !p.afk) { p.afk = true; c.emit('afk', { playerId: p.id }); }
  } else p.missedTurns = 0;
  p.thawImmune = false;
  c.emit('turn_end', { playerId: p.id });
  S.wildPending = false;
  serveEvent(c, p);
  advance(c);
}

function startRound(c: Ctx) {
  const S = c.S;
  S.round++;
  c.emit('round_start', { round: S.round });
  S.mines = S.mines.map((m) => ({ ...m, roundsLeft: m.roundsLeft - 1 })).filter((m) => m.roundsLeft > 0);
  if (S.pack.rubber && S.round >= 3) {
    const act = activePlayers(S);
    const scores = act.map((p) => scoreOf(S, p.id));
    const min = Math.min(...scores);
    const lows = act.filter((_, i) => scores[i] === min);
    if (lows.length === 1 && lows[0].hand.length < S.pack.handLimit) {
      lows[0].hand.push(drawCard(c.rng, S, [], lows[0].id));
      c.emit('card_draw', { playerId: lows[0].id, reason: 'rubber' });
    }
  }
  const iv = S.pack.eventInterval;
  // no event while every pawn is still in its base: that round's vote does not happen at all (nothing is queued for later)
  if (iv && S.round % iv === 0 && S.pawns.some((p) => !p.gone && p.progress >= 1)) {
    // events come in turns: the players vote, then the game picks one at random, and so on
    const auto = S.eventSlots % 2 === 1;
    S.eventSlots++;
    let pool = EVENT_IDS.filter((e) => e !== S.lastEventId);
    if (auto) {
      // the game's pick never repeats an event the players already voted in (once all of them have been, the list starts over)
      const fresh = pool.filter((e) => !S.votedEvents.includes(e));
      if (fresh.length) pool = fresh; else S.votedEvents = [];
    }
    S.vote = { options: shuffle(c.rng, pool).slice(0, 3), votes: {}, result: null, auto };
    S.phase = 'EVENT_VOTE';
    c.emit('vote_start', { options: S.vote.options, auto });
    if (auto) resolveVote(c); // nobody votes: every option is level, so the draw picks one (the spinner shows it)
    else setTimer(c, 'vote', TIMING.voteMs, 0);
  }
}

function voters(S: GameState) { return activePlayers(S).filter((p) => p.connected && !p.afk); }

function resolveVote(c: Ctx) {
  const S = c.S;
  const v = S.vote!;
  const counts = v.options.map((_, i) => Object.values(v.votes).filter((x) => x === i).length);
  const max = Math.max(...counts);
  const tied = counts.map((n, i) => (n === max ? i : -1)).filter((i) => i >= 0);
  const win = tied[rint(c.rng, tied.length)];
  v.result = { eventId: v.options[win], counts, tied };
  if (!v.auto && !S.votedEvents.includes(v.result.eventId)) S.votedEvents.push(v.result.eventId);
  c.emit('vote_result', { eventId: v.options[win], counts, tied, options: v.options });
  setTimer(c, 'eventshow', TIMING.eventShowMs, 0);
}

function applyEvent(c: Ctx) {
  const S = c.S;
  const id = S.vote!.result!.eventId;
  const auto = !!S.vote!.auto;
  S.vote = null;
  S.phase = 'TURN_ROLL';
  if (S.activeEvent) c.emit('event_end', { eventId: S.activeEvent.id }); // one that a Switch left unfinished makes way for the new one
  const lasting = EVENT_LASTING.includes(id);
  S.activeEvent = lasting ? { id, served: [] } : null; // one-shot events leave nothing running: no chip, no end
  S.lastEventId = id;
  c.emit('event_start', { eventId: id, lasting, auto });
  if (id === 'cardrain') {
    for (const p of activePlayers(S)) if (p.hand.length < S.pack.handLimit) {
      p.hand.push(drawCard(c.rng, S, [], p.id));
      c.emit('card_draw', { playerId: p.id, reason: 'rain' });
    }
  } else if (id === 'leadertax') {
    const act = activePlayers(S);
    const scores = act.map((p) => scoreOf(S, p.id));
    const max = Math.max(...scores);
    let hit = 0;
    act.forEach((p, i) => {
      if (scores[i] !== max) return;
      const cands = livePawns(S).filter((q) => q.ownerId === p.id && q.progress >= 1 && q.progress < finishProgress(S) && q.shield === 0); // track or home lane
      if (!cands.length) return;
      const top = cands.reduce((a, b) => (b.progress > a.progress ? b : a));
      displace(c, top, Math.max(1, top.progress - 10), 'tax');
      hit++;
    });
    if (!hit) c.emit('tax_none', { leaderIds: act.filter((_, i) => scores[i] === max).map((p) => p.id) });
  } else if (id === 'shuffle') {
    // every player passes one random card to the next player in a random ring; an empty hand passes nothing but still receives one
    const ring = shuffle(c.rng, activePlayers(S));
    const give = ring.map((p) => (p.hand.length ? rint(c.rng, p.hand.length) : -1));
    if (ring.length < 2 || give.every((g) => g < 0)) c.emit('shuffle_none', {});
    else {
      const cards = ring.map((p, i) => (give[i] >= 0 ? p.hand[give[i]] : null));
      ring.forEach((p, i) => { if (give[i] >= 0) p.hand.splice(give[i], 1); });
      const moves: { fromId: string; toId: string }[] = [];
      ring.forEach((p, i) => {
        const card = cards[i];
        if (!card) return;
        const to = ring[(i + 1) % ring.length];
        to.hand.push(card);
        moves.push({ fromId: p.id, toId: to.id });
      });
      c.emit('shuffle', { moves });
    }
  } else if (id === 'bully') {
    // a random player (connected ones first) who has someone to hit on their own side of the board sends one pawn home
    const all = activePlayers(S);
    const order = [...shuffle(c.rng, all.filter((p) => p.connected && !p.afk)), ...shuffle(c.rng, all.filter((p) => !p.connected || p.afk))];
    const pick = order.map((p) => ({ p, targets: bullyTargets(S, p.id) })).find((x) => x.targets.length);
    if (!pick) c.emit('bully_none', {});
    else {
      S.capture = { pawnId: '', tile: -1, options: pick.targets.map((t) => t.id), by: pick.p.id, bully: true };
      S.phase = 'CAPTURE';
      setTimer(c, 'capture', TIMING.captureMs, 0);
      c.emit('bully', { bullyId: pick.p.id });
      return; // the round's first turn starts once the pick is made
    }
  } else if (id === 'minefield') {
    // hidden mines that belong to nobody (not even in the public state or the event): the first pawn that lands on one goes home (a shield or a Dodge in hand still saves it)
    const taken = new Set(S.mines.map((m) => m.tile));
    const free: number[] = [];
    for (let t = 0; t < S.T; t++) if (!isSafeTile(t) && !taken.has(t) && pawnsAtTile(S, t).length === 0) free.push(t);
    const tiles = shuffle(c.rng, free).slice(0, Math.max(3, activePlayers(S).length));
    for (const tile of tiles) S.mines.push({ tile, ownerId: EVENT_MINE, roundsLeft: 3 });
    c.emit('minefield', { count: tiles.length });
  }
  beginTurn(c);
}

/** Drought protection: after 3 rolls in a row without a 6, each further miss raises the chance of the next 6 by 3 points
 *  (cap 50%); a 6 resets it. Only the 6 is affected, the other faces stay equally likely. */
const DROUGHT_GRACE = 3, DROUGHT_STEP = 0.03, DROUGHT_CAP = 0.5;
function rollFace(c: Ctx): Face {
  if (c.S.pack.wild && rint(c.rng, 40) === 0) return 'W';
  const p6 = Math.min(DROUGHT_CAP, 1 / 6 + Math.max(0, activeP(c.S).sixDrought - DROUGHT_GRACE) * DROUGHT_STEP);
  if (c.rng.next() < p6) return 6;
  return (rint(c.rng, 5) + 1) as Face;
}

function doRoll(c: Ctx, reroll = false) {
  const S = c.S;
  S.cyc.held = null; // a roll always starts a fresh clock
  const n = evId(S) === 'double' ? 2 : 1;
  S.dice = Array.from({ length: n }, () => { const f = rollFace(c); return { face: f, value: f === 'W' ? null : (f as number) }; });
  S.roll = null;
  {
    const me = activeP(S);
    if (S.dice.some((d) => d.face === 6)) me.sixDrought = 0;
    else if (S.dice.every((d) => d.face !== 'W')) me.sixDrought++;
  }
  c.emit('roll', { playerId: activeP(S).id, dice: S.dice.map((d) => d.face), reroll });
  finalizeRoll(c);
}

function finalizeRoll(c: Ctx) {
  const S = c.S;
  const dice = S.dice!;
  if (dice.some((d) => d.value === null)) {
    S.wildPending = true;
    S.roll = null;
    S.phase = 'TURN_ACT';
    setTimer(c, 'turn', turnMs(S), animLead(c));
    return;
  }
  S.wildPending = false;
  const vals = dice.map((d) => d.value as number);
  S.roll = vals.reduce((a, b) => a + b, 0);
  S.cyc.hasSix = vals.includes(6);
  if (S.cyc.hasSix && S.consecutiveSixes >= 2) {
    c.emit('three_sixes', { playerId: activeP(S).id });
    clearTimer(c);
    endTurn(c);
    return;
  }
  S.phase = 'TURN_ACT';
  planAct(c);
}

/** Decide what resolves automatically (server-side, identical for everyone). */
function planAct(c: Ctx) {
  const S = c.S;
  const me = activeP(S);
  const lead = animLead(c);
  const L = ownMoves(S, me.id).length;
  const H = evId(S) === 'hijackday' ? hijackTargets(S, me.id, false).length : 0;
  let C = 0;
  for (const card of new Set(me.hand)) if (cardInfo(S, me.id, card).ok) C++;
  if (S.cyc.cardMode) { setTurnTimer(c, 'turn', turnMs(S), lead); return; }
  if (L === 0 && H === 0) {
    if (!S.cyc.noMove) { S.cyc.noMove = true; c.emit('no_move', { playerId: me.id }); }
    setTimer(c, 'nomove', TIMING.noMoveMs, lead);
  } else if (L === 0) setTurnTimer(c, 'countdown', TIMING.countdownMs, lead);
  else if (L === 1 && C === 0 && H === 0) setTimer(c, 'automove', TIMING.autoMoveMs, lead);
  else if (L === 1) setTurnTimer(c, 'countdown', TIMING.countdownMs, lead);
  else setTurnTimer(c, 'turn', turnMs(S), lead);
}

function finishCycle(c: Ctx) {
  const S = c.S;
  clearTimer(c);
  if (checkWinner(c)) return;
  S.consecutiveSixes = S.cyc.hasSix ? S.consecutiveSixes + 1 : 0;
  afterCycle(c);
}

function afterCycle(c: Ctx) {
  const S = c.S;
  const cy = S.cyc;
  const extra = (cy.hasSix || (cy.capture && !cy.mine) || cy.finish) && cy.n < 5;
  if (extra) {
    S.cyc = newCycle(cy.n + 1);
    c.emit('extra_roll', { playerId: activeP(S).id });
    enterRoll(c, animLead(c));
  } else endTurn(c);
}

function resume(c: Ctx, phase: 'TURN_ROLL' | 'TURN_ACT') {
  if (phase === 'TURN_ROLL') enterRoll(c, animLead(c));
  else { c.S.phase = 'TURN_ACT'; planAct(c); }
}

function startDraftDone(c: Ctx) {
  const S = c.S;
  S.draft = null;
  S.round = 1;
  S.activeSeat = 0;
  c.emit('round_start', { round: 1 });
  beginTurn(c);
}

// ───────────────────────── card flow ─────────────────────────
function resolveCard(c: Ctx, actorId: string, card: CardId, t: Targets, ret: 'TURN_ROLL' | 'TURN_ACT') {
  const S = c.S;
  S.reaction = null;
  if (card === 'reroll') {
    S.cyc.held = null; // a reroll is a fresh roll: fresh clock
    S.phase = 'TURN_ACT';
    doRoll(c, true);
    return;
  }
  applyCard(c, actorId, card, t);
  if (S.capture) return; // hijack / turbo landed on two players' pawns: wait for the choice
  const hand = P(S, actorId).hand;
  if (hand.length > S.pack.handLimit) {
    S.phase = 'DISCARD';
    S.discard = { playerId: actorId, returnPhase: ret };
    c.emit('discard_start', { playerId: actorId });
    setTimer(c, 'discard', TIMING.discardMs, 0);
    return;
  }
  if (card === 'hijack' || card === 'recoil' || card === 'turbo') {
    S.cyc.moved = true;
    S.phase = 'TURN_ACT';
    finishCycle(c);
    return;
  }
  resume(c, ret);
}

// ───────────────────────── reducer ─────────────────────────
/** a whole number from 0 up to (not including) `length`: indexes come from browsers, so nothing else is let through */
const inRange = (i: unknown, length: number) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < length;

export interface ReduceResult { state: GameState; events: GEvent[]; error?: string }

export function reduce(prev: GameState, action: Action, rng: Rng): ReduceResult {
  const S: GameState = structuredClone(prev);
  const c = mkCtx(S, rng);
  const reject = (error: string): ReduceResult => ({ state: prev, events: [], error });
  const done = (): ReduceResult => ({ state: S, events: c.ev });

  if (S.phase === 'GAME_OVER') {
    if (action.type === 'SET_CONN') { P(S, action.playerId).connected = action.connected; return done(); }
    return reject('over');
  }

  switch (action.type) {
    case 'SET_CONN': {
      const p = S.players.find((x) => x.id === action.playerId);
      if (!p) return reject('player');
      p.connected = action.connected;
      c.emit('conn', { playerId: p.id, connected: p.connected });
      checkVoteDone(c);
      return done();
    }
    case 'MARK_AFK': {
      const p = S.players.find((x) => x.id === action.playerId);
      if (!p || p.left || p.afk) return reject('noop');
      p.afk = true;
      c.emit('afk', { playerId: p.id });
      return done();
    }
    case 'TIMEOUT': {
      if (!S.timer || S.timer.id !== action.timerId) return reject('stale');
      const kind = S.timer.kind;
      S.timer = null;
      onTimeout(c, kind);
      return done();
    }
    default: break;
  }

  const act = action as Extract<Action, { playerId: string }>;
  const me = S.players.find((x) => x.id === act.playerId);
  if (!me || me.left) return reject('player');
  if (me.afk && act.type !== 'LEAVE') { me.afk = false; me.missedTurns = 0; c.emit('back', { playerId: me.id }); }
  const isActive = activeP(S).id === me.id;

  switch (act.type) {
    case 'BACK': { me.afk = false; me.missedTurns = 0; if (!c.ev.length) c.emit('back', { playerId: me.id }); return done(); }
    case 'LEAVE': { leave(c, me); return done(); }

    case 'ROLL': {
      if (S.phase !== 'TURN_ROLL' || !isActive) return reject('phase');
      S.turnTimedOut = S.turnTimedOut; // unchanged
      doRoll(c);
      return done();
    }
    case 'PICK_WILD': {
      if (S.phase !== 'TURN_ACT' || !isActive || !S.wildPending) return reject('phase');
      if (!Number.isInteger(act.value) || !inRange(act.value - 1, 6)) return reject('value');
      pickWild(c, act.value);
      return done();
    }
    case 'CARD_MODE': {
      if (S.phase !== 'TURN_ACT' || !isActive || S.wildPending || S.cyc.moved) return reject('phase');
      S.cyc.cardMode = !!act.active;
      // Card mode never restarts a running timer. The one exception: a short auto-resolve pause (no-move / auto-move)
      // would end the turn under the player's finger, so the first time it is swapped for a real turn timer.
      if (act.active) {
        const k = S.timer?.kind;
        if ((k === 'nomove' || k === 'automove') && !S.cyc.modeGranted) { S.cyc.modeGranted = true; setTimer(c, 'turn', turnMs(S), 0); }
      } else if (S.timer?.kind !== 'nomove' && ownMoves(S, me.id).length === 0 && (evId(S) !== 'hijackday' || hijackTargets(S, me.id, false).length === 0)) {
        planAct(c); // nothing left to do: back to the short no-move pause
      }
      return done();
    }
    case 'MOVE': {
      if (S.phase !== 'TURN_ACT' || !isActive || S.wildPending || S.cyc.moved) return reject('phase');
      const cls = allMoves(S, me.id).find((m) => m.pawnIds.includes(act.pawnId));
      if (!cls) return reject('illegal');
      const pawn = S.pawns.find((p) => p.id === act.pawnId)!;
      S.cyc.cardMode = false;
      landPawn(c, pawn, cls.to, cls.kind === 'own' ? 'normal' : 'hijack');
      if (!S.capture) finishCycle(c);
      return done();
    }
    case 'CAPTURE_PICK': {
      if (S.phase !== 'CAPTURE' || !S.capture || (S.capture.by ?? activeP(S).id) !== me.id) return reject('phase');
      if (!S.capture.options.includes(act.pawnId)) return reject('illegal');
      resolveCapture(c, act.pawnId);
      return done();
    }
    case 'PLAY_CARD': {
      if (!isActive || (S.phase !== 'TURN_ROLL' && S.phase !== 'TURN_ACT')) return reject('phase');
      if (!me.hand.includes(act.card)) return reject('nocard');
      const info = cardInfo(S, me.id, act.card);
      if (!info.ok || !info.spec) return reject(info.reason ?? 'illegal');
      const t = normalizeTargets(S, info.spec, act.targets);
      if (!t) return reject('target');
      me.hand.splice(me.hand.indexOf(act.card), 1);
      S.cyc.cardPlayed = true;
      S.cyc.cardMode = false;
      const tm = S.timer;
      if (tm && (tm.kind === 'turn' || tm.kind === 'countdown')) {
        const used = Math.max(0, Math.min(act.elapsed ?? 0, tm.ms));
        S.cyc.held = { ms: Math.max(1500, tm.ms - used), of: tm.of ?? tm.ms };
      }
      const ret = S.phase as 'TURN_ROLL' | 'TURN_ACT';
      c.emit('card_play', { playerId: me.id, card: act.card, pawnIds: t.pawnIds ?? [], targetId: t.playerId ?? null });
      const affected = affectedPlayers(S, act.card, t, me.id);
      // Dodge fires on its own: the first affected player holding one uses it, no window and no wait
      const dodger = affected.find((id) => P(S, id).hand.includes('dodge'));
      if (dodger) {
        const dp = P(S, dodger);
        dp.hand.splice(dp.hand.indexOf('dodge'), 1);
        c.emit('dodge', { playerId: dodger, actorId: me.id, card: act.card, pawnIds: t.pawnIds ?? [] });
        resume(c, ret);
      } else resolveCard(c, me.id, act.card, t, ret);
      return done();
    }
    case 'DODGE': {
      const r = S.reaction;
      if (S.phase !== 'REACTION' || !r || !r.affected.includes(me.id) || !me.hand.includes('dodge')) return reject('dodge');
      me.hand.splice(me.hand.indexOf('dodge'), 1);
      c.emit('dodge', { playerId: me.id, actorId: r.actorId, card: r.card, pawnIds: r.targets.pawnIds ?? [] });
      S.reaction = null;
      spendHeld(S, act.elapsed ?? 0);
      resume(c, r.returnPhase);
      return done();
    }
    case 'DRAFT_PICK': {
      if (S.phase !== 'DRAFT' || !S.draft) return reject('phase');
      const ent = S.draft.entries[me.id];
      if (!ent || ent.done) return reject('draft');
      if (act.index === 'skip') {
        if (S.draft.kind !== 'six') return reject('skip');
        ent.done = true;
      } else {
        if (!inRange(act.index, ent.options.length)) return reject('index');
        const card = ent.options[act.index];
        if (me.hand.length >= S.pack.handLimit) {
          if (!inRange(act.discard, me.hand.length)) return reject('discard');
          me.hand.splice(act.discard!, 1);
        }
        me.hand.push(card);
        c.emit('draft_pick', { playerId: me.id });
        ent.picksLeft--;
        if (ent.picksLeft <= 0) ent.done = true;
        else ent.options = drawOptions(rng, S);
      }
      checkDraftDone(c);
      return done();
    }
    case 'VOTE': {
      if (S.phase !== 'EVENT_VOTE' || !S.vote || S.vote.result) return reject('phase');
      if (!inRange(act.index, S.vote.options.length)) return reject('index');
      S.vote.votes[me.id] = act.index;
      c.emit('voted', { playerId: me.id });
      checkVoteDone(c);
      return done();
    }
    case 'DISCARD_CARD': {
      // throw a card away on your own turn (free: it does not use up the turn's one card)
      if (!isActive || (S.phase !== 'TURN_ROLL' && S.phase !== 'TURN_ACT')) return reject('phase');
      const i = me.hand.indexOf(act.card);
      if (i < 0) return reject('nocard');
      me.hand.splice(i, 1);
      S.cyc.cardMode = false;
      c.emit('card_discard', { playerId: me.id });
      return done();
    }
    case 'DISCARD': {
      if (S.phase !== 'DISCARD' || !S.discard || S.discard.playerId !== me.id || !inRange(act.index, me.hand.length)) return reject('phase');
      me.hand.splice(act.index, 1);
      finishDiscard(c);
      return done();
    }
  }
  return reject('unknown');
}

function pickWild(c: Ctx, value: number) {
  const S = c.S;
  const i = S.dice!.findIndex((d) => d.value === null);
  S.dice![i].value = value;
  c.emit('wild_pick', { index: i, value });
  finalizeRoll(c);
}

function finishDiscard(c: Ctx) {
  const S = c.S;
  const d = S.discard!;
  S.discard = null;
  c.emit('discard', { playerId: d.playerId });
  const ret = d.returnPhase === 'DRAFT_SIX' ? 'TURN_ACT' : d.returnPhase;
  // a move-replacing card already consumed the move
  if (S.cyc.moved) { S.phase = 'TURN_ACT'; finishCycle(c); } else resume(c, ret);
}

function checkDraftDone(c: Ctx) {
  const S = c.S;
  if (!S.draft) return;
  const all = Object.entries(S.draft.entries).every(([id, e]) => e.done || P(S, id).left);
  if (!all) return;
  if (S.draft.kind === 'start') startDraftDone(c);
  else { S.draft = null; afterCycle(c); }
}

function checkVoteDone(c: Ctx) {
  const S = c.S;
  if (S.phase !== 'EVENT_VOTE' || !S.vote || S.vote.result) return;
  const need = voters(S);
  if (need.length === 0 || need.every((p) => S.vote!.votes[p.id] !== undefined)) resolveVote(c);
}

function leave(c: Ctx, p: Player) {
  const S = c.S;
  p.left = true;
  for (const pw of S.pawns) if (pw.ownerId === p.id) pw.gone = true;
  c.emit('left', { playerId: p.id });
  const rest = activePlayers(S);
  if (rest.length <= 1) { if (rest[0]) gameOver(c, rest[0].id); return; }
  if (S.draft?.kind === 'start') { delete S.draft.entries[p.id]; checkDraftDone(c); return; }
  if (S.phase === 'EVENT_VOTE' && S.vote) {
    delete S.vote.votes[p.id];
    if (S.players[S.activeSeat].id === p.id) S.activeSeat = nextSeat(S)!.seat; // keep a valid seat; wrap handled by round start
    checkVoteDone(c);
    return;
  }
  if (S.reaction) S.reaction.affected = S.reaction.affected.filter((id) => id !== p.id);
  if (S.capture?.bully) {
    // Bully pick: the bully leaving, or nothing left to hit, ends it; the turn order must stay on a player who is still in
    const cap = S.capture;
    cap.options = cap.options.filter((id) => !S.pawns.find((q) => q.id === id)!.gone);
    if (S.players[S.activeSeat].left) S.activeSeat = nextSeat(S)!.seat;
    if (cap.by === p.id || !cap.options.length) resolveCapture(c, cap.options.length ? cap.options[rint(c.rng, cap.options.length)] : null);
    return;
  }
  if (S.capture && activeP(S).id !== p.id) {
    S.capture.options = S.capture.options.filter((id) => !S.pawns.find((q) => q.id === id)!.gone);
    if (S.capture.options.length <= 1) { resolveCapture(c, S.capture.options[0] ?? null); return; }
  }
  if (activeP(S).id === p.id) {
    S.reaction = null; S.discard = null; S.draft = null; S.capture = null; S.cyc.cardMode = false;
    clearTimer(c);
    endTurn(c);
  }
}

function autoWild(c: Ctx) {
  const S = c.S;
  const me = activeP(S);
  const i = S.dice!.findIndex((d) => d.value === null);
  const known = S.dice!.reduce((s, d) => s + (d.value ?? 0), 0);
  const others = S.dice!.filter((d, k) => k !== i && d.value === null).length;
  let best = 6, bestScore = -1;
  const saveDice = S.dice!.map((d) => ({ ...d }));
  const saveRoll = S.roll, saveSix = S.cyc.hasSix;
  for (let v = 1; v <= 6; v++) {
    S.roll = known + v + others * 6;
    S.cyc.hasSix = v === 6 || S.dice!.some((d) => d.value === 6) || others > 0;
    const m = ownMoves(S, me.id);
    const sc = m.length ? Math.max(...m.map((x) => x.to)) : -1;
    if (sc > bestScore) { bestScore = sc; best = v; }
  }
  S.dice = saveDice; S.roll = saveRoll; S.cyc.hasSix = saveSix;
  pickWild(c, bestScore < 0 ? 6 : best);
}

function onTimeout(c: Ctx, kind: string) {
  const S = c.S;
  const me = S.players[S.activeSeat];
  switch (kind) {
    case 'turn': {
      S.turnTimedOut = true;
      if (S.phase === 'TURN_ROLL') doRoll(c);
      else if (S.phase === 'TURN_ACT') {
        S.cyc.cardMode = false;
        if (S.wildPending) { autoWild(c); return; }
        autoMove(c, true);
      }
      return;
    }
    case 'nomove': finishCycle(c); return;
    case 'countdown':
    case 'automove': autoMove(c, false); return;
    case 'reaction': {
      const r = S.reaction;
      if (!r) return;
      spendHeld(S, TIMING.reactionMs + 450);
      resolveCard(c, r.actorId, r.card, r.targets, r.returnPhase);
      return;
    }
    case 'draft': {
      const d = S.draft;
      if (!d) return;
      for (const [id, e] of Object.entries(d.entries)) {
        if (e.done) continue;
        const pl = P(S, id);
        if (d.kind === 'six') { e.done = true; continue; }
        while (e.picksLeft > 0) {
          pl.hand.push(e.options[rint(c.rng, e.options.length)]);
          e.picksLeft--;
          if (e.picksLeft > 0) e.options = drawOptions(c.rng, S);
        }
        e.done = true;
      }
      checkDraftDone(c);
      return;
    }
    case 'capture': {
      const cap = S.capture;
      if (!cap) return;
      resolveCapture(c, cap.options[rint(c.rng, cap.options.length)]);
      return;
    }
    case 'vote': if (S.vote && !S.vote.result) resolveVote(c); return;
    case 'eventshow': if (S.vote?.result) applyEvent(c); return;
    case 'discard': {
      const d = S.discard;
      if (!d) return;
      const pl = P(S, d.playerId);
      pl.hand.splice(rint(c.rng, pl.hand.length), 1);
      finishDiscard(c);
      return;
    }
  }
  void me;
}

function autoMove(c: Ctx, _timedOut: boolean) {
  const S = c.S;
  const me = activeP(S);
  if (S.phase !== 'TURN_ACT' || S.cyc.moved) return;
  const best = bestOwn(S, allMoves(S, me.id));
  if (!best) { finishCycle(c); return; }
  const pawn = S.pawns.find((p) => p.id === best.pawnIds[0])!;
  S.cyc.cardMode = false;
  landPawn(c, pawn, best.to, 'normal');
  if (!S.capture) finishCycle(c);
}
