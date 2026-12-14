import { normalizeBokjiro, parseApply, parseList } from '../server/bokjiro.ts';
import { applyOf, normalizeGov24, parsePeriod as parsePeriodGov, regionsOf } from '../server/gov24.ts';
import { applyRoute, safeUrl } from '../shared/apply.ts';
import { readTarget } from '../shared/target.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildFeed, classify } from '../shared/feed.ts';
import { seedPolicies } from '../data/policies.ts';
import { explainPayload, friendlyError } from '../web/api.ts';
import { firstCollectDelay } from '../server/collect.ts';
import type { Profile } from '../shared/types.ts';
import { areaNames, fetchAll, normalize, parsePeriod, parseRegions } from '../server/youthcenter.ts';

const TODAY = '2026-12-11';
const raw = {
  plcyNo: '2026001', plcyNm: '청년 면접비 지원', plcyExplnCn: '면접비를 드립니다', plcySprtCn: '1회 5만원\n연 3회', lclsfNm: '일자리',
  sprvsnInstCdNm: '경기도', rgtrInstCdNm: '경기도 부천시', aplyPrdSeCd: '0057001', aplyYmd: '20261201 ~ 20261220',
  sprtTrgtAgeLmtYn: 'N', sprtTrgtMinAge: '19', sprtTrgtMaxAge: '34', zipCd: '41192,41194,41196', jobCd: '0013003', schoolCd: '0049010',
  sbizCd: '0014010', mrgSttsCd: '0055003', earnCndSeCd: '0043001', earnMaxAmt: '0', aplyUrlAddr: 'javascript:alert(1)', sbmsnDcmntCn: '- 신청서\n- 등본',
};
const me: Profile = { birth: '2001-05-20', sido: '경기', sigungu: '부천시', employment: 'seeking', student: false, income: 0, median: 100, noHome: true, livingAlone: true, married: false, servedMonths: 0, plans: [] };

