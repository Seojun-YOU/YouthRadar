import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildBriefing } from '../shared/briefing.ts';
import { daysBetween, isDate, todayKST } from '../shared/dates.ts';
import { syncStudent } from '../shared/eligibility.ts';
import { buildFeed, keepTracked } from '../shared/feed.ts';
import { focus } from '../shared/interest.ts';
import type { FeedItem, Policy, Profile } from '../shared/types.ts';
import { fetchSource, polishBriefing, SEED_SOURCE, type Source } from './api.ts';
import { useBriefing, type Briefing } from './speech.ts';

export type Stage = 'saved' | 'docs' | 'applied' | 'won' | 'lost';
export const STAGES: { id: Stage; label: string }[] = [
  { id: 'saved', label: '관심' },
  { id: 'docs', label: '서류 준비' },
  { id: 'applied', label: '신청 완료' },
  { id: 'won', label: '선정' },
  { id: 'lost', label: '미선정' },
];

export type Theme = 'system' | 'light' | 'dark';

export interface Application {
  stage: Stage;
  docs: string[];
  updatedAt: string;
}

interface Saved {
  profile: Profile | null;
  confirmed: Record<string, string[]>;
  apps: Record<string, Application>;
  /** 신청 상태를 기록한 정책의 복사본. 목록에서 빠져도 내 신청에 남는다. */
  kept: Record<string, Policy>;
  seen: string[];
  ai: boolean;
  rate: number;
  theme: Theme;
  /** 프로필 사진(작게 줄인 data URL). 이 기기의 localStorage에만 둔다. */
  avatar: string;
}

const KEY = 'youthradar.v1';
const EMPTY: Saved = { profile: null, confirmed: {}, apps: {}, kept: {}, seen: [], ai: false, rate: 1, theme: 'system', avatar: '' };

export const BLANK_PROFILE: Profile = {
  birth: '', sido: '서울', sigungu: '', employment: 'seeking', student: null, education: null, income: null, median: null,
  noHome: null, livingAlone: null, married: false, servedMonths: 0, plans: [],
};
export const SAMPLE_PROFILE: Profile = {
  ...BLANK_PROFILE, education: 'univ_grad', student: false, birth: '2001-05-20', sido: '경기', sigungu: '수원시', income: 0, median: 100, noHome: true, livingAlone: true,
};

function loadSaved(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const profile = s.profile && isDate(s.profile.birth) ? syncStudent({ ...BLANK_PROFILE, ...s.profile }) : null;
    return { ...EMPTY, ...s, profile };
  } catch {
    return EMPTY;
  }
}

export interface Notice {
  id: string;
  kind: 'deadline' | 'new' | 'change' | 'missed';
  title: string;
  body: string;
  policyId: string;
}

export const isRelevant = (x: FeedItem) => x.bucket !== 'none' && x.bucket !== 'hidden';

