import { whyOf } from '../../shared/why.ts';
import { applyRoute } from '../../shared/apply.ts';
import { useState } from 'react';
import { koDate } from '../../shared/dates.ts';
import { periodText } from '../../shared/diff.ts';
import type { Bucket, Check, FeedItem } from '../../shared/types.ts';
import { explainPolicy, type Explanation } from '../api.ts';
import { Badge, Group, Segmented, Sheet } from '../components/ui.tsx';
import { Icon } from '../icons.tsx';
import { addToCalendar } from '../ics.ts';
import { STAGES, useStore, type Stage } from '../store.tsx';

const GRADE = { official: '공공기관 자료', press: '언론 보도', secondary: '2차 정리 자료' } as const;
const MARK = { pass: 'check', fail: 'x', unknown: 'question' } as const;
const MARK_LABEL = { pass: '충족', fail: '해당 안 됨', unknown: '확인 필요' } as const;

function Banner({ item }: { item: FeedItem }) {
  const { timing, future, bucket, policy } = item;
  if (bucket === 'missed') return <div className="banner" data-k="missed">{timing.label}에 마감됐어요. 다음 모집이 열리는지 공고를 확인해 보세요.</div>;
  if (bucket === 'future' && future) return <div className="banner" data-k="future">{koDate(future.date)}부터 신청할 수 있어요. {future.reason}.</div>;
  if (timing.state === 'upcoming' && policy.period.kind === 'range') return <div className="banner" data-k="future">{koDate(policy.period.start!)}에 접수를 시작해요.</div>;
  if (bucket === 'none') return <div className="banner" data-k="info">지금 입력한 정보로는 대상이 아니에요. 아래에서 어떤 조건이 걸리는지 볼 수 있어요.</div>;
  return null;
}

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return '링크'; } };

