import type { CardId, EventId, PackConfig, PackId } from './types';

export const CARD_IDS: CardId[] = [
  'hijack', 'recoil', 'turbo', 'reroll', 'swap', 'shield', 'dodge', 'freeze', 'steal', 'mine', 'resurrect', 'switch',
];
export const EVENT_IDS: EventId[] = ['reverse', 'double', 'hijackday', 'peace', 'cardrain', 'leadertax', 'shuffle', 'minefield', 'fog', 'bully'];
/** Events that last for a while (one turn per player): they show the event chip and the start / end notices.
 *  The rest do their whole job in one go (free cards, tax, card swap, laying mines), so the action itself is the only feedback. */
export const EVENT_LASTING: EventId[] = ['reverse', 'double', 'hijackday', 'peace', 'fog'];
/** owner id of the neutral mines the Minefield event lays */
export const EVENT_MINE = 'event';

export type CardCat = 'move' | 'attack' | 'defend' | 'utility';
export const CARDS: Record<CardId, { cat: CardCat; timing: 'ANY' | 'POST' | 'REACTION'; weight: number; name: string }> = {
  hijack:    { cat: 'move',    timing: 'POST',     weight: 8,  name: 'Hijack' },
  recoil:    { cat: 'attack',  timing: 'POST',     weight: 8,  name: 'Recoil' },
  turbo:     { cat: 'move',    timing: 'POST',     weight: 8,  name: 'Turbo' },
  reroll:    { cat: 'utility', timing: 'POST',     weight: 10, name: 'Reroll' },
  swap:      { cat: 'utility', timing: 'ANY',      weight: 10, name: 'Swap' },
  shield:    { cat: 'defend',  timing: 'ANY',      weight: 12, name: 'Shield' },
  dodge:     { cat: 'defend',  timing: 'REACTION', weight: 8,  name: 'Dodge' },
  freeze:    { cat: 'attack',  timing: 'ANY',      weight: 8,  name: 'Freeze' },
  steal:     { cat: 'attack',  timing: 'ANY',      weight: 8,  name: 'Steal' },
  mine:      { cat: 'attack',  timing: 'ANY',      weight: 8,  name: 'Mine' },
  resurrect: { cat: 'utility', timing: 'ANY',      weight: 6,  name: 'Revive' },
  switch:    { cat: 'utility', timing: 'ANY',      weight: 4,  name: 'Switch' },
};

export const EVENT_NAMES: Record<EventId, string> = {
  reverse: 'Reverse', double: 'Double', hijackday: 'Hijack Day', peace: 'Peace', cardrain: 'Card Rain', leadertax: 'Tax', shuffle: 'Shuffle', minefield: 'Minefield', fog: 'Fog', bully: 'Bully',
};

export const PACKS: Record<PackId, PackConfig> = {
  classic: {
    pool: ['shield', 'reroll', 'turbo', 'resurrect'], boost: [],
    draftPicks: 1, handLimit: 3, wild: false, eventInterval: 0, rubber: false,
  },
  chaos: {
    pool: [...CARD_IDS], boost: [],
    draftPicks: 1, handLimit: 3, wild: true, eventInterval: 3, rubber: false,
  },
  anarchy: {
    pool: [...CARD_IDS], boost: ['hijack', 'recoil', 'freeze', 'steal'],
    draftPicks: 2, handLimit: 4, wild: true, eventInterval: 3, rubber: false,
  },
};

export const SHAPES = ['circle', 'square', 'triangle', 'star', 'diamond', 'hexagon', 'heart', 'cross'] as const;
export const CHAT_CHIPS = ['Nooo', 'GG', 'Revenge', 'Nice', 'Oops', 'Help', 'Mine!', 'Wait'];
export const EMOJIS = ['😂', '😡', '😭', '🔥', '💀', '🎉', '👋', '🤝'];
export const ROOM_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export const TIMING = {
  rollLead: 900,
  noMoveMs: 900,
  countdownMs: 30000,
  autoMoveMs: 350,
  reactionMs: 3000,
  draftMs: 15000,
  voteMs: 10000,
  eventShowMs: 2600,
  discardMs: 15000,
  captureMs: 10000,
};
