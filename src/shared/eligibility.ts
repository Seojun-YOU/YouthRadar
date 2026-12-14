import { addMonths, ageOn } from './dates.ts';
import type { Check, Education, Employment, Evaluation, Policy, Profile, SchoolCode } from './types.ts';

export const EMPLOYMENT_LABEL: Record<Employment, string> = {
  seeking: '미취업',
  sme: '중소기업 재직',
  corp: '중견·대기업·공공 재직',
  self: '자영업·프리랜서',
  serving: '군 복무 중',
};

/** 내 정보의 학력 선택지(화면에 보이는 순서) */
export const EDUCATION_LABEL: Record<Education, string> = {
  below_hs: '고졸 미만',
  hs_enrolled: '고교 재학',
  hs_expected: '고졸 예정',
  hs: '고교 졸업',
  univ_admitted: '대학 입학 예정',
  univ: '대학 재학·휴학',
  univ_expected: '대졸 예정',
  univ_grad: '대학 졸업',
  grad: '석·박사 재학',
  grad_done: '석·박사 졸업',
};

/** 정책의 학력 조건을 보여 줄 때의 이름 */
const SCHOOL_LABEL: Record<SchoolCode | 'other', string> = {
  below_hs: '고졸 미만', hs_enrolled: '고교 재학', hs_expected: '고졸 예정', hs: '고교 졸업',
  univ: '대학 재학', univ_expected: '대졸 예정', univ_grad: '대학 졸업', grad: '석·박사', other: '기타',
};

/** 학력으로 정하는 대학생 여부. 석·박사 재학은 공고마다 달라 모름이다. */
function studentOf(education: Education | null | undefined): boolean | null {
  if (!education || education === 'grad') return null;
  return education === 'univ_admitted' || education === 'univ' || education === 'univ_expected';
}

export function withEducation(p: Profile, education: Education | null): Profile {
  return { ...p, education, student: studentOf(education) };
}

/**
 * 저장된 프로필을 지금 규칙에 맞춘다. 예전 "대학생" 스위치를 켠 사람은 결과가 바뀌지 않게 학력으로 옮긴다.
 * 여러 번 적용해도 같다.
 */
export function syncStudent(p: Profile): Profile {
  const e = p.education;
  if (p.student === true) {
    if (!e || e === 'univ') return withEducation(p, 'univ');
    if (e === 'hs' || e === 'hs_expected') return withEducation(p, 'univ_admitted');
  }
  return withEducation(p, e ?? null);
}

/** 확실히 아닐 때만 탈락. 해석이 갈리면 확인 필요로 둔다. */
function matchSchool(schools: (SchoolCode | 'other')[], mine: Education | null | undefined): 'pass' | 'fail' | 'unknown' {
  if (!mine) return 'unknown';
  if (mine === 'univ_admitted') {
    // 고졸 예정인지 졸업했는지 묻지 않으므로, 두 경우의 결과가 같을 때만 판정한다
    const a = matchSchool(schools, 'hs_expected');
    return a === matchSchool(schools, 'hs') ? a : 'unknown';
  }
  const code: SchoolCode = mine === 'grad_done' ? 'grad' : mine;
  // 졸업 예정자는 아직 재학생이다
  const also = code === 'hs_expected' ? 'hs_enrolled' : code === 'univ_expected' ? 'univ' : code;
  if (schools.includes(code) || schools.includes(also)) return 'pass';
  // "고교 졸업"·"대학 졸업"이 최종 학력을 뜻하는지, 그 이상도 되는지는 공고마다 다르다
  const higher = ['univ', 'univ_expected', 'univ_grad', 'grad'].includes(code) && schools.includes('hs');
  const beyond = code === 'grad' && schools.includes('univ_grad');
  return higher || beyond || schools.includes('other') ? 'unknown' : 'fail';
}

/** 상한 나이가 끝나는 날(이날부터 대상이 아니다). 군 복무 기간을 반영한다. */
export function ageLimitDate(birth: string, maxAge: number, servedMonths: number, militaryMonths = 0): string {
  return addMonths(birth, (maxAge + 1) * 12 + Math.min(servedMonths, militaryMonths));
}

/** 가구 중위소득 구간의 위쪽 경계값(%). 200% 초과는 999로 저장한다. */
export const MEDIAN_BOUNDS = [60, 100, 120, 150, 200, 999] as const;
const medianFloor = (m: number) => MEDIAN_BOUNDS[MEDIAN_BOUNDS.indexOf(m as never) - 1] ?? 0;

function matchRegion(regions: string[], sido: string, sigungu: string): 'pass' | 'fail' | 'unknown' {
  let unknown = false;
  for (const r of regions) {
    const [rSido, ...rest] = r.split(' ');
    if (rSido !== sido) continue;
    const rSigungu = rest.join(' ');
    if (!rSigungu || rSigungu === sigungu) return 'pass';
    if (!sigungu) unknown = true;
  }
  return unknown ? 'unknown' : 'fail';
}

/**
 * 자격 판단은 AI가 아니라 이 규칙이 한다. 같은 입력이면 항상 같은 결과이고 근거(checks)를 그대로 보여 줄 수 있다.
 */
