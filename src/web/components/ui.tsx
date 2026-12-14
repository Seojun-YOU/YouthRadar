import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Bucket, FeedItem } from '../../shared/types.ts';
import { CATEGORY_ICON, Icon } from '../icons.tsx';
import { useStore } from '../store.tsx';
import { ageOn } from '../../shared/dates.ts';
import { EMPLOYMENT_LABEL } from '../../shared/eligibility.ts';
import { focus } from '../../shared/interest.ts';
import { benefitLine, whyOf } from '../../shared/why.ts';
import { reminders } from '../../shared/reminders.ts';
import { buildContests, contestReminders, pickedContests } from '../../shared/contests.ts';
import { contests } from '../../data/contests.ts';
import { addAllToCalendar } from '../ics.ts';
import { diagnose } from '../viewport.ts';

export const BUCKET_LABEL: Record<Bucket, string> = {
  now: '신청 가능', maybe: '조건부 가능', future: '미래 신청 가능', none: '해당 없음', missed: '최근 마감', hidden: '마감',
};

export function Badge({ kind, children }: { kind: Bucket; children?: ReactNode }) {
  return <span className="badge" data-k={kind}>{children ?? BUCKET_LABEL[kind]}</span>;
}

/** 1.2초 길게 누르면 실행한다(손가락을 떼거나 움직이면 취소). */
function longPress(run: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { clearTimeout(timer); timer = undefined; };
  return { onPointerDown: () => { stop(); timer = setTimeout(run, 1200); }, onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop, onPointerMove: stop };
}

/** 큰 제목이 있는 화면. 스크롤하면 위쪽 막대에 작은 제목이 나타난다. */
export function Screen({ title, subtitle, action, aside, meta, navSub, brand, children }: { title: string; brand?: boolean; navSub?: string; subtitle?: string; action?: ReactNode; aside?: ReactNode; meta?: ReactNode; children: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);
  return (
    <>
      <div className="nav" data-on={scrolled}>
        <span className="nav-slot" />
        <h2 aria-hidden="true">{title}{navSub && <small>{navSub}</small>}</h2>
        <span className="nav-slot">{action}</span>
      </div>
      <main className="screen" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 36)}>
        <header className="large">
          <div className="large-text">
            <h1 className={brand ? 'brand' : undefined} {...(brand ? longPress(() => alert(diagnose())) : {})}>{brand && <img src="/icon.svg" alt="" width="32" height="32" />}{title}</h1>
            {subtitle && <p>{subtitle}</p>}
            {meta}
          </div>
          {aside}
        </header>
        {children}
      </main>
    </>
  );
}

export function Section({ title, aside, footer, children }: { title?: string; aside?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      {title && (aside ? <div className="sec-head"><h3>{title}</h3>{aside}</div> : <h3>{title}</h3>)}
      {children}
      {footer && <p className="foot">{footer}</p>}
    </section>
  );
}

export const Group = ({ children }: { children: ReactNode }) => <div className="group">{children}</div>;

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)} />;
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className={options.length >= 5 ? 'seg dense' : 'seg'} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** 값이 예/아니오/모름 셋인 질문 */
export function TriState({ value, onChange, label }: { value: boolean | null; onChange: (v: boolean | null) => void; label: string }) {
  const key = value === null ? 'n' : value ? 'y' : 'f';
  return (
    <Segmented
      label={label} value={key} onChange={(k) => onChange(k === 'n' ? null : k === 'y')}
      options={[{ value: 'y', label: '예' }, { value: 'f', label: '아니요' }, { value: 'n', label: '모름' }]}
    />
  );
}

/** 동그란 프로필 사진. 사진이 없으면 사람 모양을 보여 준다. */
export function Avatar({ size = 44, ring }: { size?: number; ring?: boolean }) {
  const { avatar } = useStore();
  return (
    <span className="avatar" data-ring={ring} style={{ width: size, height: size }} aria-hidden="true">
      {avatar ? <img src={avatar} alt="" /> : <Icon name="person" size={Math.round(size * 0.55)} />}
    </span>
  );
}