describe('온통청년 정규화', () => {
  it('공식 코드값을 앱의 조건으로 바꾼다', () => {
    const p = normalize(raw, TODAY)!;
    expect(p.criteria).toEqual({ minAge: 19, maxAge: 34, regions: ['경기 부천시'], employment: ['seeking'] });
    expect(p.period).toEqual({ kind: 'range', start: '2026-12-01', end: '2026-12-20' });
    expect(p.docs).toEqual(['신청서', '등본']);
    expect(classify(p, me, TODAY).bucket).toBe('now');
  });
  it('http가 아닌 신청 링크는 쓰지 않는다', () => expect(normalize(raw, TODAY)!.applyUrl).toMatch(/^https:\/\/www\.youthcenter/));
  it('해석할 수 없는 조건은 버리지 않고 직접 확인으로 남긴다', () => {
    const p = normalize({ ...raw, jobCd: '0013003,0013009', addAplyQlfcCndCn: '관내 1년 이상 거주', sbizCd: '0014005' }, TODAY)!;
    expect(p.criteria.employment).toBeUndefined();
    expect(p.criteria.confirm).toHaveLength(3);
    expect(classify(p, me, TODAY).bucket).toBe('maybe');
  });
  it('이름이나 번호가 없는 행은 건너뛴다', () => expect(normalize({ plcyNm: '이름만' }, TODAY)).toBeUndefined());
  it('필드가 빠져도 죽지 않는다', () => expect(normalize({ plcyNo: '1', plcyNm: '가' }, TODAY)).toMatchObject({ category: '복지문화', criteria: {} }));
  it('기간을 읽는다', () => {
    expect(parsePeriod({ aplyPrdSeCd: '0057002' }, TODAY)).toEqual({ kind: 'always' });
    expect(parsePeriod({ aplyPrdSeCd: '0057001', aplyYmd: '20260230 ~ 20260299' }, TODAY).kind).toBe('always');
    expect(classify({ ...normalize(raw, TODAY)!, period: parsePeriod({ aplyPrdSeCd: '0057003' }, TODAY) }, me, TODAY).bucket).toBe('hidden');
  });
  it('지역을 전국·시도·시군구로 나눈다', () => {
    const all = ['11', '26', '27', '28', '29', '30', '31', '36', '41', '43', '44', '46', '47', '48', '50', '51', '52'].map((x) => `${x}110`);
    expect(parseRegions(all, '고용노동부')).toBeUndefined();
    expect(parseRegions([], '')).toBeUndefined();
    expect(parseRegions(Array.from({ length: 25 }, (_, i) => `11${110 + i}`), '서울특별시')).toEqual(['서울']);
    expect(parseRegions(['36110'], '세종특별자치시')).toEqual(['세종']);
  });
  // 아래는 2026-12-14 실제 응답에서 확인한 형태다
  const area = (zipCd: string, over: Record<string, unknown> = {}) => normalize({ ...raw, zipCd, sprvsnInstCdNm: '지역경제과', rgtrInstCdNm: '청년정책과', ...over }, TODAY)!.criteria;
  const AREA_CONFIRM = '공고의 거주 지역(시·군·구) 조건에 맞아요';
  it('통합 지역코드 12는 광주 자치구(122·123)와 전남 시·군으로 나눈다', () => {
    expect(area('12240', { sprvsnInstCdNm: '전남광주통합특별시 서구' }).regions).toEqual(['광주 서구']);
    expect(area('12110', { sprvsnInstCdNm: '전남광주통합특별시 목포시 미래전략산업국' }).regions).toEqual(['전남 목포시']);
  });
  it('시·군 이름을 알 수 없는 일부 지역 정책은 시·도 전체로 넓히지 않고 직접 확인으로 둔다', () => {
    expect(area('44180')).toMatchObject({ regions: ['충남'], confirm: [AREA_CONFIRM] });
  });
  it('시·도 전체를 덮는 정책은 지역 확인을 붙이지 않는다', () => {
    const whole = Array.from({ length: 15 }, (_, i) => `44${110 + i}`).join(',');
    expect(area(whole)).toMatchObject({ regions: ['충남'] });
    expect(area(whole).confirm).toBeUndefined();
  });
  it('모르는 지역코드는 전국으로 만들지 않고 직접 확인으로 둔다', () => {
    expect(area('99110')).toMatchObject({ confirm: [AREA_CONFIRM] });
  });
  it('같은 지역코드를 쓰는 다른 정책의 기관명에서 시·군 이름을 알아낸다', () => {
    const names = areaNames([{ zipCd: '44180', rgtrUpInstCdNm: '충청남도 보령시' }, { zipCd: '44200', operInstCdNm: '아산시청' }]);
    const p = normalize({ ...raw, zipCd: '44180,44200', sprvsnInstCdNm: '지역경제과', rgtrInstCdNm: '청년정책과' }, TODAY, names)!;
    expect(p.criteria.regions).toEqual(['충남 보령시', '충남 아산시']);
    expect(p.criteria.confirm).toBeUndefined();
  });
  it('지자체 사업이 전국 코드로 등록돼 있으면 "신청 가능"이 아니라 직접 확인으로 둔다', () => {
    const all = ['11', '12', '26', '27', '28', '30', '31', '36', '41', '43', '44', '47', '48', '50', '51', '52'].map((x) => `${x}210`).concat('12110').join(',');
    expect(area(all, { pvsnInstGroupCd: '0054002' })).toMatchObject({ confirm: [AREA_CONFIRM] });
    expect(area(all, { pvsnInstGroupCd: '0054002' }).regions).toBeUndefined();
    expect(area(all, { pvsnInstGroupCd: '0054001' }).confirm).toBeUndefined();
  });
  it('실제 분류명(가운뎃점 U+FF65)을 읽는다', () => {
    expect(normalize({ ...raw, lclsfNm: '교육･직업훈련' }, TODAY)!.category).toBe('교육');
  });
});

