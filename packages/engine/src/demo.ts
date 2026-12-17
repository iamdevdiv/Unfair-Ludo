import { EVENT_MINE } from './constants';
import { isSafeTile, trackTile } from './board';
import { createGame, newCycle } from './core';
import { mulberry32 } from './rng';
import type { Action, CardId, EventId, GameState, Intent } from './types';

/** Scripted rulebook demos. They are plain data + fixtures; the client plays them by running the REAL
 *  reducer and drawing them with the REAL board renderer. At most 3 pawns each. */

export type DemoTarget =
  | { k: 'pawn'; id: string }
  | { k: 'card'; card: CardId; who?: string }
  | { k: 'check' }
  | { k: 'avatar'; id: string }
  | { k: 'die' };

export interface DemoStep {
  cursor?: DemoTarget;
  act?: Action | 'TIMEOUT';
  patch?: (S: GameState) => void;
  hold?: number;
}
export interface DemoScript { id: string; steps: DemoStep[]; build: () => GameState }

interface Setup {
  pawns: Record<string, number>;
  hands?: Record<string, CardId[]>;
  dice?: number[];
  event?: EventId;
  mine?: { tile: number; owner: string };
  shield?: Record<string, number>;
  vote?: EventId;
  round?: number;
  /** number of players (default 2) */
  n?: number;
}

function fixture(s: Setup): GameState {
  const { state: S } = createGame(
    { players: [{ id: 'p0', name: 'You', colorShape: 0 }, { id: 'p1', name: 'Rival', colorShape: 1 }, { id: 'p2', name: 'Third', colorShape: 2 }].slice(0, s.n ?? 2), settings: { pack: 'chaos', timerSec: 45, maxPlayers: 8 } },
    mulberry32(11),
  );
  S.draft = null;
  S.timer = null;
  S.round = s.round ?? 1;
  S.activeSeat = 0;
  S.cyc = newCycle(1);
  S.pawns = Object.entries(s.pawns).map(([id, progress]) => ({
    id, ownerId: id.split(':')[0], progress, shield: s.shield?.[id] ?? 0, gone: false,
  }));
  for (const p of S.players) p.hand = (s.hands?.[p.id] ?? []).slice();
  if (s.event) S.activeEvent = { id: s.event, served: [] };
  if (s.mine) S.mines = [{ tile: s.mine.tile, ownerId: s.mine.owner, roundsLeft: 10 }];
  if (s.vote) {
    S.phase = 'EVENT_VOTE';
    S.vote = { options: [s.vote, 'peace', 'double'], votes: { p0: 0, p1: 0 }, result: { eventId: s.vote, counts: [2, 0, 0], tied: [0] } };
    S.timerSeq = 1;
    S.timer = { id: 1, kind: 'eventshow', ms: 1, lead: 0 };
    return S;
  }
  if (s.dice) {
    S.phase = 'TURN_ACT';
    S.dice = s.dice.map((v) => ({ face: v as 1, value: v }));
    S.roll = s.dice.reduce((a, b) => a + b, 0);
    S.cyc.hasSix = s.dice.includes(6);
  } else S.phase = 'TURN_ROLL';
  return S;
}

const act = (playerId: string, a: Intent): Action => ({ ...a, playerId } as Action);