/** 가로로 넘기는 칩 줄. 마우스 휠과 끌기로도 넘길 수 있다. */
export function Pills({ label, children, style }: { label: string; children: ReactNode; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef({ x: 0, left: 0, on: false, moved: false });
  useEffect(() => {
    const el = ref.current!;
    const wheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return (
    <div
      ref={ref} className="pills" role="group" aria-label={label} style={style}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') drag.current = { x: e.clientX, left: ref.current!.scrollLeft, on: true, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d.on) return;
        if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
        if (d.moved) ref.current!.scrollLeft = d.left - (e.clientX - d.x);
      }}
      onPointerUp={() => (drag.current.on = false)}
      onPointerLeave={() => (drag.current.on = false)}
      onClickCapture={(e) => {
        if (drag.current.moved) {
          e.stopPropagation();
          e.preventDefault();
          drag.current.moved = false;
        }
      }}
    >
      {children}
    </div>
  );
}

/** 선택지가 여럿일 때: 줄에는 고른 값만 보이고, 누르면 아래에서 깔끔한 목록이 올라온다. */
export function Picker<T extends string | number>({ id, label, title, value, options, onChange }: { id?: string; label: string; title?: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <button type="button" id={id} className="pick" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span>{current?.label ?? ''}</span>
        <span className="chev"><Icon name="chevron" size={14} /></span>
      </button>
      {open && <PickerSheet title={title ?? label} value={value} options={options} onPick={(v) => { onChange(v); setOpen(false); }} onClose={() => setOpen(false)} />}
    </>
  );
}

function PickerSheet<T extends string | number>({ title, value, options, onPick, onClose }: { title: string; value: T; options: readonly { value: T; label: string }[]; onPick: (v: T) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 시트가 아래에서 올라오는 중에는 화면 밖에 있다. focus()나 scrollIntoView()가 그 요소를 보이게 하려고
    // 앱 전체를 스크롤하면(iPhone Safari) 화면이 솟았다 내려온다. 그래서 스크롤 없이 포커스하고, 목록만 직접 스크롤한다.
    ref.current?.focus({ preventScroll: true });
    const list = ref.current?.querySelector<HTMLElement>('.pick-list');
    const on = list?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (list && on) list.scrollTop += on.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - on.offsetHeight) / 2;
    // 이 목록만 닫히도록, 아래 시트의 Esc 처리보다 먼저 받는다
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [onClose]);
  return createPortal(
    <>
      <div className="scrim top" onClick={onClose} />
      <div className="pick-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="grab" aria-hidden="true" />
        <h2>{title}</h2>
        <div className="pick-list" role="radiogroup" aria-label={title}>
          {options.map((o) => (
            <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} className="pick-opt" onClick={() => onPick(o.value)}>
              <span>{o.label}</span>
              {o.value === value && <Icon name="check" size={20} />}
            </button>
          ))}
        </div>
      </div>
    </>,
    document.querySelector('.app') ?? document.body,
  );
}

export function Sheet({ title, onClose, children, right }: { title: string; onClose: () => void; children: ReactNode; right?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('keydown', esc);
      opener?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <div className="sheet-bar">
          <span style={{ minWidth: 60 }}>{right}</span>
          <h2>{title}</h2>
          <button type="button" className="link" onClick={onClose} style={{ minWidth: 60, justifyContent: 'flex-end' }}>닫기</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </>
  );
}

/** 목록의 한 줄. 마감이 3일 이하로 남으면 빨갛게 보여 준다. */
export function PolicyRow({ item, sub, onOpen }: { item: FeedItem; sub?: string; onOpen: () => void }) {
  const { policy: p, timing, evaluation } = item;
  const open = timing.state === 'open';
  const unknown = evaluation.checks.filter((c) => c.state === 'unknown').length;
  const why = whyOf(p);
  // 왜 받아야 하는지 한 줄이 있으면 그것을, 없으면 예전처럼 혜택 문구를 보여 준다.
  const benefit = why ? benefitLine(p) : undefined;
  const lead = item.bucket === 'maybe' ? `확인할 조건 ${unknown}개` : item.bucket === 'future' && item.future ? item.future.reason : '';
  // 상태 말(확인할 조건·접수 시기)과 "왜"가 함께 있으면 "왜:"는 새 줄로 내린다.
  const detail = sub ?? (why
    ? <>{lead && <span style={{ display: 'block' }}>{lead}</span>}<span style={{ display: 'block' }}><b className="why">왜:</b> {why}</span>{benefit && <span className="benefit" style={{ display: 'block' }}>{benefit}</span>}</>
    : lead ? `${lead} · ${p.benefit}` : p.benefit);
  return (
    <button type="button" className="row has-icon" onClick={onOpen}>
      <span className="tile" data-c={p.category}><Icon name={CATEGORY_ICON[p.category]} /></span>
      <span className="grow">
        <span className="title" style={{ display: 'block' }}>{p.name}</span>
        <span className="sub" style={{ display: 'block' }}>{detail}</span>
      </span>
      {item.isNew && <span className="new-dot" role="img" aria-label="새 정책" />}
      <span className="end">
        <span className="dday" data-hot={(open && timing.daysLeft! <= 3) || item.bucket === 'missed'}>{timing.state === 'always' ? '상시' : timing.state === 'expected' ? '예정' : timing.label}</span>
        <span className="chev"><Icon name="chevron" size={14} /></span>
      </span>
    </button>
  );
}

