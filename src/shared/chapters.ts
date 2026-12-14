import type { FeedItem, Policy, Profile } from './types.ts';

/** 인생의 큰 챕터(main). 내 지금 상황에 가까운 챕터를 앞에 둔다. */
export type Main = 'work' | 'school' | 'military' | 'marriage' | 'housing' | 'money' | 'life';

export const MAIN_LABEL: Record<Main, string> = {
  work: '취업·일자리', school: '학업', military: '군 복무', marriage: '결혼·가족', housing: '주거·독립', money: '자산·금융', life: '생활·문화',
};

export interface Chapter { main: Main; sub: string }

/** 검수한 내장 정책의 분류. 여기 없는 정책(수집한 것)은 아래 키워드 규칙으로 정한다. */
const BY_ID: Record<string, Chapter> = {
  'kua-1': { main: 'work', sub: '구직 지원' }, 'kua-2': { main: 'work', sub: '구직 지원' }, 'gg-interview': { main: 'work', sub: '구직 지원' },
  'first-job-2027': { main: 'work', sub: '구직 지원' },
  'intern-hjt': { main: 'work', sub: '일경험·인턴' }, 'intern-konkuk': { main: 'work', sub: '일경험·인턴' },
  'naeil-card': { main: 'work', sub: '직업훈련' },
  'leap': { main: 'work', sub: '재직·근속' }, 'ktax-sme': { main: 'work', sub: '재직·근속' },
  'qnet-50': { main: 'work', sub: '자격·시험' }, 'gg-exam': { main: 'work', sub: '자격·시험' }, 'gangnam-exam': { main: 'work', sub: '자격·시험' },
  'jungnang-exam': { main: 'work', sub: '자격·시험' }, 'junggu-exam': { main: 'work', sub: '자격·시험' }, 'gangdong-exam': { main: 'work', sub: '자격·시험' },
  'kosaf-2027-1': { main: 'school', sub: '장학금' },
  'national-work-scholarship': { main: 'school', sub: '장학금' },
  'k-digital-training': { main: 'work', sub: '직업훈련' }, 'youth-startup-academy': { main: 'work', sub: '창업' },
  'lh-youth-jeonse': { main: 'housing', sub: '임대주택' },
  'soldier-savings': { main: 'military', sub: '전역 준비 자금' },
  'marriage-grant-2027': { main: 'marriage', sub: '결혼 지원금·세제' }, 'marriage-tax': { main: 'marriage', sub: '결혼 지원금·세제' },
  'lh-newlywed': { main: 'marriage', sub: '신혼 주거' }, 'beotimmok-newlywed': { main: 'marriage', sub: '신혼 주거' },
  'lh-seoul-4': { main: 'housing', sub: '임대주택' }, 'lh-ggnorth-3': { main: 'housing', sub: '임대주택' }, 'lh-daejeon-12': { main: 'housing', sub: '임대주택' },
  'happy-seoul': { main: 'housing', sub: '임대주택' }, 'happy-bucheon': { main: 'housing', sub: '임대주택' },
  'beotimmok-youth': { main: 'housing', sub: '월세·전세 지원' }, 'guarantee-fee': { main: 'housing', sub: '월세·전세 지원' }, 'rent-2027': { main: 'housing', sub: '월세·전세 지원' },
  'dream-account': { main: 'housing', sub: '청약·내 집 마련' },
  'future-savings-3': { main: 'money', sub: '적금·저축' }, 'naeil-savings-2027': { main: 'money', sub: '적금·저축' }, 'chance-loan-2027': { main: 'money', sub: '대출' },
  'kpass': { main: 'life', sub: '교통' }, 'culture-2026': { main: 'life', sub: '문화·여가' }, 'culture-2027': { main: 'life', sub: '문화·여가' }, 'gg-basic': { main: 'life', sub: '생활비' },
};

const RULES: [RegExp, Chapter][] = [
  [/장병|군\s?복무|전역|병역/, { main: 'military', sub: '군 복무' }],
  [/신혼|혼인|결혼/, { main: 'marriage', sub: '결혼 지원금·세제' }],
  [/월세|전세|보증금/, { main: 'housing', sub: '월세·전세 지원' }],
  [/청약|내\s?집/, { main: 'housing', sub: '청약·내 집 마련' }],
  [/임대|주택|주거/, { main: 'housing', sub: '임대주택' }],
  [/장학|등록금|학자금/, { main: 'school', sub: '장학금' }],
  [/응시료|자격시험|자격증/, { main: 'work', sub: '자격·시험' }],
  [/훈련|내일배움|교육/, { main: 'work', sub: '직업훈련' }],
  [/인턴|일경험/, { main: 'work', sub: '일경험·인턴' }],
  [/취업|구직|면접|채용|일자리|고용/, { main: 'work', sub: '구직 지원' }],
  [/적금|저축|자산|통장/, { main: 'money', sub: '적금·저축' }],
  [/대출|융자|금리/, { main: 'money', sub: '대출' }],
  [/교통|버스|지하철/, { main: 'life', sub: '교통' }],
  [/문화|예술|공연|도서|체육/, { main: 'life', sub: '문화·여가' }],
];

const BY_CATEGORY: Record<Policy['category'], Chapter> = {
  일자리: { main: 'work', sub: '구직 지원' }, 주거: { main: 'housing', sub: '임대주택' }, 금융: { main: 'money', sub: '적금·저축' },
  교육: { main: 'school', sub: '교육·학습' }, 복지문화: { main: 'life', sub: '생활비' },
};

export const isReviewed = (p: Policy): boolean => p.id in BY_ID;

export function chapterOf(p: Policy): Chapter {
  const known = BY_ID[p.id];
  if (known) return known;
  const text = `${p.name} ${p.benefit}`;
  return RULES.find(([re]) => re.test(text))?.[1] ?? BY_CATEGORY[p.category];
}

/** 내 상황에 가까운 챕터부터. 같은 순위끼리는 기본 순서를 유지한다. */
export function mainOrder(profile: Profile): Main[] {
  const first: Main[] = [];
  if (profile.employment === 'serving') first.push('military');
  if (profile.student) first.push('school');
  if (profile.married || profile.plans.some((x) => x.type === 'marriage' || (x.type === 'custom' && x.set?.married))) first.push('marriage');
  if (profile.employment === 'seeking') first.push('work');
  const all: Main[] = ['work', 'school', 'military', 'marriage', 'housing', 'money', 'life'];
  return [...new Set([...first, ...all])];
}

export interface Section { main: Main; sub: string; items: FeedItem[] }

/** main 순서(내 상황 기준) → sub 순서(처음 나온 순)로 묶는다. */
export function groupByChapter(items: FeedItem[], profile: Profile): { main: Main; total: number; subs: { sub: string; items: FeedItem[] }[] }[] {
  const out = new Map<Main, Map<string, FeedItem[]>>();
  for (const x of items) {
    const { main, sub } = chapterOf(x.policy);
    const subs = out.get(main) ?? new Map<string, FeedItem[]>();
    subs.set(sub, [...(subs.get(sub) ?? []), x]);
    out.set(main, subs);
  }
  return mainOrder(profile).filter((m) => out.has(m)).map((main) => {
    const subs = [...out.get(main)!].map(([sub, list]) => ({ sub, items: list }));
    return { main, total: subs.reduce((n, s) => n + s.items.length, 0), subs };
  });
}
