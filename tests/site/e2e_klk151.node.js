#!/usr/bin/env node
/*
 * KLK-151 実効果テスト（tester所有・Node.js標準＋ヘッドレス Chrome）
 *
 * 配色ジェネレーター（palette）の色の四角（.sw・3案×4色＝12個）にキーボードで移り、
 * 微調整の画面（モーダル）を開いて閉じると元の四角へ戻ること、OFF の入力欄に Tab が止まらないことを
 * **実際にキー・マウスを送って**確かめる（CSS の文字列ではなく画面の計算結果を見る）。
 *
 *   E1  Tab で12個の四角に見た目の順で届き、枠（--ink の outline＋白の inset）が出る
 *   E2  四角は button・読み上げ名は「{役割} {HEX} を微調整（{案名}）」
 *   E3  Enter で開く・× へフォーカス・背後は inert・モーダルは dialog で名前は見出し
 *   E4  Space で開く
 *   E5  開いている間は Tab・Shift+Tab がモーダルの中だけを回る
 *   E6  Esc で閉じると元の四角へ戻り枠が出る
 *   E7  × を Enter で閉じると元の四角へ戻る
 *   E8  微調整で四角が作り直されたあとも同じ案・同じ役割の四角へ戻る
 *   E9  マウスで開いて × で閉じる（枠は出ない）
 *   E10 マウスで開いて背景で閉じる（遅らせた戻し・枠は出ない）
 *   E11 render ではフォーカスを奪わない（チップの矢印キー・マウス）
 *   E12 フォーカス中にマウスを重ねても枠は濃い線のまま／別の四角のホバーは今のまま
 *   E13 強制色モード（模擬）でも枠が残る
 *   E14 フォーカスの無いときの見た目が今と同じ（計算値）
 *   E15 OFF のとき入力欄・プリセット11か所は disabled で Tab が止まらない
 *   E16 ON にすると使え、OFF に戻すと使用不可に戻る（背景・基準・アクセント）
 *   E17 共有 URL の復元・リセットでも正しく切り替わる
 *
 * ★キー入力は必ず CDP の Input.dispatchKeyEvent で送る。dispatchEvent の合成イベントでは
 *   :focus-visible が立たない。マウスは座標で押すので、先に scrollIntoView してから中心を取る。
 *
 * 実行: KLK_E2E_CHROME=<chrome のパス> node tests/site/e2e_klk151.node.js
 * 終了コード: 0=全PASS / 1=FAILあり / 2=ハーネス異常 / 3=環境理由でSKIP
 *   （Chrome 無し・起動できない・Node 22 未満・ポート確保不可）
 * 一時プロファイルは finally で必ず消す（try の中で process.exit しない）。
 */
'use strict';
const { spawn } = require('node:child_process');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', '..');
const CHROME = process.env.KLK_E2E_CHROME
  || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
    .find(p => fs.existsSync(p));
if (!CHROME || !fs.existsSync(CHROME)) { console.log('SKIP: ヘッドレス Chrome が見つかりません'); process.exit(3); }
if (typeof WebSocket === 'undefined') { console.log('SKIP: この Node には標準の WebSocket がありません（Node 22 以上が必要）'); process.exit(3); }

const PAGE_BASE = pathToFileURL(path.join(ROOT, 'palette', 'index.html')).href;
const PAGE_URL = PAGE_BASE + '?c=gold';
const RING = { style: 'solid', width: '2px', color: 'rgb(31, 41, 51)', offset: '-2px', shadow: 'rgb(255, 255, 255) 0px 0px 0px 4px inset' };
const HOVER = { style: 'solid', width: '2px', color: 'rgba(0, 0, 0, 0.25)', offset: '-2px', shadow: 'none' };
const OFF_IDS = ['basePick', 'baseHex', 'accentPick', 'accentHex', 'bgPick', 'bgHex'];
const MODAL_ORDER = ['edClose', 'edHex', 'edH', 'edS', 'edL', 'edCopy', 'edReset'];

const sleep = ms => new Promise(r => setTimeout(r, ms));
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer(); s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}
async function waitHttp(url, dead, tries = 60) {
  for (let i = 0; i < tries; i++) {
    if (dead()) return false;
    try { const r = await fetch(url); if (r.ok) return true; } catch {}
    await sleep(150);
  }
  return false;
}