/** p1 (start tile 26): progress q sits on tile (26 + q - 1) % 52. p0: progress q sits on tile q - 1. */
export const DEMOS: DemoScript[] = [
  {
    id: 'capture',
    build: () => fixture({ pawns: { 'p0:0': 3, 'p1:0': 32 }, dice: [3] }),
    steps: [{ cursor: { k: 'pawn', id: 'p0:0' }, act: act('p0', { type: 'MOVE', pawnId: 'p0:0' }) }],
  },
  {
    id: 'hijack',
    build: () => fixture({ pawns: { 'p1:0': 11, 'p0:0': 41 }, hands: { p0: ['hijack'] }, dice: [4] }),
    steps: [
      { cursor: { k: 'card', card: 'hijack' } },
      { cursor: { k: 'pawn', id: 'p1:0' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'hijack', targets: { pawnIds: ['p1:0'] } }) },
    ],
  },
  {
    id: 'recoil',
    build: () => fixture({ pawns: { 'p1:0': 20, 'p0:0': 12 }, hands: { p0: ['recoil'] }, dice: [4] }),
    steps: [
      { cursor: { k: 'card', card: 'recoil' } },
      { cursor: { k: 'pawn', id: 'p1:0' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'recoil', targets: { pawnIds: ['p1:0'] } }) },
    ],
  },
  {
    id: 'turbo',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 34 }, hands: { p0: ['turbo'] }, dice: [3] }),
    steps: [
      { cursor: { k: 'card', card: 'turbo' } },
      { cursor: { k: 'pawn', id: 'p0:0' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'turbo', targets: { pawnIds: ['p0:0'] } }) },
    ],
  },
  {
    id: 'reroll',
    build: () => fixture({ pawns: { 'p0:0': 5 }, hands: { p0: ['reroll'] }, dice: [2] }),
    steps: [
      { cursor: { k: 'card', card: 'reroll' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'reroll' }) },
    ],
  },
  {
    id: 'swap',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 24 }, hands: { p0: ['swap'] } }),
    steps: [
      { cursor: { k: 'card', card: 'swap' } },
      { cursor: { k: 'pawn', id: 'p0:0' } },
      { cursor: { k: 'pawn', id: 'p1:0' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'swap', targets: { pawnIds: ['p0:0', 'p1:0'] } }) },
    ],
  },
  {
    id: 'shield',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 3 }, hands: { p0: ['shield'] } }),
    steps: [
      { cursor: { k: 'card', card: 'shield' } },
      { cursor: { k: 'pawn', id: 'p0:0' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'shield', targets: { pawnIds: ['p0:0'] } }) },
    ],
  },
  {
    id: 'dodge',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 10 }, hands: { p0: ['freeze'], p1: ['dodge'] } }),
    steps: [
      { cursor: { k: 'card', card: 'freeze' } },
      { cursor: { k: 'avatar', id: 'p1' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'freeze', targets: { playerId: 'p1' } }) },
      { cursor: { k: 'card', card: 'dodge', who: 'p1' }, act: act('p1', { type: 'DODGE' }), hold: 200 },
    ],
  },
  {
    id: 'freeze',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 10 }, hands: { p0: ['freeze'] } }),
    steps: [
      { cursor: { k: 'card', card: 'freeze' } },
      { cursor: { k: 'avatar', id: 'p1' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'freeze', targets: { playerId: 'p1' } }) },
    ],
  },
  {
    id: 'steal',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 10 }, hands: { p0: ['steal'], p1: ['shield'] } }),
    steps: [
      { cursor: { k: 'card', card: 'steal' } },
      { cursor: { k: 'avatar', id: 'p1' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'steal', targets: { playerId: 'p1' } }) },
      { act: 'TIMEOUT', hold: 700 },
    ],
  },
  {
    id: 'mine',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 10 }, hands: { p0: ['mine'] } }),
    steps: [
      { cursor: { k: 'card', card: 'mine' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'mine', targets: { tile: 38 } }) },
      {
        hold: 300,
        patch: (S) => {
          S.activeSeat = 1; S.phase = 'TURN_ACT'; S.cyc = newCycle(1);
          S.dice = [{ face: 3, value: 3 }]; S.roll = 3;
        },
      },
      { cursor: { k: 'pawn', id: 'p1:0' }, act: act('p1', { type: 'MOVE', pawnId: 'p1:0' }) },
    ],
  },
  {
    id: 'resurrect',
    build: () => fixture({ pawns: { 'p0:0': 0, 'p1:0': 10 }, hands: { p0: ['resurrect'] } }),
    steps: [
      { cursor: { k: 'card', card: 'resurrect' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'resurrect', targets: { pawnIds: ['p0:0'] } }) },
    ],
  },
  {
    id: 'switch',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 20 }, hands: { p0: ['switch'] }, n: 3 }),
    steps: [
      { cursor: { k: 'card', card: 'switch' } },
      { cursor: { k: 'check' }, act: act('p0', { type: 'PLAY_CARD', card: 'switch' }) },
    ],
  },
  {
    id: 'reverse',
    build: () => fixture({ pawns: { 'p0:0': 10, 'p1:0': 32 }, dice: [4], event: 'reverse' }),
    steps: [{ cursor: { k: 'pawn', id: 'p0:0' }, act: act('p0', { type: 'MOVE', pawnId: 'p0:0' }) }],
  },
  {
    id: 'double',
    build: () => fixture({ pawns: { 'p0:0': 5 }, dice: [4, 3], event: 'double' }),
    steps: [{ cursor: { k: 'pawn', id: 'p0:0' }, act: act('p0', { type: 'MOVE', pawnId: 'p0:0' }) }],
  },
  {
    id: 'hijackday',
    build: () => fixture({ pawns: { 'p0:0': 12, 'p1:0': 6 }, dice: [3], event: 'hijackday' }),
    steps: [{ cursor: { k: 'pawn', id: 'p1:0' }, act: act('p0', { type: 'MOVE', pawnId: 'p1:0' }) }],
  },
  {
    id: 'peace',
    build: () => fixture({ pawns: { 'p0:0': 3, 'p1:0': 32 }, dice: [3], event: 'peace' }),
    steps: [{ cursor: { k: 'pawn', id: 'p0:0' }, act: act('p0', { type: 'MOVE', pawnId: 'p0:0' }) }],
  },
  {
    id: 'cardrain',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 10 }, vote: 'cardrain' }),
    steps: [{ act: 'TIMEOUT' }],
  },
  {
    id: 'shuffle',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 10 }, hands: { p0: ['turbo', 'shield'], p1: [] }, vote: 'shuffle' }),
    steps: [{ act: 'TIMEOUT' }],
  },
  {
    id: 'minefield',
    build: () => {
      // the mines are hidden, so the demo shows what they do: a mine is already waiting where this pawn is about to land
      const S = fixture({ pawns: { 'p0:0': 5, 'p1:0': 25 }, dice: [3] });
      const start = S.players[0].start;
      let k = 8;
      while (k < 20 && isSafeTile(trackTile(start, k, S.T))) k++;
      S.pawns.find((p) => p.id === 'p0:0')!.progress = k - 3;
      S.mines.push({ tile: trackTile(start, k, S.T), ownerId: EVENT_MINE, roundsLeft: 3 });
      return S;
    },
    steps: [{ cursor: { k: 'pawn', id: 'p0:0' }, act: act('p0', { type: 'MOVE', pawnId: 'p0:0' }) }],
  },
  {
    id: 'fog',
    build: () => fixture({ pawns: { 'p0:0': 5, 'p1:0': 10 }, vote: 'fog' }),
    steps: [{ act: 'TIMEOUT' }],
  },
  {
    id: 'bully',
    build: () => {
      // p0 is picked as the bully: the rival's pawn on p0's side of the board is the target
      const S = fixture({ pawns: { 'p0:0': 8, 'p1:0': 30 } });
      S.phase = 'CAPTURE';
      S.capture = { pawnId: '', tile: -1, options: ['p1:0'], by: 'p0', bully: true };
      S.timerSeq = 1;
      S.timer = { id: 1, kind: 'capture', ms: 10000, lead: 0 };
      return S;
    },
    steps: [{ cursor: { k: 'pawn', id: 'p1:0' }, act: act('p0', { type: 'CAPTURE_PICK', pawnId: 'p1:0' }) }],
  },
  {
    id: 'leadertax',
    build: () => fixture({ pawns: { 'p0:0': 30, 'p1:0': 10 }, vote: 'leadertax' }),
    steps: [{ act: 'TIMEOUT' }],
  },
];

export const demoFor = (id: string) => DEMOS.find((d) => d.id === id);
