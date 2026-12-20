import { CARDS, EVENT_NAMES, type Die, type GEvent, type PublicState } from '@ludo/engine';
import { haptic, prefs, sfx } from './audio';

/** The animation director: ONE queue, driven only by server events. The screen shows `shown`, which lags the
 *  confirmed state while animations play and snaps to it when the queue backs up, the tab was hidden or we reconnected. */

export interface ShownPawn { progress: number; ms: number; hop: number; shield: number; fly: boolean }
export interface Fx {
  id: number;
  kind: 'flight' | 'burst' | 'toast';
  from?: string; to?: string; at?: string;
  icon?: string; color?: string; emoji?: string; glyph?: number; label?: string;
  tone?: 'capture' | 'mine' | 'finish' | 'shield' | 'freeze' | 'plain';
  dur: number;
}
export interface Shown {
  pawns: Record<string, ShownPawn>;
  dice: Die[] | null;
  rollSeq: number;
  rollInstant: boolean;
  settled: boolean;
  fx: Fx[];
  noMoveAt: number;
  toast: { id: number; icon: string; color: string; text?: string; ms: number } | null;
  tick: number;
  log: { id: number; icon: string }[];
  /** playerId → home base frosted over (follows the freeze / thaw events, not the confirmed state) */
  frozen: Record<string, boolean>;
  /** the event vote sheet is up: it opens only once every animation before the vote has played, and stays through the result */
  voteOpen: boolean;
}

