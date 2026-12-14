import { describe, expect, it } from 'vitest';
import { BRIEFING_SECONDS, buildBriefing, josa, totalSeconds } from '../shared/briefing.ts';
import { addMonths, ageOn, daysBetween, isDate, todayKST } from '../shared/dates.ts';
import { keepApply, mergeSnapshot } from '../shared/diff.ts';
import { docsFrom } from '../shared/apply.ts';
import { withDocs } from '../web/api.ts';
import { evaluate, syncStudent, withEducation } from '../shared/eligibility.ts';
import { buildFeed, buildTimeline, classify, keepTracked, planName, profileAt, servable } from '../shared/feed.ts';
import { chapterOf, groupByChapter, isReviewed, mainOrder } from '../shared/chapters.ts';
import { focus, interested, isOffTopic, topicsOf } from '../shared/interest.ts';
import { reminders } from '../shared/reminders.ts';
import { benefitLine, whyOf } from '../shared/why.ts';
import { revealRadius } from '../web/reveal.ts';
import { fitHeight } from '../web/viewport.ts';
import { seedPolicies } from '../data/policies.ts';
import { icsForAll } from '../web/ics.ts';
import type { Contest, Criteria, Period, PlanType, Policy, Profile } from '../shared/types.ts';
import { contests } from '../data/contests.ts';
import { buildContests, classifyContest, contestReminders, contestWhy, jobsOf, pickedContests, prizeHeadline } from '../shared/contests.ts';

const TODAY = '2026-12-11';
const me: Profile = {
  birth: '2001-05-20', sido: '경기', sigungu: '수원시', employment: 'seeking', student: false,
  income: 0, median: 100, noHome: true, livingAlone: true, married: false, servedMonths: 0, plans: [],
};
const policy = (criteria: Criteria = {}, period: Period = { kind: 'always' }): Policy => ({
  id: 'x', name: '테스트 정책', org: '기관', category: '일자리', summary: '', benefit: '월 10만원', period, criteria, docs: [],
  applyUrl: 'https://example.com', source: { name: '', url: '', grade: 'official' }, checkedAt: TODAY,
});
const ends = (end: string, start?: string) => policy({}, { kind: 'range', start, end });
const bucket = (p: Policy, who = me) => classify(p, who, TODAY).bucket;
const plan = (type: PlanType, date: string, extra = {}) => ({ id: type, type, date, ...extra });

describe('날짜', () => {
  it('한국 시간 자정 기준으로 오늘을 계산한다', () => {
    expect(todayKST(new Date('2026-12-10T15:00:00Z'))).toBe('2026-12-11');
    expect(todayKST(new Date('2026-12-10T14:59:59Z'))).toBe('2026-12-10');
  });
  it('생일 전후로 만 나이가 바뀐다', () => {
    expect(ageOn('2001-12-12', TODAY)).toBe(24);
    expect(ageOn('2001-12-11', TODAY)).toBe(25);
  });
  it('말일과 연말을 넘긴다', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-11', 1)).toBe('2027-01-11');
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
  it('없는 날짜를 거른다', () => {
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('2026-02-28')).toBe(true);
  });
});

describe('마감과 D+7', () => {
  it('마감 당일은 아직 신청할 수 있다', () => expect(bucket(ends(TODAY))).toBe('now'));
  it('D+1부터 D+7까지 최근 마감으로 보여 준다', () => {
    expect(bucket(ends('2026-12-10'))).toBe('missed');
    expect(bucket(ends('2026-12-04'))).toBe('missed');
  });
  it('D+8부터는 숨긴다', () => expect(bucket(ends('2026-12-03'))).toBe('hidden'));
  it('자격이 없던 정책은 최근 마감에 넣지 않는다', () => {
    expect(bucket({ ...ends('2026-12-10'), criteria: { regions: ['부산'] } })).toBe('hidden');
  });
  it('접수 전이면 앞으로 신청 가능으로 본다', () => expect(bucket(ends('2026-12-16', '2026-12-14'))).toBe('future'));
});

describe('자격 판단', () => {
  const verdict = (c: Criteria, who = me, confirmed: string[] = []) => evaluate(policy(c), who, TODAY, confirmed).verdict;
  it('모르는 값은 탈락이 아니라 조건부다', () => {
    expect(verdict({ maxIncome: 5000 }, { ...me, income: null })).toBe('conditional');
    expect(verdict({ maxIncome: 5000 }, { ...me, income: 5000 })).toBe('eligible');
    expect(verdict({ maxIncome: 5000 }, { ...me, income: 5001 })).toBe('ineligible');
  });
  it('직접 확인할 조건을 모두 체크하면 신청 가능이 된다', () => {
    expect(verdict({ confirm: ['가', '나'] }, me, ['가'])).toBe('conditional');
    expect(verdict({ confirm: ['가', '나'] }, me, ['가', '나'])).toBe('eligible');
  });
  it('탈락 조건이 하나라도 있으면 해당 없음이다', () => {
    expect(verdict({ maxAge: 20, confirm: ['가'] }, me, ['가'])).toBe('ineligible');
  });
  it('만 34세 상한은 35번째 생일에 끝난다', () => {
    expect(verdict({ maxAge: 34 }, { ...me, birth: '1991-12-12' })).toBe('eligible');
    expect(verdict({ maxAge: 34 }, { ...me, birth: '1991-12-11' })).toBe('ineligible');
  });
  it('군 복무 기간만큼, 정해진 한도까지 나이를 늘려 준다', () => {
    const old = { ...me, birth: '1990-12-11', servedMonths: 18 }; // 만 36세. 35번째 생일 + 18개월 = 2027-06-11
    expect(verdict({ maxAge: 34, militaryMonths: 36 }, old)).toBe('eligible');
    expect(verdict({ maxAge: 34, militaryMonths: 6 }, old)).toBe('ineligible');
    expect(verdict({ maxAge: 34 }, old)).toBe('ineligible');
  });
  it('중위소득 구간이 기준을 걸칠 때만 조건부로 둔다', () => {
    expect(verdict({ maxMedian: 110 }, { ...me, median: 100 })).toBe('eligible'); // 60~100%는 전부 110% 이하
    expect(verdict({ maxMedian: 110 }, { ...me, median: 120 })).toBe('conditional'); // 100~120% 구간은 110%를 걸친다
    expect(verdict({ maxMedian: 110 }, { ...me, median: 150 })).toBe('ineligible'); // 120~150%는 전부 초과
    expect(verdict({ maxMedian: 100 }, { ...me, median: 120 })).toBe('ineligible'); // 100~120%는 전부 100% 초과
    expect(verdict({ maxMedian: 100 }, { ...me, median: 999 })).toBe('ineligible');
    expect(verdict({ maxMedian: 100 }, { ...me, median: null })).toBe('conditional');
  });
  it('시·도와 시·군·구를 구분하고, 시·군·구를 모르면 조건부다', () => {
    const seoul = { ...me, sido: '서울', sigungu: '마포구' };
    expect(verdict({ regions: ['서울'] }, seoul)).toBe('eligible');
    expect(verdict({ regions: ['서울 강남구'] }, seoul)).toBe('ineligible');
    expect(verdict({ regions: ['서울 강남구'] }, { ...seoul, sigungu: '' })).toBe('conditional');
    expect(verdict({ regions: ['부산 중구'] }, { ...seoul, sigungu: '중구' })).toBe('ineligible');
  });
});

