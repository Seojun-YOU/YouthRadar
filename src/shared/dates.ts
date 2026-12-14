const DAY = 86_400_000;

/** 기기 시간대와 무관하게 한국 날짜를 돌려준다. */
export function todayKST(now = new Date()): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);

export const daysBetween = (from: string, to: string) => Math.round((toUTC(to) - toUTC(from)) / DAY);

export const addDays = (d: string, n: number) => new Date(toUTC(d) + n * DAY).toISOString().slice(0, 10);

/** 말일 넘침은 그 달의 마지막 날로 맞춘다(1월 31일 + 1개월 → 2월 28일). */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return first.toISOString().slice(0, 10);
}

export function ageOn(birth: string, on: string): number {
  const age = Number(on.slice(0, 4)) - Number(birth.slice(0, 4));
  return on.slice(5) < birth.slice(5) ? age - 1 : age;
}

export const koDate = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
export const koMonth = (d: string) => `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월`;
export const koWeekday = (d: string) => '일월화수목금토'[new Date(toUTC(d)).getUTCDay()] + '요일';

export function isDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUTC(s)) && new Date(toUTC(s)).toISOString().startsWith(s);
}
