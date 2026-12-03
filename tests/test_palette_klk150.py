# -*- coding: utf-8 -*-
# KLK-150 配色ジェネレーターのチップにキーボードのフォーカス表示を付ける（tester所有）。
#
# ★経緯: palette の選択肢のチップは見えない input の上に見た目の span を重ねる作りで、
#   Tab・矢印キーで移っても今どこにいるかが画面に出なかった（:focus 系の規則が無い）。
#   .chip input:focus-visible + span に --accent の 2px の outline を足し、
#   .chip span の transition を背景・文字色・枠線の色の3つに絞って枠をすぐ出す。
#   判断基準は WCAG 2.2 の 2.4.7・1.4.11（枠と隣の背景 3:1 以上）。
#
# ★このテストが守っているもの:
#   T1〜T4 静的  … 規則の形・transition の対象・:focus-visible は .chip だけ・コントラスト
#   T5〜T6 不変  … 配色の出力（指紋）と版 v1.9 が変わっていない
#   T7     実効果 … tests/site/e2e_klk150.node.js（ヘッドレス Chrome に実際にキー・マウスを送る）
#            （Chrome が無い環境では明示的に SKIP。黙って PASS にはしない）
import json
import os
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"
E2E = ROOT / "tests" / "site" / "e2e_klk150.node.js"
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


def css_text():
    """palette の <style> の中身（コメントは除く）。"""
    blocks = re.findall(r"<style\b[^>]*>(.*?)</style>", HTML, flags=re.S)
    return re.sub(r"/\*.*?\*/", "", "\n".join(blocks), flags=re.S)


CSS = css_text()


def rules():
    """(セレクタ, 中身) の一覧。@media の入れ子は中の規則だけを拾う（簡易）。"""
    out = []
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", CSS):
        sel = m.group(1).strip()
        if sel.startswith("@"):
            continue
        out.append((sel, m.group(2)))
    return out


def rule_body(selector):
    for sel, body in rules():
        if [s.strip() for s in sel.split(",")] == [selector]:
            return body
    return None


def css_var(name):
    m = re.search(r"--%s:\s*(#[0-9a-fA-F]{3,6})\s*;" % re.escape(name), CSS)
    return m.group(1) if m else None


def hex_rgb(h):
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def contrast(a, b):
    def lum(rgb):
        def f(c):
            c /= 255
            return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
        r, g, bl = rgb
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl)
    x, y = lum(hex_rgb(a)), lum(hex_rgb(b))
    return (max(x, y) + 0.05) / (min(x, y) + 0.05)


class TestKLK150Static(unittest.TestCase):
    def test_t1_focus_visible_rule(self):
        body = rule_body(".chip input:focus-visible + span")
        self.assertIsNotNone(body, ".chip input:focus-visible + span の規則が無い")
        self.assertRegex(body, r"outline:\s*2px\s+solid\s+var\(--accent\)\s*;")
        self.assertRegex(body, r"outline-offset:\s*2px\s*;")
        # :focus だけの規則（マウスで押したあとも枠が出続ける）は無い
        self.assertIsNone(re.search(r"\.chip[^{}]*:focus(?![-\w])", CSS),
                          ".chip に :focus（:focus-visible でない）の規則がある")

    def test_t2_transition_limited(self):
        body = rule_body(".chip span")
        self.assertIsNotNone(body, ".chip span の規則が無い")
        m = re.search(r"transition:\s*([^;]+);", body)
        self.assertIsNotNone(m, ".chip span に transition が無い")
        val = " ".join(m.group(1).split())
        self.assertEqual(val, "background-color .15s, color .15s, border-color .15s")
        self.assertNotIn("all", val)
        self.assertNotIn("outline", val)

    def test_t3_focus_visible_only_on_chip(self):
        # KLK-151 で色の四角（.sw:focus-visible）を足した。それ以外（ボタン・summary 等）へは広げない
        sels = [s.strip() for sel, _ in rules() for s in sel.split(",") if ":focus-visible" in s]
        self.assertTrue(sels, ":focus-visible の規則が1つも無い")
        others = [s for s in sels if not s.startswith(".chip") and s != ".sw:focus-visible"]
        self.assertEqual(others, [],
                         ":focus-visible が .chip と .sw:focus-visible（KLK-151）以外に広がっている: %r" % others)

    def test_t4_contrast(self):
        accent = css_var("accent")
        self.assertEqual(accent and accent.lower(), "#3b6ef6")
        for name in ("card", "bg", "ink"):
            c = css_var(name)
            self.assertIsNotNone(c, "--%s が無い" % name)
            r = contrast(accent, c)
            self.assertGreaterEqual(r, 3.0, "--accent と --%s (%s) の比 %.2f が 3:1 未満" % (name, c, r))


class TestKLK150Unchanged(unittest.TestCase):
    def test_t5_fingerprint(self):
        if not shutil.which("node"):
            self.skipTest("node が無い環境")
        p = subprocess.run(
            ["node", "-e", "console.log(require('./tests/site/klk138_generator.js').load().fingerprint)"],
            capture_output=True, text=True, timeout=120, cwd=str(ROOT))
        self.assertEqual(p.returncode, 0, p.stderr[-1000:])
        fp = p.stdout.strip()
        golden = json.loads(GOLDEN.read_text(encoding="utf-8"))["fingerprint"]
        baseline_text = BASELINE.read_text(encoding="utf-8")
        m = re.search(r'"fingerprint":\s*"([0-9a-f]+)"', baseline_text)
        self.assertIsNotNone(m, "baseline-v1.9.json に fingerprint が無い")
        self.assertEqual(fp, golden, "指紋が golden と違う（配色の出力に触れた）")
        self.assertEqual(fp, m.group(1), "指紋が baseline-v1.9 と違う（配色の出力に触れた）")

    def test_t6_version(self):
        self.assertRegex(HTML, r"<title>[^<]*v1\.9[^<]*</title>")
        self.assertRegex(HTML, r"<h1>[^<]*<small>v1\.9</small>")


class TestKLK150E2E(unittest.TestCase):
    """★実効果: CSS の文字列ではなく、キー・マウスを送ったときの画面の計算結果を見る。"""

    def test_t7_keyboard_focus_ring(self):
        if not shutil.which("node"):
            self.skipTest("node が無い環境")
        ch = chrome_path()
        if not ch:
            self.skipTest("ヘッドレス Chrome が無い環境（実効果テストは SKIP・静的検査は上で担保）")
        env = dict(os.environ, KLK_E2E_CHROME=ch)
        p = subprocess.run(["node", str(E2E)], capture_output=True, text=True, timeout=300, env=env, cwd=str(ROOT))
        if p.returncode == 3:
            self.skipTest("e2e が環境理由で SKIP: %s" % (p.stdout + p.stderr)[-400:])
        self.assertEqual(p.returncode, 0, "e2e_klk150.node.js 失敗:\n%s" % (p.stdout + p.stderr)[-3000:])
        self.assertIn(", 0 failed", p.stdout)
        for n in ("E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"):
            self.assertIn(n + " ", p.stdout, "%s が走っていない" % n)


if __name__ == "__main__":
    unittest.main()