describe('미래 예측', () => {
  it('입대 계획이 있으면 장병 혜택이 미래로 잡힌다', () => {
    const p = policy({ employment: ['serving'] });
    expect(bucket(p)).toBe('none');
    expect(classify(p, { ...me, plans: [plan('military', '2027-03-01')] }, TODAY)).toMatchObject({ bucket: 'future', future: { date: '2027-03-01' } });
  });
  it('이사 계획은 지역 조건에 반영된다', () => {
    expect(bucket(policy({ regions: ['서울'] }), { ...me, plans: [plan('move', '2027-02-01', { sido: '서울' })] })).toBe('future');
  });
  it('계획일에 이미 마감된 정책은 미래로 잡지 않는다', () => {
    const p = { ...ends('2026-12-31'), criteria: { married: true } };
    expect(bucket(p, { ...me, plans: [plan('marriage', '2027-05-01')] })).toBe('none');
    expect(bucket(p, { ...me, plans: [plan('marriage', '2026-12-20')] })).toBe('future');
  });
  it('이미 지난 계획은 현재 상태로 본다', () => {
    expect(bucket(policy({ married: true }), { ...me, plans: [plan('marriage', '2026-12-01')] })).toBe('now');
  });
  it('취업하면 끝나는 혜택을 타임라인에서 알려 준다', () => {
    const who = { ...me, plans: [plan('job', '2027-03-01', { jobKind: 'sme' })] };
    const t = buildTimeline(buildFeed([policy({ employment: ['seeking'] })], who, TODAY), who, TODAY);
    expect(t.map((x) => [x.kind, x.date])).toEqual([['plan', '2027-03-01'], ['lose', '2027-03-01']]);
  });
  it('직접 만든 계획은 고른 항목만 예정일부터 바꾼다', () => {
    const p = policy({ employment: ['serving'], regions: ['서울'] });
    const quit = plan('custom', '2027-03-01', { name: '퇴사', set: { employment: 'serving', sido: '서울' } });
    expect(bucket(p, { ...me, plans: [quit] })).toBe('future');
    expect(classify(p, { ...me, plans: [quit] }, TODAY).future).toMatchObject({ date: '2027-03-01', reason: '퇴사 계획을 반영하면' });
    // 예정일 전날까지는 현재 상태 그대로
    expect(profileAt({ ...me, plans: [quit] }, '2027-02-28')).toMatchObject({ employment: 'seeking', sido: '경기' });
    expect(profileAt({ ...me, plans: [quit] }, '2027-03-01')).toMatchObject({ employment: 'serving', sido: '서울', sigungu: '', student: false });
  });
  it('직접 만든 계획에서 고르지 않은 항목은 그대로 두고, 소득을 모름으로 바꾸면 조건부가 된다', () => {
    const nothing = plan('custom', '2027-03-01', { name: '메모', set: {} });
    expect(profileAt({ ...me, plans: [nothing] }, '2027-03-01')).toMatchObject({ employment: 'seeking', income: 0, median: 100 });
    expect(profileAt({ ...me, plans: [plan('custom', '2027-03-01', { name: '메모' })] }, '2027-03-01')).toMatchObject({ income: 0 });
    const unknown = plan('custom', '2027-03-01', { name: '창업', set: { income: null } });
    expect(profileAt({ ...me, plans: [unknown] }, '2027-03-01')).toMatchObject({ income: null, median: null });
  });
  it('직접 만든 계획의 이름이 타임라인에 나온다', () => {
    const who = { ...me, plans: [plan('custom', '2027-03-01', { name: '졸업', set: { student: false } })] };
    expect(buildTimeline([], who, TODAY)[0]).toMatchObject({ kind: 'plan', title: '졸업' });
    expect(planName({ id: 'a', type: 'custom', date: '2027-03-01', name: '  ' })).toBe('내 계획');
  });
  it('직접 만든 계획이 결혼을 담으면 결혼 관심으로 본다', () => {
    const student = { ...me, student: true };
    expect(interested('marriage', student)).toBe(false);
    expect(interested('marriage', { ...student, plans: [plan('custom', '2027-03-01', { name: '식', set: { married: true } })] })).toBe(true);
  });
  it('나이가 차면 열리는 혜택과 끝나는 혜택을 찾는다', () => {
    expect(bucket(policy({ minAge: 26 }))).toBe('future');
    const t = buildTimeline(buildFeed([policy({ maxAge: 25 })], me, TODAY), me, TODAY);
    expect(t).toMatchObject([{ kind: 'lose', date: '2027-05-20' }]);
  });
});

describe('변경 감지', () => {
  it('신청 기간이 바뀌면 이력을 남기고 이전 이력도 보존한다', () => {
    const [v2] = mergeSnapshot([ends('2026-12-31')], [ends('2026-12-16')], '2026-12-11');
    expect(v2.changes).toMatchObject([{ what: '신청 기간', to: '~2026-12-16' }]);
    const [v3] = mergeSnapshot([v2], [ends('2026-12-18')], '2026-12-12');
    expect(v3.changes).toHaveLength(2);
    expect(mergeSnapshot([v3], [ends('2026-12-18')], '2026-12-13')[0].changes).toHaveLength(2);
  });
  it('첫 수집에서는 모든 정책을 신규로 표시하지 않는다', () => {
    expect(mergeSnapshot([], [policy()], TODAY)[0].postedAt).toBeUndefined();
    expect(mergeSnapshot([{ ...policy(), id: 'y' }], [policy()], TODAY)[0].postedAt).toBe(TODAY);
  });
  it('새로 연결한 출처의 첫 수집분은 신규로 표시하지 않는다', () => {
    const other = { ...policy(), id: 'y', source: { ...policy().source, name: '다른 출처' } };
    expect(mergeSnapshot([other], [policy()], TODAY)[0].postedAt).toBeUndefined();
  });
});