export function reducedMotion(): boolean {
  return prefs.reduced === 'on' || (prefs.reduced === 'auto' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

export class Director {
  shown: Shown = { pawns: {}, dice: null, rollSeq: 0, rollInstant: true, settled: true, fx: [], noMoveAt: 0, toast: null, tick: 0, log: [], frozen: {}, voteOpen: false };
  pub: PublicState | null = null;
  viewerId = '';
  silent = false;
  root: HTMLElement | null = null;
  private queue: GEvent[] = [];
  private running = false;
  private epoch = 0;
  private sleepers = new Set<() => void>();
  private subs = new Set<() => void>();
  private fxSeq = 0;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  getSnapshot = () => this.shown;
  private emit() { this.shown = { ...this.shown, tick: this.shown.tick + 1 }; this.subs.forEach((f) => f()); }

  get busy() { return this.running || this.queue.length > 0; }

  /** every pawn is drawn where the confirmed state says it is */
  inSync(): boolean {
    if (!this.pub) return true;
    return this.pub.pawns.every((p) => { const s = this.shown.pawns[p.id]; return s && s.progress === p.progress; });
  }

  private sleep(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((res) => {
      const done = () => { clearTimeout(t); this.sleepers.delete(done); res(); };
      const t = setTimeout(done, ms);
      this.sleepers.add(done);
    });
  }

  private cancel() {
    this.epoch++;
    this.queue.length = 0;
    [...this.sleepers].forEach((f) => f());
    this.running = false;
  }

  syncShown(pub: PublicState, keepFx = true) {
    const pawns: Record<string, ShownPawn> = {};
    for (const p of pub.pawns) pawns[p.id] = { progress: p.progress, ms: 0, hop: this.shown.pawns[p.id]?.hop ?? 0, shield: p.shield, fly: false };
    const frozen: Record<string, boolean> = {};
    for (const q of pub.players ?? []) if (q.frozen) frozen[q.id] = true; // reset / retry pass a bare placeholder state with no players
    this.shown = { ...this.shown, pawns, dice: pub.dice, settled: true, fx: keepFx ? this.shown.fx : [], frozen, voteOpen: pub.phase === 'EVENT_VOTE' };
  }

  /** a new confirmed state + the events that led to it */
  push(pub: PublicState, events: GEvent[], snapshot: boolean) {
    const firstTime = !this.pub;
    this.pub = pub;
    if (snapshot || firstTime || document.hidden || this.queue.length + events.length > 14) {
      if (document.hidden && !snapshot && !firstTime) this.cueAway(events);
      this.cancel();
      this.syncShown(pub);
      this.shown.rollInstant = true;
      this.shown.rollSeq++;
      this.emit();
      return;
    }
    this.queue.push(...events);
    if (!this.running) void this.run();
    else this.emit();
  }

  private async run() {
    this.running = true;
    const my = this.epoch;
    this.emit();
    while (this.queue.length && my === this.epoch) {
      const e = this.queue.shift()!;
      try { await this.play(e, my); } catch { /* never let an animation bug block the game */ }
    }
    if (my !== this.epoch) return;
    this.running = false;
    if (this.pub) {
      const latest = this.pub;
      const pawns: Record<string, ShownPawn> = {};
      for (const p of latest.pawns) pawns[p.id] = { ...(this.shown.pawns[p.id] ?? { hop: 0, fly: false, ms: 0 }), progress: p.progress, shield: p.shield, fly: false, ms: 0 };
      const frozen: Record<string, boolean> = {};
      for (const q of latest.players) if (q.frozen) frozen[q.id] = true;
      this.shown = { ...this.shown, pawns, dice: latest.dice, settled: true, frozen };
    }
    this.emit();
  }

  // ───────── helpers ─────────
  flight(from: string, to: string, emoji: string, label?: string) { this.addFx({ kind: 'flight', from, to, emoji, label, dur: 3600 }); this.emit(); }

  private addFx(f: Omit<Fx, 'id'>) {
    const fx: Fx = { ...f, id: ++this.fxSeq };
    this.shown = { ...this.shown, fx: [...this.shown.fx, fx] };
    setTimeout(() => { this.shown = { ...this.shown, fx: this.shown.fx.filter((x) => x.id !== fx.id) }; this.emit(); }, f.dur + 80);
  }
  /** how long a notice stays: short ones go quickly, longer ones get a little more reading time */
  private toastDur(text?: string) { return text ? Math.min(5000, 2000 + text.length * 45) : 1800; }
  /** two notices that arrive together become one sentence: "Dmit used Turbo" + "Dmit stepped on a mine" → "Dmit used Turbo and stepped on a mine" */
  private mergeText(a: string, b: string): string {
    if (a === b) return a;
    const wa = a.split(' '), wb = b.split(' ');
    // same player doing two things: say the name once
    if (wa.length > 1 && wb.length > 1 && wa[0] === wb[0]) return `${a} and ${wb.slice(1).join(' ')}`;
    // different players, same thing ("Beep went offline" + "Zapper went offline" → "Beep and Zapper went offline")
    let k = 0;
    while (k < wa.length - 1 && k < wb.length - 1 && wa[wa.length - 1 - k] === wb[wb.length - 1 - k]) k++;
    if (k >= 2 || (k === 1 && wa[wa.length - 1] === 'left')) {
      const pa = wa.slice(0, wa.length - k).join(' '), pb = wb.slice(0, wb.length - k).join(' '), tail = wa.slice(wa.length - k).join(' ');
      const i = pa.lastIndexOf(' and ');
      return `${i >= 0 ? pa.slice(0, i) + ', ' + pa.slice(i + 5) : pa} and ${pb} ${tail}`;
    }
    return `${a} · ${b}`;
  }
  private toast(icon: string, color = '#ffd23f', text?: string) {
    const now = performance.now();
    // a notice that follows another within a moment is joined to it instead of waiting its turn
    const last = this.toastQ[this.toastQ.length - 1];
    if (last && last.text && text) { last.text = this.mergeText(last.text, text); last.ms = this.toastDur(last.text); return; }
    const cur = this.shown.toast;
    if (!last && cur?.text && text && now - this.toastAt <= 1500) {
      const merged = this.mergeText(cur.text, text);
      if (merged === cur.text) return;
      const elapsed = now - this.toastAt, left = this.toastDur(merged);
      this.shown = { ...this.shown, toast: { ...cur, text: merged, ms: Math.round(elapsed + left) } };
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => this.nextToast(), left);
      this.emit();
      return;
    }
    // notices queue up and show one after another, so a new one never wipes out one that is still being read
    this.toastQ.push({ icon, color, text, ms: this.toastDur(text) });
    if (this.toastQ.length > 4) this.toastQ.splice(0, this.toastQ.length - 4); // keep it current: drop the oldest waiting ones
    if (!this.shown.toast) this.nextToast();
  }
  private toastQ: { icon: string; color: string; text?: string; ms: number }[] = [];
  private toastAt = 0;
  private nextToast() {
    const n = this.toastQ.shift();
    if (!n) { this.shown = { ...this.shown, toast: null }; this.emit(); return; }
    this.toastAt = performance.now();
    this.shown = { ...this.shown, toast: { id: ++this.fxSeq, icon: n.icon, color: n.color, text: n.text, ms: n.ms } };
    this.emit();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.nextToast(), n.ms);
  }
  private pname(id?: string | null) { return this.pub?.players.find((p) => p.id === id)?.name ?? 'Someone'; }
  private powner(pawnId?: string) { return this.pub?.pawns.find((p) => p.id === pawnId)?.ownerId ?? null; }
  /** one plain sentence per card, actor first */
  private cardText(e: GEvent): string | null {
    const who = this.pname(e.playerId), tgt = this.pname(e.targetId ?? this.powner(e.pawnIds?.[0]));
    switch (e.card) {
      case 'hijack': return `${who} hijacked ${tgt}'s pawn`;
      case 'recoil': {
        const d = this.queue.find((q) => q.type === 'displace' && q.kind === 'recoil');
        return `${who} pushed ${tgt}'s pawn back${d ? ' ' + Math.max(0, d.from - d.to) : ''}`;
      }
      case 'turbo': return `${who} used Turbo`;
      case 'reroll': return `${who} rerolled`;
      case 'swap': {
        const other = this.pname(this.powner(e.pawnIds?.[1]));
        return `${who} swapped pawns with ${other}`;
      }
      case 'shield': return `${who} shielded a pawn`;
      case 'freeze': return `${who} froze ${tgt}`;
      case 'steal': return `${who} stole a card from ${tgt}`;
      case 'mine': return `${who} placed a mine`;
      case 'resurrect': return `${who} revived a pawn`;
      case 'switch': return `${who} switched the turn order`;
      default: return null;
    }
  }
  private snd(fn: () => void) { if (!this.silent) fn(); }

  /** The tab is in the background, so nothing is animated (the screen just catches up when you come back), but the sounds still come:
   *  a few of the main ones, in order, so your turn or a capture is never missed. */
  private cueAway(events: GEvent[]) {
    if (this.silent) return;
    const cues: (() => void)[] = [];
    for (const e of events) {
      let f: (() => void) | null = null;
      switch (e.type) {
        case 'roll': f = sfx.roll; break;
        case 'capture': case 'bullied': f = sfx.capture; break;
        case 'mine_explode': f = sfx.mine; break;
        case 'finish': f = sfx.finish; break;
        case 'dodge': f = sfx.dodge; break;
        case 'freeze': f = sfx.freeze; break;
        case 'card_play': f = (sfx as Record<string, () => void>)[e.card === 'freeze' ? 'card' : e.card === 'mine' ? 'minePlace' : e.card] ?? sfx.card; break;
        case 'minefield': f = sfx.minePlace; break;
        case 'bully': case 'shuffle': f = sfx.pop; break;
        case 'event_start': if (e.lasting) f = sfx.pop; break;
        case 'turn_skipped': if (e.reason === 'frozen') f = sfx.thaw; break;
        case 'turn_start': if (e.playerId === this.viewerId) f = sfx.turn; break;
        case 'vote_result': f = sfx.vote; break;
        case 'game_over': f = sfx.win; break;
      }
      if (f && cues[cues.length - 1] !== f) cues.push(f);
    }
    // keep the ones that matter most: the last few
    cues.slice(-4).forEach((f, i) => setTimeout(f, i * 300));
  }
  private setPawn(id: string, patch: Partial<ShownPawn>) {
    const cur = this.shown.pawns[id] ?? { progress: 0, ms: 0, hop: 0, shield: 0, fly: false };
    this.shown = { ...this.shown, pawns: { ...this.shown.pawns, [id]: { ...cur, ...patch } } };
  }

  private async play(e: GEvent, my: number) {
    const logIcon = ({ capture: 'capture', card_tile: 'card', finish: 'trophy', mine_explode: 'mine', dodge: 'dodge', freeze: 'freeze', steal: 'steal', three_sixes: 'lock' } as Record<string, string>)[e.type] ?? (e.type === 'card_play' ? e.card : e.type === 'event_start' ? e.eventId : null);
    if (logIcon) this.shown = { ...this.shown, log: [...this.shown.log.slice(-2), { id: e.id, icon: logIcon }] };
    const rm = reducedMotion();
    const alive = () => my === this.epoch;
    switch (e.type) {
      case 'game_start': return;
      case 'roll': {
        this.shown = {
          ...this.shown,
          dice: (e.dice as any[]).map((f) => ({ face: f, value: f === 'W' ? null : f })),
          rollSeq: this.shown.rollSeq + 1, rollInstant: rm, settled: false,
        };
        this.snd(sfx.roll);
        this.emit();
        await this.sleep(rm ? 120 : 820);
        if (!alive()) return;
        this.shown = { ...this.shown, settled: true };
        this.snd(sfx.settle);
        this.emit();
        return;
      }
      case 'wild_pick': {
        const dice = (this.shown.dice ?? []).map((d, i) => (i === e.index ? { ...d, value: e.value } : d));
        this.shown = { ...this.shown, dice };
        this.snd(sfx.pop);
        this.emit();
        return;
      }
      case 'move': {
        const id = e.pawnId as string;
        const from = e.from as number, to = e.to as number;
        let list: number[] = [];
        if (from === 0 || rm) list = [to];
        else {
          const dir = to > from ? 1 : -1;
          for (let p = from + dir; p !== to + dir; p += dir) list.push(p);
          if (list.length > 10) { this.setPawn(id, { progress: list[list.length - 11], ms: 0 }); list = list.slice(-10); }
        }
        const per = e.kind === 'turbo' ? 85 : 130;
        for (const p of list) {
          if (!alive()) return;
          const cur = this.shown.pawns[id];
          this.setPawn(id, { progress: p, ms: from === 0 ? 300 : per, hop: (cur?.hop ?? 0) + 1, fly: false });
          this.snd(sfx.hop);
          this.emit();
          await this.sleep((from === 0 ? 300 : per) + 8);
        }
        return;
      }
      case 'capture': {
        this.setPawn(e.pawnId, { progress: 0, ms: 520, fly: true });
        this.addFx({ kind: 'burst', at: `tile:${e.tile}`, tone: 'capture', dur: 600 });
        this.snd(sfx.capture);
        this.emit();
        await this.sleep(rm ? 120 : 540);
        this.setPawn(e.pawnId, { fly: false });
        return;
      }
      case 'mine_explode': {
        // a mine a player placed names its owner; a Minefield mine has no owner
        const mineBy = ((e.mineOwners ?? []) as string[]).map((id) => this.pub?.players.find((p) => p.id === id)?.name).find(Boolean);
        this.toast('mine', '#ff7a2f', `${this.pname(e.ownerId)} stepped on ${mineBy ? `${mineBy}'s` : 'a'} mine`);
        this.setPawn(e.pawnId, { progress: 0, ms: 560, fly: true });
        this.addFx({ kind: 'burst', at: `tile:${e.tile}`, tone: 'mine', dur: 700 });
        this.snd(sfx.mine);
        this.emit();
        await this.sleep(rm ? 120 : 580);
        this.setPawn(e.pawnId, { fly: false });
        return;
      }
      case 'mine_fizzle': {
        this.addFx({ kind: 'burst', at: `tile:${e.tile}`, tone: 'shield', dur: 500 });
        this.emit();
        return;
      }
      case 'displace': {
        if (e.kind === 'tax') {
          const who = this.pub?.players.find((p) => p.id === e.ownerId)?.name ?? 'Leader';
          this.toast('leadertax', '#a66bff', `${who} goes back ${Math.max(0, e.from - e.to)}`);
          this.emit();
          await this.sleep(rm ? 200 : 700);
        }
        this.setPawn(e.pawnId, { progress: e.to, ms: rm ? 150 : 450, fly: false });
        // a swap is two displacements: move both pawns at the same moment instead of one after the other
        const pair = e.kind === 'swap' ? this.queue[0] : null;
        if (pair && pair.type === 'displace' && pair.kind === 'swap') {
          this.queue.shift();
          this.setPawn(pair.pawnId, { progress: pair.to, ms: rm ? 150 : 450, fly: false });
        }
        this.snd(sfx.card);
        this.emit();
        await this.sleep(rm ? 160 : 470);
        return;
      }
      case 'finish': {
        this.addFx({ kind: 'burst', at: `pawn:${e.pawnId}`, tone: 'finish', dur: 700 });
        this.snd(sfx.finish);
        this.emit();
        await this.sleep(260);
        return;
      }
      case 'shield_on': {
        this.setPawn(e.pawnId, { shield: e.turns });
        this.addFx({ kind: 'burst', at: `pawn:${e.pawnId}`, tone: 'shield', dur: 600 });
        this.snd(sfx.pop);
        this.emit();
        await this.sleep(200);
        return;
      }
      case 'shield_off': { this.setPawn(e.pawnId, { shield: 0 }); this.emit(); return; }
      case 'card_play': {
        const from = `avatar:${e.playerId}`;
        const targets: string[] = [];
        for (const id of e.pawnIds as string[]) targets.push(`pawn:${id}`);
        if (e.targetId) targets.push(`avatar:${e.targetId}`);
        if (!targets.length) targets.push(`avatar:${e.playerId}`);
        for (const to of targets) this.addFx({ kind: 'flight', from, to, icon: e.card, dur: 450 });
        this.snd((sfx as Record<string, () => void>)[e.card === 'freeze' ? 'card' : e.card === 'mine' ? 'minePlace' : e.card] ?? sfx.card);
        haptic(10);
        // a dodged card gets the Dodge notice instead
        if (this.queue[0]?.type !== 'dodge') { const t = this.cardText(e); if (t) this.toast(e.card, '#ffd23f', t); }
        this.emit();
        await this.sleep(rm ? 150 : 460);
        return;
      }
      case 'dodge': {
        this.addFx({ kind: 'flight', from: `avatar:${e.playerId}`, to: `avatar:${e.actorId}`, icon: 'dodge', dur: 420 });
        {
          const who = this.pub?.players.find((p) => p.id === e.playerId)?.name ?? 'Someone';
          const what = (CARDS as any)[e.card]?.name ?? 'the card';
          // a mine a player placed names its owner; a Minefield mine has no owner
          const owner = this.pub?.players.find((p) => p.id === e.actorId)?.name;
          this.toast('dodge', '#2fd07b', e.card === 'mine' ? (owner ? `${who} dodged ${owner}'s mine` : `${who} dodged the mine`) : `${who} dodged ${this.pname(e.actorId)}'s ${what}`);
        }
        this.snd(sfx.dodge);
        this.emit();
        await this.sleep(rm ? 300 : 900);
        return;
      }
      case 'freeze': {
        this.addFx({ kind: 'burst', at: `avatar:${e.playerId}`, tone: 'freeze', dur: 700 });
        this.shown = { ...this.shown, frozen: { ...this.shown.frozen, [e.playerId]: true } };
        this.snd(sfx.freeze);
        this.emit();
        await this.sleep(rm ? 150 : 600);
        return;
      }
      case 'bully': {
        this.toast('bully', '#ff4d5e', `${this.pname(e.bullyId)} is the bully`);
        this.snd(sfx.pop);
        this.emit();
        await this.sleep(rm ? 200 : 900);
        return;
      }
      case 'bullied': {
        this.toast('bully', '#ff4d5e', `${this.pname(e.ownerId)} got bullied`);
        this.setPawn(e.pawnId, { progress: 0, ms: 520, fly: true });
        this.addFx({ kind: 'burst', at: `tile:${e.tile}`, tone: 'capture', dur: 600 });
        this.snd(sfx.capture);
        this.emit();
        await this.sleep(rm ? 120 : 540);
        this.setPawn(e.pawnId, { fly: false });
        return;
      }
      case 'bully_none': this.toast('bully', '#9aa1d6', 'Nobody to bully'); this.emit(); await this.sleep(rm ? 300 : 900); return;
      case 'shuffle': {
        for (const m of e.moves as { fromId: string; toId: string }[]) this.addFx({ kind: 'flight', from: `avatar:${m.fromId}`, to: `avatar:${m.toId}`, icon: 'card', dur: 600 });
        this.snd(sfx.pop);
        this.emit();
        await this.sleep(rm ? 200 : 750);
        return;
      }
      case 'minefield': {
        // the mines are hidden, so there is nothing to show on the board: a short notice says they are out there
        this.toast('minefield', '#a66bff', `${e.count} hidden mines laid`);
        this.snd(sfx.minePlace);
        this.emit();
        await this.sleep(rm ? 200 : 700);
        return;
      }
      case 'shuffle_none': this.toast('shuffle', '#a66bff', 'Nobody has cards to shuffle'); this.emit(); await this.sleep(rm ? 300 : 1000); return;
      case 'steal': {
        this.addFx({ kind: 'flight', from: `avatar:${e.fromId}`, to: `avatar:${e.toId}`, icon: 'card', dur: 450 });
        this.emit();
        await this.sleep(rm ? 120 : 450);
        return;
      }
      case 'card_tile': {
        if (e.full) { this.toast('card', '#9aa1d6', 'Hand full'); this.emit(); await this.sleep(rm ? 200 : 500); return; }
        this.addFx({ kind: 'flight', from: `pawn:${e.pawnId}`, to: `avatar:${e.playerId}`, icon: 'card', dur: 600 });
        this.emit();
        if (e.playerId === this.viewerId && !this.silent) sfx.pop();
        await this.sleep(rm ? 120 : 450);
        return;
      }
      case 'card_draw': {
        this.addFx({ kind: 'flight', from: e.tile !== undefined ? `tile:${e.tile}` : 'die', to: `avatar:${e.playerId}`, icon: 'card', dur: 500 });
        this.emit();
        return;
      }
      case 'turn_start': {
        if (e.playerId === this.viewerId && !this.silent) { sfx.turn(); }
        return;
      }
      case 'turn_skipped': {
        if (e.reason === 'frozen') {
          this.shown = { ...this.shown, frozen: { ...this.shown.frozen, [e.playerId]: false } };
          this.snd(sfx.thaw);
          this.emit();
          await this.sleep(rm ? 200 : 900);
          return;
        }
        this.emit(); await this.sleep(300); return;
      }
      case 'three_sixes': this.emit(); await this.sleep(500); return;
      case 'no_move': this.shown = { ...this.shown, noMoveAt: Date.now() }; this.emit(); return;
      case 'extra_roll': return;
      case 'left': this.toast('nomove', '#9aa1d6', `${this.pname(e.playerId)} left`); this.emit(); return;
      case 'conn': if (!e.connected) { this.toast('nomove', '#9aa1d6', `${this.pname(e.playerId)} went offline`); this.emit(); } return;
      case 'event_end': this.toast(e.eventId, '#a66bff', `${EVENT_NAMES[e.eventId as keyof typeof EVENT_NAMES]} ended`); this.emit(); return;
      case 'event_start': {
        // a one-shot event (free cards, tax, card swap, mines) just does its thing: its own animation is the notice
        if (!e.lasting) { await this.sleep(rm ? 100 : 250); return; }
        this.toast(e.eventId, '#a66bff', EVENT_NAMES[e.eventId as keyof typeof EVENT_NAMES]); this.snd(sfx.pop); this.emit(); await this.sleep(rm ? 300 : 1300); return;
      }
      case 'tax_none': this.toast('leadertax', '#a66bff', 'Leader has nothing to lose'); this.emit(); await this.sleep(rm ? 300 : 1200); return;
      case 'vote_start': this.shown = { ...this.shown, voteOpen: true }; this.emit(); return;
      case 'vote_result': {
        // the result (and the tie spinner) stays on screen, then the sheet closes
        this.shown = { ...this.shown, voteOpen: true };
        this.snd(sfx.vote);
        this.emit();
        await this.sleep(rm ? 1200 : 2500);
        if (!alive()) return;
        this.shown = { ...this.shown, voteOpen: false };
        this.emit();
        return;
      }
      case 'game_over': this.snd(sfx.win); return;
      default: return;
    }
  }
}
