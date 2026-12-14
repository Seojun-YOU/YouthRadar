import { evaluate } from './eligibility.ts';
import { timingOf } from './feed.ts';
import type { Reminder } from './reminders.ts';
import type { Contest, ContestField, Evaluation, JobGoal, Profile, Timing } from './types.ts';

export const FIELD_LABEL: Record<ContestField, string> = {
  idea: '아이디어·기획', design: '디자인·영상', tech: 'IT·개발·데이터', marketing: '마케팅·광고', writing: '글쓰기·번역',
  startup: '창업', policy: '정책·사회공헌', science: '과학·공학', art: '예술·사진·음악',
};
export const FIELDS = Object.keys(FIELD_LABEL) as ContestField[];

export const JOB_LABEL: Record<JobGoal, string> = {
  planning: '기획·PM', dev: '개발', data: '데이터 분석', design: '디자인', marketing: '마케팅',
  content: '콘텐츠·영상', public: '공공·정책', research: '연구·공학', startup: '창업',
};
export const JOBS = Object.keys(JOB_LABEL) as JobGoal[];

/** 공모전 분야와 같은 분야로 보는 직무(사람이 정한 기본 연결). 공모전마다 `jobs`로 덮어쓸 수 있다. */
const FIELD_JOBS: Record<ContestField, JobGoal[]> = {
  idea: ['planning'], design: ['design', 'content'], tech: ['dev', 'data'], marketing: ['marketing'], writing: ['content'],
  startup: ['startup'], policy: ['public', 'planning'], science: ['research'], art: ['content', 'design'],
};
export const jobsOf = (c: Pick<Contest, 'fields' | 'jobs'>): JobGoal[] => c.jobs ?? [...new Set(c.fields.flatMap((f) => FIELD_JOBS[f]))];

/** open: 지금 참여할 수 있고 자격이 맞아요 · maybe: 직접 확인할 조건이 남았어요 · soon: 아직 접수 전이에요 */
export type ContestStatus = 'open' | 'maybe' | 'soon';

export interface ContestItem {
  contest: Contest;
  evaluation: Evaluation;
  timing: Timing;
  status: ContestStatus;
  /** 내 관심 분야와 겹치는 분야 */
  fieldHits: ContestField[];
  /** 목표 직무와 같은 분야인지 */
  jobHit: boolean;
}

/**
 * 공모전 한 건을 내 프로필로 판정한다. 마감됐거나 자격이 안 맞으면 `undefined`(목록에서 뺀다).
 * 자격·기간은 정책과 같은 규칙(`evaluate`, `timingOf`)이다. 모르는 값은 탈락이 아니라 "maybe"로 둔다.
 */
export function classifyContest(c: Contest, profile: Profile, today: string, confirmed: readonly string[] = []): ContestItem | undefined {
  const timing = timingOf(c, today);
  if (timing.state === 'closed') return undefined;
  const evaluation = evaluate(c, profile, today, confirmed);
  if (evaluation.checks.some((x) => x.state === 'fail')) return undefined;
  const unknown = evaluation.checks.some((x) => x.state === 'unknown') || (c.criteria.confirm ?? []).some((q) => !confirmed.includes(q));
  const status: ContestStatus = timing.state === 'upcoming' || timing.state === 'expected' ? 'soon' : unknown ? 'maybe' : 'open';
  const mine = profile.contestFields ?? [];
  return {
    contest: c, evaluation, timing, status,
    fieldHits: c.fields.filter((f) => mine.includes(f)),
    jobHit: !!profile.goalJob && jobsOf(c).includes(profile.goalJob),
  };
}

const deadline = (x: ContestItem) => (x.timing.daysLeft ?? 9999);
const byDeadline = (a: ContestItem, b: ContestItem) => deadline(a) - deadline(b) || a.contest.name.localeCompare(b.contest.name, 'ko');

export interface ContestGroups {
  /** 목표 직무와 같은 분야 */
  job: ContestItem[];
  /** 관심 분야와 겹침(직무 그룹에 든 것은 뺀다) */
  interest: ContestItem[];
  /** 그 밖에 참여할 수 있는 공모전 */
  other: ContestItem[];
  /** 자격이 안 맞거나 마감돼 뺀 공모전 수 */
  hidden: number;
}

/** 마감이 가까운 순으로, 목표 직무 → 관심 분야 → 나머지로 나눈다. 한 공모전은 한 그룹에만 든다. */
export function buildContests(list: Contest[], profile: Profile, today: string, confirmed: Record<string, string[]> = {}): ContestGroups {
  const items = list.map((c) => classifyContest(c, profile, today, confirmed[c.id] ?? [])).filter((x): x is ContestItem => x !== undefined).sort(byDeadline);
  return {
    job: items.filter((x) => x.jobHit),
    interest: items.filter((x) => !x.jobHit && x.fieldHits.length > 0),
    other: items.filter((x) => !x.jobHit && x.fieldHits.length === 0),
    hidden: list.length - items.length,
  };
}

/** 이 공모전이 내 관심·직무와 어떻게 이어지는지 한 줄. 이어지는 게 없으면 `undefined`. */
export function contestWhy(x: ContestItem, profile: Profile): string | undefined {
  const parts: string[] = [];
  if (x.jobHit && profile.goalJob) parts.push(`${JOB_LABEL[profile.goalJob]} 직무와 같은 분야예요`);
  if (x.fieldHits.length) parts.push(`관심 분야: ${x.fieldHits.map((f) => FIELD_LABEL[f]).join('·')}`);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * 캘린더에 담을 공모전 일정. 접수 중이면 마감, 접수 전이면 접수 시작(날짜가 있을 때)과 마감을 담는다.
 * 마감 당일(D-0)도 포함하고, 마감이 지났거나 기간이 정해지지 않은 공모전은 뺀다.
 */
export function contestReminders(items: ContestItem[]): Reminder[] {
  const out: Reminder[] = [];
  for (const { contest: c, timing } of items) {
    if (c.period.kind !== 'range') continue;
    const base = { policyId: c.id, name: c.name, benefit: c.prize, url: c.applyUrl };
    if (timing.state === 'upcoming' && c.period.start) out.push({ ...base, date: c.period.start, kind: 'start' });
    if (timing.state === 'open' || timing.state === 'upcoming') out.push({ ...base, date: c.period.end, kind: 'deadline' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'ko'));
}

/** "전체 담기"에 넣을 공모전: 내가 고른 목표 직무·관심 분야와 이어지는 것만. 안 골랐으면 아무것도 넣지 않는다. */
export function pickedContests(g: ContestGroups): ContestItem[] {
  return [...g.job, ...g.interest];
}

/**
 * 포스터가 없는 카드에 크게 보여 줄 상금 한 줄. 공고에서 읽은 `prize`의 첫 토막만 쓰고(괄호 설명은 뺀다),
 * 너무 길거나 숫자가 없으면 보여 주지 않는다. 새 값을 만들지 않는다.
 */
export function prizeHeadline(prize: string): string | undefined {
  const first = prize.replace(/\([^)]*\)/g, '').split(/\s*(?:[·;/]|,\s)\s*/).map((t) => t.trim()).find(Boolean);
  return first && first.length <= 16 && /\d/.test(first) ? first : undefined;
}