describe('1분 브리핑', () => {
  const people: Profile[] = [
    me,
    { ...me, student: true, sido: '서울', sigungu: '강남구', birth: '2006-03-01' },
    { ...me, employment: 'sme', income: 3200, married: true },
    { ...me, birth: '1980-01-01', sido: '제주', noHome: false, median: 999 },
    { ...me, income: null, median: null, noHome: null, livingAlone: null, sigungu: '' },
  ];
  it.each(people.map((p, i) => [i, p] as const))('사람 %i: 60초를 넘지 않고 인사와 마무리가 있다', (_, who) => {
    const lines = buildBriefing(buildFeed(seedPolicies, who, TODAY), TODAY);
    expect(totalSeconds(lines)).toBeLessThanOrEqual(BRIEFING_SECONDS);
    expect(lines[0]).toContain('12월 11일');
    expect(lines.at(-1)).toContain('확인');
  });
  it('보여 줄 정책이 없어도 말이 된다', () => expect(buildBriefing([], TODAY)).toHaveLength(2));
  it('조사를 받침에 맞춘다', () => {
    expect(josa('장학금', '은', '는')).toBe('장학금은');
    expect(josa('청약통장(청년)', '이', '가')).toBe('청약통장(청년)이');
    expect(josa('카드', '은', '는')).toBe('카드는');
  });
});

