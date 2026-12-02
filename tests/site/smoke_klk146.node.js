#!/usr/bin/env node
/*
 * KLK-146 色相を持つ色の系統（アース・サンド・エクリュ・ヌード・サンセット）— 動的検査（Node 標準のみ・判定データは使わない）
 *
 *   対象は gen.families() のうち range.h を持つ行（後から行を足せば検査対象になる。h が null の行は smoke_klk145）。
 *   定義は生の HSL（アダプタの raw・許容差 1e-9）で検査し、HEX で見るのは蛍光・同じ HEX・色差・コントラスト比だけ。
 *   色相の範囲 [lo, hi] は lo から色相が増える向きに hi まで（lo > hi は 0° をまたぐ）。
 *   共通の入力（OPTS23）: 語44（辞書43語＋語なし）× シード（初期・1〜8）× smoke_klk145 の OPTS23
 *   除外の期待値（smoke_klk145 と同じ）: bg は「bgHex の指定あり」または「系統なしの案の背景の明度が 0.40 未満かつ range.l の下限未満」、
 *     または「行の bgExempt が真」（背景を系統に入れない行は bg を常に除外。KLK-147）、
 *     main は「colorfam が gold・silver で baseHex なし」、accent は「accentHex の指定あり」
 *   色相を残す期待値: main は「colorfam が COLORS の色（mono・colorful・gold・silver 以外）で baseHex なし」、
 *     accent は「accentfam あり・accentHex なし」
 *   D1  v1.7 と一致: 系統5種（指定なし＋pastel・sherbet・nuance・neutral）× 技法8種 × オプション22 × 語44 の 38,720 件が、
 *       v1.7 で書いたゴールデン（raw: true。生の HSL・見本の印・案の注記を含む）と一致
 *       （指定なしは family なし・family: '' の両方。ゴールデンが無ければ FAIL）
 *   D2  系統の定義: 除外でない役割の生の HSL が範囲の中（色相を残す役割は S・L だけ）
 *   D3  除外の役割: 系統なしの出力と HEX・生の値とも完全一致
 *   動かさない役割: main・accent のうち除外（ex）または色相を残す（keepHue）役割（tester 差し戻し 1）
 *   D4  色相: (a) 色相を残す役割は系統なしと完全一致、それ以外の除外でない役割は範囲の中
 *       (b) 順の保存: 組（main・sub・accent と除外でない bg）を系統なしの色相でメインからの最短差に展開した大小が、
 *           動かした役割どうしで系統ありの wrap(H − lo) の大小と一致（差 1e-9 未満は同点）
 *       (c) 組の広がりが範囲の幅以下で動かさない役割が無い案では、動かした役割どうしの色相の差が系統なしと一致（差 1e-6 以内）
 *       (d) 穴: 動かした役割（main・sub・accent・系統に入れる背景）の色相が、動かさない main・accent の色相から
 *           g＝min(8, 幅/6) 以上離れる。tester の再現例（アクセントの傾向 gold・背景 #451b85・サンド）を回帰に入れる
 *   D5  蛍光なし: (a) 全案の除外でない役割が物差しの蛍光でも OKLCH「C>=0.20 かつ L>=0.65」でもない
 *       (b) 各行の範囲の箱（色相 lo→hi 0.5° 刻み・彩度 0.01・明度 0.005）を HEX にして、2本の線に掛かる点が 0。
 *           サンセットの彩度の上限＋0.02 の点の数は記録だけ（余裕の確認）
 *       (c) 色相を残す役割: 各行の S・L の箱を全色相の格子にし、彩度を下げる規則（palette の neonish の写し）を当てた後に
 *           2本の線にも余裕つきの線にも掛からない。規則を当てない点の数は記録だけ
 *       (d) tester の再現例（メインの傾向 green・サンセット・暖寒 −100・鮮やかさ −50・明るさ −70）と、
 *           メインの傾向×アクセントの傾向・メインの傾向×スライダーの格子で、除外でない役割の蛍光 0（D2〜D6 も見る）
 *   D6  明度の順と背景との間: smoke_klk145 の C6・C13 と同じ判定（3色が背景と同じ HEX・同じ明度に潰れない）。
 *       明度の順の例外（色差による分離で順が変わる案）は、全系統の合計で全案の 3% 以下（orchestrator の判断。
 *       tester 差し戻し 2 で分離を動かした役割どうしにも広げたため、どの入力の組も同じ上限。系統ごとの割合を表示）
 *   D7  総当たり: smoke_klk145 C7 の (a)〜(e) と同じ入力で D2〜D6・D11
 *   D8  技法と両方: 7技法 × 語44 × シード9 × オプション12 で D2〜D6。単色相の技法（rule.hue の上限が 8 以下）で、
 *       メインが除外でも色相を残す役割でもなく、系統なしで色相の条件が成り立つ案は系統ありでも成り立つ。
 *       明暗・彩度の条件が残る割合は表示だけ
 *   D9  アクセントの傾向・固定: 傾向14色 × 語44 × シード9 で、アクセントの色相が系統なしと一致し S・L が範囲の中。
 *       fixed で全案のアクセントが #e8590c
 *   D10 メインカラーの傾向（依頼者 Q1）: COLORS の色12種 × 語44 × シード3 で、メインの色相が系統なしと一致し S・L が範囲の中、
 *       サブ・アクセント・背景（除外でないとき）の色相が範囲の中。mono・colorful では除外でない4色の色相が範囲の中
 *   D11 案名・注記: 案名が系統なしと同じ。案の注記が「系統なしの注記＋（色の系統: {name}）」
 *   D12 衝突: (a) 除外でない役割どうしが同じ HEX になるのは、系統なしでもその2色の OKLab ΔE が 0.02 未満のときだけ
 *       (b) 共通の入力で、3案のうち2案以上が同じ配色になる組が各行 1.0% 以下、そのうち除外の役割が無い入力の組が 0.05% 以下
 *       (c) 4色の最小の色差 ΔE<0.02 の案の割合と、3色の最小の色相差の中央値は表示だけ
 *       (d) 技法と両方: D8 の入力で、技法×系統ごとに3案のうち2案以上が同じ配色になる入力が 3% 以下
 *       (e) 見分けられる色差: 全案で、動かした役割と動かさない main・accent の HEX どうしの OKLab ΔE が 0.03 以上、
 *           系統で新たに ΔE<0.02 になる組が 0。傾向・固定・背景指定を組み合わせた入力と再現例2件も見る
 *           色相を残すアクセントと動かさないメイン（色相を残す・金属）の色差も 0.03 以上（差し戻し 1 の続き）
 *           tester 差し戻し 2: メイン・サブ・アクセントのどの2色も対象（どちらも動かした役割の組は、系統なしで 0.02 以上の組は
 *           min(0.03, 系統なしの色差) 以上で、同じ HEX にならない。palette の need と同じ。KLK-146 レビュー L3）。例外は背景カラー指定で背景が系統の明度の範囲の中にあり、
 *           3色の側の区間の幅が 0.10 未満の案だけ（件数を表示）。再現例3件とランダムな背景 HEX 4,000 入力を回帰に入れる
 *   D13 回帰: (a) 語なし・初期シードで、3案それぞれの除外でない3色の色相が互いに違う
 *       (b) KLK-145 差し戻し 1 の型: 語44 × シード1〜20 で D6（3色が背景と同じ明度に潰れない）
 *
 * 実行: node tests/site/smoke_klk146.node.js                 （検査）
 *       node tests/site/smoke_klk146.node.js --write-golden  （palette が v1.7 の指紋のときだけ、ゴールデンを新規に書く）
 * 終了コード: 0=全PASS（または書き出し成功）/ 1=FAILあり（または書き出し拒否）/ 2=ハーネス異常
 * 設計: docs/designs/KLK-146.md §4.10
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./klk138_ruler.js');
const Gen = require('./klk138_generator.js');

const ROOT = path.join(__dirname, '..', '..');
const GOLDEN_PATH = path.join(ROOT, 'tests', 'fixtures', 'klk146', 'golden-v1.7.json');
const BASELINE_V17 = path.join(ROOT, 'tests', 'fixtures', 'klk138', 'baseline-v1.7.json');

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: detail || '' });
}

let ruler, gen;
try {
  ruler = R.loadRuler();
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

const NO_WORD = '(語なし)';
const SEEDS9 = [gen.initialSeed].concat(Array.from({ length: 8 }, (_, i) => i + 1));
const WORDS = [NO_WORD].concat(Object.values(gen.keywords()).flatMap(cat => Object.keys(cat)));
const lab = w => (w === NO_WORD ? [] : [w]);
// smoke_klk145 と同じ OPTIONS18・GOLDEN_OPTIONS（22種）・OPTS23
const OPTIONS18 = {
  auto: {}, dark: { disp: 'dark' }, light: { disp: 'light' }, same: { sameHue: true }, fixed: { accentHex: '#e8590c' },
  bgDark: { bgHex: '#1a1d24' }, bgLight: { bgHex: '#f4f1ea' }, bgMid: { bgHex: '#808080' },
  gold: { colorfam: 'gold' }, gunmetal: { colorfam: 'silver', mv: 'gunmetal' }, red: { colorfam: 'red' },
  cPlus: { sliders: { contrast: 100 } }, cMinus: { sliders: { contrast: -100 } },
  darkCPlus: { disp: 'dark', sliders: { contrast: 100 } }, vivid: { sliders: { vivid: 100 } },
  lightS: { sliders: { light: 100 } }, muted: { sliders: { muted: 100 } }, base: { baseHex: '#2f3a8c' },
};
const GOLDEN_OPTIONS = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' },
  acSame: { accentfam: 'silver', sameHue: true }, goldAc: { colorfam: 'gold', accentfam: 'navy' },
});
// 指定なし＋v1.7 の既存4系統（h が null の行）
const GOLDEN_FAMS = ['', 'pastel', 'sherbet', 'nuance', 'neutral'];
// 指定なし＋TECHNIQUES の7行（v1.7 の並び）
const GOLDEN_TECHS = ['', 'camaieu', 'tone-on-tone', 'tone-in-tone', 'dyad', 'tricolore', 'bicolor', 'ombre'];
const GOLDEN_COUNT = GOLDEN_FAMS.length * GOLDEN_TECHS.length * 22 * 44;   // 38,720
const OPTS23 = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' }, silver: { colorfam: 'silver' },
  goldPink: { colorfam: 'gold', mv: 'pink' }, silverWarm: { colorfam: 'silver', mv: 'warm' },
});
const FAMS14 = ['red', 'pink', 'orange', 'yellow', 'ygreen', 'green', 'teal', 'blue', 'navy', 'purple', 'brown', 'beige', 'gold', 'silver'];
const COLORS12 = FAMS14.slice(0, 12);   // COLORS の色（金属・モノトーン・カラフル以外）
const EPS = 1e-9;
const FAM_GAP = 0.04;   // palette の FAM_GAP と同じ値
const DARK_BG = 0.40;
const BG_ROOM = 0.10;   // 背景カラー指定の例外: 3色の側の明度の区間の幅（HSL）がこれ未満なら余地が無いとみなす（tester 差し戻し 2）   // 根拠: 違反の区間の幅の実測最大 0.058 に余裕 0.04（KLK-146.md §4.4e）

function gen9(word, opt, extra) {
  return SEEDS9.map(seed => gen.generate(Object.assign({ labels: lab(word), seed, raw: true }, opt, extra || {})));
}
function digest(sets) {
  return crypto.createHash('sha256').update(JSON.stringify(sets)).digest('hex').slice(0, 16);
}
const goldenKey = (f, t, o, w) => `${f}|${t}|${o}|${w}`;
const goldenExtra = (f, t) => Object.assign(f ? { family: f } : {}, t ? { technique: t } : {});
function goldenCases(famArg) {
  const cases = {};
  // famArg を渡したときは「指定なし」の件だけを、family: famArg で作る
  const fams = famArg !== undefined ? [''] : GOLDEN_FAMS;
  for (const f of fams) for (const t of GOLDEN_TECHS) for (const o of Object.keys(GOLDEN_OPTIONS)) for (const w of WORDS) {
    const extra = goldenExtra(f, t);
    if (!f && famArg !== undefined) extra.family = famArg;
    cases[goldenKey(f, t, o, w)] = digest(gen9(w, GOLDEN_OPTIONS[o], extra));
  }
  return cases;
}

// ---- --write-golden（palette を変える前に1回だけ）----------------------------
if (process.argv.includes('--write-golden')) {
  run(() => {
    const v17 = JSON.parse(fs.readFileSync(BASELINE_V17, 'utf8')).generator.fingerprint;
    if (gen.fingerprint !== v17) {
      console.error(`[REFUSED] palette の指紋 ${gen.fingerprint} が v1.7（${v17}）と違うので書かない`);
      process.exit(1);
    }
    if (fs.existsSync(GOLDEN_PATH)) {
      console.error('[REFUSED] ゴールデンが既にあるので上書きしない: ' + path.relative(ROOT, GOLDEN_PATH));
      process.exit(1);
    }
    const cases = goldenCases();
    fs.mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
    fs.writeFileSync(GOLDEN_PATH, JSON.stringify({
      schema: 'klk146-golden', version: 1, fingerprint: gen.fingerprint, cases,
    }, null, 2) + '\n');
    console.log(`[OK] ゴールデンを書いた（${Object.keys(cases).length} 件）: ${path.relative(ROOT, GOLDEN_PATH)}`);
    process.exit(0);
  });
}

const ALL_FAMILIES = gen.families();
if (!ALL_FAMILIES) {
  console.error('[HARNESS ERROR] palette に FAMILIES が無い');
  process.exit(2);
}
const FAMILIES = ALL_FAMILIES.filter(f => f.range && f.range.h);   // 色相を持つ行だけ
const TECHS = gen.techniques();

// ---- 判定の道具 --------------------------------------------------------------
const ROLES = ['main', 'sub', 'accent', 'bg'];
const wrap = h => ((h % 360) + 360) % 360;
const hueDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const chroma = (s, l) => s * (1 - Math.abs(2 * l - 1));
const hueSpan = hr => wrap(hr[1] - hr[0]);
// lo からの色相の位置（0 〜 360）。lo のわずか下（浮動小数の誤差）は 0 付近の負の値として扱う
function relH(H, hr) {
  const t = wrap(H - hr[0]);
  return t > 360 - 1e-6 ? t - 360 : t;
}
const inH = (H, hr) => { const t = relH(H, hr); return t >= -EPS && t <= hueSpan(hr) + EPS; };
function inSL(hsl, range) {
  const [, s, l] = hsl;
  if (l < range.l[0] - EPS || l > range.l[1] + EPS) return false;
  if (range.s && (s < range.s[0] - EPS || s > range.s[1] + EPS)) return false;
  if (range.c !== null && range.c !== undefined && chroma(s, l) > range.c + EPS) return false;
  return true;
}
function isOutNeon(hex) {
  const [L, C] = R.rgbToOklch(R.hexToRgb(hex));
  return C >= 0.20 && L >= 0.65;
}
const isNeon2 = hex => R.isNeon(hex, ruler) || isOutNeon(hex);
const isMetal = opt => (opt.colorfam === 'gold' || opt.colorfam === 'silver') && !opt.baseHex;
function exemptOf(opt, base, fam) {
  const bL = base.hsl.bg[2];
  return {
    main: isMetal(opt),
    sub: false,
    accent: !!opt.accentHex,
    bg: !!opt.bgHex || (bL < DARK_BG && bL < fam.range.l[0]) || !!fam.bgExempt,   // KLK-147: 背景を系統に入れない行
  };
}
// 色相を残す役割の期待値（設計書 §4.5）
function keepOf(opt) {
  return {
    main: !!opt.colorfam && !opt.baseHex && COLORS12.includes(opt.colorfam),
    sub: false,
    accent: !!opt.accentfam && !opt.accentHex,
    bg: false,
  };
}
function wcagLum(hex) {
  return R.hexToRgb(hex).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function crOf(a, b) {
  const x = wcagLum(a), y = wcagLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function dE(a, b) {
  const p = R.rgbToOklab(R.hexToRgb(a)), q = R.rgbToOklab(R.hexToRgb(b));
  return Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
}
const sgn = x => (x > EPS ? 1 : (x < -EPS ? -1 : 0));   // 1e-9 未満の差は同点
const median = a => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// 1案の D2〜D6・D11・D12(a) の検査。st は集計先
function newStat() {
  return { n: 0, D2: [], D3: [], D4a: [], D4b: [], D4c: [], D4d: [], D5: [], D6: [], D11: [], D12a: [], D12e: [], D13: [],
    nFixed: 0, ordFixed: 0, ordAll: 0, nBgEx: 0, bgEx: [], ordEx: [], minDE: Infinity, minGap: Infinity, minCR: Infinity, cr11: 0, collapse: 0, nShift: 0, nScale: 0, dE02: 0, minHue: [], exempt: { main: 0, accent: 0, bg: 0, bgDark: 0 }, kept: { main: 0, accent: 0 } };
}
function inspectPat(fam, opt, p, q, tag, st, noteCheck) {
  const R0 = fam.range, hr = R0.h, ex = exemptOf(opt, q, fam), keep = keepOf(opt);
  st.n++;
  ['main', 'accent', 'bg'].forEach(r => { if (ex[r]) st.exempt[r]++; });
  if (ex.bg && !opt.bgHex) st.exempt.bgDark++;
  ['main', 'accent'].forEach(r => { if (!ex[r] && keep[r]) st.kept[r]++; });
  // D2・D3・D4a・D5a
  ROLES.forEach(r => {
    const raw = p.hsl[r].map(v => v.toFixed(4)).join(',');
    if (ex[r]) {
      if (p[r] !== q[r] || JSON.stringify(p.hsl[r]) !== JSON.stringify(q.hsl[r])) st.D3.push(`${tag}: ${r} ${q[r]}→${p[r]}`);
      return;
    }
    if (!inSL(p.hsl[r], R0) || (!keep[r] && !inH(p.hsl[r][0], hr))) st.D2.push(`${tag}: ${r} ${p[r]} [${raw}]`);
    if (keep[r] ? p.hsl[r][0] !== q.hsl[r][0] : !inH(p.hsl[r][0], hr)) st.D4a.push(`${tag}: ${r} H ${q.hsl[r][0]}→${p.hsl[r][0]}（残す=${keep[r]}）`);
    if (isNeon2(p[r])) st.D5.push(`${tag}: ${r} ${p[r]}`);
  });
  // D4b・D4c: 組の色相の展開（基準は系統なしのメインの色相）
  const set = ['main', 'sub', 'accent'].concat(ex.bg ? [] : ['bg']);
  const ref = q.hsl.main[0];
  const u = {};
  set.forEach(r => { u[r] = ref + (((q.hsl[r][0] - ref + 540) % 360) - 180); });
  const us = set.map(r => u[r]);
  const spread = Math.max(...us) - Math.min(...us), w = hueSpan(hr);
  const moved = set.filter(r => !ex[r] && !keep[r]);
  const fixedR = ['main', 'accent'].filter(r => ex[r] || keep[r]);   // 動かさない役割（tester 差し戻し 1）
  if (fixedR.length) st.nFixed++;
  const shift = spread <= w + EPS;
  // D4d: 動かした役割は、動かさない役割の色相から g 以上離れる
  const g = Math.min(8, w / 6);
  moved.forEach(r => fixedR.forEach(f => {
    const d = hueDiff(p.hsl[r][0], p.hsl[f][0]);
    if (d < st.minGap) st.minGap = d;
    if (d < g - EPS) st.D4d.push(`${tag}: ${r}/${f} 色相の差 ${d.toFixed(3)}° < ${g.toFixed(3)}°`);
  }));
  if (shift) st.nShift++; else st.nScale++;
  for (let a = 0; a < moved.length; a++) for (let z = a + 1; z < moved.length; z++) {
    const ra = moved[a], rz = moved[z];
    const s0 = sgn(u[ra] - u[rz]), s1 = sgn(relH(p.hsl[ra][0], hr) - relH(p.hsl[rz][0], hr));
    if (s0 !== s1) st.D4b.push(`${tag}: ${ra}/${rz} ${s0}→${s1}`);
    if (shift && !fixedR.length) {
      const d0 = u[ra] - u[rz], d1 = p.hsl[ra][0] - p.hsl[rz][0];
      const dd = Math.abs(((d1 - d0) % 360 + 540) % 360 - 180);
      if (dd > 1e-6) st.D4c.push(`${tag}: ${ra}/${rz} 差 ${d0.toFixed(4)}→${d1.toFixed(4)}`);
    }
  }
  // D6（smoke_klk145 C6 と同じ判定）
  const roles3 = ['main', 'sub', 'accent'].filter(r => !ex[r]);
  const errs = [];
  for (let a = 0; a < roles3.length; a++) for (let z = a + 1; z < roles3.length; z++) {
    const ra = roles3[a], rz = roles3[z];
    const s0 = sgn(q.hsl[ra][2] - q.hsl[rz][2]), s1 = sgn(p.hsl[ra][2] - p.hsl[rz][2]);
    if (s0 !== s1) errs.push(`順 ${ra}/${rz} ${s0}→${s1}`);
  }
  const [lo, hi] = R0.l, bL = p.hsl.bg[2];
  const inBand = bL >= lo && bL <= hi && roles3.length;
  const below = q.hsl.bg[2] >= q.hsl.main[2];   // 側は寄せる前の背景と元のメインで決まる
  const collapsed = inBand && (below ? bL - FAM_GAP < lo : bL + FAM_GAP > hi);
  if (inBand) {
    const clo = below ? lo : Math.min(hi, bL + FAM_GAP), chi = below ? Math.max(lo, bL - FAM_GAP) : hi;
    if (collapsed) {
      st.collapse++;
      const edge = below ? lo : hi;
      const errs2 = errs.filter(e => !e.startsWith('順'));
      errs.length = 0; errs.push(...errs2);
      roles3.forEach(r => { if (Math.abs(p.hsl[r][2] - edge) > EPS) errs.push(`端 ${r} ${p.hsl[r][2].toFixed(4)}≠${edge}`); });
    } else {
      roles3.forEach(r => {
        const l = p.hsl[r][2];
        if (below ? l > bL - FAM_GAP + EPS : l < bL + FAM_GAP - EPS) errs.push(`背景との差 ${r} ${l.toFixed(4)}/bg ${bL.toFixed(4)}`);
        if (l < clo - EPS || l > chi + EPS) errs.push(`側 ${r}`);
      });
    }
  }
  // 3色が背景と同じ HEX・同じ明度に潰れない（smoke_klk145 C13 と同じ）
  roles3.forEach(r => {
    if (p[r] === p.bg) errs.push(`${r} ${p[r]} = 背景`);
    else if (!collapsed && inBand && Math.abs(p.hsl[r][2] - bL) < FAM_GAP - EPS)
      errs.push(`${r} ${p[r]}/bg ${p.bg} 明度差 ${Math.abs(p.hsl[r][2] - bL).toFixed(4)}`);
    const c = crOf(p[r], p.bg);
    if (c < st.minCR) st.minCR = c;
    if (c < 1.1) st.cr11++;
  });
  // 明度の順の例外（色差による分離で明度の順が変わることがある。件数を数え、report で上限と比べる。tester 差し戻し 2:
  // 分離を動かした役割どうしにも広げたので、動かさない役割の無い案も数える）
  if (errs.some(e => e.startsWith('順'))) {
    st.ordAll++;
    if (fixedR.length) st.ordFixed++;
    if (st.ordEx.length < 3) st.ordEx.push(`${tag}: ${errs.filter(e => e.startsWith('順')).join(',')}`);
    const rest = errs.filter(e => !e.startsWith('順'));
    errs.length = 0; errs.push(...rest);
  }
  if (errs.length) st.D6.push(`${tag}: ${errs.join(',')}`);
  // D12(e): メイン・サブ・アクセントのどの2色も見分けられる（tester 差し戻し 1・2）。
  //   どちらかが動かさない役割（ex・keepHue。両方とも ex の組は除く）なら ΔE ≥ 0.03、
  //   どちらも系統で動かした役割なら、系統なしで ΔE ≥ 0.02 の組は系統ありでも min(0.03, 系統なしの ΔE) 以上で、同じ HEX にならない
  //   （palette の need と同じ。KLK-146 レビュー L3）。
  //   例外は「背景カラー指定で、背景が系統の明度の範囲の中にあり、3色の側の区間の幅が BG_ROOM 未満」の案だけ（件数を表示）
  const bgNoRoom = !!opt.bgHex && inBand && (below ? bL - FAM_GAP - lo : hi - bL - FAM_GAP) < BG_ROOM;
  const fx = r => ex[r] || keep[r];
  const bad12 = [];
  [['main', 'sub'], ['main', 'accent'], ['sub', 'accent']].forEach(([a, z]) => {
    if (ex[a] && ex[z]) return;
    const d1 = dE(p[a], p[z]), d0 = dE(q[a], q[z]);
    if (fx(a) || fx(z)) {
      if (d1 < st.minDE) st.minDE = d1;
      if (d1 < 0.03 - EPS) bad12.push(`${a}/${z} ${p[a]}/${p[z]} ΔE ${d1.toFixed(4)}`);
    } else if (d0 >= 0.02 && (d1 < Math.min(0.03, d0) - EPS || p[a] === p[z])) {
      bad12.push(`${a}/${z} ${p[a]}/${p[z]} ΔE ${d1.toFixed(4)}（系統なし ${d0.toFixed(4)}）`);
    }
  });
  if (bad12.length) {
    if (bgNoRoom) { st.nBgEx++; if (st.bgEx.length < 2) st.bgEx.push(`${tag}: ${bad12.join(',')}`); }
    else st.D12e.push(`${tag}: ${bad12.join(',')}`);
  }
  // D12(a): 除外でない役割どうしが同じ HEX になるのは、系統なしでもほぼ同じ色（ΔE<0.02）のときだけ
  const free = ROLES.filter(r => !ex[r]);
  for (let a = 0; a < free.length; a++) for (let z = a + 1; z < free.length; z++) {
    const ra = free[a], rz = free[z];
    if (bgNoRoom && ra !== 'bg' && rz !== 'bg') continue;   // 背景カラー指定で余地が無い例外は D12(e) で数える
    if (p[ra] === p[rz] && dE(q[ra], q[rz]) >= 0.02) st.D12a.push(`${tag}: ${ra}/${rz} ${p[ra]}（系統なし ${q[ra]}/${q[rz]}）`);
  }
  // D12(c) の記録
  let mn = Infinity;
  for (let a = 0; a < 4; a++) for (let z = a + 1; z < 4; z++) mn = Math.min(mn, dE(p[ROLES[a]], p[ROLES[z]]));
  if (mn < 0.02) st.dE02++;
  st.minHue.push(Math.min(hueDiff(p.hsl.main[0], p.hsl.sub[0]), hueDiff(p.hsl.main[0], p.hsl.accent[0]), hueDiff(p.hsl.sub[0], p.hsl.accent[0])));
  // D11
  if (noteCheck) {
    if (p.scheme !== q.scheme) st.D11.push(`${tag}: 案名 ${q.scheme}→${p.scheme}`);
    if (p.note !== `${q.note}（色の系統: ${fam.name}）`) st.D11.push(`${tag}: 注記 ${p.note}`);
  }
}
// 1つの入力について、色相を持つ全系統で検査する（系統なしは1回だけ作る）
function inspectInput(opt, tag, stats, extra) {
  const base = gen.generate(Object.assign({ raw: true }, opt));
  FAMILIES.forEach(fam => {
    const pals = gen.generate(Object.assign({ raw: true }, opt, { family: fam.key }));
    pals.forEach((p, i) => inspectPat(fam, opt, p, base[i], `${fam.key}/${tag}/${i + 1}`, stats[fam.key], true));
    if (extra) extra(fam, pals, base);
  });
}
const mkStats = () => { const o = {}; FAMILIES.forEach(f => { o[f.key] = newStat(); }); return o; };
const L5 = '\n       ';
// ordLimit: D6 の明度の順の変化の上限（全案に対する割合・全系統の合計）。tester 差し戻し 2 の orchestrator の判断で、
// 色差による分離を動かした役割どうしにも広げたため、どの入力の組も 3%（系統ごとの割合は表示し、設計書に記録する）
function report(prefix, stats, ordLimit) {
  ordLimit = ordLimit || 0.03;
  const all = FAMILIES.map(f => stats[f.key]);
  const total = all.reduce((s, st) => s + st.n, 0);
  const cnt = FAMILIES.map(f => `${f.key} ${stats[f.key].n}`).join('・');
  const pick = k => all.flatMap(st => st[k]);
  const ex = FAMILIES.map(f => { const e = stats[f.key].exempt, k = stats[f.key].kept; return `${f.key} main ${e.main}/accent ${e.accent}/bg ${e.bg}（暗い背景 ${e.bgDark}）・色相を残す main ${k.main}/accent ${k.accent}`; }).join('・');
  const col = all.reduce((s, st) => s + st.collapse, 0);
  const nS = all.reduce((s, st) => s + st.nShift, 0), nC = all.reduce((s, st) => s + st.nScale, 0);
  const ok = k => total > 0 && pick(k).length === 0;
  check(`${prefix}D2 系統の定義（${total}案: ${cnt}）`, ok('D2'), pick('D2').slice(0, 5).join(L5));
  check(`${prefix}D3 除外の役割は系統なしと一致（${ex}）`, ok('D3'), pick('D3').slice(0, 5).join(L5));
  check(`${prefix}D4a 色相を残す役割は系統なしと一致・ほかは範囲の中（${total}案）`, ok('D4a'), pick('D4a').slice(0, 5).join(L5));
  check(`${prefix}D4b 色相の順の保存（${total}案）`, ok('D4b'), pick('D4b').slice(0, 5).join(L5));
  check(`${prefix}D4c 幅に収まり動かさない役割の無い組は色相の差が残る（平行移動 ${nS}案・比例で縮める ${nC}案）`, ok('D4c'), pick('D4c').slice(0, 5).join(L5));
  const nFx = all.reduce((s, st) => s + st.nFixed, 0), ordF = all.reduce((s, st) => s + st.ordFixed, 0);
  const ordA = all.reduce((s, st) => s + st.ordAll, 0), nBg = all.reduce((s, st) => s + st.nBgEx, 0);
  const perFam = FAMILIES.map(f => { const st = stats[f.key]; return `${f.key} ${st.n ? (100 * st.ordAll / st.n).toFixed(2) : 0}%`; }).join('・');
  const minGap = Math.min(...all.map(st => st.minGap)), minDE = Math.min(...all.map(st => st.minDE));
  check(`${prefix}D4d 動かした役割は動かさない役割の色相から g 以上離れる（動かさない役割のある案 ${nFx}・色相の差の最小 ${isFinite(minGap) ? minGap.toFixed(3) + '°' : '—'}）`,
    total > 0 && pick('D4d').length === 0, pick('D4d').slice(0, 5).join(L5));
  check(`${prefix}D6b 明度の順の変化は全案の ${ordLimit * 100}% 以下（全系統の合計 ${ordA}/${total}＝${total ? (100 * ordA / total).toFixed(2) : 0}%・系統ごと ${perFam}・うち動かさない役割のある案 ${ordF}/${nFx}）`,
    ordA <= total * ordLimit, pick('ordEx').slice(0, 3).join(L5));
  check(`${prefix}D12e 3色のどの2色も見分けられる（ΔE 0.03。違反 ${pick('D12e').length}・動かさない役割との最小 ${isFinite(minDE) ? minDE.toFixed(4) : '—'}・背景カラー指定で余地が無い例外 ${nBg}案）`,
    total > 0 && pick('D12e').length === 0, pick('D12e').slice(0, 5).join(L5));
  if (nBg) console.log(`[INFO] ${prefix}D12e 背景カラー指定で余地が無い例外（${nBg}案）の例` + L5 + pick('bgEx').slice(0, 3).join(L5));
  check(`${prefix}D5a 蛍光なし（物差し・OKLCH C>=0.20 かつ L>=0.65。${total}案）`, ok('D5'), pick('D5').slice(0, 5).join(L5));
  const minCR = Math.min(...all.map(st => st.minCR));
  check(`${prefix}D6 明度の順と背景との間・3色が背景と潰れない（${total}案。区間が潰れて端に集まった案 ${col}。コントラスト比の最小 ${minCR.toFixed(3)}・1.1 未満の役割 ${all.reduce((s, st) => s + st.cr11, 0)} は記録だけ）`,
    ok('D6'), pick('D6').slice(0, 5).join(L5));
  check(`${prefix}D11 案名・注記（${total}案）`, ok('D11'), pick('D11').slice(0, 5).join(L5));
  check(`${prefix}D12a 系統で新たに同じ HEX になる役割の組が無い（${total}案）`, ok('D12a'), pick('D12a').slice(0, 5).join(L5));
}

if (!FAMILIES.length) check('色相を持つ系統の行がある（range.h）', false, 'FAMILIES に range.h を持つ行が無い');

// ---- D1 v1.7 と一致 ----------------------------------------------------------
run(() => {
  const got = goldenCases(), gotEmpty = goldenCases('');
  if (!fs.existsSync(GOLDEN_PATH)) {
    check('D1 未指定・既存4系統の出力が v1.7 のゴールデンと一致', false, 'ゴールデンが無い: ' + path.relative(ROOT, GOLDEN_PATH));
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
  const keys = Object.keys(got);
  const diff = keys.filter(k => golden.cases[k] !== got[k]);
  const keysE = Object.keys(gotEmpty);
  const diffE = keysE.filter(k => golden.cases[k] !== gotEmpty[k]);
  const nEmpty = keysE.length;
  const extra = Object.keys(golden.cases).filter(k => !(k in got));
  check(`D1 未指定・既存4系統の出力が v1.7 のゴールデンと一致（${keys.length - diff.length}/${keys.length}件・指定なしを family: '' で ${nEmpty - diffE.length}/${nEmpty}件）`,
    keys.length === GOLDEN_COUNT && Object.keys(golden.cases).length === GOLDEN_COUNT && nEmpty === GOLDEN_COUNT / GOLDEN_FAMS.length && diff.length === 0 && diffE.length === 0 && extra.length === 0,
    diff.slice(0, 3).concat(diffE.slice(0, 3), extra.slice(0, 3)).join(' '));
});

// ---- D2〜D6・D11・D12 共通の入力 ---------------------------------------------
run(() => {
  if (!FAMILIES.length) return;
  const stats = mkStats();
  const dup = {}, dupFree = {}, nSets = {};
  FAMILIES.forEach(f => { dup[f.key] = []; dupFree[f.key] = []; nSets[f.key] = 0; });
  let nFixed = 0;
  const badFixed = [];
  for (const o of Object.keys(OPTS23)) for (const w of WORDS) for (const seed of SEEDS9) {
    const opt = Object.assign({ labels: lab(w), seed }, OPTS23[o]);
    const noEx = !isMetal(opt) && !opt.accentHex;
    inspectInput(opt, `${o}/${w}/s${seed}`, stats, (fam, pals) => {
      nSets[fam.key]++;
      const ks = new Set(pals.map(p => [p.main, p.sub, p.accent, p.bg].join()));
      if (ks.size !== pals.length) { dup[fam.key].push(`${o}/${w}/s${seed}`); if (noEx) dupFree[fam.key].push(`${o}/${w}/s${seed}`); }
      if (o === 'fixed') pals.forEach((p, i) => { nFixed++; if (p.accent !== '#e8590c') badFixed.push(`${fam.key}/${w}/s${seed}/${i + 1}: ${p.accent}`); });
    });
  }
  report('', stats);
  check(`D9b 固定が勝つ（${nFixed}案のアクセントが #e8590c）`, nFixed > 0 && badFixed.length === 0, badFixed.slice(0, 5).join(' '));
  // D12(b)
  const bad = [];
  const rows = FAMILIES.map(f => {
    const n = nSets[f.key], d = dup[f.key].length, df = dupFree[f.key].length;
    if (d > n * 0.01 || df > n * 0.0005) bad.push(f.key);
    return `${f.key} ${d}/${n}（除外の役割なし ${df}）`;
  });
  const ex = FAMILIES.filter(f => dup[f.key].length).map(f => `${f.key}: ${dup[f.key].slice(0, 3).join(' ')}`);
  check(`D12b 3案が同じ配色になる組が上限以下（各行 1.0%・除外の役割が無い入力 0.05%。${rows.join('・')}）`,
    bad.length === 0 && FAMILIES.every(f => nSets[f.key] > 0), '超えた行: ' + bad.join(' ') + L5 + ex.join(L5));
  if (ex.length) console.log('[INFO] D12b 3案が同じ配色になった組の例' + L5 + ex.join(L5));
  // D12(c)（表示だけ）
  console.log('[INFO] D12c 4色の最小 ΔE<0.02 の案の割合・3色の最小の色相差の中央値（合否に使わない）' + L5 +
    FAMILIES.map(f => { const st = stats[f.key]; return `${f.key}: ΔE<0.02 ${(100 * st.dE02 / st.n).toFixed(1)}%・色相差の中央値 ${median(st.minHue).toFixed(1)}°`; }).join(L5));
});

// ---- D7 総当たり -------------------------------------------------------------
const hex = (h, s, l) => R.hslToHex(((h % 360) + 360) % 360, s, l);
run(() => {
  if (!FAMILIES.length) return;
  const kw = gen.keywords();
  const lightWords = Object.values(kw).flatMap(cat => Object.keys(cat).filter(w => cat[w].lightBgs));
  if (lightWords.length !== 11) check('D7 明るい案を混ぜる語が11語', false, `${lightWords.length}語`);
  const sets = {
    'a 明るい案を混ぜる語×メイン3種': () => {
      const out = [];
      for (const w of lightWords) for (let seed = 1; seed <= 32; seed++) for (const colorfam of [undefined, 'gold', 'silver'])
        out.push(colorfam ? { labels: [w], seed, colorfam } : { labels: [w], seed });
      return out;
    },
    'b スライダーの端×表示3種': () => {
      const out = [];
      for (const light of [-100, 100]) for (const vivid of [-100, 100]) for (const muted of [0, 100]) for (const contrast of [-100, 100])
        for (const disp of ['auto', 'dark', 'light']) for (const w of WORDS)
          out.push({ labels: lab(w), disp, sliders: { light, vivid, muted, contrast } });
      return out;
    },
    'c 基準カラー': () => {
      const out = [];
      for (let h = 0; h <= 330; h += 30) for (const s of [0.1, 0.5, 0.9]) for (let i = 1; i <= 19; i++)
        for (const contrast of [-100, 0, 100]) for (const disp of ['auto', 'dark', 'light']) for (let seed = 1; seed <= 3; seed++)
          out.push({ labels: [], seed, disp, baseHex: hex(h, s, i * 0.05), sliders: { contrast } });
      return out;
    },
    'd 金属6種×表示3種': () => {
      const out = [];
      const M6 = [['gold', 'yellow'], ['gold', 'pink'], ['gold', 'green'], ['silver', 'cool'], ['silver', 'warm'], ['silver', 'gunmetal']];
      for (const [colorfam, mv] of M6) for (const disp of ['auto', 'dark', 'light']) for (const w of WORDS) for (let seed = 1; seed <= 3; seed++)
        out.push({ labels: lab(w), seed, disp, colorfam, mv });
      return out;
    },
    'e 背景カラー指定': () => {
      const out = [];
      for (let i = 0; i <= 20; i++) for (const h of [0, 120, 240]) for (const w of [NO_WORD, 'かわいい', '高級', 'ナチュラル'])
        for (const colorfam of [undefined, 'gold', 'silver']) for (let seed = 1; seed <= 3; seed++) {
          const o = { labels: lab(w), seed, bgHex: hex(h, 0.3, i / 20) };
          if (colorfam) o.colorfam = colorfam;
          out.push(o);
        }
      return out;
    },
  };
  for (const name of Object.keys(sets)) {
    const stats = mkStats();
    sets[name]().forEach((opt, k) => inspectInput(opt, `D7${name[0]}#${k}`, stats));
    report(`D7${name}: `, stats);
  }
});

// ---- D5b 範囲の箱の中に蛍光が無い --------------------------------------------
function boxScan(f, sCapExtra) {
  const r = f.range;
  const l0 = Math.round(r.l[0] * 1000), l1 = Math.round(r.l[1] * 1000);
  const w = hueSpan(r.h);
  let n = 0, ne = 0, oc = 0, maxC = 0;
  const samples = [];
  for (let li = l0; li <= l1; li += 5) {
    const l = li / 1000;
    let sLo, sHi;
    if (r.s) { sLo = r.s[0]; sHi = r.s[1] + sCapExtra; } else { sLo = 0; sHi = 1; }
    if (r.c !== null) { const k = 1 - Math.abs(2 * l - 1); sHi = Math.min(sHi, k > 0 ? r.c / k : 1); }
    const ss = [];
    for (let si = Math.round(sLo * 100); si / 100 <= sHi + 1e-12; si++) ss.push(si / 100);
    if (!ss.length || Math.abs(ss[ss.length - 1] - sHi) > 1e-12) ss.push(sHi);   // 上限そのものも調べる
    const hs = [];
    for (let k = 0; k / 2 <= w + 1e-12; k++) hs.push(wrap(r.h[0] + k / 2));
    if (Math.abs((hs.length - 1) / 2 - w) > 1e-12) hs.push(wrap(r.h[1]));         // 上端そのものも調べる
    for (const h of hs) for (const s of ss) {
      const hx = R.hslToHex(h, s, l);
      n++;
      const [L, C] = R.rgbToOklch(R.hexToRgb(hx));
      if (C > maxC) maxC = C;
      const a = R.isNeon(hx, ruler), b = C >= 0.20 && L >= 0.65;
      if (a) ne++;
      if (b) oc++;
      if ((a || b) && samples.length < 5) samples.push(`${f.key} ${hx} [${h},${s},${l}]`);
    }
  }
  return { n, ne, oc, maxC, samples };
}
run(() => {
  if (!FAMILIES.length) return;
  const rows = [];
  let bad = 0;
  const samples = [];
  FAMILIES.forEach(f => {
    const b = boxScan(f, 0);
    bad += b.ne + b.oc;
    samples.push(...b.samples);
    rows.push(`${f.key} ${b.n}点 物差し ${b.ne}・OKLCH ${b.oc}・最大C ${b.maxC.toFixed(3)}`);
  });
  check(`D5b 範囲の箱の中に蛍光が無い（${rows.join(' / ')}）`, bad === 0, samples.slice(0, 5).join(' '));
  const ss = FAMILIES.find(f => f.key === 'sunset');
  if (ss) {
    const b = boxScan(ss, 0.02);
    console.log(`[INFO] D5b 余裕の確認: サンセットの彩度の上限＋0.02（${(ss.range.s[1] + 0.02).toFixed(2)}）の箱 ${b.n}点で 物差し ${b.ne}・OKLCH ${b.oc}・最大C ${b.maxC.toFixed(3)}（合否に使わない）`);
  }
});

// ---- D8 技法と両方 -----------------------------------------------------------
run(() => {
  if (!FAMILIES.length) return;
  const OPT12 = {
    auto: {}, dark: { disp: 'dark' }, light: { disp: 'light' }, red: { colorfam: 'red' }, mono: { colorfam: 'mono' },
    cPlus: { sliders: { contrast: 100 } }, cMinus: { sliders: { contrast: -100 } }, vivid: { sliders: { vivid: 100 } },
    lightS: { sliders: { light: 100 } }, muted: { sliders: { muted: 100 } }, base: { baseHex: '#2f3a8c' }, bgLight: { bgHex: '#f4f1ea' },
  };
  const stats = mkStats();
  const hueBad = [];
  let hueN = 0;
  const keep = {};   // 技法×系統 → [明暗・彩度の条件が残った案, 案の数]（表示だけ）
  const single = t => ['sub', 'accent'].every(r => t.rule.hue[r][1] <= 8);
  const tdup = {}, tn = {};   // D12(d): 技法×系統 → 3案のうち2案以上が同じ配色になった入力の数
  for (const t of TECHS) for (const o of Object.keys(OPT12)) for (const w of WORDS) for (const seed of SEEDS9) {
    const opt = Object.assign({ labels: lab(w), seed, technique: t.key }, OPT12[o]);
    const mainFree = !isMetal(opt) && !keepOf(opt).main;
    inspectInput(opt, `${t.key}/${o}/${w}/s${seed}`, stats, (fam, pals, base) => {
      const k = `${t.key}|${fam.key}`;
      keep[k] = keep[k] || [0, 0];
      tn[k] = (tn[k] || 0) + 1;
      if (new Set(pals.map(p => [p.main, p.sub, p.accent, p.bg].join())).size !== pals.length) tdup[k] = (tdup[k] || 0) + 1;
      pals.forEach((p, i) => {
        const q = base[i], h = p.hsl, m = h.main;
        const hueOk = x => ['sub', 'accent'].every(r => { const d = hueDiff(x[r][0], x.main[0]); return d >= t.rule.hue[r][0] - EPS && d <= t.rule.hue[r][1] + EPS; }) &&
          hueDiff(x.sub[0], x.accent[0]) >= t.rule.hueGap - EPS;
        if (single(t) && mainFree && hueOk(q.hsl)) {
          hueN++;
          if (!hueOk(h)) hueBad.push(`${t.key}/${fam.key}/${o}/${w}/s${seed}/${i + 1}`);
        }
        const lightOk = ['sub', 'accent'].every(r => { const d = Math.abs(h[r][2] - m[2]); return d >= t.rule.light[r][0] - EPS && d <= t.rule.light[r][1] + EPS; });
        const satOk = !t.rule.sat || ['sub', 'accent'].every(r => Math.abs(h[r][1] - m[1]) <= t.rule.sat[r] + EPS);
        keep[k][1]++;
        if (lightOk && satOk) keep[k][0]++;
      });
    });
  }
  report('D8 技法と両方: ', stats);
  const overT = [];
  const tLines = TECHS.map(t => `${t.key}: ` + FAMILIES.map(f => {
    const k = `${t.key}|${f.key}`, d = tdup[k] || 0;
    if (d > tn[k] * 0.03) overT.push(`${k} ${d}/${tn[k]}`);
    return `${f.key} ${d}`;
  }).join(' '));
  check(`D12d 技法と両方で3案のうち2案以上が同じ配色になる入力が技法×系統ごとに 3% 以下（各 ${tn[`${TECHS[0].key}|${FAMILIES[0].key}`]} 入力）`,
    overT.length === 0, '超えた組: ' + overT.join(' '));
  console.log('[INFO] D12d 技法×系統ごとの、3案のうち2案以上が同じ配色になった入力の数' + L5 + tLines.join(L5));
  check(`D8 単色相の技法（${TECHS.filter(single).map(t => t.key).join('・')}）の色相の条件が系統ありでも成り立つ（${hueN - hueBad.length}/${hueN}案）`,
    hueN > 0 && hueBad.length === 0, hueBad.slice(0, 5).join(' '));
  const lines = TECHS.map(t => `${t.key}: ` + FAMILIES.map(f => { const v = keep[`${t.key}|${f.key}`]; return `${f.key} ${Math.round(100 * v[0] / v[1])}%`; }).join(' '));
  console.log('[INFO] D8 技法の明暗・彩度の条件（rule.light・rule.sat）が残る割合（合否に使わない）' + L5 + lines.join(L5));
});

// ---- D9 アクセントの傾向 -----------------------------------------------------
run(() => {
  if (!FAMILIES.length) return;
  const bad = [];
  let n = 0;
  for (const fam of FAMILIES) for (const key of FAMS14) for (const w of WORDS) for (const seed of SEEDS9) {
    const opt = { labels: lab(w), seed, accentfam: key };
    const base = gen.generate(Object.assign({ raw: true }, opt));
    gen.generate(Object.assign({ raw: true, family: fam.key }, opt)).forEach((p, i) => {
      n++;
      const a = p.hsl.accent, qa = base[i].hsl.accent;
      if (a[0] !== qa[0]) bad.push(`${fam.key}/${key}/${w}/s${seed}/${i + 1}: H ${qa[0]}→${a[0]}`);
      if (!inSL(a, fam.range)) bad.push(`${fam.key}/${key}/${w}/s${seed}/${i + 1}: ${p.accent}`);
    });
  }
  check(`D9a アクセントの傾向は色相を残し、明るさ・彩度は系統（${n}案）`, n === FAMILIES.length * 14 * WORDS.length * 9 * 3 && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- D10 メインカラーの傾向（依頼者 Q1） --------------------------------------
run(() => {
  if (!FAMILIES.length) return;
  const bad = [], badMC = [];
  let n = 0, nMC = 0;
  const SEEDS3 = SEEDS9.slice(0, 3);
  for (const fam of FAMILIES) for (const key of COLORS12.concat(['mono', 'colorful'])) for (const w of WORDS) for (const seed of SEEDS3) {
    const opt = { labels: lab(w), seed, colorfam: key };
    const base = gen.generate(Object.assign({ raw: true }, opt));
    gen.generate(Object.assign({ raw: true, family: fam.key }, opt)).forEach((p, i) => {
      const q = base[i], ex = exemptOf(opt, q, fam), tag = `${fam.key}/${key}/${w}/s${seed}/${i + 1}`;
      const hueIn = ['main', 'sub', 'accent', 'bg'].filter(r => !ex[r] && !(r === 'main' && COLORS12.includes(key)));
      if (COLORS12.includes(key)) {
        n++;
        if (p.hsl.main[0] !== q.hsl.main[0]) bad.push(`${tag}: main H ${q.hsl.main[0]}→${p.hsl.main[0]}`);
        if (!inSL(p.hsl.main, fam.range)) bad.push(`${tag}: main ${p.main}`);
        hueIn.forEach(r => { if (!inH(p.hsl[r][0], fam.range.h)) bad.push(`${tag}: ${r} H ${p.hsl[r][0]}`); });
      } else {
        nMC++;
        hueIn.forEach(r => { if (!inH(p.hsl[r][0], fam.range.h) || !inSL(p.hsl[r], fam.range)) badMC.push(`${tag}: ${r} ${p[r]}`); });
      }
    });
  }
  check(`D10 メインカラーの傾向（色12種）はメインの色相を残し S・L は系統、ほかは系統の色相（${n}案）`,
    n === FAMILIES.length * 12 * WORDS.length * 3 * 3 && bad.length === 0, bad.slice(0, 5).join(' '));
  check(`D10 モノトーン・カラフルは4色とも系統の色相（${nMC}案）`, nMC > 0 && badMC.length === 0, badMC.slice(0, 5).join(' '));
});

// ---- D5c 色相を残す役割: 全色相の箱に彩度を下げる規則を当てる（tester 差し戻し 1）--------
// palette の neonish（KLK-144）の写し: HSV と OKLCH の2本の線の、どちらも少し手前から蛍光とみなす
function neonish(hex) {
  const v = R.hexToRgb(hex);
  const mx = Math.max(...v), mn = Math.min(...v), d = mx - mn;
  let h = 0;
  if (d) { h = mx === v[0] ? 60 * (((v[1] - v[2]) / d) % 6) : mx === v[1] ? 60 * ((v[2] - v[0]) / d + 2) : 60 * ((v[0] - v[1]) / d + 4); if (h < 0) h += 360; }
  if ((mx ? d / mx : 0) >= 0.58 && mx >= 0.88 && ((h >= 48 && h <= 202) || (h >= 278 && h <= 347))) return true;
  const [L, C] = R.rgbToOklch(v);
  return L >= 0.64 && C >= 0.19;
}
run(() => {
  if (!FAMILIES.length) return;
  const rows = [], samples = [];
  let bad = 0;
  FAMILIES.forEach(f => {
    const r = f.range;
    let n = 0, raw = 0, lowered = 0, minS = Infinity, out = 0;
    for (let li = Math.round(r.l[0] * 1000); li <= Math.round(r.l[1] * 1000); li += 5) {
      const l = li / 1000;
      for (let si = Math.round(r.s[0] * 100); si <= Math.round(r.s[1] * 100); si++) for (let hi2 = 0; hi2 < 720; hi2++) {
        const h = hi2 / 2;
        let s = si / 100;
        n++;
        if (isNeon2(R.hslToHex(h, s, l))) raw++;
        if (neonish(R.hslToHex(h, s, l))) { lowered++; while (neonish(R.hslToHex(h, s, l)) && s > r.s[0] + 1e-9) s = Math.max(r.s[0], Math.round((s - 0.01) * 100) / 100); if (s < minS) minS = s; }
        const hx = R.hslToHex(h, s, l);
        if (isNeon2(hx) || neonish(hx)) { out++; if (samples.length < 5) samples.push(`${f.key} ${hx} [${h},${s},${l}]`); }
      }
    }
    bad += out;
    rows.push(`${f.key} ${n}点 規則の後 ${out}（規則なしで線に掛かる ${raw}・彩度を下げた ${lowered}${lowered ? '・最小 ' + minS.toFixed(2) : ''}）`);
  });
  check(`D5c 色相を残す役割は全色相で、彩度を下げる規則の後に蛍光（2本の線・余裕つき）に掛からない（${rows.join(' / ')}）`, bad === 0, samples.join(' '));
});

// ---- D5d・D12e 傾向・固定・背景指定を組み合わせた入力と再現例（tester 差し戻し 1）-----
run(() => {
  if (!FAMILIES.length) return;
  // 再現例 F1: メインの傾向 green・サンセット・暖寒 −100・鮮やかさ −50・明るさ −70・語なし・初期シード
  const bad = [];
  const f1 = { labels: [], colorfam: 'green', sliders: { warm: -100, vivid: -50, light: -70 } };
  const f1p = gen.generate(Object.assign({ raw: true, family: 'sunset' }, f1));
  f1p.forEach((p, i) => { if (isNeon2(p.main)) bad.push(`F1 案${i + 1} メイン ${p.main}`); });
  check(`D5d 再現例 F1（傾向グリーン＋サンセット＋暖寒 −100 等）の3案のメインが蛍光でない（${f1p.map(p => p.main).join('・')}）`, bad.length === 0, bad.join(' '));
  // 再現例 F2: アクセントの傾向 gold・背景 #451b85・サンド・語なし（シード 3203 の2案目／画面のシード 178351 の1案目）
  const bad2 = [];
  const f2 = [[3203, 1], [178351, 0]].map(([seed, i]) => {
    const p = gen.generate({ labels: [], seed, accentfam: 'gold', bgHex: '#451b85', family: 'sand', raw: true })[i];
    const d = dE(p.main, p.accent);
    if (p.main === p.accent || d < 0.03 - EPS) bad2.push(`シード ${seed} 案${i + 1}: ${p.main}/${p.accent} ΔE ${d.toFixed(4)}`);
    return `シード ${seed} 案${i + 1} ${p.main}/${p.accent} ΔE ${d.toFixed(4)}`;
  });
  check(`D4d・D12e 再現例 F2（アクセントの傾向ゴールド＋背景 #451b85＋サンド）でメインとアクセントが見分けられる（${f2.join('・')}）`, bad2.length === 0, bad2.join(' '));
  // 再現例（tester 差し戻し 2）: G1 背景 #e99ae3・アクセントの傾向 gold・アース・やわらか・シード 746051 の1案目のメインとアクセント／
  // G2 背景 #acf56e・アクセントの傾向 orange・サンド・親しみ・シード 34947 の1案目のメインとサブ／
  // ミント・水色のメイン＋固定のアクセント #61b1b7＋アース（語なし・初期シード）の3案のメインとアクセント
  const bad3 = [], got3 = [];
  const g1 = gen.generate({ labels: ['やわらか'], seed: 746051, accentfam: 'gold', bgHex: '#e99ae3', family: 'earth', raw: true })[0];
  got3.push(`G1 ${g1.main}/${g1.accent} ΔE ${dE(g1.main, g1.accent).toFixed(4)}`);
  if (dE(g1.main, g1.accent) < 0.03 - EPS) bad3.push(got3[0]);
  const g2 = gen.generate({ labels: ['親しみ'], seed: 34947, accentfam: 'orange', bgHex: '#acf56e', family: 'sand', raw: true })[0];
  // G2 は背景（明度 0.70）がサンドの明度の範囲の中にあり、3色の側の区間がほぼ 0 の「背景カラー指定で余地が無い」例外に当たる。
  // 同じ HEX にならず、ΔE 0.02 以上（もともと 0.02 以上離れていた組が潰れない）ことを見る
  got3.push(`G2 ${g2.main}/${g2.sub} ΔE ${dE(g2.main, g2.sub).toFixed(4)}（背景指定で余地が無い例外）`);
  if (g2.main === g2.sub || dE(g2.main, g2.sub) < 0.02) bad3.push(got3[1]);
  gen.generate({ labels: [], colorfam: 'teal', accentHex: '#61b1b7', family: 'earth', raw: true }).forEach((p, i) => {
    const d = dE(p.main, p.accent);
    got3.push(`ミント案${i + 1} ${p.main}/${p.accent} ΔE ${d.toFixed(4)}`);
    if (d < 0.03 - EPS) bad3.push(got3[got3.length - 1]);
  });
  check(`D12e 再現例（tester 差し戻し 2）: ${got3.join('・')}`, bad3.length === 0, bad3.join(' '));
  // 組み合わせの入力（D2〜D6・D4d・D12e を見る）
  const sets = {
    'メインの傾向×アクセントの傾向×語44': () => {
      const out = [];
      for (const c of COLORS12) for (const a of FAMS14) for (const w of WORDS) out.push({ labels: lab(w), colorfam: c, accentfam: a });
      return out;
    },
    'メインの傾向×スライダー': () => {
      const out = [];
      for (const c of COLORS12) for (const warm of [-100, 0, 100]) for (const vivid of [-100, -50, 0, 50, 100])
        for (const light of [-100, -70, -30, 0, 30, 70, 100]) out.push({ labels: [], colorfam: c, sliders: { warm, vivid, light } });
      return out;
    },
    'アクセントの傾向×背景指定×シード1〜12': () => {
      const out = [];
      for (const a of FAMS14) for (let h = 0; h < 360; h += 30) for (const l of [0.15, 0.35, 0.55, 0.75]) for (let seed = 1; seed <= 12; seed++)
        out.push({ labels: [], seed, accentfam: a, bgHex: hex(h, 0.5, l) });
      return out;
    },
    'メインの傾向×アクセントの傾向×シード1〜3': () => {
      const out = [];
      for (const c of COLORS12) for (const a of FAMS14) for (let seed = 1; seed <= 3; seed++) out.push({ labels: [], seed, colorfam: c, accentfam: a });
      return out;
    },
    '金属6種×アクセントの傾向×シード1〜3': () => {
      const out = [];
      const M6 = [['gold', 'yellow'], ['gold', 'pink'], ['gold', 'green'], ['silver', 'cool'], ['silver', 'warm'], ['silver', 'gunmetal']];
      for (const [colorfam, mv] of M6) for (const a of FAMS14) for (let seed = 1; seed <= 3; seed++) out.push({ labels: [], seed, colorfam, mv, accentfam: a });
      return out;
    },
  };
  // ランダムな背景カラー指定（tester 差し戻し 2）: 乱数の種を固定した 4,000 入力。背景 HEX・語・シードを乱数で選び、
  // アクセントの傾向／メインの傾向／固定のアクセント／メインとアクセントの傾向 を順に組み合わせる
  sets['ランダムな背景カラー指定 4,000 入力'] = () => {
    let r0 = 20261202;
    const rnd = () => { r0 = (r0 * 1103515245 + 12345) % 2147483648; return r0 / 2147483648; };
    const KW = WORDS.slice(1), hx6 = () => '#' + Math.floor(rnd() * 16777216).toString(16).padStart(6, '0');
    const out = [];
    for (let k = 0; k < 4000; k++) {
      const o = { labels: rnd() < 0.3 ? [] : [KW[Math.floor(rnd() * KW.length)]], seed: 1 + Math.floor(rnd() * 100000), bgHex: hx6() };
      const m = k % 4;
      if (m === 0 || m === 3) o.accentfam = FAMS14[Math.floor(rnd() * 14)];
      if (m === 1 || m === 3) o.colorfam = COLORS12[Math.floor(rnd() * 12)];
      if (m === 2) o.accentHex = hx6();
      out.push(o);
    }
    return out;
  };
  // 傾向・背景指定を組み合わせた入力では、D6 の明度の順の変化の上限を 3% とする（orchestrator の判断。実測 2.0〜2.8%）
  for (const name of Object.keys(sets)) {
    const stats = mkStats();
    sets[name]().forEach((opt, k) => inspectInput(opt, `${name}#${k}`, stats));
    report(`D5d・D12e ${name}: `, stats, 0.03);
  }
});

// ---- D13 回帰 ----------------------------------------------------------------
run(() => {
  if (!FAMILIES.length) return;
  const bad = [];
  FAMILIES.forEach(fam => {
    gen.generate({ labels: [], raw: true, family: fam.key }).forEach((p, i) => {
      const h = p.hsl;
      [['main', 'sub'], ['main', 'accent'], ['sub', 'accent']].forEach(([a, z]) => {
        if (hueDiff(h[a][0], h[z][0]) < 1e-6) bad.push(`${fam.key}/${i + 1}: ${a}/${z} H ${h[a][0].toFixed(3)}`);
      });
    });
  });
  check('D13a 語なし・初期シードで、3案それぞれの3色の色相が互いに違う', FAMILIES.length > 0 && bad.length === 0, bad.slice(0, 5).join(' '));
  const stats = mkStats();
  for (const w of WORDS) for (let seed = 1; seed <= 20; seed++) inspectInput({ labels: lab(w), seed }, `${w}/s${seed}`, stats);
  report('D13b 回帰 語×シード1〜20: ', stats);
});

console.log('='.repeat(72));
console.log('KLK-146 色相を持つ色の系統（アース・サンド・エクリュ・ヌード・サンセット）動的検査（D1-D13）');
console.log('='.repeat(72));
for (const r of results) console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.ok || !r.detail ? '' : L5 + r.detail}`);
const fails = results.filter(r => !r.ok).length;
console.log('-'.repeat(72));
console.log(`${results.length - fails}/${results.length} PASS`);
process.exit(fails ? 1 : 0);
