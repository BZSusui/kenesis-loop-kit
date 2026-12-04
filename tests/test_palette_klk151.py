# -*- coding: utf-8 -*-
# KLK-151 配色ジェネレーターの色の四角をキーボードで開けるようにする（tester所有）。
#
# ★経緯: palette の配色案に並ぶ色の四角（.sw・3案×4色）は div で、Tab で移れず、
#   キーボードだけでは微調整の画面（モーダル）を開けなかった。四角を button にし、
#   キーボードで移ったときだけ内側に2重線（外周 --ink・その内側 白）を出す。
#   モーダルは role=dialog にし、開いたら × へ移して背後を inert に、利用者が閉じたら
#   元の四角へ戻す（render() の先頭の closeEditor では戻さない）。
#   あわせて OFF の基準・アクセント・背景の入力欄とプリセット（11か所）を disabled にする。
#   判断基準は WCAG 2.2 の 2.1.1・2.4.3・2.4.7・1.4.11・4.1.2。
#
# ★このテストが守っているもの:
#   T1〜T7 静的  … 四角のタグ・打ち消し・枠の規則・コントラスト・dialog・閉じ方・disabled
#   T8     不変  … 配色の出力（指紋）と版 v1.9 が変わっていない
#   T9     実効果 … tests/site/e2e_klk151.node.js（ヘッドレス Chrome に実際にキー・マウスを送る）
#            （Chrome が無い環境では明示的に SKIP。黙って PASS にはしない）
import json
import math
import os
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"
E2E = ROOT / "tests" / "site" / "e2e_klk151.node.js"
GOLDEN = ROOT / "tests" / "fixtures" / "klk149" / "palette-golden.json"
BASELINE = ROOT / "tests" / "fixtures" / "klk138" / "baseline-v1.9.json"

CHROME_CANDIDATES = (
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    shutil.which("google-chrome") or "",
    shutil.which("chromium") or "",
)


def chrome_path():
    for c in CHROME_CANDIDATES:
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    return None


HTML = PALETTE.read_text(encoding="utf-8")


def css_raw():
    """palette の <style> の中身（コメントを除く・原文の順を保つ）。"""
    blocks = re.findall(r"<style\b[^>]*>(.*?)</style>", HTML, flags=re.S)
    return re.sub(r"/\*.*?\*/", "", "\n".join(blocks), flags=re.S)


CSS = css_raw()


def rules():
    """(セレクタ, 中身, 位置) の一覧。@media の入れ子は中の規則だけを拾う（簡易）。"""
    out = []
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", CSS):
        sel = m.group(1).strip()
        if sel.startswith("@"):
            continue
        out.append((sel, m.group(2), m.start()))
    return out


def rule(selector):
    for sel, body, pos in rules():
        if [s.strip() for s in sel.split(",")] == [selector]:
            return body, pos
    return None, -1