describe('내장 데이터', () => {
  it('id가 겹치지 않고 날짜와 링크가 올바르다', () => {
    expect(new Set(seedPolicies.map((p) => p.id)).size).toBe(seedPolicies.length);
    for (const p of seedPolicies) {
      if (p.period.kind === 'range') {
        expect(isDate(p.period.end), p.id).toBe(true);
        if (p.period.start) expect(p.period.start <= p.period.end, p.id).toBe(true);
      }
      expect(p.source.url, p.id).toMatch(/^https:\/\//);
      expect(p.applyUrl, p.id).toMatch(/^https:\/\//);
    }
  });
  it('2026-12-11 경기 미취업 청년의 대표 결과', () => {
    const feed = buildFeed(seedPolicies, me, TODAY);
    const ids = (b: string) => feed.filter((x) => x.bucket === b).map((x) => x.policy.id);
    expect(ids('missed')).toEqual(['gg-exam', 'intern-konkuk']);
    expect(ids('now')).toEqual(expect.arrayContaining(['kua-2', 'qnet-50']));
    expect(ids('future')).toEqual(expect.arrayContaining(['lh-seoul-4', 'rent-2027', 'culture-2027']));
    expect(ids('none')).toContain('soldier-savings');
    expect(ids('hidden')).toContain('gg-basic');
  });
});

describe('관심 분야(대학생의 주택·결혼 정책)', () => {
  const student: Profile = { ...me, student: true, livingAlone: false };
  const of = (who: Profile) => buildFeed(seedPolicies, who, TODAY);
  const ids = (xs: ReturnType<typeof of>) => xs.map((x) => x.policy.id);
  const housing = ['lh-seoul-4', 'happy-seoul', 'beotimmok-youth', 'rent-2027', 'dream-account'];

  it('대학생은 이사·결혼 계획이 없으면 주거·결혼에 관심이 없는 것으로 본다', () => {
    expect(interested('housing', student)).toBe(false);
    expect(interested('marriage', student)).toBe(false);
    expect(interested('housing', { ...student, plans: [plan('move', '2027-03-01')] })).toBe(true);
    expect(interested('housing', me)).toBe(true);
  });
  it('관심 밖 정책은 오늘 화면용 목록(focus)에서 빠지지만 전체 목록에는 남는다', () => {
    const feed = of({ ...student, sido: '서울', sigungu: '강남구' });
    for (const id of housing) {
      const x = feed.find((f) => f.policy.id === id)!;
      expect(x.offTopic, id).toBe(true);
      expect(ids(focus(feed))).not.toContain(id);
    }
    expect(ids(feed)).toEqual(expect.arrayContaining(housing));
  });
  it('관심 밖이어도 자격 판정(bucket)은 바뀌지 않는다', () => {
    const a = of({ ...student, sido: '서울' }), b = of({ ...student, sido: '서울', interests: { housing: true } });
    expect(a.map((x) => x.bucket)).toEqual(b.map((x) => x.bucket));
  });
  it('사용자가 직접 켜면 기본값보다 우선한다', () => {
    const feed = of({ ...student, interests: { housing: true } });
    expect(feed.find((x) => x.policy.id === 'lh-seoul-4')!.offTopic).toBe(false);
  });
  it('주택·결혼과 무관한 정책(응시료, 취업지원)은 대학생에게도 그대로 보인다', () => {
    const shown = ids(focus(of(student)));
    expect(shown).toEqual(expect.arrayContaining(['qnet-50', 'kua-2']));
  });
  it('관심 밖 정책은 브리핑에서 빠진다', () => {
    const lines = buildBriefing(focus(of({ ...student, sido: '서울', sigungu: '강남구' })), TODAY).join(' ');
    expect(lines).not.toMatch(/행복주택|매입임대|버팀목|월세/);
  });
});

describe('인생 챕터(main/sub) 분류', () => {
  it('내장 정책은 모두 검수한 분류를 가진다(키워드 추정에 기대지 않는다)', () => {
    for (const p of seedPolicies) expect(isReviewed(p), p.id).toBe(true);
    expect(chapterOf(seedPolicies.find((p) => p.id === 'lh-newlywed')!).main).toBe('marriage');
    expect(chapterOf(seedPolicies.find((p) => p.id === 'soldier-savings')!).main).toBe('military');
  });
  it('수집한 정책(처음 보는 id)은 이름 키워드로 분류한다', () => {
    const p = (name: string, category: Policy['category'] = '복지문화') => ({ ...policy(), id: 'live-1', name, category });
    expect(chapterOf(p('청년 월세 한시 특별지원')).main).toBe('housing');
    expect(chapterOf(p('신혼부부 임차보증금 이자 지원')).main).toBe('marriage');
    expect(chapterOf(p('국가자격시험 응시료 환급')).sub).toBe('자격·시험');
    expect(chapterOf(p('이름만으로 알 수 없는 사업', '금융')).main).toBe('money');
  });
  it('내 상황에 가까운 챕터가 앞에 온다', () => {
    expect(mainOrder({ ...me, student: true, employment: 'seeking' }).slice(0, 2)).toEqual(['school', 'work']);
    expect(mainOrder({ ...me, employment: 'serving' })[0]).toBe('military');
    expect(mainOrder({ ...me, married: true })[0]).toBe('marriage');
    expect(new Set(mainOrder(me)).size).toBe(7);
  });
  it('묶은 뒤에도 항목이 빠지거나 겹치지 않는다', () => {
    const feed = buildFeed(seedPolicies, me, TODAY).filter((x) => x.bucket === 'now' || x.bucket === 'maybe');
    const groups = groupByChapter(feed, me);
    expect(groups.flatMap((g) => g.subs.flatMap((s) => s.items)).map((x) => x.policy.id).sort()).toEqual(feed.map((x) => x.policy.id).sort());
  });
});

describe('캘린더 알림 일정', () => {
  const at = (p: Policy, who = me) => buildFeed([p], who, TODAY);
  const none = () => false;
  it('마감 당일(D-0)은 포함하고 지난 정책·상시 정책은 뺀다', () => {
    expect(reminders(at(ends('2026-12-11')), none)).toMatchObject([{ kind: 'deadline', date: '2026-12-11' }]);
    expect(reminders(at(ends('2026-12-10')), none)).toEqual([]);
    expect(reminders(at(policy()), none)).toEqual([]);
  });
  it('이미 신청했거나 결과가 난 정책, 자격이 안 되는 정책은 알리지 않는다', () => {
    expect(reminders(at(ends('2026-12-20')), (id) => id === 'x')).toEqual([]);
    expect(reminders(at({ ...ends('2026-12-20'), criteria: { maxAge: 20 } }), none)).toEqual([]);
  });
  it('앞으로 열리는 정책은 접수 시작일에 알리고, 마감일은 같이 알리지 않는다', () => {
    const upcoming = ends('2027-01-31', '2027-01-05');
    expect(at(upcoming)[0]!.bucket).toBe('future');
    expect(reminders(at(upcoming), none)).toMatchObject([{ kind: 'start', date: '2027-01-05' }]); // 마감일 일정은 따로 없다
    expect(reminders(at(upcoming), none)).toHaveLength(1);
  });
  it('날짜순으로 정렬하고 캘린더 파일에 알림과 이스케이프를 넣는다', () => {
    const a = ends('2026-12-30'), b = { ...ends('2026-12-15'), id: 'y', name: '청년, 월세; 지원' };
    const list = reminders(buildFeed([a, b], me, TODAY), none);
    expect(list.map((r) => r.date)).toEqual(['2026-12-15', '2026-12-30']);
    const ics = icsForAll(list, new Date('2026-12-11T00:00:00Z'));
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.match(/TRIGGER:-P3D/g)).toHaveLength(2);
    expect(ics.match(/TRIGGER:-P1D/g)).toHaveLength(2);
    expect(ics).toContain('SUMMARY:마감: 청년\\, 월세\\; 지원');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261215');
    expect(ics).toContain('UID:y-deadline-20261215@youthradar');
  });
  it('접수 시작 일정은 하루 전과 당일에 알린다', () => {
    const ics = icsForAll(reminders(at(ends('2027-01-31', '2027-01-05')), none), new Date('2026-12-11T00:00:00Z'));
    expect(ics).toContain('SUMMARY:접수 시작: 테스트 정책');
    expect(ics).toContain('TRIGGER:PT0S');
    expect(ics).not.toContain('TRIGGER:-P3D');
  });
});

describe('분야 분류 보정', () => {
  const named = (name: string, benefit = '', category: Policy['category'] = '복지문화', criteria: Policy['criteria'] = {}): Policy => ({ ...policy(), name, benefit, category, criteria });
  it('결혼장려금은 카테고리가 주거여도 결혼 분야만이다', () => {
    expect(topicsOf(named('논산시 청년결혼축하금 지원', '', '주거'))).toEqual(['marriage']);
    expect(topicsOf(named('결혼장려금 지원', '결혼장려금 총 400만원', '주거'))).toEqual(['marriage']);
  });
  it('청년과 신혼부부가 함께 대상이면 결혼 분야로 숨기지 않는다', () => {
    expect(topicsOf(named('청년 및 신혼부부 주거자금 대출이자 지원', '청년: 주택구입 대출이자'))).toEqual(['housing']);
    expect(isOffTopic(named('청년 및 신혼부부 주거자금 대출이자 지원', '청년: 주택구입 대출이자'), { ...me, student: true })).toBe(true); // 주거는 여전히 대학생 관심 밖
    expect(isOffTopic(named('청년·신혼부부 취업 지원', '청년과 신혼부부'), { ...me, student: true })).toBe(false);
  });
  it('신혼부부 전용(기혼 조건)이면 결혼 분야다', () => {
    expect(topicsOf(named('신혼부부 주택 전세자금', '', '주거', { married: true }))).toEqual(['marriage', 'housing']);
    expect(topicsOf(named('신혼부부 임차료 지원', '신혼부부 대상'))).toEqual(['marriage']);
  });
  it('주거 카테고리·무주택 조건은 계속 주거 분야다', () => {
    expect(topicsOf(named('LH 매입임대', '', '주거'))).toEqual(['housing']);
    expect(topicsOf(named('청년 지원', '', '복지문화', { noHome: true }))).toEqual(['housing']);
  });
});

describe('"왜" 한 줄', () => {
  const w = (name: string, summary = '') => whyOf({ name, summary });
  it('사람이 쓴 문장이 있으면 그것을 우선한다', () => {
    expect(whyOf({ name: '청년 월세 지원', summary: '', why: '내가 쓴 문장' })).toBe('내가 쓴 문장');
  });
  it('이름·요약의 키워드로 어떤 부담을 덜어 주는지 말한다', () => {
    expect(w('청년 월세 지원')).toContain('월세');
    expect(w('청년 국가자격시험 응시료 지원')).toContain('응시료');
    expect(w('청년 면접정장 무료대여')).toContain('정장');
    expect(w('신혼부부 전세자금 대출이자 지원')).toContain('이자'); // 월세보다 이자가 먼저
    expect(w('공주시 결혼장려금 지원')).toContain('결혼');
  });
  it('요약에만 있는 단어로는 넓은 분야를 추측하지 않는다', () => {
    expect(w('청년 1인 소상공인·농어업인 출산급여 지원', '창업 소상공인 농어업인')).toBeUndefined();
    expect(w('청년근로자 연봉 지원', '저축 자산형성 지원')).not.toContain('목돈');
  });
  it('변경·중지 같은 절차 신청에는 붙이지 않는다', () => {
    expect(w('청년월세 지원사업 변경신청(세종시 거주)', '월세 지원')).toBeUndefined();
    expect(w('청년월세 지원사업 중지신청', '월세 지원')).toBeUndefined();
  });
  it('미취업·장병 같은 말에 잘못 걸리지 않는다', () => {
    expect(w('무료 소송대리 서비스(청년미취업자 및 대학생)')).toBeUndefined();
    expect(w('청년장병 취업상담 및 일자리지원')).toContain('일자리');
    expect(w('K-패스')).toContain('교통비');
    expect(w('경기도 청년 월세 지원')).toContain('월세');
  });
  it('근거가 없으면 만들지 않는다', () => {
    expect(w('청년 구정참여 마일리지 및 인센티브 제공', '구정 참여 활동')).toBeUndefined();
  });
  it('규칙이 만든 문장에는 숫자·날짜·금액이 없다', () => {
    const names = ['월세', '응시료', '면접정장', '이사비', '대출이자', '결혼장려금', '신용회복', '자립정착금', '입영지원금', '상해보험', '저축통장', '교통비', '문화패스', '창업', '귀농', '장학금', '건강검진', '일자리', '교육훈련'];
    for (const n of names) expect(w(`청년 ${n} 지원`) ?? '', n).not.toMatch(/[0-9%]/);
  });
  it('내장 정책은 모두 한 줄이 있고 숫자가 혜택 문구 안에 있는 것만 쓴다', () => {
    for (const p of seedPolicies) {
      expect(p.why, p.id).toBeTruthy();
      for (const num of p.why!.match(/\d+/g) ?? []) expect(`${p.benefit} ${p.summary} ${p.name}`, `${p.id}: ${num}`).toContain(num);
    }
  });
});

describe('탭 이동 원형 애니메이션', () => {
  it('누른 지점에서 가장 먼 모서리까지 퍼진다', () => {
    expect(revealRadius(0, 0, 300, 400)).toBe(500); // 3-4-5
    expect(revealRadius(300, 400, 300, 400)).toBe(500);
    expect(revealRadius(150, 800, 300, 900)).toBeCloseTo(Math.hypot(150, 800));
  });
  it('가운데를 눌러도 모서리까지 닿는다', () => {
    expect(revealRadius(150, 200, 300, 400)).toBe(250);
  });
});

describe('목록에 함께 보일 혜택 문구', () => {
  it('짧고 온전한 문구만 쓴다', () => {
    expect(benefitLine({ benefit: '월 60만원씩 6개월' })).toBe('월 60만원씩 6개월');
    expect(benefitLine({ benefit: '1회 5만원(1인 연간 최대 2회 10만원)' })).toContain('5만원');
  });
  it('잘렸거나 공고문 머리말이 섞인 문구는 버린다', () => {
    expect(benefitLine({ benefit: '사 업 명: 연천군 귀농 청년농업인 주거비 지원사업 ○ 신청기간: 20…' })).toBeUndefined();
    expect(benefitLine({ benefit: '지원내용: 가구당 월 20만원 이내' })).toBeUndefined();
    expect(benefitLine({ benefit: '가'.repeat(41) })).toBeUndefined();
    expect(benefitLine({ benefit: '' })).toBeUndefined();
  });
});

describe('수집 실패 시 신청 안내 유지(keepApply)', () => {
  const guide = (t: string) => ({ steps: [{ label: t, text: t }] });
  const p = (id: string, apply?: ReturnType<typeof guide>): Policy => ({ ...policy(), id, ...(apply ? { apply } : {}) });
  it('이번에 못 받았으면 이전 안내를 이어 쓴다', () => {
    expect(keepApply([p('a', guide('이전'))], [p('a')])[0]!.apply).toEqual(guide('이전'));
  });
  it('이번에 받은 안내가 있으면 그것이 우선이다', () => {
    expect(keepApply([p('a', guide('이전'))], [p('a', guide('새것'))])[0]!.apply).toEqual(guide('새것'));
  });
  it('이전에도 없던 정책에는 안내를 만들지 않는다', () => {
    expect(keepApply([p('a')], [p('a')])[0]!.apply).toBeUndefined();
    expect(keepApply([p('a', guide('이전'))], [p('b')])[0]!.apply).toBeUndefined();
  });
  it('이전 목록이 비어 있어도 그대로 돌려 주고, 순서와 개수를 바꾸지 않는다', () => {
    const next = [p('a'), p('b', guide('새것')), p('c')];
    const out = keepApply([], next);
    expect(out.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(out[1]!.apply).toEqual(guide('새것'));
  });
});

describe('구비서류 → 체크리스트(docsFrom)', () => {
  it('쉼표·하이픈·번호로 깔끔하게 나뉠 때만 나눈다', () => {
    expect(docsFrom('신분증, 주민등록등본(검진일 기준 1개월 이내 발급)')).toEqual(['신분증', '주민등록등본(검진일 기준 1개월 이내 발급)']);
    expect(docsFrom('1. 임대차계약서 2. 월세이체 증빙서류 3. 변경신청서식(작성 및 서명 필수)')).toEqual(['임대차계약서', '월세이체 증빙서류', '변경신청서식(작성 및 서명 필수)']);
    expect(docsFrom('자립정착금 사용계획서 -신분증 -통장사본')).toEqual(['자립정착금 사용계획서', '신분증', '통장사본']);
  });
  it('괄호 안의 쉼표에서는 나누지 않는다', () => {
    expect(docsFrom('신청서, 지출 증빙자료(현금영수증, 카드결제 등), 통장사본')).toEqual(['신청서', '지출 증빙자료(현금영수증, 카드결제 등)', '통장사본']);
  });
  it('머리말과 끝말(등·각·1부)을 걷어 낸다', () => {
    expect(docsFrom('신청인 제출서류 - 주민등록초본 1부, 급여 명세서 1부 등')).toEqual(['주민등록초본', '급여 명세서']);
  });
  it('조건별 서류·설명 문장·한 덩어리·잘린 글은 만들지 않는다', () => {
    expect(docsFrom('신청서 및 증빙서류')).toEqual([]);
    expect(docsFrom('신혼부부 신청서, 혼인관계증명서 ※ 소득이 있는 경우 소득증빙')).toEqual([]);
    expect(docsFrom('신분증을 가지고 방문하여 신청서를 작성합니다')).toEqual([]);
    expect(docsFrom('신청서, 주민등록등본, 가족관계증…')).toEqual([]);
    expect(docsFrom(undefined)).toEqual([]);
    expect(docsFrom('')).toEqual([]);
  });
  it('항목은 8개까지, 중복은 하나로', () => {
    expect(docsFrom('가가, 나나, 다다, 라라, 마마, 바바, 사사, 아아, 자자')).toEqual([]);
    expect(docsFrom('신청서, 신청서, 통장사본')).toEqual(['신청서', '통장사본']);
  });
  it('withDocs는 서류가 비어 있는 정책에만 채우고 이미 있는 목록은 그대로 둔다', () => {
    const mk = (docs: string[], text?: string): Policy => ({ ...policy(), docs, ...(text ? { apply: { docs: text } } : {}) });
    const out = withDocs({ mode: 'live', updatedAt: '2026-12-11', ai: false, canCollect: false, policies: [mk([], '신청서, 통장사본'), mk(['내장 서류'], '신청서, 통장사본'), mk([], '서류 일체')] }).policies;
    expect(out[0]!.docs).toEqual(['신청서', '통장사본']);
    expect(out[1]!.docs).toEqual(['내장 서류']);
    expect(out[2]!.docs).toEqual([]);
  });
});

describe('공모전 매칭', () => {
  const contest = (over: Partial<Contest> = {}): Contest => ({
    id: 'c1', name: '테스트 공모전', org: '주최', fields: ['tech'], summary: '', prize: '대상 100만원',
    period: { kind: 'range', start: '2026-12-01', end: '2026-12-31' }, criteria: {}, applyUrl: 'https://example.com',
    source: { name: '공식', url: 'https://example.com', grade: 'official' }, checkedAt: TODAY, ...over,
  });
  const who = { ...me, contestFields: ['tech' as const], goalJob: 'dev' as const };

  it('마감 당일(D-0)은 참여할 수 있고, 하루 지나면 뺀다', () => {
    expect(classifyContest(contest({ period: { kind: 'range', end: TODAY } }), me, TODAY)?.timing.label).toBe('오늘 마감');
    expect(classifyContest(contest({ period: { kind: 'range', end: '2026-12-10' } }), me, TODAY)).toBeUndefined();
  });
  it('자격이 안 맞으면 뺀다(나이 상한·학생 전용)', () => {
    expect(classifyContest(contest({ criteria: { maxAge: 20 } }), me, TODAY)).toBeUndefined();
    expect(classifyContest(contest({ criteria: { student: true } }), { ...me, student: false }, TODAY)).toBeUndefined();
    expect(classifyContest(contest({ criteria: { student: true } }), { ...me, student: true }, TODAY)?.status).toBe('open');
  });
  it('모르는 값이 있으면 탈락이 아니라 확인 필요(maybe)다', () => {
    expect(classifyContest(contest({ criteria: { confirm: ['팀을 꾸릴 수 있어요'] } }), me, TODAY)?.status).toBe('maybe');
    expect(classifyContest(contest({ criteria: { confirm: ['팀을 꾸릴 수 있어요'] } }), me, TODAY, ['팀을 꾸릴 수 있어요'])?.status).toBe('open');
  });
  it('접수 전·공고 전은 soon으로 둔다', () => {
    expect(classifyContest(contest({ period: { kind: 'range', start: '2027-01-05', end: '2027-02-05' } }), me, TODAY)?.status).toBe('soon');
    expect(classifyContest(contest({ period: { kind: 'expected', around: '2027-03-01', label: '2027년 3월 예정' } }), me, TODAY)?.status).toBe('soon');
  });
  it('목표 직무 → 관심 분야 → 나머지 순으로 나누고, 마감이 가까운 순으로 정렬한다', () => {
    const list = [
      contest({ id: 'a', name: 'A', fields: ['art'], period: { kind: 'range', end: '2026-12-20' } }),
      contest({ id: 'b', name: 'B', fields: ['tech'], period: { kind: 'range', end: '2026-12-30' } }),
      contest({ id: 'c', name: 'C', fields: ['tech'], period: { kind: 'range', end: '2026-12-15' } }),
      contest({ id: 'd', name: 'D', fields: ['idea'], period: { kind: 'range', end: '2026-12-12' } }),
      contest({ id: 'e', name: 'E', fields: ['tech'], period: { kind: 'range', end: '2026-12-01' } }), // 마감
      contest({ id: 'f', name: 'F', fields: ['tech'], criteria: { maxAge: 18 } }), // 자격 안 됨
    ];
    const g = buildContests(list, who, TODAY);
    expect(g.job.map((x) => x.contest.id)).toEqual(['c', 'b']);
    expect(g.interest).toEqual([]);
    expect(g.other.map((x) => x.contest.id)).toEqual(['d', 'a']);
    expect(g.hidden).toBe(2);
  });
  it('관심 분야만 맞고 직무는 다르면 관심 그룹에 든다(한 공모전은 한 그룹에만)', () => {
    const g = buildContests([contest({ fields: ['tech', 'design'] })], { ...me, contestFields: ['design'], goalJob: 'marketing' }, TODAY);
    expect(g.job).toEqual([]);
    expect(g.interest).toHaveLength(1);
    expect(g.other).toEqual([]);
  });
  it('관심·직무를 안 정했으면 전부 "그 밖에"로 보이고 이유 문장은 없다', () => {
    const g = buildContests([contest()], me, TODAY);
    expect(g.other).toHaveLength(1);
    expect(contestWhy(g.other[0]!, me)).toBeUndefined();
  });
  it('이어지는 이유를 직무와 분야로 설명한다(입상 효과를 주장하지 않는다)', () => {
    const x = classifyContest(contest(), who, TODAY)!;
    const why = contestWhy(x, who)!;
    expect(why).toContain('개발 직무와 같은 분야');
    expect(why).toContain('관심 분야: IT·개발·데이터');
    expect(why).not.toMatch(/유리|가산|합격|채용/);
  });
  it('캘린더 일정: 접수 중이면 마감, 접수 전이면 시작+마감, 마감 당일도 담고 지난 건 뺀다', () => {
    const open = classifyContest(contest({ id: 'o', period: { kind: 'range', end: TODAY } }), me, TODAY)!;
    const soon = classifyContest(contest({ id: 's', period: { kind: 'range', start: '2027-01-05', end: '2027-02-05' } }), me, TODAY)!;
    const rem = contestReminders([soon, open]);
    expect(rem.map((r) => `${r.policyId}:${r.kind}:${r.date}`)).toEqual([`o:deadline:${TODAY}`, 's:start:2027-01-05', 's:deadline:2027-02-05']);
    expect(contestReminders([classifyContest(contest({ period: { kind: 'expected', around: '2027-03-01', label: '예정' } }), me, TODAY)!])).toEqual([]);
  });
  it('전체 담기에는 고른 직무·관심 분야의 공모전만 들어간다(안 골랐으면 없음)', () => {
    const list = [contest({ id: 'a', fields: ['tech'] }), contest({ id: 'b', fields: ['art'] })];
    expect(pickedContests(buildContests(list, who, TODAY)).map((x) => x.contest.id)).toEqual(['a']);
    expect(pickedContests(buildContests(list, me, TODAY))).toEqual([]);
  });
  it('포스터 없는 카드의 상금 한 줄은 공고 값의 첫 토막만 쓰고 지어내지 않는다', () => {
    expect(prizeHeadline('총 250만원 · 대상 150만원, 최우수 50만원')).toBe('총 250만원');
    expect(prizeHeadline('대상 200만원(보건복지부 장관상), 최우수상 각 100만원')).toBe('대상 200만원');
    expect(prizeHeadline('총상금 6,000만원(24점)')).toBe('총상금 6,000만원');
    expect(prizeHeadline('채용 연계 기회')).toBeUndefined(); // 숫자가 없으면 보여 주지 않는다
    expect(prizeHeadline('')).toBeUndefined();
    for (const c of contests) { const h = prizeHeadline(c.prize); if (h) expect(c.prize, c.id).toContain(h.split(' ').slice(-1)[0]!); }
  });
  it('분야에서 직무를 정하되 공모전이 직접 지정하면 그것을 쓴다', () => {
    expect(jobsOf({ fields: ['tech'] })).toEqual(['dev', 'data']);
    expect(jobsOf({ fields: ['tech'], jobs: ['research'] })).toEqual(['research']);
    expect(jobsOf({ fields: ['art', 'design'] })).toEqual(['content', 'design']);
  });
});

describe('공모전 내장 데이터', () => {
  it('id가 겹치지 않고, 날짜·출처·링크 형식이 맞다', () => {
    expect(new Set(contests.map((c) => c.id)).size).toBe(contests.length);
    for (const c of contests) {
      expect(c.period.kind, c.id).toBe('range');
      if (c.period.kind === 'range') {
        expect(isDate(c.period.end), c.id).toBe(true);
        if (c.period.start) expect(c.period.start <= c.period.end, c.id).toBe(true);
      }
      expect(isDate(c.checkedAt), c.id).toBe(true);
      expect(c.source.grade, c.id).toBe('official');
      expect(c.applyUrl.startsWith('https://'), c.id).toBe(true);
      expect(c.fields.length, c.id).toBeGreaterThan(0);
    }
  });
  it('포스터 주소는 https 이미지 주소이고 개인 값이 섞이지 않는다', () => {
    for (const c of contests) if (c.image) {
      expect(c.image.url.startsWith('https://'), c.id).toBe(true);
      expect(c.image.url, c.id).not.toMatch(/data:|javascript:/);
    }
  });
  it('입상이 채용에 유리하다는 식의 문구를 쓰지 않는다', () => {
    for (const c of contests) expect(`${c.summary} ${c.note ?? ''}`, c.id).not.toMatch(/가산점|채용 우대|취업에 유리/);
  });
});

describe('홈 화면 앱 높이 보정', () => {
  it('보이는 높이가 화면보다 조금 작으면 화면 높이를 쓴다(아이폰 874 중 812만 보이는 경우)', () => {
    expect(fitHeight(812, 874)).toBe(874);
    expect(fitHeight(840, 874)).toBe(874);
  });
  it('같거나 거의 같으면, 또는 많이 다르면(데스크톱 창) 건드리지 않는다', () => {
    expect(fitHeight(874, 874)).toBeUndefined();
    expect(fitHeight(870, 874)).toBeUndefined();
    expect(fitHeight(600, 1080)).toBeUndefined();
    expect(fitHeight(900, 874)).toBeUndefined();
  });
});

describe('오래 마감된 정책은 화면에 내려보내지 않기(servable)', () => {
  const at = (id: string, period: Period) => ({ ...seedPolicies[0], id, period });
  const ids = (list: Policy[]) => list.map((p) => p.id);

  it('마감 후 30일까지는 보내고 31일부터 뺀다', () => {
    const list = [at('d30', { kind: 'range', end: '2026-11-14' }), at('d31', { kind: 'range', end: '2026-11-13' })];
    expect(ids(servable(list, '2026-12-14'))).toEqual(['d30']);
  });

  it('상시·예정·접수 전 정책은 항상 보낸다', () => {
    const list = [
      at('always', { kind: 'always' }),
      at('expected', { kind: 'expected', around: '2026-01-01', label: '2026년 1분기 예정' }),
      at('upcoming', { kind: 'range', start: '2027-01-01', end: '2027-02-01' }),
    ];
    expect(ids(servable(list, '2026-12-14'))).toEqual(['always', 'expected', 'upcoming']);
  });
});

describe('신청 기록이 있는 정책은 기기에 남긴다(keepTracked)', () => {
  const a = { ...seedPolicies[0], id: 'a' };
  const b = { ...seedPolicies[0], id: 'b' };

  it('목록에 있는 기록 정책을 복사해 둔다', () => {
    const out = keepTracked([a, b], ['b'], {});
    expect(out.kept).toEqual({ b });
    expect(out.policies).toEqual([a, b]);
  });

  it('목록에서 빠지면 복사본을 다시 넣는다', () => {
    const out = keepTracked([a], ['b'], { b });
    expect(out.policies).toEqual([a, b]);
    expect(out.kept).toEqual({ b });
  });

  it('목록에 새 내용이 있으면 새 내용으로 바꾼다', () => {
    const newer = { ...b, name: '새 이름' };
    expect(keepTracked([newer], ['b'], { b }).kept.b.name).toBe('새 이름');
  });

  it('기록을 지우면 복사본도 지운다', () => {
    const out = keepTracked([a], [], { b });
    expect(out.kept).toEqual({});
    expect(out.policies).toEqual([a]);
  });
});

describe('학력 조건', () => {
  const me = (education: Profile['education']): Profile => ({ birth: '2001-05-20', sido: '경기', sigungu: '', employment: 'seeking', student: false, income: null, median: null, noHome: null, livingAlone: null, married: false, servedMonths: 0, plans: [], education });
  const state = (schools: Criteria['schools'], education: Profile['education']) => evaluate({ criteria: { schools } }, me(education), '2026-12-14').checks[0].state;

  it('모르면 탈락이 아니라 확인 필요', () => {
    expect(state(['univ_grad'], null)).toBe('unknown');
    expect(state(['univ_grad'], undefined)).toBe('unknown');
  });
  it('해당하면 충족, 명확히 아니면 미충족', () => {
    expect(state(['univ_grad'], 'univ_grad')).toBe('pass');
    expect(state(['univ_grad'], 'univ')).toBe('fail');
    expect(state(['univ', 'univ_expected'], 'hs')).toBe('fail');
    expect(state(['hs_enrolled'], 'univ_grad')).toBe('fail');
  });
  it('졸업 예정자는 재학생이기도 하다', () => {
    expect(state(['univ'], 'univ_expected')).toBe('pass');
    expect(state(['hs_enrolled'], 'hs_expected')).toBe('pass');
    expect(state(['univ_expected'], 'univ')).toBe('fail');
  });
  it('해석이 갈리면 확인 필요', () => {
    expect(state(['hs'], 'univ')).toBe('unknown'); // 대학생도 고교 졸업자지만 "최종 학력 고졸" 뜻일 수 있다
    expect(state(['univ_grad'], 'grad')).toBe('unknown');
    expect(state(['hs', 'other'], 'below_hs')).toBe('unknown');
  });
  it('취업·학생 계획 뒤에는 재학 상태를 알 수 없다', () => {
    const job = { ...me('univ'), plans: [{ id: '1', type: 'job' as const, date: '2027-03-01' }] };
    expect(profileAt(job, '2027-03-01').education).toBeNull();
    expect(profileAt({ ...job, education: 'univ_grad' }, '2027-03-01').education).toBe('univ_grad');
    const stop = { ...me('univ'), plans: [{ id: '2', type: 'custom' as const, date: '2027-03-01', set: { student: false } }] };
    expect(profileAt(stop, '2027-03-01').education).toBeNull();
  });
});

describe('학력 하나로 대학생 여부 정하기', () => {
  const base = (student: boolean | null, education: Profile['education'] = null) => ({ student, education }) as Profile;
  const pick = (e: Profile['education']) => withEducation(base(null), e ?? null).student;

  it('입학 예정·재학·대졸 예정은 대학생이다', () => {
    expect([pick('univ_admitted'), pick('univ'), pick('univ_expected')]).toEqual([true, true, true]);
  });
  it('석·박사 재학과 모름은 알 수 없다', () => expect([pick('grad'), pick(null)]).toEqual([null, null]));
  it('그 밖의 학력은 대학생이 아니다', () => {
    for (const e of ['below_hs', 'hs_enrolled', 'hs_expected', 'hs', 'univ_grad', 'grad_done'] as const) expect(pick(e), e).toBe(false);
  });
  it('모르면 대학생 정책은 탈락이 아니라 확인 필요', () => {
    const p = { birth: '2001-05-20', student: null } as Profile;
    expect(evaluate({ criteria: { student: true } }, p, '2026-12-14').verdict).toBe('conditional');
  });

  it('예전에 스위치를 켠 사람은 결과가 바뀌지 않게 옮긴다', () => {
    expect(syncStudent(base(true))).toMatchObject({ education: 'univ', student: true });
    expect(syncStudent(base(true, 'univ'))).toMatchObject({ education: 'univ', student: true });
    expect(syncStudent(base(true, 'hs'))).toMatchObject({ education: 'univ_admitted', student: true });
    expect(syncStudent(base(true, 'hs_expected'))).toMatchObject({ education: 'univ_admitted', student: true });
  });
  it('다른 학력을 고른 사람은 학력을 따른다', () => {
    expect(syncStudent(base(true, 'univ_grad'))).toMatchObject({ education: 'univ_grad', student: false });
    expect(syncStudent(base(false, 'univ'))).toMatchObject({ education: 'univ', student: true });
    expect(syncStudent(base(false))).toMatchObject({ education: null, student: null });
  });
  it('여러 번 옮겨도 같다', () => {
    for (const e of ['hs', 'univ_admitted', 'grad', null] as const) {
      const once = syncStudent(withEducation(base(null), e));
      expect(syncStudent(once)).toEqual(once);
    }
  });

  it('대학 입학 예정은 고졸 예정인지 졸업인지 알 수 없다', () => {
    const state = (schools: Criteria['schools']) => evaluate({ criteria: { schools } }, { birth: '2001-05-20', education: 'univ_admitted' } as Profile, '2026-12-14').checks[0].state;
    expect(state(['hs_expected', 'hs'])).toBe('pass');
    expect(state(['hs'])).toBe('unknown');
    expect(state(['hs_expected'])).toBe('unknown');
    expect(state(['univ'])).toBe('fail');
  });
  it('석·박사 졸업도 석·박사 대상이다', () => {
    const p = { birth: '2001-05-20', education: 'grad_done' } as Profile;
    expect(evaluate({ criteria: { schools: ['grad'] } }, p, '2026-12-14').checks[0]).toMatchObject({ state: 'pass', label: '학력: 석·박사' });
  });
  it('취업 계획 뒤에는 입학 예정·석박사 재학도 알 수 없다', () => {
    for (const education of ['univ_admitted', 'grad'] as const) {
      const p = { education, student: true, plans: [{ id: '1', type: 'job', date: '2027-03-01' }] } as Profile;
      expect(profileAt(p, '2027-03-01').education).toBeNull();
    }
  });
});
