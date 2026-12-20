export type CardId =
  | 'hijack' | 'recoil' | 'turbo' | 'reroll' | 'swap' | 'shield'
  | 'dodge' | 'freeze' | 'steal' | 'mine' | 'resurrect' | 'switch';
export type EventId = 'reverse' | 'double' | 'hijackday' | 'peace' | 'cardrain' | 'leadertax' | 'shuffle' | 'minefield' | 'fog' | 'bully';
export type PackId = 'classic' | 'chaos' | 'anarchy';
export type Face = 1 | 2 | 3 | 4 | 5 | 6 | 'W';
export type Phase = 'DRAFT' | 'EVENT_VOTE' | 'TURN_ROLL' | 'TURN_ACT' | 'REACTION' | 'CAPTURE' | 'DISCARD' | 'GAME_OVER';
export type TimerKind = 'turn' | 'nomove' | 'countdown' | 'automove' | 'reaction' | 'draft' | 'vote' | 'eventshow' | 'discard' | 'capture';

export interface Rng { next(): number }

export interface Settings {
  pack: PackId;
  timerSec: 20 | 30 | 45;
  maxPlayers: number;
  /** one pawn per player starts already out of base */
  headStart?: boolean;
}

export interface PackConfig {
  pool: CardId[];
  boost: CardId[];
  draftPicks: number;
  handLimit: number;
  wild: boolean;
  eventInterval: number; // 0 = off
  rubber: boolean;
}

export interface Player {
  id: string;
  seat: number;
  name: string;
  colorShape: number;
  wedge: number;
  start: number;
  hand: CardId[];
  /** rolls in a row without a 6 (drives drought protection; server-side only, never sent to clients) */
  sixDrought: number;
  frozen: boolean;
  thawImmune: boolean;
  afk: boolean;
  left: boolean;
  connected: boolean;
  missedTurns: number;
}

export interface Pawn {
  id: string;
  ownerId: string;
  progress: number;
  shield: number;
  gone: boolean;
}

export interface Die { face: Face; value: number | null }
export interface Mine { tile: number; ownerId: string; roundsLeft: number }
/** `of` = the timer's full length; `ms` can be the remainder (a card play resumes the same clock, a reconnect gets the rest) */
export interface Timer { id: number; kind: TimerKind; ms: number; lead: number; of?: number }

export interface Targets { pawnIds?: string[]; tile?: number; playerId?: string }

export interface DraftEntry { options: CardId[]; picksLeft: number; done: boolean }
export interface DraftState { kind: 'start' | 'six'; entries: Record<string, DraftEntry> }
export interface VoteState {
  options: EventId[];
  votes: Record<string, number>;
  result: null | { eventId: EventId; counts: number[]; tied: number[] };
  /** the game picks at random (no voting): the result is set right away */
  auto?: boolean;
}
export interface ReactionState {
  actorId: string;
  card: CardId;
  targets: Targets;
  affected: string[];
  returnPhase: 'TURN_ROLL' | 'TURN_ACT';
}
/** a pawn to send home, picked by the mover (a capture) or, with `bully`, by the Bully event's random player (`by`) */
export interface CaptureState { pawnId: string; tile: number; options: string[]; by?: string; bully?: boolean }
export interface DiscardState { playerId: string; returnPhase: 'TURN_ROLL' | 'TURN_ACT' | 'DRAFT_SIX' }

export interface Cycle {
  n: number;
  cardPlayed: boolean;
  cardMode: boolean;
  moved: boolean;
  hasSix: boolean;
  capture: boolean;
  finish: boolean;
  mine: boolean;
  noMove: boolean;
  /** card mode already swapped a short auto timer (no-move / auto-move) for a real turn timer this turn */
  modeGranted: boolean;
  /** clock left on the turn timer when a card was played; the next turn/countdown timer resumes from it instead of restarting */
  held: { ms: number; of: number } | null;
}

