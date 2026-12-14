import { SEED_DATE, seedPolicies } from '../data/policies.ts';
import { periodText } from '../shared/diff.ts';
import { docsFrom } from '../shared/apply.ts';
import type { FeedItem, Policy } from '../shared/types.ts';

export interface Source {
  mode: 'seed' | 'live';
  updatedAt: string;
  policies: Policy[];
  ai: boolean;
  canCollect: boolean;
}

export const SEED_SOURCE: Source = { mode: 'seed', updatedAt: SEED_DATE, policies: seedPolicies, ai: false, canCollect: false };

/**
 * 화면에 보여 줄 오류 문구. 서버가 준 메시지(API·키·JSON 같은 말)는 쓰지 않고, 무엇이 잘못됐고 어떻게 하면 되는지만 말한다.
 * `status`가 없으면 서버에 닿지 못한 것(인터넷 끊김)이다.
 */
export function friendlyError(status?: number, timedOut = false): string {
  if (timedOut) return '시간이 오래 걸려서 멈췄어요. 잠시 뒤에 다시 시도해 주세요.';
  if (status === undefined) return '인터넷 연결을 확인하고 다시 시도해 주세요.';
  if (status === 503) return '지금은 쓸 수 없는 기능이에요. 잠시 뒤에 다시 시도해 주세요.';
  if (status === 429) return '요청이 몰렸어요. 잠시 뒤에 다시 시도해 주세요.';
  if (status >= 400 && status < 500) return '요청을 처리하지 못했어요. 앱을 새로 고친 뒤 다시 시도해 주세요.';
  return '연결이 원활하지 않아요. 잠시 뒤에 다시 시도해 주세요.';
}

async function call<T>(path: string, body?: unknown, ms = 70_000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...(body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(ms),
    });
  } catch (e) {
    throw new Error(friendlyError(undefined, e instanceof DOMException && e.name === 'TimeoutError'));
  }
  if (!res.ok) throw new Error(friendlyError(res.status));
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(friendlyError(res.status));
  }
}

/**
 * 서류 목록이 비어 있는 수집 정책은 공고의 구비서류 원문에서 깔끔하게 나뉠 때만 체크리스트를 만든다(`docsFrom`).
 * 수집을 다시 하지 않아도 되도록 보여 줄 때 채운다. 원문은 `apply.docs`로 그대로 남는다.
 */
export function withDocs(s: Source): Source {
  return { ...s, policies: s.policies.map((p) => (p.docs.length ? p : { ...p, docs: docsFrom(p.apply?.docs) })) };
}

/** 서버가 없어도 내장 데이터로 동작한다. */
export const fetchSource = () => call<Source>('/api/policies', undefined, 8_000).then(withDocs, () => SEED_SOURCE);
export const collectNow = () => call<Source>('/api/collect', {}, 120_000).then(withDocs);

export interface Explanation {
  headline: string;
  reasons: string[];
  nextSteps: string[];
}

/**
 * AI에게 보내는 내용. 정책 정보와 "어떤 조건이 충족/미충족/확인 필요인지"만 담는다.
 * check.detail에는 사용자의 나이·거주지·소득이 들어 있으므로 절대 포함하지 않는다(tests/server.test.ts가 확인).
 */
export const explainPayload = ({ policy: p, evaluation }: FeedItem) => ({
  policy: { name: p.name, org: p.org, summary: p.summary, benefit: p.benefit, period: periodText(p.period), note: p.note, docs: p.docs },
  verdict: evaluation.verdict,
  checks: evaluation.checks.map(({ label, state }) => ({ label, state })),
});

export const explainPolicy = (item: FeedItem) => call<Explanation>('/api/explain', explainPayload(item));

export const polishBriefing = (lines: string[]) => call<{ lines: string[] }>('/api/briefing', { lines }).then((x) => x.lines);
