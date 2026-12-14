/**
 * Service Worker の登録と更新。新しい版は対局中には切り替えず、タイトル画面に戻ったときに適用する。
 */
type Listener = (ready: boolean) => void;

let waiting: ServiceWorker | null = null;
const listeners = new Set<Listener>();

function notify(): void {
  for (const fn of listeners) fn(!!waiting);
}

export function onUpdateReady(fn: Listener): () => void {
  listeners.add(fn);
  fn(!!waiting);
  return () => listeners.delete(fn);
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        const track = (w: ServiceWorker | null) => {
          if (!w) return;
          w.addEventListener('statechange', () => {
            if (w.state === 'installed' && navigator.serviceWorker.controller) {
              waiting = w;
              notify();
            }
          });
        };
        if (reg.waiting && navigator.serviceWorker.controller) {
          waiting = reg.waiting;
          notify();
        }
        track(reg.installing);
        reg.addEventListener('updatefound', () => track(reg.installing));
        // 長時間開いたままでも、ときどき新しい版を確認する（1時間ごと）
        setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000);
      })
      .catch(() => {
        /* 登録できない環境（非HTTPSなど）では通常のページとして動く */
      });
  });
}

/** 待機中の新しい版に切り替える（対局していないときだけ呼ぶ） */
export function applyUpdate(): boolean {
  if (!waiting) return false;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
  waiting.postMessage({ type: 'SKIP_WAITING' });
  return true;
}
