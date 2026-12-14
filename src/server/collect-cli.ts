import { collect } from './collect.ts';

try {
  const s = await collect();
  console.log(`${s.updatedAt} 기준 ${s.policies.length}건 (내장 정책 포함)`);
  for (const x of s.sources ?? []) console.log(`- ${x.name}: ${x.error ?? `${x.count}건`}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
