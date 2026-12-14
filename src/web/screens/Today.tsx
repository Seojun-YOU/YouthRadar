import { useState } from 'react';
import { koDate, koWeekday } from '../../shared/dates.ts';
import { focus } from '../../shared/interest.ts';
import { CalendarAll, MeAvatar, MeLine, Empty, Group, PolicyList, Screen, Section, Sheet } from '../components/ui.tsx';
import { Icon } from '../icons.tsx';
import { isRelevant, useStore, type Notice } from '../store.tsx';

export type Tab = 'today' | 'benefits' | 'contests' | 'future' | 'me';

function BriefingCard() {
  const { briefing: b, source, ai } = useStore();
  const started = b.index >= 0;
  const [full, setFull] = useState(false);
  const cur = Math.max(b.index, 0);
  const shown = full ? b.lines.map((line, i) => ({ line, i })) : [{ line: b.lines[cur], i: cur }];
  return (
    <section className="brief" data-playing={b.playing} data-started={started} aria-label="1분 브리핑">
      <div className="brief-top">
        <button type="button" className="play" onClick={b.toggle} aria-label={b.playing ? '일시정지' : started ? '이어서 듣기' : '1분 브리핑 듣기'}>
          <Icon name={b.playing ? 'pause' : 'play'} />
        </button>
        <div>
          <h2>1분 브리핑</h2>
          <p className="meta">{b.playing ? '읽어 드리는 중' : `약 ${b.seconds}초`}{ai && source.ai ? ' · AI가 다듬었어요' : ''}</p>
        </div>
        <span className="wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      </div>
      <ol className="script">
        {shown.map(({ line, i }) => (
          <li key={i}>
            <button type="button" aria-current={i === b.index} onClick={() => b.jump(i)}>{line}</button>
          </li>
        ))}
      </ol>
      <button type="button" className="more" aria-expanded={full} onClick={() => setFull(!full)}>{full ? '대본 접기' : `전체 대본 보기 (${b.lines.length}문장)`}</button>
      {started && (
        <div className="brief-ctl">
          <button type="button" aria-label="이전 문장" disabled={b.index === 0} onClick={() => b.jump(b.index - 1)}><Icon name="prev" size={22} /></button>
          <button type="button" aria-label="다음 문장" onClick={() => b.jump(b.index + 1)}><Icon name="next" size={22} /></button>
          <button type="button" aria-label="처음으로" onClick={b.stop} style={{ marginLeft: 'auto', fontSize: 15 }}>끝내기</button>
        </div>
      )}
      {b.silent && <p className="note">이 기기에 한국어 음성이 없어서 글로 보여 드려요. 설정 앱에서 한국어 음성을 내려받으면 소리로 들을 수 있어요.</p>}
    </section>
  );
}

export function NoticesSheet({ onClose }: { onClose: () => void }) {
  const { notices, seen, update, openPolicy } = useStore();
  const kindLabel = { deadline: '마감', new: '신규', change: '변경', missed: '마감' } as const;
  const open = (n: Notice) => {
    update((s) => ({ seen: [...new Set([...s.seen, n.id])] }));
    onClose();
    openPolicy(n.policyId);
  };
  return (
    <Sheet title="알림" onClose={onClose} right={notices.some((n) => !seen.includes(n.id)) && <button type="button" className="link" onClick={() => update({ seen: notices.map((n) => n.id) })}>모두 읽음</button>}>
      {notices.length === 0 ? <Empty title="새 소식이 없어요">새 정책이 올라오거나 마감이 가까워지면 여기에 알려 드려요.</Empty> : (
        <Group>
          {notices.map((n) => (
            <button key={n.id} type="button" className="row" onClick={() => open(n)}>
              {!seen.includes(n.id) ? <span className="new-dot" role="img" aria-label="안 읽음" /> : <span style={{ width: 8 }} />}
              <span className="grow">
                <span className="sub" style={{ display: 'block', marginTop: 0 }}>{kindLabel[n.kind]} · {n.title}</span>
                <span className="title" style={{ display: 'block' }}>{n.body}</span>
              </span>
              <span className="chev"><Icon name="chevron" size={14} /></span>
            </button>
          ))}
        </Group>
      )}
      <CalendarAll />
    </Sheet>
  );
}

const NOTICE_KIND = {
  deadline: { label: '마감', icon: 'clock' },
  new: { label: '신규', icon: 'sparkle' },
  change: { label: '변경', icon: 'warning' },
  missed: { label: '마감', icon: 'calendar' },
} as const;

