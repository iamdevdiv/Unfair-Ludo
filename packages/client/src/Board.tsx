import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { isCardTile, type PublicState } from '@ludo/engine';
import { Icon } from './icons';
import { buildGeo, pawnXY, tileKeyFor, type Geo, type XY } from './geometry';
import { COLORS, DARK, PawnGlyph } from './shapes';
import type { Shown } from './director';
import { useDrain } from './ui';

const STAR = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.34 : 0.15;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(r * Math.cos(a)).toFixed(3)},${(r * Math.sin(a)).toFixed(3)}`);
  }
  return `M${pts.join('L')}Z`;
})();

/** a frozen player's whole home base frosts over; it fades in and out */
const CRACKS = [[-0.9, -0.2, -0.45, 0.05, -0.2, -0.3, 0.1, -0.05], [0.8, -0.7, 0.4, -0.35, 0.5, 0.0, 0.2, 0.3], [-0.5, 0.85, -0.2, 0.45, 0.25, 0.6, 0.6, 0.9]];
function Frost({ b, on }: { b: Geo['bases'][number]; on: boolean }) {
  const cid = `frost${Math.round(b.cx * 10)}_${Math.round(b.cy * 10)}`;
  const R = b.r;
  return (
    <g className={`frost ${on ? 'on' : ''}`} pointerEvents="none">
      <defs>
        <clipPath id={cid}><path d={roundPoly(b.poly, 0.9)} /></clipPath>
        <radialGradient id={`${cid}g`} cx="50%" cy="45%" r="70%"><stop offset="0" stopColor="#e8fbff" stopOpacity={0.38} /><stop offset="1" stopColor="#7fd8ff" stopOpacity={0.5} /></radialGradient>
      </defs>
      <g clipPath={`url(#${cid})`}>
        <path d={roundPoly(b.poly, 0.9)} fill={`url(#${cid}g)`} />
        <g transform={`translate(${b.cx} ${b.cy}) scale(${R * 1.25})`} fill="none" stroke="#fff" strokeOpacity={0.8} strokeWidth={0.03} strokeLinecap="round" strokeLinejoin="round">
          {CRACKS.map((c, i) => <path key={i} d={`M${c[0]},${c[1]}L${c[2]},${c[3]}L${c[4]},${c[5]}L${c[6]},${c[7]}`} />)}
        </g>
        <g transform={`translate(${b.cx} ${b.cy}) scale(${R * 0.5})`} stroke="#fff" strokeWidth={0.1} strokeLinecap="round" fill="none" opacity={0.8}>
          {[0, 60, 120].map((a) => <path key={a} d={`M0,-1L0,1 M-0.28,-0.72L0,-0.5L0.28,-0.72 M-0.28,0.72L0,0.5L0.28,0.72`} transform={`rotate(${a})`} />)}
        </g>
      </g>
      <path d={roundPoly(b.poly, 0.9)} fill="none" stroke="#cdf3ff" strokeWidth={0.22} strokeOpacity={0.9} />
    </g>
  );
}

/** What the game screen can do with the plates: tap, highlight, mark. */
export interface PlateCtl {
  onTap: (id: string) => void;
  selectable: (id: string) => boolean;
  dim: (id: string) => boolean;
  threat: (id: string) => boolean;
  wait: (id: string) => { id: number | string; ms: number; of?: number; delay: number } | null;
}
interface PlateHandlers { down: (id: string) => void; up: (id: string, e: React.PointerEvent) => void; cancel: () => void }

