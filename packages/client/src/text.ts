import type { CardId, EventId } from '@ludo/engine';

/** Short plain-language descriptions shown next to cards and events. */
export const CARD_TEXT: Record<CardId, string> = {
  hijack: "Use your roll to move another player's pawn forward.",
  recoil: "Use your roll to push another player's pawn backward.",
  turbo: 'Move one of your pawns double the roll.',
  reroll: 'Throw the die again.',
  swap: 'Swap the places of two pawns.',
  shield: 'Protect one pawn from capture and card attacks for your next 2 turns.',
  dodge: 'Automatically cancels the next card played against you, or a mine you step on.',
  freeze: 'Another player skips their next turn.',
  steal: 'Take a card from another player.',
  mine: 'Hide a trap on a tile. Whoever lands there is sent home.',
  resurrect: 'Bring one pawn from your base onto the start tile.',
  switch: 'Reverse the order of turns.',
};

export const EVENT_TEXT: Record<EventId, string> = {
  reverse: 'Everyone moves backward this round. No captures.',
  double: 'Everyone rolls two dice.',
  hijackday: "Anyone can move any other player's pawn with their roll.",
  peace: 'No captures this round.',
  cardrain: 'Everyone draws a free card.',
  leadertax: 'The player in the lead has their furthest pawn sent back 10 tiles.',
  shuffle: 'Everyone passes a random card to another player.',
  bully: 'A random player sends home any pawn near their base.',
  fog: "You can only see your own pawns for a round. Cards that pick another player's pawn can't be played.",
  minefield: 'Hidden mines are laid on the track. Land on one and your pawn goes home.',
};
