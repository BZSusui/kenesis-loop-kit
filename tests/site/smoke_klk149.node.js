#!/usr/bin/env node
/*
 * KLK-149 配色ジェネレーターのゴールデン（最新版の1本）— 前の版との一致の検査（Node 標準のみ・判定データは使わない）
 *
 *   ゴールデンは tests/fixtures/klk149/palette-golden.json の1本（版を上げる作業の最初に --write-golden で書き直す）。
 *   1件＝「系統×技法×option の組」。その組の 語 × シード の generate 結果（raw: true）すべてのハッシュ。
 *   G1 ゴールデンの形と範囲: ファイルがある。schema・axes・groups がそろう。seeds が [初期シード, 1〜8]。
 *       axes の option・語・系統・技法が今のヘルパー・palette にある。groups が families×techniques×options を過不足なく持つ。
 *       範囲が v1.9 の下限（系統11・技法8・option 22・語44）を含む
 *   G2 一致: 全組のハッシュがゴールデンと一致
 *   G3 指定なしを family: '' で渡しても一致: 系統が空の組を family: '' 付きで計算し、同じ組の値と一致
 *   G4 未収録の記録（合否に使わない）: 今の palette・ヘルパーにあってゴールデンに無い系統・技法・語・option
 *
 * 実行: node tests/site/smoke_klk149.node.js                 （検査）
 *       node tests/site/smoke_klk149.node.js --write-golden  （今の版でゴールデンを書く・書き直す）
 *   書き直しは次をすべて満たすときだけ（満たさなければ [REFUSED]・終了コード 1・ファイルは変えない）:
 *     1. palette の指紋が最新のベースライン（tests/fixtures/klk138/baseline-v*.json の版が最大のもの）と一致
 *     2. ゴールデンが既にあるとき: 今のゴールデンと全件一致（G1〜G3 とも違反 0）
 *     3. ゴールデンが既にあるとき: 範囲が狭まらない（系統・技法・option・語を減らさない。seeds は同じ）
 * 終了コード: 0=全PASS（または書き出し成功）/ 1=FAILあり（または書き出し拒否）/ 2=ハーネス異常
 * 設計: docs/designs/KLK-149.md §4.4・§4.7
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Gen = require('./klk138_generator.js');
const G = require('./klk149_golden.js');

const ROOT = path.join(__dirname, '..', '..');
const L5 = '\n       ';
const rel = p => path.relative(ROOT, p);

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: detail || '' });
}

let gen;
try {
  gen = Gen.load();
} catch (e) {
  console.error('[HARNESS ERROR] ' + e.message);
  process.exit(2);
}

function run(fn) {
  try { fn(); } catch (e) {
    if (e instanceof Gen.HarnessError) { console.error('[HARNESS ERROR] ' + e.message); process.exit(2); }
    throw e;
  }
}
function loadGolden() {
  try { return G.load(); } catch (e) { console.error('[HARNESS ERROR] ゴールデンが読めない: ' + e.message); process.exit(2); }
}
const head = (list, n) => list.slice(0, n).join('・') + (list.length > n ? ` ほか${list.length - n}件` : '');

// ---- --write-golden（palette を変える前に。今の版の出力で書く・書き直す）-------------
if (process.argv.includes('--write-golden')) {
  run(() => {
    const base = G.latestBaseline();
    if (gen.fingerprint !== base.fingerprint) {
      console.error(`[REFUSED] palette の指紋 ${gen.fingerprint} が最新のベースライン ${base.label}（${base.fingerprint}・${rel(base.file)}）と違うので書かない（palette を変える前に書くこと）`);
      process.exit(1);
    }
    const old = loadGolden();
    if (old) {
      const c = G.compare(gen, old);
      if (c.shape.length || c.diff.length || c.diffEmpty.length) {
        console.error('[REFUSED] 今のゴールデンと一致しないので書き直さない（出力が変わった後に書き直して違いを隠さないため）' + L5 +
          [c.shape.length ? '形と範囲: ' + head(c.shape, 5) : '',
           c.diff.length ? `違う組 ${c.diff.length}件: ` + head(c.diff, 10) : '',
           c.diffEmpty.length ? `family: '' で違う組 ${c.diffEmpty.length}件: ` + head(c.diffEmpty, 10) : ''].filter(Boolean).join(L5));
        process.exit(1);
      }
      const nar = G.narrowed(old.axes, G.axesOf(gen));
      if (nar.length) {
        console.error('[REFUSED] 範囲が狭まるので書き直さない: ' + nar.join(L5));
        process.exit(1);
      }
    }
    const w = G.write(gen, { paletteVersion: base.label });
    console.log(`[OK] ゴールデンを${old ? '書き直した' : '書いた'}（${base.label}・指紋 ${gen.fingerprint}・${w.groups} 組・${w.bytes.toLocaleString('en-US')} バイト）: ${rel(w.file)}`);
    if (w.bytes >= G.SIZE_LIMIT) console.warn(`[WARN] ゴールデンが ${G.SIZE_LIMIT.toLocaleString('en-US')} バイト以上（test_palette_klk149 が FAIL する）`);
    process.exit(0);
  });
}

// ---- G1〜G3 -------------------------------------------------------------------
run(() => {
  const golden = loadGolden();
  if (!golden) {
    const why = 'ゴールデンが無い: ' + rel(G.GOLDEN_PATH);
    check('G1 ゴールデンの形と範囲', false, why);
    check('G2 全組がゴールデンと一致', false, why);
    check("G3 指定なしを family: '' で渡しても一致", false, why);
    return;
  }
  const ax = golden.axes || {};
  const c = G.compare(gen, golden);
  const size = (k) => (Array.isArray(ax[k]) ? ax[k].length : 0);
  check(`G1 ゴールデンの形と範囲（${golden.paletteVersion}・系統${size('families')}×技法${size('techniques')}×option ${size('options')}×語${size('words')}×シード${size('seeds')}）`,
    c.shape.length === 0, c.shape.join(L5));
  if (!c.comparable) {
    check('G2 全組がゴールデンと一致', false, 'G1 の違反のため比べられない');
    check("G3 指定なしを family: '' で渡しても一致", false, 'G1 の違反のため比べられない');
    return;
  }
  const hint = '調べ方: 前の版の palette（git show <コミット>:palette/index.html）で同じ組を回して比べる';
  const d2 = [`違った組 ${c.diff.length}件: ${head(c.diff, 10)}`];
  if (c.diff.length * 2 >= c.groups) d2.push('半分以上の組が違う: 辞書の語・初期シード・共通の処理が変わった可能性');
  d2.push(hint);
  check(`G2 全組がゴールデンと一致（${c.groups - c.diff.length}/${c.groups}組・各組 語${size('words')}×シード${size('seeds')}・raw: true）`,
    c.groups > 0 && c.diff.length === 0, d2.join(L5));
  check(`G3 指定なしを family: '' で渡しても一致（${c.emptyGroups - c.diffEmpty.length}/${c.emptyGroups}組）`,
    c.emptyGroups > 0 && c.diffEmpty.length === 0, [`違った組 ${c.diffEmpty.length}件: ${head(c.diffEmpty, 10)}`, hint].join(L5));

  // G4 未収録の記録（合否に使わない）
  const cur = G.axesOf(gen);
  const notIn = k => cur[k].filter(v => !(ax[k] || []).includes(v));
  const parts = [['系統', notIn('families')], ['技法', notIn('techniques')], ['語', notIn('words')], ['option', notIn('options')]]
    .filter(([, l]) => l.length).map(([n, l]) => `${n} ${head(l, 10)}`);
  console.log('[INFO] G4 未収録（合否に使わない・次の書き直しで入る）: ' + (parts.length ? parts.join('／') : 'なし'));
});

console.log('='.repeat(72));
console.log('KLK-149 配色ジェネレーターのゴールデン（最新版の1本）前の版との一致の検査（G1-G4）');
console.log('='.repeat(72));
for (const r of results) console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.ok || !r.detail ? '' : L5 + r.detail}`);
const fails = results.filter(r => !r.ok).length;
console.log('-'.repeat(72));
console.log(`${results.length - fails}/${results.length} PASS`);
process.exit(fails ? 1 : 0);
