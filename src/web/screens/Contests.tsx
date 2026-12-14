import { useMemo, useState } from 'react';
import { contests, CONTESTS_DATE } from '../../data/contests.ts';
import { buildContests, contestReminders, contestWhy, prizeHeadline, FIELD_LABEL, FIELDS, JOB_LABEL, JOBS, type ContestItem } from '../../shared/contests.ts';
import { koDate } from '../../shared/dates.ts';
import { periodText } from '../../shared/diff.ts';
import { evaluate } from '../../shared/eligibility.ts';
import { timingOf } from '../../shared/feed.ts';
import type { Check, ContestField, JobGoal } from '../../shared/types.ts';
import { Badge, Empty, Group, Screen, Section, Sheet } from '../components/ui.tsx';
import { Icon, type IconName } from '../icons.tsx';
import { addAllToCalendar } from '../ics.ts';
import { useStore } from '../store.tsx';

const MARK = { pass: 'check', fail: 'x', unknown: 'question' } as const;
const MARK_LABEL = { pass: '충족', fail: '해당 안 됨', unknown: '확인 필요' } as const;
const GRADE = { official: '공공기관 자료', press: '언론 보도', secondary: '2차 정리 자료' } as const;
/** 분야별 대체 그림의 아이콘(포스터가 없을 때) */
const FIELD_ICON: Record<ContestField, IconName> = {
  idea: 'sparkle', design: 'edit', tech: 'radar', marketing: 'bell', writing: 'book', startup: 'briefcase', policy: 'shield', science: 'ring', art: 'ticket',
};

const STATUS_LABEL = { open: '참여 가능', maybe: '확인 필요', soon: '접수 전' } as const;