/** Name plate outside the border, along the edge next to the player's base: the name, and one pip per card held. */
function BaseTag({ t, q, max, ctl, h: hd }: { t: Geo['tags'][number]; q: PublicState['players'][number]; max: number; ctl?: PlateCtl; h: PlateHandlers }) {
  const col = COLORS[q.colorShape], n = q.handCount, name = q.name;
  const { w, h } = t, fs = h * 0.5;
  const mark = q.left ? 'leave' : !q.connected ? 'wifioff' : q.afk ? 'zzz' : null;
  const out = !!mark;
  // never cut a name off abruptly: fit it to the plate and end with an ellipsis
  const room = Math.max(3, Math.floor((w - h * (mark ? 1.5 : 0.7)) / (fs * 0.62)));
  const chars = [...name];
  const nm = chars.length > room ? chars.slice(0, room - 1).join('').trimEnd() + '…' : name;
  const slots = Math.max(max, n, 1), pw = h * 0.22, gap = h * 0.1;
  const row = slots * pw + (slots - 1) * gap;
  // card count changes: a gained pip pops in, a lost pip fades out (only the pips move)
  const prev = useRef(n);
  const [anim, setAnim] = useState<{ k: number; kind: 'in' | 'out'; i: number } | null>(null);
  useEffect(() => {
    if (n !== prev.current) setAnim({ k: Date.now(), kind: n > prev.current ? 'in' : 'out', i: n > prev.current ? n - 1 : n });
    prev.current = n;
  }, [n]);
  const sel = !!ctl?.selectable(q.id), threat = !!ctl?.threat(q.id), dim = out || !!ctl?.dim(q.id);
  const wait = ctl?.wait(q.id) ?? null;
  return (
    <g transform={`translate(${t.x} ${t.y}) rotate(${t.rot})`} data-anchor={ctl ? `avatar:${q.id}` : undefined} opacity={dim ? 0.45 : 1}
      style={ctl ? { cursor: 'pointer' } : undefined}
      onPointerDown={ctl ? () => hd.down(q.id) : undefined} onPointerUp={ctl ? (e) => hd.up(q.id, e) : undefined}
      onPointerLeave={ctl ? hd.cancel : undefined} onPointerCancel={ctl ? hd.cancel : undefined}
      pointerEvents={ctl ? 'all' : 'none'}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h * 0.3} fill="#0b0d28" fillOpacity={0.92}
        stroke={threat ? '#ff4d5e' : sel ? '#ffd23f' : col} strokeWidth={threat || sel ? 0.16 : 0.06} />
      <text x={0} y={h * 0.06} fontSize={fs} fontWeight={900} fill={col} textAnchor="middle" fontFamily="inherit">{nm}</text>
      {Array.from({ length: slots }, (_, i) => {
        const cls = anim && ((anim.kind === 'in' && i === anim.i && i < n) ? 'pip-in' : (anim.kind === 'out' && i === anim.i && i >= n) ? 'pip-out' : '') || '';
        return <rect key={`${i}-${cls ? anim!.k : 0}`} className={cls} x={-row / 2 + i * (pw + gap)} y={h * 0.25} width={pw} height={h * 0.12} rx={0.04} fill="#fff" fillOpacity={i < n ? 0.95 : 0.15} />;
      })}
      {mark && <g transform={`translate(${w / 2 - h * 0.62} ${-h * 0.34}) scale(${(h * 0.5) / 24})`}><Icon name={mark} size={24} color="#ffc93c" /></g>}
      {wait && <PlateWait key={wait.id} t={wait} x={-w / 2 + h * 0.35} y={h / 2 - h * 0.1} width={w - h * 0.7} height={h * 0.05} />}
    </g>
  );
}

/** the line under a plate whose player the game is waiting for; timing frozen per timer so a fresh snapshot never makes it jump */
function PlateWait({ t, x, y, width, height }: { t: { id: number | string; ms: number; of?: number; delay: number }; x: number; y: number; width: number; height: number }) {
  const f = useDrain(t.id, t.ms, t.of, t.delay);
  return <rect className="plate-wait" x={x} y={y} width={width} height={height} rx={0.03} fill="#ffd23f" style={{ ['--d' as any]: `${f.d}ms`, ['--delay' as any]: `${f.delay}ms` }} />;
}

/** Turn order: one small arrow on the border of the centre circle, clockwise (seat order) or the other way (after a Switch).
 *  On a change it switches to the new direction at once, then makes one turn in that direction. */