def func_body(name):
    """function name(...) { ... } の本体（波かっこの対応で切り出す）。"""
    m = re.search(r"\nfunction %s\([^)]*\)\s*\{" % re.escape(name), HTML)
    if not m:
        return None
    i = m.end()
    depth = 1
    while depth and i < len(HTML):
        c = HTML[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        i += 1
    return HTML[m.end():i - 1]


def css_var(name):
    m = re.search(r"--%s:\s*(#[0-9a-fA-F]{3,6})\s*;" % re.escape(name), CSS)
    return m.group(1) if m else None


def hex_rgb(h):
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lum(rgb):
    def f(c):
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


def ratio_l(x, y):
    return (max(x, y) + 0.05) / (min(x, y) + 0.05)


class TestKLK151Static(unittest.TestCase):
    def test_t1_swatch_is_button(self):
        self.assertIn('<button type="button" class="sw"', HTML)
        self.assertNotIn('<div class="sw"', HTML)

    def test_t2_button_reset(self):
        body, _ = rule(".sw")
        self.assertIsNotNone(body, ".sw の規則が無い")
        for pat in (r"border:\s*0\s*;", r"border-radius:\s*0\s*;", r"margin:\s*0\s*;",
                    r"font:\s*inherit\s*;", r"text-align:\s*left\s*;"):
            self.assertRegex(body, pat, ".sw に打ち消し %s が無い" % pat)

    def test_t3_focus_visible_rule(self):
        body, pos = rule(".sw:focus-visible")
        self.assertIsNotNone(body, ".sw:focus-visible の規則が無い")
        self.assertRegex(body, r"outline:\s*2px\s+solid\s+var\(--ink\)\s*;")
        self.assertRegex(body, r"outline-offset:\s*-2px\s*;")
        self.assertRegex(body, r"box-shadow:\s*inset\s+0\s+0\s+0\s+4px\s+#fff\s*;")
        _, hpos = rule(".sw:hover")
        self.assertGreaterEqual(hpos, 0, ".sw:hover の規則が無い")
        self.assertGreater(pos, hpos, ".sw:focus-visible が .sw:hover より前にある（重ねたとき枠が負ける）")
        # :focus だけの規則（マウスで押したあとも枠が出続ける）は無い
        self.assertIsNone(re.search(r"\.sw[^{}]*:focus(?![-\w])", CSS), ".sw に :focus（:focus-visible でない）の規則がある")

    def test_t4_contrast_worst_case(self):
        ink = css_var("ink")
        self.assertIsNotNone(ink, "--ink が無い")
        l_ink = lum(hex_rgb(ink))
        l_white = 1.0
        # 四角の色の相対輝度 Lx で「ink との比」と「白との比」が等しくなるとき、大きいほうが最小になる
        lx = math.sqrt((l_ink + 0.05) * (l_white + 0.05)) - 0.05
        worst = ratio_l(lx, l_ink)
        self.assertAlmostEqual(worst, ratio_l(lx, l_white), places=6)
        self.assertGreaterEqual(worst, 3.0, "どの色でもどちらかの線が 3:1 以上、にならない（最悪 %.2f）" % worst)
        self.assertGreaterEqual(ratio_l(l_ink, l_white), 3.0, "--ink と白の比が 3:1 未満")

    def test_t5_dialog(self):
        self.assertRegex(HTML, r'<div class="editor" role="dialog" aria-modal="true" aria-labelledby="edTitle">')
        self.assertIn('id="edTitle"', HTML)

    def test_t6_close_paths(self):
        close = func_body("closeEditor")
        self.assertIsNotNone(close, "function closeEditor が無い")
        self.assertNotIn("focus(", close, "closeEditor がフォーカスを動かす（render のたびに奪う）")
        by_user = func_body("closeEditorByUser")
        self.assertIsNotNone(by_user, "function closeEditorByUser が無い")
        self.assertIn("setTimeout", by_user)
        render = func_body("render")
        self.assertIsNotNone(render, "function render が無い")
        self.assertIn("closeEditor()", render)

    def test_t7_disabled_when_off(self):
        for name in ("syncBaseUI", "syncAccentUI", "syncBgUI"):
            body = func_body(name)
            self.assertIsNotNone(body, "function %s が無い" % name)
            self.assertIn(".disabled", body, "%s に .disabled が無い" % name)


class TestKLK151Unchanged(unittest.TestCase):
    def test_t8_fingerprint_and_version(self):
        self.assertRegex(HTML, r"<title>[^<]*v1\.9[^<]*</title>")
        self.assertRegex(HTML, r"<h1>[^<]*<small>v1\.9</small>")
        if not shutil.which("node"):
            self.skipTest("node が無い環境（版の検査は済み）")
        p = subprocess.run(
            ["node", "-e", "console.log(require('./tests/site/klk138_generator.js').load().fingerprint)"],
            capture_output=True, text=True, timeout=120, cwd=str(ROOT))
        self.assertEqual(p.returncode, 0, p.stderr[-1000:])
        fp = p.stdout.strip()
        golden = json.loads(GOLDEN.read_text(encoding="utf-8"))["fingerprint"]
        m = re.search(r'"fingerprint":\s*"([0-9a-f]+)"', BASELINE.read_text(encoding="utf-8"))
        self.assertIsNotNone(m, "baseline-v1.9.json に fingerprint が無い")
        self.assertEqual(fp, golden, "指紋が golden と違う（配色の出力に触れた）")
        self.assertEqual(fp, m.group(1), "指紋が baseline-v1.9 と違う（配色の出力に触れた）")


class TestKLK151E2E(unittest.TestCase):
    """★実効果: CSS の文字列ではなく、キー・マウスを送ったときの画面の計算結果を見る。"""

    def test_t9_keyboard_swatch(self):
        if not shutil.which("node"):
            self.skipTest("node が無い環境")
        ch = chrome_path()
        if not ch:
            self.skipTest("ヘッドレス Chrome が無い環境（実効果テストは SKIP・静的検査は上で担保）")
        env = dict(os.environ, KLK_E2E_CHROME=ch)
        p = subprocess.run(["node", str(E2E)], capture_output=True, text=True, timeout=300, env=env, cwd=str(ROOT))
        if p.returncode == 3:
            self.skipTest("e2e が環境理由で SKIP: %s" % (p.stdout + p.stderr)[-400:])
        self.assertEqual(p.returncode, 0, "e2e_klk151.node.js 失敗:\n%s" % (p.stdout + p.stderr)[-3000:])
        self.assertIn(", 0 failed", p.stdout)
        for i in range(1, 18):
            self.assertIn("E%d " % i, p.stdout, "E%d が走っていない" % i)


if __name__ == "__main__":
    unittest.main()