describe('온통청년 호출', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (status: number, body: unknown) => vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status }));
  it('마지막 페이지까지 모은다', async () => {
    const f = reply(200, {});
    f.mockImplementationOnce(async () => new Response(JSON.stringify({ result: { pagging: { totCount: 101 }, youthPolicyList: Array(100).fill(raw) } })));
    f.mockImplementationOnce(async () => new Response(JSON.stringify({ result: { pagging: { totCount: 101 }, youthPolicyList: [raw] } })));
    vi.stubGlobal('fetch', f);
    expect(await fetchAll('k')).toHaveLength(101);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('오류에 인증키를 노출하지 않는다', async () => {
    vi.stubGlobal('fetch', reply(400, {}));
    await expect(fetchAll('SECRET')).rejects.toThrow(/^(?!.*SECRET).*400/);
  });
  it('형식이 다른 응답은 실패로 처리한다', async () => {
    vi.stubGlobal('fetch', reply(200, { result: {} }));
    await expect(fetchAll('k')).rejects.toThrow('youthPolicyList');
  });
});

describe('AI로 보내는 내용', () => {
  it('내 정보의 값(나이·거주지·소득·생년월일)은 담기지 않는다', () => {
    const who: Profile = { ...me, birth: '1999-07-23', sido: '제주', sigungu: '서귀포시', income: 3217, median: 120, servedMonths: 21 };
    for (const item of buildFeed(seedPolicies, who, TODAY)) {
      const sent = JSON.stringify(explainPayload(item));
      for (const secret of ['1999', '07-23', '서귀포', '3217', '3,217', '21개월', '만 27세']) expect(sent, `${item.policy.id}:${secret}`).not.toContain(secret);
    }
  });
});

