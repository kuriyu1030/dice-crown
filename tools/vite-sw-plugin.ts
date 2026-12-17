import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

function listFiles(dir: string): string[] {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

/**
 * ビルド時に dist/sw.js を生成する。
 * 事前キャッシュ: ビルド成果物（ハッシュ付き）と public/ の静的ファイル。/api/ は対象外。
 */
export function serviceWorkerPlugin(): Plugin {
  return {
    name: 'dice-crown-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'sw.js');
      const pub = listFiles('public').map((f) => relative('public', f).split('\\').join('/'));
      const urls = new Set<string>(['/']);
      for (const f of [...built, ...pub]) {
        if (f === 'index.html') continue;
        if (f === 'robots.txt' || f === '404.html') continue;
        // 配信設定のファイル（Cloudflare の静的配信が読む）はページの資源ではない
        if (f === '_headers' || f === '_redirects') continue;
        urls.add('/' + f);
      }
      const precache = [...urls].sort();
      const h = createHash('sha256');
      h.update(precache.join('\n'));
      for (const f of pub) h.update(readFileSync(join('public', f)));
      const template = readFileSync('src/sw/sw.js', 'utf8');
      h.update(template);
      // 更新の試験用に、内容が同じでも版を変えられるようにする（通常は空）
      h.update(process.env.DC_BUILD_TAG ?? '');
      for (const f of built) {
        const item = bundle[f];
        h.update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      const version = h.digest('hex').slice(0, 12);
      if (template.split('__PRECACHE__').length !== 2 || template.split('__VERSION__').length !== 2) {
        throw new Error('src/sw/sw.js の __PRECACHE__ と __VERSION__ はそれぞれ1か所だけに書く');
      }
      const source = template.replace('__PRECACHE__', JSON.stringify(precache)).replace('__VERSION__', JSON.stringify(version));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
    },
  };
}
