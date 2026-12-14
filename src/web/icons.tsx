import type { ReactNode } from 'react';
import type { Category } from '../shared/types.ts';

const PATHS = {
  radar: <><path d="M3 17a9 9 0 0 1 18 0" /><path d="M7.5 17a4.5 4.5 0 0 1 9 0" /><circle cx="12" cy="17" r="1.4" fill="currentColor" /></>,
  gift: <><rect x="4" y="11" width="16" height="9.5" rx="1.5" /><path d="M3 7.5h18V11H3zM12 7.5v13M12 7.5S10.5 3 8 3.4 7 7.5 12 7.5zm0 0S13.500 3 16 3.4s1 4.100-4 4.100z" /></>,
  future: <><path d="M4 19.500c5 0 6-13 16-14" /><path d="M15 3.500l5.200 2-2.200 5" /></>,
  list: <><rect x="4.500" y="3.500" width="15" height="17" rx="3" /><path d="M8 9.200l1.300 1.300L11.500 8M14 9.300h2.500M8 15.200l1.300 1.300 2.200-2.500M14 15.300h2.500" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500c.5-4 3.500-6 7.500-6s7 2 7.500 6" /></>,
  bell: <><path d="M5 17.500c1.500-1.500 1.700-3.500 1.700-6.500a5.300 5.300 0 0 1 10.600 0c0 3 .2 5 1.700 6.500z" /><path d="M10 20.500a2.200 2.200 0 0 0 4 0" /></>,
  briefcase: <><rect x="3.500" y="8" width="17" height="11.500" rx="2.500" /><path d="M9 8V6.500A1.500 1.500 0 0 1 10.500 5h3A1.500 1.500 0 0 1 15 6.500V8M3.500 13h17" /></>,
  house: <><path d="M4 11l8-7 8 7" /><path d="M6 9.500V19.500h12V9.500M10 19.500v-5h4v5" /></>,
  won: <><circle cx="12" cy="12" r="8.500" /><path d="M8 9l2 6.500L12 9l2 6.500L16 9M7.500 12h9" /></>,
  book: <><path d="M12 6.500C10 5 7 4.700 4 5v13.500c3-.3 6 0 8 1.500 2-1.500 5-1.800 8-1.500V5c-3-.3-6 0-8 1.500zM12 6.500V20" /></>,
  ticket: <path d="M4 7h16v3.200a2 2 0 0 0 0 3.600V17H4v-3.200a2 2 0 0 0 0-3.600zM14 7.500v9" />,
  trophy: <><path d="M8 4.500h8v5a4 4 0 0 1-8 0zM8 6.500H5v1.500a3 3 0 0 0 3 3M16 6.500h3v1.500a3 3 0 0 1-3 3M12 13.500v3.500M8.500 20h7M10 17h4" /></>,
  search: <><circle cx="10.500" cy="10.500" r="6" /><path d="M15 15l5 5" /></>,
  calendar: <><rect x="4" y="5.500" width="16" height="15" rx="3" /><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4" /></>,
  warning: <><path d="M12 4.200l8.600 14.800H3.400z" /><path d="M12 10v4.200M12 17v.1" /></>,
  edit: <path d="M4.500 19.500l.8-4L16 4.800a1.800 1.800 0 0 1 2.600 0l.6.6a1.800 1.800 0 0 1 0 2.600L8.500 18.700zM14.500 6.500l3 3" />,
  check: <path d="M5 12.500l4.500 4.500L19 7" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  question: <path d="M8.700 9a3.300 3.300 0 1 1 5 2.800c-1.200.7-1.700 1.400-1.700 2.700M12 18.200v.1" />,
  chevron: <path d="M9 5l7 7-7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  swap: <path d="M4 9h13l-3.500-3.500M20 15H7l3.500 3.500" />,
  clock: <><circle cx="12" cy="12" r="8.500" /><path d="M12 7v5l3.500 2" /></>,
  sparkle: <path d="M11 4l1.700 5.300L18 11l-5.300 1.700L11 18l-1.700-5.300L4 11l5.300-1.700zM18.500 15.500l.8 2.200 2.200.8-2.200.8-.8 2.200-.8-2.200-2.200-.8 2.200-.8z" />,
  ring: <><circle cx="12" cy="14.500" r="6" /><path d="M9.500 5.500h5L12 8.500z" /></>,
  shield: <path d="M12 3.500l7.500 2.700v5.300c0 4.500-3 7.500-7.500 9-4.500-1.500-7.500-4.500-7.500-9V6.200z" />,
} satisfies Record<string, ReactNode>;

const SOLID = {
  play: <path d="M7 4.800v14.400c0 .9 1 1.400 1.700.9l10.600-7.200c.6-.4.6-1.400 0-1.800L8.700 3.900C8 3.400 7 3.900 7 4.800z" />,
  pause: <><rect x="6" y="4.500" width="4.200" height="15" rx="1.300" /><rect x="13.800" y="4.500" width="4.200" height="15" rx="1.300" /></>,
  next: <><path d="M4 6v12c0 .8.900 1.200 1.500.700L12 13.500V18c0 .8.900 1.200 1.500.700l7-6c.5-.4.5-1 0-1.400l-7-6C12.900 4.800 12 5.200 12 6v4.500L5.500 5.300C4.900 4.800 4 5.200 4 6z" /></>,
  prev: <path transform="matrix(-1 0 0 1 24 0)" d="M4 6v12c0 .8.900 1.200 1.500.700L12 13.500V18c0 .8.900 1.200 1.500.700l7-6c.5-.4.5-1 0-1.400l-7-6C12.900 4.800 12 5.200 12 6v4.500L5.500 5.300C4.900 4.800 4 5.200 4 6z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS | keyof typeof SOLID;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  const solid = name in SOLID;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={solid ? 'currentColor' : 'none'} stroke={solid ? 'none' : 'currentColor'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {solid ? SOLID[name as keyof typeof SOLID] : PATHS[name as keyof typeof PATHS]}
    </svg>
  );
}

export const CATEGORY_ICON: Record<Category, IconName> = { 일자리: 'briefcase', 주거: 'house', 금융: 'won', 교육: 'book', 복지문화: 'ticket' };