describe('공공서비스(gov24) 정규화', () => {
  // 실제 응답(2026-12-11)과 같은 필드 구성
  const row = (over: Record<string, unknown> = {}) => ({
    서비스ID: '000000000001', 서비스명: '청년 월세 지원', 서비스목적요약: '청년의 주거비 부담 완화', 서비스분야: '주거·자립', 사용자구분: '개인',
    소관기관명: '경기도 수원시', 소관기관유형: '시군구', 신청기한유형: '기간설정', 신청기한: '2026.12.01~2026.12.20', 신청방법: '방문 신청',
    지원대상: '만 19~34세 청년', 선정기준: '중위소득 60% 이하', 지원내용: '월 20만원', 상세조회URL: 'https://plus.gov.kr/x', ...over,
  });
  const cond = { JA0110: 19, JA0111: 34 };
  it('나이·지역·기간을 읽고 소득 등 자유 문장은 직접 확인 항목으로 남긴다', () => {
    const p = normalizeGov24(row(), cond, TODAY)!;
    expect(p.id).toBe('gov24-000000000001');
    expect(p.criteria).toMatchObject({ minAge: 19, maxAge: 34, regions: ['경기 수원시'] });
    expect(p.criteria.confirm?.join(' ')).toContain('지원 대상');
    expect(p.period).toEqual({ kind: 'range', start: '2026-12-01', end: '2026-12-20' });
    expect(p.category).toBe('주거');
  });
  it('신청 시기를 알 수 없는 정책은 "신청 가능"으로 보이지 않도록 건너뛴다', () => {
    for (const 신청기한 of ['사업공고에 따름', '접수기관 별 상이', '분만일로부터 6개월 이내'])
      expect(normalizeGov24(row({ 신청기한유형: '직접입력', 신청기한 }), cond, TODAY), 신청기한).toBeUndefined();
    expect(parsePeriodGov('상시신청', '', TODAY)).toEqual({ kind: 'always' });
  });
  it('차수가 여럿이면 아직 안 끝난 첫 차수를, 모두 끝났으면 마지막을 쓴다', () => {
    const t = '1차 2026.11.01~2026.11.30, 2차 2026.12.20~2027.01.10';
    expect(parsePeriodGov('직접입력', t, TODAY)).toEqual({ kind: 'range', start: '2026-12-20', end: '2027-01-10' });
    expect(parsePeriodGov('직접입력', '2025.01.01~2025.02.01', TODAY)).toEqual({ kind: 'range', start: '2025-01-01', end: '2025-02-01' });
  });
  it('청년 대상이 아니거나 나이가 안 맞는 정책은 제외한다', () => {
    expect(normalizeGov24(row({ 서비스명: '노인 일자리', 지원대상: '65세 이상' }), { JA0110: 65, JA0111: 120 }, TODAY)).toBeUndefined();
    expect(normalizeGov24(row({ 사용자구분: '법인/시설/단체' }), cond, TODAY)).toBeUndefined();
    expect(normalizeGov24(row({ 서비스분야: '농림축산어업' }), cond, TODAY)).toBeUndefined();
  });
  it('지역을 읽지 못한 정책은 다른 지역 사업이 섞이지 않도록 건너뛴다', () => {
    expect(normalizeGov24(row({ 소관기관명: '재단법인전북콘텐츠진흥원', 소관기관유형: '지방출자_출연기관' }), cond, TODAY)).toBeUndefined();
    expect(normalizeGov24(row({ 소관기관명: '고용노동부', 소관기관유형: '중앙행정기관' }), cond, TODAY)?.criteria.regions).toBeUndefined();
  });
  it('통합 행정명 전남광주통합특별시는 광주 자치구와 전남 시·군을 나눈다', () => {
    expect(regionsOf('전남광주통합특별시 남구', '시군구')).toEqual(['광주 남구']);
    expect(regionsOf('전남광주통합특별시 광산구', '시군구')).toEqual(['광주 광산구']);
    expect(regionsOf('전남광주통합특별시 여수시', '시군구')).toEqual(['전남 여수시']);
    expect(regionsOf('전남광주통합특별시 보성군', '시군구')).toEqual(['전남 보성군']);
    expect(regionsOf('전남광주통합특별시', '광역시도')).toEqual(['광주', '전남']);
  });
  it('학생·아동 대상과 청년 전반을 덮지 않는 나이 범위는 청년 정책으로 보지 않는다', () => {
    const none = (o: Record<string, unknown>, c: { JA0110: number; JA0111: number }) => normalizeGov24(row({ 신청기한유형: '상시신청', 신청기한: '상시신청', ...o }), c, TODAY);
    expect(none({ 서비스명: '2026년 고등학교 입학생 교복구입비 지원', 지원대상: '고등학교 입학생' }, { JA0110: 15, JA0111: 19 })).toBeUndefined();
    expect(none({ 서비스명: '가정위탁아동 대학진학 자금 지원', 지원대상: '가정위탁세대 아동' }, { JA0110: 17, JA0111: 25 })).toBeUndefined();
    expect(none({ 서비스명: '자립지원수당', 지원대상: '퇴소 청소년' }, { JA0110: 18, JA0111: 25 })).toBeUndefined();
    expect(none({ 서비스명: '학자금대출 체크카드 포인트 상환', 지원대상: '대출 이용자' }, { JA0110: 20, JA0111: 30 })).toBeDefined();
    expect(none({ 서비스명: '청년 문화예술패스', 지원대상: '19세~20세 청년' }, { JA0110: 19, JA0111: 20 })).toBeDefined();
  });
  it('중앙부처는 전국, 알 수 없는 지자체명은 직접 확인으로 둔다', () => {
    expect(regionsOf('고용노동부', '중앙행정기관')).toBeUndefined();
    expect(regionsOf('서울특별시', '광역시도')).toEqual(['서울']);
    expect(regionsOf('새로생긴특별시', '광역시도')).toBeNull();
  });
});

describe('복지로 정규화', () => {
  const xml = (items: string, code = '0') => `<?xml version="1.0"?><wantedList><totalCount>2</totalCount><resultCode>${code}</resultCode><resultMessage>${code === '0' ? 'SUCCESS' : 'SERVICE KEY ERROR'}</resultMessage>${items}</wantedList>`;
  const item = (o: Record<string, string> = {}) => {
    const f = { servId: 'WLF1', servNm: '햇살론youth', servDgst: '청년 대출 보증', jurMnofNm: '금융위원회', lifeArray: '청년', trgterIndvdlArray: '', intrsThemaArray: '서민금융', servDtlLink: 'https://www.bokjiro.go.kr/a?x=1&amp;y=2', srvPvsnNm: '현금대여(융자)', sprtCycNm: '1회성', ...o };
    return `<servList>${Object.entries(f).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</servList>`;
  };
  it('XML을 읽고 엔티티를 풀며, 항상 접수 여부를 직접 확인하게 둔다', () => {
    const { items } = parseList(xml(item()));
    const p = normalizeBokjiro(items[0]!, TODAY)!;
    expect(p.id).toBe('bokjiro-WLF1');
    expect(p.applyUrl).toBe('https://www.bokjiro.go.kr/a?x=1&y=2');
    expect(p.category).toBe('금융');
    expect(p.criteria.confirm?.length).toBe(1);
    expect(classify(p, me, TODAY).bucket).toBe('maybe'); // 신청 가능으로 단정하지 않는다
  });
  it('대상이 따로 정해진 서비스와 아동·영유아 서비스는 제외한다', () => {
    const bad: Record<string, string>[] = [{ trgterIndvdlArray: '장애인' }, { trgterIndvdlArray: '저소득,한부모·조손' }, { lifeArray: '아동,청소년,청년' }, { lifeArray: '중장년,노년' }, { lifeArray: '청년,중장년,노년' }, { servNm: '출소(예정)자 취업지원사업' }];
    for (const o of bad)
      expect(normalizeBokjiro(parseList(xml(item(o))).items[0]!, TODAY), JSON.stringify(o)).toBeUndefined();
  });
  it('오류 응답이면 메시지를 담아 던진다(인증키는 담지 않는다)', () => {
    expect(() => parseList(xml('', '30'))).toThrow(/SERVICE KEY ERROR/);
  });
});