// ---- CDP 最小クライアント（e2e_klk150 の流儀・接続待ちに上限を置く） -----------
function openWs(ws, ms = 20000) {
  return new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('CDP の WebSocket が ' + ms + 'ms で開きませんでした')), ms);
    ws.addEventListener('open', () => { clearTimeout(to); res(); });
    ws.addEventListener('error', () => { clearTimeout(to); rej(new Error('CDP の WebSocket でエラー')); });
    ws.addEventListener('close', () => { clearTimeout(to); rej(new Error('CDP の WebSocket が閉じられました')); });
  });
}
function cdpClient(ws) {
  let id = 0; const pend = new Map();
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
  });
  return (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
}
// about:blank を掴まないよう、目的のパスに居て読み終わったことまで確かめる（palette は URL を書き換えるのでクエリは見ない）
async function waitLoaded(send, url, tries = 80) {
  const bare = s => String(s).split('#')[0].split('?')[0];
  const want = bare(url);
  for (let i = 0; i < tries; i++) {
    const r = await send('Runtime.evaluate', { expression: 'JSON.stringify({h: location.href, s: document.readyState})', returnByValue: true });
    try {
      const v = JSON.parse(r.result.value);
      if (v.s === 'complete' && v.h !== 'about:blank' && bare(v.h) === want) return true;
    } catch {}
    await sleep(100);
  }
  throw new Error('ページが読み終わりませんでした: ' + url);
}

// ---- ページ内で使う測り方 ------------------------------------------------------
const PROBE = `
window.__klk151 = {
  n: 0,
  desc(a) {
    a = a === undefined ? document.activeElement : a;
    if (!a || a === document.body || a === document.documentElement) return { body: true, kid: null };
    if (!a.__kid) a.__kid = ++this.n;
    const cs = getComputedStyle(a);
    const sw = a.classList.contains('sw');
    return { body: false, kid: a.__kid, tag: a.tagName, id: a.id || '', sw,
      p: sw ? +a.dataset.p : null, r: sw ? +a.dataset.r : null,
      sendGen: a.classList.contains('send-gen') ? +a.dataset.p : null,
      preset: !!a.closest('#bgPresets'),
      inModal: !!a.closest('#editor'), inBehind: !!a.closest('body > header, body > .wrap'),
      fv: a.matches(':focus-visible'), mark: a.__klk151mark === 1,
      chipGroup: a.parentElement && a.parentElement.classList.contains('chip') ? (a.closest('[id]') || {}).id || '' : null,
      value: a.value, name: a.name || '',
      style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, offset: cs.outlineOffset, shadow: cs.boxShadow,
      aria: a.getAttribute('aria-label') };
  },
  sw(p, r) { return document.querySelector('#output .sw[data-p="' + p + '"][data-r="' + r + '"]'); },
  state() {
    return { open: !document.getElementById('editor').hidden,
      inertH: document.querySelector('body > header').inert, inertW: document.querySelector('body > .wrap').inert,
      title: document.getElementById('edTitle').textContent };
  },
  shadows() { return [...document.querySelectorAll('#output .sw')].map(s => getComputedStyle(s).boxShadow); },
  offState() {
    const o = {};
    for (const id of ${JSON.stringify(OFF_IDS)}) o[id] = document.getElementById(id).disabled;
    o.presets = [...document.querySelectorAll('#bgPresets button')].map(b => b.disabled);
    return o;
  },
};
'ok'`;

const results = [];
const check = (name, ok, detail) => results.push([name, ok === 'skip' ? 'skip' : !!ok, detail || '']);
const ringOk = m => m && !m.body && m.style === RING.style && m.width === RING.width && m.color === RING.color
  && m.offset === RING.offset && m.shadow === RING.shadow;
const ringStr = m => m ? JSON.stringify({ tag: m.tag, id: m.id, p: m.p, r: m.r, fv: m.fv, style: m.style, width: m.width, color: m.color, offset: m.offset, shadow: m.shadow }) : 'null';
const at = (m, p, r) => m && m.sw && m.p === p && m.r === r;

