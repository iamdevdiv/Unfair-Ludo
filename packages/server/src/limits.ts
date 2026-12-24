/** How many rooms can exist, and how fast one visitor can open them. */
import type { IncomingMessage } from 'node:http';
import { ServerError, matchMaker } from '@colyseus/core';
import { visitor } from './auth';
import { codeToRoom } from './room';

const MAX_ROOMS = 100;
const PER_VISITOR = 10;
const WINDOW_MS = 10 * 60 * 1000;

let recent: { who: string; at: number }[] = [];
/** rooms being made right now, so a burst of requests cannot slip past the total */
let pending = 0;

export function limitRooms() {
  const { controller } = matchMaker;
  // the game only creates, joins by code and reconnects: nothing else is offered
  controller.exposedMethods = ['create', 'joinById', 'reconnect'];
  const invoke = controller.invokeMethod.bind(controller);
  controller.invokeMethod = async (method: string, roomName: string, options?: any, auth?: any) => {
    if (method !== 'create') return invoke(method, roomName, options, auth);
    const now = Date.now();
    const who = visitor(auth.req as IncomingMessage);
    recent = recent.filter((r) => now - r.at < WINDOW_MS);
    if (codeToRoom.size + pending >= MAX_ROOMS) throw new ServerError(4005, 'Server busy');
    if (recent.filter((r) => r.who === who).length >= PER_VISITOR) throw new ServerError(4006, 'Too many rooms');
    recent.push({ who, at: now });
    pending++;
    try { return await invoke(method, roomName, options, auth); } finally { pending--; }
  };
}