describe('신청 안내 경로', () => {
  const detail = { 신청방법: '장병e음에서 구입 시 자동 지원', 구비서류: '해당없음', 접수기관명: null, 문의처: '상담전화/1833-9029', 온라인신청사이트URL: 'https://mosp.mnd.go.kr' };
  const row = { 서비스ID: '1', 서비스명: '청년 e북', 사용자구분: '개인', 소관기관명: '국방부', 소관기관유형: '중앙행정기관', 신청기한유형: '상시신청', 신청기한: '상시신청', 지원대상: '청년', 신청방법: '정부24온라인신청', 상세조회URL: 'https://plus.gov.kr/x' };
  it('정부24 상세 값으로 단계를 만들고 "해당없음"·빈 값은 단계로 만들지 않는다', () => {
    const p = normalizeGov24(row, { JA0110: 19, JA0111: 34 }, TODAY, detail)!;
    expect(p.apply).toMatchObject({ method: '장병e음에서 구입 시 자동 지원', contact: '상담전화/1833-9029', site: 'https://mosp.mnd.go.kr' });
    expect(p.apply?.docs).toBeUndefined();
    const route = applyRoute(p);
    expect(route.map((s) => s.title)).toEqual([
      "아래 '공고 페이지 열기'로 정부24 혜택알리미 열기", "페이지 위쪽 '이 페이지의 구성'에서 '신청방법' 누르기", '온라인으로 신청한다면 신청 사이트로 이동', "'접수 및 문의'에서 접수처·문의처 확인하기",
    ]);
    expect(route[1]!.body).toBe('장병e음에서 구입 시 자동 지원');
  });
  it('상세 값이 없으면 목록의 신청 방법만 쓰고 단계를 지어내지 않는다', () => {
    expect(applyOf({ 신청방법: '방문신청' }, undefined)).toEqual({ method: '방문신청', docs: undefined, office: undefined, contact: undefined, site: undefined });
    expect(applyOf({}, undefined)).toBeUndefined();
    const p = normalizeGov24(row, { JA0110: 19, JA0111: 34 }, TODAY)!;
    expect(applyRoute(p)[1]!.body).toBe('정부24온라인신청');
  });
  it('정부24 안내는 실제로 여는 주소가 정부24일 때만 쓴다', () => {
    const p = normalizeGov24(row, { JA0110: 19, JA0111: 34 }, TODAY)!;
    expect(applyRoute(p)[0]!.title).toContain('정부24 혜택알리미');
    const other = { ...p, applyUrl: 'https://apply.jobaba.net/x', source: { ...p.source, name: '정부24' } };
    expect(applyRoute(other).map((s) => s.title)).toEqual(["아래 '공고 페이지 열기'로 정부24 열기", '공고문에서 신청 방법·접수처 확인하기']);
  });
  it('내장 정책은 확인해 둔 단계가 있으면 그것을 쓰고, 없으면 일반 안내를 쓴다', () => {
    const { items } = parseList(`<wantedList><totalCount>1</totalCount><resultCode>0</resultCode><servList><servId>W1</servId><servNm>청년 적금</servNm><lifeArray>청년</lifeArray></servList></wantedList>`);
    const base = { ...normalizeBokjiro(items[0]!, TODAY)!, applyUrl: 'https://www.work24.go.kr', source: { name: '고용24', url: 'https://www.work24.go.kr', grade: 'official' as const }, docs: ['신분증'] };
    const withSteps = { ...base, apply: { steps: [{ label: '고용24 로그인', text: '공동인증서로 로그인해요.' }, { label: '온라인 신청', text: '신청서를 작성해요.' }], contact: '1350' } };
    expect(applyRoute(withSteps).map((s) => s.title)).toEqual(["아래 '공고 페이지 열기'로 고용24 열기", '고용24 로그인', '온라인 신청', '문의하기']);
    expect(applyRoute(base).map((s) => s.title)).toEqual(["아래 '공고 페이지 열기'로 고용24 열기", '준비할 서류 챙기기', '공고문에서 신청 방법·접수처 확인하기']);
  });
  it('http(s)가 아닌 주소는 링크로 쓰지 않는다', () => {
    expect(safeUrl('https://a.kr/x?y=1')).toBe('https://a.kr/x?y=1');
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl('www.a.kr')).toBeUndefined();
    expect(applyOf({}, { 온라인신청사이트URL: 'javascript:alert(1)' })).toBeUndefined();
  });
  it('복지로 상세 XML에서 신청→조사→결정→지급 단계와 문의처를 읽는다', () => {
    const xml = `<wantedDtl><applmetList><servSeCode>070</servSeCode><servSeDetailLink>주민센터에서 &apos;서비스 신청&apos;</servSeDetailLink><servSeDetailNm>신청기관연락처목록</servSeDetailNm></applmetList>
      <applmetList><servSeDetailLink>시청에서 조사</servSeDetailLink><servSeDetailNm>조사기관연락처목록</servSeDetailNm></applmetList>
      <applmetList><servSeDetailLink>시청에서 조사 2</servSeDetailLink><servSeDetailNm>조사기관연락처목록</servSeDetailNm></applmetList>
      <applmetList><servSeDetailLink>시청에서 점검</servSeDetailLink><servSeDetailNm>사후관리기관목록</servSeDetailNm></applmetList>
      <applmetList><servSeDetailLink>모름</servSeDetailLink><servSeDetailNm>기타목록</servSeDetailNm></applmetList>
      <inqplCtadrList><servSeDetailLink>1397(내선 3번)</servSeDetailLink><servSeDetailNm>서민금융진흥원</servSeDetailNm></inqplCtadrList>
      <inqplHmpgReldList><servSeDetailLink>https://www.kinfa.or.kr</servSeDetailLink><servSeDetailNm>서민금융진흥원</servSeDetailNm></inqplHmpgReldList></wantedDtl>`;
    expect(parseApply(xml)).toEqual({ steps: [{ label: '신청', text: "주민센터에서 '서비스 신청'" }, { label: '조사·심사', text: '시청에서 조사' }], contact: '서민금융진흥원 1397(내선 3번)', site: 'https://www.kinfa.or.kr' });
    expect(parseApply('<wantedDtl></wantedDtl>')).toBeUndefined();
  });
  it('복지로·내장 정책도 값이 있는 단계만 보여 준다', () => {
    const { items } = parseList(`<wantedList><totalCount>1</totalCount><resultCode>0</resultCode><servList><servId>W1</servId><servNm>청년 적금</servNm><lifeArray>청년</lifeArray><intrsThemaArray>서민금융</intrsThemaArray></servList></wantedList>`);
    const bp = { ...normalizeBokjiro(items[0]!, TODAY)!, apply: { steps: [{ label: '신청', text: '주민센터' }] } };
    expect(applyRoute(bp).map((s) => s.title)).toEqual(["아래 '공고 페이지 열기'로 복지로 열기", '신청']);
    const seed = { ...bp, apply: undefined, applyUrl: 'https://www.fsc.go.kr/x', source: { name: '금융위원회', url: 'https://fsc.go.kr', grade: 'official' as const }, docs: ['신분증'], note: undefined };
    expect(applyRoute(seed).map((s) => s.title)).toEqual(["아래 '공고 페이지 열기'로 금융위원회 열기", '준비할 서류 챙기기', '공고문에서 신청 방법·접수처 확인하기']);
  });
});

