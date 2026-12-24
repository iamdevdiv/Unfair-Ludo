/** Login for /rig: an 8 digit password from .env, traded for a short signed token (JWT). */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ENV_FILE = path.resolve(here, '../../../.env');

/** made fresh on every start, so a restart signs everyone out */
const SECRET = randomBytes(32);
const TOKEN_SEC = 12 * 60 * 60;

/** RIG_PASSWORD from the environment, else from .env in the project root. Anything but 8 digits means /rig is switched off. */
function password(): string | null {
  let value = process.env.RIG_PASSWORD;
  if (value === undefined) {
    try { value = fs.readFileSync(ENV_FILE, 'utf8').match(/^[ \t]*RIG_PASSWORD[ \t]*=[ \t]*["']?([^"'\r\n#]*)/m)?.[1]; } catch { /* no .env */ }
  }
  value = value?.trim();
  return value && /^\d{8}$/.test(value) ? value : null;
}
export const rigEnabled = () => password() !== null;

// Guessing is slowed down: a few wrong tries per visitor, and a ceiling for everyone together.
const WINDOW_MS = 15 * 60 * 1000;
const PER_VISITOR = 5;
const EVERYONE = 50;
let fails: { who: string; at: number }[] = [];

export function visitor(req: IncomingMessage): string {
  const from = req.socket.remoteAddress ?? '';
  // behind the web server on the same machine, the real address is the last one it added
  const local = from === '127.0.0.1' || from === '::1' || from === '::ffff:127.0.0.1';
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim();
  return (local && forwarded) || from;
}

export function login(req: IncomingMessage, given: unknown): { token: string } | { error: 'wrong' | 'slow_down' } {
  const now = Date.now();
  const who = visitor(req);
  fails = fails.filter((f) => now - f.at < WINDOW_MS);
  if (fails.length >= EVERYONE || fails.filter((f) => f.who === who).length >= PER_VISITOR) return { error: 'slow_down' };
  const real = password();
  if (!real || typeof given !== 'string' || !same(given, real)) { fails.push({ who, at: now }); return { error: 'wrong' }; }
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ sub: 'rig', exp: Math.floor(now / 1000) + TOKEN_SEC });
  return { token: `${head}.${body}.${sign(`${head}.${body}`)}` };
}

export function signedIn(req: IncomingMessage): boolean {
  if (!rigEnabled()) return false;
  const [head, body, sig, extra] = (req.headers.authorization ?? '').replace(/^Bearer /, '').split('.');
  if (!head || !body || !sig || extra !== undefined || !same(sig, sign(`${head}.${body}`))) return false;
  // the signature matched, so this is a token made above
  const { exp } = JSON.parse(Buffer.from(body, 'base64url').toString());
  return exp * 1000 > Date.now();
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = (data: string) => createHmac('sha256', SECRET).update(data).digest('base64url');
function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
