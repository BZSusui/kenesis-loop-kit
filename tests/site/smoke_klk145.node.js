#!/usr/bin/env node
/*
 * KLK-145 色の系統（パステル・シャーベット・ニュアンス・ニュートラル）— 動的検査（Node 標準のみ・判定データは使わない）
 *
 *   対象は gen.families() のうち range.h が null の行（後から行を足せば検査対象になる。KLK-146 の色相を持つ行は
 *   smoke_klk146 が見る）。C10 だけは全行を見る。定義の判定は行の range から読む。
 *   定義は生の HSL（アダプタの raw・許容差 1e-9）で検査し、HEX で見るのは蛍光だけ。
 *   共通の入力（OPTS23）: 語44（辞書43語＋語なし）× シード（初期・1〜8）×
 *     smoke_klk139 の OPTIONS18 ＋ mono・acRed・silver・goldPink・silverWarm（23種）
 *   除外の期待値: bg は「bgHex の指定あり」または「系統なしの案の背景の明度が 0.40 未満かつ range.l の下限未満」、
 *     main は「colorfam が gold・silver で baseHex なし」、accent は「accentHex の指定あり」
 *   C1  v1.6 と一致: 技法8種（指定なし＋TECHNIQUES の7行）× オプション22 × 語44 の 7,744 件が、
 *       v1.6 で書いたゴールデンと一致（family なし・family: '' の両方。ゴールデンが無ければ FAIL）
 *   C2  系統の定義: 除外でない役割の生の HSL が range の中
 *   C3  除外の役割: 系統なしの出力と HEX・生の値とも完全一致
 *   C4  色相を変えない: すべての役割の生の色相が系統なしと一致（range.h が null の行）
 *   C5  蛍光なし: (a) 全案の除外でない役割が物差しの蛍光でも OKLCH「C>=0.20 かつ L>=0.65」でもない
 *       (b) 各行の範囲の箱を格子で HEX にして、2本の線に掛かる点が 0
 *   C6  順と背景との間: 除外でない3色の明度の順（大小・同点）が系統なしと同じ。背景が range.l の中にあるとき、
 *       3色は背景の同じ側にあり、背景との明度の差が FAM_GAP 以上
 *       （設計書 §4.4 の「3色の側の区間が潰れる」場合だけは、3色が範囲の端に集まり同点・差 FAM_GAP 未満を許す。件数を表示）
 *   C7  総当たり (a)〜(e) で C2〜C6
 *   C8  技法と両方: 7技法 × 4系統 × 語44 × シード9 × オプション12 で C2〜C6（系統が優先）。色相の条件は系統なしの技法と同じ。
 *       明暗・彩度の条件が残る割合は表示だけ
 *   C9  傾向・固定: 傾向14色 × 4系統 × 語44 × シード9 で、アクセントの色相が系統なしと一致し S・L が範囲の中。
 *       fixed で全案のアクセントが #e8590c
 *   C10 表の形（全行。KLK-146 で9行: range.h は null か [lo, hi]。h を持つ行の dot は自分の範囲の中）
 *       KLK-147 で10行・h を持つ行は s が必要（KLK-146 レビュー L4）・bgExempt は「無い」か true
 *   C11 案名・注記: 案名が系統なしと同じ。案の注記が「系統なしの注記＋（色の系統: {name}）」
 *   C12 3案が別の配色: C2 の入力で、3案の4色（HEX）の組がすべて互いに違う
 *   C13 背景と潰れない（tester 差し戻し 1）: 全入力で、除外でない3色が背景と同じ HEX にならず、背景が範囲の中で
 *       設計書 §4.4 の例外（背景が3色の側の範囲の端から FAM_GAP 以内）でなければ HSL の明度の差が FAM_GAP 以上。
 *       tester の再現例2件と 語44×シード1〜20 × 全系統 を回帰として見る。コントラスト比の最小・1.1 未満の数は記録だけ
 *
 * 実行: node tests/site/smoke_klk145.node.js                 （検査）
 *       node tests/site/smoke_klk145.node.js --write-golden  （palette が v1.6 の指紋のときだけ、ゴールデンを新規に書く）
 * 終了コード: 0=全PASS（または書き出し成功）/ 1=FAILあり（または書き出し拒否）/ 2=ハーネス異常
 * 設計: docs/designs/KLK-145.md §4.10.3
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./klk138_ruler.js');
const Gen = require('./klk138_generator.js');

const ROOT = path.join(__dirname, '..', '..');
const GOLDEN_PATH = path.join(ROOT, 'tests', 'fixtures', 'klk145', 'golden-v1.6.json');
const BASELINE_V16 = path.join(ROOT, 'tests', 'fixtures', 'klk138', 'baseline-v1.6.json');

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
// smoke_klk139 の OPTIONS18（KLK-142 §4.7 の18種）
const OPTIONS18 = {
  auto: {}, dark: { disp: 'dark' }, light: { disp: 'light' }, same: { sameHue: true }, fixed: { accentHex: '#e8590c' },
  bgDark: { bgHex: '#1a1d24' }, bgLight: { bgHex: '#f4f1ea' }, bgMid: { bgHex: '#808080' },
  gold: { colorfam: 'gold' }, gunmetal: { colorfam: 'silver', mv: 'gunmetal' }, red: { colorfam: 'red' },
  cPlus: { sliders: { contrast: 100 } }, cMinus: { sliders: { contrast: -100 } },
  darkCPlus: { disp: 'dark', sliders: { contrast: 100 } }, vivid: { sliders: { vivid: 100 } },
  lightS: { sliders: { light: 100 } }, muted: { sliders: { muted: 100 } }, base: { baseHex: '#2f3a8c' },
};
// C1 のゴールデン: smoke_klk144 の GOLDEN_OPTIONS と同じ22種
const GOLDEN_OPTIONS = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' },
  acSame: { accentfam: 'silver', sameHue: true }, goldAc: { colorfam: 'gold', accentfam: 'navy' },
});
// 指定なし＋TECHNIQUES の7行（v1.6 の並び）
const GOLDEN_TECHS = ['', 'camaieu', 'tone-on-tone', 'tone-in-tone', 'dyad', 'tricolore', 'bicolor', 'ombre'];
// C2〜C6 の共通: 18種＋5種＝23種（smoke_klk144 の OPTS23）
const OPTS23 = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' }, silver: { colorfam: 'silver' },
  goldPink: { colorfam: 'gold', mv: 'pink' }, silverWarm: { colorfam: 'silver', mv: 'warm' },
});
const FAMS14 = ['red', 'pink', 'orange', 'yellow', 'ygreen', 'green', 'teal', 'blue', 'navy', 'purple', 'brown', 'beige', 'gold', 'silver'];
const EPS = 1e-9;
const FAM_GAP = 0.04;   // palette の FAM_GAP と同じ値（test_palette_klk145 が静的に照合する）
const DARK_BG = 0.40;   // palette の familyExempt の暗い背景の線と同じ値

function gen9(word, opt, extra) {
  return SEEDS9.map(seed => gen.generate(Object.assign({ labels: lab(word), seed }, opt, extra || {})));
}
function digest(sets) {
  return crypto.createHash('sha256').update(JSON.stringify(sets)).digest('hex').slice(0, 16);
}
const goldenKey = (t, o, w) => `${t}|${o}|${w}`;
const goldenExtra = t => (t ? { technique: t } : {});

// ---- --write-golden（palette を変える前に1回だけ）----------------------------
if (process.argv.includes('--write-golden')) {
  run(() => {
    const v16 = JSON.parse(fs.readFileSync(BASELINE_V16, 'utf8')).generator.fingerprint;
    if (gen.fingerprint !== v16) {
      console.error(`[REFUSED] palette の指紋 ${gen.fingerprint} が v1.6（${v16}）と違うので書かない`);
      process.exit(1);
    }
    if (fs.existsSync(GOLDEN_PATH)) {
      console.error('[REFUSED] ゴールデンが既にあるので上書きしない: ' + path.relative(ROOT, GOLDEN_PATH));
      process.exit(1);
    }
    const cases = {};
    for (const t of GOLDEN_TECHS) for (const o of Object.keys(GOLDEN_OPTIONS)) for (const w of WORDS) {
      cases[goldenKey(t, o, w)] = digest(gen9(w, GOLDEN_OPTIONS[o], goldenExtra(t)));
    }
    fs.mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
    fs.writeFileSync(GOLDEN_PATH, JSON.stringify({
      schema: 'klk145-golden', version: 1, fingerprint: gen.fingerprint, cases,
    }, null, 2) + '\n');
    console.log(`[OK] ゴールデンを書いた（${Object.keys(cases).length} 件）: ${path.relative(ROOT, GOLDEN_PATH)}`);
    process.exit(0);
  });
}

const ALL_FAMILIES = gen.families();
if (!ALL_FAMILIES) {
  console.error('[HARNESS ERROR] palette に FAMILIES が無い（v1.6 のままか、切り出し範囲の外にある）');
  process.exit(2);
}
// C2〜C9・C11〜C13・C5b の対象は range.h が null の行（色相を持つ行は smoke_klk146。KLK-146 L4）
const FAMILIES = ALL_FAMILIES.filter(f => f.range && f.range.h === null);
const TECHS = gen.techniques();

// ---- 判定の道具 --------------------------------------------------------------
const ROLES = ['main', 'sub', 'accent', 'bg'];
const hueDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const chroma = (s, l) => s * (1 - Math.abs(2 * l - 1));
function inFam(hsl, range) {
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
// 除外の期待値（設計書 §4.5）。base は系統なしの同じ案（raw）
function exemptOf(opt, base, fam) {
  const bL = base.hsl.bg[2];
  return {
    main: isMetal(opt),
    sub: false,
    accent: !!opt.accentHex,
    bg: !!opt.bgHex || (bL < DARK_BG && bL < fam.range.l[0]),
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
const sgn = x => (x > EPS ? 1 : (x < -EPS ? -1 : 0));   // 1e-9 未満の差は同点（浮動小数の誤差）

// 1案の C2〜C6・C11 の検査。st は集計先
function newStat() {
  return { n: 0, C2: [], C3: [], C4: [], C5: [], C6: [], C11: [], C13: [], minCR: Infinity, cr11: 0, collapse: 0, exempt: { main: 0, accent: 0, bg: 0, bgDark: 0 } };
}
function inspectPat(fam, opt, p, q, tag, st, noteCheck) {
  const R0 = fam.range, ex = exemptOf(opt, q, fam);
  st.n++;
  ['main', 'accent', 'bg'].forEach(r => { if (ex[r]) st.exempt[r]++; });
  if (ex.bg && !opt.bgHex) st.exempt.bgDark++;
  // C2・C3・C5a
  ROLES.forEach(r => {
    if (ex[r]) {
      if (p[r] !== q[r] || JSON.stringify(p.hsl[r]) !== JSON.stringify(q.hsl[r])) st.C3.push(`${tag}: ${r} ${q[r]}→${p[r]}`);
    } else {
      if (!inFam(p.hsl[r], R0)) st.C2.push(`${tag}: ${r} ${p[r]} [${p.hsl[r].map(v => v.toFixed(4)).join(',')}]`);
      if (isNeon2(p[r])) st.C5.push(`${tag}: ${r} ${p[r]}`);
    }
    // C4（range.h が null の行）
    if (R0.h === null && p.hsl[r][0] !== q.hsl[r][0]) st.C4.push(`${tag}: ${r} H ${q.hsl[r][0]}→${p.hsl[r][0]}`);
  });
  // C6
  const roles3 = ['main', 'sub', 'accent'].filter(r => !ex[r]);
  const errs = [];
  for (let a = 0; a < roles3.length; a++) for (let z = a + 1; z < roles3.length; z++) {
    const ra = roles3[a], rz = roles3[z];
    const s0 = sgn(q.hsl[ra][2] - q.hsl[rz][2]), s1 = sgn(p.hsl[ra][2] - p.hsl[rz][2]);
    if (s0 !== s1) errs.push(`順 ${ra}/${rz} ${s0}→${s1}`);
  }
  const [lo, hi] = R0.l, bL = p.hsl.bg[2];
  if (bL >= lo && bL <= hi && roles3.length) {
    // 側は寄せる前の背景（系統なしの背景）と元のメインで決まる（tester 差し戻し 1）
    const below = q.hsl.bg[2] >= q.hsl.main[2];
    const clo = below ? lo : Math.min(hi, bL + FAM_GAP), chi = below ? Math.max(lo, bL - FAM_GAP) : hi;
    const collapsed = below ? bL - FAM_GAP < lo : bL + FAM_GAP > hi;
    if (collapsed) {
      // 設計書 §4.4 の例外だけ: 背景が3色の側の範囲の端から FAM_GAP 以内で区間が潰れるときは、範囲の端に集まる（同点は許す）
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
  if (errs.length) st.C6.push(`${tag}: ${errs.join(',')}`);
  // C13（tester 差し戻し 1）: 除外でない3色が背景と同じ HEX にならない。背景が範囲の中で例外（区間が潰れる）でなければ、
  // HSL の明度の差が FAM_GAP 以上。コントラスト比の最小は記録だけ（色相が違うと明度の差があっても比が 1 に近づくため）
  const coll13 = bL >= lo && bL <= hi && roles3.length &&
    (q.hsl.bg[2] >= q.hsl.main[2] ? bL - FAM_GAP < lo : bL + FAM_GAP > hi);
  roles3.forEach(r => {
    if (p[r] === p.bg) st.C13.push(`${tag}: ${r} ${p[r]} = 背景`);
    else if (!coll13 && bL >= lo && bL <= hi && Math.abs(p.hsl[r][2] - bL) < FAM_GAP - EPS)
      st.C13.push(`${tag}: ${r} ${p[r]}/bg ${p.bg} 明度差 ${Math.abs(p.hsl[r][2] - bL).toFixed(4)}`);
    const c = crOf(p[r], p.bg);
    if (c < st.minCR) st.minCR = c;
    if (c < 1.1) st.cr11++;
  });
  // C11
  if (noteCheck) {
    if (p.scheme !== q.scheme) st.C11.push(`${tag}: 案名 ${q.scheme}→${p.scheme}`);
    if (p.note !== `${q.note}（色の系統: ${fam.name}）`) st.C11.push(`${tag}: 注記 ${p.note}`);
  }
}
// 1つの入力について、全系統で検査する（系統なしは1回だけ作る）
function inspectInput(opt, tag, stats, extra) {
  const base = gen.generate(Object.assign({ raw: true }, opt));
  FAMILIES.forEach(fam => {
    const pals = gen.generate(Object.assign({ raw: true }, opt, { family: fam.key }));
    pals.forEach((p, i) => inspectPat(fam, opt, p, base[i], `${fam.key}/${tag}/${i + 1}`, stats[fam.key], true));
    if (extra) extra(fam, pals, base);
  });
}
const mkStats = () => { const o = {}; FAMILIES.forEach(f => { o[f.key] = newStat(); }); return o; };
function report(prefix, stats, opts) {
  const all = FAMILIES.map(f => stats[f.key]);
  const total = all.reduce((s, st) => s + st.n, 0);
  const cnt = FAMILIES.map(f => `${f.key} ${stats[f.key].n}`).join('・');
  const pick = k => all.flatMap(st => st[k]);
  const ex = FAMILIES.map(f => { const e = stats[f.key].exempt; return `${f.key} main ${e.main}/accent ${e.accent}/bg ${e.bg}（暗い背景 ${e.bgDark}）`; }).join('・');
  const col = all.reduce((s, st) => s + st.collapse, 0);
  check(`${prefix}C2 系統の定義（${total}案: ${cnt}）`, total > 0 && pick('C2').length === 0, pick('C2').slice(0, 5).join('\n       '));
  check(`${prefix}C3 除外の役割は系統なしと一致（${ex}）`, total > 0 && pick('C3').length === 0, pick('C3').slice(0, 5).join('\n       '));
  check(`${prefix}C4 色相を変えない（${total}案）`, total > 0 && pick('C4').length === 0, pick('C4').slice(0, 5).join('\n       '));
  check(`${prefix}C5a 蛍光なし（物差し・OKLCH C>=0.20 かつ L>=0.65。${total}案）`, total > 0 && pick('C5').length === 0, pick('C5').slice(0, 5).join('\n       '));
  check(`${prefix}C6 明度の順と背景との間（${total}案。区間が潰れて端に集まった案 ${col}）`, total > 0 && pick('C6').length === 0, pick('C6').slice(0, 5).join('\n       '));
  const minCR = Math.min(...all.map(st => st.minCR));
  check(`${prefix}C13 3色が背景と同じ色・同じ明るさに潰れない（${total}案。コントラスト比の最小 ${minCR.toFixed(3)}・1.1 未満の役割 ${all.reduce((s, st) => s + st.cr11, 0)} は記録だけ）`,
    total > 0 && pick('C13').length === 0, pick('C13').slice(0, 5).join('\n       '));
  if (opts && opts.c11) check(`${prefix}C11 案名・注記（${total}案）`, total > 0 && pick('C11').length === 0, pick('C11').slice(0, 5).join('\n       '));
}

// ---- C10 表の形（先に見る）---------------------------------------------------
run(() => {
  const bad = [];
  const num = v => typeof v === 'number' && isFinite(v);
  const unit = v => num(v) && v >= 0 && v <= 1;
  const rng = v => Array.isArray(v) && v.length === 2 && unit(v[0]) && unit(v[1]) && v[0] <= v[1];
  const wrapH = h => ((h % 360) + 360) % 360;
  ALL_FAMILIES.forEach(f => {
    const tag = f.key, r = f.range;
    ['key', 'name', 'note'].forEach(k => { if (typeof f[k] !== 'string' || !f[k]) bad.push(`${tag}: ${k}`); });
    if (!Array.isArray(f.dot) || f.dot.length !== 3 || !f.dot.every(num)) bad.push(`${tag}: dot`);
    if (!r || typeof r !== 'object') { bad.push(`${tag}: range`); return; }
    if (r.h !== null) {   // KLK-146: 色相を持つ行は [lo, hi]（0 <= lo, hi < 360・lo ≠ hi）。dot は自分の範囲の中
      const hOk = Array.isArray(r.h) && r.h.length === 2 && r.h.every(v => num(v) && v >= 0 && v < 360) && r.h[0] !== r.h[1];
      if (!hOk) bad.push(`${tag}: range.h`);
      else if (Array.isArray(f.dot) && f.dot.length === 3) {
        const [dh, ds, dl] = f.dot;
        const inHue = wrapH(dh - r.h[0]) <= wrapH(r.h[1] - r.h[0]);
        const inS = !r.s || (ds >= r.s[0] && ds <= r.s[1]);
        if (!inHue || !inS || dl < r.l[0] || dl > r.l[1]) bad.push(`${tag}: dot が範囲の外`);
      }
    }
    if (r.s !== null && !rng(r.s)) bad.push(`${tag}: range.s`);
    if (!rng(r.l)) bad.push(`${tag}: range.l`);
    if (r.c !== null && !unit(r.c)) bad.push(`${tag}: range.c`);
    if (r.s === null && r.c === null) bad.push(`${tag}: s と c のどちらも無い`);
    if (typeof f.textNote !== 'boolean') bad.push(`${tag}: textNote`);
    if (r.h !== null && r.s === null) bad.push(`${tag}: h を持つ行は s が必要`);   // KLK-147 L4: 色相を残す役割の彩度を s の下限まで下げるため
    if ('bgExempt' in f && f.bgExempt !== true) bad.push(`${tag}: bgExempt は無いか true`);   // KLK-147
  });
  const keys = ALL_FAMILIES.map(f => f.key).join('・');
  check(`C10 系統の表の形（${ALL_FAMILIES.length}行: ${keys}）`,
    keys === 'pastel・sherbet・nuance・neutral・earth・sand・ecru・nude・sunset・acid' && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- C1 v1.6 と一致 ----------------------------------------------------------
run(() => {
  const got = {}, gotEmpty = {};
  for (const t of GOLDEN_TECHS) for (const o of Object.keys(GOLDEN_OPTIONS)) for (const w of WORDS) {
    got[goldenKey(t, o, w)] = digest(gen9(w, GOLDEN_OPTIONS[o], goldenExtra(t)));
    gotEmpty[goldenKey(t, o, w)] = digest(gen9(w, GOLDEN_OPTIONS[o], Object.assign({ family: '' }, goldenExtra(t))));
  }
  if (!fs.existsSync(GOLDEN_PATH)) {
    check('C1 未指定時・7技法の出力が v1.6 のゴールデンと一致', false, 'ゴールデンが無い: ' + path.relative(ROOT, GOLDEN_PATH));
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
  const keys = Object.keys(got);
  const diff = keys.filter(k => golden.cases[k] !== got[k]);
  const diffE = keys.filter(k => golden.cases[k] !== gotEmpty[k]);
  const extra = Object.keys(golden.cases).filter(k => !(k in got));
  check(`C1 未指定時・7技法の出力が v1.6 のゴールデンと一致（family なし ${keys.length - diff.length}/${keys.length}件・family: '' ${keys.length - diffE.length}/${keys.length}件）`,
    keys.length === 7744 && Object.keys(golden.cases).length === 7744 && diff.length === 0 && diffE.length === 0 && extra.length === 0,
    diff.slice(0, 3).concat(diffE.slice(0, 3), extra.slice(0, 3)).join(' '));
});

// ---- C2〜C6・C11・C12 共通の入力 ---------------------------------------------
run(() => {
  const stats = mkStats();
  const dup = [];
  let nSets = 0, nFixed = 0;
  const badFixed = [];
  for (const o of Object.keys(OPTS23)) for (const w of WORDS) for (const seed of SEEDS9) {
    const opt = Object.assign({ labels: lab(w), seed }, OPTS23[o]);
    inspectInput(opt, `${o}/${w}/s${seed}`, stats, (fam, pals) => {
      nSets++;
      const ks = new Set(pals.map(p => [p.main, p.sub, p.accent, p.bg].join()));
      if (ks.size !== pals.length) dup.push(`${fam.key}/${o}/${w}/s${seed}`);
      if (o === 'fixed') pals.forEach((p, i) => { nFixed++; if (p.accent !== '#e8590c') badFixed.push(`${fam.key}/${w}/s${seed}/${i + 1}: ${p.accent}`); });
    });
  }
  report('', stats, { c11: true });
  check(`C9b 固定が勝つ（${nFixed}案のアクセントが #e8590c）`, nFixed > 0 && badFixed.length === 0, badFixed.slice(0, 5).join(' '));
  check(`C12 3案が別の配色（${nSets}組。同じ配色を含む組 ${dup.length}）`, nSets > 0 && dup.length === 0, dup.slice(0, 5).join(' '));
});

// ---- C7 総当たり -------------------------------------------------------------
const hex = (h, s, l) => R.hslToHex(((h % 360) + 360) % 360, s, l);
run(() => {
  const kw = gen.keywords();
  const lightWords = Object.values(kw).flatMap(cat => Object.keys(cat).filter(w => cat[w].lightBgs));
  if (lightWords.length !== 11) check('C7 明るい案を混ぜる語が11語', false, `${lightWords.length}語`);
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
    sets[name]().forEach((opt, k) => inspectInput(opt, `C7${name[0]}#${k}`, stats));
    report(`C7${name}: `, stats);
  }
});

// ---- C5b 範囲の箱の中に蛍光が無い --------------------------------------------
run(() => {
  const rows = [];
  let bad = 0;
  const samples = [];
  FAMILIES.forEach(f => {
    const r = f.range;
    const l0 = Math.round(r.l[0] * 1000), l1 = Math.round(r.l[1] * 1000);
    let n = 0, ne = 0, oc = 0, maxC = 0;
    for (let li = l0; li <= l1; li += 5) {
      const l = li / 1000;
      let sLo, sHi;
      if (r.s) { sLo = r.s[0]; sHi = r.s[1]; } else { sLo = 0; sHi = 1; }
      if (r.c !== null) { const k = 1 - Math.abs(2 * l - 1); sHi = Math.min(sHi, k > 0 ? r.c / k : 1); }
      const ss = [];
      for (let si = Math.round(sLo * 100); si / 100 <= sHi + 1e-12; si++) ss.push(si / 100);
      if (!ss.length || Math.abs(ss[ss.length - 1] - sHi) > 1e-12) ss.push(sHi);   // 上限そのものも調べる
      for (let hi2 = 0; hi2 < 720; hi2++) {
        const h = hi2 / 2;
        for (const s of ss) {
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
    }
    bad += ne + oc;
    rows.push(`${f.key} ${n}点 物差し ${ne}・OKLCH ${oc}・最大C ${maxC.toFixed(3)}`);
  });
  check(`C5b 範囲の箱の中に蛍光が無い（${rows.join(' / ')}）`, bad === 0, samples.join(' '));
});

// ---- C8 技法と両方 -----------------------------------------------------------
run(() => {
  const OPT12 = {
    auto: {}, dark: { disp: 'dark' }, light: { disp: 'light' }, red: { colorfam: 'red' }, mono: { colorfam: 'mono' },
    cPlus: { sliders: { contrast: 100 } }, cMinus: { sliders: { contrast: -100 } }, vivid: { sliders: { vivid: 100 } },
    lightS: { sliders: { light: 100 } }, muted: { sliders: { muted: 100 } }, base: { baseHex: '#2f3a8c' }, bgLight: { bgHex: '#f4f1ea' },
  };
  const stats = mkStats();
  const hueBad = [];
  const keep = {};   // 技法×系統 → [明暗・彩度の条件が残った案, 案の数]（表示だけ）
  for (const t of TECHS) for (const o of Object.keys(OPT12)) for (const w of WORDS) for (const seed of SEEDS9) {
    const opt = Object.assign({ labels: lab(w), seed, technique: t.key }, OPT12[o]);
    inspectInput(opt, `${t.key}/${o}/${w}/s${seed}`, stats, (fam, pals, base) => {
      const k = `${t.key}|${fam.key}`;
      keep[k] = keep[k] || [0, 0];
      pals.forEach((p, i) => {
        const q = base[i], h = p.hsl, m = h.main;
        // 色相の条件（rule.hue・hueGap）: 系統なしの技法の出力で成り立つなら、系統ありでも成り立つ
        const hueOk = x => ['sub', 'accent'].every(r => { const d = hueDiff(x[r][0], x.main[0]); return d >= t.rule.hue[r][0] - EPS && d <= t.rule.hue[r][1] + EPS; }) &&
          hueDiff(x.sub[0], x.accent[0]) >= t.rule.hueGap - EPS;
        if (hueOk(q.hsl) && !hueOk(h)) hueBad.push(`${t.key}/${fam.key}/${o}/${w}/s${seed}/${i + 1}`);
        // 明暗・彩度の条件（表示だけ）
        const lightOk = ['sub', 'accent'].every(r => { const d = Math.abs(h[r][2] - m[2]); return d >= t.rule.light[r][0] - EPS && d <= t.rule.light[r][1] + EPS; });
        const satOk = !t.rule.sat || ['sub', 'accent'].every(r => Math.abs(h[r][1] - m[1]) <= t.rule.sat[r] + EPS);
        keep[k][1]++;
        if (lightOk && satOk) keep[k][0]++;
      });
    });
  }
  report('C8 技法と両方: ', stats, { c11: true });
  check(`C8 技法の色相の条件は系統なしの技法と同じく成り立つ（崩れた案 ${hueBad.length}）`, hueBad.length === 0, hueBad.slice(0, 5).join(' '));
  const lines = TECHS.map(t => `${t.key}: ` + FAMILIES.map(f => { const v = keep[`${t.key}|${f.key}`]; return `${f.key} ${Math.round(100 * v[0] / v[1])}%`; }).join(' '));
  console.log('[INFO] C8 技法の明暗・彩度の条件（rule.light・rule.sat）が残る割合（合否に使わない）\n       ' + lines.join('\n       '));
});

// ---- C13 回帰（tester 差し戻し 1）: 再現例と 語×シード1〜20 ------------------------
run(() => {
  const bad = [];
  const pick = (opt, fk, i) => gen.generate(Object.assign({ raw: true, family: fk }, opt))[i];
  // 再現例1: 語「かわいい」シード1・ニュアンスの2案目（修正前はメインと背景がほぼ同じ色）
  const r1 = pick({ labels: ['かわいい'], seed: 1 }, 'nuance', 1);
  ['main', 'sub', 'accent'].forEach(r => {
    if (r1[r] === r1.bg || Math.abs(r1.hsl[r][2] - r1.hsl.bg[2]) < FAM_GAP - EPS)
      bad.push(`かわいい/s1/nuance/2: ${r} ${r1[r]}/bg ${r1.bg}`);
  });
  // 見出し（メイン）は修正前のコントラスト比 1.008 から 1.1 以上に戻る（サブ等は明度差 0.04 の設計上 1.1 未満もあり得る）
  if (crOf(r1.main, r1.bg) < 1.1) bad.push(`かわいい/s1/nuance/2: 見出し×背景 ${crOf(r1.main, r1.bg).toFixed(3)}`);
  // 再現例2: 語「やわらか」シード1・シャーベット（修正前は3色とも背景と同じ明度 0.84）
  gen.generate({ labels: ['やわらか'], seed: 1, raw: true, family: 'sherbet' }).forEach((p, i) => {
    ['main', 'sub', 'accent'].forEach(r => {
      if (Math.abs(p.hsl[r][2] - p.hsl.bg[2]) < FAM_GAP - EPS) bad.push(`やわらか/s1/sherbet/${i + 1}: ${r} ${p[r]}/bg ${p.bg}`);
    });
  });
  check(`C13 回帰: tester の再現例2件（かわいい・ニュアンス／やわらか・シャーベット）`, bad.length === 0, bad.slice(0, 5).join(' '));
  const stats = mkStats();
  for (const w of WORDS) for (let seed = 1; seed <= 20; seed++) inspectInput({ labels: lab(w), seed }, `${w}/s${seed}`, stats);
  report('C13 回帰 語×シード1〜20: ', stats);
});

// ---- C9 アクセントの傾向 -----------------------------------------------------
run(() => {
  const bad = [];
  let n = 0;
  for (const fam of FAMILIES) for (const key of FAMS14) for (const w of WORDS) for (const seed of SEEDS9) {
    const opt = { labels: lab(w), seed, accentfam: key };
    const base = gen.generate(Object.assign({ raw: true }, opt));
    gen.generate(Object.assign({ raw: true, family: fam.key }, opt)).forEach((p, i) => {
      n++;
      const a = p.hsl.accent, qa = base[i].hsl.accent;
      if (a[0] !== qa[0]) bad.push(`${fam.key}/${key}/${w}/s${seed}/${i + 1}: H ${qa[0]}→${a[0]}`);
      if (!inFam(a, fam.range)) bad.push(`${fam.key}/${key}/${w}/s${seed}/${i + 1}: ${p.accent}`);
    });
  }
  check(`C9a アクセントの傾向は色相を残し、明るさ・彩度は系統（${n}案）`, n === FAMILIES.length * 14 * WORDS.length * 9 * 3 && bad.length === 0, bad.slice(0, 5).join(' '));
});

console.log('='.repeat(72));
console.log('KLK-145 色の系統（パステル・シャーベット・ニュアンス・ニュートラル）動的検査（C1-C13）');
console.log('='.repeat(72));
for (const r of results) console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.ok || !r.detail ? '' : '\n       ' + r.detail}`);
const fails = results.filter(r => !r.ok).length;
console.log('-'.repeat(72));
console.log(`${results.length - fails}/${results.length} PASS`);
process.exit(fails ? 1 : 0);
