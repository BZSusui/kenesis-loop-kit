#!/usr/bin/env node
/*
 * KLK-139 配色の技法 — 動的検査（Node 標準のみ・判定データは使わない）
 *
 *   技法は gen.techniques()（palette の TECHNIQUES）から読み、表の全行を検査する。
 *   共通の入力: 語44（辞書43語＋語なし）× シード（初期・1〜8）× オプション20種 × 全技法
 *   B1  未指定時の一致: 技法なしの出力の指紋 968 件が、v1.4 で書いたゴールデンと一致（ゴールデンが無ければ FAIL）
 *   B2  定義を満たす: サブ（とアクセント。fixed・acRed はアクセントを除く）が rule の範囲
 *       （色相差 hue・hueGap・彩度差 sat・明度差 light・lightGap）。色味 (1−|2L−1|)×S が 0.06 未満の色を含む組は
 *       色相の条件を見ない。彩度差の超過は「メインより低く、かつ techSCap の近傍の最大値＋0.03 以下」のときだけ例外
 *   B3  蛍光なし: サブ・アクセント（固定・傾向のアクセントは除く）が物差しの蛍光でなく、OKLCH「C>=0.20 かつ L>=0.65」でもない
 *   B4  同系色は効かない: 技法＋sameHue の出力が技法だけの出力と完全一致（案名を含む）
 *   B5  固定が勝つ: fixed で全案のアクセントが #e8590c
 *   B6  傾向が勝つ: 傾向14色 × 全技法 × 語44 × シード9 で、アクセントが「同じ入力で技法なし」のアクセントと一致
 *   B7  メイン・背景は変えない: 技法なしの案名が「ベージュ＋濃い一点」の案を除き、main・bg が技法なしと一致
 *   B8  案名: 3案の名前が「{name}・{variants[i].label}」
 *   B9  金属: gold・silver（色味3種ずつ）× 語44 × シード9 × 全技法で B8・B2・B3
 *   B10 明るい案を混ぜる11語 × シード1〜32 × メイン{なし・ゴールド・シルバー}× 全技法で B2・B3
 *   B11 表の形: 全行が key・name・alias・note・hJit・variants（3件）・rule を持ち、key が重ならない
 *   B12 暗い・明るい＋高コントラスト（明るさ ±100 × コントラスト +50・+100 × 表示モード3種 × 語44 × シード10）で B2・B3（tester 差し戻し 1 の回帰）
 *   B13 基準カラーの明度の総当たり（色相5 × 彩度3 × 明度41段 × コントラスト5段 × 表示モード3種 × シード3）で B2・B3（同上）
 *   B13 基準カラーの明度の総当たり（色相5 × 彩度3 × 明度41段 × コントラスト5段 × 表示モード3種 × シード3）で B2・B3（同上）
 *
 * 実行: node tests/site/smoke_klk139.node.js                 （検査）
 *       node tests/site/smoke_klk139.node.js --write-golden  （palette が v1.4 の指紋のときだけ、ゴールデンを新規に書く）
 * 終了コード: 0=全PASS（または書き出し成功）/ 1=FAILあり（または書き出し拒否）/ 2=ハーネス異常
 * 設計: docs/designs/KLK-139.md §4.9
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./klk138_ruler.js');
const Gen = require('./klk138_generator.js');

const ROOT = path.join(__dirname, '..', '..');
const GOLDEN_PATH = path.join(ROOT, 'tests', 'fixtures', 'klk139', 'unspecified-v1.4.json');
const BASELINE_V14 = path.join(ROOT, 'tests', 'fixtures', 'klk138', 'baseline-v1.4.json');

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
// KLK-142 §4.7 の18種
const OPTIONS18 = {
  auto: {}, dark: { disp: 'dark' }, light: { disp: 'light' }, same: { sameHue: true }, fixed: { accentHex: '#e8590c' },
  bgDark: { bgHex: '#1a1d24' }, bgLight: { bgHex: '#f4f1ea' }, bgMid: { bgHex: '#808080' },
  gold: { colorfam: 'gold' }, gunmetal: { colorfam: 'silver', mv: 'gunmetal' }, red: { colorfam: 'red' },
  cPlus: { sliders: { contrast: 100 } }, cMinus: { sliders: { contrast: -100 } },
  darkCPlus: { disp: 'dark', sliders: { contrast: 100 } }, vivid: { sliders: { vivid: 100 } },
  lightS: { sliders: { light: 100 } }, muted: { sliders: { muted: 100 } }, base: { baseHex: '#2f3a8c' },
};
// B1 のゴールデン: 18種＋4種＝22種
const GOLDEN_OPTIONS = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' },
  acSame: { accentfam: 'silver', sameHue: true }, goldAc: { colorfam: 'gold', accentfam: 'navy' },
});
// B2〜B8 の共通: 18種から gold・gunmetal を除き、mono・acRed を足した20種（金属は B9 で見る）
const OPTIONS = {};
Object.keys(OPTIONS18).filter(k => k !== 'gold' && k !== 'gunmetal').forEach(k => { OPTIONS[k] = OPTIONS18[k]; });
OPTIONS.mono = { colorfam: 'mono' };
OPTIONS.acRed = { accentfam: 'red' };
const KEEP_ACCENT = ['fixed', 'acRed'];   // アクセントは固定・傾向の色（技法の検査対象外）
const FAMS = ['red', 'pink', 'orange', 'yellow', 'ygreen', 'green', 'teal', 'blue', 'navy', 'purple', 'brown', 'beige', 'gold', 'silver'];
const TYPE_B = 'ベージュ＋濃い一点';

const lchOf = hex => R.rgbToOklch(R.hexToRgb(hex));
const hslOf = hex => R.rgbToHsl(R.hexToRgb(hex));
const hueDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const chromaOf = ([, s, l]) => (1 - Math.abs(2 * l - 1)) * s;
const HT = 2, ST = 0.03, LT = 0.02, CMIN = 0.06;   // 許容差（HEX に丸めた誤差の分）・灰色に近い色の線
// 色相の許容差: 通常は ±2°。色味が小さい色は HEX の1段（1/255）で色相が大きく動くので、
// その分（1段あたり約 60/255/色味 度を2色分）を上限に広げる（tester 差し戻し 1 で見つかった灰色寄りの色）
const hueTol = (a, b) => Math.max(HT, (60 / 255) * (1 / chromaOf(a) + 1 / chromaOf(b)));

function gen9(word, opt, extra) {
  const labels = word === NO_WORD ? [] : [word];
  return SEEDS9.map(seed => gen.generate(Object.assign({ labels, seed }, opt, extra || {})));
}
function digest(sets) {
  return crypto.createHash('sha256').update(JSON.stringify(sets)).digest('hex').slice(0, 16);
}

// ---- --write-golden（palette を変える前に1回だけ）----------------------------
if (process.argv.includes('--write-golden')) {
  run(() => {
    const v14 = JSON.parse(fs.readFileSync(BASELINE_V14, 'utf8')).generator.fingerprint;
    if (gen.fingerprint !== v14) {
      console.error(`[REFUSED] palette の指紋 ${gen.fingerprint} が v1.4（${v14}）と違うので書かない`);
      process.exit(1);
    }
    if (fs.existsSync(GOLDEN_PATH)) {
      console.error('[REFUSED] ゴールデンが既にあるので上書きしない: ' + path.relative(ROOT, GOLDEN_PATH));
      process.exit(1);
    }
    const cases = {};
    for (const o of Object.keys(GOLDEN_OPTIONS)) for (const w of WORDS) cases[`${o}|${w}`] = digest(gen9(w, GOLDEN_OPTIONS[o]));
    fs.mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
    fs.writeFileSync(GOLDEN_PATH, JSON.stringify({
      schema: 'klk139-unspecified-golden', version: 1, fingerprint: gen.fingerprint, cases,
    }, null, 2) + '\n');
    console.log(`[OK] ゴールデンを書いた（${Object.keys(cases).length} 件）: ${path.relative(ROOT, GOLDEN_PATH)}`);
    process.exit(0);
  });
}

const TECHS = gen.techniques();
if (!TECHS) {
  console.error('[HARNESS ERROR] palette に TECHNIQUES が無い（v1.4 のままか、切り出し範囲の外にある）');
  process.exit(2);
}

// ---- 定義の検査（B2）---------------------------------------------------------
const exc = {};   // 技法 key → 彩度の例外の件数（案）
const capNear = (h, l) => Math.max(...[-3, 0, 3].flatMap(dh => [-0.01, 0, 0.01].map(dl => gen.techSCap(h + dh, l + dl))));
function ruleFails(t, p, keepAccent) {
  const r = t.rule, m = hslOf(p.main), fails = [];
  const roles = keepAccent ? ['sub'] : ['sub', 'accent'];
  const c = {};
  let excused = false;
  for (const role of roles) {
    const x = c[role] = hslOf(p[role]);
    if (chromaOf(m) >= CMIN && chromaOf(x) >= CMIN) {
      const d = hueDiff(x[0], m[0]), ht = hueTol(m, x);
      if (d < r.hue[role][0] - ht || d > r.hue[role][1] + ht) fails.push(`hue:${role}`);
    }
    if (r.sat && Math.abs(x[1] - m[1]) > r.sat[role] + ST) {
      if (x[1] < m[1] && x[1] <= capNear(x[0], x[2]) + ST) excused = true;
      else fails.push(`sat:${role}`);
    }
    const dl = Math.abs(x[2] - m[2]);
    if (dl < r.light[role][0] - LT || dl > r.light[role][1] + LT) fails.push(`light:${role}`);
  }
  if (!keepAccent) {
    if (r.hueGap && chromaOf(c.sub) >= CMIN && chromaOf(c.accent) >= CMIN && hueDiff(c.sub[0], c.accent[0]) < r.hueGap - hueTol(c.sub, c.accent)) fails.push('hueGap');
    if (r.lightGap && Math.abs(c.sub[2] - c.accent[2]) < r.lightGap - LT) fails.push('lightGap');
  }
  if (excused && fails.length === 0) exc[t.key] = (exc[t.key] || 0) + 1;
  return fails;
}
function isOutNeon(hex) {
  const [L, C] = lchOf(hex);
  return C >= 0.20 && L >= 0.65;
}
function neonFails(p, keepAccent) {
  return (keepAccent ? ['sub'] : ['sub', 'accent']).filter(role => R.isNeon(p[role], ruler) || isOutNeon(p[role]));
}

// ---- B11 表の形（先に見る。形が壊れていれば以降の検査は意味が無い）---------------
run(() => {
  const bad = [];
  const keys = new Set();
  const num = v => typeof v === 'number' && isFinite(v);
  const range = v => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1]) && v[0] <= v[1];
  TECHS.forEach((t, i) => {
    const tag = `#${i} ${t.key}`;
    ['key', 'name', 'note'].forEach(k => { if (typeof t[k] !== 'string' || !t[k]) bad.push(`${tag}: ${k}`); });
    if (typeof t.alias !== 'string') bad.push(`${tag}: alias`);
    if (!num(t.hJit)) bad.push(`${tag}: hJit`);
    if (keys.has(t.key)) bad.push(`${tag}: key が重なる`);
    keys.add(t.key);
    if (!Array.isArray(t.variants) || t.variants.length !== 3) bad.push(`${tag}: variants は3件`);
    else t.variants.forEach((v, j) => {
      if (typeof v.label !== 'string' || !v.label) bad.push(`${tag}/v${j}: label`);
      ['sh', 'ss', 'sl', 'ah', 'as', 'al'].forEach(k => { if (!num(v[k])) bad.push(`${tag}/v${j}: ${k}`); });
    });
    const r = t.rule || {};
    ['sub', 'accent'].forEach(role => {
      if (!r.hue || !range(r.hue[role])) bad.push(`${tag}: rule.hue.${role}`);
      if (!r.light || !range(r.light[role])) bad.push(`${tag}: rule.light.${role}`);
      if (r.sat !== null && !(r.sat && num(r.sat[role]))) bad.push(`${tag}: rule.sat.${role}`);
    });
    if (!num(r.hueGap)) bad.push(`${tag}: rule.hueGap`);
    if (!num(r.lightGap)) bad.push(`${tag}: rule.lightGap`);
  });
  check(`B11 技法の表の形（${TECHS.length}行: ${TECHS.map(t => t.key).join('・')}）`, TECHS.length > 0 && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- B1 未指定時の一致 ------------------------------------------------------
const plain = {};   // `${option}|${word}` → 技法なしの9シード分
run(() => {
  for (const o of Object.keys(GOLDEN_OPTIONS)) for (const w of WORDS) plain[`${o}|${w}`] = gen9(w, GOLDEN_OPTIONS[o]);
  if (!fs.existsSync(GOLDEN_PATH)) {
    check('B1 未指定時の出力が v1.4 のゴールデンと一致', false, 'ゴールデンが無い: ' + path.relative(ROOT, GOLDEN_PATH));
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
  const keys = Object.keys(plain);
  const diff = keys.filter(k => golden.cases[k] !== digest(plain[k]));
  const extra = Object.keys(golden.cases).filter(k => !(k in plain));
  check(`B1 未指定時の出力が v1.4 のゴールデンと一致（${keys.length}件）`,
    keys.length === 968 && Object.keys(golden.cases).length === 968 && diff.length === 0 && extra.length === 0,
    diff.slice(0, 5).concat(extra.slice(0, 5)).join(' '));
});

// ---- B2〜B5・B7・B8 共通の入力 -----------------------------------------------
run(() => {
  const bad = { B2: [], B3: [], B4: [], B5: [], B7: [], B8: [] };
  const n = { B2: 0, B3: 0, B4: 0, B5: 0, B7: 0, B8: 0 };
  const lowChroma = {};
  for (const t of TECHS) {
    const want = t.variants.map(v => `${t.name}・${v.label}`);
    for (const o of Object.keys(OPTIONS)) for (const w of WORDS) {
      const base = plain[`${o}|${w}`] || gen9(w, OPTIONS[o]);
      const got = gen9(w, OPTIONS[o], { technique: t.key });
      const keep = KEEP_ACCENT.includes(o);
      if (o !== 'same') {
        const withSame = gen9(w, OPTIONS[o], { technique: t.key, sameHue: true });
        n.B4++;
        if (JSON.stringify(withSame) !== JSON.stringify(got)) bad.B4.push(`${t.key}/${o}/${w}`);
      }
      got.forEach((pals, si) => pals.forEach((p, i) => {
        const q = base[si][i];
        const tag = `${t.key}/${o}/${w}/s${SEEDS9[si]}/${i + 1}`;
        n.B8++;
        if (p.scheme !== want[i]) bad.B8.push(`${tag}: ${p.scheme}`);
        n.B2++;
        if (chromaOf(hslOf(p.main)) < CMIN) lowChroma[t.key] = (lowChroma[t.key] || 0) + 1;
        const f = ruleFails(t, p, keep);
        if (f.length) bad.B2.push(`${tag}: ${f.join(',')} ${p.main}/${p.sub}/${p.accent}`);
        n.B3++;
        const nf = neonFails(p, keep);
        if (nf.length) bad.B3.push(`${tag}: ${nf.map(r => r + ' ' + p[r]).join(',')}`);
        if (o === 'fixed') {
          n.B5++;
          if (p.accent !== '#e8590c') bad.B5.push(`${tag}: ${p.accent}`);
        }
        if (q.scheme !== TYPE_B) {
          n.B7++;
          if (p.main !== q.main || p.bg !== q.bg) bad.B7.push(`${tag}: main ${q.main}→${p.main} bg ${q.bg}→${p.bg}`);
        }
      }));
    }
  }
  const excTxt = TECHS.map(t => `${t.key} ${exc[t.key] || 0}`).join(' / ');
  const lowTxt = TECHS.map(t => `${t.key} ${lowChroma[t.key] || 0}`).join(' / ');
  check(`B2 定義を満たす（${n.B2}案。彩度の例外: ${excTxt}。メインが灰色に近く色相を見ない案: ${lowTxt}）`,
    n.B2 > 0 && bad.B2.length === 0, bad.B2.slice(0, 5).join('\n       '));
  check(`B3 蛍光なし（物差し・OKLCH C>=0.20 かつ L>=0.65。${n.B3}案）`, n.B3 > 0 && bad.B3.length === 0, bad.B3.slice(0, 5).join(' '));
  check(`B4 同系色は効かない（技法＋同系色＝技法だけ。${n.B4}組×9シード）`, n.B4 > 0 && bad.B4.length === 0, bad.B4.slice(0, 5).join(' '));
  check(`B5 固定が勝つ（${n.B5}案のアクセントが #e8590c）`, n.B5 > 0 && bad.B5.length === 0, bad.B5.slice(0, 5).join(' '));
  check(`B7 メイン・背景は変えない（${n.B7}案）`, n.B7 > 0 && bad.B7.length === 0, bad.B7.slice(0, 5).join(' '));
  check(`B8 案名が「{技法名}・{バリエーション名}」（${n.B8}案）`, n.B8 > 0 && bad.B8.length === 0, bad.B8.slice(0, 5).join(' '));
});

// ---- B6 傾向が勝つ ----------------------------------------------------------
run(() => {
  const bad = [];
  let n = 0;
  for (const key of FAMS) for (const w of WORDS) {
    const base = gen9(w, {}, { accentfam: key });
    for (const t of TECHS) {
      const got = gen9(w, {}, { accentfam: key, technique: t.key });
      got.forEach((pals, si) => pals.forEach((p, i) => {
        n++;
        if (p.accent !== base[si][i].accent) bad.push(`${key}/${t.key}/${w}/s${SEEDS9[si]}/${i + 1}: ${base[si][i].accent}→${p.accent}`);
      }));
    }
  }
  check(`B6 アクセントの傾向が勝つ（${n}案のアクセントが技法なしと一致）`, n === 14 * TECHS.length * WORDS.length * 9 * 3 && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- B9 金属 ----------------------------------------------------------------
run(() => {
  const METAL6 = [['gold', 'yellow'], ['gold', 'pink'], ['gold', 'green'],
                  ['silver', 'cool'], ['silver', 'warm'], ['silver', 'gunmetal']];
  const bad = [];
  let n = 0;
  for (const t of TECHS) {
    const want = t.variants.map(v => `${t.name}・${v.label}`);
    for (const [colorfam, mv] of METAL6) for (const w of WORDS) {
      gen9(w, { colorfam, mv }, { technique: t.key }).forEach((pals, si) => pals.forEach((p, i) => {
        n++;
        const tag = `${t.key}/${colorfam}-${mv}/${w}/s${SEEDS9[si]}/${i + 1}`;
        if (p.scheme !== want[i]) bad.push(`${tag}: 案名 ${p.scheme}`);
        const f = ruleFails(t, p, false);
        if (f.length) bad.push(`${tag}: ${f.join(',')}`);
        const nf = neonFails(p, false);
        if (nf.length) bad.push(`${tag}: 蛍光 ${nf.join(',')}`);
      }));
    }
  }
  check(`B9 金属メイン: 案名・定義・蛍光なし（${n}案）`, n === TECHS.length * 6 * WORDS.length * 9 * 3 && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- B10 明るい案を混ぜる語 --------------------------------------------------
run(() => {
  const kw = gen.keywords();
  const words = Object.values(kw).flatMap(cat => Object.keys(cat).filter(w => cat[w].lightBgs));
  const bad = [];
  let n = 0;
  for (const t of TECHS) for (const word of words) for (let seed = 1; seed <= 32; seed++) for (const colorfam of [undefined, 'gold', 'silver']) {
    gen.generate({ labels: [word], seed, colorfam, technique: t.key }).forEach((p, i) => {
      n++;
      const tag = `${t.key}/${word}/s${seed}/${colorfam || '-'}/${i + 1}`;
      const f = ruleFails(t, p, false);
      if (f.length) bad.push(`${tag}: ${f.join(',')}`);
      const nf = neonFails(p, false);
      if (nf.length) bad.push(`${tag}: 蛍光 ${nf.join(',')}`);
    });
  }
  check(`B10 明るい案を混ぜる${words.length}語: 定義・蛍光なし（${n}案）`, words.length === 11 && n > 0 && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- B12 暗い・明るい＋高コントラスト（tester 差し戻し 1 の回帰）-------------------
// 明るさ ±100 × コントラスト +50・+100 × 表示モード3種 × 語44 × シード（初期・1〜9）× 全技法で B2・B3
run(() => {
  const SEEDS10 = [gen.initialSeed].concat(Array.from({ length: 9 }, (_, i) => i + 1));
  const bad = [];
  let n = 0;
  for (const t of TECHS) for (const light of [-100, 100]) for (const contrast of [50, 100]) for (const disp of ['auto', 'dark', 'light']) {
    for (const w of WORDS) for (const seed of SEEDS10) {
      gen.generate({ labels: w === NO_WORD ? [] : [w], seed, disp, sliders: { light, contrast }, technique: t.key }).forEach((p, i) => {
        n++;
        const tag = `${t.key}/明るさ${light}/コントラスト${contrast}/${disp}/${w}/s${seed}/${i + 1}`;
        const f = ruleFails(t, p, false);
        if (f.length) bad.push(`${tag}: ${f.join(',')} ${p.main}/${p.sub}/${p.accent}`);
        const nf = neonFails(p, false);
        if (nf.length) bad.push(`${tag}: 蛍光 ${nf.join(',')}`);
      });
    }
  }
  check(`B12 暗い・明るい＋高コントラスト: 定義・蛍光なし（${n}案）`, n === TECHS.length * 2 * 2 * 3 * WORDS.length * 10 * 3 && bad.length === 0,
    bad.slice(0, 5).join('\n       '));
});

// ---- B13 基準カラーの明度の総当たり（tester 差し戻し 1 の回帰）---------------------
// 基準カラー（色相5 × 彩度3 × 明度 0〜1 を41段）× コントラスト5段 × 表示モード3種 × シード1〜3 × 全技法で B2・B3
run(() => {
  const hex = (h, s, l) => {
    const f = n => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
      return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
    return '#' + f(0) + f(8) + f(4);
  };
  const bad = [];
  let n = 0;
  for (const t of TECHS) for (let i = 0; i <= 40; i++) for (const h of [0, 60, 120, 200, 280]) for (const s of [0, 0.3, 0.9]) {
    const baseHex = hex(h, s, i / 40);
    for (const contrast of [-100, -50, 0, 50, 100]) for (const disp of ['auto', 'dark', 'light']) for (let seed = 1; seed <= 3; seed++) {
      gen.generate({ labels: [], seed, disp, baseHex, sliders: { contrast }, technique: t.key }).forEach((p, k) => {
        n++;
        const tag = `${t.key}/${baseHex}/コントラスト${contrast}/${disp}/s${seed}/${k + 1}`;
        const f = ruleFails(t, p, false);
        if (f.length) bad.push(`${tag}: ${f.join(',')} ${p.main}/${p.sub}/${p.accent}`);
        const nf = neonFails(p, false);
        if (nf.length) bad.push(`${tag}: 蛍光 ${nf.join(',')}`);
      });
    }
  }
  check(`B13 基準カラーの明度の総当たり: 定義・蛍光なし（${n}案）`, n === TECHS.length * 41 * 5 * 3 * 5 * 3 * 3 * 3 && bad.length === 0,
    bad.slice(0, 5).join('\n       '));
});

console.log('='.repeat(72));
console.log('KLK-139 配色の技法 動的検査（B1-B13）');
console.log('='.repeat(72));
for (const r of results) console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.ok || !r.detail ? '' : '\n       ' + r.detail}`);
const fails = results.filter(r => !r.ok).length;
console.log('-'.repeat(72));
console.log(`${results.length - fails}/${results.length} PASS`);
process.exit(fails ? 1 : 0);
