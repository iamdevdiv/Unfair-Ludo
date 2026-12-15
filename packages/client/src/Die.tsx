import { useEffect, useRef, type CSSProperties } from 'react';
import type { Die as DieT } from '@ludo/engine';
import { Pips } from './ui';

/** Real CSS-3D cube. Slots: front, back, right, left, top, bottom. The result face is the one that ends up
 *  facing the player. A Wild result lands on a special rainbow-star face; once a value is picked that face
 *  crossfades to the chosen pips. */
type Slot = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';
const SLOT_OF: Record<number, Slot> = { 1: 'front', 6: 'back', 3: 'right', 4: 'left', 2: 'top', 5: 'bottom' };
const SLOT_VALUE: Record<Slot, number> = { front: 1, back: 6, right: 3, left: 4, top: 2, bottom: 5 };
const BASE: Record<Slot, [number, number]> = { front: [0, 0], right: [0, -90], left: [0, 90], top: [-90, 0], bottom: [90, 0], back: [0, 180] };

function WildFace() {
  return (
    <div className="wild-face">
      <svg viewBox="-1 -1 2 2" width="62%" height="62%"><path d="M0,-.92L.27,-.3L.92,-.28L.42,.14L.58,.78L0,.42L-.58,.78L-.42,.14L-.92,-.28L-.27,-.3Z" fill="#fff" stroke="#fff" strokeWidth=".1" strokeLinejoin="round" /></svg>
    </div>
  );
}

function Cube({ die, seq, instant, settled, size, late }: { die: DieT; seq: number; instant: boolean; settled: boolean; size: number; late: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const ang = useRef({ x: 0, y: 0, z: 0, seq: -1, t: 0 });
  const slot: Slot = die.face === 'W' ? 'front' : SLOT_OF[die.value ?? 1];
  const rotRef = useRef(Math.random());

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = ang.current;
    const [bx, by] = BASE[slot];
    if (a.seq === seq) return;
    // a die that appears at the moment of a roll (Double dice: the second die is new) must tumble like the others, not snap to its face
    const first = a.seq === -1 && !late;
    a.seq = seq;
    if (instant || first) {
      a.x = bx; a.y = by; a.z = 0;
      el.style.transition = 'none';
      el.style.transform = `rotateX(${a.x}deg) rotateY(${a.y}deg) rotateZ(${a.z}deg)`;
      return;
    }
    void el.offsetWidth; // a freshly mounted cube needs a style flush or its transition will not run
    rotRef.current = Math.random();
    const kx = Math.ceil((a.x + 540 - bx) / 360), ky = Math.ceil((a.y + 720 - by) / 360 + (rotRef.current > 0.5 ? 1 : 0));
    a.x = bx + 360 * kx; a.y = by + 360 * ky; a.z = a.z - (a.z % 360) + 360;
    a.t = performance.now();
    el.style.transition = 'transform 800ms cubic-bezier(.12,.62,.18,1)';
    el.style.transform = `rotateX(${a.x}deg) rotateY(${a.y}deg) rotateZ(${a.z}deg)`;
  }, [seq, instant, slot]);

  // tap-to-skip: snap to the final orientation
  useEffect(() => {
    const el = ref.current;
    if (!el || !settled) return;
    if (performance.now() - ang.current.t < 760) {
      el.style.transition = 'none';
      el.style.transform = `rotateX(${ang.current.x}deg) rotateY(${ang.current.y}deg) rotateZ(${ang.current.z}deg)`;
    }
  }, [settled]);

  const face = (s: Slot) => {
    const up = s === slot;
    const wild = die.face === 'W';
    return (
      <div key={s} className={`face ${s} ${up ? 'up' : ''}`}>
        {up && wild ? (
          <>
            <div className="layer" style={{ opacity: die.value === null ? 1 : 0 }}><WildFace /></div>
            <div className="layer" style={{ opacity: die.value === null ? 0 : 1 }}><Pips n={die.value ?? 1} /></div>
          </>
        ) : <Pips n={SLOT_VALUE[s]} />}
      </div>
    );
  };
  return (
    <div className="scene" style={{ width: size, height: size, ['--s' as any]: `${size}px` } as CSSProperties}>
      <div className="tilt">
        <div className="cube" ref={ref}>{(['front', 'back', 'right', 'left', 'top', 'bottom'] as Slot[]).map(face)}</div>
      </div>
    </div>
  );
}

export function DieView({ dice, seq, instant, settled, size = 72, hideSum = false }: { dice: DieT[] | null; seq: number; instant: boolean; settled: boolean; size?: number; hideSum?: boolean }) {
  const ds = dice && dice.length ? dice : [{ face: 1 as const, value: 1 }];
  const sum = !hideSum && ds.length > 1 && ds.every((d) => d.value !== null) ? ds.reduce((s, d) => s + (d.value ?? 0), 0) : null;
  const s = ds.length > 1 ? Math.round(size * 0.74) : size;
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);
  return (
    <div className="dice">
      {ds.map((d, i) => <Cube key={i} die={d} seq={seq} instant={instant} settled={settled} size={s} late={mounted.current} />)}
      {sum !== null && <span className="sum-chip">{sum}</span>}
    </div>
  );
}
