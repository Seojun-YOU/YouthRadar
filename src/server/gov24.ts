// 행정안전부 공공서비스(혜택) 정보 — 공공데이터포털 odcloud gov24 v3.
// 응답 필드(서비스ID, 서비스명, 지원대상, 신청기한유형, JA0110/JA0111 …)는 실제 호출로 확인했다(2026-12-11).
// JA0110/JA0111은 지원 나이의 시작/끝으로 쓴다. 소득·직업 등 나머지 JA 코드의 뜻은 코드표로 확인하지 못해 쓰지 않는다.
import { isDate } from '../shared/dates.ts';
import { meaningful, safeUrl } from '../shared/apply.ts';
import { readTarget } from '../shared/target.ts';
import type { ApplyGuide, Category, Criteria, Period, Policy } from '../shared/types.ts';

const BASE = 'https://api.odcloud.kr/api/gov24/v3';
const PER_PAGE = 1000;
const MAX_PAGES = 30;

export type Row = Record<string, unknown>;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s○·▪*\-]+/, '').trim();

async function fetchPaged(path: string, key: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const q = new URLSearchParams({ page: String(page), perPage: String(PER_PAGE), serviceKey: key });
    const res = await fetch(`${BASE}/${path}?${q}`, { signal: AbortSignal.timeout(60_000) });
    // 인증키가 담긴 URL을 오류 메시지에 남기지 않는다.
    if (!res.ok) throw new Error(`공공서비스 API(${path})가 ${res.status}로 응답했습니다`);
    const body = (await res.json()) as { data?: Row[]; totalCount?: number };
    if (!Array.isArray(body.data)) throw new Error(`공공서비스 API(${path}) 응답에 data가 없습니다`);
    out.push(...body.data);
    if (body.data.length === 0 || out.length >= (body.totalCount ?? 0)) break;
  }
  return out;
}

export async function fetchGov24(key: string): Promise<{ list: Row[]; cond: Map<string, Row>; detail: Map<string, Row> }> {
  // 상세(신청 방법·제출서류·접수처)는 보조 정보라 실패해도 목록 수집은 계속한다.
  const [list, cond, detail] = await Promise.all([fetchPaged('serviceList', key), fetchPaged('supportConditions', key), fetchPaged('serviceDetail', key).catch((): Row[] => [])]);
  const index = (rows: Row[]) => new Map(rows.map((c) => [str(c['서비스ID']), c]));
  return { list, cond: index(cond), detail: index(detail) };
}

const text = (v: unknown, n: number) => { const t = meaningful(oneLine(str(v))); return t ? clip(t, n) : undefined; };

/** 상세 응답에서 신청 안내를 뽑는다. 값이 없으면 undefined. */
export function applyOf(list: Row, d: Row | undefined): ApplyGuide | undefined {
  const guide: ApplyGuide = {
    method: text(d?.['신청방법'], 300) ?? text(list['신청방법'], 100),
    docs: text(d?.['구비서류'], 300),
    office: text(d?.['접수기관명'], 100),
    contact: text(d?.['문의처'], 100) ?? text(list['전화문의'], 100),
    site: safeUrl(str(d?.['온라인신청사이트URL'])),
  };
  return Object.values(guide).some(Boolean) ? guide : undefined;
}

const SIDO_PREFIX: [RegExp, string][] = [
  [/^서울/, '서울'], [/^부산/, '부산'], [/^대구/, '대구'], [/^인천/, '인천'], [/^광주/, '광주'], [/^대전/, '대전'], [/^울산/, '울산'], [/^세종/, '세종'],
  [/^경기/, '경기'], [/^강원/, '강원'], [/^충청?북|^충북/, '충북'], [/^충청?남|^충남/, '충남'], [/^전북|^전라북/, '전북'], [/^전남|^전라남/, '전남'],
  [/^경상?북|^경북/, '경북'], [/^경상?남|^경남/, '경남'], [/^제주/, '제주'],
];

/** "경기도 수원시" → ["경기 수원시"], "서울특별시" → ["서울"]. 중앙기관은 전국. 알 수 없으면 null(호출한 쪽이 그 정책을 건너뛴다). */
export function regionsOf(orgName: string, orgType: string): string[] | undefined | null {
  if (orgType === '중앙행정기관' || orgType === '공공기관') return undefined;
  const [first, ...rest] = orgName.split(/\s+/);
  // 2026년 통합 행정명: 광주 자치구(동·서·남·북·광산)는 광주, 그 밖의 시·군은 전남. 구분이 없으면 둘 다.
  if (/^전남광주/.test(first ?? '')) {
    const local = rest.join(' ').match(/^([가-힣]{1,6}(?:시|군|구))/)?.[1];
    if (!local) return ['광주', '전남'];
    return [`${/^(동구|서구|남구|북구|광산구)$/.test(local) ? '광주' : '전남'} ${local}`];
  }
  const sido = SIDO_PREFIX.find(([re]) => re.test(first ?? ''))?.[1];
  if (!sido) return null;
  const local = rest.join(' ').match(/^([가-힣]{1,6}(?:시|군|구))/)?.[1];
  return local ? [`${sido} ${local}`] : [sido];
}

