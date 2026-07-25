#!/usr/bin/env node
/*
 * update-csp.js — index.html の CSP ハッシュを再計算して書き換える
 *
 * 【なぜ必要か】
 * このゲームは 1 ファイル完結の設計を保つため、CSS と JS をインラインで持っている。
 * インラインを許可する方法は 'unsafe-inline' かハッシュ指定の 2 つしかなく、
 * 'unsafe-inline' は CSP の意味をほぼ失わせるため sha256 ハッシュを使っている。
 *
 * ハッシュは <style> / <script> の中身のバイト列そのものなので、
 * **中身を 1 文字でも変更するとハッシュがずれ、ブラウザがスクリプトを丸ごとブロックする**
 * （＝真っ白な画面になる）。編集したら必ずこのスクリプトを実行すること。
 *
 * なお 'self' ではなくハッシュを選んだ理由:
 *   file:// で開いた場合オリジンが不透明になり 'self' が一致しない可能性が高く、
 *   ローカルで index.html をダブルクリックして遊ぶ動線が壊れるため。
 *   ハッシュはオリジンに依存しないので file:// でも https でも同じように動く。
 *
 * 【使い方】
 *   node update-csp.js          # ハッシュを更新（変更があれば書き戻す）
 *   node update-csp.js --check  # 更新せず検証のみ。ずれていたら終了コード 1
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const checkOnly = process.argv.includes('--check');
const file = path.join(__dirname, 'index.html');
let html = fs.readFileSync(file, 'utf8');

const sha256 = s => 'sha256-' + crypto.createHash('sha256').update(s, 'utf8').digest('base64');

// <style> ... </style> / <script> ... </script> の中身を取り出す（属性なしの単一ブロック前提）
const pick = tag => {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  const found = [...html.matchAll(re)];
  if (found.length !== 1) {
    console.error(`<${tag}> が ${found.length} 個見つかった（1 個であることを前提にしている）`);
    process.exit(1);
  }
  return found[0][1];
};

const want = { script: sha256(pick('script')), style: sha256(pick('style')) };

const cspRe = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(">)/;
const mc = html.match(cspRe);
if (!mc) {
  console.error('CSP の meta タグが見つからない');
  process.exit(1);
}

const updated = mc[2]
  .replace(/script-src '[^']*'/, `script-src '${want.script}'`)
  .replace(/style-src '[^']*'/,  `style-src '${want.style}'`);

if (updated === mc[2]) {
  console.log('CSP ハッシュは最新（変更なし）');
  process.exit(0);
}

if (checkOnly) {
  console.error('CSP ハッシュが古い。`node update-csp.js` を実行すること');
  console.error(`  期待: script-src '${want.script}'`);
  console.error(`        style-src  '${want.style}'`);
  process.exit(1);
}

html = html.replace(cspRe, `$1${updated}$3`);
fs.writeFileSync(file, html);
console.log('CSP ハッシュを更新した');
console.log(`  script-src '${want.script}'`);
console.log(`  style-src  '${want.style}'`);
