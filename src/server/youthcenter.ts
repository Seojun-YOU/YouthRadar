// 온통청년 Open API(getPlcy) 수집과 정규화.
// 엔드포인트·코드값은 온통청년 공개 문서와 API코드정보.xlsx 기준. 응답 필드명과 코드 형태는 2026-12-14 실호출로 확인했다(DECISION.md D-04).
import { addDays, isDate } from '../shared/dates.ts';
import { sigunguOf } from '../shared/regions.ts';
import type { Category, Criteria, Employment, Period, Policy } from '../shared/types.ts';

const ENDPOINT = 'https://www.youthcenter.go.kr/go/ythip/getPlcy';
const PAGE_SIZE = 100;
const MAX_PAGES = 40;

export type RawPolicy = Record<string, unknown>;

const SIDO: Record<string, string> = {
  '11': '서울', '26': '부산', '27': '대구', '28': '인천', '29': '광주', '30': '대전', '31': '울산', '36': '세종', '41': '경기',
  '43': '충북', '44': '충남', '46': '전남', '47': '경북', '48': '경남', '50': '제주', '51': '강원', '42': '강원', '52': '전북', '45': '전북',
};
// 실제 응답의 가운뎃점은 U+FF65(･)다. 여기 없는 분류는 복지문화로 둔다.
const CATEGORY: Record<string, Category> = { 일자리: '일자리', 주거: '주거', 교육: '교육', '교육･직업훈련': '교육' };
const JOB: Record<string, Employment[]> = {
  '0013001': ['sme', 'corp'], '0013002': ['self'], '0013003': ['seeking'], '0013004': ['self'],
  '0013005': ['seeking'], '0013006': ['seeking', 'self'], '0013007': ['seeking'],
};
/** 온통청년 공식 코드정의서(API코드정보.xlsx)의 schoolCd. 0049010은 제한없음. */
const SCHOOL: Record<string, NonNullable<Criteria['schools']>[number]> = {
  '0049001': 'below_hs', '0049002': 'hs_enrolled', '0049003': 'hs_expected', '0049004': 'hs',
  '0049005': 'univ', '0049006': 'univ_expected', '0049007': 'univ_grad', '0049008': 'grad', '0049009': 'other',
};

