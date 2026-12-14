import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { PlanType } from '../shared/types.ts';
import { Icon, type IconName } from './icons.tsx';
import { PlanSheet, ProfileSheet } from './screens/ProfileSheet.tsx';
import { PolicySheet } from './screens/PolicySheet.tsx';
import { ContestPrefsSheet, ContestSheet, Contests } from './screens/Contests.tsx';
import { Benefits, Future, Me } from './screens/Tabs.tsx';
import { NoticesSheet, Today, type Tab } from './screens/Today.tsx';
import { Splash } from './screens/Splash.tsx';
import { Welcome } from './screens/Welcome.tsx';
import { revealFrom } from './reveal.ts';
import { StoreProvider, useStore } from './store.tsx';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'today', label: '홈', icon: 'radar' }, { id: 'benefits', label: '혜택', icon: 'gift' }, { id: 'contests', label: '공모전', icon: 'trophy' },
  { id: 'future', label: '미래', icon: 'future' }, { id: 'me', label: '내 정보', icon: 'person' },
];

type Sheet = { kind: 'policy'; id: string } | { kind: 'profile'; first?: boolean } | { kind: 'plan'; type?: PlanType } | { kind: 'notices' } | { kind: 'contest'; id: string } | { kind: 'contestPrefs' } | null;

function Shell({ sheet, setSheet }: { sheet: Sheet; setSheet: (s: Sheet) => void }) {
  const { profile, briefing, apps, feed } = useStore();
  const todo = feed.filter((x) => apps[x.policy.id]?.stage === 'docs').length;
  const [tab, setTab] = useState<Tab>('today');
  const [filter, setFilter] = useState<string>();
  // 탭 바를 누른 지점. 화면이 바뀐 직후 그 지점에서 원형으로 퍼지게 한다.
  const press = useRef<{ x: number; y: number } | null>(null);
  const reveal = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const point = reveal.current;
    reveal.current = null;
    const screen = document.querySelector<HTMLElement>('main.screen');
    if (point && screen) revealFrom(screen, point);
  }, [tab]);

  const go = (t: Tab, f?: string) => {
    if (t !== tab) briefing.stop();
    setFilter(f);
    setTab(t);
  };
  const close = () => setSheet(null);

  if (!profile) {
    return (
      <>
        <Welcome start={() => setSheet({ kind: 'profile', first: true })} />
        {sheet?.kind === 'profile' && <ProfileSheet first onClose={close} />}
      </>
    );
  }
  return (
    <>
      {tab === 'today' && <Today go={go} bell={() => setSheet({ kind: 'notices' })} editProfile={() => setSheet({ kind: 'profile' })} />}
      {tab === 'benefits' && <Benefits key={filter} initial={filter} />}
      {tab === 'contests' && <Contests openContest={(id) => setSheet({ kind: 'contest', id })} editPrefs={() => setSheet({ kind: 'contestPrefs' })} />}
      {tab === 'future' && <Future addPlan={(type) => setSheet({ kind: 'plan', type })} />}
      {tab === 'me' && <Me editProfile={() => setSheet({ kind: 'profile' })} addPlan={() => setSheet({ kind: 'plan' })} goBenefits={() => go('benefits')} />}
      <nav className="tabbar" aria-label="주요 메뉴">
        {TABS.map((t) => (
          <button key={t.id} type="button" className="tab" aria-current={tab === t.id ? 'page' : undefined}
            onPointerDown={(e) => { press.current = { x: e.clientX, y: e.clientY }; }}
            onClick={(e) => {
              // 키보드로 누르면 좌표가 없으니 버튼 한가운데에서 퍼지게 한다.
              const box = e.currentTarget.getBoundingClientRect();
              const from = e.detail === 0 || !press.current ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : press.current;
              press.current = null;
              if (t.id !== tab) reveal.current = from;
              go(t.id);
            }}>
            <Icon name={t.icon} />
            {t.label}
            {t.id === 'me' && todo > 0 && <span className="badge-n" aria-label={`서류 준비 중인 신청 ${todo}건`}>{todo}</span>}
          </button>
        ))}
      </nav>
      {sheet?.kind === 'policy' && <PolicySheet key={sheet.id} id={sheet.id} onClose={close} onEditProfile={() => setSheet({ kind: 'profile' })} />}
      {sheet?.kind === 'contest' && <ContestSheet key={sheet.id} id={sheet.id} onClose={close} onEditProfile={() => setSheet({ kind: 'profile' })} />}
      {sheet?.kind === 'contestPrefs' && <ContestPrefsSheet onClose={close} />}
      {sheet?.kind === 'profile' && <ProfileSheet onClose={close} />}
      {sheet?.kind === 'plan' && <PlanSheet initial={sheet.type} onClose={close} />}
      {sheet?.kind === 'notices' && <NoticesSheet onClose={close} />}
    </>
  );
}

export function App() {
  const [sheet, setSheet] = useState<Sheet>(null);
  const openPolicy = useCallback((id: string) => setSheet({ kind: 'policy', id }), []);
  return (
    <div className="app">
      <StoreProvider openPolicy={openPolicy}>
        <Shell sheet={sheet} setSheet={setSheet} />
      </StoreProvider>
      <Splash />
    </div>
  );
}
