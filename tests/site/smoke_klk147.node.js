#!/usr/bin/env node
/*
 * KLK-147 色の系統「アシッド」（背景を系統に入れない行 bgExempt）— 動的検査（Node 標準のみ・判定データは使わない）
 *
 *   対象は gen.families() のうち bgExempt が真の行（アシッド）。アシッドの定義・色相・蛍光・衝突・色差（D2〜D13）は
 *   smoke_klk146（range.h を持つ行が対象）が見るので、ここではゴールデン・背景・蛍光の余裕・注記の材料を見る。
 *   共通の入力（OPTS23）・GOLDEN_OPTIONS（22種）は smoke_klk146 と同じ。
 *   E1 v1.8 と一致: 系統10種（指定なし＋既存9行）× 技法8種 × オプション22 × 語44 の 77,440 件が、
 *       v1.8 で書いたゴールデン（raw: true。シード（初期・1〜8）の9回分）と一致
 *       （指定なしは family なし・family: '' の両方。ゴールデンが無ければ FAIL）
 *   E2 表: key の並びが既存9行＋acid。acid の range・textNote・bgExempt が設計書 §4.2 の値。既存9行は bgExempt を持たない
 *   E3 背景は系統なしのまま: OPTS23 × 語44 × シード9、7技法 × 語44 × シード9 × オプション12、
 *       ランダムな背景 HEX 2,000 入力（乱数の種を固定）で、全案の背景が系統なしと HEX・生の HSL とも一致
 *   E4 蛍光の余裕: (a) 箱（色相 0.5°・彩度 0.01・明度 0.005 刻み）が2本の線にも余裕つきの線（palette の neonish の写し）にも掛からない
 *       (b) 彩度の上限＋0.02・明度の上限＋0.01 の箱でも 0
 *       (c) 全色相 × 彩度・明度の箱で、彩度を下限まで下げる規則（KLK-146 §4.4b）を当てた後に 0
 *   E5 見え方の記録（合否に使わない）: 共通の入力でメインの OKLCH 明度・C、明るい背景・暗い背景ごとのメイン対背景のコントラスト比
 *   E6 注記の材料: 語なし・初期シードの3案に明るい背景（明度 0.40 以上）の案がある。表示モード「ダーク」では無い
 *
 * 実行: node tests/site/smoke_klk147.node.js                 （検査）
 *       node tests/site/smoke_klk147.node.js --write-golden  （palette が v1.8 の指紋のときだけ、ゴールデンを新規に書く）
 * 終了コード: 0=全PASS（または書き出し成功）/ 1=FAILあり（または書き出し拒否）/ 2=ハーネス異常
 * 設計: docs/designs/KLK-147.md §4.8.1・§4.8.2
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./klk138_ruler.js');
const Gen = require('./klk138_generator.js');

const ROOT = path.join(__dirname, '..', '..');
const GOLDEN_PATH = path.join(ROOT, 'tests', 'fixtures', 'klk147', 'golden-v1.8.json');
const BASELINE_V18 = path.join(ROOT, 'tests', 'fixtures', 'klk138', 'baseline-v1.8.json');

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
// smoke_klk146 と同じ OPTIONS18・GOLDEN_OPTIONS（22種）・OPTS23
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
// 指定なし＋v1.8 の既存9系統
const GOLDEN_FAMS = ['', 'pastel', 'sherbet', 'nuance', 'neutral', 'earth', 'sand', 'ecru', 'nude', 'sunset'];
// 指定なし＋TECHNIQUES の7行（v1.8 の並び）
const GOLDEN_TECHS = ['', 'camaieu', 'tone-on-tone', 'tone-in-tone', 'dyad', 'tricolore', 'bicolor', 'ombre'];
const GOLDEN_COUNT = GOLDEN_FAMS.length * GOLDEN_TECHS.length * 22 * 44;   // 77,440
const OPTS23 = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' }, silver: { colorfam: 'silver' },
  goldPink: { colorfam: 'gold', mv: 'pink' }, silverWarm: { colorfam: 'silver', mv: 'warm' },
});
const FAMS14 = ['red', 'pink', 'orange', 'yellow', 'ygreen', 'green', 'teal', 'blue', 'navy', 'purple', 'brown', 'beige', 'gold', 'silver'];
const COLORS12 = FAMS14.slice(0, 12);
const ACID_RANGE = { h: [65, 82], s: [0.45, 0.60], l: [0.44, 0.58], c: null };   // 設計書 §4.2
const L5 = '\n       ';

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
    const v18 = JSON.parse(fs.readFileSync(BASELINE_V18, 'utf8')).generator.fingerprint;
    if (gen.fingerprint !== v18) {
      console.error(`[REFUSED] palette の指紋 ${gen.fingerprint} が v1.8（${v18}）と違うので書かない`);
      process.exit(1);
    }
    if (fs.existsSync(GOLDEN_PATH)) {
      console.error('[REFUSED] ゴールデンが既にあるので上書きしない: ' + path.relative(ROOT, GOLDEN_PATH));
      process.exit(1);
    }
    const cases = goldenCases();
    fs.mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
    fs.writeFileSync(GOLDEN_PATH, JSON.stringify({
      schema: 'klk147-golden', version: 1, fingerprint: gen.fingerprint, cases,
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
const TARGETS = ALL_FAMILIES.filter(f => f.bgExempt === true);   // 背景を系統に入れない行
const TECHS = gen.techniques();

// ---- 判定の道具 --------------------------------------------------------------
function isOutNeon(hex) {
  const [L, C] = R.rgbToOklch(R.hexToRgb(hex));
  return C >= 0.20 && L >= 0.65;
}
const isNeon2 = hex => R.isNeon(hex, ruler) || isOutNeon(hex);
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
function wcagLum(hex) {
  return R.hexToRgb(hex).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function crOf(a, b) {
  const x = wcagLum(a), y = wcagLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const median = a => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const hex = (h, s, l) => R.hslToHex(((h % 360) + 360) % 360, s, l);

// ---- E1 v1.8 と一致 ----------------------------------------------------------
run(() => {
  if (!fs.existsSync(GOLDEN_PATH)) {
    check('E1 未指定・既存9系統の出力が v1.8 のゴールデンと一致', false, 'ゴールデンが無い: ' + path.relative(ROOT, GOLDEN_PATH));
    return;
  }
  const got = goldenCases(), gotEmpty = goldenCases('');
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
  const keys = Object.keys(got);
  const diff = keys.filter(k => golden.cases[k] !== got[k]);
  const keysE = Object.keys(gotEmpty);
  const diffE = keysE.filter(k => golden.cases[k] !== gotEmpty[k]);
  const nEmpty = keysE.length;
  const extra = Object.keys(golden.cases).filter(k => !(k in got));
  check(`E1 未指定・既存9系統の出力が v1.8 のゴールデンと一致（${keys.length - diff.length}/${keys.length}件・指定なしを family: '' で ${nEmpty - diffE.length}/${nEmpty}件）`,
    keys.length === GOLDEN_COUNT && Object.keys(golden.cases).length === GOLDEN_COUNT && nEmpty === GOLDEN_COUNT / GOLDEN_FAMS.length && diff.length === 0 && diffE.length === 0 && extra.length === 0,
    diff.slice(0, 3).concat(diffE.slice(0, 3), extra.slice(0, 3)).join(' '));
});

// ---- E2 表 -------------------------------------------------------------------
run(() => {
  const keys = ALL_FAMILIES.map(f => f.key);
  const want = GOLDEN_FAMS.slice(1).concat(['acid']);
  const acid = ALL_FAMILIES.find(f => f.key === 'acid');
  const bad = [];
  if (JSON.stringify(keys) !== JSON.stringify(want)) bad.push(`key の並び ${keys.join(',')}`);
  if (!acid) bad.push('acid の行が無い');
  else {
    if (JSON.stringify(acid.range) !== JSON.stringify(ACID_RANGE)) bad.push(`acid の range ${JSON.stringify(acid.range)}`);
    if (acid.textNote !== true) bad.push('acid の textNote が true でない');
    if (acid.bgExempt !== true) bad.push('acid の bgExempt が true でない');
    if (acid.name !== 'アシッド') bad.push(`acid の名前 ${acid.name}`);
  }
  ALL_FAMILIES.filter(f => f.key !== 'acid').forEach(f => { if ('bgExempt' in f) bad.push(`${f.key} が bgExempt を持つ`); });
  check(`E2 表: 既存9行＋acid の並び・acid の範囲（色相 65〜82・彩度 0.45〜0.60・明度 0.44〜0.58）・textNote・bgExempt・既存9行は bgExempt なし`,
    bad.length === 0, bad.join(' '));
});

// ---- E3 背景は系統なしのまま・E5 見え方の記録 --------------------------------
run(() => {
  if (!TARGETS.length) { check('E3 背景を系統に入れない行（bgExempt）がある', false, 'FAMILIES に bgExempt: true の行が無い'); return; }
  const OPT12 = {
    auto: {}, dark: { disp: 'dark' }, light: { disp: 'light' }, red: { colorfam: 'red' }, mono: { colorfam: 'mono' },
    cPlus: { sliders: { contrast: 100 } }, cMinus: { sliders: { contrast: -100 } }, vivid: { sliders: { vivid: 100 } },
    lightS: { sliders: { light: 100 } }, muted: { sliders: { muted: 100 } }, base: { baseHex: '#2f3a8c' }, bgLight: { bgHex: '#f4f1ea' },
  };
  const sets = {
    '共通の入力（OPTS23×語44×シード9）': () => {
      const out = [];
      for (const o of Object.keys(OPTS23)) for (const w of WORDS) for (const seed of SEEDS9) out.push(Object.assign({ labels: lab(w), seed }, OPTS23[o]));
      return out;
    },
    '7技法×語44×シード9×オプション12': () => {
      const out = [];
      for (const t of TECHS) for (const o of Object.keys(OPT12)) for (const w of WORDS) for (const seed of SEEDS9)
        out.push(Object.assign({ labels: lab(w), seed, technique: t.key }, OPT12[o]));
      return out;
    },
    'ランダムな背景 HEX 2,000 入力': () => {
      let r0 = 147202612;
      const rnd = () => { r0 = (r0 * 1103515245 + 12345) % 2147483648; return r0 / 2147483648; };
      const KW = WORDS.slice(1), hx6 = () => '#' + Math.floor(rnd() * 16777216).toString(16).padStart(6, '0');
      const out = [];
      for (let k = 0; k < 2000; k++) {
        const o = { labels: rnd() < 0.3 ? [] : [KW[Math.floor(rnd() * KW.length)]], seed: 1 + Math.floor(rnd() * 100000), bgHex: hx6() };
        const m = k % 5;
        if (m === 0 || m === 3) o.accentfam = FAMS14[Math.floor(rnd() * 14)];
        if (m === 1 || m === 3) o.colorfam = COLORS12[Math.floor(rnd() * 12)];
        if (m === 2) o.accentHex = hx6();
        if (m === 4) o.technique = TECHS[Math.floor(rnd() * TECHS.length)].key;
        out.push(o);
      }
      return out;
    },
  };
  for (const name of Object.keys(sets)) {
    const bad = [];
    let n = 0;
    const view = { mL: [], mC: [], crLight: [], crDark: [] };
    sets[name]().forEach((opt, k) => {
      const base = gen.generate(Object.assign({ raw: true }, opt));
      TARGETS.forEach(fam => {
        gen.generate(Object.assign({ raw: true }, opt, { family: fam.key })).forEach((p, i) => {
          n++;
          const q = base[i];
          if (p.bg !== q.bg || JSON.stringify(p.hsl.bg) !== JSON.stringify(q.hsl.bg)) bad.push(`${fam.key}/${name}#${k}/${i + 1}: ${q.bg}→${p.bg}`);
          const [L, C] = R.rgbToOklch(R.hexToRgb(p.main));
          view.mL.push(L); view.mC.push(C);
          (p.hsl.bg[2] >= 0.40 ? view.crLight : view.crDark).push(crOf(p.main, p.bg));
        });
      });
    });
    check(`E3 ${name}: 背景が系統なしと HEX・生の HSL とも一致（${n}案）`, n > 0 && bad.length === 0, bad.slice(0, 5).join(L5));
    const pct = (a, x) => a.length ? (100 * a.filter(v => v < x).length / a.length).toFixed(1) + '%' : '—';
    console.log(`[INFO] E5 ${name}（合否に使わない）: メインの OKLCH 明度 中央 ${median(view.mL).toFixed(3)}・最小 ${Math.min(...view.mL).toFixed(3)}／C 中央 ${median(view.mC).toFixed(3)}・最大 ${Math.max(...view.mC).toFixed(3)}` + L5 +
      `メイン対背景: 明るい背景 ${view.crLight.length}案 3:1 未満 ${pct(view.crLight, 3)}・中央 ${median(view.crLight).toFixed(2)}／暗い背景 ${view.crDark.length}案 3:1 未満 ${pct(view.crDark, 3)}・中央 ${median(view.crDark).toFixed(2)}`);
  }
});

// ---- E4 蛍光の余裕 -----------------------------------------------------------
function boxScan(r, sExtra, lExtra) {
  let n = 0, ne = 0, oc = 0, ni = 0, maxC = 0;
  const samples = [];
  const w = ((r.h[1] - r.h[0]) % 360 + 360) % 360;
  const hs = [];
  for (let k = 0; k / 2 <= w + 1e-12; k++) hs.push((r.h[0] + k / 2) % 360);
  const sHi = r.s[1] + sExtra, lHi = r.l[1] + lExtra;
  const ss = [];
  for (let si = Math.round(r.s[0] * 100); si / 100 <= sHi + 1e-12; si++) ss.push(si / 100);
  for (let li = Math.round(r.l[0] * 1000); li <= Math.round(lHi * 1000); li += 5) {
    const l = li / 1000;
    for (const h of hs) for (const s of ss) {
      const hx = R.hslToHex(h, s, l);
      n++;
      const [L, C] = R.rgbToOklch(R.hexToRgb(hx));
      if (C > maxC) maxC = C;
      const a = R.isNeon(hx, ruler), b = C >= 0.20 && L >= 0.65, c = neonish(hx);
      if (a) ne++;
      if (b) oc++;
      if (c) ni++;
      if ((a || b || c) && samples.length < 5) samples.push(`${hx} [${h},${s},${l}]`);
    }
  }
  return { n, ne, oc, ni, maxC, samples };
}
run(() => {
  if (!TARGETS.length) return;
  TARGETS.forEach(f => {
    const a = boxScan(f.range, 0, 0);
    check(`E4a ${f.key} の箱が蛍光の2本の線にも余裕つきの線にも掛からない（${a.n}点 物差し ${a.ne}・OKLCH ${a.oc}・余裕つき ${a.ni}・最大C ${a.maxC.toFixed(3)}）`,
      a.n > 0 && a.ne + a.oc + a.ni === 0, a.samples.join(' '));
    const b = boxScan(f.range, 0.02, 0.01);
    check(`E4b ${f.key} の彩度の上限＋0.02・明度の上限＋0.01 の箱でも 0（${b.n}点 物差し ${b.ne}・OKLCH ${b.oc}・余裕つき ${b.ni}・最大C ${b.maxC.toFixed(3)}）`,
      b.n > 0 && b.ne + b.oc + b.ni === 0, b.samples.join(' '));
    // (c) 色相を残す役割: 全色相で、彩度を下限まで 0.01 ずつ下げる規則の後
    const r = f.range;
    let n = 0, raw = 0, lowered = 0, minS = Infinity, out = 0;
    const samples = [];
    for (let li = Math.round(r.l[0] * 1000); li <= Math.round(r.l[1] * 1000); li += 5) {
      const l = li / 1000;
      for (let si = Math.round(r.s[0] * 100); si <= Math.round(r.s[1] * 100); si++) for (let hi2 = 0; hi2 < 720; hi2++) {
        const h = hi2 / 2;
        let s = si / 100;
        n++;
        if (isNeon2(R.hslToHex(h, s, l))) raw++;
        if (neonish(R.hslToHex(h, s, l))) { lowered++; while (neonish(R.hslToHex(h, s, l)) && s > r.s[0] + 1e-9) s = Math.max(r.s[0], Math.round((s - 0.01) * 100) / 100); if (s < minS) minS = s; }
        const hx = R.hslToHex(h, s, l);
        if (isNeon2(hx) || neonish(hx)) { out++; if (samples.length < 5) samples.push(`${hx} [${h},${s},${l}]`); }
      }
    }
    check(`E4c ${f.key}: 色相を残す役割は全色相で、彩度を下げる規則の後に蛍光に掛からない（${n}点 規則の後 ${out}・規則なしで線に掛かる ${raw}・彩度を下げた ${lowered}${lowered ? '・最小 ' + minS.toFixed(2) : ''}）`,
      n > 0 && out === 0, samples.join(' '));
  });
});

// ---- E6 注記の材料 -----------------------------------------------------------
run(() => {
  if (!TARGETS.length) return;
  TARGETS.forEach(f => {
    const auto = gen.generate({ labels: [], raw: true, family: f.key });
    const dark = gen.generate({ labels: [], raw: true, family: f.key, disp: 'dark' });
    const nL = auto.filter(p => p.hsl.bg[2] >= 0.40).length, nD = dark.filter(p => p.hsl.bg[2] >= 0.40).length;
    check(`E6 ${f.key}: 語なし・初期シードの3案に明るい背景の案がある（${nL}案: ${auto.map(p => p.bg).join('・')}）。ダーク表示では無い（${nD}案: ${dark.map(p => p.bg).join('・')}）`,
      nL >= 1 && nD === 0);
  });
});

console.log('='.repeat(72));
console.log('KLK-147 色の系統「アシッド」（背景を系統に入れない行）動的検査（E1-E6）');
console.log('='.repeat(72));
for (const r of results) console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.ok || !r.detail ? '' : L5 + r.detail}`);
const fails = results.filter(r => !r.ok).length;
console.log('-'.repeat(72));
console.log(`${results.length - fails}/${results.length} PASS`);
process.exit(fails ? 1 : 0);
