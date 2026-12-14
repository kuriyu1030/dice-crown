import type { GameState } from './types.ts';

/** 局面の正規文字列（キー順に依存しない）。 */
export function canonical(s: GameState): string {
  const parts: string[] = [
    s.rules,
    s.matchId,
    `v${s.version}`,
    `r${s.round}`,
    `t${s.turn}`,
    s.phase,
    `p${s.ply}`,
    `cfg${s.config.slots}/${s.config.firstDice?.join('') ?? 'rand'}/${s.config.dealMode}/${s.config.maxRounds}`,
  ];
  for (const p of s.pieces) parts.push(`${p.id}@${p.sq}:${p.hp}`);
  for (const side of [0, 1] as const) {
    const ps = s.players[side];
    parts.push(
      `P${side}|f${ps.flipUsed ? 1 : 0}|rec${ps.records.map((t) => t ?? '-').join(',')}|used${ps.usedTechs.join(',')}|` +
        ps.dice
          .map((d) => `${d.id}=${d.face}${d.used ? `u${d.usedAs ?? ''}${d.flipped ? 'F' : ''}${d.forfeited ? 'X' : ''}` : ''}`)
          .join(','),
    );
  }
  parts.push('cards' + s.cards.map((c) => `${c.id}:${c.tech}:${c.owner}`).join(','));
  if (s.result) {
    const r = s.result;
    parts.push(
      `res${r.winner ?? 'draw'}:${r.reason}:${r.by ?? ''}:${r.judgeBy ?? ''}:${r.judgeAt ?? ''}:${r.kingHp.join('/')}:${r.generals.join('/')}:${r.atPly}:${r.round}`,
    );
  }
  return parts.join(';');
}

/** cyrb53（53bit）を16進で返す。 */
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