export interface GameState {
  phase: Phase;
  round: number;
  activeSeat: number;
  /** turn direction: 1 = seat order, -1 = reversed by the Switch card */
  dir: 1 | -1;
  consecutiveSixes: number;
  dice: Die[] | null;
  roll: number | null;
  wildPending: boolean;
  cyc: Cycle;
  players: Player[];
  pawns: Pawn[];
  mines: Mine[];
  activeEvent: { id: EventId; served: string[] } | null;
  lastEventId: EventId | null;
  /** what happened, oldest first, kept short (the history tab in the chat drawer) */
  log: LogEntry[];
  /** events come in turns: a vote, then one the game picks at random, and so on (counts the events held so far) */
  eventSlots: number;
  /** events that won a player vote so far: the game never picks these at random (until all have been voted in) */
  votedEvents: EventId[];
  lastHijackVictimId: string | null;
  lastRecoilVictimId: string | null;
  settings: Settings;
  pack: PackConfig;
  arms: number;
  T: number;
  draft: DraftState | null;
  vote: VoteState | null;
  reaction: ReactionState | null;
  discard: DiscardState | null;
  capture: CaptureState | null;
  timer: Timer | null;
  timerSeq: number;
  eventSeq: number;
  turnTimedOut: boolean;
  winner: string | null;
  ranking: string[];
}

/** one line of the game history: `by` did something to `to` (player ids) */
export interface LogEntry {
  id: number;
  round: number;
  type: 'capture' | 'bullied' | 'mine' | 'finish' | 'card' | 'dodge' | 'sixes' | 'afk' | 'left' | 'frozen' | 'event';
  by?: string;
  to?: string;
  card?: string;
  event?: EventId;
  auto?: boolean;
}
export interface GEvent { id: number; type: string; [k: string]: any }

export type Intent =
  | { type: 'ROLL' }
  | { type: 'PICK_WILD'; value: number }
  | { type: 'MOVE'; pawnId: string }
  | { type: 'CAPTURE_PICK'; pawnId: string }
  | { type: 'PLAY_CARD'; card: CardId; targets?: Targets; /** set by the server only: ms of the running timer already used */ elapsed?: number }
  | { type: 'CARD_MODE'; active: boolean }
  | { type: 'DODGE'; /** set by the server only: ms of the Dodge window already used */ elapsed?: number }
  | { type: 'DRAFT_PICK'; index: number | 'skip'; discard?: number }
  | { type: 'VOTE'; index: number }
  | { type: 'DISCARD'; index: number }
  | { type: 'DISCARD_CARD'; card: CardId }
  | { type: 'BACK' }
  | { type: 'LEAVE' };

export type Action =
  | (Intent & { playerId: string })
  | { type: 'TIMEOUT'; timerId: number }
  | { type: 'SET_CONN'; playerId: string; connected: boolean }
  | { type: 'MARK_AFK'; playerId: string };

export type TargetSpec =
  | { kind: 'auto' }
  | { kind: 'pawn'; classes: string[][] }
  | { kind: 'swap'; pairs: [string, string][] }
  | { kind: 'player'; ids: string[] }
  | { kind: 'tile'; tiles: number[] };

export interface CardInfo { ok: boolean; reason?: string; spec?: TargetSpec }
export interface MoveClass { pawnIds: string[]; ownerId: string; to: number; kind: 'own' | 'hijack' }

export interface Legal {
  canRoll: boolean;
  wild: boolean;
  moves: MoveClass[];
  cards: Partial<Record<CardId, CardInfo>>;
  canDodge: boolean;
  captureOptions: string[];
  cardsPlayable: number;
}

export interface PublicPlayer {
  id: string; seat: number; name: string; colorShape: number; wedge: number;
  handCount: number; frozen: boolean; thawImmune: boolean; afk: boolean; left: boolean; connected: boolean;
}

export interface PublicState {
  phase: Phase;
  round: number;
  activeSeat: number;
  dir: 1 | -1;
  activeId: string;
  dice: Die[] | null;
  roll: number | null;
  wildPending: boolean;
  cyc: { n: number; cardPlayed: boolean; cardMode: boolean; noMove: boolean; moved: boolean };
  players: PublicPlayer[];
  pawns: { id: string; ownerId: string; progress: number; shield: number; gone: boolean }[];
  activeEvent: { id: EventId; served: string[] } | null;
  log: LogEntry[];
  settings: Settings;
  arms: number;
  T: number;
  handLimit: number;
  timer: Timer | null;
  reaction: null | { actorId: string; card: CardId; affected: string[]; pawnIds: string[]; playerId?: string };
  draft: null | { kind: 'start' | 'six'; waiting: string[] };
  vote: null | { options: EventId[]; voted: string[]; result: VoteState['result']; auto: boolean };
  discardId: string | null;
  capture: null | { moverId: string; tile: number; options: string[]; by: string; bully: boolean };
  winner: string | null;
  ranking: string[];
}

export interface PrivateState {
  hand: CardId[];
  mine: { tile: number; roundsLeft: number } | null;
  draft: null | { options: CardId[]; picksLeft: number; canSkip: boolean; handFull: boolean };
  myVote: number | null;
  legal: Legal;
}
