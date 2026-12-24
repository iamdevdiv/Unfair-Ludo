import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GameState, Settings } from '@ludo/engine';

/** Rooms are saved here so a server restart (a deploy, a crash, a reboot) does not end the games in them. */
const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.LUDO_DATA_DIR ? path.resolve(process.env.LUDO_DATA_DIR) : path.resolve(here, '../../../data/rooms');
/** a saved room nobody came back to within this long is forgotten */
const MAX_AGE_MS = 3 * 60 * 60 * 1000;

export interface SavedPlayer { id: string; name: string; colorShape: number; ready: boolean; joined: number; secret: string }
export interface SavedRoom {
  v: 1;
  savedAt: number;
  code: string;
  hostId: string;
  settings: Settings;
  lobby: SavedPlayer[];
  game: GameState | null;
  chat: { id: number; from: string; name: string; text: string; t: number }[];
  chatSeq: number;
  joinSeq: number;
  rigged: [string, string][];
  /** how much of the running timer had passed when this was saved */
  elapsed: number;
}

/** room codes are four capital letters, which also keeps every save inside DATA_DIR */
const isCode = (code: unknown): code is string => typeof code === 'string' && /^[A-Z]{4}$/.test(code);
const file = (code: string) => {
  if (!isCode(code)) throw new Error('bad room code');
  return path.join(DATA_DIR, `${code}.json`);
};

export function saveRoom(s: SavedRoom) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${file(s.code)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s));
    fs.renameSync(tmp, file(s.code)); // rename, so a crash mid-write never leaves a half-written room
  } catch (e) { console.error('could not save room', s.code, e); }
}

export function deleteRoom(code: string) {
  try { fs.rmSync(file(code), { force: true }); } catch { /* */ }
}

export function loadRooms(): SavedRoom[] {
  const out: SavedRoom[] = [];
  let names: string[] = [];
  try { names = fs.readdirSync(DATA_DIR); } catch { return out; }
  for (const n of names) {
    const f = path.join(DATA_DIR, n);
    if (n.endsWith('.tmp')) { try { fs.rmSync(f, { force: true }); } catch { /* */ } continue; }
    if (!n.endsWith('.json')) continue;
    try {
      const s = JSON.parse(fs.readFileSync(f, 'utf8')) as SavedRoom;
      if (s.v !== 1 || !isCode(s.code) || Date.now() - s.savedAt > MAX_AGE_MS) { fs.rmSync(f, { force: true }); continue; }
      out.push(s);
    } catch (e) { console.error('skipping unreadable room file', n, e); }
  }
  return out;
}