const DIR_R = 0.78, DIR_CW = -45, DIR_CCW = -135;
const DIR_SHAPE = (() => {
  const f = (n: number) => n.toFixed(3);
  const at = (deg: number) => [DIR_R * Math.cos((deg * Math.PI) / 180), DIR_R * Math.sin((deg * Math.PI) / 180)];
  const [x0, y0] = at(DIR_CCW), [x1, y1] = at(DIR_CW);
  const a = (DIR_CW * Math.PI) / 180, px = DIR_R * Math.cos(a), py = DIR_R * Math.sin(a);
  const tx = -Math.sin(a), ty = Math.cos(a), nx = Math.cos(a), ny = Math.sin(a); // clockwise on screen = increasing angle (y points down)
  return {
    arc: `M${f(x0)},${f(y0)}A${DIR_R},${DIR_R} 0 0 1 ${f(x1)},${f(y1)}`,
    head: `M${f(px + tx * 0.22)},${f(py + ty * 0.22)}L${f(px + nx * 0.13)},${f(py + ny * 0.13)}L${f(px - nx * 0.13)},${f(py - ny * 0.13)}Z`,
  };
})();
function TurnDir({ dir }: { dir: 1 | -1 }) {
  const prev = useRef(dir);
  const [turn, setTurn] = useState(0);
  useEffect(() => { if (prev.current !== dir) { prev.current = dir; setTurn((t) => t + 1); } }, [dir]);
  return (
    <g pointerEvents="none" style={{ transform: dir === 1 ? 'scaleX(1)' : 'scaleX(-1)' }}>
      <g key={turn} className={turn ? 'dir-turn' : undefined}>
        <path d={DIR_SHAPE.arc} fill="none" stroke="#0b0d28" strokeWidth={0.2} strokeLinecap="round" />
        <path d={DIR_SHAPE.head} fill="#0b0d28" stroke="#0b0d28" strokeWidth={0.08} strokeLinejoin="round" />
        <path d={DIR_SHAPE.arc} fill="none" stroke="#ffd23f" strokeWidth={0.09} strokeLinecap="round" />
        <path d={DIR_SHAPE.head} fill="#ffd23f" />
      </g>
    </g>
  );
}

interface SeatInfo { wedge: number; shape: number }

/** static layer: never re-renders while pawns hop */
const Tiles = memo(function Tiles({ geo, seats }: { geo: Geo; seats: SeatInfo[] }) {
  const byWedge = new Map(seats.map((s) => [s.wedge, s.shape]));
  const wedges = Array.from({ length: geo.A }, (_, w) => w);
  return (
    <g>
      <defs>
        <radialGradient id="bd-felt" cx="50%" cy="45%" r="75%">
          <stop offset="0" stopColor="#262b5c" /><stop offset="1" stopColor="#14173a" />
        </radialGradient>
        <linearGradient id="bd-arm" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a4296" /><stop offset="1" stopColor="#2a3176" />
        </linearGradient>
        {wedges.map((w) => {
          const sh = byWedge.get(w);
          const col = sh === undefined ? '#58608f' : COLORS[sh];
          return (
            <radialGradient key={`g${w}`} id={`bd-base${w}`} cx="45%" cy="40%" r="70%">
              <stop offset="0" stopColor={col} stopOpacity={0.55} /><stop offset="1" stopColor={col} stopOpacity={0.14} />
            </radialGradient>
          );
        })}
      </defs>
      <polygon points={geo.outer} fill="url(#bd-felt)" stroke="#4d56b8" strokeWidth={0.4} strokeLinejoin="round" />
      <polygon points={geo.outer} fill="none" stroke="#0b0d28" strokeWidth={0.16} strokeLinejoin="round" transform="scale(.975)" opacity={0.7} />
      <polygon points={geo.outer} fill="none" stroke="#fff" strokeWidth={0.1} strokeLinejoin="round" transform="scale(.995)" opacity={0.18} />
      <polygon points={geo.center} fill="#222863" stroke="#0b0d28" strokeWidth={0.2} strokeLinejoin="round" />
      {wedges.map((w) => {
        const sh = byWedge.get(w);
        return <polygon key={`ct${w}`} points={geo.centerTris[w]} fill={sh === undefined ? '#3a3f73' : COLORS[sh]} opacity={sh === undefined ? 0.35 : 0.6} stroke="#0b0d28" strokeOpacity={0.6} strokeWidth={0.1} strokeLinejoin="round" />;
      })}
      <circle r={0.78} fill="#fff8e8" stroke="#0b0d28" strokeWidth={0.14} />
      <path d={STAR} fill="var(--star)" stroke="#b8791a" strokeWidth={0.05} transform="scale(1.7)" />
      {wedges.map((w) => {
        const sh = byWedge.get(w);
        const b = geo.bases[w];
        const col = sh === undefined ? '#58608f' : COLORS[sh];
        return (
          <g key={`base${w}`} opacity={sh === undefined ? 0.4 : 1}>
            <path d={roundPoly(b.poly, 0.9)} fill={col} fillOpacity={sh === undefined ? 0.05 : 0.13} stroke={col} strokeOpacity={0.45} strokeWidth={0.1} />
            {sh !== undefined && b.slots.map((s, i) => (
              <g key={i}>
                <circle cx={s.x} cy={s.y} r={0.62} fill="#0b0d28" fillOpacity={0.55} />
                <circle cx={s.x} cy={s.y} r={0.54} fill="#0b0d28" fillOpacity={0.5} stroke={col} strokeOpacity={0.7} strokeWidth={0.09} />
              </g>
            ))}
          </g>
        );
      })}
      {geo.tiles.map((t, i) => {
        return (
          <g key={i} transform={`translate(${t.x.toFixed(3)} ${t.y.toFixed(3)}) rotate(${t.rot.toFixed(2)})`}>
            <rect x={-0.47} y={-0.47} width={0.94} height={0.94} rx={0.17} fill={isCardTile(i) && !t.safe && !t.start ? '#cfcce0' : '#f6efdf'} />
            <rect x={-0.38} y={-0.4} width={0.76} height={0.22} rx={0.1} fill="#fff" opacity={0.7} />
            {(t.safe || t.start) && <path d={STAR} fill="none" stroke="#5b3aa8" strokeWidth={0.055} strokeLinejoin="round" transform={`rotate(${(-t.rot).toFixed(2)}) scale(1.15)`} />}
            {isCardTile(i) && !t.safe && !t.start && (
              <g transform={`rotate(${(-t.rot - 12).toFixed(2)})`}>
                <rect x={-0.15} y={-0.23} width={0.3} height={0.46} rx={0.06} fill="#fff" stroke="#5b3aa8" strokeWidth={0.05} />
                <path d="M-0.04,0.06L0,-0.1L0.04,0.06Z M-0.07,0.1h0.14" fill="#5b3aa8" stroke="#5b3aa8" strokeWidth={0.04} strokeLinejoin="round" />
              </g>
            )}
          </g>
        );
      })}
      {wedges.map((w) => {
        const sh = byWedge.get(w);
        return geo.lanes[w].map((p, k) => (
          <g key={`l${w}.${k}`} transform={`rotate(${geo.lanesRot[w]} ${p.x} ${p.y})`}>
            <rect x={p.x - 0.47} y={p.y - 0.47} width={0.94} height={0.94} rx={0.17} fill={sh === undefined ? '#3a4072' : DARK[sh]} opacity={sh === undefined ? 0.4 : 1} />
            <rect x={p.x - 0.47} y={p.y - 0.47} width={0.94} height={0.94} rx={0.17} fill={sh === undefined ? '#4a507f' : COLORS[sh]} fillOpacity={sh === undefined ? 0.3 : 0.32 + k * 0.06} />
          </g>
        ));
      })}
      {geo.tiles.map((t, i) => <circle key={`a${i}`} data-anchor={`tile:${i}`} cx={t.x} cy={t.y} r={0.02} fill="none" />)}
    </g>
  );
});

