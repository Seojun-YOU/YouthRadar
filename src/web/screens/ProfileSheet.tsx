import { useState } from 'react';
import { ageOn, isDate } from '../../shared/dates.ts';
import { EDUCATION_LABEL, EMPLOYMENT_LABEL, MEDIAN_BOUNDS, withEducation } from '../../shared/eligibility.ts';
import type { Education, Employment, Plan, PlanChange, PlanType, Profile, Topic } from '../../shared/types.ts';
import { interested, TOPIC_LABEL } from '../../shared/interest.ts';
import { PLAN_LABEL } from '../../shared/feed.ts';
import { Avatar, Group, Picker, Segmented, Sheet, Switch, TriState } from '../components/ui.tsx';
import { SIDOS, sigunguOf } from '../../shared/regions.ts';
import { toAvatar } from '../avatar.ts';
import { BLANK_PROFILE, useStore } from '../store.tsx';

const MEDIAN_LABEL: Record<number, string> = { 60: '60% 이하', 100: '60~100%', 120: '100~120%', 150: '120~150%', 200: '150~200%', 999: '200% 초과' };

export function ProfileSheet({ onClose, first }: { onClose: () => void; first?: boolean }) {
  const { profile, today, update, avatar } = useStore();
  const [p, setP] = useState<Profile>(profile ?? BLANK_PROFILE);
  const [photoErr, setPhotoErr] = useState('');
  const [birthDigits, setBirthDigits] = useState((profile?.birth ?? '').replace(/\D/g, ''));
  const typeBirth = (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(0, 8);
    setBirthDigits(d);
    const iso = d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : '';
    setP((x) => ({ ...x, birth: isDate(iso) ? iso : '' }));
  };
  const birthShown = [birthDigits.slice(0, 4), birthDigits.slice(4, 6), birthDigits.slice(6, 8)].filter(Boolean).join('.');
  const pick = (file?: File) => {
    if (!file) return;
    setPhotoErr('');
    toAvatar(file).then((a) => update({ avatar: a }), (e: Error) => setPhotoErr(e.message));
  };
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));
  const age = p.birth ? ageOn(p.birth, today) : undefined;
  const birthOk = !!p.birth && age! >= 10 && age! <= 80 && p.birth <= today;
  const districts = sigunguOf(p.sido);

  return (
    <Sheet title={first ? '내 정보' : '내 정보 수정'} onClose={onClose}>
      <p className="hint" style={{ paddingTop: 0 }}>입력한 정보는 이 기기에만 저장돼요. 모르는 항목은 '모름'으로 두면 조건부로 알려 드려요.</p>
      <div className="photo">
        <Avatar size={88} ring />
        <div className="photo-btns">
          <label className="link" htmlFor="photo-input">{avatar ? '사진 바꾸기' : '프로필 사진 추가'}</label>
          {avatar && <button type="button" className="link" style={{ color: 'var(--red)' }} onClick={() => update({ avatar: '' })}>삭제</button>}
        </div>
        <input id="photo-input" className="sr-only" type="file" accept="image/*" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        {photoErr && <p className="err" role="alert" style={{ padding: 0 }}>{photoErr}</p>}
      </div>
      <div className="section">
        <h3>기본</h3>
        <Group>
          <div className="field">
            <label htmlFor="birth">생년월일</label>
            <input id="birth" type="text" inputMode="numeric" autoComplete="bday" placeholder="예: 20010520" maxLength={10} value={birthShown} onChange={(e) => typeBirth(e.target.value)} aria-describedby="birth-hint" />
          </div>
          {age !== undefined && birthOk && <div className="field"><span className="lab">만 나이</span><span style={{ flex: 1, textAlign: 'right', color: 'var(--label-2)' }}>{age}세</span></div>}
          <div className="field">
            <Picker id="sido" label="시·도" value={p.sido} options={SIDOS.map((s) => ({ value: s, label: s }))} onChange={(v) => setP((x) => ({ ...x, sido: v, sigungu: '' }))} />
          </div>
          {districts.length > 0 && (
            <div className="field">
              <Picker id="sigungu" label="시·군·구" value={p.sigungu} options={[{ value: '', label: '선택 안 함' }, ...districts.map((s) => ({ value: s, label: s }))]} onChange={(v) => set('sigungu', v)} />
            </div>
          )}
        </Group>
      </div>
      <div className="section">
        <h3>지금 상태</h3>
        <Group>
          <div className="field">
            <Picker id="emp" label="일하는 상태" value={p.employment} options={(Object.keys(EMPLOYMENT_LABEL) as Employment[]).map((k) => ({ value: k, label: EMPLOYMENT_LABEL[k] }))} onChange={(v) => set('employment', v)} />
          </div>
          <div className="field">
            <Picker id="edu" label="학력" value={p.education ?? ''} options={[{ value: '', label: '모름' }, ...(Object.keys(EDUCATION_LABEL) as Education[]).map((k) => ({ value: k as string, label: EDUCATION_LABEL[k] }))]} onChange={(v) => setP((x) => withEducation(x, (v || null) as Education | null))} />
          </div>
          <div className="field"><span className="lab">혼인신고를 했어요</span><span style={{ flex: 1 }} /><Switch label="혼인 여부" on={p.married} onChange={(v) => set('married', v)} /></div>
          <div className="field">
            <label htmlFor="served">군 복무 기간</label>
            <input id="served" type="number" inputMode="numeric" min={0} max={36} placeholder="0" value={p.servedMonths || ''} onChange={(e) => set('servedMonths', Math.min(36, Math.max(0, Number(e.target.value) || 0)))} />
            <span style={{ color: 'var(--label-2)' }}>개월</span>
          </div>
        </Group>
        <p className="hint">군 복무를 마쳤다면 개월 수를 넣어 주세요. 일부 정책은 나이 상한이 그만큼 늘어나요.</p>
      </div>
      <div className="section">
        <h3>소득과 주거</h3>
        <Group>
          <div className="field">
            <label htmlFor="income">연소득</label>
            <input id="income" type="number" inputMode="numeric" min={0} placeholder="모름" value={p.income ?? ''} onChange={(e) => set('income', e.target.value === '' ? null : Math.max(0, Number(e.target.value)))} />
            <span style={{ color: 'var(--label-2)' }}>만원</span>
          </div>
          <div className="field">
            <Picker id="median" label="가구 소득" value={p.median ?? -1} options={[{ value: -1, label: '모름' }, ...MEDIAN_BOUNDS.map((m) => ({ value: m as number, label: `중위소득 ${MEDIAN_LABEL[m]}` }))]} onChange={(v) => set('median', v === -1 ? null : v)} />
          </div>
          <div className="field"><span className="lab">무주택</span><TriState label="무주택 여부" value={p.noHome} onChange={(v) => set('noHome', v)} /></div>
          <div className="field"><span className="lab">부모님과 따로</span><TriState label="부모님과 따로 거주 여부" value={p.livingAlone} onChange={(v) => set('livingAlone', v)} /></div>
        </Group>
        <p className="hint">가구 소득은 건강보험료로 알아볼 수 있어요. 정확한 심사는 신청할 때 기관이 해요.</p>
      </div>
      <div className="section">
        <h3>관심 분야</h3>
        <Group>
          {(Object.keys(TOPIC_LABEL) as Topic[]).map((t) => (
            <div className="field" key={t}><span className="lab">{TOPIC_LABEL[t]}</span><span style={{ flex: 1 }} /><Switch label={TOPIC_LABEL[t]} on={interested(t, p)} onChange={(v) => set('interests', { ...p.interests, [t]: v })} /></div>
          ))}
        </Group>
        <p className="hint">꺼 두면 오늘 화면·브리핑·알림에서 빠져요. 대학생이면 이사·결혼 계획이 없을 때 기본으로 꺼져 있고, 혜택 탭에는 그대로 남아요.</p>
      </div>
      <div className="stack">
        <button type="button" className="btn" disabled={!birthOk} onClick={() => { update({ profile: p }); onClose(); }}>{first ? '혜택 찾기' : '저장'}</button>
        {!birthOk && <p id="birth-hint" className="hint" style={{ textAlign: 'center', padding: 0 }}>{birthDigits.length === 8 ? '존재하지 않거나 범위를 벗어난 날짜예요. 숫자 8자리로 다시 입력해 주세요 (예: 20010520)' : '생년월일을 숫자 8자리로 입력하면 시작할 수 있어요 (예: 20010520)'}</p>}
      </div>
    </Sheet>
  );
}

