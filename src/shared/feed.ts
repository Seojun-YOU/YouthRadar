import { addDays, addMonths, daysBetween, koDate, koMonth } from './dates.ts';
import { ageLimitDate, evaluate } from './eligibility.ts';
import { isOffTopic } from './interest.ts';
import type { Bucket, FeedItem, FutureHit, Plan, Policy, Profile, Timing } from './types.ts';

/** 마감 후 D+7까지 "최근 마감"으로 보여 준다. */
export const MISSED_DAYS = 7;
const NEW_DAYS = 7;
/** 마감 후 이 일수가 지난 정책은 화면에 내려보내지 않는다. `MISSED_DAYS`보다 길어야 한다. */
const SERVE_CLOSED_DAYS = 30;
const HORIZON_MONTHS = 24;

export const PLAN_LABEL = { job: '취업', military: '입대', move: '이사', marriage: '결혼' } as const;

/** 화면에 보이는 계획 이름 */
export function planName(plan: Plan): string {
  return plan.type === 'custom' ? plan.name?.trim() || '내 계획' : PLAN_LABEL[plan.type];
}

export function timingOf(policy: Pick<Policy, 'period'>, today: string): Timing {
  const p = policy.period;
  if (p.kind === 'always') return { state: 'always', label: '상시' };
  if (p.kind === 'expected') return { state: 'expected', daysToStart: daysBetween(today, p.around), label: p.label };
  const daysLeft = daysBetween(today, p.end);
  if (daysLeft < 0) return { state: 'closed', daysLeft, label: `D+${-daysLeft}` };
  if (p.start && p.start > today) {
    const daysToStart = daysBetween(today, p.start);
    return { state: 'upcoming', daysLeft, daysToStart, label: `${daysToStart}일 뒤 시작` };
  }
  return { state: 'open', daysLeft, label: daysLeft === 0 ? '오늘 마감' : `D-${daysLeft}` };
}

/** 화면에 보낼 정책. 저장된 수집본은 그대로 두고 보낼 때만 오래 마감된 것을 뺀다. */
export function servable(policies: Policy[], today: string): Policy[] {
  const oldest = addDays(today, -SERVE_CLOSED_DAYS);
  return policies.filter((p) => p.period.kind !== 'range' || p.period.end >= oldest);
}

/**
 * 신청 상태를 기록한 정책은 복사본(`kept`)을 남겨, 목록에서 빠져도 내 신청에 계속 보이게 한다.
 * 서버는 어떤 정책을 기록했는지 모르므로(개인정보) 기기에서 한다.
 */
export function keepTracked(policies: Policy[], tracked: string[], kept: Record<string, Policy>) {
  const listed = new Map(policies.map((p) => [p.id, p]));
  const next: Record<string, Policy> = {};
  for (const id of tracked) {
    const p = listed.get(id) ?? kept[id];
    if (p) next[id] = p;
  }
  return { policies: [...policies, ...Object.values(next).filter((p) => !listed.has(p.id))], kept: next };
}

/** 그 날짜까지의 계획이 모두 이뤄졌다고 가정한 프로필 */
export function profileAt(p: Profile, date: string): Profile {
  const out = { ...p };
  const due = p.plans.filter((x) => x.date <= date).sort((a, b) => a.date.localeCompare(b.date));
  for (const plan of due) applyPlan(out, plan);
  return out;
}

/** 계획 뒤에 재학이 끝나는지·졸업하는지는 알 수 없다 */
const enrolled = (e: Profile['education']) => !!e && ['hs_enrolled', 'hs_expected', 'univ_admitted', 'univ', 'univ_expected', 'grad'].includes(e);

function applyPlan(out: Profile, plan: Plan) {
  switch (plan.type) {
    case 'job':
      out.employment = plan.jobKind ?? 'sme';
      out.student = false;
      if (enrolled(out.education)) out.education = null;
      out.income = null; // 취업 후 소득은 알 수 없다
      out.median = null;
      break;
    case 'military':
      out.employment = 'serving';
      break;
    case 'move':
      out.sido = plan.sido ?? out.sido;
      out.sigungu = plan.sigungu ?? '';
      break;
    case 'marriage':
      out.married = true;
      out.income = null; // 부부 합산으로 바뀐다
      out.median = null;
      break;
    case 'custom': {
      const c = plan.set;
      if (!c) break;
      if (c.employment !== undefined) out.employment = c.employment;
      if (c.student !== undefined) {
        if (c.student !== out.student || (!c.student && enrolled(out.education))) out.education = null;
        out.student = c.student;
      }
      if (c.married !== undefined) out.married = c.married;
      if (c.sido !== undefined) { out.sido = c.sido; out.sigungu = c.sigungu ?? ''; }
      if (c.income !== undefined) { out.income = c.income; out.median = null; }
      break;
    }
  }
}

function openOn(policy: Policy, date: string): boolean {
  const p = policy.period;
  if (p.kind === 'always') return true;
  if (p.kind === 'expected') return date >= p.around;
  return date <= p.end && (!p.start || date >= p.start);
}

