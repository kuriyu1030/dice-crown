/* DICE CROWN Service Worker（ビルド時に事前キャッシュ一覧と版を埋め込む） */
/* 版と事前キャッシュの一覧は、ビルド時に下の2つの定数へ埋め込む */
const VERSION = __VERSION__;
const PRECACHE = __PRECACHE__;
const CACHE = 'dice-crown-' + VERSION;

self.addEventListener('install', (event) => {
  // 新しい版はすぐには有効にしない。対局中の画面を壊さないよう、ページ側の合図(SKIP_WAITING)を待つ。
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('dice-crown-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION });
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // 通信API・WebSocket・対局応答・版情報はキャッシュしない
  if (url.pathname.startsWith('/api/') || url.pathname === '/version.json' || url.pathname === '/sw.js') return;

  if (req.mode === 'navigate') {
    // アプリの画面はキャッシュ優先（版は対局後に切り替える）。招待リンクなどのURLも同じ画面で開く。
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match('/', { ignoreVary: true });
        if (hit) return hit;
        try {
          return await fetch(req);
        } catch {
          return new Response('オフラインです。一度オンラインで開いてから、もう一度お試しください。', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // 配信元が Vary: Origin を付けても、同じURLの資源として扱う（モジュールの読み込みは Origin 付きで来る）
      const hit = await cache.match(req, { ignoreVary: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch {
        return Response.error();
      }
    })(),
  );
});
