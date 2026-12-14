import { useMemo, useState, type ReactNode } from 'react';
import { koDate, koMonth } from '../../shared/dates.ts';
import { buildTimeline, planName } from '../../shared/feed.ts';
import { groupByChapter, MAIN_LABEL, type Main } from '../../shared/chapters.ts';
import { focus } from '../../shared/interest.ts';
import type { Bucket, PlanType } from '../../shared/types.ts';
import { collectNow } from '../api.ts';
import { CalendarAll, Empty, MeAvatar, MeLine, Group, Pills, PolicyList, PolicyRow, Screen, Section, Segmented, Switch } from '../components/ui.tsx';
import { Icon } from '../icons.tsx';
import { STAGES, useStore } from '../store.tsx';

const FILTERS: { id: Bucket; label: string }[] = [
  { id: 'now', label: '신청 가능' }, { id: 'maybe', label: '조건부' }, { id: 'future', label: '앞으로' }, { id: 'missed', label: '최근 마감' }, { id: 'none', label: '해당 없음' },
];

export function Benefits({ initial }: { initial?: string }) {
  const { feed, profile } = useStore();
  const [main, setMain] = useState<Main | 'all'>('all');
  const [filter, setFilter] = useState<Bucket>((FILTERS.find((f) => f.id === initial)?.id) ?? 'now');
  const [q, setQ] = useState('');
  const count = (b: Bucket) => focus(feed).filter((x) => x.bucket === b).length;
  const needle = q.trim().toLowerCase();
  const matches = feed.filter((x) => (needle ? `${x.policy.name} ${x.policy.org} ${x.policy.benefit}`.toLowerCase().includes(needle) : x.bucket === filter));
  const shown = needle ? matches : matches.filter((x) => !x.offTopic);
  const off = needle ? [] : matches.filter((x) => x.offTopic);
  const groups = profile ? groupByChapter(shown, profile) : [];
  const picked = main === 'all' || !groups.some((g) => g.main === main) ? 'all' : main;
  const chosen = groups.find((g) => g.main === picked);
  const hint: Record<Bucket, string> = {
    now: '지금 신청할 수 있고, 입력한 정보로 모든 조건이 맞아요.',
    maybe: '조건에 걸리는 게 없지만, 모르는 항목이나 직접 확인할 조건이 남아 있어요.',
    future: '지금은 아니지만 나이, 계획, 접수 일정 때문에 앞으로 열려요.',
    missed: '최근 7일 안에 마감된 정책이에요. 다음 모집을 확인해 보세요.',
    none: '지금 조건으로는 대상이 아니에요.', hidden: '',
  };
  return (
    <Screen title="혜택" subtitle={`내 조건으로 ${feed.length}개 정책을 살펴봤어요`}>
      <label className="search"><Icon name="search" size={18} /><input type="search" placeholder="정책, 기관 검색" value={q} onChange={(e) => setQ(e.target.value)} aria-label="정책 검색" /></label>
      {!needle && (
        <Pills label="분류">
          {FILTERS.map((f) => <button key={f.id} type="button" className="pill" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}<small>{count(f.id)}</small></button>)}
        </Pills>
      )}
      {!needle && <p className="hint" style={{ paddingTop: 8 }}>{hint[filter]}</p>}
      {!needle && groups.length > 1 && (
        <Pills label="인생 챕터" style={{ paddingTop: 0 }}>
          <button type="button" className="pill" aria-pressed={picked === 'all'} onClick={() => setMain('all')}>전체<small>{shown.length}</small></button>
          {groups.map((g) => <button key={g.main} type="button" className="pill" aria-pressed={picked === g.main} onClick={() => setMain(g.main)}>{MAIN_LABEL[g.main]}<small>{g.total}</small></button>)}
        </Pills>
      )}
      {needle || !shown.length ? (
        <Section>
          {shown.length ? <PolicyList items={shown} /> : <Empty title={needle ? '찾는 정책이 없어요' : '여기엔 아직 없어요'}>{needle ? '다른 단어로 검색해 보세요. 마감 8일이 지난 정책은 보이지 않아요.' : '다른 분류를 눌러 보세요.'}</Empty>}
        </Section>
      ) : picked === 'all' ? (
        groups.map((g) => <Section key={g.main} title={`${MAIN_LABEL[g.main]} · ${g.total}건`}><PolicyList items={g.subs.flatMap((s) => s.items)} /></Section>)
      ) : (
        chosen?.subs.map((s) => <Section key={s.sub} title={`${s.sub} · ${s.items.length}건`}><PolicyList items={s.items} /></Section>)
      )}
      {off.length > 0 && (
        <Section title={`관심 분야 밖 · ${off.length}건`} footer="내 정보에서 정한 관심 분야가 아니라 오늘 화면·브리핑·알림에서는 빼 뒀어요.">
          <PolicyList items={off} />
        </Section>
      )}
    </Screen>
  );
}

