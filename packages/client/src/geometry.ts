import { tileArm } from '@ludo/engine';

/** Pixel-free board geometry in "tile units" (1 tile = 1 unit). Regular A-gon board, one arm per side.
 *  Arm j has its outward direction at angle phi_j (screen coords, y down, clockwise = increasing angle).
 *  The board is rotated so that the viewer's own arm always points down. */

export interface XY { x: number; y: number }
export interface TileGeo extends XY { rot: number; safe: boolean; start: boolean; arm: number }
export interface Geo {
  A: number;
  T: number;
  ap: number;           // center polygon apothem
  Ap: number;           // outer polygon apothem
  vb: { x: number; y: number; w: number; h: number };
  phi: number[];
  tiles: TileGeo[];
  lanes: XY[][];        // [wedge][0..4]  (progress T..T+4)
  lanesRot: number[];
  finish: XY[][];       // [wedge][pawn k]
  /** name plate per base: sits OUTSIDE the board border, parallel to the edge next to the base */
  tags: { x: number; y: number; rot: number; w: number; h: number }[];
  bases: { cx: number; cy: number; r: number; slots: XY[]; ang: number; poly: XY[] }[]; // [wedge]
  outer: string;
  center: string;
  centerTris: string[]; // [wedge] colored finish triangle
  rb: number;
}

const cache = new Map<string, Geo>();