export interface Choice { ids: string[] }
export interface BoardProps {
  pub: PublicState;
  shown: Shown;
  viewerId: string;
  /** pawn choices (each = equivalent pawns) the player may tap right now */
  choices?: string[][];
  /** tile choices (Mine) */
  tiles?: number[];
  selected?: string[];
  selectedTile?: number | null;
  mineTile?: number | null;
  onPickChoice?: (idx: number) => void;
  onAmbiguous?: (idxs: number[]) => void;
  onPickTile?: (tile: number) => void;
  onTapEmpty?: () => void;
  /** the active player's turn timer, drawn as a draining line around their base */
  turnTimer?: { id: number | string; ms: number; of?: number; delay: number; hold?: number; wait?: boolean } | null;
  /** avatar (or anything) rendered just outside each player's base */
  renderSeat?: (playerId: string, top: boolean) => React.ReactNode;
  /** name plates: tappable, with press-and-hold to highlight a player's pawns (omit for a plain board, e.g. the rules demo) */
  plates?: PlateCtl;
}

interface Item { star?: boolean; id: string; ownerId: string; shape: number; x: number; y: number; s: number; k: number; shield: number; ms: number; hop: number; fly: boolean }

const OFFS: Record<number, [number, number][]> = {
  2: [[-0.2, -0.08], [0.2, 0.08]],
  3: [[0, -0.24], [-0.24, 0.17], [0.24, 0.17]],
  4: [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]],
};

