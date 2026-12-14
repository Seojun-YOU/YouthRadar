import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import { BRIEFING_SECONDS, totalSeconds } from '../shared/briefing.ts';
import { aiEnabled, BriefingInput, explain, ExplainInput, polishBriefing } from './ai.ts';
import { canCollect, collect, firstCollectDelay, load, snapshotAge, type Snapshot } from './collect.ts';
import { todayKST } from '../shared/dates.ts';
import { servable } from '../shared/feed.ts';

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';
/** 보여 줄 화면 폴더. 기본은 앱(dist), 웹사이트를 배포할 때는 `node server/main.ts dist-site`. */
const DIST = path.resolve(fileURLToPath(new URL('..', import.meta.url)), process.argv[2] === 'dist-site' ? 'dist-site' : 'dist');
const COLLECT_EVERY = 6 * 3_600_000;
const MAX_BODY = 64 * 1024;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function body(req: IncomingMessage): Promise<unknown> {
  // JSON만 받으면 다른 사이트의 폼 전송이 브라우저 단계에서 막힌다(CORS 사전 요청 필요).
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'JSON만 받습니다');
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, '요청이 너무 큽니다');
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'JSON 형식이 올바르지 않습니다');
  }
}

const forClient = (s: Snapshot, canCollectNow: boolean) => ({ ...s, policies: servable(s.policies, todayKST()), ai: aiEnabled(), canCollect: canCollectNow });

async function api(req: IncomingMessage, res: ServerResponse, route: string) {
  const needAi = () => {
    if (!aiEnabled()) throw new HttpError(503, 'AI 키가 설정되지 않았습니다');
  };
  switch (`${req.method} ${route}`) {
    case 'GET /api/policies':
      return json(res, 200, forClient(await load(), canCollect()));
    case 'POST /api/collect':
      await body(req);
      if (!canCollect()) throw new HttpError(503, '온통청년 인증키가 설정되지 않았습니다');
      return json(res, 200, forClient(await collect(), true));
    case 'POST /api/explain':
      needAi();
      return json(res, 200, await explain(ExplainInput.parse(await body(req))));
    case 'POST /api/briefing': {
      needAi();
      const out = await polishBriefing(BriefingInput.parse(await body(req)));
      // 1분을 넘기면 쓰지 않는다. 화면은 기본 대본으로 되돌아간다.
      if (out.lines.length < 2 || totalSeconds(out.lines) > BRIEFING_SECONDS) throw new HttpError(502, 'AI 대본이 1분을 넘었습니다');
      return json(res, 200, out);
    }
    default:
      throw new HttpError(404, '없는 주소입니다');
  }
}

async function serveStatic(res: ServerResponse, pathname: string) {
  let file = path.resolve(DIST, `.${pathname}`);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) throw new HttpError(404, '없는 파일입니다');
  const ok = await stat(file).then((s) => s.isFile(), () => false);
  if (!ok) {
    if (path.extname(pathname)) throw new HttpError(404, '없는 파일입니다');
    file = path.join(DIST, 'index.html');
    if (!(await stat(file).then(() => true, () => false))) throw new HttpError(404, '먼저 npm run build(웹사이트는 npm run build:site)를 실행하세요');
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' });
  createReadStream(file).pipe(res);
}

createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (pathname.startsWith('/api/')) await api(req, res, pathname);
    else await serveStatic(res, pathname);
  } catch (e) {
    if (res.headersSent) return res.destroy();
    if (e instanceof HttpError) return json(res, e.status, { error: e.message });
    if (e instanceof ZodError) return json(res, 400, { error: '요청 형식이 올바르지 않습니다' });
    if (e instanceof URIError) return json(res, 400, { error: '주소가 올바르지 않습니다' });
    console.error(e instanceof Error ? e.message : e);
    json(res, 502, { error: '잠시 후 다시 시도해 주세요' });
  }
}).listen(PORT, HOST, () => console.log(`YouthRadar http://${HOST}:${PORT}  정책 수집: ${canCollect() ? '온통청년' : '내장 데이터'}  AI: ${aiEnabled() ? '켜짐' : '꺼짐'}`));

if (canCollect()) {
  const run = () => collect().then((s) => console.log(`수집 완료 ${s.policies.length}건`), (e: Error) => console.error(`수집 실패: ${e.message}`));
  // 최근에 받은 스냅샷이 있으면 시작하자마자 다시 받지 않고, 6시간이 차는 때 첫 수집을 한다.
  const delay = firstCollectDelay(await snapshotAge(), COLLECT_EVERY);
  if (delay > 0) console.log(`최근에 받은 정책이 있어 ${Math.round(delay / 60_000)}분 뒤에 다음 수집을 해요`);
  setTimeout(() => { void run(); setInterval(run, COLLECT_EVERY).unref(); }, delay).unref();
}
