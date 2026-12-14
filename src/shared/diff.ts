import type { Period, Policy, PolicyChange } from './types.ts';

export const periodText = (p: Period) => (p.kind === 'always' ? `상시${p.note ? ` (${p.note})` : ''}` : p.kind === 'expected' ? p.label : `${p.start ?? ''}~${p.end}`);

const WATCHED: [string, (p: Policy) => string][] = [
  ['신청 기간', (p) => periodText(p.period)],
  ['지원 내용', (p) => p.benefit],
  ['나이 기준', (p) => [p.criteria.minAge ?? '', p.criteria.maxAge ?? ''].join('~')],
  ['소득 기준', (p) => [p.criteria.maxIncome ? `${p.criteria.maxIncome}만원` : '', p.criteria.maxMedian ? `중위 ${p.criteria.maxMedian}%` : ''].filter(Boolean).join(', ') || '제한 없음'],
  ['거주 지역', (p) => p.criteria.regions?.join(', ') || '전국'],
];

/**
 * 이전 수집본과 비교해 변경 이력을 이어 붙인다. 처음 보는 정책에는 수집일을 postedAt으로 기록한다.
 * 이전 수집본에 없던 출처(첫 수집 포함)의 정책은 새로 올라온 것인지 알 수 없으므로 기록하지 않는다.
 */
export function mergeSnapshot(prev: Policy[], next: Policy[], today: string): Policy[] {
  const before = new Map(prev.map((p) => [p.id, p]));
  const sources = new Set(prev.map((p) => p.source.name));
  return next.map((p) => {
    const old = before.get(p.id);
    if (!old) return sources.has(p.source.name) ? { ...p, postedAt: p.postedAt ?? today } : p;
    const found: PolicyChange[] = WATCHED.flatMap(([what, read]) => {
      const from = read(old);
      const to = read(p);
      return from === to ? [] : [{ date: today, what, from, to }];
    });
    const changes = [...found, ...(old.changes ?? [])].slice(0, 20);
    return { ...p, postedAt: old.postedAt ?? p.postedAt, ...(changes.length ? { changes } : {}) };
  });
}

/**
 * 상세 조회가 일시적으로 실패(429 등)해 이번에 신청 안내(`apply`)를 못 받은 정책은,
 * 이전 수집에서 받아 둔 안내를 이어 쓴다. 이번에 받은 안내가 있으면 그것이 우선이고, 이전에도 없던 정책에는 아무것도 만들지 않는다.
 */
export function keepApply(prev: Policy[], next: Policy[]): Policy[] {
  const before = new Map(prev.map((p) => [p.id, p.apply]));
  return next.map((p) => (p.apply || !before.get(p.id) ? p : { ...p, apply: before.get(p.id) }));
}
