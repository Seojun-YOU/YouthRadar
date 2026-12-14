// 복지로 중앙부처복지서비스 — 공공데이터포털 NationalWelfareInformationsV001(목록, XML).
// 응답 필드(servId, servNm, servDgst, lifeArray, trgterIndvdlArray …)는 실호출로 확인했다(2026-12-11).
// 이 API에는 신청 기간·나이·소득 필드가 없다. 그래서 "접수 중인지"를 항상 사용자가 확인하도록 남긴다(DECISION D-21).
import { meaningful, safeUrl } from '../shared/apply.ts';
import type { ApplyGuide, Category, Policy } from '../shared/types.ts';

const ENDPOINT = 'https://apis.data.go.kr/B554287/NationalWelfareInformationsV001/NationalWelfarelistV001';
const PAGE = 100;
const MAX_PAGES = 10;

export type Item = Record<string, string>;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === '#') {
    const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) ? String.fromCodePoint(n) : m;
  }
  return ENTITIES[e.toLowerCase()] ?? m;
});
const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1];
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function parseList(xml: string): { total: number; items: Item[] } {
  const code = tag(xml, 'resultCode');
  if (code !== '0') throw new Error(`복지로 API 오류 (${code ?? '응답 형식 이상'}: ${decode(tag(xml, 'resultMessage') ?? '')})`);
  const items = [...xml.matchAll(/<servList>([\s\S]*?)<\/servList>/g)].map((m) => {
    const body = m[1]!;
    return Object.fromEntries(['servId', 'servNm', 'servDgst', 'jurMnofNm', 'lifeArray', 'trgterIndvdlArray', 'intrsThemaArray', 'servDtlLink', 'srvPvsnNm', 'sprtCycNm'].map((k) => [k, decode(tag(body, k) ?? '').trim()]));
  });
  return { total: Number(tag(xml, 'totalCount') ?? 0), items };
}

export async function fetchBokjiro(key: string): Promise<Item[]> {
  const out: Item[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const q = new URLSearchParams({ serviceKey: key, callTp: 'L', pageNo: String(page), numOfRows: String(PAGE), srchKeyCode: '003', lifeArray: '004' });
    const res = await fetch(`${ENDPOINT}?${q}`, { signal: AbortSignal.timeout(30_000) });
    // 인증키가 담긴 URL을 오류 메시지에 남기지 않는다.
    if (!res.ok) throw new Error(`복지로 API가 ${res.status}로 응답했습니다`);
    const { total, items } = parseList(await res.text());
    out.push(...items);
    if (!items.length || out.length >= total) break;
  }
  return out;
}

const DETAIL = 'https://apis.data.go.kr/B554287/NationalWelfareInformationsV001/NationalWelfaredetailedV001';
const STEP_LABEL: [RegExp, string][] = [[/신청/, '신청'], [/조사/, '조사·심사'], [/결정/, '결정'], [/지급/, '지급']]; // 사후관리는 신청 과정이 아니라 뺀다

/** 상세 XML에서 신청 단계(신청→조사→결정→지급), 문의 전화, 누리집을 뽑는다. */
export function parseApply(xml: string): ApplyGuide | undefined {
  const blocks = (name: string) => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => ({
    nm: decode(tag(m[1]!, 'servSeDetailNm') ?? '').trim(), link: decode(tag(m[1]!, 'servSeDetailLink') ?? '').replace(/\s+/g, ' ').trim(),
  }));
  const steps = blocks('applmetList').flatMap(({ nm, link }) => {
    const label = STEP_LABEL.find(([re]) => re.test(nm))?.[1];
    const text = meaningful(link);
    return label && text ? [{ label, text: clip(text, 120) }] : [];
  }).filter((s, i, all) => all.findIndex((x) => x.label === s.label) === i); // 같은 단계는 처음 한 번만
  const phone = blocks('inqplCtadrList').map((b) => [meaningful(b.nm), meaningful(b.link)].filter(Boolean).join(' ')).find(Boolean);
  const site = blocks('inqplHmpgReldList').map((b) => safeUrl(b.link)).find(Boolean);
  const guide: ApplyGuide = { steps: steps.length ? steps : undefined, contact: phone ? clip(phone, 100) : undefined, site };
  return Object.values(guide).some(Boolean) ? guide : undefined;
}

export async function fetchBokjiroApply(key: string, servId: string): Promise<ApplyGuide | undefined> {
  const q = new URLSearchParams({ serviceKey: key, callTp: 'D', servId });
  const res = await fetch(`${DETAIL}?${q}`, { signal: AbortSignal.timeout(30_000) });
  // 인증키가 담긴 URL을 오류 메시지에 남기지 않는다.
  if (!res.ok) throw new Error(`복지로 상세 API가 ${res.status}로 응답했습니다`);
  return parseApply(await res.text());
}

/**
 * 일반 청년에게 맞는 서비스만 고른다: 청년 생애주기이고, 영유아·아동·임신출산 대상이 아니며,
 * 장애인·저소득·보훈·한부모·다문화·다자녀처럼 대상이 따로 정해진 서비스는 뺀다(해당 여부를 앱이 물을 수 없어 목록만 어지럽힌다).
 */
export function isGeneralYouth(i: Item): boolean {
  const life = i.lifeArray ?? '';
  // 대상 필드가 비어 있어도 이름에 특정 대상이 드러나는 서비스(출소자, 시설 퇴소, 입양, 노후)는 뺀다.
  if (/출소|퇴소|입양|위탁|노후/.test(i.servNm ?? '')) return false;
  // 중장년·노년 공통 서비스는 지역·나이 조건이 없어 청년 정책처럼 보이므로 뺀다(DECISION D-25).
  return life.includes('청년') && !/영유아|아동|임신|중장년|노년/.test(life) && !i.trgterIndvdlArray;
}

const categoryOf = (theme: string): Category =>
  /일자리/.test(theme) ? '일자리' : /주거/.test(theme) ? '주거' : /서민금융/.test(theme) ? '금융' : /교육/.test(theme) ? '교육' : '복지문화';

export function normalizeBokjiro(i: Item, today: string): Policy | undefined {
  if (!i.servId || !i.servNm || !isGeneralYouth(i)) return undefined;
  const url = /^https?:\/\//.test(i.servDtlLink ?? '') ? i.servDtlLink! : `https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId=${encodeURIComponent(i.servId)}`;
  return {
    id: `bokjiro-${i.servId}`, name: i.servNm, org: i.jurMnofNm || '기관 미상',
    category: categoryOf(i.intrsThemaArray ?? ''),
    summary: clip(i.servDgst || i.servNm, 160),
    benefit: clip([i.srvPvsnNm, i.sprtCycNm].filter(Boolean).join(' · ') || '지원 내용은 복지로에서 확인하세요', 40),
    // 접수 기간 정보가 없다. 항상 직접 확인하게 해서 "신청 가능"으로 단정하지 않는다.
    period: { kind: 'always', note: '신청 시기는 복지로에서 확인하세요' },
    criteria: { confirm: ['지금 접수 중이고 지원 대상에 맞아요 (복지로 상세 확인)'] },
    docs: [], applyUrl: url,
    source: { name: '복지로 중앙부처복지서비스', url, grade: 'official' },
    checkedAt: today,
  };
}