/** 앞으로 24개월 안에 (조건부) 신청 가능해지는 가장 빠른 날과 이유 */
export function findFuture(policy: Policy, profile: Profile, today: string, confirmed: readonly string[] = []): FutureHit | undefined {
  const horizon = addMonths(today, HORIZON_MONTHS);
  const events: { date: string; reason: string }[] = [];
  for (const plan of profile.plans) if (plan.date > today) events.push({ date: plan.date, reason: `${planName(plan)} 계획을 반영하면` });
  const { minAge } = policy.criteria;
  if (minAge !== undefined) {
    const d = addMonths(profile.birth, minAge * 12);
    if (d > today) events.push({ date: d, reason: `만 ${minAge}세가 되면` });
  }
  const p = policy.period;
  if (p.kind === 'expected') events.push({ date: p.around < today ? today : p.around, reason: `${p.label}` });
  if (p.kind === 'range' && p.start && p.start > today) events.push({ date: p.start, reason: `${koDate(p.start)} 접수 시작` });

  events.sort((a, b) => a.date.localeCompare(b.date));
  for (const e of events) {
    if (e.date > horizon) break;
    if (openOn(policy, e.date) && evaluate(policy, profileAt(profile, e.date), e.date, confirmed).verdict !== 'ineligible') return e;
  }
  return undefined;
}

export function classify(policy: Policy, profile: Profile, today: string, confirmed: readonly string[] = []): FeedItem {
  const evaluation = evaluate(policy, profileAt(profile, today), today, confirmed);
  const timing = timingOf(policy, today);
  const fits = evaluation.verdict !== 'ineligible';
  let bucket: Bucket;
  let future: FutureHit | undefined;

  if (timing.state === 'closed') {
    bucket = fits && -timing.daysLeft! <= MISSED_DAYS ? 'missed' : 'hidden';
  } else if (fits && (timing.state === 'open' || timing.state === 'always')) {
    bucket = evaluation.verdict === 'eligible' ? 'now' : 'maybe';
  } else {
    future = findFuture(policy, profile, today, confirmed);
    bucket = future ? 'future' : 'none';
  }
  const isNew = !!policy.postedAt && policy.postedAt <= today && daysBetween(policy.postedAt, today) <= NEW_DAYS;
  return { policy, evaluation, timing, bucket, future, isNew, offTopic: isOffTopic(policy, profile) };
}

/** 마감이 있는 것을 급한 순으로, 상시는 뒤로 */
export function byUrgency(a: FeedItem, b: FeedItem): number {
  const key = (x: FeedItem) => x.timing.daysLeft ?? 9_999;
  const rank = (x: FeedItem) => (x.evaluation.verdict === 'eligible' ? 0 : 1);
  return key(a) - key(b) || rank(a) - rank(b) || a.policy.name.localeCompare(b.policy.name, 'ko');
}

export function buildFeed(policies: Policy[], profile: Profile, today: string, confirmed: Record<string, string[]> = {}): FeedItem[] {
  return policies.map((p) => classify(p, profile, today, confirmed[p.id])).sort(byUrgency);
}

export interface TimelineEntry {
  date: string;
  kind: 'plan' | 'gain' | 'lose';
  title: string;
  detail: string;
  policyId?: string;
}

/** 미래 혜택 예측: 새로 열리는 혜택, 계획·나이 때문에 끝나는 혜택을 시간순으로 */
export function buildTimeline(feed: FeedItem[], profile: Profile, today: string): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const horizon = addMonths(today, HORIZON_MONTHS);
  for (const plan of profile.plans) {
    if (plan.date > today && plan.date <= horizon)
      out.push({ date: plan.date, kind: 'plan', title: planName(plan), detail: plan.type === 'move' ? `${plan.sido ?? ''} ${plan.sigungu ?? ''}`.trim() : '내 계획' });
  }
  for (const item of feed) {
    const { policy } = item;
    if (item.bucket === 'future' && item.future) {
      out.push({ date: item.future.date, kind: 'gain', title: policy.name, detail: item.future.reason, policyId: policy.id });
      continue;
    }
    if (item.bucket !== 'now' && item.bucket !== 'maybe') continue;
    const c = policy.criteria;
    const cuts = profile.plans.filter((x) => x.date > today).map((x) => ({ date: x.date, why: `${planName(x)} 후에는 대상이 아니에요` }));
    if (c.maxAge !== undefined) cuts.push({ date: ageLimitDate(profile.birth, c.maxAge, profile.servedMonths, c.militaryMonths), why: '나이 기준을 넘어요' });
    cuts.sort((a, b) => a.date.localeCompare(b.date));
    const hit = cuts.find((x) => x.date <= horizon && openOn(policy, addDays(x.date, -1)) && evaluate(policy, profileAt(profile, x.date), x.date).verdict === 'ineligible');
    if (hit) out.push({ date: hit.date, kind: 'lose', title: policy.name, detail: `${koMonth(hit.date)}까지 챙기세요. ${hit.why}`, policyId: policy.id });
  }
  const order = { plan: 0, gain: 1, lose: 2 };
  return out.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}
