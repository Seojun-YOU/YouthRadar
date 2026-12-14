import type { Criteria } from './types.ts';

/**
 * 공고의 "지원 대상·선정 기준" 문장에서 정확하게 읽을 수 있는 조건만 뽑는다. (규칙 기반, AI 아님)
 * - 한 문장에 여러 대상(신혼부부·청년 등)이나 "또는"이 섞이면 어느 조건이 누구에게 적용되는지 알 수 없어 읽지 않는다.
 * - 읽지 못한 조건이 남아 있으면 `explained`가 false이고, 호출한 쪽이 "직접 확인" 항목을 그대로 둔다.
 *   (모르는 값은 탈락이 아니라 조건부 — CLAUDE.md 3장 2번)
 */
export type ReadCriteria = Pick<Criteria, 'employment' | 'maxIncome' | 'maxMedian' | 'noHome' | 'livingAlone'>;
export interface TargetRead { criteria: ReadCriteria; explained: boolean; read: string[] }

const squash = (s: string) => s.replace(/[\r\n\t\u00a0]+/g, ' ').replace(/\s+/g, ' ').trim();

/** 대상이 여럿이거나 조건이 갈리는 표현 */
const MIXED = /또는|혹은|▴|중\s*하나|어느\s*하나|신혼부부|한부모|청년\s*외|일반\s*(?:청년|시민)|우선\s*(?:선발|선정|지원)|별도\s*기준|각\s*호|\(\s*(?:청년|신혼부부|일반)\s*\)|기초\s*수급|차상위|수급자|장애|보훈|유공|졸업\s*(?:예정)?자|특성화고|협력사/;
const EMPLOYED = /재직|근로자|근속|직장인|취업한|취업하여|출퇴근|정규직|근로계약|이직|기업에\s*취업|종사|참여자|재학|휴학|대학생|학생/;
const SEEKING = /미취업|구직\s*(?:자|청년|중|활동|등록)|취업\s*준비|취업\s*희망/;

const toManwon = (n: string, unit: string | undefined): number | undefined => {
  const v = Number(n.replace(/,/g, ''));
  if (!Number.isFinite(v) || v <= 0) return undefined;
  const x = unit === '억' ? v * 10_000 : unit === '천만' ? v * 1_000 : v;
  return Number.isInteger(x) ? x : undefined;
};