const SPECIAL: Record<string, string> = {
  '0014002': '여성이에요', '0014003': '기초생활수급자예요', '0014004': '한부모가정이에요', '0014005': '장애인이에요', '0014006': '농업인이에요', '0014008': '지역인재예요',
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const codes = (v: unknown) => str(v).split(',').map((x) => x.trim()).filter(Boolean);
const iso = (v: string) => {
  const d = v.replace(/\D/g, '');
  const out = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return d.length === 8 && isDate(out) ? out : undefined;
};
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const httpUrl = (s: string) => (/^https?:\/\//.test(s) ? s : '');

export function parsePeriod(r: RawPolicy, today: string): Period {
  const [from, to] = str(r.aplyYmd).split('~').map((x) => iso(x));
  if (str(r.aplyPrdSeCd) === '0057002') return { kind: 'always' };
  if (to) return { kind: 'range', start: from, end: to };
  // 날짜 없이 "마감"으로만 표시된 정책은 언제 끝났는지 알 수 없으므로 D+7 목록에 올리지 않는다.
  if (str(r.aplyPrdSeCd) === '0057003') return { kind: 'range', end: addDays(today, -365), note: '마감' };
  return { kind: 'always', note: '신청 기간은 공고에서 확인하세요' };
}

// 2026년 통합된 전남광주통합특별시(12)는 광주 자치구(122·123으로 시작)와 전남 시·군을 나눈다.
const sidoOf = (code: string) => (code.startsWith('12') ? (/^12[23]/.test(code) ? '광주' : '전남') : SIDO[code.slice(0, 2)]);
const orgNames = (r: RawPolicy) => [r.sprvsnInstCdNm, r.operInstCdNm, r.rgtrInstCdNm, r.rgtrUpInstCdNm].map(str).join(' ');
/** 기관명("경기도 부천시", "아산시청")에 든 그 시·도의 시·군·구 이름. */
const localName = (orgs: string, sido: string) => {
  const known = sigunguOf(sido);
  return orgs.split(/\s+/).map((w) => w.replace(/청$/, '')).find((w) => known.includes(w));
};

export type AreaNames = ReadonlyMap<string, string>;

/**
 * 지역코드 → 시·군·구 이름. 코드가 하나뿐인 정책의 기관명에서 얻는다(코드표를 손으로 지어내지 않는다).
 * 한 코드에 이름이 엇갈리면 3분의 2를 넘는 이름만 쓴다.
 */
export function areaNames(rows: RawPolicy[]): AreaNames {
  const seen = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const [code, ...more] = codes(r.zipCd);
    const sido = code && !more.length ? sidoOf(code) : undefined;
    const name = sido ? localName(orgNames(r), sido) : undefined;
    if (!code || !name) continue;
    const count = seen.get(code) ?? new Map<string, number>();
    seen.set(code, count.set(name, (count.get(name) ?? 0) + 1));
  }
  const out = new Map<string, string>();
  for (const [code, count] of seen) {
    const total = [...count.values()].reduce((a, b) => a + b, 0);
    const top = [...count].find(([, n]) => n * 3 > total * 2);
    if (top) out.set(code, top[0]);
  }
  return out;
}

/** unsure: 지역을 정확히 알 수 없어 사용자가 공고에서 확인해야 한다. */
export function parseArea(zip: string[], orgs: string, names: AreaNames = new Map()): { regions?: string[]; unsure: boolean } {
  const sidos = [...new Set(zip.map(sidoOf).filter((s) => s !== undefined))];
  if (sidos.length >= 16) return { unsure: false };
  // 모르는 코드가 섞이면 지역을 좁히지도 전국으로 넓히지도 않는다.
  if (zip.some((z) => !sidoOf(z))) return { unsure: true };
  if (sidos.length === 0) return { unsure: false };
  let unsure = false;
  const regions = sidos.flatMap((sido) => {
    const mine = zip.filter((z) => sidoOf(z) === sido);
    if (mine.length >= sigunguOf(sido).length) return [sido]; // 시·도 전체(세종 포함)
    const own = mine.length <= 4 ? localName(orgs, sido) : undefined;
    if (own) return [`${sido} ${own}`];
    const found = mine.map((z) => names.get(z));
    if (found.every((n) => n !== undefined)) return [...new Set(found)].map((n) => `${sido} ${n}`);
    unsure = true;
    return [sido];
  });
  return { regions, unsure };
}

export const parseRegions = (zip: string[], orgs: string, names?: AreaNames) => parseArea(zip, orgs, names).regions;

export function normalize(r: RawPolicy, today: string, names?: AreaNames): Policy | undefined {
  const id = str(r.plcyNo);
  const name = str(r.plcyNm);
  if (!id || !name) return undefined;
  const org = str(r.sprvsnInstCdNm) || str(r.rgtrInstCdNm) || '기관 미상';
  const criteria: Criteria = {};
  const confirm: string[] = [];

  if (str(r.sprtTrgtAgeLmtYn) !== 'Y') {
    const min = Number(str(r.sprtTrgtMinAge));
    const max = Number(str(r.sprtTrgtMaxAge));
    if (min > 0) criteria.minAge = min;
    if (max > 0 && max < 120) criteria.maxAge = max;
  }
  const area = parseArea(codes(r.zipCd), orgNames(r), names);
  if (area.regions) criteria.regions = area.regions;
  // 지자체(0054002) 사업인데 지역코드가 전국이면 믿을 수 없다. 원본에 전 지역을 넣어 둔 경우가 있다(DECISION.md D-04).
  const localAsNationwide = str(r.pvsnInstGroupCd) === '0054002' && !area.regions;
  if (area.unsure || localAsNationwide) confirm.push('공고의 거주 지역(시·군·구) 조건에 맞아요');

  const jobs = codes(r.jobCd);
  if (jobs.length && !jobs.includes('0013010')) {
    const mapped = [...new Set(jobs.flatMap((j) => JOB[j] ?? []))];
    if (mapped.length && jobs.every((j) => JOB[j])) criteria.employment = mapped;
    else confirm.push('공고의 취업 상태 조건에 맞아요');
  }
  const schools = codes(r.schoolCd);
  if (schools.length && !schools.includes('0049010')) {
    if (schools.every((s) => s === '0049005' || s === '0049006')) criteria.student = true;
    else {
      const mapped = schools.map((s) => SCHOOL[s]);
      // 8개 학력이 모두 있으면 제한이 없는 것과 같다
      if (new Set(mapped.filter((x) => x && x !== 'other')).size === 8) {
      } else if (mapped.every(Boolean)) criteria.schools = mapped as NonNullable<Criteria['schools']>;
      else confirm.push('공고의 학력 조건에 맞아요');
    }
  }
  const special = codes(r.sbizCd ?? r.sBizCd);
  if (special.length && !special.includes('0014010')) {
    if (special.length === 1 && special[0] === '0014007') criteria.employment = ['serving'];
    else if (special.length === 1 && special[0] === '0014001') criteria.employment = ['sme'];
    else confirm.push(special.length === 1 && SPECIAL[special[0]] ? SPECIAL[special[0]] : '공고의 특화 대상 조건에 맞아요');
  }
  const marriage = str(r.mrgSttsCd);
  if (marriage === '0055001') criteria.married = true;
  if (marriage === '0055002') criteria.married = false;

  if (str(r.earnCndSeCd) === '0043002' && Number(str(r.earnMaxAmt)) > 0) criteria.maxIncome = Number(str(r.earnMaxAmt));
  else if (str(r.earnCndSeCd) === '0043003' && str(r.earnEtcCn)) confirm.push(`소득 조건에 맞아요: ${clip(str(r.earnEtcCn), 80)}`);
  if (str(r.addAplyQlfcCndCn)) confirm.push(`추가 조건에 맞아요: ${clip(str(r.addAplyQlfcCndCn), 120)}`);
  if (str(r.ptcpPrpTrgtCn)) confirm.push(`참여 제한 대상이 아니에요: ${clip(str(r.ptcpPrpTrgtCn), 120)}`);
  if (confirm.length) criteria.confirm = confirm;

  const portal = `https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch/ythPlcyDetail/${id}`;
  return {
    id, name, org,
    category: CATEGORY[str(r.lclsfNm).split(',')[0]] ?? '복지문화',
    summary: clip(str(r.plcyExplnCn) || name, 160),
    benefit: clip(str(r.plcySprtCn).split('\n')[0] || '지원 내용은 공고에서 확인하세요', 40),
    period: parsePeriod(r, today), criteria,
    docs: str(r.sbmsnDcmntCn).split(/\n|,/).map((x) => x.replace(/^[\s\-·○▪*]+/, '').trim()).filter(Boolean).slice(0, 8),
    note: clip(str(r.etcMttrCn), 160) || undefined,
    applyUrl: httpUrl(str(r.aplyUrlAddr)) || httpUrl(str(r.refUrlAddr1)) || portal,
    source: { name: '온통청년', url: portal, grade: 'official' },
    checkedAt: today,
  };
}

export async function fetchAll(apiKey: string): Promise<RawPolicy[]> {
  const out: RawPolicy[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const q = new URLSearchParams({ apiKeyNm: apiKey, pageNum: String(page), pageSize: String(PAGE_SIZE), rtnType: 'json' });
    const res = await fetch(`${ENDPOINT}?${q}`, { signal: AbortSignal.timeout(20_000) });
    // 오류 메시지에 인증키가 담긴 URL을 남기지 않는다.
    if (!res.ok) throw new Error(`온통청년 API가 ${res.status}로 응답했습니다`);
    const body = (await res.json()) as { result?: { youthPolicyList?: RawPolicy[]; pagging?: { totCount?: number } } };
    const rows = body.result?.youthPolicyList;
    if (!Array.isArray(rows)) throw new Error('온통청년 API 응답에 youthPolicyList가 없습니다');
    out.push(...rows);
    if (rows.length < PAGE_SIZE || out.length >= Number(body.result?.pagging?.totCount ?? Infinity)) break;
  }
  return out;
}