const PLAN_OPTIONS: { value: PlanType; label: string }[] = [...(Object.keys(PLAN_LABEL) as (keyof typeof PLAN_LABEL)[]).map((v) => ({ value: v, label: PLAN_LABEL[v] })), { value: 'custom', label: '직접' }];
const KEEP = '__keep';
const YESNO = [{ value: KEEP, label: '그대로' }, { value: 'yes', label: '예' }, { value: 'no', label: '아니요' }];

export function PlanSheet({ onClose, initial }: { onClose: () => void; initial?: PlanType }) {
  const { profile, today, update } = useStore();
  const [type, setType] = useState<PlanType>(initial ?? 'job');
  const [date, setDate] = useState('');
  const [jobKind, setJobKind] = useState<'sme' | 'corp'>('sme');
  const [sido, setSido] = useState(profile?.sido ?? '서울');
  const [sigungu, setSigungu] = useState('');
  const districts = sigunguOf(sido);
  const [name, setName] = useState('');
  const [emp, setEmp] = useState<string>(KEEP);
  const [stu, setStu] = useState(KEEP);
  const [mar, setMar] = useState(KEEP);
  const [moveOn, setMoveOn] = useState(false);
  const [incMode, setIncMode] = useState<'keep' | 'unknown' | 'value'>('keep');
  const [inc, setInc] = useState('');
  const incOk = incMode !== 'value' || (inc !== '' && Number(inc) >= 0);
  const ok = date > today && (type !== 'custom' || (name.trim().length > 0 && incOk));

  const save = () => {
    const set: PlanChange = {};
    if (emp !== KEEP) set.employment = emp as Employment;
    if (stu !== KEEP) set.student = stu === 'yes';
    if (mar !== KEEP) set.married = mar === 'yes';
    if (moveOn) { set.sido = sido; set.sigungu = sigungu; }
    if (incMode === 'unknown') set.income = null;
    if (incMode === 'value') set.income = Math.max(0, Number(inc));
    const plan: Plan = { id: crypto.randomUUID(), type, date, ...(type === 'job' ? { jobKind } : {}), ...(type === 'move' ? { sido, sigungu } : {}), ...(type === 'custom' ? { name: name.trim().slice(0, 20), set } : {}) };
    update((s) => (s.profile ? { profile: { ...s.profile, plans: [...s.profile.plans, plan].sort((a, b) => a.date.localeCompare(b.date)) } } : {}));
    onClose();
  };

  return (
    <Sheet title="계획 추가" onClose={onClose}>
      <div style={{ padding: '0 16px 12px' }}><Segmented label="계획 종류" value={type} options={PLAN_OPTIONS} onChange={setType} /></div>
      <Group>
        <div className="field"><label htmlFor="plan-date">예정일</label><input id="plan-date" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} /></div>
        {type === 'custom' && (
          <div className="field"><label htmlFor="plan-name">계획 이름</label><input id="plan-name" type="text" maxLength={20} placeholder="예: 퇴사, 졸업, 창업" value={name} onChange={(e) => setName(e.target.value)} /></div>
        )}
        {type === 'job' && (
          <div className="field">
            <Picker id="job-kind" label="회사 규모" value={jobKind} options={[{ value: 'sme', label: '중소기업' }, { value: 'corp', label: '중견·대기업·공공' }]} onChange={setJobKind} />
          </div>
        )}
        {type === 'move' && (
          <>
            <div className="field"><Picker id="plan-sido" label="이사 갈 시·도" value={sido} options={SIDOS.map((s) => ({ value: s, label: s }))} onChange={(v) => { setSido(v); setSigungu(''); }} /></div>
            {districts.length > 0 && <div className="field"><Picker id="plan-sigungu" label="시·군·구" value={sigungu} options={[{ value: '', label: '아직 몰라요' }, ...districts.map((s) => ({ value: s, label: s }))]} onChange={setSigungu} /></div>}
          </>
        )}
      </Group>
      {type === 'custom' && (
        <>
          <div className="section">
            <h3>그날 이후 달라지는 것</h3>
            <Group>
              <div className="field"><Picker id="c-emp" label="일하는 상태" value={emp} options={[{ value: KEEP, label: '그대로' }, ...(Object.keys(EMPLOYMENT_LABEL) as Employment[]).map((k) => ({ value: k as string, label: EMPLOYMENT_LABEL[k] }))]} onChange={setEmp} /></div>
              <div className="field"><Picker id="c-stu" label="대학생" value={stu} options={YESNO} onChange={setStu} /></div>
              <div className="field"><Picker id="c-mar" label="혼인 상태" value={mar} options={[{ value: KEEP, label: '그대로' }, { value: 'yes', label: '혼인신고 해요' }, { value: 'no', label: '미혼이 돼요' }]} onChange={setMar} /></div>
              <div className="field"><Picker id="c-inc" label="소득" value={incMode} options={[{ value: 'keep', label: '그대로' }, { value: 'unknown', label: '알 수 없어요' }, { value: 'value', label: '직접 입력' }]} onChange={setIncMode} /></div>
              {incMode === 'value' && <div className="field"><label htmlFor="c-inc-v">연소득</label><input id="c-inc-v" type="number" inputMode="numeric" min={0} placeholder="0" value={inc} onChange={(e) => setInc(e.target.value)} /><span style={{ color: 'var(--label-2)' }}>만원</span></div>}
              <div className="field"><span className="lab">거주지가 바뀌어요</span><span style={{ flex: 1 }} /><Switch label="거주지 변경" on={moveOn} onChange={setMoveOn} /></div>
              {moveOn && (
                <>
                  <div className="field"><Picker id="c-sido" label="시·도" value={sido} options={SIDOS.map((s) => ({ value: s, label: s }))} onChange={(v) => { setSido(v); setSigungu(''); }} /></div>
                  {districts.length > 0 && <div className="field"><Picker id="c-sigungu" label="시·군·구" value={sigungu} options={[{ value: '', label: '아직 몰라요' }, ...districts.map((s) => ({ value: s, label: s }))]} onChange={setSigungu} /></div>}
                </>
              )}
            </Group>
          </div>
          <p className="hint">고른 것만 예정일부터 바뀐다고 보고 혜택을 미리 찾아요. 아무것도 고르지 않으면 일정에만 표시돼요. 입력한 내용은 이 기기에만 저장돼요.</p>
        </>
      )}
      <p className="hint">{type === 'custom' ? '' : type === 'job' ? '취업하면 소득을 알 수 없어서 소득 조건은 조건부로 보여 드려요.' : type === 'marriage' ? '결혼하면 소득은 부부 합산으로 바뀌어서 조건부로 보여 드려요.' : '예정일이 되면 그 상태로 바뀐다고 보고 혜택을 미리 찾아요.'}</p>
      <div className="stack"><button type="button" className="btn" disabled={!ok} onClick={save}>추가</button></div>
    </Sheet>
  );
}
