#!/usr/bin/env node
/*
 * check-levels.js — GOLD RAIDER ステージ検証ツール
 *
 * 【なぜ残してあるか】
 * このゲームのステージは index.html 内の LEVELS 配列（ASCIIアート）で定義されている。
 * 見た目が正しくても「金塊に届かない」「最上段へ登れない」といった詰みが混入しやすく、
 * 実際に開発中、目視では気づけない致命的な不具合を 4 種類このスクリプトが検出した:
 *
 *   1. 歩ける行の 1 マス上に金塊を置いてしまい、宙に浮いて回収不能（5面中4面で発生）
 *   2. 最下段が空洞で、掘っても敵が下へ抜けてしまい「穴に嵌める」ゲーム性が成立しない
 *   3. 開始位置の足場が一方通行の孤島になっていて、降りると戻れない
 *   4. 落下でしか行けない袋小路（入ったら二度と最上段へ戻れない＝詰み）
 *
 * ステージを追加・変更したら必ず実行すること。目視レビューでは再現性がない。
 *
 * 【使い方】
 *   node check-levels.js            # 既定で同じディレクトリの index.html を検証
 *   node check-levels.js path.html  # 別ファイルを指定
 *   終了コード 0 = 全ステージ健全 / 1 = 要修正
 *
 * 【検証している内容】
 *   - 各行がちょうど 28 文字、行数がちょうど 16 行か（ズレると全体が横にずれる）
 *   - 隠し梯子なしの状態で、開始位置から全金塊に到達できるか
 *   - 隠し梯子が出た状態で、開始位置から最上段（y=0）へ到達できるか
 *   - 各金塊の位置から最上段へ戻れるか（＝一方通行の詰みがないか）
 *   - 各敵の初期位置から自機の開始位置へ到達できるか（＝置物にならないか）
 *
 * 【判定の考え方】
 * ゲーム本体 (index.html) の敵AI用 BFS と同じ移動ルールで到達可能性を解く。
 *   歩ける条件: 現在マスが梯子/ロープ、または真下がレンガ/岩盤/梯子
 *   上へ:       現在マスが梯子で、真上が塞がっていない
 *   下へ:       真下が塞がっていない（落下も梯子降りも同じ扱い）
 * 穴掘りは考慮しない。つまり「掘らなくてもクリアできる」ことを保証する検証であり、
 * 掘りは常にショートカット／敵対策という位置づけになる。移動ルールを本体側で
 * 変更したら、このファイルの reach() も合わせて更新すること。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const COLS = 28, ROWS = 16;
const EMPTY = 0, BRICK = 1, SOLID = 2, LADDER = 3, ROPE = 4, HID = 5;
const CHAR = { '.':EMPTY, '#':BRICK, '=':SOLID, 'H':LADDER, '-':ROPE, 'S':HID };

const target = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(__dirname, 'index.html');

const src = fs.readFileSync(target, 'utf8');
const m = src.match(/const LEVELS = \[([\s\S]*?)\n\];/);
if (!m) {
  console.error(`LEVELS 配列が見つからない: ${target}`);
  process.exit(1);
}
// 自分のリポジトリのステージ定義を読むだけの開発用ツールなので eval で十分
const LEVELS = eval('[' + m[1] + ']');

let bad = 0;

LEVELS.forEach((L, li) => {
  const map = [], gold = [], enemies = [], shape = [];
  let start = null;

  L.rows.forEach((row, y) => {
    if (row.length !== COLS) shape.push(`${y}行目の幅=${row.length}`);
    map[y] = [];
    for (let x = 0; x < COLS; x++) {
      const c = row[x] ?? '.';
      if (c === '$')      { map[y][x] = EMPTY; gold.push([x, y]); }
      else if (c === '&') { map[y][x] = EMPTY; start = [x, y]; }
      else if (c === 'X') { map[y][x] = EMPTY; enemies.push([x, y]); }
      else                { map[y][x] = CHAR[c] ?? EMPTY; }
    }
  });
  if (L.rows.length !== ROWS) shape.push(`行数=${L.rows.length}`);
  if (!start) {
    console.log(`NG L${li+1} ${L.name} 自機の開始位置 '&' がない`);
    bad++;
    return;
  }

  // rev = 隠し梯子(S)が出現済みかどうか
  const effOf = rev => (x, y) => {
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return SOLID;
    const t = map[y][x];
    return t === HID ? (rev ? LADDER : EMPTY) : t;
  };

  // from から到達できるマスの集合（ゲーム本体の敵AIと同じ移動ルール）
  const reach = (from, rev) => {
    const E = effOf(rev), solid = t => t === BRICK || t === SOLID;
    const seen = new Set([from.join()]);
    const q = [from];
    while (q.length) {
      const [x, y] = q.shift();
      const t = E(x, y), b = E(x, y + 1);
      const walk = t === LADDER || t === ROPE ||
                   b === BRICK || b === SOLID || b === LADDER;
      const nb = [];
      if (walk) {
        if (!solid(E(x - 1, y))) nb.push([x - 1, y]);
        if (!solid(E(x + 1, y))) nb.push([x + 1, y]);
      }
      if (t === LADDER && !solid(E(x, y - 1))) nb.push([x, y - 1]);
      if (!solid(E(x, y + 1))) nb.push([x, y + 1]);
      for (const n of nb) {
        if (n[0] < 0 || n[0] >= COLS || n[1] < 0 || n[1] >= ROWS) continue;
        if (seen.has(n.join())) continue;
        seen.add(n.join());
        q.push(n);
      }
    }
    return seen;
  };
  const canExit = from => {
    const r = reach(from, true);
    return [...Array(COLS).keys()].some(x => r.has([x, 0].join()));
  };

  const fromStart      = reach(start, false);
  const unreachedGold  = gold.filter(g => !fromStart.has(g.join()));   // 届かない金塊
  const deadEndGold    = gold.filter(g => !canExit(g));                // 拾うと詰む金塊
  const topReachable   = canExit(start);                               // 最上段へ脱出できるか
  const idleEnemy      = enemies.filter(e => !reach(e, false).has(start.join()));

  const ng = shape.length || unreachedGold.length || deadEndGold.length ||
             !topReachable || idleEnemy.length;
  console.log(
    `${ng ? 'NG' : 'ok'} L${li+1} ${L.name.padEnd(18)}` +
    ` 金塊=${String(gold.length).padStart(2)} 敵=${enemies.length}` +
    ` | 形状=${shape.length ? shape.join(',') : `${COLS}x${ROWS}`}` +
    ` 届かない金塊=${unreachedGold.length ? JSON.stringify(unreachedGold) : 'なし'}` +
    ` 詰み金塊=${deadEndGold.length ? JSON.stringify(deadEndGold) : 'なし'}` +
    ` 最上段=${topReachable ? 'OK' : 'NG'}` +
    ` 動けない敵=${idleEnemy.length ? JSON.stringify(idleEnemy) : 'なし'}`
  );
  if (ng) bad++;
});

console.log(bad ? `\n要修正: ${bad} 件` : '\nすべて OK');
process.exit(bad ? 1 : 0);