/** 2열 카드: 위에 포스터(없거나 안 열리면 대체 그림), 아래에 공모전 이름·주최·마감. 누르면 상세 시트가 열린다. */
function ContestCard({ x, open }: { x: ContestItem; open: () => void }) {
  const [failed, setFailed] = useState(false);
  const [wide, setWide] = useState(false);
  const c = x.contest;
  const hot = x.timing.state === 'open' && (x.timing.daysLeft ?? 99) <= 3;
  const head = prizeHeadline(c.prize);
  const status = x.status === 'soon' ? '접수 전' : x.status === 'maybe' ? '확인 필요' : '';
  const label = `${c.name}, ${c.org}, ${x.timing.label}${status ? `, ${status}` : ''}`;
  return (
    <button type="button" className="ccard" onClick={open} aria-label={label}>
      <span className="cposter">
        {c.image && !failed ? (
          <img src={c.image.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" data-wide={wide} onLoad={(e) => setWide(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight * 1.1)} onError={() => setFailed(true)} />
        ) : (
          <span className="cposter-empty" data-f={c.fields[0]}>
            <Icon name={FIELD_ICON[c.fields[0] ?? 'idea']} size={26} />
            {head && <b>{head}</b>}
            <small>{c.fields.slice(0, 2).map((f) => FIELD_LABEL[f]).join(' · ')}</small>
          </span>
        )}
        <span className="dday cdday" data-hot={hot}>{x.timing.label}</span>
      </span>
      <span className="cbody">
        <span className="cname">{c.name}</span>
        <span className="corg">{c.org}</span>
        {status && <span className="cstatus">{status}</span>}
      </span>
    </button>
  );
}

export function Contests({ openContest, editPrefs }: { openContest: (id: string) => void; editPrefs: () => void }) {
  const { profile, today, confirmed } = useStore();
  const groups = useMemo(() => (profile ? buildContests(contests, profile, today, confirmed) : undefined), [profile, today, confirmed]);
  if (!profile || !groups) return null;
  const total = groups.job.length + groups.interest.length + groups.other.length;
  const picked = (profile.contestFields ?? []).length > 0 || !!profile.goalJob;
  const summary = [
    profile.goalJob ? `목표 직무 ${JOB_LABEL[profile.goalJob]}` : '',
    (profile.contestFields ?? []).length ? `관심 ${(profile.contestFields ?? []).map((f) => FIELD_LABEL[f]).join('·')}` : '',
  ].filter(Boolean).join(' · ');
  const list = (items: ContestItem[]) => <div className="cgrid">{items.map((x) => <ContestCard key={x.contest.id} x={x} open={() => openContest(x.contest.id)} />)}</div>;
  return (
    <Screen title="공모전" subtitle={`내가 참여할 수 있는 공모전 ${total}개`}>
      <div style={{ padding: '0 24px 12px' }}>
        <button type="button" className="me-line" onClick={editPrefs} aria-label="공모전 관심 분야와 목표 직무 정하기">
          <span>{picked ? summary : '관심 분야와 목표 직무를 정해 보세요'}</span><Icon name="chevron" size={12} />
        </button>
      </div>
      {total === 0 ? (
        <Empty title="지금 참여할 수 있는 공모전이 없어요">
          {groups.hidden > 0 ? '나이나 학생 조건이 맞지 않거나 마감된 공모전만 남았어요.' : '새 공모전이 확인되면 여기에 보여 드려요.'}
        </Empty>
      ) : (
        <>
          {groups.job.length > 0 && <Section title={`목표 직무와 같은 분야 · ${groups.job.length}건`}>{list(groups.job)}</Section>}
          {groups.interest.length > 0 && <Section title={`관심 분야 · ${groups.interest.length}건`}>{list(groups.interest)}</Section>}
          {groups.other.length > 0 && (
            <Section
              title={picked && groups.other.length < total ? `그 밖에 참여할 수 있어요 · ${groups.other.length}건` : `참여할 수 있어요 · ${groups.other.length}건`}
              footer={!picked ? '관심 분야와 목표 직무를 정하면 내게 맞는 공모전을 먼저 보여 드려요.' : undefined}
            >
              {list(groups.other)}
            </Section>
          )}
          {groups.hidden > 0 && <p className="hint" style={{ paddingTop: 16 }}>나이나 학생 조건이 맞지 않거나 마감된 공모전 {groups.hidden}개는 숨겼어요.</p>}
        </>
      )}
      <p className="hint" style={{ textAlign: 'center', paddingTop: 20 }}>공모전은 {koDate(CONTESTS_DATE)}에 공식 공고를 직접 확인한 {contests.length}건이에요 · 마감일과 조건은 공고에서 꼭 다시 확인하세요</p>
    </Screen>
  );
}

/** 공식 공고의 포스터. 원본 주소를 그대로 불러오고, 안 열리면 공고에서 보라고 안내한다. 눌러서 원본을 크게 볼 수 있다. */
function Poster({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="section">
      <h3>포스터</h3>
      {failed ? (
        <Group><div className="row"><span className="grow sub" style={{ marginTop: 0 }}>포스터를 불러오지 못했어요. 아래 공고 페이지에서 확인해 주세요.</span></div></Group>
      ) : (
        <a className="poster" href={url} target="_blank" rel="noreferrer noopener" aria-label={`${name} 포스터 크게 보기`}>
          <img src={url} alt={`${name} 공모전 포스터`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        </a>
      )}
      <p className="hint">주최 측이 공고에 올린 포스터예요. 눌러서 크게 볼 수 있어요.</p>
    </div>
  );
}

export function ContestSheet({ id, onClose, onEditProfile }: { id: string; onClose: () => void; onEditProfile: () => void }) {
  const { profile, today, confirmed, update } = useStore();
  const c = contests.find((x) => x.id === id);
  if (!c || !profile) return <Sheet title="공모전" onClose={onClose}><p className="empty">공모전을 찾을 수 없어요. 목록이 새로 바뀌었을 수 있어요.</p></Sheet>;
  const done = confirmed[c.id] ?? [];
  const timing = timingOf(c, today);
  const evaluation = evaluate(c, profile, today, done);
  const failed = evaluation.checks.some((x) => x.state === 'fail');
  const unknown = evaluation.checks.some((x) => x.state === 'unknown');
  const closed = timing.state === 'closed';
  const x = buildContests([c], profile, today, confirmed);
  const item = [...x.job, ...x.interest, ...x.other][0];
  const why = item ? contestWhy(item, profile) : undefined;
  const calendar = item && !failed ? contestReminders([item]) : [];
  const toggleConfirm = (label: string) =>
    update((s) => {
      const cur = s.confirmed[c.id] ?? [];
      return { confirmed: { ...s.confirmed, [c.id]: cur.includes(label) ? cur.filter((y) => y !== label) : [...cur, label] } };
    });
  const checkLabel = (k: Check) => `${k.label}, ${MARK_LABEL[k.state]}${k.detail ? `, ${k.detail}` : ''}`;
  return (
    <Sheet title="공모전" onClose={onClose}>
      <div className="hero">
        <div className="badges">
          {closed ? <span className="badge" data-k="none">마감됐어요</span> : failed ? <span className="badge" data-k="none">참여 조건이 안 맞아요</span> : <Badge kind={unknown || timing.state !== 'open' ? 'maybe' : 'now'}>{timing.state === 'upcoming' || timing.state === 'expected' ? '접수 전' : unknown ? '확인 필요' : STATUS_LABEL.open}</Badge>}
          {timing.state === 'open' && <span className="dday" data-hot={timing.daysLeft! <= 3}>{timing.label}</span>}
        </div>
        <h1>{c.name}</h1>
        <p className="org">{c.org} · {c.fields.map((f) => FIELD_LABEL[f]).join('·')}</p>
      </div>
      <div className="section">
        <Group>
          {c.prize && <div className="row"><span className="grow"><span className="sub" style={{ marginTop: 0 }}>상금·혜택</span><span className="title" style={{ display: 'block' }}>{c.prize}</span></span></div>}
          <div className="row"><span className="grow"><span className="sub" style={{ marginTop: 0 }}>접수 기간</span><span className="title" style={{ display: 'block' }}>{c.period.kind === 'range' ? `${koDate(c.period.start ?? c.period.end)}${c.period.start ? ` ~ ${koDate(c.period.end)}` : ''}${c.period.start ? '' : '까지'}` : periodText(c.period)}</span></span></div>
          {c.target && <div className="row"><span className="grow"><span className="sub" style={{ marginTop: 0 }}>참가 대상</span><span className="title" style={{ display: 'block' }}>{c.target}</span></span></div>}
          {c.summary && <div className="row"><span className="grow sub" style={{ marginTop: 0, color: 'var(--label)' }}>{c.summary}</span></div>}
        </Group>
        {c.note && <p className="hint">{c.note}</p>}
      </div>
      {c.image && <Poster url={c.image.url} name={c.name} />}
      {why && <div className="section"><h3>내 관심과 이어져요</h3><Group><div className="row"><span className="grow">{why}</span></div></Group><p className="hint">직무와 분야를 맞춰 본 것이고, 입상이 채용에 유리하다는 뜻은 아니에요.</p></div>}
      <div className="section">
        <h3>내가 참여할 수 있을까요</h3>
        {evaluation.checks.length === 0 ? (
          <Group><div className="row"><span className="grow">공개된 제한 조건이 없어요.</span></div></Group>
        ) : (
          <Group>
            {evaluation.checks.map((k) => {
              const confirmable = k.key.startsWith('confirm:');
              const on = done.includes(k.label);
              const body = (
                <>
                  <span className={confirmable ? 'mark box' : 'mark'} data-s={k.state} data-on={on}>{(!confirmable || on) && <Icon name={confirmable ? 'check' : MARK[k.state]} />}</span>
                  <span className="grow">
                    <span className="title" style={{ display: 'block' }}>{k.label}</span>
                    <span className="sub" style={{ display: 'block' }}>{confirmable ? (on ? '직접 확인했어요' : '직접 확인하고 눌러 주세요') : k.detail}</span>
                  </span>
                </>
              );
              if (confirmable) return <button key={k.key} type="button" role="checkbox" aria-checked={on} aria-label={checkLabel(k)} className="row check" onClick={() => toggleConfirm(k.label)}>{body}</button>;
              if (k.state === 'unknown') return <button key={k.key} type="button" aria-label={`${checkLabel(k)}. 내 정보 입력하기`} className="row check" onClick={onEditProfile}>{body}<span className="chev"><Icon name="chevron" size={14} /></span></button>;
              return <div key={k.key} className="row check" role="group" aria-label={checkLabel(k)}>{body}</div>;
            })}
          </Group>
        )}
        <p className="hint">판단은 앱의 규칙으로 해요. 팀 구성·제출물 같은 세부 조건은 공고에서 꼭 확인하세요.</p>
      </div>
      <div className="stack">
        {calendar.length > 0 && <button type="button" className="btn soft" onClick={() => addAllToCalendar(calendar, c.id)}><Icon name="calendar" size={18} />{calendar.some((r) => r.kind === 'start') ? '접수 시작·마감 알림을 캘린더에 담기' : '마감 알림을 캘린더에 담기'}</button>}
        <a className={closed ? 'btn plain' : 'btn'} href={c.applyUrl} target="_blank" rel="noreferrer noopener"><Icon name="chevron" size={18} />{closed ? '공고 페이지 열기' : '공고 보고 참가하기'}</a>
      </div>
      <p className="hint" style={{ textAlign: 'center' }}>
        출처 <a className="src-link" href={c.source.url} target="_blank" rel="noreferrer noopener" style={{ color: 'var(--blue)' }}>{c.source.name}</a> ({GRADE[c.source.grade]}) · {koDate(c.checkedAt)} 확인
      </p>
    </Sheet>
  );
}

export function ContestPrefsSheet({ onClose }: { onClose: () => void }) {
  const { profile, update } = useStore();
  if (!profile) return null;
  const fields = profile.contestFields ?? [];
  const save = (patch: { contestFields?: ContestField[]; goalJob?: JobGoal | undefined }) => update((s) => (s.profile ? { profile: { ...s.profile, ...patch } } : {}));
  const toggleField = (f: ContestField) => save({ contestFields: fields.includes(f) ? fields.filter((x) => x !== f) : [...fields, f] });
  const pickJob = (j: JobGoal) => save({ goalJob: profile.goalJob === j ? undefined : j });
  return (
    <Sheet title="공모전 관심" onClose={onClose}>
      <div className="section">
        <h3>관심 분야</h3>
        <div className="chips" role="group" aria-label="관심 분야">
          {FIELDS.map((f) => <button key={f} type="button" className="pill" aria-pressed={fields.includes(f)} onClick={() => toggleField(f)}>{FIELD_LABEL[f]}</button>)}
        </div>
        <p className="hint">여러 개를 고를 수 있어요. 고른 분야의 공모전을 먼저 보여 드려요.</p>
      </div>
      <div className="section">
        <h3>목표 직무</h3>
        <div className="chips" role="radiogroup" aria-label="목표 직무">
          {JOBS.map((j) => <button key={j} type="button" role="radio" aria-checked={profile.goalJob === j} className="pill" aria-pressed={profile.goalJob === j} onClick={() => pickJob(j)}>{JOB_LABEL[j]}</button>)}
        </div>
        <p className="hint">같은 분야의 공모전을 가장 위에 보여 드려요. 다시 누르면 선택이 풀려요. 이 정보는 이 기기에만 저장돼요.</p>
      </div>
      <div className="stack"><button type="button" className="btn" onClick={onClose}>완료</button></div>
    </Sheet>
  );
}