describe('지원 대상 문장 읽기', () => {
  const read = (target: string, rule = '', tokens: string[] = []) => readTarget(target, rule, tokens);
  it('정확한 표현만 읽는다', () => {
    expect(read('양천구 거주 19~39세 미취업 청년', '', ['양천구']).criteria).toEqual({ employment: ['seeking'] });
    expect(read('무주택 청년 (19~34세) 부모님과 별도 거주').criteria).toMatchObject({ noHome: true, livingAlone: true });
    expect(read('가구소득인정액이 기준중위소득 180%이하인 자').criteria.maxMedian).toBe(180);
    expect(read('연소득 5,000만원 이하, 만19~39세 청년').criteria.maxIncome).toBe(5000);
    expect(read('연 5천만원 이하의 소득이 있는 무주택자').criteria).toMatchObject({ maxIncome: 5000, noHome: true });
  });
  it('뒤에서 부정하거나 대상이 섞이면 읽지 않는다(잘못 읽으면 자격 되는 사람을 숨긴다)', () => {
    expect(read('소득 확인이 가능한 자(취업준비생 제외)').criteria.employment).toBeUndefined();
    expect(read('미취업 청년 또는 재직 청년').criteria.employment).toBeUndefined();
    expect(read('기초수급자, 수감, 입영, 미취업청년 등').criteria.employment).toBeUndefined();
    expect(read('1년 이상 재직한 미취업 경험이 있는 청년').criteria.employment).toBeUndefined();
    expect(read('청년 구직자 중 대학생').criteria.employment).toBeUndefined();
  });
  it('본인·임금 기준이거나 범위·여러 값이면 가구 중위소득으로 읽지 않는다', () => {
    expect(read('본인 기준 중위소득 130%이하').criteria.maxMedian).toBeUndefined();
    expect(read('임금이 2026년 기준 중위소득 150% 이하인 자').criteria.maxMedian).toBeUndefined();
    expect(read('중위소득 140% 이하 도내 거주 근로 청년').criteria.maxMedian).toBeUndefined();
    expect(read('기준 중위소득 50%~150% 이하').criteria.maxMedian).toBeUndefined();
    expect(read('(신혼부부) 가구 기준중위소득 180% 이하 (청년) 가구 기준중위소득 150% 이하').criteria.maxMedian).toBeUndefined();
  });
  it('남은 조건이 없을 때만 전부 읽었다고 본다', () => {
    expect(read('○ 중랑구 청년', '', ['중랑구']).explained).toBe(true);
    expect(read('만 19~39세 청년', '', []).explained).toBe(true);
    expect(read('18세~39세 미취업청년').explained).toBe(true);
    expect(read('만 19~39세 동대문구 거주 청년 1인 가구', '', ['동대문구']).explained).toBe(false);
    expect(read('○ 청년 중 자격증 시험 응시자').explained).toBe(false);
    expect(read('○ 청년', '지원대상의 내용을 참고해주시기 바랍니다.').explained).toBe(true);
    expect(read('○ 청년', '소득 하위 70% 우선 선발').explained).toBe(false);
  });
  it('공공서비스 정책에 반영하고, 못 읽은 부분이 있으면 직접 확인 항목을 그대로 둔다', () => {
    const base = { 서비스ID: '1', 서비스명: '청년 면접정장', 사용자구분: '개인', 소관기관명: '경기도 평택시', 소관기관유형: '시군구', 신청기한유형: '상시신청', 신청기한: '상시신청', 선정기준: '', 상세조회URL: 'https://plus.gov.kr/x' };
    const c = { JA0110: 18, JA0111: 39 };
    const simple = normalizeGov24({ ...base, 지원대상: '평택시 거주 18~39세 청년 구직자' }, c, TODAY)!;
    expect(simple.criteria).toMatchObject({ employment: ['seeking'], minAge: 18, maxAge: 39, regions: ['경기 평택시'], confirm: [] });
    const rest = normalizeGov24({ ...base, 지원대상: '평택시 거주 18~39세 청년 구직자 중 면접 합격자' }, c, TODAY)!;
    expect(rest.criteria.confirm?.length).toBe(1);
    // 나이가 적혀 있는데 나이를 못 읽었으면 직접 확인으로 남긴다
    expect(normalizeGov24({ ...base, 지원대상: '평택시 거주 청년(19~39세)' }, undefined, TODAY)!.criteria.confirm?.length).toBe(1);
    // 읽은 조건이 모든 사람에게 맞는 것은 아니다: 재직자는 미취업 정책에서 제외, 미취업자는 신청 가능
    const emp = { birth: '2001-05-20', sido: '경기', sigungu: '평택시', employment: 'sme' as const, student: false, income: 0, median: 100, noHome: true, livingAlone: true, married: false, servedMonths: 0, plans: [] };
    expect(classify(simple, emp, TODAY).bucket).toBe('none');
    expect(classify(simple, { ...emp, employment: 'seeking' }, TODAY).bucket).toBe('now');
  });
});

