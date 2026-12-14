import type { ApplyGuide, Policy } from './types.ts';

export interface RouteStep {
  title: string;
  body?: string;
  href?: string;
}

const EMPTY = /^(해당\s*없음|없음|-|n\/a|null)$/i;
export const meaningful = (s: string | undefined): string | undefined => {
  const t = s?.replace(/\s+/g, ' ').trim();
  return t && !EMPTY.test(t) ? t : undefined;
};
/** http(s) 주소만 링크로 쓴다. */
export const safeUrl = (s: string | undefined): string | undefined => {
  const t = s?.trim();
  return t && /^https?:\/\/[^\s<>"']+$/i.test(t) ? t : undefined;
};

export type PortalKind = 'gov24' | 'bokjiro' | 'other';
export function portalOf(p: Policy): { kind: PortalKind; name: string } {
  // 출처 이름이 아니라 실제로 여는 주소로 가른다(출처가 정부24여도 링크가 다른 사이트일 수 있다).
  let host = '';
  try { host = new URL(p.applyUrl).hostname; } catch { /* 주소가 이상하면 일반 안내 */ }
  if (host === 'plus.gov.kr') return { kind: 'gov24', name: '정부24 혜택알리미' };
  if (host === 'www.bokjiro.go.kr') return { kind: 'bokjiro', name: '복지로' };
  return { kind: 'other', name: p.source.name };
}

/**
 * 공고 페이지까지 찾아가서 신청하는 순서. 수집한 값(`apply`, `docs`, `note`)과 확인한 페이지 구조만 쓰고,
 * 값이 없는 단계는 만들지 않는다.
 * - 정부24 혜택알리미 상세 페이지는 "이 페이지의 구성"에 신청방법·제출서류·접수 및 문의 구역이 있다(2026-12-11 화면으로 확인).
 * - 복지로는 상세 페이지 구조를 화면으로 확인하지 못해 페이지 안 메뉴 이름은 쓰지 않는다.
 */
export function applyRoute(p: Policy): RouteStep[] {
  const { kind, name } = portalOf(p);
  const a: ApplyGuide = p.apply ?? {};
  const steps: RouteStep[] = [];
  const open = (extra?: string): RouteStep => ({ title: `아래 '공고 페이지 열기'로 ${name} 열기`, body: extra, href: safeUrl(p.applyUrl) });

  if (kind === 'gov24') {
    steps.push(open('이 정책의 상세 페이지가 열려요.'));
    steps.push({ title: "페이지 위쪽 '이 페이지의 구성'에서 '신청방법' 누르기", body: meaningful(a.method) ?? '신청 방법이 비어 있어요. 공고 페이지나 문의처에서 확인하세요.' });
    const site = safeUrl(a.site);
    if (site) steps.push({ title: '온라인으로 신청한다면 신청 사이트로 이동', body: site, href: site });
    const docs = meaningful(a.docs);
    if (docs) steps.push({ title: "'제출서류'에서 준비물 확인하기", body: docs });
    const who = [meaningful(a.office), meaningful(a.contact)].filter(Boolean).join(' · ');
    if (who) steps.push({ title: "'접수 및 문의'에서 접수처·문의처 확인하기", body: who });
  } else if (kind === 'bokjiro') {
    steps.push(open('이 정책의 상세 페이지가 열려요.'));
    for (const s of a.steps ?? []) steps.push({ title: s.label, body: s.text });
    if (!a.steps?.length) steps.push({ title: '상세 페이지에서 신청 방법 확인하기', body: '복지로 상세 페이지에서 신청 대상과 접수처를 확인하세요.' });
    const who = [meaningful(a.contact), safeUrl(a.site)].filter(Boolean).join(' · ');
    if (who) steps.push({ title: '문의하기', body: who });
  } else {
    steps.push(open());
    // 사람이 공식 페이지에서 확인해 적어 둔 단계가 있으면 그대로 쓴다(data/routes.ts).
    if (a.steps?.length) {
      for (const s of a.steps) steps.push({ title: s.label, body: s.text });
      const who = [meaningful(a.contact), safeUrl(a.site)].filter(Boolean).join(' · ');
      if (who) steps.push({ title: '문의하기', body: who });
    } else {
      if (p.docs.length) steps.push({ title: '준비할 서류 챙기기', body: p.docs.join(', ') });
      steps.push({ title: '공고문에서 신청 방법·접수처 확인하기', body: meaningful(p.note) });
    }
  }
  return steps;
}

/** 괄호 안(깊이 1 이상)의 구분자는 건드리지 않고, 바깥에서만 나눈다. */
function splitOutside(text: string, sep: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const m = sep.exec(text.slice(i));
      if (m && m.index === 0 && m[0].length > 0) {
        parts.push(text.slice(from, i));
        from = i + m[0].length;
        i = from - 1;
      }
    }
  }
  parts.push(text.slice(from));
  return parts;
}

/**
 * 공고에 적힌 "구비서류" 문장을 체크리스트로 나눈다. 값을 만들지 않고 원문 조각만 쓰며,
 * 조금이라도 애매하면(조건별 서류, 설명 문장, 한 덩어리 등) 빈 목록을 돌려 준다 — 전부 아니면 없음.
 * 원문 전체는 `apply.docs`로 신청 경로에 그대로 보인다.
 */
export function docsFrom(text: string | undefined): string[] {
  if (!text || /[※□*…]|경우|해당|각각|중\s?택/.test(text)) return [];
  const flat = text.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  const numbered = flat.split(/(?:^|\s)\d{1,2}[.)]\s*/).map((x) => x.trim()).filter(Boolean);
  const raw = numbered.length >= 2 ? numbered : splitOutside(flat, /^(?:\s*[,，、]\s*|\s*[•·ㆍ▪○▶-]\s+|\s+[-–]\s*)/);
  const items = raw
    .map((x) => {
      let y = x.replace(/^\d{1,2}[.)]\s*/, '');
      for (let n = 0; n < 3; n++) y = y.replace(/[.,]+$/, '').replace(/\s*(등|각|\d+\s*(부|통))\s*$/, '').trim();
      return y;
    })
    // "신청인 제출서류", "방문신청" 같은 머리말은 서류가 아니다.
    .filter((x) => x && !/^(신청인\s?)?(제출|구비)\s?서류$|^(방문|온라인|우편|인터넷)\s?(신청|접수)$/.test(x));
  const bad = (x: string) => x.length < 2 || x.length > 30 || /^\d+$/.test(x) || /(다|요|니다|함|음)\.?$/.test(x) || /[。!?]/.test(x) || (x.match(/[(]/g) ?? []).length !== (x.match(/[)]/g) ?? []).length;
  if (items.length < 2 || items.length > 8 || items.some(bad)) return [];
  return [...new Set(items)];
}
