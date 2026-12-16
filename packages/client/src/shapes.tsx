import type { CSSProperties } from 'react';

export const COLORS = ['#ff4d5e', '#3d8bff', '#2fd07b', '#ffc93c', '#a66bff', '#ff8a3d', '#ff6fb5', '#1ed5c9'];
export const SHAPE_NAMES = ['circle', 'square', 'triangle', 'star', 'diamond', 'hexagon', 'heart', 'cross'];

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}
export const DARK = COLORS.map((c) => shade(c, 0.5));
export const MID = COLORS.map((c) => shade(c, 0.78));

const star = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 1.02 : 0.46;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(r * Math.cos(a)).toFixed(3)},${(r * Math.sin(a)).toFixed(3)}`);
  }
  return `M${pts.join('L')}Z`;
})();
const hex = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; pts.push(`${Math.cos(a).toFixed(3)},${Math.sin(a).toFixed(3)}`); }
  return `M${pts.join('L')}Z`;
})();

export const SHAPE_PATH: string[] = [
  'M-.92,0a.92,.92 0 1,0 1.84,0a.92,.92 0 1,0 -1.84,0Z',
  'M-.78,-.78H.78V.78H-.78Z',
  'M0,-.98L.98,.72L-.98,.72Z',
  star,
  'M0,-1L.82,0L0,1L-.82,0Z',
  hex,
  'M0,.92C-1.25,-.05 -1,-.92 -.5,-.92C-.2,-.92 0,-.72 0,-.5C0,-.72 .2,-.92 .5,-.92C1,-.92 1.25,-.05 0,.92Z',
  'M-.3,-1H.3V-.3H1V.3H.3V1H-.3V.3H-1V-.3H-.3Z',
];

/** The full silhouette of a seat's shape, centered at 0,0 with radius r (in the parent's units). */
export function ShapeGlyph({ shape, r = 1, flat = false }: { shape: number; r?: number; flat?: boolean }) {
  const d = SHAPE_PATH[shape];
  const w = 0.2;
  return (
    <g transform={`scale(${r})`}>
      {!flat && <ellipse cx={0} cy={0.78} rx={0.78} ry={0.22} fill="#000" opacity={0.3} />}
      {!flat && <path d={d} transform="translate(0,.16)" fill={DARK[shape]} stroke={DARK[shape]} strokeWidth={w} strokeLinejoin="round" />}
      <path d={d} fill={COLORS[shape]} stroke={MID[shape]} strokeWidth={w} strokeLinejoin="round" />
      {!flat && <ellipse cx={-0.28} cy={-0.38} rx={0.2} ry={0.12} fill="#fff" opacity={0.55} transform="rotate(-25 -.28 -.38)" />}
    </g>
  );
}


/** Classic Ludo pawn (round head, tapered body, flat base) in a seat's colour, centred on 0,0 and about 0.54 wide x 0.8 tall at scale 1. */
export function PawnGlyph({ shape, scale = 1, flat = false, star = false }: { shape: number; scale?: number; flat?: boolean; star?: boolean }) {
  const c = COLORS[shape], d = DARK[shape];
  return (
    <g transform={`scale(${scale})`}>
      {!flat && <ellipse cx={0} cy={0.35} rx={0.3} ry={0.09} fill="#000" opacity={0.35} />}
      <path d="M-0.27,0.34C-0.27,0.15 -0.12,0.06 -0.1,-0.1L0.1,-0.1C0.12,0.06 0.27,0.15 0.27,0.34Z" fill={c} stroke={d} strokeWidth={0.05} strokeLinejoin="round" />
      <ellipse cx={0} cy={-0.1} rx={0.15} ry={0.05} fill={d} />
      <circle cx={0} cy={-0.26} r={0.17} fill={c} stroke={d} strokeWidth={0.05} />
      <ellipse cx={-0.06} cy={-0.31} rx={0.06} ry={0.04} fill="#fff" opacity={0.5} />
      {star && <path d="M0,0.1L0.035,0.19L0.13,0.19L0.055,0.245L0.085,0.33L0,0.28L-0.085,0.33L-0.055,0.245L-0.13,0.19L-0.035,0.19Z" fill="#ffd23f" stroke="#b8791a" strokeWidth={0.015} />}
    </g>
  );
}

/** A tiny standalone token (HTML context): shape + color on a dark disc. */
export function Token({ shape, size = 36, style, ring, flat }: { shape: number; size?: number; style?: CSSProperties; ring?: boolean; flat?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="-1.5 -1.5 3 3" style={style} aria-hidden>
      {ring && <circle r={1.42} fill="none" stroke={COLORS[shape]} strokeWidth={0.14} />}
      <g transform={`translate(0 ${flat ? 0.08 : 0.015})`}><PawnGlyph shape={shape} scale={1.75} flat={flat} /></g>
    </svg>
  );
}