describe('오류 문구', () => {
  it('서버가 준 메시지 대신 사용자가 이해할 문구를 쓴다', () => {
    for (const status of [undefined, 400, 413, 415, 429, 502, 503, 500]) {
      const msg = friendlyError(status);
      expect(msg, String(status)).not.toMatch(/API|JSON|키|서버|인증|스냅샷|undefined|null|\d{3}/);
      expect(msg, String(status)).toMatch(/다시|새로 고친/); // 어떻게 하면 되는지를 함께 말한다
    }
    expect(friendlyError(undefined, true)).toContain('오래 걸려');
    expect(friendlyError(undefined)).toContain('인터넷');
    expect(friendlyError(503)).toContain('쓸 수 없는');
  });
});

describe('서버 시작 시 수집(firstCollectDelay)', () => {
  const H = 3_600_000, EVERY = 6 * H;
  it('스냅샷이 없으면 바로 수집한다', () => {
    expect(firstCollectDelay(undefined, EVERY)).toBe(0);
  });
  it('최근 스냅샷이 있으면 6시간이 찰 때까지 기다린다(재시작해도 호출 한도를 태우지 않는다)', () => {
    expect(firstCollectDelay(0, EVERY)).toBe(EVERY);
    expect(firstCollectDelay(2 * H, EVERY)).toBe(4 * H);
    expect(firstCollectDelay(EVERY - 1, EVERY)).toBe(1);
  });
  it('6시간이 지났거나 시계가 이상하면 바로 수집한다', () => {
    expect(firstCollectDelay(EVERY, EVERY)).toBe(0);
    expect(firstCollectDelay(30 * H, EVERY)).toBe(0);
    expect(firstCollectDelay(-5, EVERY)).toBe(0);
  });
});