const DATE_RANGE = /(20\d\d)\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*[.일]?\s*(?:\([^)]*\))?\s*[~∼-]\s*(?:(20\d\d)\s*[.\-/년]\s*)?(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g;

/**
 * 신청 기한을 해석한다. 확실히 읽을 수 있는 것만 돌려주고, 그 밖("공고에 따름", "접수기관별 상이" 등)은 undefined.
 * 신청 시기를 모르는 정책을 "신청 가능"으로 보여 주면 안 되므로 호출한 쪽이 건너뛴다.
 */
export function parsePeriod(type: string, text: string, today: string): Period | undefined {
  if (type === '상시신청') return { kind: 'always' };
  const ranges: { start: string; end: string }[] = [];
  for (const m of text.matchAll(DATE_RANGE)) {
    const pad = (n: string) => n.padStart(2, '0');
    const start = `${m[1]}-${pad(m[2]!)}-${pad(m[3]!)}`;
    const end = `${m[4] ?? m[1]}-${pad(m[5]!)}-${pad(m[6]!)}`;
    if (isDate(start) && isDate(end) && start <= end) ranges.push({ start, end });
  }
  if (!ranges.length) return undefined;
  const pick = ranges.find((r) => r.end >= today) ?? ranges[ranges.length - 1]!;
  return { kind: 'range', start: pick.start, end: pick.end };
}

const CATEGORY: Record<string, Category> = { '고용·창업': '일자리', '주거·자립': '주거', '보육·교육': '교육', '문화·환경': '복지문화' };

/** 청년을 대상으로 한 정책인가: 이름·대상에 "청년"이 있거나, 지원 나이가 청년 범위로 좁혀져 있다. */
export function isYouthTargeted(r: Row, c: Row | undefined): boolean {
  if (!/개인/.test(str(r['사용자구분']))) return false;
  // 농·림·어업 경영 지원은 대부분 해당 업종 종사자만 대상이라 목록을 어지럽힌다.
  if (str(r['서비스분야']) === '농림축산어업') return false;
  const lo = num(c?.JA0110), hi = num(c?.JA0111);
  if ((lo !== undefined && lo > 39) || (hi !== undefined && hi < 19)) return false;
  const text = `${str(r['서비스명'])} ${str(r['지원대상'])}`;
  // 학생·아동 대상(교복, 수학여행, 위탁아동, 퇴소 청소년 등)은 청년 정책이 아니다.
  if (/교복|수학여행|현장학습|영유아|어린이|초등|중학교|위탁|퇴소/.test(text)) return false;
  if (/청년/.test(text)) return true;
  // 청년이라는 말이 없으면 나이 범위가 청년 전반(만 26세 이상까지)을 덮을 때만 청년 정책으로 본다.
  return lo !== undefined && hi !== undefined && lo >= 15 && hi >= 26 && hi <= 39;
}

export function normalizeGov24(r: Row, c: Row | undefined, today: string, d?: Row): Policy | undefined {
  const sid = str(r['서비스ID']);
  const name = str(r['서비스명']);
  if (!sid || !name || !isYouthTargeted(r, c)) return undefined;
  const period = parsePeriod(str(r['신청기한유형']), str(r['신청기한']), today);
  if (!period) return undefined;

  const criteria: Criteria = {};
  const confirm: string[] = [];
  const lo = num(c?.JA0110), hi = num(c?.JA0111);
  if (lo !== undefined && lo > 0) criteria.minAge = lo;
  if (hi !== undefined && hi > 0 && hi < 120) criteria.maxAge = hi;

  const org = str(r['소관기관명']) || '기관 미상';
  const regions = regionsOf(org, str(r['소관기관유형']));
  // 지역을 읽지 못하면 다른 지역 사업이 "조건부"로 올라오므로 보여 주지 않는다(DECISION D-25).
  if (regions === null) return undefined;
  if (regions) criteria.regions = regions;
  // 소득·재산·직업·가구 조건은 자유 문장이라 해석하지 않고 사용자가 확인하게 한다.
  const target = oneLine(str(r['지원대상']));
  const rule = oneLine(str(r['선정기준']));
  // 문장에서 정확히 읽을 수 있는 조건(미취업·무주택·가구 중위소득·연소득·부모와 따로 거주)만 규칙으로 읽는다.
  const read = readTarget(str(r['지원대상']), str(r['선정기준']), org.split(/\s+/));
  Object.assign(criteria, read.criteria);
  // 문장을 전부 읽었고 나이가 적혀 있으면 나이도 읽힌 경우에만 "직접 확인" 항목을 없앤다. 아니면 그대로 둔다(모르는 값은 조건부).
  const ageWritten = /\d\s*세|출생/.test(`${target} ${rule}`);
  const allRead = read.explained && (!ageWritten || criteria.minAge !== undefined || criteria.maxAge !== undefined);
  if (!allRead) confirm.push(`공고의 지원 대상·선정 기준에 맞아요: ${clip(target || rule || '공고 확인', 120)}`);
  criteria.confirm = confirm;

  const detail = str(r['상세조회URL']) || `https://www.gov.kr/portal/rcvfvrSvc/dtlEx/${sid}`;
  const applyUrl = /^https?:\/\//.test(detail) ? detail : `https://www.gov.kr/portal/rcvfvrSvc/dtlEx/${sid}`;
  return {
    id: `gov24-${sid}`, name, org,
    category: CATEGORY[str(r['서비스분야'])] ?? '복지문화',
    summary: clip(oneLine(str(r['서비스목적요약'])) || name, 160),
    benefit: clip(oneLine(str(r['지원내용'])) || '지원 내용은 공고에서 확인하세요', 40),
    period, criteria, docs: [],
    note: str(r['신청방법']) ? `신청 방법: ${str(r['신청방법'])}` : undefined,
    applyUrl, apply: applyOf(r, d),
    source: { name: '행정안전부 공공서비스(혜택)', url: applyUrl, grade: 'official' },
    checkedAt: today,
  };
}
