import type { FeedItem, Policy, Profile, Topic } from './types.ts';

export const TOPIC_LABEL: Record<Topic, string> = { housing: '주거·주택', marriage: '결혼·신혼' };

/** 정책이 다루는 주제. 자격(eligibility)과는 별개로, 사용자가 관심 있을지를 가늠하는 데만 쓴다. */
export function topicsOf(p: Policy): Topic[] {
  const out: Topic[] = [];
  const text = `${p.name} ${p.benefit}`;
  // 결혼 자체에 주는 돈(결혼장려금·축하금·웨딩비 등)은 결혼 정책이다.
  const weddingMoney = /결혼\s?(장려|축하|지원금|준비)|청년\s?결혼|웨딩|예식|혼인신고|혼례/.test(text);
  // "청년 및 신혼부부"처럼 미혼 청년도 받을 수 있는 정책은 결혼 분야로 숨기지 않는다.
  const openToSingles = /청년/.test(text) && /신혼/.test(text) && !weddingMoney && p.criteria.married !== true;
  if (!openToSingles && (p.criteria.married === true || weddingMoney || /신혼|혼인|결혼/.test(text))) out.push('marriage');
  // 카테고리가 '주거'여도 결혼 축하금은 주거 정책이 아니다.
  const housingWords = /주택|월세|전세|청약/.test(text);
  if (housingWords || p.criteria.noHome === true || (p.category === '주거' && !weddingMoney)) out.push('housing');
  return out;
}

/**
 * 기본 관심 분야. 사용자가 내 정보에서 직접 바꾸면(profile.interests) 그 값이 우선한다.
 * - 대학생: 이사·결혼 계획이 없으면 주거·결혼 정책에는 관심이 낮다고 본다.
 * - 결혼: 기혼이거나 결혼 계획이 있을 때만.
 */
export function interested(topic: Topic, profile: Profile): boolean {
  const override = profile.interests?.[topic];
  if (override !== undefined) return override;
  // 직접 만든 계획도 결혼·이사를 담고 있으면 같은 계획으로 본다.
  const plans = profile.plans.flatMap((x) => (x.type === 'custom' ? [...(x.set?.married ? ['marriage'] : []), ...(x.set?.sido ? ['move'] : [])] : [x.type]));
  if (topic === 'marriage') return profile.married || plans.includes('marriage');
  return !profile.student || plans.includes('move') || plans.includes('marriage') || profile.married;
}

/** 모든 주제가 관심 밖이면 "관심 분야 밖"으로 본다. 주제가 없는 정책은 항상 관심 안. */
export function isOffTopic(policy: Policy, profile: Profile): boolean {
  const topics = topicsOf(policy);
  return topics.length > 0 && topics.every((t) => !interested(t, profile));
}

/** 오늘 화면·브리핑·알림에 올릴 항목(관심 분야 밖은 혜택 탭에서만 보인다) */
export const focus = (feed: FeedItem[]): FeedItem[] => feed.filter((x) => !x.offTopic);