const PLAN_ICON = { job: 'briefcase', military: 'shield', move: 'house', marriage: 'ring', custom: 'calendar' } as const;

export function Future({ addPlan }: { addPlan: (t?: PlanType) => void }) {
  const { feed, profile, today, update, openPolicy } = useStore();
  const timeline = useMemo(() => (profile ? buildTimeline(focus(feed), profile, today) : []), [feed, profile, today]);
  const months = [...new Set(timeline.map((t) => t.date.slice(0, 7)))];
  const plans = profile?.plans.filter((p) => p.date > today) ?? [];
  const remove = (id: string) => update((s) => (s.profile ? { profile: { ...s.profile, plans: s.profile.plans.filter((p) => p.id !== id) } } : {}));
  const label = planName;

  return (
    <Screen title="미래" subtitle="계획을 넣으면 열리고 닫히는 혜택을 미리 알려 드려요">
      <Section title="내 계획" aside={<button type="button" className="add-circle" aria-label="계획 추가" onClick={() => addPlan()}><Icon name="plus" /></button>}>
        {plans.length === 0 ? (
          <Group>
            {(['job', 'military', 'move', 'marriage'] as const).map((t) => (
              <button key={t} type="button" className="row" onClick={() => addPlan(t)}>
                <Icon name={PLAN_ICON[t]} /><span className="grow title">{({ job: '취업', military: '입대', move: '이사', marriage: '결혼' } as const)[t]} 계획 추가</span><span className="chev"><Icon name="chevron" size={14} /></span>
              </button>
            ))}
            <button type="button" className="row" onClick={() => addPlan('custom')}>
              <Icon name="calendar" /><span className="grow title">직접 계획 만들기</span><span className="chev"><Icon name="chevron" size={14} /></span>
            </button>
          </Group>
        ) : (
          <Group>
            {plans.map((p) => (
              <div key={p.id} className="row">
                <Icon name={PLAN_ICON[p.type]} />
                <span className="grow"><span className="title" style={{ display: 'block' }}>{label(p)}{p.type === 'move' ? ` · ${p.sido ?? ''} ${p.sigungu ?? ''}` : p.type === 'job' ? (p.jobKind === 'corp' ? ' · 중견·대기업' : ' · 중소기업') : ''}</span><span className="sub" style={{ display: 'block' }}>{koDate(p.date)} 예정</span></span>
                <button type="button" className="link" onClick={() => remove(p.id)} aria-label={`${label(p)} 계획 삭제`}>삭제</button>
              </div>
            ))}
          </Group>
        )}
      </Section>

      <Section title="앞으로 24개월" footer="나이는 생일을 기준으로, 계획은 예정일에 이뤄진다고 보고 계산해요. 소득은 취업·결혼 뒤에는 알 수 없어서 조건부로 보여요.">
        {timeline.length === 0 ? <Empty title="아직 바뀔 게 없어요">계획을 추가하거나 나이가 바뀌는 시점이 가까워지면 여기에 나타나요.</Empty> : (
          <ol className="tl">
            {months.map((m) => (
              <li key={m} style={{ padding: 0 }}>
                <div className="tl-month" role="heading" aria-level={4}>{koMonth(`${m}-01`)}</div>
                <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  {timeline.filter((t) => t.date.startsWith(m)).map((t, i) => (
                    <li key={i} data-k={t.kind} style={{ position: 'relative', padding: '0 0 14px 34px' }}>
                      <span className="dot" aria-hidden="true"><Icon name={t.kind === 'plan' ? 'calendar' : t.kind === 'gain' ? 'plus' : 'clock'} /></span>
                      <span className="when">{koDate(t.date)} · {t.kind === 'plan' ? '내 계획' : t.kind === 'gain' ? '새로 열려요' : '곧 대상에서 빠져요'}</span>
                      {t.policyId ? <button type="button" className="what" onClick={() => openPolicy(t.policyId!)}>{t.title}</button> : <span className="what" style={{ display: 'block' }}>{t.title}</span>}
                      <span className="why" style={{ display: 'block' }}>{t.detail}</span>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </Screen>
  );
}

/** 내 정보 맨 위에 모이는 신청 현황. 상세 화면에서 신청 상태를 바꾸면 여기에 쌓인다. */
function Applications({ goBenefits }: { goBenefits: () => void }) {
  const { feed, apps, openPolicy } = useStore();
  const rows = feed.filter((x) => apps[x.policy.id]);
  const total = (id: string, n: number) => `서류 ${apps[id].docs.length}/${n}`;
  if (rows.length === 0) {
    return (
      <Section title="내 신청">
        <Group>
          <div className="row"><span className="grow"><span className="title" style={{ display: 'block' }}>관리 중인 신청이 없어요</span><span className="sub" style={{ display: 'block' }}>혜택을 열어 '신청 상태'를 고르거나 서류를 체크하면 여기에 모여요.</span></span></div>
          <button type="button" className="row" onClick={goBenefits}><span className="grow title" style={{ color: 'var(--blue-text)' }}>혜택 보러 가기</span><span className="chev"><Icon name="chevron" size={14} /></span></button>
        </Group>
      </Section>
    );
  }
  return (
    <>
      {STAGES.map((st) => {
        const items = rows.filter((x) => apps[x.policy.id].stage === st.id);
        if (!items.length) return null;
        return (
          <Section key={st.id} title={`내 신청 · ${st.label} ${items.length}`}>
            <Group>
              {items.map((x) => (
                <PolicyRow key={x.policy.id} item={x} sub={`${x.policy.docs.length ? total(x.policy.id, x.policy.docs.length) + ' · ' : ''}${koDate(apps[x.policy.id].updatedAt)} 업데이트`} onOpen={() => openPolicy(x.policy.id)} />
              ))}
            </Group>
          </Section>
        );
      })}
    </>
  );
}

function Row({ label, children, sub }: { label: string; children?: ReactNode; sub?: string }) {
  return <div className="row"><span className="grow"><span className="title" style={{ display: 'block' }}>{label}</span>{sub && <span className="sub" style={{ display: 'block' }}>{sub}</span>}</span>{children}</div>;
}

export function Me({ editProfile, addPlan, goBenefits }: { editProfile: () => void; addPlan: () => void; goBenefits: () => void }) {
  const { source, setSource, ai, rate, theme, update, reset } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const refresh = () => {
    setBusy(true);
    setErr('');
    collectNow().then(setSource, (e: Error) => setErr(e.message)).finally(() => setBusy(false));
  };
  return (
    <Screen title="내 정보" aside={<MeAvatar edit={editProfile} />} meta={<MeLine edit={editProfile} />}>
      <Applications goBenefits={goBenefits} />
      <CalendarAll />
      <Section title="화면 모드">
        <Group>
          <div className="field"><Segmented label="화면 모드" value={theme} onChange={(v) => update({ theme: v })} options={[{ value: 'system', label: '시스템' }, { value: 'light', label: '라이트' }, { value: 'dark', label: '다크' }]} /></div>
        </Group>
      </Section>
      <Section title="미래 계획">
        <Group>
          <button type="button" className="row" onClick={addPlan}><Icon name="plus" /><span className="grow title">계획 추가</span></button>
        </Group>
      </Section>
      <Section title="1분 브리핑" footer={source.ai ? 'AI를 켜면 정책 이름·조건·혜택 요약과 "어떤 조건이 맞는지" 여부만 Claude로 보내요. 생년월일, 소득, 거주지 같은 내 정보 자체는 보내지 않아요.' : '지금은 AI를 쓸 수 없어서 기본 문장으로 읽어 드려요.'}>
        <Group>
          <Row label="AI가 문장 다듬기" sub={source.ai ? undefined : '지금은 쓸 수 없어요'}><Switch label="AI가 문장 다듬기" on={ai && source.ai} onChange={(v) => source.ai && update({ ai: v })} /></Row>
          <div className="field"><span className="lab">읽는 속도</span><Segmented label="읽는 속도" value={rate} onChange={(v) => update({ rate: v })} options={[{ value: 0.9, label: '느리게' }, { value: 1, label: '보통' }, { value: 1.15, label: '빠르게' }]} /></div>
        </Group>
      </Section>
      <Section title="정책 데이터" footer={source.mode === 'seed' ? '지금은 직접 조사한 정책만 보여 드려요.' : '6시간마다 자동으로 가져와요.'}>
        <Group>
          <Row label={source.mode === 'live' ? '공공 데이터 + 내장 정책' : '내장 정책'} sub={`${source.policies.length}건 · ${koDate(source.updatedAt)} 기준`} />
          {source.canCollect && <button type="button" className="row" disabled={busy} onClick={refresh}><span className="grow title" style={{ color: 'var(--blue)' }}>{busy ? '가져오는 중…' : '지금 가져오기'}</span>{busy && <span className="spin" />}</button>}
        </Group>
        {err && <p className="err">{err}</p>}
      </Section>
      <Section>
        <Group>
          {sure ? (
            <div className="row" style={{ gap: 8 }}>
              <span className="grow">모든 정보를 지울까요?</span>
              <button type="button" className="link" onClick={() => setSure(false)}>취소</button>
              <button type="button" className="link" style={{ color: 'var(--red)' }} onClick={reset}>지우기</button>
            </div>
          ) : <button type="button" className="row" onClick={() => setSure(true)}><span className="grow title" style={{ color: 'var(--red)' }}>내 정보와 신청 기록 지우기</span></button>}
        </Group>
      </Section>
    </Screen>
  );
}
