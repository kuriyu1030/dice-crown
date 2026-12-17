/** 局面の指紋。再生した結果が同じかを確かめるために使う。 */
import type { GameState } from './types.ts';

export function canonical(s: GameState): string {
  const hands = s.hands.map((h) => `${h.techs.join('')}/${h.dice.join('')}`).join('|');
  const stones = s.stones
    .map((x) => `${x.sq}:${x.tech}`)
    .sort()
    .join(',');
  const r = s.result ? `${s.result.winner ?? 'draw'}:${s.result.reason}:${s.result.ply}` : '-';
  return [s.rules, s.matchId, s.version, s.phase, s.ply, s.turn, s.sq.join(','), hands, stones, r].join(';');
}

/** cyrb53（53bit）を16進で返す */
export function stateHash(s: GameState): string {
  const str = canonical(s);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