export function PolicySheet({ id, onClose, onEditProfile }: { id: string; onClose: () => void; onEditProfile: () => void }) {
  const { feed, source, apps, confirmed, update, today, ai } = useStore();
  const item = feed.find((x) => x.policy.id === id);
  const [ex, setEx] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; data?: Explanation; error?: string }>({ state: 'idle' });
  if (!item) return <Sheet title="정책" onClose={onClose}><p className="empty">정책을 찾을 수 없어요. 목록이 새로 바뀌었을 수 있어요.</p></Sheet>;

  const { policy: p, evaluation } = item;
  const app = apps[p.id];
  const done = confirmed[p.id] ?? [];
  const stage = app?.stage;
  const canApply = item.timing.state === 'open' || item.timing.state === 'always';

  const toggleConfirm = (label: string) =>
    update((s) => {
      const cur = s.confirmed[p.id] ?? [];
      return { confirmed: { ...s.confirmed, [p.id]: cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label] } };
    });
  const setStage = (st: Stage | 'none') =>
    update((s) => {
      const { [p.id]: _drop, ...rest } = s.apps;
      return { apps: st === 'none' ? rest : { ...rest, [p.id]: { stage: st, docs: s.apps[p.id]?.docs ?? [], updatedAt: today } } };
    });
  const toggleDoc = (d: string) =>
    update((s) => {
      const cur = s.apps[p.id] ?? { stage: 'docs' as Stage, docs: [], updatedAt: today };
      const docs = cur.docs.includes(d) ? cur.docs.filter((x) => x !== d) : [...cur.docs, d];
      return { apps: { ...s.apps, [p.id]: { ...cur, docs, updatedAt: today } } };
    });
  const ask = () => {
    setEx({ state: 'loading' });
    explainPolicy(item).then((data) => setEx({ state: 'done', data }), (e: Error) => setEx({ state: 'error', error: e.message }));
  };
  const route = applyRoute(p);
  const checkLabel = (c: Check) => `${c.label}, ${MARK_LABEL[c.state]}${c.detail ? `, ${c.detail}` : ''}`;

  return (
    <Sheet title="상세" onClose={onClose}>
      <div className="hero">
        <div className="badges">
          <Badge kind={item.bucket as Bucket} />
          {item.timing.state === 'open' && <span className="dday" data-hot={item.timing.daysLeft! <= 3}>{item.timing.label}</span>}
          {item.isNew && <span className="badge" data-k="future">새 정책</span>}
        </div>
        <h1>{p.name}</h1>
        <p className="org">{p.org} · {p.category}</p>
      </div>
      <Banner item={item} />

      <div className="section">
        <Group>
          <div className="row"><span className="grow"><span className="sub" style={{ marginTop: 0 }}>혜택</span><span className="title" style={{ display: 'block' }}>{p.benefit}</span>{whyOf(p) && <span className="sub" style={{ display: 'block', marginTop: 4 }}><b className="why">왜:</b> {whyOf(p)}</span>}</span></div>
          <div className="row"><span className="grow"><span className="sub" style={{ marginTop: 0 }}>신청 기간</span><span className="title" style={{ display: 'block' }}>{periodText(p.period)}</span>{p.period.kind !== 'expected' && p.period.note && <span className="sub" style={{ display: 'block' }}>{p.period.note}</span>}</span></div>
          <div className="row"><span className="grow sub" style={{ marginTop: 0, color: 'var(--label)' }}>{p.summary}</span></div>
        </Group>
        {p.note && <p className="hint">{p.note}</p>}
      </div>

      <div className="section">
        <h3>내 자격 확인</h3>
        {evaluation.checks.length === 0 ? (
          <Group><div className="row"><span className="grow">공개된 제한 조건이 없어요.</span></div></Group>
        ) : (
          <Group>
            {evaluation.checks.map((c) => {
              const confirmable = c.key.startsWith('confirm:');
              const on = done.includes(c.label);
              const body = (
                <>
                  <span className={confirmable ? 'mark box' : 'mark'} data-s={c.state} data-on={on}>{(!confirmable || on) && <Icon name={confirmable ? 'check' : MARK[c.state]} />}</span>
                  <span className="grow">
                    <span className="title" style={{ display: 'block' }}>{c.label}</span>
                    <span className="sub" style={{ display: 'block' }}>{confirmable ? (on ? '직접 확인했어요' : '직접 확인하고 눌러 주세요') : c.detail}</span>
                  </span>
                </>
              );
              if (confirmable) return <button key={c.key} type="button" role="checkbox" aria-checked={on} aria-label={checkLabel(c)} className="row check" onClick={() => toggleConfirm(c.label)}>{body}</button>;
              if (c.state === 'unknown') return <button key={c.key} type="button" aria-label={`${checkLabel(c)}. 내 정보 입력하기`} className="row check" onClick={onEditProfile}>{body}<span className="chev"><Icon name="chevron" size={14} /></span></button>;
              return <div key={c.key} className="row check" role="group" aria-label={checkLabel(c)}>{body}</div>;
            })}
          </Group>
        )}
        <p className="hint">판단은 앱의 규칙으로 하고, 같은 정보면 항상 같은 결과가 나와요. 최종 심사는 신청 기관이 해요.</p>
      </div>

      {ai && source.ai && (
        <div className="ai" aria-live="polite">
          <h3>AI 설명</h3>
          {ex.state === 'idle' && <button type="button" className="btn soft" onClick={ask}><Icon name="sparkle" size={18} />왜 이렇게 나왔는지 물어보기</button>}
          {ex.state === 'loading' && <p style={{ color: 'var(--label-2)', display: 'flex', gap: 8, alignItems: 'center' }}><span className="spin" />정리하고 있어요</p>}
          {ex.state === 'error' && <><p className="err" style={{ padding: 0 }}>{ex.error}</p><button type="button" className="link" onClick={ask}>다시 시도</button></>}
          {ex.state === 'done' && ex.data && (
            <>
              <p><b>{ex.data.headline}</b></p>
              <ul>{ex.data.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              <p style={{ marginTop: 10 }}><b>지금 할 일</b></p>
              <ul>{ex.data.nextSteps.map((r) => <li key={r}>{r}</li>)}</ul>
              <p className="tag">AI가 위 정보를 풀어 쓴 설명이에요. 틀릴 수 있으니 공고문을 꼭 확인하세요.</p>
            </>
          )}
        </div>
      )}

      <div className="section">
        <h3>신청하러 가는 길</h3>
        <ol className="route">
          {route.map((s, i) => (
            <li key={i}>
              <span className="route-num" aria-hidden="true">{i + 1}</span>
              <span className="route-text">
                <span className="route-title">{s.title}</span>
                {s.body && <span className="route-body">{s.body}</span>}
                {s.href && <a className="route-link" href={s.href} target="_blank" rel="noreferrer noopener">{hostOf(s.href)} 열기</a>}
              </span>
              {i < route.length - 1 && <span className="route-arrow" aria-hidden="true"><Icon name="chevron" size={14} /></span>}
            </li>
          ))}
        </ol>
        <p className="hint">공고에 적힌 내용을 옮겨 왔어요. 바뀔 수 있으니 신청 전에 공고 페이지에서 한 번 더 확인해 주세요.</p>
      </div>

      {p.docs.length > 0 && (
        <div className="section">
          <h3>필요한 서류</h3>
          <Group>
            {p.docs.map((d) => {
              const on = app?.docs.includes(d) ?? false;
              return (
                <button key={d} type="button" role="checkbox" aria-checked={on} className="row" onClick={() => toggleDoc(d)}>
                  <span className="mark box" data-on={on}>{on && <Icon name="check" />}</span>
                  <span className="grow title">{d}</span>
                </button>
              );
            })}
          </Group>
          <p className="hint">준비한 서류에 체크해 두면 '신청' 탭에서 진행 상황을 볼 수 있어요.</p>
        </div>
      )}

      <div className="section">
        <h3>신청 상태</h3>
        <div style={{ padding: '0 16px' }}>
          <Segmented label="신청 상태" value={stage ?? 'none'} onChange={setStage}
            options={[{ value: 'none', label: '안 함' }, ...STAGES.filter((s) => s.id !== 'lost').map((s) => ({ value: s.id, label: s.label.replace(' ', '') })), { value: 'lost', label: '미선정' }]} />
        </div>
      </div>

      {p.changes?.length ? (
        <div className="section">
          <h3>바뀐 내용</h3>
          <Group>
            {p.changes.map((c) => (
              <div key={c.date + c.what} className="row check">
                <Icon name="swap" size={20} />
                <span className="grow">
                  <span className="title" style={{ display: 'block' }}>{c.what}</span>
                  <span className="sub" style={{ display: 'block' }}>{c.from} → {c.to}</span>
                  <span className="sub" style={{ display: 'block' }}>{koDate(c.date)}에 확인{c.url && <> · <a href={c.url} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)' }}>근거</a></>}</span>
                </span>
              </div>
            ))}
          </Group>
        </div>
      ) : null}

      <div className="stack">
        {canApply && <a className="btn" href={p.applyUrl} target="_blank" rel="noreferrer noopener"><Icon name="chevron" size={18} />신청하러 가기</a>}
        {p.period.kind === 'range' && item.timing.daysLeft !== undefined && item.timing.daysLeft >= 0 && (
          <button type="button" className="btn soft" onClick={() => addToCalendar(p)}><Icon name="calendar" size={18} />마감 알림을 캘린더에 담기</button>
        )}
        {!canApply && <a className="btn plain" href={p.applyUrl} target="_blank" rel="noreferrer noopener">공고 페이지 열기</a>}
      </div>
      <p className="hint" style={{ textAlign: 'center' }}>
        출처 <a className="src-link" href={p.source.url} target="_blank" rel="noreferrer noopener" style={{ color: 'var(--blue)' }}>{p.source.name}</a> ({GRADE[p.source.grade]}) · {koDate(p.checkedAt)} 확인
      </p>
    </Sheet>
  );
}