export function readTarget(target: string, rule: string, tokens: readonly string[] = []): TargetRead {
  const text = squash(`${target} ${rule === '' || /지원\s*대상.*참고|지원\s*대상과\s*동일|지원대상\s*참조/.test(rule) ? '' : rule}`);
  const criteria: ReadCriteria = {};
  const read: string[] = [];
  const mixed = MIXED.test(text);
  const used: RegExp[] = [];
  const take = (re: RegExp) => used.push(re);

  if (!mixed) {
    // "취업준비생 제외"처럼 뒤에서 부정하면 그 반대 대상이라 읽지 않는다.
    const negated = [...text.matchAll(new RegExp(SEEKING.source, 'g'))].some((m) => /^.{0,6}?(?:제외|불가|아닌|않은|없는)/.test(text.slice(m.index! + m[0].length)));
    if (SEEKING.test(text) && !EMPLOYED.test(text) && !negated) {
      criteria.employment = ['seeking'];
      read.push('employment');
      take(/미취업\s*[·,및]?\s*미창업|미취업(?:자)?|구직\s*(?:자|청년|중|활동|등록)?|취업\s*(?:준비|희망)(?:생|자)?|사업자\s*등록\s*(?:사실|여부)?\s*(?:이|가)?\s*(?:없는|없음|하지\s*않은)|창업\s*(?:하지\s*않은)?/g);
    }
    if (/무주택/.test(text) || /주택을\s*소유하지\s*(?:않|아니)/.test(text)) {
      criteria.noHome = true;
      read.push('noHome');
      take(/무주택(?:자|세대(?:주|원)?)?|주택을\s*소유하지\s*(?:않은|아니한)/g);
    }
    // 가구 기준일 때만 읽는다: "가구·세대·소득인정액"이나 법에서 가구 단위로 정한 "기준 중위소득"이어야 하고, 본인·임금·월소득 기준이면 읽지 않는다.
    const median = [...text.matchAll(/(?:기준\s*)?(?:기본\s*)?중위\s*소득\s*(\d{2,3})\s*%\s*(?:이하|이내)/g)].filter((m) => {
      const before = text.slice(Math.max(0, m.index! - 25), m.index!);
      if (/본인|개인|임금|급여|월\s*소득|월소득|근로\s*소득|세전/.test(before)) return false;
      return /가구|세대|소득인정액/.test(before) || /기준\s*중위/.test(m[0]);
    });
    if (median.length && new Set(median.map((m) => m[1])).size === 1 && !/중위\s*소득\s*\d{2,3}\s*%\s*[~∼-]/.test(text) && !/\d\s*%\s*[~∼-]\s*\d{2,3}\s*%/.test(text)) {
      criteria.maxMedian = Number(median[0]![1]);
      read.push('maxMedian');
      take(/(?:가구\s*(?:소득(?:액)?(?:이|은)?)?\s*)?(?:기준\s*)?(?:기본\s*)?중위\s*소득\s*\d{2,3}\s*%\s*(?:이하|이내)/g);
    }
    const income = [...text.matchAll(/연\s*(?:간)?\s*(?:총\s*)?소득(?:이|액이|은)?\s*([\d,.]+)\s*(억|천만|만)?\s*원\s*(?:이하|이내)|연\s*([\d,.]+)\s*(억|천만|만)?\s*원\s*이하의\s*소득/g)];
    if (income.length === 1) {
      const m = income[0]!;
      const v = toManwon(m[1] ?? m[3] ?? '', m[2] ?? m[4]);
      if (v !== undefined) {
        criteria.maxIncome = v;
        read.push('maxIncome');
        take(/연\s*(?:간)?\s*(?:총\s*)?소득(?:이|액이|은)?\s*[\d,.]+\s*(?:억|천만|만)?\s*원\s*(?:이하|이내)(?:의\s*소득(?:이\s*있는)?)?|연\s*[\d,.]+\s*(?:억|천만|만)?\s*원\s*이하의\s*소득(?:이\s*있는)?/g);
      }
    }
    if (/부모(?:님)?\s*(?:와|과)\s*(?:별도|따로|분리)/.test(text)) {
      criteria.livingAlone = true;
      read.push('livingAlone');
      take(/부모(?:님)?\s*(?:와|과)\s*(?:별도|따로|분리)\s*(?:로)?\s*(?:거주|세대)?(?:하는)?/g);
    }
  }

  // 읽은 부분과 흔한 군더더기(나이·거주·청년·접속어)를 지우고도 남는 내용이 있으면 아직 읽지 못한 조건이 있다.
  let rest = text;
  for (const re of used) rest = rest.replace(re, ' ');
  for (const t of tokens) if (t) rest = rest.split(t).join(' ');
  rest = rest
    .replace(/만?\s*\d+\s*세?\s*(?:이상|이하|미만|이내)?\s*(?:[~∼\-–]|에서|부터)?\s*만?\s*\d*\s*세?\s*(?:이상|이하|이내|까지|사이)?/g, ' ')
    .replace(/(?:19|20)\d\d\s*[.\-년]?\s*\d{0,2}\s*[.\-월]?\s*\d{0,2}\s*[.일]?\s*(?:[~∼\-–]\s*(?:19|20)\d\d\s*[.\-년]?\s*\d{0,2}\s*[.\-월]?\s*\d{0,2}\s*[.일]?)?\s*(?:출생(?:자)?)?/g, ' ')
    .replace(/[○ㅇ❍◯▪•∙·\-*※①②③④⑤⑥⑦⑧⑨⑩\d.,:;()「」『』\[\]/~∼]/g, ' ');
  // 이런 말이 남아 있으면 읽지 못한 조건이 있는 것이다(조사를 지우다가 단어가 조각나도 놓치지 않도록 먼저 검사한다).
  const UNREAD = /1\s*인|독거|혼자|세대|가구|부부|임차|전입|이사|재산|자산|자동차|소득|월세|전세|보증금|주택|학교|대학|졸업|재학|휴학|자격|면허|응시|시험|가입|통장|계좌|보험|장애|수급|보훈|한부모|다문화|농|어업|창업|사업자|입영|복무|병역|군인|경력|제외|불가|중복|단,|다만|예외|우선|선발|심사|추첨|인원|명\s*이내|동아리|팀|법인|단체|기업|사업장|근로|재직|취업|직장|학생|출신|외국인|국적|결혼|혼인|임신|출산|자녀|부모|위탁|시설|퇴소|보호/;
  if (UNREAD.test(rest)) return { criteria, explained: false, read };
  const FILLER = /청년(?:층)?|거주(?:하는|중인|하고|기간)?|주민\s*등록(?:이|을|상)?|등본|신청(?:일|월|자|대상)?|공고(?:일)?|기준|현재|관내|관할|지역|시민|주민|연령|나이|지원\s*(?:대상|자격)?|대상(?:자)?|요건|조건|자격|충족|모두|해당|이며|이고|이면서|으로서|로서|으로|에게|에|을|를|의|이|가|은|는|와|과|및|등|중|인|자|한|하는|있는|있고|있는|둔|된|되어|돼|두고|둔자|상|계속|것|일|이내|이상|이하|세|만|부터|까지|사이|출생자|출생|년|월|분|명|이다|입니다|하며|하고|합니다|있음|없음|가능|해당자|구|시|군|도|특별시|광역시/g;
  const left = rest.replace(FILLER, ' ').replace(/[^가-힣A-Za-z]/g, '');
  return { criteria, explained: left.length === 0, read };
}