async function main(state) {
  let debugPort;
  try { debugPort = await freePort(); } catch { state.skip = '空きポートが取れません'; return; }
  state.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'klk151-chrome-'));
  let spawnErr = null;
  state.chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1280,1000',
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${state.profile}`, 'about:blank'], { stdio: 'ignore' });
  state.chrome.on('error', e => { spawnErr = e; });
  const up = await waitHttp(`http://127.0.0.1:${debugPort}/json/version`, () => !!spawnErr);
  if (spawnErr) { state.skip = 'Chrome を起動できません: ' + (spawnErr.message || spawnErr); state.chrome = null; return; }
  if (!up) throw new Error('Chrome CDP が起きない');

  const t = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  state.ws = new WebSocket(t.webSocketDebuggerUrl);
  await openWs(state.ws);
  const send = cdpClient(state.ws);
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable'); await send('Accessibility.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('evaluate 失敗: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  };
  const KEYS = {
    Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
    Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
    Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
    Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  };
  const key = async (k, modifiers = 0) => {
    const def = { ...KEYS[k], modifiers };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...def });
    const u = { ...def }; delete u.text;
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...u });
    await sleep(50);
  };
  const mouseAt = async (x, y, press = true) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    if (press) {
      const base = { x, y, button: 'left', clickCount: 1 };
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
    }
    await sleep(50);
  };
  const centerOf = selector => ev(`(() => { const s = document.querySelector(${JSON.stringify(selector)});
    s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const click = async (selector, press = true) => { const b = await centerOf(selector); await mouseAt(b.x, b.y, press); };
  const swSel = (p, r) => `#output .sw[data-p="${p}"][data-r="${r}"]`;
  const fresh = async (url = PAGE_URL, openAll = false) => {
    await send('Page.navigate', { url });
    await waitLoaded(send, url);
    if (openAll) await ev(`document.querySelectorAll('details').forEach(d => d.open = true); 'ok'`);
    await ev(PROBE);
    await sleep(50);
  };
  const cur = () => ev('window.__klk151.desc()');
  const st = () => ev('window.__klk151.state()');
  // Tab を送り、pred を満たす要素で止まる
  const tabTo = async (pred, max = 400) => {
    for (let i = 0; i < max; i++) { await key('Tab'); const m = await cur(); if (pred(m)) return m; }
    return null;
  };
  // 先頭から一巡（最初に乗った要素へ戻るまで）。止まった先を順に返す
  const tabCycle = async (max = 400) => {
    const seq = []; let first = null;
    for (let i = 0; i < max; i++) {
      await key('Tab');
      const m = await cur();
      if (m.body) continue;
      if (first === null) first = m.kid; else if (m.kid === first) break;
      seq.push(m);
    }
    return seq;
  };
  const axOf = async selector => {
    const { root } = await send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const r = await send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    const n = r.nodes.find(x => !x.ignored) || r.nodes[0];
    return { role: n && n.role && n.role.value, name: n && n.name && n.name.value };
  };
  const planName = p => ev(`document.querySelectorAll('#output .pattern')[${p}].querySelector('.pattern-head b').textContent`);

  // ---- E1: Tab で12個に届く ------------------------------------------------------
  await fresh();
  {
    const seq = await tabCycle();
    const sws = seq.map((m, i) => [m, seq[i - 1]]).filter(([m]) => m.sw);
    const order = sws.map(([m]) => `(${m.p},${m.r})`);
    const want = []; for (let p = 0; p < 3; p++) for (let r = 0; r < 4; r++) want.push(`(${p},${r})`);
    const badPrev = sws.filter(([m, prev]) => m.r === 0 && !(prev && prev.sendGen === m.p)).map(([m]) => m.p);
    const badRing = sws.filter(([m]) => !ringOk(m) || !m.fv).map(([m]) => ringStr(m));
    check('E1 ★Tab で12個の四角に見た目の順で届き、乗った四角はすべて :focus-visible で枠が期待どおり',
      order.join('') === want.join('') && badPrev.length === 0 && badRing.length === 0,
      `止まり先=${seq.length} 四角の順=${order.join('')} 直前が［モック生成画面へ送る］でない案=${JSON.stringify(badPrev)} 枠の不一致=${badRing.slice(0, 2).join(' / ')}`);
  }

  // ---- E2: 名前と役割 ------------------------------------------------------------
  {
    const info = await ev(`[...document.querySelectorAll('#output .sw')].map(s => ({ tag: s.tagName, type: s.type,
      p: +s.dataset.p, r: +s.dataset.r, role: s.querySelector('.role').textContent, hex: s.querySelector('.hex').textContent,
      plan: s.closest('.pattern').querySelector('.pattern-head b').textContent }))`);
    const bad = [];
    for (const s of info) {
      const ax = await axOf(swSel(s.p, s.r));
      const want = `${s.role} ${s.hex} を微調整（${s.plan}）`;
      if (s.tag !== 'BUTTON' || s.type !== 'button' || ax.role !== 'button' || ax.name !== want) bad.push({ ...s, ax, want });
    }
    check('E2 ★12個とも button（type=button）・AX の role が button・名前が「{役割} {HEX} を微調整（{案名}）」',
      info.length === 12 && bad.length === 0, `個数=${info.length} 不一致=${JSON.stringify(bad.slice(0, 2))}`);
  }

  // ---- E3: Enter で開く ------------------------------------------------------------
  await fresh();
  {
    const on = await tabTo(m => at(m, 1, 2));
    await key('Enter');
    const s = await st(); const m = await cur();
    const name1 = await planName(1);
    const ax = await axOf('#editor .editor');
    check('E3 ★Enter で開き、見出しは「アクセントカラーを調整（案名）」・× に :focus-visible・背後は inert・dialog で名前は見出し',
      on && s.open && s.title === `アクセントカラーを調整（${name1}）` && m.id === 'edClose' && m.fv && s.inertH && s.inertW
        && ax.role === 'dialog' && ax.name === s.title,
      `state=${JSON.stringify(s)} focus=${m.id} fv=${m.fv} ax=${JSON.stringify(ax)}`);

    // ---- E4: Esc → 隣へ → Space ----------------------------------------------------
    await key('Escape');
    await key('Tab');
    const n = await cur();
    await key('Space');
    const s4 = await st(); const m4 = await cur();
    check('E4 ★Space で開く（Esc のあと Tab で隣の (1,3) へ移り Space → 見出しが「背景カラーを調整（案名）」・× へフォーカス）',
      at(n, 1, 3) && s4.open && s4.title === `背景カラーを調整（${name1}）` && m4.id === 'edClose',
      `移った先=${ringStr(n)} state=${JSON.stringify(s4)} focus=${m4.id}`);

    // ---- E5: モーダルの中だけを回る -------------------------------------------------
    const fw = [], bw = [], leaked = [];
    for (let i = 0; i < 20; i++) { await key('Tab'); const x = await cur(); if (!x.body && !x.inModal) leaked.push(x.id || x.tag); if (x.inBehind) leaked.push('behind'); fw.push(x.body ? 'BODY' : x.id); }
    for (let i = 0; i < 20; i++) { await key('Tab', 8); const x = await cur(); if (!x.body && !x.inModal) leaked.push(x.id || x.tag); if (x.inBehind) leaked.push('behind'); bw.push(x.body ? 'BODY' : x.id); }
    const fwIds = fw.filter(x => x !== 'BODY').join(',');
    check('E5 ★開いている間、Tab・Shift+Tab は #editor の中か body だけ（背後へ出ない）・Tab の順は × → HEX → H → S → L → コピー → 元に戻す',
      leaked.length === 0 && fwIds.includes(MODAL_ORDER.join(',')),
      `Tab=${fw.join(',')} Shift+Tab=${bw.join(',')} 漏れ=${JSON.stringify(leaked)}`);
  }

  // ---- E6: Esc で閉じて戻る -----------------------------------------------------------
  await fresh();
  {
    await tabTo(m => at(m, 1, 2));
    await key('Enter');
    const opened = (await st()).open;
    await key('Escape');
    const s = await st(); const m = await cur();
    check('E6 ★Esc で閉じると inert が外れ、元の四角 (1,2) へ戻って枠が出る',
      opened && !s.open && !s.inertH && !s.inertW && at(m, 1, 2) && m.fv && ringOk(m),
      `state=${JSON.stringify(s)} focus=${ringStr(m)}`);

    // ---- E7: × を Enter で閉じて戻る ----------------------------------------------------
    await key('Enter');
    const s7a = await st(); const m7a = await cur();
    await key('Enter');
    const s7 = await st(); const m7 = await cur();
    check('E7 ★× を Enter で押して閉じると、元の四角 (1,2) へ戻って枠が出る',
      s7a.open && m7a.id === 'edClose' && !s7.open && !s7.inertH && !s7.inertW && at(m7, 1, 2) && m7.fv && ringOk(m7),
      `開いたとき=${m7a.id} state=${JSON.stringify(s7)} focus=${ringStr(m7)}`);
  }

  // ---- E8: 微調整のあとも戻る --------------------------------------------------------
  await fresh();
  {
    const before = await ev(`(() => { const s = window.__klk151.sw(0, 1); s.__klk151mark = 1; window.__klk151old = s;
      return s.querySelector('.hex').textContent; })()`);
    await tabTo(m => at(m, 0, 1));
    await key('Enter');
    await key('Tab'); await key('Tab');
    const onH = await cur();
    await key('ArrowRight'); await key('ArrowRight');
    const mid = await ev(`({ conn: window.__klk151old.isConnected, hex: window.__klk151.sw(0, 1).querySelector('.hex').textContent })`);
    await key('Escape');
    const m = await cur();
    check('E8 ★微調整で四角が作り直されても、Esc で同じ案・同じ役割の新しい四角 (0,1) へ戻り、名前の HEX も新しい値',
      onH.id === 'edH' && !mid.conn && mid.hex !== before && at(m, 0, 1) && !m.mark && m.fv
        && typeof m.aria === 'string' && m.aria.startsWith(`サブ ${mid.hex} を微調整`),
      `H に居た=${onH.id} 前=${before} 後=${mid.hex} 元の要素が残る=${mid.conn} focus=${ringStr(m)} mark=${m.mark} aria=${m.aria}`);
  }

  // ---- E9: マウスで開いて × で閉じる ---------------------------------------------------
  await fresh();
  {
    await click(swSel(2, 0));
    const s1 = await st(); const m1 = await cur();
    await click('#edClose');
    const s = await st(); const m = await cur();
    const sh = await ev('window.__klk151.shadows()');
    check('E9 ★マウスで開くと × にフォーカスするが枠は出ず、× をマウスで押すと (2,0) へ戻り枠は出ない',
      s1.open && m1.id === 'edClose' && !m1.fv && !s.open && at(m, 2, 0) && !m.fv && sh.every(x => x === 'none'),
      `開いたとき=${m1.id}/fv=${m1.fv} state=${JSON.stringify(s)} focus=${ringStr(m)} 影=${JSON.stringify([...new Set(sh)])}`);
  }

  // ---- E10: マウスで開いて背景で閉じる ------------------------------------------------
  await fresh();
  {
    await click(swSel(2, 1));
    const s1 = await st();
    await mouseAt(5, 5);
    await sleep(100);   // setTimeout(0) の戻しを待つ
    const s = await st(); const m = await cur();
    const sh = await ev('window.__klk151.shadows()');
    check('E10 ★マウスで開いて背景 (5,5) を押すと閉じ、inert が外れ、(2,1) へ戻って枠は出ない',
      s1.open && !s.open && !s.inertH && !s.inertW && at(m, 2, 1) && !m.fv && sh.every(x => x === 'none'),
      `state=${JSON.stringify(s)} focus=${ringStr(m)} 影=${JSON.stringify([...new Set(sh)])}`);
  }

  // ---- E11: render ではフォーカスを奪わない --------------------------------------------
  await fresh(PAGE_URL, true);
  {
    const first = await tabTo(m => m.chipGroup === 'tones');
    await key('ArrowRight');
    await sleep(100);
    const m = await cur();
    const target = '#tones .chip:nth-of-type(3) > input + span';
    const tv = await ev(`document.querySelector(${JSON.stringify(target)}).previousElementSibling.value`);
    await click(target);
    await sleep(100);
    const m2 = await cur();
    check('E11 ★チップで ArrowRight（render が走る）してもフォーカスはそのチップの input、マウスでチップを押しても四角へ飛ばない',
      first && m.chipGroup === 'tones' && m.value !== first.value && !m.sw && m2.chipGroup === 'tones' && m2.value === tv && !m2.sw,
      `前=${first && first.value} 矢印後=${m.tag}/${m.chipGroup}/${m.value} マウス後=${m2.tag}/${m2.chipGroup}/${m2.value}（期待 ${tv}）`);
  }

  // ---- E12: ホバーとの重なり ------------------------------------------------------------
  await fresh();
  {
    await tabTo(m => at(m, 0, 0));
    await click(swSel(0, 0), false);
    const m = await cur();
    await click(swSel(0, 2), false);
    const h = await ev(`window.__klk151.desc(window.__klk151.sw(0, 2))`);
    const m2 = await cur();
    check('E12 ★フォーカス中の四角にマウスを重ねても枠は濃い線と白のまま／フォーカスの無い四角のホバーは今のまま（rgba(0,0,0,.25)・影なし）',
      at(m, 0, 0) && ringOk(m) && at(m2, 0, 0) && h.style === HOVER.style && h.width === HOVER.width && h.color === HOVER.color
        && h.offset === HOVER.offset && h.shadow === HOVER.shadow,
      `重ねたとき=${ringStr(m)} 別の四角=${ringStr(h)}`);
  }

  // ---- E14: フォーカスの無いときの見た目 ------------------------------------------------
  await fresh();
  {
    await mouseAt(5, 5, false);
    const r = await ev(`(() => {
      const sws = [...document.querySelectorAll('#output .sw')];
      const bad = [];
      for (const s of sws) {
        const c = getComputedStyle(s), ro = getComputedStyle(s.querySelector('.role')), hx = getComputedStyle(s.querySelector('.hex'));
        const W = s.closest('.swatches').getBoundingClientRect().width, b = s.getBoundingClientRect();
        const got = { bw: c.borderTopWidth, rad: c.borderTopLeftRadius, mt: c.marginTop, pt: c.paddingTop, d: c.display,
          fd: c.flexDirection, jc: c.justifyContent, cur: c.cursor, os: c.outlineStyle, sh: c.boxShadow,
          rfs: ro.fontSize, rfw: ro.fontWeight, hfs: hx.fontSize, hfw: hx.fontWeight, mono: hx.fontFamily.includes('ui-monospace'),
          wOk: Math.abs(b.width - W / 4) <= 1, hOk: Math.abs(b.height - b.width * 2 / 3) <= 1 };
        const want = { bw: '0px', rad: '0px', mt: '0px', pt: '10px', d: 'flex', fd: 'column', jc: 'flex-end', cur: 'pointer',
          os: 'none', sh: 'none', rfs: '11px', rfw: '600', hfs: '12px', hfw: '400', mono: true, wOk: true, hOk: true };
        // justify-content: flex-end は Chrome 158 では計算値が flow-end と出る（div でも同じ・見た目は同じ）
        if (got.jc === 'flow-end') got.jc = 'flex-end';
        for (const k in want) if (got[k] !== want[k]) bad.push(s.dataset.p + ',' + s.dataset.r + ':' + k + '=' + got[k]);
      }
      return { n: sws.length, active: document.activeElement === document.body, bad };
    })()`);
    check('E14 ★フォーカスの無いときの四角の見た目が今と同じ（枠線・角丸・余白・並び・字体・大きさの計算値）',
      r.n === 12 && r.active && r.bad.length === 0, `個数=${r.n} body にフォーカス=${r.active} 不一致=${JSON.stringify(r.bad.slice(0, 5))}`);
  }

  // ---- E15: OFF の欄に Tab が止まらない ------------------------------------------------
  await fresh(PAGE_URL, true);
  {
    const off = await ev('window.__klk151.offState()');
    const allDis = OFF_IDS.every(id => off[id]) && off.presets.length === 5 && off.presets.every(Boolean);
    const seq = await tabCycle();
    const hitOff = seq.filter(m => OFF_IDS.includes(m.id) || m.preset).map(m => m.id || 'preset');
    const toggles = ['useBase', 'useAccent', 'useBg'].filter(id => seq.some(m => m.id === id));
    check('E15 ★既定（3つとも OFF）で11か所が disabled、Tab の一巡で一度も乗らない。ON/OFF の checkbox には乗る',
      allDis && hitOff.length === 0 && toggles.length === 3,
      `disabled=${JSON.stringify(off)} 止まり先=${seq.length} 乗ったOFF欄=${JSON.stringify(hitOff)} checkbox=${JSON.stringify(toggles)}`);
  }

  // ---- E16: ON にすると使え、OFF に戻すと使用不可 ---------------------------------------
  {
    const cases = [
      { toggle: 'useBg', ids: ['bgPick', 'bgHex'], presets: true },
      { toggle: 'useBase', ids: ['basePick', 'baseHex'], presets: false },
      { toggle: 'useAccent', ids: ['accentPick', 'accentHex'], presets: false },
    ];
    const detail = [];
    let ok = true;
    for (const c of cases) {
      await fresh(PAGE_URL, true);
      const on1 = await tabTo(m => m.id === c.toggle);
      await key('Space');
      const s1 = await ev('window.__klk151.offState()');
      const others = OFF_IDS.filter(id => !c.ids.includes(id));
      const enabledOk = c.ids.every(id => !s1[id]) && others.every(id => s1[id])
        && s1.presets.every(d => d === !c.presets);
      const seq = await tabCycle();
      const reached = new Set(seq.map(m => m.preset ? 'preset' : m.id));
      const nPreset = seq.filter(m => m.preset).length;
      const reachOk = c.ids.every(id => reached.has(id)) && (c.presets ? nPreset === 5 : nPreset === 0)
        && others.every(id => !reached.has(id));
      const on2 = await tabTo(m => m.id === c.toggle);
      await key('Space');
      const s2 = await ev('window.__klk151.offState()');
      const backOk = OFF_IDS.every(id => s2[id]) && s2.presets.every(Boolean);
      const thisOk = !!on1 && !!on2 && enabledOk && reachOk && backOk;
      ok = ok && thisOk;
      detail.push(`${c.toggle}: ON後=${JSON.stringify(s1)} Tabで乗った=${c.ids.filter(id => reached.has(id)).join('+')}・プリセット${nPreset} OFF後すべてdisabled=${backOk}${thisOk ? '' : ' ←NG'}`);
    }
    check('E16 ★checkbox を Space で ON にするとその欄（背景は2＋プリセット5・基準とアクセントは各2）が使え Tab で乗れる。もう一度 Space で使用不可に戻る',
      ok, detail.join(' / '));
  }

  // ---- E17: URL 復元・リセット ------------------------------------------------------
  {
    const url = PAGE_BASE + '?c=gold&bg=f2e9d8&base=3b6ef6';
    await fresh(url, true);
    const r = await ev(`({ useBg: document.getElementById('useBg').checked, useBase: document.getElementById('useBase').checked,
      useAccent: document.getElementById('useAccent').checked, bgHex: document.getElementById('bgHex').value, off: window.__klk151.offState() })`);
    const o = r.off;
    const restoreOk = r.useBg && r.useBase && !r.useAccent && r.bgHex.toLowerCase() === '#f2e9d8'
      && !o.bgPick && !o.bgHex && o.presets.length === 5 && o.presets.every(d => !d) && !o.basePick && !o.baseHex
      && o.accentPick && o.accentHex;
    await click('#reset');
    const o2 = await ev('window.__klk151.offState()');
    const resetOk = OFF_IDS.every(id => o2[id]) && o2.presets.length === 5 && o2.presets.every(Boolean);
    check('E17 ★共有 URL（bg・base 指定）を開くとその欄が使え、アクセントは使用不可。［リセット］で11か所すべて使用不可',
      restoreOk && resetOk, `復元=${JSON.stringify(r)} リセット後=${JSON.stringify(o2)}`);
  }

  // ---- E13: 強制色モード（最後に行う。模擬はこのタブに残るため） -----------------------
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
  await fresh();
  const forced = await ev(`matchMedia('(forced-colors: active)').matches`);
  if (!forced) {
    check('E13 強制色モードの模擬がこの Chrome では効かない（E13 だけ SKIP）', 'skip');
  } else {
    const m = await tabTo(x => x.sw);
    check('E13 ★強制色モードでも四角の枠が残る（solid・2px。色はシステムの色なので見ない）',
      m && m.style === 'solid' && m.width === '2px' && m.fv, ringStr(m));
  }
  await send('Emulation.setEmulatedMedia', { features: [] });
}

(async () => {
  const state = { chrome: null, profile: null, ws: null, skip: null };
  let code = 0;
  try {
    await main(state);
  } catch (e) {
    console.error('[HARNESS ERROR] ' + (e && e.stack || e));
    code = 2;
  } finally {
    try { state.ws && state.ws.close(); } catch {}
    if (state.chrome) {
      const gone = new Promise(r => { state.chrome.once('exit', r); setTimeout(r, 5000); });
      try { state.chrome.kill(); } catch {}
      await gone;
    }
    if (state.profile) { try { fs.rmSync(state.profile, { recursive: true, force: true }); } catch {} }
  }
  if (code === 2) process.exit(2);
  if (state.skip) { console.log('SKIP: ' + state.skip); process.exit(3); }
  let failed = 0;
  console.log('KLK-151 実効果（ヘッドレス Chrome・色の四角のキーボード操作と OFF の欄）');
  for (const [name, ok, detail] of results) {
    if (ok === false) failed++;
    const tag = ok === 'skip' ? 'SKIP' : ok ? 'PASS' : 'FAIL';
    console.log(`[${tag}] ${name}${detail ? '\n        ' + detail : ''}`);
  }
  console.log(`${results.length} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
