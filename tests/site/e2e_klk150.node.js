#!/usr/bin/env node
/*
 * KLK-150 実効果テスト（tester所有・Node.js標準＋ヘッドレス Chrome）
 *
 * 配色ジェネレーター（palette）の選択肢のチップに、キーボードで移ったときだけ枠が出ることを
 * **実際にキー・マウスを送って**確かめる（CSS の文字列ではなく画面の計算結果を見る）。
 *
 *   E1 Tab で最初のチップに入ると枠（solid・2px・rgb(59, 110, 246)・offset 2px）が出る
 *   E2 radio のチップで ArrowRight → 選択が隣へ移り枠も移る（前のチップの枠は消える）
 *   E3 選択中（黒地）のチップでも枠が出て、枠と黒地のコントラスト比が 3:1 以上
 *   E4 先頭から Tab で一巡し、全種別（10欄）のチップで枠が出る。言葉の checkbox は全語に乗る
 *   E5 checkbox のチップで Space → checked が切り替わり枠は出たまま
 *   E6 マウスで押したときは枠が出ない。続けて ArrowRight を押すと出る
 *   E7 強制色モード（forced-colors: active の模擬）でも枠が残る（線の種類と太さ）
 *   E8 マウスの見た目は今と同じ（transition は背景・文字色・枠線の色の3つ・0.15s）
 *
 * ★キー入力は必ず CDP の Input.dispatchKeyEvent で送る。dispatchEvent の合成イベントでは
 *   :focus-visible が立たない。キー入力のあと 50ms で測る（0.15 秒より短い）ので、
 *   transition が outline を含むと途中の色になって落ちる（退行の検知）。
 *
 * 実行: KLK_E2E_CHROME=<chrome のパス> node tests/site/e2e_klk150.node.js
 * 終了コード: 0=全PASS / 1=FAILあり / 2=ハーネス異常 / 3=環境理由でSKIP（Chrome 無し・Node 22 未満・ポート確保不可）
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

const PAGE_URL = pathToFileURL(path.join(ROOT, 'palette', 'index.html')).href + '?c=gold';
const WANT = { style: 'solid', width: '2px', color: 'rgb(59, 110, 246)', offset: '2px' };
const INK = 'rgb(31, 41, 51)';
// 欄の見分け（#metallicVariant は #colorfam の中にあるので先に見る）
const GROUPS = ['#metallicVariant', '#colorfam', '#accentfam', '#tones', '#family', '#keywords', '#technique', '#dispmode', '#outputTools'];

const sleep = ms => new Promise(r => setTimeout(r, ms));
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer(); s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}
async function waitHttp(url, tries = 60) {
  for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return true; } catch {} await sleep(150); }
  return false;
}

// ---- CDP 最小クライアント（e2e_klk116 の流儀・接続待ちに上限を置く） -----------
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

// ---- コントラスト比（WCAG の式） ------------------------------------------------
function rgbOf(s) { const m = String(s).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); return m ? [+m[1], +m[2], +m[3]] : null; }
function lum([r, g, b]) {
  const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

// ---- ページ内で使う測り方 ------------------------------------------------------
const PROBE = `
window.__klk150 = {
  groups: ${JSON.stringify(GROUPS)},
  cur() {
    const a = document.activeElement;
    if (!a || a.tagName !== 'INPUT' || !a.parentElement || !a.parentElement.classList.contains('chip')) {
      return { chip: false, tag: a ? a.tagName : null };
    }
    const sp = a.nextElementSibling;
    const cs = getComputedStyle(sp);
    let group = null;
    for (const g of this.groups) { if (a.closest(g)) { group = g; break; } }
    if (group === '#keywords') group = a.type === 'checkbox' ? '#keywords:checkbox' : '#keywords:radio';
    return { chip: true, group, type: a.type, name: a.name, value: a.value, checked: a.checked,
      fv: a.matches(':focus-visible'),
      style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, offset: cs.outlineOffset,
      bg: cs.backgroundColor, fg: cs.color, border: cs.borderTopColor };
  },
  outlined() {
    return [...document.querySelectorAll('.chip > input + span')]
      .filter(s => getComputedStyle(s).outlineStyle !== 'none').map(s => s.textContent.trim());
  },
};
'ok'`;

const results = [];
const check = (name, ok, detail) => results.push([name, ok === 'skip' ? 'skip' : !!ok, detail || '']);
const ringOk = m => m && m.chip && m.style === WANT.style && m.width === WANT.width && m.color === WANT.color && m.offset === WANT.offset;
const ringStr = m => m ? JSON.stringify({ group: m.group, value: m.value, fv: m.fv, style: m.style, width: m.width, color: m.color, offset: m.offset }) : 'null';

(async () => {
  let chrome, profile, ws;
  try {
    let debugPort;
    try { debugPort = await freePort(); } catch { console.log('SKIP: 空きポートが取れません'); process.exit(3); }
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'klk150-chrome-'));
    chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1280,1000',
      `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
    if (!await waitHttp(`http://127.0.0.1:${debugPort}/json/version`)) throw new Error('Chrome CDP が起きない');

    const t = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
    ws = new WebSocket(t.webSocketDebuggerUrl);
    await openWs(ws);
    const send = cdpClient(ws);
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    const ev = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('evaluate 失敗: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
      return r.result.value;
    };
    const key = async (k) => {
      const def = {
        Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
        ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
        Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
      }[k];
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...def });
      const up = { ...def }; delete up.text;
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...up });
      await sleep(50);   // ★0.15 秒より短い。枠が transition で遅れて出たら落ちる
    };
    const click = async (selector) => {
      const box = await ev(`(() => { const s = document.querySelector(${JSON.stringify(selector)});
        s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const base = { x: box.x, y: box.y, button: 'left', clickCount: 1 };
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
      await sleep(50);
    };
    // 新しく開き直し、全 details を開いて測り方を入れる（画面の状態づくり）
    const fresh = async () => {
      await send('Page.navigate', { url: PAGE_URL });
      await waitLoaded(send, PAGE_URL);
      await ev(`document.querySelectorAll('details').forEach(d => d.open = true); 'ok'`);
      await ev(PROBE);
      await sleep(50);
    };
    const cur = () => ev('window.__klk150.cur()');
    const tabToChip = async (pred, max = 400) => {
      for (let i = 0; i < max; i++) {
        await key('Tab');
        const m = await cur();
        if (m.chip && (!pred || pred(m))) return m;
      }
      return null;
    };

    // ---- E4: 先頭から Tab で一巡 ---------------------------------------------------
    await fresh();
    const outputShown = await ev(`!document.getElementById('outputTools').hidden`);
    const mvShown = await ev(`!document.getElementById('metallicVariant').hidden`);
    const nCheckbox = await ev(`document.querySelectorAll('#keywords .chip input[type=checkbox]').length`);
    const seen = new Map();
    const badRings = [];
    const cbSeen = new Set();
    let lastKey = null, repeats = 0;
    for (let i = 0; i < 400; i++) {
      await key('Tab');
      const m = await cur();
      if (!m.chip) continue;
      const k = m.group + '|' + m.name + '|' + m.value;
      if (k === lastKey && ++repeats > 2) break;
      lastKey = k;
      seen.set(m.group, (seen.get(m.group) || 0) + 1);
      if (m.type === 'checkbox') cbSeen.add(m.value);
      if (!ringOk(m) || !m.fv) badRings.push(ringStr(m));
    }
    const wantGroups = ['#colorfam', '#metallicVariant', '#accentfam', '#tones', '#family', '#keywords:radio', '#keywords:checkbox', '#technique', '#dispmode', '#outputTools'];
    const missing = wantGroups.filter(g => !seen.has(g));
    check('E4 ★Tab で一巡し、全種別のチップで枠が出る（10欄すべてに到達・乗ったチップ全部が期待どおり）',
      missing.length === 0 && badRings.length === 0 && mvShown && outputShown,
      `到達=${JSON.stringify([...seen])} 未到達=${JSON.stringify(missing)} 金属の色味=${mvShown} コピー形式=${outputShown} 不一致=${badRings.slice(0, 3).join(' / ')}`);
    check('E4b 言葉の checkbox はすべてに Tab で乗り、枠が出る',
      nCheckbox === 34 && cbSeen.size === nCheckbox, `checkbox=${nCheckbox} 到達=${cbSeen.size}`);

    // ---- E1・E2・E3: Tab → 矢印キー → 選択中の黒地 -----------------------------------
    await fresh();
    const m1 = await tabToChip();
    check('E1 ★Tab で最初のチップに入ると枠が出る（50ms で期待の色・:focus-visible）',
      ringOk(m1) && m1.fv, ringStr(m1));
    const first = await tabToChip(m => m.group === '#tones');
    const firstValue = first && first.value;
    await key('ArrowRight');
    const m2 = await cur();
    const outlined2 = await ev('window.__klk150.outlined()');
    check('E2 ★radio で ArrowRight → 選択が隣へ移り、枠も移る（前のチップの枠は消える）',
      first && m2.chip && m2.group === '#tones' && m2.value !== firstValue && m2.checked && ringOk(m2) && m2.fv
        && outlined2.length === 1,
      `前=${firstValue} 今=${ringStr(m2)} checked=${m2.checked} 枠のあるチップ=${JSON.stringify(outlined2)}`);
    // 黒地は背景の transition（0.15s・今と同じ）が終わってから測る。枠は上の 50ms で測り済み
    await sleep(250);
    const m3 = await cur();
    const r3 = rgbOf(m3.bg) && rgbOf(m3.color) ? ratio(rgbOf(m3.bg), rgbOf(m3.color)) : 0;
    check('E3 ★選択中（黒地）のチップでも枠が出て、枠と黒地の比が 3:1 以上',
      m3.checked && m3.value === m2.value && m3.bg === INK && ringOk(m3) && r3 >= 3, `bg=${m3.bg} 枠=${m3.color} 比=${r3.toFixed(2)}`);

    // ---- E5: checkbox で Space -----------------------------------------------------
    await fresh();
    const cb = await tabToChip(m => m.type === 'checkbox');
    await key('Space');
    const m5 = await cur();
    check('E5 ★checkbox のチップで Space → checked が切り替わり、枠は出たまま',
      cb && !cb.checked && m5.chip && m5.value === cb.value && m5.checked && ringOk(m5) && m5.fv,
      `前=${cb && cb.checked} 後=${ringStr(m5)} checked=${m5.checked}`);

    // ---- E6: マウスでは出ない → 矢印キーで出る ------------------------------------
    await fresh();
    const target = '#tones .chip:nth-of-type(3) > input + span';
    const targetValue = await ev(`document.querySelector(${JSON.stringify(target)}).previousElementSibling.value`);
    await click(target);
    const m6 = await cur();
    const outlined6 = await ev('window.__klk150.outlined()');
    check('E6 ★マウスで押すと選ばれるが枠は出ない（:focus-visible でない・枠のあるチップが0個）',
      m6.chip && m6.value === targetValue && m6.checked && !m6.fv && outlined6.length === 0,
      `今=${ringStr(m6)} checked=${m6.checked} 枠のあるチップ=${JSON.stringify(outlined6)}`);
    await key('ArrowRight');
    const m6b = await cur();
    check('E6b マウスのあとに ArrowRight を押すと枠が出る', ringOk(m6b) && m6b.fv, ringStr(m6b));

    // ---- E8: transition の対象とマウスで選んだときの色 -------------------------------
    await fresh();
    const tr = await ev(`(() => { const s = getComputedStyle(document.querySelector('.chip > input + span'));
      return { p: s.transitionProperty, d: s.transitionDuration }; })()`);
    const t8 = '#technique .chip:nth-of-type(2) > input + span';
    await click(t8);
    await sleep(300);
    const c8 = await ev(`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(t8)}));
      return { bg: s.backgroundColor, fg: s.color, bd: s.borderTopColor,
        checked: document.querySelector(${JSON.stringify(t8)}).previousElementSibling.checked }; })()`);
    check('E8 ★マウスの見た目は今と同じ（transition は背景・文字色・枠線の色の3つ・0.15s／選んだ 300ms 後は黒地・白文字）',
      tr.p === 'background-color, color, border-color' && tr.d === '0.15s, 0.15s, 0.15s'
        && c8.checked && c8.bg === INK && c8.fg === 'rgb(255, 255, 255)' && c8.bd === INK,
      `transition=${JSON.stringify(tr)} 選択後=${JSON.stringify(c8)}`);

    // ---- E7: 強制色モード（最後に行う。模擬はこのタブに残るため） ---------------------
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    await fresh();
    const forced = await ev(`matchMedia('(forced-colors: active)').matches`);
    if (!forced) {
      check('E7 強制色モードの模擬がこの Chrome では効かない（E7 だけ SKIP）', 'skip');
    } else {
      const m7 = await tabToChip();
      check('E7 ★強制色モードでも枠が残る（solid・2px。色はシステムの色なので見ない）',
        m7 && m7.style === 'solid' && m7.width === '2px' && m7.fv, ringStr(m7));
    }
    await send('Emulation.setEmulatedMedia', { features: [] });
  } catch (e) {
    console.error('[HARNESS ERROR] ' + (e && e.stack || e));
    process.exitCode = 2;
  } finally {
    try { ws && ws.close(); } catch {}
    if (chrome) {
      const gone = new Promise(r => { chrome.once('exit', r); setTimeout(r, 5000); });
      try { chrome.kill(); } catch {}
      await gone;
    }
    if (profile) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }
  }
  if (process.exitCode === 2) process.exit(2);
  let failed = 0;
  console.log('KLK-150 実効果（ヘッドレス Chrome・チップのキーボードのフォーカス表示）');
  for (const [name, ok, detail] of results) {
    if (ok === false) failed++;
    const tag = ok === 'skip' ? 'SKIP' : ok ? 'PASS' : 'FAIL';
    console.log(`[${tag}] ${name}${detail ? '\n        ' + detail : ''}`);
  }
  console.log(`${results.length} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
