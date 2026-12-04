/*
 * KLK-149 配色ジェネレーターのゴールデン（最新版の1本）の共通ヘルパー（Node 標準のみ・CommonJS）
 *
 *   ゴールデンは tests/fixtures/klk149/palette-golden.json の1本だけ。中身は「今の版」の出力の写しで、
 *   版を上げる作業の最初（palette を変える前）に smoke_klk149.node.js --write-golden で同じファイルを書き直す。
 *   1件＝「系統×技法×option の組」。その組の 語 × シード の generate 結果（raw: true）すべてを1つのハッシュにする。
 *
 *   gen は引数で受け取る（klk138_generator.js の load() の戻り値と同じ形）。palette を読まずに偽の gen を渡して試せる。
 *   書き出し・全件の比較・範囲の照合はこのファイルだけに置く（各 smoke に写さない）。
 *
 * 設計: docs/designs/KLK-149.md §4.2・§4.3・§4.7
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const GOLDEN_PATH = path.join(ROOT, 'tests', 'fixtures', 'klk149', 'palette-golden.json');
const BASELINE_DIR = path.join(ROOT, 'tests', 'fixtures', 'klk138');
const SCHEMA = 'klk149-palette-golden';
const SCHEMA_VERSION = 1;
const SIZE_LIMIT = 100000;   // バイト（test_palette_klk149 が検査する上限）
const NO_WORD = '(語なし)';
const DIGEST_NOTE = '組ごとに sha256(JSON.stringify(語の順[シードの順[generate(raw: true) の3案]])) の先頭16桁';

// KLK-142 §4.7 の18種（旧 smoke の OPTIONS18 と同じ定義・同じ順）
const OPTIONS18 = {
  auto: {}, dark: { disp: 'dark' }, light: { disp: 'light' }, same: { sameHue: true }, fixed: { accentHex: '#e8590c' },
  bgDark: { bgHex: '#1a1d24' }, bgLight: { bgHex: '#f4f1ea' }, bgMid: { bgHex: '#808080' },
  gold: { colorfam: 'gold' }, gunmetal: { colorfam: 'silver', mv: 'gunmetal' }, red: { colorfam: 'red' },
  cPlus: { sliders: { contrast: 100 } }, cMinus: { sliders: { contrast: -100 } },
  darkCPlus: { disp: 'dark', sliders: { contrast: 100 } }, vivid: { sliders: { vivid: 100 } },
  lightS: { sliders: { light: 100 } }, muted: { sliders: { muted: 100 } }, base: { baseHex: '#2f3a8c' },
};
// OPTIONS18 ＋ 4種＝22種（旧 GOLDEN_OPTIONS と同じ定義・同じ順）。新しい入力の組み合わせを見たいときはここに足す
const GOLDEN_OPTIONS = Object.assign({}, OPTIONS18, {
  mono: { colorfam: 'mono' }, acRed: { accentfam: 'red' },
  acSame: { accentfam: 'silver', sameHue: true }, goldAc: { colorfam: 'gold', accentfam: 'navy' },
});
// 範囲の下限（v1.9 の時点の範囲。G1 で axes がこれを含むことを確かめる）
const MIN_AXES = {
  families: ['', 'pastel', 'sherbet', 'nuance', 'neutral', 'earth', 'sand', 'ecru', 'nude', 'sunset', 'acid'],
  techniques: ['', 'camaieu', 'tone-on-tone', 'tone-in-tone', 'dyad', 'tricolore', 'bicolor', 'ombre'],
  options: Object.keys(GOLDEN_OPTIONS),
  wordCount: 44,
};
const AXIS_KEYS = ['seeds', 'words', 'families', 'techniques', 'options'];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const groupKey = (f, t) => `${f}|${t}`;
// 表示用の組の名前（空は「(なし)」）
const groupName = (f, t, o) => [f, t, o].map(v => (v === '' ? '(なし)' : v)).join('|');

function seedsOf(gen) {
  return [gen.initialSeed].concat(Array.from({ length: 8 }, (_, i) => i + 1));
}
function wordsOf(gen) {
  return [NO_WORD].concat(Object.values(gen.keywords()).flatMap(cat => Object.keys(cat)));
}
function axesOf(gen) {
  const fams = gen.families() || [], techs = gen.techniques() || [];
  return {
    seeds: seedsOf(gen),
    words: wordsOf(gen),
    families: [''].concat(fams.map(f => f.key)),
    techniques: [''].concat(techs.map(t => t.key)),
    options: Object.keys(GOLDEN_OPTIONS),
  };
}

function digest(sets) {
  return crypto.createHash('sha256').update(JSON.stringify(sets)).digest('hex').slice(0, 16);
}
// 1組のハッシュ（設計書 §4.2）。familyOverride === '' のときは（f が '' の組で）family: '' を明示して渡す
function groupDigest(gen, axes, f, t, o, familyOverride) {
  const extra = Object.assign(f ? { family: f } : {}, t ? { technique: t } : {});
  if (!f && familyOverride === '') extra.family = '';
  const opt = GOLDEN_OPTIONS[o];
  if (!opt) throw new Error('GOLDEN_OPTIONS に無い option: ' + o);
  return digest(axes.words.map(w => axes.seeds.map(seed =>
    gen.generate(Object.assign({ labels: w === NO_WORD ? [] : [w], seed, raw: true }, opt, extra)))));
}

function load(file) {
  const p = file || GOLDEN_PATH;
  if (!fs.existsSync(p)) return null;
  const g = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (!g || typeof g !== 'object' || Array.isArray(g)) throw new Error('ゴールデンの形が壊れている（オブジェクトでない）: ' + p);
  return g;
}

// G1 の形と範囲。戻り値 { shape: [...違反], comparable: 真なら G2・G3 を計算できる }
function checkShape(gen, golden) {
  const shape = [];
  if (golden.schema !== SCHEMA) shape.push(`schema が ${JSON.stringify(golden.schema)}（期待 ${SCHEMA}）`);
  if (golden.schemaVersion !== SCHEMA_VERSION) shape.push(`schemaVersion が ${JSON.stringify(golden.schemaVersion)}（期待 ${SCHEMA_VERSION}）`);
  const ax = golden.axes;
  if (!ax || typeof ax !== 'object') { shape.push('axes が無い'); return { shape, comparable: false }; }
  for (const k of AXIS_KEYS) if (!Array.isArray(ax[k]) || !ax[k].length) shape.push(`axes.${k} が無い（または空）`);
  if (!golden.groups || typeof golden.groups !== 'object') shape.push('groups が無い');
  if (shape.some(s => s.startsWith('axes.') || s === 'groups が無い')) return { shape, comparable: false };
  let comparable = true;
  const cur = axesOf(gen);
  if (!same(ax.seeds, cur.seeds)) { shape.push(`axes.seeds ${JSON.stringify(ax.seeds)} が今の [初期シード, 1〜8] ${JSON.stringify(cur.seeds)} と違う（初期シードが変わった）`); comparable = false; }
  const lost = (k, label) => {
    const miss = ax[k].filter(v => !cur[k].includes(v));
    if (miss.length) { shape.push(`axes.${k} の ${miss.map(v => JSON.stringify(v)).join('・')} が今の${label}に無い`); comparable = false; }
  };
  lost('options', ' GOLDEN_OPTIONS（klk149_golden.js）');
  lost('words', '辞書');
  lost('families', ' palette の系統');
  lost('techniques', ' palette の技法');
  for (const k of ['words', 'families', 'techniques', 'options']) {
    if (new Set(ax[k]).size !== ax[k].length) shape.push(`axes.${k} に重複がある`);
  }
  // groups が families×techniques の全キーを持ち、各行が options の全 key を持ち、余分が無い
  const want = [];
  for (const f of ax.families) for (const t of ax.techniques) want.push(groupKey(f, t));
  const have = Object.keys(golden.groups);
  const missG = want.filter(k => !have.includes(k)), extraG = have.filter(k => !want.includes(k));
  if (missG.length) shape.push(`groups に無い行 ${missG.length}件: ${missG.slice(0, 5).join(' ')}`);
  if (extraG.length) shape.push(`groups の余分な行 ${extraG.length}件: ${extraG.slice(0, 5).join(' ')}`);
  let badRow = 0;
  const badRows = [];
  for (const k of want) {
    const row = golden.groups[k];
    if (!row || typeof row !== 'object') continue;
    const rk = Object.keys(row);
    const ok = rk.length === ax.options.length && ax.options.every(o => /^[0-9a-f]{16}$/.test(String(row[o])));
    if (!ok) { badRow++; if (badRows.length < 5) badRows.push(k); }
  }
  if (badRow) shape.push(`option の過不足・値の形が違う行 ${badRow}件: ${badRows.join(' ')}`);
  // 下限（v1.9 の範囲）
  for (const k of ['families', 'techniques', 'options']) {
    const miss = MIN_AXES[k].filter(v => !ax[k].includes(v));
    if (miss.length) shape.push(`範囲の下限を割っている: axes.${k} に ${miss.map(v => JSON.stringify(v)).join('・')} が無い`);
  }
  if (ax.words.length < MIN_AXES.wordCount) shape.push(`範囲の下限を割っている: axes.words が ${ax.words.length}語（${MIN_AXES.wordCount}語以上）`);
  if (!ax.words.includes(NO_WORD)) shape.push(`axes.words に ${NO_WORD} が無い`);
  return { shape, comparable };
}

// 全件の比較（G1〜G3）。1組ずつ計算して比べ、結果を溜めない
function compare(gen, golden) {
  const { shape, comparable } = checkShape(gen, golden);
  const out = { shape, comparable, diff: [], diffEmpty: [], groups: 0, emptyGroups: 0 };
  if (!comparable) return out;
  const ax = golden.axes;
  for (const f of ax.families) for (const t of ax.techniques) {
    const row = golden.groups[groupKey(f, t)] || {};
    for (const o of ax.options) {
      out.groups++;
      if (row[o] !== groupDigest(gen, ax, f, t, o)) out.diff.push(groupName(f, t, o));
      if (f === '') {
        out.emptyGroups++;
        if (row[o] !== groupDigest(gen, ax, f, t, o, '')) out.diffEmpty.push(groupName(f, t, o));
      }
    }
  }
  return out;
}

// 範囲の照合（ハッシュは計算しない）。range = { families, techniques, options: {key: 定義}, words, seeds }
// 戻り値: 足りないもの・定義が違うものの配列（空なら OK）
function covers(golden, range) {
  const bad = [];
  const ax = golden && golden.axes;
  if (!golden || golden.schema !== SCHEMA || !ax || !golden.groups) return ['共通のゴールデンの形が違う（schema・axes・groups）'];
  for (const k of AXIS_KEYS) if (!Array.isArray(ax[k])) return [`共通のゴールデンに axes.${k} が無い`];
  const miss = (label, list, axis) => {
    const m = list.filter(v => !axis.includes(v));
    if (m.length) bad.push(`${label}が無い: ${m.slice(0, 5).map(v => JSON.stringify(v)).join('・')}${m.length > 5 ? ` ほか${m.length - 5}件` : ''}`);
  };
  miss('系統', range.families, ax.families);
  miss('技法', range.techniques, ax.techniques);
  miss('語', range.words, ax.words);
  miss('シード', range.seeds, ax.seeds);
  const okeys = Object.keys(range.options);
  miss('option', okeys, ax.options);
  okeys.forEach(o => {
    if (!(o in GOLDEN_OPTIONS)) bad.push(`option ${o} の定義がヘルパーに無い`);
    else if (!same(range.options[o], GOLDEN_OPTIONS[o])) bad.push(`option ${o} の定義がヘルパーと違う: ${JSON.stringify(range.options[o])} / ${JSON.stringify(GOLDEN_OPTIONS[o])}`);
  });
  let noVal = 0;
  const samples = [];
  for (const f of range.families) for (const t of range.techniques) for (const o of okeys) {
    const row = golden.groups[groupKey(f, t)];
    if (!row || !/^[0-9a-f]{16}$/.test(String(row[o]))) { noVal++; if (samples.length < 3) samples.push(groupName(f, t, o)); }
  }
  if (noVal) bad.push(`ゴールデンに値が無い組 ${noVal}件: ${samples.join(' ')}`);
  return bad;
}

// §4.2 の書式（groups の1キーを1行・axes の各配列も1行）。同じ中身からは同じバイト列
function format(golden) {
  const j = v => JSON.stringify(v);
  const ax = golden.axes;
  const lines = ['{'];
  lines.push(`  "schema": ${j(golden.schema)},`);
  lines.push(`  "schemaVersion": ${j(golden.schemaVersion)},`);
  lines.push(`  "paletteVersion": ${j(golden.paletteVersion)},`);
  lines.push(`  "fingerprint": ${j(golden.fingerprint)},`);
  lines.push(`  "digest": ${j(golden.digest)},`);
  lines.push('  "axes": {');
  AXIS_KEYS.forEach((k, i) => lines.push(`    ${j(k)}: ${j(ax[k])}${i < AXIS_KEYS.length - 1 ? ',' : ''}`));
  lines.push('  },');
  lines.push('  "groups": {');
  const keys = [];
  for (const f of ax.families) for (const t of ax.techniques) keys.push(groupKey(f, t));
  keys.forEach((k, i) => {
    const row = golden.groups[k];
    const body = ax.options.map(o => `${j(o)}: ${j(row[o])}`).join(', ');
    lines.push(`    ${j(k)}: {${body}}${i < keys.length - 1 ? ',' : ''}`);
  });
  lines.push('  }');
  lines.push('}');
  return lines.join('\n') + '\n';
}

// ゴールデンを組み立てて書く（§4.4 の安全装置は smoke_klk149 側で先に確かめる）
// opts = { paletteVersion, file? }。戻り値 { file, bytes, groups, golden }
function write(gen, opts) {
  const axes = axesOf(gen);
  const groups = {};
  let n = 0;
  for (const f of axes.families) for (const t of axes.techniques) {
    const row = {};
    for (const o of axes.options) { row[o] = groupDigest(gen, axes, f, t, o); n++; }
    groups[groupKey(f, t)] = row;
  }
  const golden = {
    schema: SCHEMA, schemaVersion: SCHEMA_VERSION, paletteVersion: opts.paletteVersion,
    fingerprint: gen.fingerprint, digest: DIGEST_NOTE, axes, groups,
  };
  const file = opts.file || GOLDEN_PATH;
  const text = format(golden);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return { file, bytes: Buffer.byteLength(text), groups: n, golden };
}

// tests/fixtures/klk138/baseline-v{major}.{minor}.json のうち版が最大のもの
function latestBaseline() {
  let best = null;
  for (const name of fs.readdirSync(BASELINE_DIR)) {
    const m = /^baseline-v(\d+)\.(\d+)\.json$/.exec(name);
    if (!m) continue;
    const v = [Number(m[1]), Number(m[2])];
    if (!best || v[0] > best.v[0] || (v[0] === best.v[0] && v[1] > best.v[1])) best = { v, name };
  }
  if (!best) throw new Error('ベースライン（tests/fixtures/klk138/baseline-v*.json）が無い');
  const file = path.join(BASELINE_DIR, best.name);
  const g = JSON.parse(fs.readFileSync(file, 'utf8')).generator;
  return { label: g.label, fingerprint: g.fingerprint, file };
}

// 新しい axes が古い axes を含むか（書き直しの安全装置 3）。戻り値は狭まったものの配列
function narrowed(oldAxes, newAxes) {
  const bad = [];
  if (!same(oldAxes.seeds, newAxes.seeds)) bad.push(`seeds が変わる ${JSON.stringify(oldAxes.seeds)} → ${JSON.stringify(newAxes.seeds)}`);
  for (const k of ['words', 'families', 'techniques', 'options']) {
    const m = (oldAxes[k] || []).filter(v => !newAxes[k].includes(v));
    if (m.length) bad.push(`${k} から ${m.map(v => JSON.stringify(v)).join('・')} が無くなる`);
  }
  return bad;
}

module.exports = {
  GOLDEN_PATH, SCHEMA, SCHEMA_VERSION, SIZE_LIMIT, NO_WORD, OPTIONS18, GOLDEN_OPTIONS, MIN_AXES,
  seedsOf, wordsOf, axesOf, groupDigest, groupName, load, checkShape, compare, covers, format, write,
  latestBaseline, narrowed,
};