describe('온통청년 학력 코드', () => {
  const of = (schoolCd: string) => normalize({ ...raw, schoolCd }, TODAY)!.criteria;
  it('공식 코드값을 학력 조건으로 바꾼다', () => {
    expect(of('0049004,0049007').schools).toEqual(['hs', 'univ_grad']);
    expect(of('0049004,0049007').confirm).toBeUndefined();
  });
  it('재학·졸업 예정만이면 대학생 조건으로 둔다', () => {
    expect(of('0049005,0049006')).toMatchObject({ student: true });
    expect(of('0049005,0049006').schools).toBeUndefined();
  });
  it('모든 학력이면 조건이 없다', () => expect(of('0049001,0049002,0049003,0049004,0049005,0049006,0049007,0049008').schools).toBeUndefined());
  it('모르는 코드가 섞이면 직접 확인으로 남긴다', () => {
    expect(of('0049004,0049999').schools).toBeUndefined();
    expect(of('0049004,0049999').confirm).toEqual(['공고의 학력 조건에 맞아요']);
  });
  it('AI에는 내 학력 값이 가지 않는다', () => {
    const p = normalize({ ...raw, schoolCd: '0049002' }, TODAY)!;
    const [item] = buildFeed([p], { ...me, education: 'grad' }, TODAY);
    expect(JSON.stringify(explainPayload(item))).not.toContain('석·박사');
  });
});
