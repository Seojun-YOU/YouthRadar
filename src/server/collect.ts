import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { SEED_DATE, seedPolicies } from '../data/policies.ts';
import { todayKST } from '../shared/dates.ts';
import { keepApply, mergeSnapshot } from '../shared/diff.ts';
import type { Policy } from '../shared/types.ts';
import { fetchBokjiro, fetchBokjiroApply, normalizeBokjiro } from './bokjiro.ts';
import { fetchGov24, normalizeGov24 } from './gov24.ts';
import { areaNames, fetchAll, normalize } from './youthcenter.ts';

export interface Snapshot {
  mode: 'seed' | 'live';
  updatedAt: string;
  policies: Policy[];
  /** 이번 수집에서 출처별로 가져온 건수 */
  sources?: { name: string; count: number; error?: string }[];
}

const DIR = new URL('../data/live/', import.meta.url);
const FILE = new URL('snapshot.json', DIR);

async function readLive(): Promise<Snapshot | undefined> {
  try {
    return JSON.parse(await readFile(FILE, 'utf8')) as Snapshot;
  } catch {
    return undefined; // 아직 수집 전이거나 파일이 깨졌으면 내장 데이터로 시작한다
  }
}

const normName = (s: string) => s.replace(/\([^)]*\)|\s|^20\d\d년?/g, '');

/** 온통청년에 없는 정책(세금·대출·2027년 예정 등)은 내장 데이터로 채운다. */
function withSeed(live: Policy[]): Policy[] {
  const names = new Set(live.map((p) => normName(p.name)));
  return [...live, ...seedPolicies.filter((p) => !names.has(normName(p.name)))];
}

export async function load(): Promise<Snapshot> {
  const live = await readLive();
  if (!live) return { mode: 'seed', updatedAt: SEED_DATE, policies: seedPolicies };
  return { ...live, policies: withSeed(live.policies) };
}

/**
 * 서버가 (재)시작할 때 바로 수집해야 하는지, 아니면 몇 ms 뒤에 첫 수집을 할지.
 * 스냅샷이 `every` 안에 만들어졌으면 다시 받지 않는다. 개발 중 재시작이 잦아도, 서버가 죽었다 살아나도
 * 공공 API 호출 한도(429)를 태우지 않게 하려는 것이다. 스냅샷이 없으면 바로(0) 수집한다.
 */
export function firstCollectDelay(ageMs: number | undefined, every: number): number {
  if (ageMs === undefined || ageMs < 0 || ageMs >= every) return 0;
  return every - ageMs;
}

/** 스냅샷 파일이 만들어진 지 얼마나 됐는지(ms). 파일이 없으면 undefined. */
export async function snapshotAge(now = Date.now()): Promise<number | undefined> {
  try {
    return now - (await stat(FILE)).mtimeMs;
  } catch {
    return undefined;
  }
}

export const canCollect = () => !!process.env.YOUTHCENTER_API_KEY || !!process.env.DATA_GO_KR_KEY;

export async function collect(): Promise<Snapshot> {
  if (!canCollect()) throw new Error('YOUTHCENTER_API_KEY 또는 DATA_GO_KR_KEY가 설정되지 않았습니다');
  const today = todayKST();
  const sources: NonNullable<Snapshot['sources']> = [];
  const found: Policy[] = [];
  // 출처 하나가 실패해도 나머지는 저장한다. 실패는 sources에 남긴다(키가 든 URL은 오류에 담기지 않는다).
  const run = async (name: string, key: string | undefined, get: (key: string) => Promise<Policy[]>) => {
    if (!key) return;
    try {
      const list = await get(key);
      sources.push({ name, count: list.length });
      found.push(...list);
    } catch (e) {
      sources.push({ name, count: 0, error: e instanceof Error ? e.message : '알 수 없는 오류' });
    }
  };
  await run('온통청년', process.env.YOUTHCENTER_API_KEY, async (key) => {
    const rows = await fetchAll(key);
    const names = areaNames(rows);
    return rows.map((r) => normalize(r, today, names)).filter((p) => p !== undefined);
  });
  await run('공공서비스(혜택)', process.env.DATA_GO_KR_KEY, async (key) => {
    const { list, cond, detail } = await fetchGov24(key);
    return list.map((r) => normalizeGov24(r, cond.get(String(r['서비스ID'])), today, detail.get(String(r['서비스ID'])))).filter((p) => p !== undefined);
  });
  await run('복지로', process.env.DATA_GO_KR_KEY, async (key) => {
    const policies = (await fetchBokjiro(key)).map((i) => normalizeBokjiro(i, today)).filter((p) => p !== undefined);
    // 신청 단계·문의처는 정책마다 상세 API를 한 번씩 부른다. 하나가 실패해도 그 정책은 안내만 비운 채 둔다.
    // 한꺼번에 부르면 429(요청 과다)로 거절되므로 하나씩, 거절되면 잠시 기다렸다 다시 부른다.
    const out: Policy[] = [];
    for (const p of policies) {
      let apply;
      for (let n = 0; n < 2 && !apply; n++) {
        if (n) await new Promise((r) => setTimeout(r, 2000));
        apply = await fetchBokjiroApply(key, p.id.slice('bokjiro-'.length)).catch(() => undefined);
      }
      out.push(apply ? { ...p, apply } : p);
    }
    return out;
  });
  // 같은 정책이 여러 출처에 있으면 먼저 수집한 쪽(온통청년 → 공공서비스 → 복지로)을 쓴다.
  const seen = new Set<string>();
  const next = found.filter((p) => !seen.has(normName(p.name)) && seen.add(normName(p.name)));
  // 빈 응답으로 기존 데이터를 덮어쓰지 않는다.
  if (next.length === 0) throw new Error(`수집된 정책이 0건이라 저장하지 않았습니다 (${sources.map((s) => `${s.name}: ${s.error ?? `${s.count}건`}`).join(', ')})`);
  const prev = (await readLive())?.policies ?? [];
  // 상세 API가 일시적으로 실패(429 등)해 신청 안내를 못 받았으면, 이전에 받아 둔 안내를 지우지 않고 이어 쓴다.
  const kept = keepApply(prev, next);
  const snapshot: Snapshot = { mode: 'live', updatedAt: today, policies: mergeSnapshot(prev, kept, today), sources };
  await mkdir(DIR, { recursive: true });
  const tmp = new URL('snapshot.tmp', DIR);
  await writeFile(tmp, JSON.stringify(snapshot));
  await rename(tmp, FILE);
  return load();
}