/** 안 읽은 알림 중 가장 중요한 것을 오늘 화면 맨 위에 바로 보여 준다. 알림 시트는 전체 보기용이다. */
function NoticeStrip({ all }: { all: () => void }) {
  const { notices, seen, update, openPolicy } = useStore();
  const unread = notices.filter((n) => !seen.includes(n.id));
  if (notices.length === 0) return null;
  if (unread.length === 0) {
    return (
      <section className="notice-strip" aria-label="알림">
        <button type="button" className="notice-head" onClick={all}>
          <span><Icon name="bell" size={16} /> 새 알림이 없어요</span>
          <span className="notice-all">지난 알림 보기 <Icon name="chevron" size={12} /></span>
        </button>
      </section>
    );
  }
  const top = unread.slice(0, 2);
  const open = (n: Notice) => {
    update((s) => ({ seen: [...new Set([...s.seen, n.id])] }));
    openPolicy(n.policyId);
  };
  return (
    <section className="notice-strip" aria-label="새 알림">
      <button type="button" className="notice-head" onClick={all}>
        <span><Icon name="bell" size={16} /> 새 알림 <b>{unread.length}</b></span>
        <span className="notice-all">전체 보기 <Icon name="chevron" size={12} /></span>
      </button>
      {top.map((n) => (
        <button key={n.id} type="button" className="notice" data-k={n.kind} onClick={() => open(n)}>
          <span className="notice-ico"><Icon name={NOTICE_KIND[n.kind].icon} size={18} /></span>
          <span className="grow">
            <span className="notice-title">{NOTICE_KIND[n.kind].label} · {n.title}</span>
            <span className="notice-body">{n.body}</span>
          </span>
          <span className="chev"><Icon name="chevron" size={14} /></span>
        </button>
      ))}
    </section>
  );
}

export function Today({ go, bell, editProfile }: { go: (t: Tab, filter?: string) => void; bell: () => void; editProfile: () => void }) {
  const { feed: all, today, source, apps } = useStore();
  const myApps = all.filter((x) => apps[x.policy.id]).length;
  const feed = focus(all);
  const hidden = all.length - feed.length;
  const by = (b: string) => feed.filter((x) => x.bucket === b);
  const now = by('now'), maybe = by('maybe'), future = by('future'), missed = by('missed').filter((x) => !['applied', 'won', 'lost'].includes(apps[x.policy.id]?.stage ?? ''));
  const soon = [...now, ...maybe].filter((x) => x.timing.state === 'open' && x.timing.daysLeft! <= 14).slice(0, 5);
  const fresh = feed.filter((x) => isRelevant(x) && x.bucket !== 'missed' && (x.isNew || x.policy.changes?.some((c) => c.date <= today && Date.parse(today) - Date.parse(c.date) <= 14 * 86_400_000))).slice(0, 4);
  const STAT_ICON = { now: 'check', maybe: 'warning', future: 'clock' } as const;
  const stat = (k: 'now' | 'maybe' | 'future', n: number, label: string) => (
    <button type="button" data-k={k} onClick={() => go('benefits', k)} aria-label={`${label} ${n}건`}><i className="stat-ico"><Icon name={STAT_ICON[k]} size={18} /></i><b>{n}</b><span>{label}</span></button>
  );

  return (
    <Screen
      title="YouthRadar" brand navSub={`${koDate(today)} ${koWeekday(today)}`} subtitle={`오늘 · ${koDate(today)} ${koWeekday(today)}`} aside={<MeAvatar edit={editProfile} />} meta={<MeLine edit={editProfile} />}
    >
      <NoticeStrip all={bell} />
      <BriefingCard />
      {myApps > 0 && (
        <Section><Group><button type="button" className="row" onClick={() => go('me')}><span className="grow title">내 신청 {myApps}건 보기</span><span className="chev"><Icon name="chevron" size={14} /></span></button></Group></Section>
      )}
      <div className="stats">{stat('now', now.length, '신청 가능')}{stat('maybe', maybe.length, '확인 필요')}{stat('future', future.length, '앞으로 열려요')}</div>

      {soon.length > 0 && <Section title="곧 마감돼요"><PolicyList items={soon} /></Section>}
      {missed.length > 0 && (
        <Section title="최근 마감 · 7일" footer="마감 후 7일까지만, 아직 신청하지 않은 정책만 보여 드려요. 눌러서 다음 모집 여부를 확인해 보세요.">
          <PolicyList items={missed} sub={(x) => x.policy.benefit} />
        </Section>
      )}
      {fresh.length > 0 && <Section title="새로 올라왔거나 바뀌었어요"><PolicyList items={fresh} sub={(x) => x.policy.changes?.[0] ? `${x.policy.changes[0].what}: ${x.policy.changes[0].to}` : x.policy.benefit} /></Section>}
      {soon.length + missed.length + fresh.length === 0 && <Empty title="오늘은 급한 게 없어요">전체 혜택 탭에서 신청할 수 있는 정책을 둘러보세요.</Empty>}

      {hidden > 0 && <p className="hint" style={{ textAlign: 'center', paddingTop: 12 }}>관심 분야 밖 {hidden}건은 혜택 탭에 따로 모아 뒀어요</p>}
      <p className="hint" style={{ textAlign: 'center', paddingTop: 20 }}>
        {source.mode === 'live' ? `공공 데이터 ${source.policies.length}건 · ${koDate(source.updatedAt)} 수집` : `내장 정책 ${source.policies.length}건 · ${koDate(source.updatedAt)} 조사`}
        {' · '}정확한 내용은 공고에서 확인하세요
      </p>
    </Screen>
  );
}