/** Draining line around the active base. The CSS delay is frozen per timer id: a changing delay re-times a running animation and makes it jump. */
function BaseTimer({ d, t }: { d: string; t: { id: number | string; ms: number; of?: number; delay: number; hold?: number; wait?: boolean } }) {
  // start offset (delay minus time already spent) is frozen per timer id: every snapshot re-sends a smaller `ms`, and re-timing a running animation makes it jump
  // If the new timer is only shown after its start (the director was still playing animations), do not start the line partly drained:
  // start it full and run it a little faster so it still ends exactly when the server's does.
  // a line that was already draining and is only paused by `wait` (tab hidden, animations replaying) must pick up where the clock really is, never restart full
  const drained = useRef<number | string | null>(null);
  const timing = useMemo(() => {
    const of = t.of ?? t.ms, late = Math.max(0, -t.delay);
    if (drained.current === t.id) {
      const remaining = Math.max(0, t.delay + t.ms);
      return { delay: Math.min(0, remaining - of), dur: Math.max(1, of) };
    }
    const used = of - t.ms > 400 ? of - t.ms : 0; // a card-resumed clock really is partly used; a few hundred ms is only the snapshot's age, so a new turn always starts full
    return { delay: Math.max(0, t.delay) - used, dur: Math.max(1, of - late) };
  }, [t.id, !!t.wait]); // eslint-disable-line react-hooks/exhaustive-deps
  // the line stays full while the roll / move animations are still playing, then drains (the compression above catches it up)
  if (t.wait) return <path d={d} pathLength={100} fill="none" stroke="var(--accent)" strokeWidth={0.34} strokeLinecap="round" strokeDasharray="100 300" />;
  if (t.hold !== undefined) return <path d={d} pathLength={100} fill="none" stroke="var(--accent)" strokeWidth={0.34} strokeLinecap="round" strokeDasharray={`${Math.max(0, t.hold * 100)} 300`} opacity={t.hold > 0.004 ? 1 : 0} />;
  drained.current = t.id;
  return (
    <path key={t.id} className="base-timer" d={d} pathLength={100} fill="none" stroke="var(--accent)" strokeWidth={0.34} strokeLinecap="round"
      style={{ ['--d' as any]: `${timing.dur}ms`, ['--delay' as any]: `${timing.delay}ms` }} />
  );
}

/** polygon with rounded corners as an SVG path */
function roundPoly(pts: XY[], rad: number): string {
  const n = pts.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const l1 = Math.hypot(p1.x - p0.x, p1.y - p0.y), l2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const r1 = Math.min(rad, l1 / 2.2), r2 = Math.min(rad, l2 / 2.2);
    const a = { x: p1.x + ((p0.x - p1.x) / l1) * r1, y: p1.y + ((p0.y - p1.y) / l1) * r1 };
    const b = { x: p1.x + ((p2.x - p1.x) / l2) * r2, y: p1.y + ((p2.y - p1.y) / l2) * r2 };
    d += `${i ? 'L' : 'M'}${a.x.toFixed(3)},${a.y.toFixed(3)}Q${p1.x.toFixed(3)},${p1.y.toFixed(3)} ${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  }
  return d + 'Z';
}
/** Outline for the turn timer: counter-clockwise from the middle of the top-most edge, so the line drains clockwise from the top
 *  and every screen starts in the same place (the board is rotated per viewer, so the polygon's own vertex order is not stable). */
function timerPoly(pts: XY[], rad: number): string {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a.x * b.y - b.x * a.y; }
  const ccw = area > 0 ? pts.slice().reverse() : pts.slice(); // y is down: positive sum = clockwise on screen
  let best = 0, by = Infinity, bx = 0;
  const cx = ccw.reduce((t, q) => t + q.x, 0) / n;
  for (let i = 0; i < n; i++) {
    const a = ccw[i], b = ccw[(i + 1) % n], my = (a.y + b.y) / 2, mx = (a.x + b.x) / 2;
    if (my < by - 0.05 || (Math.abs(my - by) <= 0.05 && Math.abs(mx - cx) < Math.abs(bx - cx))) { best = i; by = my; bx = mx; }
  }
  const q = ccw.map((_, i) => ccw[(best + 1 + i) % n]); // last edge of q is the chosen edge
  const mid = { x: (q[n - 1].x + q[0].x) / 2, y: (q[n - 1].y + q[0].y) / 2 };
  let d = `M${mid.x.toFixed(3)},${mid.y.toFixed(3)}`;
  for (let i = 0; i < n; i++) {
    const p0 = q[(i + n - 1) % n], p1 = q[i], p2 = q[(i + 1) % n];
    const l1 = Math.hypot(p1.x - p0.x, p1.y - p0.y), l2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const r1 = Math.min(rad, l1 / 2.2), r2 = Math.min(rad, l2 / 2.2);
    const a = { x: p1.x + ((p0.x - p1.x) / l1) * r1, y: p1.y + ((p0.y - p1.y) / l1) * r1 };
    const b = { x: p1.x + ((p2.x - p1.x) / l2) * r2, y: p1.y + ((p2.y - p1.y) / l2) * r2 };
    d += `L${a.x.toFixed(3)},${a.y.toFixed(3)}Q${p1.x.toFixed(3)},${p1.y.toFixed(3)} ${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  }
  return d + 'Z';
}
/** shrink a polygon toward a point by a fixed distance (good enough for these convex shapes) */
function insetPoly(pts: XY[], cx: number, cy: number, by: number): XY[] {
  return pts.map((p) => { const l = Math.hypot(p.x - cx, p.y - cy) || 1; const k = Math.max(0.2, (l - by * 1.6) / l); return { x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k }; });
}
const SEAT_PUSH = 1.9; // units beyond the base rim, pointing away from the centre
const SEAT_R = 1.6; // keep seat avatars inside the board by this much (units)

