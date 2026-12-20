import { activeP, legalFor, LOG_SHOWN, P } from './core';
import type { GameState, PrivateState, PublicState } from './types';

/** Public state: contains no hands, no mines (not a player's own, not the Minefield's: nobody sees where they are), no draft options (A-4). */
export function publicView(S: GameState): PublicState {
  return {
    phase: S.phase,
    round: S.round,
    activeSeat: S.activeSeat,
    dir: S.dir,
    activeId: S.players[S.activeSeat].id,
    dice: S.dice,
    roll: S.roll,
    wildPending: S.wildPending,
    cyc: { n: S.cyc.n, cardPlayed: S.cyc.cardPlayed, cardMode: S.cyc.cardMode, noMove: S.cyc.noMove, moved: S.cyc.moved },
    players: S.players.map((p) => ({
      id: p.id, seat: p.seat, name: p.name, colorShape: p.colorShape, wedge: p.wedge,
      handCount: p.hand.length, frozen: p.frozen, thawImmune: p.thawImmune, afk: p.afk, left: p.left, connected: p.connected,
    })),
    pawns: S.pawns.map((p) => ({ id: p.id, ownerId: p.ownerId, progress: p.progress, shield: p.shield, gone: p.gone })),
    activeEvent: S.activeEvent && { id: S.activeEvent.id, served: [...S.activeEvent.served] },
    log: S.log.slice(-LOG_SHOWN).map((e) => ({ ...e })),
    settings: S.settings,
    arms: S.arms,
    T: S.T,
    handLimit: S.pack.handLimit,
    timer: S.timer,
    reaction: S.reaction
      ? { actorId: S.reaction.actorId, card: S.reaction.card, affected: S.reaction.affected, pawnIds: S.reaction.targets.pawnIds ?? [], playerId: S.reaction.targets.playerId }
      : null,
    draft: S.draft ? { kind: S.draft.kind, waiting: Object.entries(S.draft.entries).filter(([, e]) => !e.done).map(([id]) => id) } : null,
    vote: S.vote ? { options: S.vote.options, voted: Object.keys(S.vote.votes), result: S.vote.result, auto: !!S.vote.auto } : null,
    discardId: S.discard?.playerId ?? null,
    capture: S.capture ? { moverId: S.capture.pawnId, tile: S.capture.tile, options: S.capture.options, by: S.capture.by ?? activeP(S).id, bully: !!S.capture.bully } : null,
    winner: S.winner,
    ranking: S.ranking,
  };
}

/** Everything one player may know beyond the public state. */
export function privateView(S: GameState, pid: string): PrivateState {
  const me = P(S, pid);
  const mine = S.mines.find((m) => m.ownerId === pid);
  const ent = S.draft?.entries[pid];
  return {
    hand: me.hand.slice(),
    mine: mine ? { tile: mine.tile, roundsLeft: mine.roundsLeft } : null,
    draft: S.phase === 'DRAFT' && S.draft && ent && !ent.done
      ? { options: ent.options.slice(), picksLeft: ent.picksLeft, canSkip: S.draft.kind === 'six', handFull: me.hand.length >= S.pack.handLimit }
      : null,
    myVote: S.vote?.votes[pid] ?? null,
    legal: legalFor(S, pid),
  };
}
