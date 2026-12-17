/** ルールの早見。ゲームに必要なことは、この4つだけ */
import { MAX_PLY, START_TECHS, STONE_TECHS, TECHS, type TechId } from '../../engine/index.ts';
import { CrownIcon, MoveDiagram, PieceArt, StoneArt } from './art.tsx';
import { Die } from './Hand.tsx';

export function TechList({ techs }: { techs: readonly TechId[] }) {
  return (
    <ul class="tech-list">
      {techs.map((t) => (
        <li key={t}>
          <MoveDiagram tech={t} />
          <div>
            <b>
              {TECHS[t].name}
              <span>{TECHS[t].short}</span>
            </b>
            <p>{TECHS[t].tip}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Rules() {
  return (
    <div class="rules">
      <ol class="rule-list">
        <li>
          <span class="rule-art">
            <Die tech={2} />
          </span>
          <div>
            <b>ダイスが乗っている技で、駒を1体動かす</b>
            <p>敵のマスに入れば取れます。使ったダイスだけ振り直されて、3つの技のどれかに乗ります。王はどの技でも1マスだけ動きます。</p>
          </div>
        </li>
        <li>
          <span class="rule-art">
            <StoneArt tech={4} />
          </span>
          <div>
            <b>技石を踏むと、技を1つ入れ替えられる</b>
            <p>使ったダイスは覚えた技に乗るので、次の番にすぐ使えます。同じ技を重ねると、その技が出やすくなります。</p>
          </div>
        </li>
        <li>
          <span class="rule-art">
            <PieceArt side={1} king={false} />
          </span>
          <div>
            <b>相手の次の手は、ぜんぶ見えている</b>
            <p>相手のダイスも公開です。乗っていない技は、次の番には使えません。「！」は次に取られる駒とマスの印です。</p>
          </div>
        </li>
        <li>
          <span class="rule-art">
            <CrownIcon />
          </span>
          <div>
            <b>勝ち方は2つ</b>
            <p>相手の王を取る。または、自分の王を中央の玉座に乗せて、次の自分の番まで取られずにいる。</p>
          </div>
        </li>
      </ol>
      <h3>最初から持っている技</h3>
      <TechList techs={START_TECHS} />
      <h3>技石で覚える技</h3>
      <TechList techs={STONE_TECHS} />
      <p class="faint small">先手の最初の1手は「歩」だけで指します（先手と後手の差をなくすため）。{MAX_PLY}手まで決着がつかなければ引き分けです。</p>
    </div>
  );
}