export function Board(p: BoardProps) {
  const { pub, shown, viewerId } = p;
  const wrapRef = useRef<HTMLDivElement>(null);
  const me = pub.players.find((q) => q.id === viewerId);
  const viewerWedge = me?.wedge ?? pub.players[0]?.wedge ?? 0;
  const geo = useMemo(() => {
    const g = buildGeo(pub.arms, viewerWedge);
    if (!p.renderSeat) return g;
    const pad = 2.6; // room above/below for seat avatars; width stays the board's full width
    return { ...g, vb: { ...g.vb, y: g.vb.y - pad, h: g.vb.h + pad * 2 } };
  }, [pub.arms, viewerWedge, !!p.renderSeat]);
  const seats = useMemo<SeatInfo[]>(() => pub.players.map((q) => ({ wedge: q.wedge, shape: q.colorShape })), [pub.players.map((q) => q.wedge + ':' + q.colorShape).join()]);
  const byId = useMemo(() => new Map(pub.players.map((q) => [q.id, q])), [pub.players]);

  // ── layout of all pawns ──
  const items: Item[] = [];
  const groups = new Map<string, Item[]>();
  // Fog: other players' pawns out on the board can't be seen (a capture pick still shows the pawns you can send home)
  const fog = pub.activeEvent?.id === 'fog';
  const pickable = new Set(pub.capture?.options ?? []);
  for (const pw of pub.pawns) {
    if (pw.gone) continue;
    if (fog && pw.ownerId !== viewerId && pw.progress >= 1 && pw.progress < geo.T + 5 && !pickable.has(pw.id)) continue;
    const owner = byId.get(pw.ownerId)!;
    const sp = shown.pawns[pw.id] ?? { progress: pw.progress, ms: 0, hop: 0, shield: pw.shield, fly: false };
    const k = Number(pw.id.split(':')[1] ?? 0);
    const pos = pawnXY(geo, owner.wedge, sp.progress, k, 13 * owner.wedge);
    const it: Item = { id: pw.id, ownerId: pw.ownerId, shape: owner.colorShape, x: pos.x, y: pos.y, s: sp.progress >= geo.T + 5 ? 0.62 : 1, k, shield: sp.shield, ms: sp.ms, hop: sp.hop, fly: sp.fly };
    items.push(it);
    const key = tileKeyFor(geo, owner.wedge, sp.progress, 13 * owner.wedge);
    it.star = key[0] === 't' && !!geo.tiles[Number(key.slice(1))]?.safe;
    if (!key.startsWith('b') && !key.startsWith('f')) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(it);
    }
  }
  for (const [key, g] of groups) {
    if (g.length < 2) continue;
    g.sort((a, b) => (a.ownerId + a.id < b.ownerId + b.id ? -1 : 1));
    const offs = OFFS[Math.min(4, g.length)];
    g.forEach((it, i) => {
      const o = offs[i % offs.length];
      it.x += o[0]; it.y += o[1];
      it.s = g.length === 2 ? 0.8 : 0.7;
    });
  }

  const selectableIds = new Set((p.choices ?? []).flat());
  const choosing = selectableIds.size > 0 || (p.tiles?.length ?? 0) > 0;
  items.sort((a, b) => Number(selectableIds.has(a.id)) - Number(selectableIds.has(b.id)));
  const selSet = new Set(p.selected ?? []);

  // ── tap resolution (forgiving: nearest within 28px; 2+ distinct choices => picker) ──
  const onPointerUp = (ev: React.PointerEvent) => {
    const el = wrapRef.current;
    if (!el || (!p.choices?.length && !p.tiles?.length)) { p.onTapEmpty?.(); return; }
    const svg = el.querySelector('svg')!;
    const r = svg.getBoundingClientRect();
    const sc = Math.min(r.width / geo.vb.w, r.height / geo.vb.h);
    const ox = r.left + (r.width - geo.vb.w * sc) / 2 - geo.vb.x * sc;
    const oy = r.top + (r.height - geo.vb.h * sc) / 2 - geo.vb.y * sc;
    const cx = ev.clientX, cy = ev.clientY;
    const dist = (q: XY) => Math.hypot(ox + q.x * sc - cx, oy + q.y * sc - cy);
    if (p.choices?.length) {
      // nearest pawn of each choice within reach; the picker only opens when pawns share one tile, otherwise the closest one wins
      const near: { idx: number; d: number; at: XY }[] = [];
      p.choices.forEach((ids, idx) => {
        let d = 1e9, at: XY = { x: 0, y: 0 };
        for (const id of ids) { const it = items.find((i) => i.id === id); if (it) { const dd = dist(it); if (dd < d) { d = dd; at = it; } } }
        if (d <= 28) near.push({ idx, d, at });
      });
      if (near.length) {
        near.sort((a, b) => a.d - b.d);
        const same = near.filter((n) => Math.hypot(n.at.x - near[0].at.x, n.at.y - near[0].at.y) <= 0.75);
        if (same.length > 1) { p.onAmbiguous?.(same.map((n) => n.idx)); return; }
        p.onPickChoice?.(near[0].idx);
        return;
      }
    }
    if (p.tiles?.length) {
      let best = -1, bd = 28;
      for (const t of p.tiles) { const d = dist(geo.tiles[t]); if (d < bd) { bd = d; best = t; } }
      if (best >= 0) { p.onPickTile?.(best); return; }
    }
    p.onTapEmpty?.();
  };

  const activeOwner = byId.get(pub.activeId);

  // press and hold a plate or a base: that player's pawns that are out on the board get a ring
  const [hl, setHl] = useState<string | null>(null);
  const holdRef = useRef<{ id: string; t: number; fired: boolean } | null>(null);
  const stopHold = () => { const h = holdRef.current; if (h) clearTimeout(h.t); holdRef.current = null; setHl(null); };
  const hd: PlateHandlers = {
    down: (id) => { stopHold(); const h = { id, fired: false, t: window.setTimeout(() => { h.fired = true; setHl(id); }, 250) }; holdRef.current = h; },
    up: (id, e) => {
      const h = holdRef.current;
      if (!h || h.id !== id) return;
      e.stopPropagation();
      const wasHold = h.fired;
      stopHold();
      if (!wasHold) p.plates?.onTap(id);
    },
    cancel: stopHold,
  };

  // ── seat avatars sit on the outer rim of their own base (inside the board, so it keeps the full width) ──
  const vb = geo.vb;
  const seatPos = pub.players.map((q) => {
    const b = geo.bases[q.wedge];
    const dd = b.r + SEAT_PUSH;
    let x = b.cx + Math.cos(b.ang) * dd, y = b.cy + Math.sin(b.ang) * dd;
    x = Math.min(vb.x + vb.w - SEAT_R, Math.max(vb.x + SEAT_R, x));
    y = Math.min(vb.y + vb.h - SEAT_R, Math.max(vb.y + SEAT_R, y));
    return { id: q.id, x, y, side: false };
  });

  return (
    <div className={`board ${choosing ? 'choosing' : ''}`} onPointerUp={onPointerUp}>
     <div ref={wrapRef} className="board-fit" style={{ ['--ratio' as any]: vb.w / vb.h }}>
      <svg viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="board">
        <Tiles geo={geo} seats={seats} />
        {pub.phase !== 'GAME_OVER' && <TurnDir dir={pub.dir} />}
        {pub.players.map((q) => <Frost key={`fr${q.id}`} b={geo.bases[q.wedge]} on={!!shown.frozen[q.id]} />)}
        {pub.players.map((q) => <BaseTag key={`bt${q.id}`} t={geo.tags[q.wedge]} q={q} max={pub.handLimit} ctl={p.plates} h={hd} />)}
        {p.plates && pub.players.map((q) => <path key={`bh${q.id}`} d={roundPoly(geo.bases[q.wedge].poly, 0.9)} fill="transparent" pointerEvents="all" onPointerDown={() => hd.down(q.id)} onPointerUp={(e) => { const h = holdRef.current; if (h && h.fired) e.stopPropagation(); stopHold(); }} onPointerLeave={hd.cancel} onPointerCancel={hd.cancel} />)}
        {pub.players.map((q) => { const b = geo.bases[q.wedge]; return <circle key={`ba${q.id}`} data-anchor={`base:${q.id}`} cx={b.cx} cy={b.cy} r={b.r * 0.7} fill="none" pointerEvents="none" />; })}
        {activeOwner && pub.phase !== 'GAME_OVER' && (() => {
          const b = geo.bases[activeOwner.wedge];
          const d = timerPoly(b.poly, 0.9);
          const t = p.turnTimer;
          return (
            <g pointerEvents="none">
              <path d={d} fill="none" stroke="var(--accent)" strokeWidth={0.3} opacity={t ? 0.28 : 0.95} />
              {t && <BaseTimer d={d} t={t} />}
            </g>
          );
        })()}
        {p.tiles?.map((t) => (
          <g key={`ts${t}`} transform={`translate(${geo.tiles[t].x} ${geo.tiles[t].y})`}>
            <circle className="halo" r={0.46} fill="var(--accent)" fillOpacity={0.18} stroke="var(--accent)" strokeWidth={0.1} />
          </g>
        ))}
        {p.selectedTile != null && (
          <g transform={`translate(${geo.tiles[p.selectedTile].x} ${geo.tiles[p.selectedTile].y})`}>
            <circle r={0.56} fill="none" stroke="#fff" strokeWidth={0.14} />
            <circle r={0.2} fill="#ff4d5e" />
          </g>
        )}
        {p.mineTile != null && p.selectedTile !== p.mineTile && (
          <g transform={`translate(${geo.tiles[p.mineTile].x} ${geo.tiles[p.mineTile].y})`}>
            <circle r={0.3} fill="#0d0f22" stroke="#ff4d5e" strokeWidth={0.08} />
            <path d="M0,-0.46V-0.3M-0.44,0H-0.3M0.44,0H0.3M0,0.46V0.3" stroke="#ff4d5e" strokeWidth={0.08} strokeLinecap="round" />
            <circle r={0.1} fill="#ff4d5e" />
          </g>
        )}
        {items.map((it) => {
          const sel = selectableIds.has(it.id);
          const cls = ['pawn', sel ? 'sel' : '', choosing && !sel ? 'dim' : '', it.fly ? 'fly' : '', selSet.has(it.id) ? 'picked' : ''].join(' ');
          return (
            <g key={it.id} className={cls} data-anchor={`pawn:${it.id}`}
              style={{ transform: `translate(${it.x.toFixed(3)}px, ${it.y.toFixed(3)}px)`, transition: `transform ${it.ms}ms var(--ease-pawn)` }}>
              <g key={it.hop} className={it.hop > 0 && it.ms > 0 && !it.fly ? 'p-in hop' : 'p-in'} style={it.fly ? { animationDuration: `${it.ms}ms` } : undefined}>
                {hl === it.ownerId && (shown.pawns[it.id]?.progress ?? 0) >= 1 && (shown.pawns[it.id]?.progress ?? 0) < geo.T + 5 && <circle r={0.68} fill={COLORS[it.shape]} fillOpacity={0.25} stroke="#fff" strokeWidth={0.14} />}
                {sel && <circle className="halo" r={0.66} fill="var(--accent)" fillOpacity={0.22} stroke="var(--accent)" strokeWidth={0.1} />}
                {selSet.has(it.id) && <circle r={0.7} fill="none" stroke="#fff" strokeWidth={0.12} strokeDasharray="0.3 0.18" />}
                {it.shield > 0 && (
                  <g>
                    <circle r={0.62} fill="#2fd07b" fillOpacity={0.22} stroke="#7dffb6" strokeWidth={0.1} />
                    <circle cx={-0.12} cy={-0.78} r={0.07} fill="#7dffb6" />
                    {it.shield > 1 && <circle cx={0.12} cy={-0.78} r={0.07} fill="#7dffb6" />}
                  </g>
                )}
                <PawnGlyph shape={it.shape} scale={0.82 * it.s} star={it.star} />
              </g>
            </g>
          );
        })}
      </svg>
      {p.renderSeat && seatPos.map((s) => (
        <div key={s.id} className="seat" style={{ left: `${((s.x - vb.x) / vb.w) * 100}%`, top: `${((s.y - vb.y) / vb.h) * 100}%` }}>{p.renderSeat!(s.id, s.y < 0)}</div>
      ))}
     </div>
    </div>
  );
}
