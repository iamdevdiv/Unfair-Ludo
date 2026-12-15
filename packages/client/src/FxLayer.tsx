import { useLayoutEffect, useRef, type RefObject } from 'react';
import { CARDS } from '@ludo/engine';
import type { Director, Fx } from './director';
import { CAT_COLOR, Icon } from './icons';

function center(root: HTMLElement, anchor: string | undefined): { x: number; y: number } | null {
  if (!anchor) return null;
  const el = root.querySelector(`[data-anchor="${anchor}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const rr = root.getBoundingClientRect();
  return { x: r.left + r.width / 2 - rr.left, y: r.top + r.height / 2 - rr.top };
}

function FxItem({ fx, root }: { fx: Fx; root: RefObject<HTMLElement> }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = el.current, r = root.current;
    if (!node || !r) return;
    if (fx.kind === 'flight') {
      const a = center(r, fx.from), b = center(r, fx.to);
      if (!a || !b) { node.style.display = 'none'; return; }
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - Math.min(60, Math.hypot(b.x - a.x, b.y - a.y) * 0.25);
      const T = (p: { x: number; y: number }, sc: number) => `translate(${p.x}px,${p.y}px) translate(-50%,-50%) scale(${sc})`;
      if (fx.emoji) {
        // emoji: pop at the sender, fly over, then linger and bounce at the target
        node.animate(
          [
            { transform: T(a, 0.4), opacity: 0, offset: 0 },
            { transform: T(a, 1.5), opacity: 1, offset: 0.12 },
            { transform: T({ x: mx, y: my }, 1.7), opacity: 1, offset: 0.36 },
            { transform: T(b, 2.1), opacity: 1, offset: 0.55 },
            { transform: T(b, 1.8), opacity: 1, offset: 0.68 },
            { transform: T(b, 2.0), opacity: 1, offset: 0.8 },
            { transform: T({ x: b.x, y: b.y - 26 }, 2.2), opacity: 0, offset: 1 },
          ],
          { duration: fx.dur, easing: 'ease-in-out', fill: 'forwards' },
        );
        // sparkle spray where it lands
        node.querySelectorAll<HTMLElement>('.spark').forEach((sp, i, all) => {
          const ang = (i / all.length) * Math.PI * 2, d = 46 + (i % 2) * 18;
          sp.animate(
            [{ transform: 'translate(0,0) scale(.3)', opacity: 0 }, { transform: 'translate(0,0) scale(.3)', opacity: 0, offset: 0.001 }, { transform: `translate(${Math.cos(ang) * d}px,${Math.sin(ang) * d}px) scale(1)`, opacity: 1, offset: 0.5 }, { transform: `translate(${Math.cos(ang) * d * 1.3}px,${Math.sin(ang) * d * 1.3}px) scale(.2)`, opacity: 0 }],
            { duration: 700, delay: fx.dur * 0.52, easing: 'ease-out', fill: 'both' },
          );
        });
        return;
      }
      node.animate(
        [
          { transform: `translate(${a.x}px,${a.y}px) translate(-50%,-50%) scale(.6)`, opacity: 0.2 },
          { transform: `translate(${mx}px,${my}px) translate(-50%,-50%) scale(1.15)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${b.x}px,${b.y}px) translate(-50%,-50%) scale(.7)`, opacity: 0.1 },
        ],
        { duration: fx.dur, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' },
      );
    } else if (fx.kind === 'burst') {
      const a = center(r, fx.at);
      if (!a) { node.style.display = 'none'; return; }
      node.style.transform = `translate(${a.x}px,${a.y}px)`;
    }
  }, [fx, root]);

  if (fx.kind === 'flight') {
    const cat = fx.icon && fx.icon in CARDS ? CARDS[fx.icon as keyof typeof CARDS].cat : 'utility';
    const col = CAT_COLOR[cat];
    return (
      <div ref={el} className="fx-fly" style={{ ['--c' as any]: col }}>
        {fx.emoji ? <><span className="fx-emoji">{fx.emoji}</span>{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className="spark" />)}{fx.label && <span className="fx-label">{fx.label}</span>}</> : <span className="fx-chip"><Icon name={fx.icon ?? 'card'} size={22} color={col} /></span>}
      </div>
    );
  }
  return (
    <div ref={el} className="fx-burst-pos">
      <div className={`fx-burst ${fx.tone ?? 'plain'}`} style={{ animationDuration: `${fx.dur}ms` }}>
        <i /><i /><i /><i /><i /><i /><b />
      </div>
    </div>
  );
}

export function FxLayer({ director, shown, root }: { director: Director; shown: { fx: Fx[] }; root: RefObject<HTMLElement> }) {
  void director;
  return (
    <div className="fx-layer" aria-hidden>
      {shown.fx.map((f) => <FxItem key={f.id} fx={f} root={root} />)}
    </div>
  );
}
