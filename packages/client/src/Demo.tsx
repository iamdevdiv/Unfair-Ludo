import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { demoFor, mulberry32, publicView, reduce, type Action, type DemoTarget, type GameState, type PublicState } from '@ludo/engine';
import { Director } from './director';
import { Board } from './Board';
import { DieView } from './Die';
import { FxLayer } from './FxLayer';
import { Icon } from './icons';
import { Avatar, CardArt } from './ui';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Plays a rulebook demo with the REAL reducer and the REAL board renderer. On demand only. */
export function DemoPlayer({ id }: { id: string }) {
  const root = useRef<HTMLDivElement>(null);
  const dir = useRef<Director>();
  if (!dir.current) { dir.current = new Director(); dir.current.silent = true; dir.current.viewerId = 'p0'; }
  const director = dir.current;
  const shown = useSyncExternalStore(director.subscribe, director.getSnapshot);
  const [pub, setPub] = useState<PublicState | null>(null);
  const [hands, setHands] = useState<Record<string, string[]>>({});
  const [mine, setMine] = useState<number | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; tap: boolean; show: boolean }>({ x: 150, y: 150, tap: false, show: false });
  const [picked, setPicked] = useState<string | null>(null);
  const [checkOn, setCheckOn] = useState(false);

  useEffect(() => {
    const script = demoFor(id);
    if (!script) return;
    let dead = false;
    director.root = root.current;
    const place = (t: DemoTarget): { x: number; y: number } | null => {
      const r = root.current;
      if (!r) return null;
      const q = t.k === 'pawn' ? `pawn:${t.id}` : t.k === 'avatar' ? `avatar:${t.id}` : t.k === 'card' ? `card:${t.who ?? 'p0'}:${t.card}` : t.k === 'check' ? 'check' : 'die';
      const el = r.querySelector(`[data-anchor="${q}"]`);
      if (!el) return null;
      const a = el.getBoundingClientRect(), b = r.getBoundingClientRect();
      return { x: a.left + a.width / 2 - b.left, y: a.top + a.height / 2 - b.top };
    };
    const show = (S: GameState, snap: boolean, events: any[] = []) => {
      const p = publicView(S);
      setPub(p);
      setHands({ p0: S.players[0].hand.slice(), p1: S.players[1].hand.slice() });
      setMine(S.mines.find((m) => m.ownerId === 'p0')?.tile ?? null);
      director.push(p, events, snap);
    };
    const idle = async () => { for (let i = 0; i < 80 && director.busy && !dead; i++) await wait(50); };

    (async () => {
      while (!dead) {
        let S = script.build();
        const rng = mulberry32(5);
        setPicked(null); setCheckOn(false);
        setCursor((c) => ({ ...c, show: false }));
        show(S, true);
        await wait(900);
        for (const step of script.steps) {
          if (dead) return;
          if (step.patch) { S = structuredClone(S); step.patch(S); show(S, true); }
          if (step.cursor) {
            const pos = place(step.cursor);
            if (pos) {
              setCursor({ x: pos.x, y: pos.y, tap: false, show: true });
              await wait(700);
              setCursor({ x: pos.x, y: pos.y, tap: true, show: true });
              if (step.cursor.k === 'card') { setPicked(step.cursor.card); setCheckOn(true); }
              await wait(260);
              setCursor({ x: pos.x, y: pos.y, tap: false, show: true });
            }
          }
          if (step.act) {
            const a: Action = step.act === 'TIMEOUT' ? { type: 'TIMEOUT', timerId: S.timer!.id } : step.act;
            const res = reduce(S, a, rng);
            if (!res.error) { S = res.state; show(S, false, res.events); }
            setPicked(null); setCheckOn(false);
            await wait(120);
            await idle();
          }
          await wait(step.hold ?? 450);
        }
        setCursor((c) => ({ ...c, show: false }));
        await wait(1500); // freeze on the result
      }
    })();
    return () => { dead = true; };
  }, [id, director]);

  if (!pub) return <div className="demo" ref={root} />;
  const p0 = pub.players[0], p1 = pub.players[1];
  const handOf = (who: string) => (hands[who] ?? []).map((c) => (
    <span key={c} className={`demo-card ${picked === c ? 'picked' : ''}`} data-anchor={`card:${who}:${c}`}><CardArt card={c as any} size={34} /></span>
  ));
  return (
    <div className="demo" ref={root}>
      <div className="demo-top">
        <div className="demo-side"><Avatar p={p0} active={pub.activeId === 'p0'} size={30} me />{handOf('p0')}</div>
        <div className="demo-side r">{handOf('p1')}<Avatar p={p1} active={pub.activeId === 'p1'} size={30} /></div>
      </div>
      <div className="demo-board">
        <Board pub={pub} shown={shown} viewerId="p0" mineTile={mine} />
      </div>
      <div className="demo-bottom">
        <div className="demo-die" data-anchor="die"><DieView dice={shown.dice} seq={shown.rollSeq} instant={shown.rollInstant} settled={shown.settled} size={40} /></div>
        <div className={`demo-check ${checkOn ? 'on' : ''}`} data-anchor="check"><Icon name="check" size={22} color="#fff" /></div>
      </div>
      <FxLayer director={director} shown={shown} root={root} />
      <div className={`finger ${cursor.show ? 'show' : ''} ${cursor.tap ? 'tap' : ''}`} style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}>
        <Icon name="finger" size={34} color="#fff" />
      </div>
    </div>
  );
}