export function PolicyList({ items, sub }: { items: FeedItem[]; sub?: (x: FeedItem) => string | undefined }) {
  const { openPolicy } = useStore();
  return (
    <Group>
      {items.map((x) => (
        <PolicyRow key={x.policy.id} item={x} sub={sub?.(x)} onOpen={() => openPolicy(x.policy.id)} />
      ))}
    </Group>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {children}
    </div>
  );
}

/** 앱을 닫아도 울리도록 마감·접수 시작 일정을 캘린더 파일로 한 번에 담는다(서버를 거치지 않는다). */
export function CalendarAll() {
  const { feed, apps, profile, today, confirmed } = useStore();
  const items = useMemo(() => {
    const policies = reminders(focus(feed), (id) => ['applied', 'won', 'lost'].includes(apps[id]?.stage ?? ''));
    const mine = profile ? contestReminders(pickedContests(buildContests(contests, profile, today, confirmed))) : [];
    return [...policies, ...mine].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'ko'));
  }, [feed, apps, profile, today, confirmed]);
  const deadlines = items.filter((r) => r.kind === 'deadline').length;
  const starts = items.length - deadlines;
  return (
    <div className="section">
      <h3>앱을 닫아도 알려 드려요</h3>
      <div className="group">
        <button type="button" className="row" disabled={items.length === 0} onClick={() => addAllToCalendar(items)}>
          <Icon name="calendar" />
          <span className="grow">
            <span className="title" style={{ display: 'block' }}>마감·접수 일정을 캘린더에 담기</span>
            <span className="sub" style={{ display: 'block' }}>{items.length ? `마감 ${deadlines}건 · 접수 시작 ${starts}건` : '지금 담을 일정이 없어요'}</span>
          </span>
          <span className="chev"><Icon name="chevron" size={14} /></span>
        </button>
      </div>
      <p className="hint">내려받은 파일을 아이폰에서 열면 캘린더에 들어가요. 마감은 3일 전과 1일 전, 접수 시작은 1일 전과 당일에 알려 줘요. 공모전은 관심 분야나 목표 직무로 고른 것만 함께 담겨요. 일정은 이 기기에서만 만들어지고 어디로도 보내지 않아요. 신청 기간이 바뀌면 다시 담아 주세요.</p>
    </div>
  );
}

/** 화면 오른쪽 위의 프로필 사진(홈·내 정보). 누르면 내 정보 수정 시트가 열린다. */
export function MeAvatar({ edit }: { edit: () => void }) {
  const { profile } = useStore();
  if (!profile) return null;
  return (
    <button type="button" className="me-btn" onClick={edit} aria-label="프로필 사진과 내 정보 수정">
      <span className="me-ring"><Avatar size={52} /></span>
      <i className="me-edit"><Icon name="edit" size={11} /></i>
    </button>
  );
}

/** 제목 아래에 한 줄로 보여 주는 내 정보 요약. */
export function MeLine({ edit }: { edit: () => void }) {
  const { profile, today } = useStore();
  if (!profile) return null;
  const age = ageOn(profile.birth, today);
  const place = `${profile.sido} ${profile.sigungu}`.trim();
  const status = profile.student ? '대학생' : EMPLOYMENT_LABEL[profile.employment];
  return (
    <button type="button" className="me-line" onClick={edit} aria-label={`내 정보 수정: 만 ${age}세, ${place}, ${status}`}>
      <span>만 {age}세 · {place} · {status}</span>
      <Icon name="chevron" size={12} />
    </button>
  );
}
