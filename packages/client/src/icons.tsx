import type { ReactNode } from 'react';
import type { CardId, EventId } from '@ludo/engine';

/** One icon set: 24 grid, 2px round strokes, duotone (25% fill of the same hue). */
const P: Record<string, ReactNode> = {
  // cards
  hijack: <><path d="M5 3h14M8 3v6M12 3v4M16 3v6" /><circle cx="12" cy="12.5" r="2.4" className="fill" /><path d="M7.5 21c0-3 2-5 4.5-5s4.500 2 4.500 5z" className="fill" /></>,
  recoil: <><circle cx="17.5" cy="8" r="2.6" className="fill" /><path d="M5 9.500h8a4.500 4.500 0 0 1 0 9H9" /><path d="M8 6.500 4.800 9.500 8 12.500" /></>,
  turbo: <><path d="M12 2.500c.8 3.200 4.500 4.500 4.500 9a4.500 4.500 0 0 1-9 0c0-2 1-3.200 2.200-4.200.2 1.700 1 2.200 1.500 2.200-.2-2.500.2-4.500.8-7z" className="fill" /><path d="M5 19.500h3M16 19.500h3" /></>,
  reroll: <><rect x="8.500" y="8.500" width="7" height="7" rx="1.800" className="fill" /><path d="M19.500 12a7.500 7.500 0 1 1-2.400-5.500" /><path d="M20 3.500v4h-4" /></>,
  swap: <><path d="M4 8h14M14.500 4.500 18 8l-3.500 3.500M20 16H6m3.500-3.500L6 16l3.500 3.500" /></>,
  shield: <><path d="M12 3l7 3v5.500c0 4.200-3 7.200-7 9.500-4-2.300-7-5.300-7-9.500V6z" className="fill" /><path d="M9 12l2.200 2.200L15.500 10" /></>,
  dodge: <><path d="M3 6h9M9 3l3 3-3 3" /><circle cx="16" cy="14" r="2.800" className="fill" /><path d="M10.500 21c0-2.200 2.400-3.600 5.500-3.600S21.500 18.800 21.500 21" /></>,
  freeze: <><path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9" /><path d="M9.500 4.500 12 6.500l2.500-2M9.500 19.500l2.500-2 2.500 2" /></>,
  steal: <><rect x="9" y="3" width="9" height="12" rx="2" className="fill" /><path d="M3 19.500c3 0 4.500-2 6.500-2H15l3.500-3" /></>,
  mine: <><circle cx="12" cy="13.500" r="6" className="fill" /><path d="M12 3.500v3M4.500 6.500l2 2M19.500 6.500l-2 2M3.500 13.500h3M20.500 13.500h-3" /><path d="M9.800 11.200c.5-.8 1.200-1.200 2-1.200" /></>,
  switch: <><path d="M5 12a7 7 0 0 1 12-4.900M17.500 3.500v4h-4" /><path d="M19 12a7 7 0 0 1-12 4.900M6.500 20.500v-4h4" /></>,
  resurrect: <><path d="M6 21V10.500a6 6 0 0 1 12 0V21z" className="fill" /><path d="M12 17v-6M9.500 13.500 12 11l2.500 2.500" /></>,
  // events
  reverse: <><path d="M11 6l-7 6 7 6zM20 6l-7 6 7 6z" className="fill" /></>,
  double: <><rect x="3" y="9" width="10" height="10" rx="2.500" className="fill" /><rect x="11" y="4" width="10" height="10" rx="2.500" className="fill" /><circle cx="16" cy="9" r=".8" /><circle cx="8" cy="14" r=".8" /></>,
  hijackday: <><path d="M3 3h18M6 3v6M12 3v4M18 3v6" /><circle cx="6" cy="12" r="2.200" className="fill" /><circle cx="12" cy="10" r="2.200" className="fill" /><circle cx="18" cy="12" r="2.200" className="fill" /></>,
  peace: <><path d="M3.500 13c4 .5 6-1.500 8-5 1 3 3 4.500 8.500 4.500-1.800 4-5.500 7-10 7-3 0-5-2.200-6.500-6.500z" className="fill" /><circle cx="15.500" cy="9" r=".6" /></>,
  cardrain: <><rect x="4" y="3" width="7" height="10" rx="1.800" className="fill" transform="rotate(-12 7.500 8)" /><rect x="13" y="8" width="7" height="10" rx="1.800" className="fill" transform="rotate(10 16.500 13)" /><path d="M6 17v3M10 18v3" /></>,
  leadertax: <><path d="M4 18 3 8l5 4 4-7 4 7 5-4-1 10z" className="fill" /><circle cx="12" cy="14.500" r="1.600" /></>,
  bully: <><path d="M7 11V7.500a1.500 1.500 0 0 1 3 0V6a1.500 1.500 0 0 1 3 0v.500a1.500 1.500 0 0 1 3 0V11" /><path d="M7 11v3.500C7 17.500 9 20 12 20s5-2.500 5-5.500V11z" className="fill" /><path d="M10 11v2M13 11v2M16 11v2" /></>,
  trash: <><path d="M4 7h16M9.500 7V4.500h5V7" /><path d="M6 7l1 13h10l1-13z" className="fill" /><path d="M10 11v6M14 11v6" /></>,
  fog: <><path d="M7 14.500a4 4 0 0 1 .5-8 5 5 0 0 1 9.600 1.200A3.500 3.500 0 0 1 17 14.500z" className="fill" /><path d="M4 18h9M10 21h10M15 18h5" /></>,
  minefield: <><circle cx="8" cy="15" r="4" className="fill" /><path d="M8 8.500v2M3.500 11l1.400 1.400M12.500 11l-1.400 1.400M2.500 15h2M13.500 15h-2" /><circle cx="17" cy="8" r="3" className="fill" /><path d="M17 3v1.500M13.500 5l1 1M20.500 5l-1 1M20.500 8H22M12 8h1.500" /></>,
  shuffle: <><path d="M3.500 7h3.500c3 0 4.500 2 6 5s3 5 6 5h1.500M3.500 17h3.500c1.500 0 2.800-.6 3.800-1.800M13 8.200C14.100 7.500 15.200 7 17 7h2" /><path d="M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500" /></>,
  capture: <><circle cx="9" cy="14" r="4" className="fill" /><path d="M15 6l5 5M20 6l-5 5" /></>,
  // ui
  die: <><rect x="3.500" y="3.500" width="17" height="17" rx="4.500" className="fill" /><circle cx="8.500" cy="8.500" r="1" /><circle cx="15.500" cy="15.500" r="1" /><circle cx="12" cy="12" r="1" /></>,
  chat: <><path d="M4 5h16v11H11l-4.500 4v-4H4z" className="fill" /></>,
  book: <><path d="M3.500 5.500C6.500 4.500 9.500 4.800 12 6.500v13c-2.500-1.700-5.500-2-8.500-1zM20.500 5.500c-3-1-6-.7-8.500 1v13c2.500-1.700 5.500-2 8.500-1z" className="fill" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100" /></>,
  check: <><path d="M4.500 12.500l5 5 10-11" strokeWidth="3" /></>,
  x: <><path d="M5.500 5.500l13 13M18.500 5.500l-13 13" strokeWidth="3" /></>,
  finger: <><path d="M9 11V5.500a1.800 1.800 0 0 1 3.600 0V11l5 1.200c1 .3 1.600 1.200 1.400 2.200L18 20H9.500L5 14.500c-.7-.9 0-2 1-2 .6 0 1.200.3 1.600.8L9 15" className="fill" /></>,
  hourglass: <><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" /></>,
  users: <><circle cx="9" cy="8" r="3" className="fill" /><path d="M3 20c0-3.500 2.700-6 6-6s6 2.500 6 6" /><circle cx="17.500" cy="9" r="2.300" /><path d="M17 14c2.500 0 4.500 2 4.500 5" /></>,
  lock: <><rect x="5" y="10.500" width="14" height="10" rx="2.500" className="fill" /><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500" /></>,
  zzz: <><path d="M5 6h6l-6 6h6M13 13h5l-5 5h5" /></>,
  wifioff: <><path d="M3 9c5-4 13-4 18 0M6 13c3.500-3 8.500-3 12 0M9.500 17c1.500-1 3.500-1 5 0" /><path d="M3.500 3.500l17 17" /></>,
  nomove: <><circle cx="12" cy="12" r="8.500" className="fill" /><path d="M6 6l12 12" strokeWidth="3" /></>,
  trophy: <><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1.500A3.500 3.500 0 0 0 7 11M17 6h3v1.500a3.500 3.500 0 0 1-3 3.500M12 14v4M8 20h8" className="fill" /></>,
  refresh: <><path d="M19.500 12a7.500 7.500 0 1 1-2.400-5.500M20 3.500v4h-4" /></>,
  share: <><circle cx="18" cy="5.500" r="2.800" className="fill" /><circle cx="6" cy="12" r="2.800" className="fill" /><circle cx="18" cy="18.500" r="2.800" className="fill" /><path d="M8.600 10.700l6.800-3.900M8.600 13.300l6.800 3.900" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2.500" className="fill" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  sound: <><path d="M4 9.500h3.500L12 6v12l-4.500-3.500H4z" className="fill" /><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11" /></>,
  vibrate: <><rect x="8" y="3.500" width="8" height="17" rx="2" className="fill" /><path d="M4 8v8M20 8v8M1.500 10v4M22.500 10v4" /></>,
  bolt: <><path d="M13 2.500 5 13.500h6l-1 8 8-11h-6z" className="fill" /></>,
  leave: <><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" /></>,
  plus: <><path d="M12 5v14M5 12h14" strokeWidth="3" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1" /></>,
  crown: <><path d="M4 18 3 8l5 4 4-7 4 7 5-4-1 10z" className="fill" /></>,
  eye: <><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z" /><circle cx="12" cy="12" r="2.800" className="fill" /></>,
  ghost: <><path d="M5 20V11a7 7 0 0 1 14 0v9l-3-2-2 2-2-2-2 2-2-2z" className="fill" /></>,
  back: <><path d="M15 5l-7 7 7 7" /></>,
  card: <><rect x="6" y="3" width="12" height="18" rx="2.500" className="fill" /></>,
  smile: <><circle cx="12" cy="12" r="9" className="fill" /><path d="M8 14.500c1 1.700 2.400 2.500 4 2.500s3-.800 4-2.500" /><path d="M9 9.500v.5M15 9.500v.5" strokeWidth="3" /></>,
  star: <><path d="M12 3l2.700 5.600 6.100.9-4.400 4.300 1 6.100L12 17l-5.400 2.900 1-6.100L3.200 9.500l6.100-.9z" className="fill" /></>,
};

export type IconName = keyof typeof P | CardId | EventId;

export function Icon({ name, size = 24, color = 'currentColor', style, className }: { name: string; size?: number; color?: string; style?: React.CSSProperties; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" className={`icon ${className ?? ''}`} style={{ '--ic': color, ...style } as React.CSSProperties} aria-hidden
    >
      {P[name]}
    </svg>
  );
}

export const CAT_COLOR: Record<string, string> = {
  move: '#3d8bff', attack: '#ff4d5e', defend: '#2fd07b', utility: '#ffc93c', event: '#a66bff',
};
