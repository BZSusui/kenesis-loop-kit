#!/usr/bin/env node
/*
 * KLK-144 配色の技法（トリコロール・バイカラー・オンブレ）— 動的検査（Node 標準のみ・判定データは使わない）
 *
 *   対象は gen.techniques() のうち rule.bgRel を持つ行（背景との関係を使う技法）。
 *   定義は生の HSL（アダプタの raw・許容差 1e-9）で検査し、HEX で見るのは蛍光とコントラスト比だけ。
 *   共通の入力（OPTS23）: 語44（辞書43語＋語なし）× シード（初期・1〜8）×
 *     smoke_klk139 の OPTIONS18 ＋ mono・acRed・silver・goldPink・silverWarm（23種）
 *   C1  v1.5 と一致: 技法5種（指定なし＋KLK-139 の4技法）× オプション22 × 語44 の 4,840 件が、
 *       v1.5 で書いたゴールデンと一致（ゴールデンが無ければ FAIL）
 *   C2  トリコロールの定義（設計書 §4.4 ①〜④）
 *   C3  バイカラーの定義（§4.4 ①〜③）
 *   C4  オンブレの定義（§4.4 ①〜③）
 *   C5  蛍光なし: サブ・アクセント（固定・傾向は除く）が物差しの蛍光でなく、OKLCH「C>=0.20 かつ L>=0.65」でもない
 *   C6  同系色は効かない: 技法＋sameHue の出力が技法だけの出力と完全一致（案名を含む）
 *   C7  固定・傾向が勝つ: fixed で全案のアクセントが #e8590c。傾向14色 × 3技法 × 語44 × シード9 で、
 *       アクセントの S・L が ACCENT_FAMS の light か dark と一致し、色相差が hJit 以内
 *   C8  案名・見本の印: 案名が「{name}・{label}」。swatch が ombre 'gradient'・bicolor 'split'・tricolore ''、
 *       技法なし・KLK-139 の4技法では ''
 *   C9  メインと背景: メインの色相・彩度が技法なしと一致（金属は帯の中・「ベージュ＋濃い一点」の案は除く）、
 *       背景が技法なしと同じ案では、技法なしのメインの明度が定義の範囲に入っていればメインの明度も一致。背景の決まり方
 *   C10 総当たり: (a) 明るい案を混ぜる11語 (b) 明るさ±100×コントラスト+ (c) 基準カラー (d) 金属6種×表示3種
 *       (e) 背景カラー指定 で C2〜C5
 *   C11 例外の範囲: 定義を外れた案・フォールバックが増えた案が、すべて E1（金属＋背景指定）・
 *       E2（ガンメタル以外の金属＋ライト表示＋トリコロール/バイカラー）・E3（背景指定＋バイカラー）のどれか。
 *       例外の案でもメインは金属の帯の中
 *   C12 KLK-139 の4技法でフォールバック 0: smoke_klk139 B2・B9・B10・B12・B13 と同じ入力で techStats().fallback が増えない
 *   C13 表の形: bgRel を持つ行の white・contrast・order・toward・satMin・swatch と、hue・light・sat・hueGap・lightGap
 *   C14 バイカラーの側（tester 差し戻し 1）: サブは背景の側・アクセントは背景と反対の側に、その側に余地があれば必ず置く。
 *       C2〜C10 の全案に加え、再現例（語なし・ガンメタル・表示自動・シード 7919）と 金属6種×表示3種×語44×シード40 を見る
 *   C15 メインを蛍光にしない（tester 差し戻し 1）: 技法なしで蛍光でないメインが、技法で蛍光（物差し・OKLCH の2本）にならない
 *       （技法なしが「ベージュ＋濃い一点」の案はメインの出どころが違うので除く）
 *
 * 実行: node tests/site/smoke_klk144.node.js                 （検査）
 *       node tests/site/smoke_klk144.node.js --write-golden  （palette が v1.5 の指紋のときだけ、ゴールデンを新規に書く）
 * 終了コード: 0=全PASS（または書き出し成功）/ 1=FAILあり（または書き出し拒否）/ 2=ハーネス異常
 * 設計: docs/designs/KLK-144.md §4.9.3
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./klk138_ruler.js');
const Gen = require('./klk138_generator.js');

const ROOT = path.join(__dirname, '..', '..');
const GOLDEN_PATH = path.join(ROOT, 'tests', 'fixtures', 'klk144', 'golden-v1.5.json');
const BASELINE_V15 = path.join(ROOT, 'tests', 'fixtures', 'klk138', 'baseline-v1.5.json');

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
const SEEDS10 = [gen.initialSeed].concat(Array.from({ length: 9 }, (_, i) => i + 1));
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
// C1 のゴールデン: smoke_klk139 の GOLDEN_OPTIONS と同じ22種
const GOLDEN_OPTIONS = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' },
  acSame: { accentfam: 'silver', sameHue: true }, goldAc: { colorfam: 'gold', accentfam: 'navy' },
});
const GOLDEN_TECHS = ['', 'camaieu', 'tone-on-tone', 'tone-in-tone', 'dyad'];   // 指定なし＋KLK-139 の4技法
// C2〜C9 の共通: 18種＋5種＝23種
const OPTS23 = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' }, silver: { colorfam: 'silver' },
  goldPink: { colorfam: 'gold', mv: 'pink' }, silverWarm: { colorfam: 'silver', mv: 'warm' },
});
const KEEP_ACCENT = ['fixed', 'acRed'];   // アクセントは固定・傾向の色（技法の検査対象外）
const FAMS = ['red', 'pink', 'orange', 'yellow', 'ygreen', 'green', 'teal', 'blue', 'navy', 'purple', 'brown', 'beige', 'gold', 'silver'];
const TYPE_B = 'ベージュ＋濃い一点';
const EPS = 1e-9;
const T_LMIN = 0.05, T_LMAX = 0.95;   // palette の T_LMIN・T_LMAX と同じ値
// 金属の帯の明度（palette の METALLICS の band.l / band.lDark と同じ値。既定の色味は先頭の yellow・cool）
const METAL_BANDS = {
  gold:   { yellow: [[0.44, 0.62], [0.55, 0.72]], pink: [[0.52, 0.70], [0.60, 0.76]], green: [[0.40, 0.56], [0.52, 0.68]] },
  silver: { cool: [[0.60, 0.82], [0.66, 0.86]], warm: [[0.58, 0.80], [0.64, 0.84]], gunmetal: [[0.22, 0.40], [0.55, 0.72]] },
};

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
    const v15 = JSON.parse(fs.readFileSync(BASELINE_V15, 'utf8')).generator.fingerprint;
    if (gen.fingerprint !== v15) {
      console.error(`[REFUSED] palette の指紋 ${gen.fingerprint} が v1.5（${v15}）と違うので書かない`);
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
      schema: 'klk144-golden', version: 1, fingerprint: gen.fingerprint, cases,
    }, null, 2) + '\n');
    console.log(`[OK] ゴールデンを書いた（${Object.keys(cases).length} 件）: ${path.relative(ROOT, GOLDEN_PATH)}`);
    process.exit(0);
  });
}

const ALL_TECHS = gen.techniques();
if (!ALL_TECHS) {
  console.error('[HARNESS ERROR] palette に TECHNIQUES が無い（v1.4 以前か、切り出し範囲の外にある）');
  process.exit(2);
}
if (gen.techStats() === null) {
  console.error('[HARNESS ERROR] palette に techStats が無い（v1.5 のままか、切り出し範囲の外にある）');
  process.exit(2);
}
const TECHS = ALL_TECHS.filter(t => t.rule && t.rule.bgRel);   // 背景を使う技法（KLK-144 の3行）
const TECHS139 = ALL_TECHS.filter(t => !(t.rule && t.rule.bgRel));
const fb = () => gen.techStats().fallback;

// ---- 判定の道具 --------------------------------------------------------------
const hueDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
function wcagLum(hex) {
  return R.hexToRgb(hex).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
}
function cr(a, b) {
  const x = wcagLum(a), y = wcagLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function isOutNeon(hex) {
  const [L, C] = R.rgbToOklch(R.hexToRgb(hex));
  return C >= 0.20 && L >= 0.65;
}
function neonFails(p, keepAccent) {
  return (keepAccent ? ['sub'] : ['sub', 'accent']).filter(role => R.isNeon(p[role], ruler) || isOutNeon(p[role]));
}
const isMetal = opt => opt.colorfam === 'gold' || opt.colorfam === 'silver';
function bandOf(opt, bgL) {
  const mv = opt.mv || (opt.colorfam === 'gold' ? 'yellow' : 'cool');
  return METAL_BANDS[opt.colorfam][mv][bgL < 0.45 ? 1 : 0];
}
// 例外の種類（設計書 §4.4 D8）。当たらなければ ''
function excKind(t, opt) {
  if (isMetal(opt) && opt.bgHex) return 'E1';
  if (isMetal(opt) && opt.mv !== 'gunmetal' && opt.disp === 'light' && (t.key === 'tricolore' || t.key === 'bicolor')) return 'E2';
  if (opt.bgHex && t.key === 'bicolor') return 'E3';
  return '';
}

// 技法の定義（設計書 §4.4）。生の HSL は p.hsl、コントラスト比は HEX。値は rule から読む
function defFails(t, p, opt, keepAccent) {
  const r = t.rule, b = r.bgRel, h = p.hsl, m = h.main, g = h.bg, f = [];
  const roles = keepAccent ? ['sub'] : ['sub', 'accent'];
  const lightIn = role => { const dl = Math.abs(h[role][2] - m[2]); return dl >= r.light[role][0] - EPS && dl <= r.light[role][1] + EPS; };
  if (t.key === 'tricolore') {
    roles.forEach(role => {
      const d = hueDiff(h[role][0], m[0]);
      if (d < r.hue[role][0] - EPS || d > r.hue[role][1] + EPS) f.push('hue:' + role);
      if (!lightIn(role)) f.push('light:' + role);
      if (cr(p[role], p.bg) < b.contrast[role]) f.push('cr:' + role);
      if (h[role][1] < b.satMin - EPS) f.push('sat:' + role);
    });
    if (!keepAccent && hueDiff(h.sub[0], h.accent[0]) < r.hueGap - EPS) f.push('hueGap');
    if (cr(p.main, p.bg) < b.contrast.main) f.push('cr:main');
    if (!opt.bgHex && g[2] >= 0.40 && !(Math.abs(g[2] - 0.97) <= EPS && g[1] <= 0.12 + EPS)) f.push('white');
  } else if (t.key === 'bicolor') {
    if (cr(p.main, p.bg) < b.contrast.main) f.push('cr:main');
    const down = g[2] > m[2];   // メインは背景より暗い
    roles.forEach(role => {
      if (hueDiff(h[role][0], m[0]) > r.hue[role][1] + EPS && h[role][1] > EPS) f.push('hue:' + role);
      if (!lightIn(role)) f.push('light:' + role);
    });
    f.push(...sideFails(t, p, keepAccent));
  } else if (t.key === 'ombre') {
    roles.forEach(role => {
      if (hueDiff(h[role][0], m[0]) > r.hue[role][1] + EPS) f.push('hue:' + role);
      if (!lightIn(role)) f.push('light:' + role);
    });
    const seq = keepAccent ? [g[2], h.sub[2], m[2]] : [g[2], h.sub[2], m[2], h.accent[2]];
    const dir = Math.sign(seq[1] - seq[0]) || 1;
    for (let i = 1; i < seq.length; i++) if ((seq[i] - seq[i - 1]) * dir < b.order - EPS) f.push('order' + i);
  } else {
    f.push('未知の技法');
  }
  return f;
}
// バイカラーの側（§4.4 ②③）: サブは背景の側、アクセントは背景と反対の側。その側に余地（明度差の下限が
// T_LMIN〜T_LMAX に入る）があるときは必ずその側（tester 差し戻し 1）
function sideFails(t, p, keepAccent) {
  const h = p.hsl, m = h.main[2], down = h.bg[2] > m, f = [];
  const want = { sub: down ? 1 : -1, accent: down ? -1 : 1 };
  (keepAccent ? ['sub'] : ['sub', 'accent']).forEach(role => {
    const dir = want[role], edge = m + dir * t.rule.light[role][0];
    const room = edge >= T_LMIN - EPS && edge <= T_LMAX + EPS;
    if (room && (h[role][2] - m) * dir <= 0) f.push('side:' + role);
  });
  return f;
}
const mainNeonNew = [];   // C15: 技法でメインが新たに蛍光になった案
function bandFail(p, opt) {
  if (!isMetal(opt)) return false;
  const band = bandOf(opt, p.hsl.bg[2]), l = p.hsl.main[2];
  return l < band[0] - EPS || l > band[1] + EPS;
}

// 定義・蛍光・例外を1回の generate（3案）で見る。stat は技法ごとに集計
const stat = {};
TECHS.forEach(t => { stat[t.key] = { n: 0, def: [], neon: [], exc: { E1: 0, E2: 0, E3: 0 }, excBand: [], fbOut: [] }; });
function inspect(t, opt, keepAccent, tag, extraCheck) {
  const st = stat[t.key];
  const f0 = fb();
  const pals = gen.generate(Object.assign({ raw: true }, opt, { technique: t.key }));
  const dfb = fb() - f0;
  const plainPals = gen.generate(Object.assign({}, opt));   // C15 の比較用（技法なし）
  const kind = excKind(t, opt);
  let anyDef = false;
  pals.forEach((p, i) => {
    st.n++;
    const ptag = `${tag}/${i + 1}`;
    const f = defFails(t, p, opt, keepAccent);
    if (bandFail(p, opt)) f.push('band');
    if (f.length) {
      anyDef = true;
      if (kind && !f.includes('band')) st.exc[kind]++;
      else st.def.push(`${ptag}: ${f.join(',')} ${p.main}/${p.sub}/${p.accent}/${p.bg}`);
      if (kind && f.includes('band')) st.excBand.push(`${ptag}: ${p.main}`);
    }
    const nf = neonFails(p, keepAccent);
    if (nf.length) st.neon.push(`${ptag}: ${nf.map(r => r + ' ' + p[r]).join(',')}`);
    // 技法なしが「ベージュ＋濃い一点」の案はメインの出どころが違うので比べない（C9 と同じ）
    const q = plainPals[i].main;
    if (plainPals[i].scheme !== TYPE_B && !(R.isNeon(q, ruler) || isOutNeon(q)) && (R.isNeon(p.main, ruler) || isOutNeon(p.main))) mainNeonNew.push(`${ptag}: ${q}→${p.main}`);
    if (extraCheck) extraCheck(p, i);
  });
  if (dfb && !kind) st.fbOut.push(`${tag}: fallback +${dfb}`);
  return { pals, anyDef };
}

// ---- C13 表の形（先に見る）---------------------------------------------------
run(() => {
  const bad = [];
  const num = v => typeof v === 'number' && isFinite(v);
  const range = v => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1]) && v[0] <= v[1];
  TECHS.forEach(t => {
    const tag = t.key, r = t.rule, b = r.bgRel;
    if (typeof b.white !== 'boolean') bad.push(`${tag}: bgRel.white`);
    if (!b.contrast || !['main', 'sub', 'accent'].every(k => num(b.contrast[k]) && b.contrast[k] >= 0)) bad.push(`${tag}: bgRel.contrast`);
    if (!num(b.order) || b.order < 0) bad.push(`${tag}: bgRel.order`);
    if (typeof b.toward !== 'boolean') bad.push(`${tag}: bgRel.toward`);
    if (!num(b.satMin)) bad.push(`${tag}: bgRel.satMin`);
    if (!['', 'split', 'gradient'].includes(b.swatch)) bad.push(`${tag}: bgRel.swatch`);
    ['sub', 'accent'].forEach(role => {
      if (!r.hue || !range(r.hue[role])) bad.push(`${tag}: rule.hue.${role}`);
      if (!r.light || !range(r.light[role])) bad.push(`${tag}: rule.light.${role}`);
      if (r.sat !== null && !(r.sat && num(r.sat[role]))) bad.push(`${tag}: rule.sat.${role}`);
    });
    if (!num(r.hueGap)) bad.push(`${tag}: rule.hueGap`);
    if (!num(r.lightGap)) bad.push(`${tag}: rule.lightGap`);
    if (!Array.isArray(t.variants) || t.variants.length !== 3) bad.push(`${tag}: variants は3件`);
  });
  const keys = TECHS.map(t => t.key).join('・');
  check(`C13 背景を使う技法の表の形（${TECHS.length}行: ${keys}）`,
    keys === 'tricolore・bicolor・ombre' && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- C1 v1.5 と一致 ----------------------------------------------------------
const plain = {};   // `${option}|${word}` → 技法なしの9シード分（raw なし）
run(() => {
  const got = {};
  for (const t of GOLDEN_TECHS) for (const o of Object.keys(GOLDEN_OPTIONS)) for (const w of WORDS) {
    const sets = gen9(w, GOLDEN_OPTIONS[o], goldenExtra(t));
    if (!t) plain[`${o}|${w}`] = sets;
    got[goldenKey(t, o, w)] = digest(sets);
  }
  if (!fs.existsSync(GOLDEN_PATH)) {
    check('C1 未指定時・KLK-139 の4技法の出力が v1.5 のゴールデンと一致', false, 'ゴールデンが無い: ' + path.relative(ROOT, GOLDEN_PATH));
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
  const keys = Object.keys(got);
  const diff = keys.filter(k => golden.cases[k] !== got[k]);
  const extra = Object.keys(golden.cases).filter(k => !(k in got));
  check(`C1 未指定時・KLK-139 の4技法の出力が v1.5 のゴールデンと一致（${keys.length - diff.length}/${keys.length}件）`,
    keys.length === 4840 && Object.keys(golden.cases).length === 4840 && diff.length === 0 && extra.length === 0,
    diff.slice(0, 5).concat(extra.slice(0, 5)).join(' '));
});

// ---- C2〜C9 共通の入力 -------------------------------------------------------
run(() => {
  const bad = { C6: [], C7f: [], C8: [], C9: [] };
  const n = { C6: 0, C7f: 0, C8: 0, C9: 0 };
  // 技法なし・KLK-139 の4技法の swatch は ''（C8 の後半）
  for (const t of [''].concat(TECHS139.map(x => x.key))) for (const o of ['auto', 'dark', 'gold', 'bgMid']) {
    gen.generate(Object.assign({ labels: [], raw: true }, OPTS23[o], t ? { technique: t } : {})).forEach((p, i) => {
      n.C8++;
      if (p.swatch !== '') bad.C8.push(`${t || '(なし)'}/${o}/${i + 1}: swatch ${p.swatch}`);
    });
  }
  for (const t of TECHS) {
    const want = t.variants.map(v => `${t.name}・${v.label}`);
    const r = t.rule, b = r.bgRel;
    for (const o of Object.keys(OPTS23)) for (const w of WORDS) {
      const opt = OPTS23[o];
      const keep = KEEP_ACCENT.includes(o);
      SEEDS9.forEach(seed => {
        const base = gen.generate(Object.assign({ labels: lab(w), seed, raw: true }, opt));
        const tag = `${t.key}/${o}/${w}/s${seed}`;
        const { pals } = inspect(t, Object.assign({ labels: lab(w), seed }, opt), keep, tag, (p, i) => {
          const q = base[i];
          const ptag = `${tag}/${i + 1}`;
          n.C8++;
          if (p.scheme !== want[i]) bad.C8.push(`${ptag}: ${p.scheme}`);
          if (p.swatch !== b.swatch) bad.C8.push(`${ptag}: swatch ${p.swatch}`);
          if (o === 'fixed') { n.C7f++; if (p.accent !== '#e8590c') bad.C7f.push(`${ptag}: ${p.accent}`); }
          if (q.scheme === TYPE_B) return;
          n.C9++;
          const m = p.hsl.main, qm = q.hsl.main, g = p.hsl.bg, qg = q.hsl.bg;
          const errs = [];
          // メインの色相・彩度
          if (isMetal(opt)) { if (bandFail(p, opt) && !excKind(t, opt)) errs.push('band'); }
          else if (Math.abs(m[0] - qm[0]) > EPS || Math.abs(m[1] - qm[1]) > EPS) errs.push(`mainHS ${q.main}→${p.main}`);
          // 背景
          const metalDark = isMetal(opt) && !opt.bgHex && opt.disp !== 'light' && b.contrast.main &&
                            Math.abs(g[2] - 0.13) <= EPS && g[1] <= 0.10 + EPS && qg[2] >= 0.40;
          if (t.key === 'tricolore' && qg[2] >= 0.40 && !opt.bgHex) {
            if (!metalDark && !(Math.abs(g[2] - 0.97) <= EPS && g[1] <= 0.12 + EPS)) errs.push(`bg白 ${q.bg}→${p.bg}`);
          } else if (!metalDark && p.bg !== q.bg) errs.push(`bg ${q.bg}→${p.bg}`);
          // メインの明度（背景が同じ HEX で、技法なしの明度が定義の範囲にあるときは動かさない）
          if (!isMetal(opt) && p.bg === q.bg) {
            let inRange;
            if (b.order) {
              inRange = (qm[2] >= T_LMIN + b.order && qm[2] <= qg[2] - 2 * b.order) ||
                        (qm[2] >= qg[2] + 2 * b.order && qm[2] <= T_LMAX - b.order);
            } else {
              inRange = qm[2] >= T_LMIN && qm[2] <= T_LMAX && cr(q.main, p.bg) >= b.contrast.main;
            }
            // 1e-6: 二分法の境界（24回）に元の値が入ったとき、境界へ寄せる微小な移動を許す
            if (inRange && Math.abs(m[2] - qm[2]) > 1e-6) errs.push(`mainL ${qm[2].toFixed(4)}→${m[2].toFixed(4)}`);
          }
          if (errs.length) bad.C9.push(`${ptag}: ${errs.join(',')}`);
        });
        if (o !== 'same') {
          n.C6++;
          const withSame = gen.generate(Object.assign({ labels: lab(w), seed, raw: true }, opt, { technique: t.key, sameHue: true }));
          if (JSON.stringify(withSame) !== JSON.stringify(pals)) bad.C6.push(tag);
        }
      });
    }
  }
  const defTxt = key => { const st = stat[key]; return `${st.n}案・例外 E1 ${st.exc.E1} / E2 ${st.exc.E2} / E3 ${st.exc.E3}`; };
  const C = { tricolore: 'C2 トリコロール', bicolor: 'C3 バイカラー', ombre: 'C4 オンブレ' };
  TECHS.forEach(t => {
    const st = stat[t.key];
    check(`${C[t.key] || t.key} の定義（共通の入力 ${defTxt(t.key)}）`, st.n > 0 && st.def.length === 0, st.def.slice(0, 5).join('\n       '));
  });
  check(`C6 同系色は効かない（技法＋同系色＝技法だけ。${n.C6}組）`, n.C6 > 0 && bad.C6.length === 0, bad.C6.slice(0, 5).join(' '));
  check(`C7a 固定が勝つ（${n.C7f}案のアクセントが #e8590c）`, n.C7f > 0 && bad.C7f.length === 0, bad.C7f.slice(0, 5).join(' '));
  check(`C8 案名・見本の印（${n.C8}案）`, n.C8 > 0 && bad.C8.length === 0, bad.C8.slice(0, 5).join(' '));
  check(`C9 メインの色相・彩度・明度と背景（${n.C9}案）`, n.C9 > 0 && bad.C9.length === 0, bad.C9.slice(0, 5).join('\n       '));
});

// ---- C7b 傾向が勝つ ---------------------------------------------------------
run(() => {
  const AF = gen.accentFams();
  const bad = [];
  let n = 0;
  for (const key of FAMS) for (const t of TECHS) for (const w of WORDS) for (const seed of SEEDS9) {
    const af = AF[key];
    inspect(t, { labels: lab(w), seed, accentfam: key }, true, `${t.key}/傾向${key}/${w}/s${seed}`, (p, i) => {
      n++;
      const a = p.hsl.accent;
      const okOf = col => Math.abs(a[1] - col[1]) <= EPS && Math.abs(a[2] - col[2]) <= EPS && hueDiff(a[0], col[0]) <= af.hJit + EPS;
      if (!okOf(af.light) && !okOf(af.dark)) bad.push(`${key}/${t.key}/${w}/s${seed}/${i + 1}: ${p.accent}`);
    });
  }
  check(`C7b アクセントの傾向が勝つ（${n}案のアクセントが傾向の色）`, n === 14 * TECHS.length * WORDS.length * 9 * 3 && bad.length === 0, bad.slice(0, 5).join(' '));
});

// ---- C10 総当たり -----------------------------------------------------------
const hex = (h, s, l) => {
  const f = k0 => { const k = (k0 + h / 30) % 12, a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
};
const C10 = {};
run(() => {
  const kw = gen.keywords();
  const lightWords = Object.values(kw).flatMap(cat => Object.keys(cat).filter(w => cat[w].lightBgs));
  const sets = {
    'a 明るい案を混ぜる語': () => {
      const out = [];
      for (const w of lightWords) for (let seed = 1; seed <= 32; seed++) for (const colorfam of [undefined, 'gold', 'silver'])
        out.push(colorfam ? { labels: [w], seed, colorfam } : { labels: [w], seed });
      return out;
    },
    'b 明るさ±100×コントラスト+': () => {
      const out = [];
      for (const light of [-100, 100]) for (const contrast of [50, 100]) for (const disp of ['auto', 'dark', 'light'])
        for (const w of WORDS) for (const seed of SEEDS10) out.push({ labels: lab(w), seed, disp, sliders: { light, contrast } });
      return out;
    },
    'c 基準カラー': () => {
      const out = [];
      for (let i = 0; i <= 40; i++) for (const h of [0, 60, 120, 200, 280]) for (const s of [0, 0.3, 0.9])
        for (const contrast of [-100, -50, 0, 50, 100]) for (const disp of ['auto', 'dark', 'light']) for (let seed = 1; seed <= 3; seed++)
          out.push({ labels: [], seed, disp, baseHex: hex(h, s, i / 40), sliders: { contrast } });
      return out;
    },
    'd 金属6種×表示3種': () => {
      const out = [];
      const M6 = [['gold', 'yellow'], ['gold', 'pink'], ['gold', 'green'], ['silver', 'cool'], ['silver', 'warm'], ['silver', 'gunmetal']];
      for (const [colorfam, mv] of M6) for (const disp of ['auto', 'dark', 'light']) for (const w of WORDS) for (const seed of SEEDS9)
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
  if (lightWords.length !== 11) check('C10 明るい案を混ぜる語が11語', false, `${lightWords.length}語`);
  for (const name of Object.keys(sets)) {
    const inputs = sets[name]();
    const before = {};
    TECHS.forEach(t => { before[t.key] = { n: stat[t.key].n, def: stat[t.key].def.length, neon: stat[t.key].neon.length, exc: Object.assign({}, stat[t.key].exc) }; });
    for (const t of TECHS) inputs.forEach((opt, k) => inspect(t, opt, false, `${t.key}/C10${name[0]}#${k}`));
    C10[name] = TECHS.map(t => {
      const st = stat[t.key], b0 = before[t.key];
      const ex = ['E1', 'E2', 'E3'].map(e => st.exc[e] - b0.exc[e]);
      return { key: t.key, n: st.n - b0.n, def: st.def.slice(b0.def), neon: st.neon.length - b0.neon, ex };
    });
  }
  for (const name of Object.keys(C10)) {
    const rows = C10[name];
    const txt = rows.map(r => `${r.key} ${r.n}案（例外 ${r.ex.join('/')}）`).join('・');
    const bad = rows.flatMap(r => r.def);
    check(`C10${name}: 定義（${txt}）`, rows.every(r => r.n > 0) && bad.length === 0, bad.slice(0, 5).join('\n       '));
  }
});

// ---- C14 バイカラーの側（再現例と金属×表示の掃引）------------------------------
run(() => {
  const t = TECHS.find(x => x.key === 'bicolor');
  const bad = [];
  let n = 0;
  const one = (opt, tag) => gen.generate(Object.assign({ raw: true }, opt, { technique: 'bicolor' })).forEach((p, i) => {
    n++;
    const f = sideFails(t, p, false);
    if (f.length) bad.push(`${tag}/${i + 1}: ${f.join(',')} ${p.main}/${p.sub}/${p.accent}/${p.bg}`);
  });
  one({ labels: [], seed: 7919, colorfam: 'silver', mv: 'gunmetal' }, '再現例');
  const M6 = [['gold', 'yellow'], ['gold', 'pink'], ['gold', 'green'], ['silver', 'cool'], ['silver', 'warm'], ['silver', 'gunmetal']];
  const seeds40 = Array.from({ length: 40 }, (_, k) => 7900 + k);
  for (const [colorfam, mv] of M6) for (const disp of ['auto', 'dark', 'light']) for (const w of WORDS) for (const seed of seeds40)
    one({ labels: lab(w), seed, disp, colorfam, mv }, `${colorfam}-${mv}/${disp}/${w}/s${seed}`);
  check(`C14 バイカラーのサブ・アクセントの側（再現例＋金属6種×表示3種×語44×シード40。${n}案）`, n > 0 && bad.length === 0, bad.slice(0, 5).join('\n       '));
});

// ---- C5 蛍光なし・C11 例外の範囲 ---------------------------------------------
run(() => {
  const all = TECHS.map(t => stat[t.key]);
  const total = all.reduce((s, st) => s + st.n, 0);
  const neon = all.flatMap(st => st.neon);
  check(`C5 蛍光なし（物差し・OKLCH C>=0.20 かつ L>=0.65。${total}案）`, total > 0 && neon.length === 0, neon.slice(0, 5).join(' '));
  check(`C15 技法でメインが新たに蛍光にならない（${total}案。新たに蛍光 ${mainNeonNew.length}）`, total > 0 && mainNeonNew.length === 0, mainNeonNew.slice(0, 5).join(' '));
  const excTxt = TECHS.map(t => `${t.key} E1 ${stat[t.key].exc.E1}・E2 ${stat[t.key].exc.E2}・E3 ${stat[t.key].exc.E3}`).join(' / ');
  const outFb = all.flatMap(st => st.fbOut), excBand = all.flatMap(st => st.excBand), outDef = all.flatMap(st => st.def);
  check(`C11 例外は E1〜E3 だけ（${excTxt}。例外以外の定義外 ${outDef.length}・フォールバック ${outFb.length}・例外で帯の外 ${excBand.length}）`,
    outDef.length === 0 && outFb.length === 0 && excBand.length === 0, outFb.concat(excBand).slice(0, 5).join(' '));
});

// ---- C12 KLK-139 の4技法でフォールバック 0 ------------------------------------
run(() => {
  const OPTIONS139 = {};
  Object.keys(OPTIONS18).filter(k => k !== 'gold' && k !== 'gunmetal').forEach(k => { OPTIONS139[k] = OPTIONS18[k]; });
  OPTIONS139.mono = { colorfam: 'mono' };
  OPTIONS139.acRed = { accentfam: 'red' };
  const inputs = [];
  for (const o of Object.keys(OPTIONS139)) for (const w of WORDS) for (const seed of SEEDS9) inputs.push(Object.assign({ labels: lab(w), seed }, OPTIONS139[o]));   // B2
  const M6 = [['gold', 'yellow'], ['gold', 'pink'], ['gold', 'green'], ['silver', 'cool'], ['silver', 'warm'], ['silver', 'gunmetal']];
  for (const [colorfam, mv] of M6) for (const w of WORDS) for (const seed of SEEDS9) inputs.push({ labels: lab(w), seed, colorfam, mv });   // B9
  const kw = gen.keywords();
  const lightWords = Object.values(kw).flatMap(cat => Object.keys(cat).filter(w => cat[w].lightBgs));
  for (const w of lightWords) for (let seed = 1; seed <= 32; seed++) for (const colorfam of [undefined, 'gold', 'silver'])
    inputs.push(colorfam ? { labels: [w], seed, colorfam } : { labels: [w], seed });   // B10
  for (const light of [-100, 100]) for (const contrast of [50, 100]) for (const disp of ['auto', 'dark', 'light'])
    for (const w of WORDS) for (const seed of SEEDS10) inputs.push({ labels: lab(w), seed, disp, sliders: { light, contrast } });   // B12
  for (let i = 0; i <= 40; i++) for (const h of [0, 60, 120, 200, 280]) for (const s of [0, 0.3, 0.9])
    for (const contrast of [-100, -50, 0, 50, 100]) for (const disp of ['auto', 'dark', 'light']) for (let seed = 1; seed <= 3; seed++)
      inputs.push({ labels: [], seed, disp, baseHex: hex(h, s, i / 40), sliders: { contrast } });   // B13
  const bad = [];
  let n = 0;
  const f0 = fb();
  for (const t of TECHS139) inputs.forEach(opt => {
    const before = fb();
    gen.generate(Object.assign({}, opt, { technique: t.key }));
    n++;
    if (fb() !== before) bad.push(`${t.key}/${JSON.stringify(opt)}`);
  });
  check(`C12 KLK-139 の4技法でフォールバック 0（${TECHS139.length}技法 × ${inputs.length}入力 = ${n}回。増加 ${fb() - f0}）`,
    TECHS139.length === 4 && n > 0 && bad.length === 0, bad.slice(0, 5).join(' '));
});

console.log('='.repeat(72));
console.log('KLK-144 配色の技法（トリコロール・バイカラー・オンブレ）動的検査（C1-C15）');
console.log('='.repeat(72));
for (const r of results) console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.ok || !r.detail ? '' : '\n       ' + r.detail}`);
const fails = results.filter(r => !r.ok).length;
console.log('-'.repeat(72));
console.log(`${results.length - fails}/${results.length} PASS`);
process.exit(fails ? 1 : 0);