export function buildGeo(A: number, viewerWedge: number): Geo {
  const key = `${A}:${viewerWedge}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const T = 13 * A;
  const step = (Math.PI * 2) / A;
  const ap = 3 / (2 * Math.tan(Math.PI / A));
  const Ap = ap + 6.45;
  const phi = Array.from({ length: A }, (_, j) => Math.PI / 2 + (j - viewerWedge) * step);

  const place = (j: number, u: number, v: number): XY => {
    const d = ap + u - 0.5;
    const c = Math.cos(phi[j]), s = Math.sin(phi[j]);
    return { x: d * c - v * s, y: d * s + v * c };
  };
  const tiles: TileGeo[] = [];
  for (let g = 0; g < T; g++) {
    const { arm, q } = tileArm(g, A);
    let u: number, v: number;
    if (q <= 5) { v = -1; u = q + 1; } else if (q === 6) { v = 0; u = 6; } else { v = 1; u = 13 - q; }
    const p = place(arm, u, v);
    tiles.push({ ...p, rot: (phi[arm] * 180) / Math.PI, safe: g % 13 === 0 || g % 13 === 8, start: g % 13 === 0, arm });
  }
  const lanes: XY[][] = [];
  const lanesRot: number[] = [];
  const finish: XY[][] = [];
  for (let w = 0; w < A; w++) {
    lanes.push(Array.from({ length: 5 }, (_, k) => place(w, 5 - k, 0)));
    lanesRot.push((phi[w] * 180) / Math.PI);
    const c = Math.cos(phi[w]), s = Math.sin(phi[w]);
    const rad = ap * 0.52;
    finish.push(Array.from({ length: 4 }, (_, k) => {
      const lat = (k - 1.5) * 0.46;
      return { x: rad * c - lat * s, y: rad * s + lat * c };
    }));
  }
  // base size: largest disc that fits between neighbouring corridors and inside the polygon
  let rb = 1.2;
  for (let r = 3.0; r >= 1.2; r -= 0.05) {
    const Rb = (1.5 + r + 0.25) / Math.sin(Math.PI / A);
    if (Rb * Math.cos(Math.PI / A) + r <= Ap - 0.1) { rb = r; break; }
  }
  const Rb = (1.5 + rb + 0.25) / Math.sin(Math.PI / A);
  // each home fills the whole wedge between its two neighbouring arms, out to the board edge
  const Vo = (Ap - 0.35) / Math.cos(Math.PI / A);
  const clip = (poly: XY[], keep: (p: XY) => number): XY[] => {
    const out: XY[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = keep(a), db = keep(b);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    }
    return out;
  };
  const GAP = 1.5 + 0.2;
  const bases = Array.from({ length: A }, (_, w) => {
    const ang = phi[w] + Math.PI / A;
    let poly: XY[] = Array.from({ length: A }, (_, j) => ({ x: Vo * Math.cos(phi[j] + Math.PI / A), y: Vo * Math.sin(phi[j] + Math.PI / A) }));
    const w2 = (w + 1) % A;
    poly = clip(poly, (p) => -Math.sin(phi[w]) * p.x + Math.cos(phi[w]) * p.y - GAP);
    poly = clip(poly, (p) => -(-Math.sin(phi[w2]) * p.x + Math.cos(phi[w2]) * p.y) - GAP);
    let ar = 0, cx = 0, cy = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], cr = a.x * b.y - b.x * a.y;
      ar += cr; cx += (a.x + b.x) * cr; cy += (a.y + b.y) * cr;
    }
    cx /= 3 * ar; cy /= 3 * ar;
    let r = 1e9;
    // nest: the biggest disc that fits in the wedge, centred on its bisector; sockets sit in a 2 x 2 on it
    const rx = Math.cos(ang), ry = Math.sin(ang), tx = -ry, ty = rx;
    const ss = poly.map((p) => p.x * rx + p.y * ry);
    const smin = Math.min(...ss), smax = Math.max(...ss);
    const edgeDist = (x: number, y: number) => {
      let m = 1e9;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], L2 = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const sd = ((b.x - a.x) * (a.y - y) - (a.x - x) * (b.y - a.y)) / L2;
        const sdc = ((b.x - a.x) * (a.y - cy) - (a.x - cx) * (b.y - a.y)) / L2;
        m = Math.min(m, sdc >= 0 ? sd : -sd); // negative = outside the wedge
      }
      return m;
    };
    let bs = smin, bd = -1;
    for (let q = smin; q <= smax; q += 0.05) { const d = edgeDist(q * rx, q * ry); if (d > bd) { bd = d; bs = q; } }
    // sockets form a diamond: two along the bisector (towards the point), two across it
    const diamond = (sc: number, D: number, W: number): XY[] => {
      const c = { x: sc * rx, y: sc * ry };
      return [[-D, 0], [D, 0], [0, -W], [0, W]].map(([u, v]) => ({ x: c.x + u * rx + v * tx, y: c.y + u * ry + v * ty }));
    };
    // sockets: two side by side at the outer end, one in the middle, one at the inner point (all clear of the border)
    const MARGIN = 0.7, OUT_MARGIN = 0.82; // the outer pair gets a touch more room
    const hwAt = (q: number, m = MARGIN) => {
      if (edgeDist(q * rx, q * ry) < m) return -1;
      let l = 0;
      while (l < 6 && edgeDist(q * rx + (l + 0.05) * tx, q * ry + (l + 0.05) * ty) >= m) l += 0.05;
      return l;
    };
    let si = smax;
    for (let q = smin; q <= smax; q += 0.05) if (hwAt(q) >= 0) { si = q; break; }
    // outer pair: as far apart as the wedge lets them be, while leaving room for the other two pawns
    let so = si + 1.4, lat = 0.75;
    for (const want of [1.7, 1.45, 1.2, 1.0, 0.85, 0.75]) {
      let q2 = -1;
      for (let q = smin; q <= smax; q += 0.05) if (hwAt(q, OUT_MARGIN) >= want) q2 = q;
      if (q2 >= si + 2.6 || want === 0.75) { so = Math.max(q2, si + 1.4); lat = Math.max(0.75, Math.min(want, hwAt(so, OUT_MARGIN))); break; }
    }
    const Ls = so - si;
    const sc = si + (Ls * Ls + lat * lat) / (2 * Ls); // equally far from the inner pawn and from each outer pawn
    const P = (q: number, l: number): XY => ({ x: q * rx + l * tx, y: q * ry + l * ty });
    let slots: XY[] = [P(so, -lat), P(so, lat), P(sc, 0), P(si, 0)];
    if (A === 4) {
      // 2-4 players: the home is a square corner, so the pawns sit in the classic 2 x 2 grid
      const mid = (Math.min(...ss) + Math.max(...ss)) / 2, d = 1.7;
      slots = [P(mid - d, 0), P(mid, -d), P(mid, d), P(mid + d, 0)];
    }
    const nx = sc * rx, ny = sc * ry, R = Math.max(1.1, bd - 0.2);
    cx = nx; cy = ny; r = R;
    return { cx, cy, r, slots, ang, poly };
  });
  const V = Ap / Math.cos(Math.PI / A);
  const verts = Array.from({ length: A }, (_, j) => ({ x: V * Math.cos(phi[j] + Math.PI / A), y: V * Math.sin(phi[j] + Math.PI / A) }));
  const outer = verts.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');
  const Vc = ap / Math.cos(Math.PI / A);
  const cverts = Array.from({ length: A }, (_, j) => ({ x: Vc * Math.cos(phi[j] + Math.PI / A), y: Vc * Math.sin(phi[j] + Math.PI / A) }));
  const center = cverts.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');
  const centerTris = Array.from({ length: A }, (_, w) => {
    const a = cverts[(w + A - 1) % A], b = cverts[w];
    return `0,0 ${a.x.toFixed(3)},${a.y.toFixed(3)} ${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  });
  const xs = verts.map((p) => p.x), ys = verts.map((p) => p.y);
  const pad = 0.28;
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  // name plates: outside the border, along the edge next to each base. Of the two edges at a corner, take the one that needs less extra room.
  const TW = A >= 5 ? 3.6 : 4.8, TH = A >= 5 ? 1.0 : 1.2, OFF = 0.55 + TH / 2;
  const area = (b: number[]) => (b[1] - b[0]) * (b[3] - b[2]);
  const bx0 = x0, bx1 = x1; // the board's own width: plates slide along their edge to stay inside it, so the board's left and right corners stay at the screen edge
  const tags = Array.from({ length: A }, (_, w) => {
    let best: { x: number; y: number; rot: number; w: number; h: number; box: number[]; cost: number } | null = null;
    for (const j of [w, (w + 1) % A]) {
      const mid = { x: Ap * Math.cos(phi[j]), y: Ap * Math.sin(phi[j]) };
      const v = verts[w];
      const nx = Math.cos(phi[j]), ny = Math.sin(phi[j]);
      const el = Math.hypot(mid.x - v.x, mid.y - v.y) || 1;
      let rot = ((phi[j] + Math.PI / 2) * 180) / Math.PI;
      rot = ((rot % 360) + 360) % 360;
      if (rot > 90 && rot <= 270) rot -= 180; else if (rot > 270) rot -= 360;
      const c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180);
      const hx = Math.abs(c) * TW / 2 + Math.abs(s) * TH / 2, hy = Math.abs(s) * TW / 2 + Math.abs(c) * TH / 2;
      const place = (k: number) => {
        const x = v.x + (mid.x - v.x) * k + nx * OFF, y = v.y + (mid.y - v.y) * k + ny * OFF;
        return { x, y, box: [x - hx - 0.15, x + hx + 0.15, y - hy - 0.15, y + hy + 0.15] };
      };
      // start with the plate's end at the board corner, then slide it along the edge (away from the corner, up or down the border) until it no longer sticks out past the board's left or right side
      const k0 = (TW / 2 + 0.2) / el, kMax = Math.max(k0, 1 - (TW / 2 + 0.2) / el);
      let k = k0, at = place(k);
      while ((at.box[0] < bx0 || at.box[1] > bx1) && k < kMax) { k = Math.min(kMax, k + 0.01); at = place(k); }
      const u = [Math.min(x0, at.box[0]), Math.max(x1, at.box[1]), Math.min(y0, at.box[2]), Math.max(y1, at.box[3])];
      const cost = area(u) + Math.abs(rot) * 0.01;
      if (!best || cost < best.cost) best = { x: at.x, y: at.y, rot, w: TW, h: TH, box: at.box, cost };
    }
    return best!;
  });
  for (const t of tags) { x0 = Math.min(x0, t.box[0]); x1 = Math.max(x1, t.box[1]); y0 = Math.min(y0, t.box[2]); y1 = Math.max(y1, t.box[3]); }
  const geo: Geo = { A, T, ap, Ap, vb: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, tags: tags.map(({ x, y, rot, w, h }) => ({ x, y, rot, w, h })), phi, tiles, lanes, lanesRot, finish, bases, outer, center, centerTris, rb };
  cache.set(key, geo);
  return geo;
}

/** world position of a pawn for a given (display) progress */
export function pawnXY(geo: Geo, wedge: number, progress: number, k: number, start: number): XY {
  const T = geo.T;
  if (progress <= 0) return geo.bases[wedge].slots[k % 4];
  if (progress < T) return geo.tiles[(start + progress - 1) % T];
  if (progress < T + 5) return geo.lanes[wedge][progress - T];
  return geo.finish[wedge][k % 4];
}

export const tileKeyFor = (geo: Geo, wedge: number, progress: number, start: number): string => {
  if (progress <= 0) return `b${wedge}`;
  if (progress < geo.T) return `t${(start + progress - 1) % geo.T}`;
  if (progress < geo.T + 5) return `l${wedge}.${progress - geo.T}`;
  return `f${wedge}`;
};
