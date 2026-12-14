import { describe, expect, it } from 'vitest';
import { GAME_41057, SeededRng, applyEvent, currentSide, legalActions, resolveMove, stateHash } from '../../src/engine/index.ts';
import { forcesKill, killMoves, pickResponse, positionKey, record41057, recordNotes, responseKinds } from '../../src/app/tutorial/final41057.ts';
import { LESSONS } from '../../src/app/tutorial/lessons.ts';

describe('遊び方の課題', () => {
  it('最初の60秒で「技が残った」に届く分量（読む速さ毎秒6字・1操作1.5秒で見積もる）', () => {
    // 1〜4問目の説明を読み、操作して確定するまでの時間の見積もり
    const taps = [4, 3, 4, 4];
    let sec = 3; // タイトル → 遊び方
    LESSONS.slice(0, 4).forEach((l, i) => {
      sec += (l.rule.length + l.goal.length) / 6 + taps[i] * 1.5;
      if (i < 3) sec += 1.8 + l.success.length / 12; // 正解表示 → 自動で次へ
    });
    console.log(`1〜4問目の見積もり: ${sec.toFixed(1)}秒`);
    expect(sec).toBeLessThan(60);
  });

  it('7つのテーマが決められた順に並ぶ', () => {
    expect(LESSONS.map((l) => l.title)).toEqual([
      'ダイスを選んで歩く',
      '攻撃の射線',
      '反転で3を4にする',
      '場札の技を使う',
      '別のラウンドに別の駒で',
      '2枠を入れ替える',
      '聖域を封鎖する',
    ]);
  });

  for (const lesson of LESSONS) {
    it(`「${lesson.title}」は正解の手があり、外れの手は外れと判定される`, () => {
      const s = lesson.build();
      expect(s.phase).toBe('play');
      expect(currentSide(s)).toBe(lesson.side);
      const acts = legalActions(s);
      const results = acts.map((a) => {
        const after = applyEvent(s, { e: 'act', side: lesson.side, a });
        return { a, after, ok: lesson.check(s, a, after) };
      });
      expect(results.some((r) => r.ok)).toBe(true);
      const misses = results.filter((r) => !r.ok);
      expect(misses.length).toBeGreaterThan(0);
      for (const m of misses.slice(0, 5)) expect(lesson.miss(s, m.a, m.after).length).toBeGreaterThan(0);
    });
  }

  it('「場札の技を使う」で使った技は空き枠に自動で残る', () => {
    const lesson = LESSONS.find((l) => l.id === 'tech')!;
    const s = lesson.build();
    const a = legalActions(s).find((x) => x.kind === 'tech' && x.tech === 4)!;
    const after = applyEvent(s, { e: 'act', side: 0, a });
    expect(after.players[0].records).toEqual([4, null]);
  });

  it('「2枠の入れ替え」は満杯のとき3つの選択肢があり、既定（今回だけ）では記録が変わらない', () => {
    const lesson = LESSONS.find((l) => l.id === 'swap')!;
    const s = lesson.build();
    const variants = legalActions(s).filter((x) => x.kind === 'tech' && x.tech === 1 && x.piece === '1a' && x.to === legalActions(s).find((y) => y.tech === 1)!.to);
    expect(new Set(variants.map((v) => v.record))).toEqual(new Set([-1, 0, 1]));
    const keep = variants.find((v) => v.record === -1)!;
    expect(applyEvent(s, { e: 'act', side: 0, a: keep }).players[0].records).toEqual([4, 12]);
  });
});

describe('#41057 の練習', () => {
  it('棋譜の注記が行動の位置に対応する', () => {
    const g = record41057();
    const notes = recordNotes(g.timeline);
    expect(notes.filter(Boolean).length).toBe(GAME_41057.moves.filter((m) => m.note).length);
    expect(g.state.result?.winner).toBe(0);
  });

  it('前半の正解は合流だけに決め打ちしない（形を作る手の数を数える）', () => {
    const s = record41057(24).state;
    const good = legalActions(s).filter((a) => forcesKill(applyEvent(s, { e: 'act', side: 0, a }), 0).ok);
    expect(good.length).toBeGreaterThan(0);
    expect(good.some((a) => a.kind === 'tech' && a.tech === 11)).toBe(true);
  });

  it('第4ラウンド開始時、いきなり王を倒す手はない', () => {
    const s = record41057(24).state;
    expect(killMoves(s, 0)).toEqual([]);
  });

  it('前半: 棋譜の合流は「どの応手にも王撃破が残る」形で、そうでない手も存在する', () => {
    const s = record41057(24).state;
    const join = resolveMove(s, GAME_41057.moves[24]);
    expect(forcesKill(applyEvent(s, { e: 'act', side: 0, a: join }), 0).ok).toBe(true);
    const all = legalActions(s).map((a) => forcesKill(applyEvent(s, { e: 'act', side: 0, a }), 0).ok);
    expect(all.some((x) => !x)).toBe(true);
  });

  it('後半: 合流のあとの後手の応手は駒の位置で24種類（完全な状態の数とは別）で、どれを選んでも先手に勝ち手がある', () => {
    const s = record41057(25).state;
    expect(responseKinds(s)).toBe(24);
    // ダイス・記録・使用済みなどまで含めた完全な状態は24より多い
    const full = new Set(legalActions(s).map((a) => stateHash(applyEvent(s, { e: 'act', side: 1, a }))));
    expect(full.size).toBeGreaterThan(24);
    // すべての応手（種類ごとでなく全部）に対しても先手の勝ち手が残る
    for (const a of legalActions(s)) expect(killMoves(applyEvent(s, { e: 'act', side: 1, a }), 0).length).toBeGreaterThan(0);
    const rng = new SeededRng(4);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const r = pickResponse(s, rng);
      const n = applyEvent(s, { e: 'act', side: 1, a: r });
      seen.add(positionKey(n));
      expect(killMoves(n, 0).length).toBeGreaterThan(0);
    }
    // 一様に選ぶので、200回でほぼすべての種類が出る
    expect(seen.size).toBeGreaterThanOrEqual(20);
  });
});
