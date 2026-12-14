/**
 * Worker の入口。/api/ だけをここで扱い、それ以外は静的ファイル（ビルドしたアプリ）を返す。
 * - 同じオリジンからの要求だけを受け付ける（手元の開発では localhost 同士も可）
 * - 接続元ごとに回数を制限する
 * - ONLINE が "on" でなければオンラインだけを止める（端末内の対戦は影響しない）
 */
import { RULES_VERSION } from '../src/engine/index.ts';
import { PROTOCOL_VERSION, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, isRoomCode, normalizeCode, type ApiError, type ErrorCode } from '../src/shared/protocol.ts';
import { sha256hex, type Env } from './env.ts';

export { GateDO } from './gate.ts';
export { RoomDO } from './room.ts';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: HEADERS });
}
function fail(error: ErrorCode, message: string, status: number): Response {
  return json({ error, message } satisfies ApiError, status);
}

const isLocal = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]';

export function originAllowed(req: Request, url: URL): boolean {
  const origin = req.headers.get('Origin');
  if (!origin) return false;
  if (origin === url.origin) return true;
  try {
    return isLocal(url.hostname) && isLocal(new URL(origin).hostname);
  } catch {
    return false;
  }
}

function randomCode(): string {
  const n = ROOM_CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  let out = '';
  while (out.length < ROOM_CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && out.length < ROOM_CODE_LENGTH) out += ROOM_CODE_ALPHABET[b % n];
    }
  }
  return out;
}

async function allowed(env: Env, req: Request, bucket: string, limit: number, windowMs: number): Promise<boolean> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  const key = (await sha256hex(`dice-crown-gate:${ip}`)).slice(0, 32);
  return env.GATE.get(env.GATE.idFromName(key)).hit(bucket, limit, windowMs);
}

async function readName(req: Request): Promise<string | null> {
  if (!(req.headers.get('Content-Type') ?? '').includes('application/json')) return null;
  const text = await req.text();
  if (text.length > 512) return null;
  try {
    const body = JSON.parse(text) as { name?: unknown };
    return typeof body.name === 'string' ? body.name : '';
  } catch {
    return null;
  }
}

const UNAVAILABLE = 'オンライン対戦は今は使えません（無料枠の上限や点検など）。CPU対戦と同じ端末の対戦は使えます。';

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  if (path === '/api/health' && req.method === 'GET') {
    return json({ ok: true, online: env.ONLINE === 'on', rules: RULES_VERSION, protocol: PROTOCOL_VERSION });
  }
  if (env.ONLINE !== 'on') return fail('unavailable', UNAVAILABLE, 503);
  if (!originAllowed(req, url)) return fail('forbidden-origin', 'このページからは使えません。', 403);

  if (path === '/api/rooms' && req.method === 'POST') {
    const name = await readName(req);
    if (name === null) return fail('bad-request', '送信内容が正しくありません。', 400);
    if (!(await allowed(env, req, 'create', 12, 60 * 60_000))) return fail('rate-limited', 'ルームを作る回数が多すぎます。しばらくしてからお試しください。', 429);
    for (let i = 0; i < 6; i++) {
      const code = randomCode();
      const grant = await env.ROOM.get(env.ROOM.idFromName(code)).init(code, name);
      if (grant) return json(grant, 201);
    }
    return fail('internal', 'ルームを作れませんでした。もう一度お試しください。', 503);
  }

  const m = /^\/api\/rooms\/([^/]+)\/(join|ws)$/.exec(path);
  if (m) {
    const code = normalizeCode(decodeURIComponent(m[1]));
    if (!isRoomCode(code)) return fail('not-found', 'ルームが見つかりません。コードを確かめてください。', 404);
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    if (m[2] === 'join' && req.method === 'POST') {
      const name = await readName(req);
      if (name === null) return fail('bad-request', '送信内容が正しくありません。', 400);
      if (!(await allowed(env, req, 'join', 30, 60 * 60_000))) return fail('rate-limited', '参加の試行が多すぎます。しばらくしてからお試しください。', 429);
      const r = await stub.join(name);
      if ('error' in r) return json(r, r.error === 'not-found' ? 404 : r.error === 'full' ? 409 : 410);
      return json(r, 201);
    }
    if (m[2] === 'ws' && req.method === 'GET') {
      if (req.headers.get('Upgrade') !== 'websocket') return fail('bad-request', 'WebSocket で接続してください。', 426);
      if (!(await allowed(env, req, 'ws', 120, 60 * 60_000))) return fail('rate-limited', '接続の回数が多すぎます。しばらくしてからお試しください。', 429);
      return stub.fetch(req);
    }
  }
  return fail('not-found', '見つかりません。', 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, url);
    } catch {
      // 無料枠の上限などで Durable Object が使えないときも、端末内の対戦は続けられるよう案内だけ返す
      return fail('unavailable', UNAVAILABLE, 503);
    }
  },
} satisfies ExportedHandler<Env>;
