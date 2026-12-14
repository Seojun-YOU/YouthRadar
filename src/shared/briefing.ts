import { koDate } from './dates.ts';
import type { FeedItem } from './types.ts';

/** 한국어 TTS 기본 속도의 보수적 추정치(초당 글자 수). 실제 속도는 음성마다 다르다. */
const CHARS_PER_SECOND = 5.5;
const PAUSE_SECONDS = 0.35;
export const BRIEFING_SECONDS = 60;

export const speakSeconds = (s: string) => s.replace(/[\s.,!?]/g, '').length / CHARS_PER_SECOND + PAUSE_SECONDS;
export const totalSeconds = (lines: string[]) => lines.reduce((sum, s) => sum + speakSeconds(s), 0);

/** 받침이 있으면 첫째, 없으면 둘째 조사를 붙인다. */
export function josa(word: string, withFinal: string, without: string): string {
  const bare = word.replace(/\([^)]*\)/g, '').replace(/[^가-힣0-9A-Za-zⅠⅡ]/g, '');
  const last = bare.at(-1) ?? '';
  const code = last.charCodeAt(0);
  let final: boolean;
  if (code >= 0xac00 && code <= 0xd7a3) final = (code - 0xac00) % 28 > 0;
  else final = /[0136781Ⅰlmnr]/i.test(last);
  return word + (final ? withFinal : without);
}

/** 음성으로 읽기 어려운 기호를 정리한다. */
export const spoken = (s: string) =>
  s.replace(/\([^)]*\)/g, '').replace(/·/g, ' ').replace(/\//g, ', ').replace(/~/g, '에서 ').replace(/Ⅰ/g, '1').replace(/Ⅱ/g, '2').replace(/×/g, ', ').replace(/%/g, '퍼센트').replace(/\s+/g, ' ').trim();

function deadline(item: FeedItem): string {
  const { timing, policy } = item;
  if (timing.state !== 'open' || policy.period.kind !== 'range') return '상시로 신청할 수 있어요';
  if (timing.daysLeft === 0) return '바로 오늘 마감이에요';
  if (timing.daysLeft === 1) return '내일 마감이에요';
  return `${koDate(policy.period.end)}에 마감이에요`;
}

/** 60초 안에 읽히는 대본. 중요한 문장부터 시간 예산에 담고, 읽는 순서대로 돌려준다. */
export function buildBriefing(feed: FeedItem[], today: string): string[] {
  const now = feed.filter((x) => x.bucket === 'now');
  const maybe = feed.filter((x) => x.bucket === 'maybe');
  const missed = feed.filter((x) => x.bucket === 'missed');
  const future = feed.filter((x) => x.bucket === 'future').sort((a, b) => a.future!.date.localeCompare(b.future!.date));

  const opening =
    now.length + maybe.length === 0
      ? `${koDate(today)} 브리핑이에요. 오늘 바로 신청할 수 있는 혜택은 찾지 못했어요.`
      : `${koDate(today)} 브리핑이에요. ` +
        [now.length && `바로 신청할 수 있는 혜택이 ${now.length}건`, maybe.length && `조건만 확인하면 되는 혜택이 ${maybe.length}건`].filter(Boolean).join(', ') +
        ' 있어요.';
  const closing = '자세한 내용은 화면에서 확인해 보세요.';

  // priority가 낮을수록 먼저 담는다. order는 읽는 순서.
  const pool: { order: number; priority: number; text: string }[] = [];
  const dated = [...now, ...maybe].filter((x) => x.timing.state === 'open');
  const always = now.filter((x) => x.timing.state === 'always');
  dated.forEach((x, i) => {
    const name = spoken(x.policy.name);
    const lead = i === 0 ? `가장 급한 건 ${josa(name, '이에요', '예요')}.` : `${josa(name, '은', '는')}`;
    const check = x.bucket === 'maybe' ? ' 조건은 확인이 필요해요.' : '';
    const text = (i === 0 ? `${lead} ${spoken(x.policy.benefit)}, ${deadline(x)}.` : `${lead} ${deadline(x)}.`) + check;
    pool.push({ order: 10 + i, priority: i === 0 ? 0 : i === 1 ? 2 : 4 + i, text });
  });
  always.forEach((x, i) => pool.push({ order: 40 + i, priority: i === 0 ? 1 : 5 + i, text: `${josa(spoken(x.policy.name), '은', '는')} 언제든 신청할 수 있고, ${spoken(x.policy.benefit)} 혜택이 있어요.` }));
  if (missed.length) {
    const name = spoken(missed[0].policy.name);
    pool.push({ order: 60, priority: 3, text: `최근 일주일 사이 ${missed.length > 1 ? `${name} 등 ${missed.length}건이` : josa(name, '이', '가')} 마감됐어요.` });
  }
  if (future.length) pool.push({ order: 70, priority: 3.5, text: `앞으로 ${spoken(future[0].policy.name)} 등 ${future.length}건이 새로 열릴 예정이에요.` });

  let budget = BRIEFING_SECONDS - totalSeconds([opening, closing]);
  const picked: typeof pool = [];
  for (const line of pool.sort((a, b) => a.priority - b.priority)) {
    const cost = speakSeconds(line.text);
    if (cost > budget) continue;
    budget -= cost;
    picked.push(line);
  }
  return [opening, ...picked.sort((a, b) => a.order - b.order).map((x) => x.text), closing];
}