function buildNotices(feed: FeedItem[], apps: Saved['apps'], today: string): Notice[] {
  const out: Notice[] = [];
  for (const x of feed) {
    if (!isRelevant(x)) continue;
    const { policy: p, timing } = x;
    const done = ['applied', 'won', 'lost'].includes(apps[p.id]?.stage ?? '');
    const add = (kind: Notice['kind'], key: string, title: string, body: string) => out.push({ id: `${p.id}:${kind}:${key}`, kind, title, body, policyId: p.id });
    if (!done && timing.state === 'open' && timing.daysLeft! <= 7) add('deadline', today, timing.daysLeft === 0 ? '오늘 마감돼요' : `${timing.daysLeft}일 뒤 마감돼요`, p.name);
    if (!done && timing.state === 'upcoming' && timing.daysToStart! <= 7) add('deadline', 'start', `${timing.daysToStart}일 뒤 접수를 시작해요`, p.name);
    if (x.isNew && x.bucket !== 'missed') add('new', p.postedAt!, '새로 올라왔어요', p.name);
    for (const c of p.changes ?? []) if (c.date <= today && daysBetween(c.date, today) <= 14) add('change', `${c.date}${c.what}`, `${c.what} 변경`, `${p.name}: ${c.to}`);
    if (x.bucket === 'missed' && !done) add('missed', '', '마감됐어요', p.name);
  }
  const order = { deadline: 0, change: 1, new: 2, missed: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

interface Store extends Saved {
  today: string;
  source: Source;
  setSource: (s: Source) => void;
  feed: FeedItem[];
  notices: Notice[];
  unread: number;
  briefing: Briefing;
  update: (patch: Partial<Saved> | ((s: Saved) => Partial<Saved>)) => void;
  reset: () => void;
  openPolicy: (id: string) => void;
}

const Ctx = createContext<Store | null>(null);
export function useStore(): Store {
  const s = use(Ctx);
  if (!s) throw new Error('StoreProvider가 필요합니다');
  return s;
}

function useToday(): string {
  const [today, setToday] = useState(() => todayKST());
  useEffect(() => {
    const tick = () => setToday(todayKST());
    const t = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return today;
}

/** AI 대본은 미리 받아 둔다. iOS는 탭한 순간에 바로 말하지 않으면 음성을 막기 때문이다. */
function useLines(base: string[], enabled: boolean): string[] {
  const key = JSON.stringify(base);
  const [polished, setPolished] = useState<{ key: string; lines: string[] }>();
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    polishBriefing(JSON.parse(key)).then((lines) => alive && setPolished({ key, lines }), () => {});
    return () => void (alive = false);
  }, [key, enabled]);
  return useMemo(() => (enabled && polished?.key === key ? polished.lines : (JSON.parse(key) as string[])), [enabled, polished, key]);
}

export function StoreProvider({ children, openPolicy }: { children: ReactNode; openPolicy: (id: string) => void }) {
  const [saved, setSaved] = useState(loadSaved);
  const [source, setSource] = useState<Source>(SEED_SOURCE);
  const today = useToday();

  useEffect(() => void fetchSource().then(setSource), []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      // 사파리 개인정보 보호 모드 등에서 저장이 막혀도 이번 방문은 계속 쓸 수 있다
    }
  }, [saved]);

  useEffect(() => {
    const root = document.documentElement;
    if (saved.theme === 'system') root.removeAttribute('data-theme');
    else root.dataset.theme = saved.theme;
    const dark = saved.theme === 'dark' || (saved.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#23242b' : '#f2f4f6'));
  }, [saved.theme]);

  const { profile, confirmed, apps, seen } = saved;
  const tracked = useMemo(() => keepTracked(source.policies, Object.keys(apps), saved.kept), [source, apps, saved.kept]);
  useEffect(() => {
    // 내용이 같으면 그대로 두어 다시 저장하지 않는다
    setSaved((s) => (JSON.stringify(s.kept) === JSON.stringify(tracked.kept) ? s : { ...s, kept: tracked.kept }));
  }, [tracked]);
  const feed = useMemo(() => (profile ? buildFeed(tracked.policies, profile, today, confirmed) : []), [tracked, profile, today, confirmed]);
  const notices = useMemo(() => buildNotices(focus(feed), apps, today), [feed, apps, today]);
  const base = useMemo(() => {
    const todo = focus(feed).filter((x) => !['applied', 'won', 'lost'].includes(apps[x.policy.id]?.stage ?? ''));
    return buildBriefing(todo, today);
  }, [feed, apps, today]);
  const briefing = useBriefing(useLines(base, saved.ai && source.ai && !!profile), saved.rate);

  const store: Store = {
    ...saved, today, source, setSource, feed, notices, briefing, openPolicy,
    unread: notices.filter((n) => !seen.includes(n.id)).length,
    update: (patch) => setSaved((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })),
    reset: () => setSaved((s) => ({ ...EMPTY, theme: s.theme })),
  };
  return <Ctx value={store}>{children}</Ctx>;
}