export function evaluate(policy: Pick<Policy, 'criteria'>, p: Profile, on: string, confirmed: readonly string[] = []): Evaluation {
  const c = policy.criteria;
  const checks: Check[] = [];
  const add = (key: string, label: string, state: Check['state'], detail: string) => checks.push({ key, label, state, detail });
  const tri = (v: boolean | null, want: boolean): Check['state'] => (v === null ? 'unknown' : v === want ? 'pass' : 'fail');

  const age = ageOn(p.birth, on);
  if (c.minAge !== undefined || c.maxAge !== undefined) {
    const under = c.minAge !== undefined && age < c.minAge;
    const over = c.maxAge !== undefined && on >= ageLimitDate(p.birth, c.maxAge, p.servedMonths, c.militaryMonths);
    const range =
      c.minAge === undefined ? `만 ${c.maxAge}세 이하` : c.maxAge === undefined ? `만 ${c.minAge}세 이상` : `만 ${c.minAge}~${c.maxAge}세`;
    const extended = !over && c.maxAge !== undefined && age > c.maxAge;
    add('age', range, under || over ? 'fail' : 'pass', `만 ${age}세${extended ? ' (군 복무 기간 반영)' : ''}`);
  }
  if (c.bornFrom || c.bornTo) {
    const ok = (!c.bornFrom || p.birth >= c.bornFrom) && (!c.bornTo || p.birth <= c.bornTo);
    const dot = (d?: string) => d?.replaceAll('-', '.') ?? '';
    add('born', `${dot(c.bornFrom)}~${dot(c.bornTo)} 출생`, ok ? 'pass' : 'fail', `${dot(p.birth)} 출생`);
  }
  if (c.regions?.length) {
    const s = matchRegion(c.regions, p.sido, p.sigungu);
    const shown = c.regions.length > 3 ? `${c.regions.slice(0, 3).join(', ')} 외 ${c.regions.length - 3}곳` : c.regions.join(', ');
    add('region', `${shown} 거주`, s, s === 'unknown' ? '시·군·구를 입력하면 확인돼요' : `${p.sido} ${p.sigungu}`.trim());
  }
  if (c.employment?.length) {
    add('employment', c.employment.map((e) => EMPLOYMENT_LABEL[e]).join(' 또는 '), c.employment.includes(p.employment) ? 'pass' : 'fail', EMPLOYMENT_LABEL[p.employment]);
  }
  if (c.student !== undefined) {
    add('student', c.student ? '대학생(입학 예정 포함)' : '대학 재학·휴학 중이 아님', tri(p.student, c.student), p.student === null ? '내 정보에서 학력을 입력하면 확인돼요' : p.student ? '대학생이에요' : '대학생이 아니에요');
  }
  if (c.schools?.length) {
    const s = matchSchool(c.schools, p.education);
    const names = c.schools.map((x) => SCHOOL_LABEL[x]).join('·');
    add('school', `학력: ${names}`, s, !p.education ? '내 정보에서 학력을 입력하면 확인돼요' : `${EDUCATION_LABEL[p.education]}(으)로 입력했어요`);
  }
  if (c.maxIncome !== undefined) {
    const s = p.income === null ? 'unknown' : p.income <= c.maxIncome ? 'pass' : 'fail';
    add('income', `연소득 ${c.maxIncome.toLocaleString('ko-KR')}만원 이하`, s, p.income === null ? '연소득을 입력하면 확인돼요' : `${p.income.toLocaleString('ko-KR')}만원`);
  }
  if (c.maxMedian !== undefined) {
    // 사용자는 "100~120%" 같은 구간을 고른다. 기준이 구간 한가운데면 알 수 없으므로 조건부로 둔다.
    const s = p.median === null ? 'unknown' : p.median <= c.maxMedian ? 'pass' : medianFloor(p.median) >= c.maxMedian ? 'fail' : 'unknown';
    add('median', `가구 중위소득 ${c.maxMedian}% 이하`, s, p.median === null ? '가구 소득을 입력하면 확인돼요' : p.median > 200 ? '200% 초과' : `${p.median}% 이하`);
  }
  if (c.noHome !== undefined) add('noHome', '무주택', tri(p.noHome, c.noHome), p.noHome === null ? '내 정보에서 입력하면 확인돼요' : p.noHome ? '무주택으로 입력했어요' : '주택이 있다고 입력했어요');
  if (c.livingAlone !== undefined) add('livingAlone', '부모님과 따로 거주', tri(p.livingAlone, c.livingAlone), p.livingAlone === null ? '내 정보에서 입력하면 확인돼요' : p.livingAlone ? '따로 산다고 입력했어요' : '함께 산다고 입력했어요');
  if (c.married !== undefined) add('married', c.married ? '혼인신고를 한 부부' : '미혼', tri(p.married, c.married), p.married ? '기혼으로 입력했어요' : '미혼으로 입력했어요');
  for (const label of c.confirm ?? []) {
    const ok = confirmed.includes(label);
    add(`confirm:${label}`, label, ok ? 'pass' : 'unknown', ok ? '직접 확인함' : '직접 확인이 필요해요');
  }

  const verdict = checks.some((x) => x.state === 'fail') ? 'ineligible' : checks.some((x) => x.state === 'unknown') ? 'conditional' : 'eligible';
  return { verdict, checks };
}
