import type { FeedItem } from './types.ts';

/** 앱 밖(캘린더)으로 내보낼 일정 한 건 */
export interface Reminder {
  policyId: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  kind: 'deadline' | 'start';
  benefit: string;
  url: string;
}

/**
 * 캘린더에 담을 마감·접수 시작 일정. 호출한 쪽이 관심 분야(`focus`)를 거른 목록을 넘긴다.
 * - 마감: 지금 신청할 수 있거나 조건부인 정책 중 신청 기간이 정해진 것. 마감 당일(D-0)도 포함, 지난 것은 뺀다.
 * - 접수 시작: 앞으로 신청할 수 있게 될 정책 중 접수 시작일이 정해진 것.
 * - 이미 신청했거나 결과가 난 정책(done)은 알릴 필요가 없어 뺀다.
 */
export function reminders(feed: FeedItem[], done: (policyId: string) => boolean): Reminder[] {
  const out: Reminder[] = [];
  for (const { policy: p, bucket, timing } of feed) {
    if (done(p.id) || p.period.kind !== 'range') continue;
    const base = { policyId: p.id, name: p.name, benefit: p.benefit, url: p.applyUrl };
    if ((bucket === 'now' || bucket === 'maybe') && timing.state === 'open') out.push({ ...base, date: p.period.end, kind: 'deadline' });
    else if (bucket === 'future' && timing.state === 'upcoming' && p.period.start) out.push({ ...base, date: p.period.start, kind: 'start' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'ko'));
}
