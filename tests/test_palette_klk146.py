# KLK-146 配色ジェネレーターで色相を持つ色の系統（アース・サンド・エクリュ・ヌード・サンセット）を選べるようにする のテストを
# unittest スイートへ束ねるラッパー
# - 動的検査: tests/site/smoke_klk146.node.js（D1-D13・Node.jsが無い環境ではskip）
# - 静的検査: palette/index.html の FAMILIES の色相を持つ5行・色相の丸めの関数と定数の置き場所（tester 差し戻し 1 の穴・蛍光・色差を含む）・役割の除外と色相を残す項目・
#   注記の文言と条件・版数・配布物の禁止語
# - 実ブラウザ: ヘッドレス Chrome で注記と見出しの右の表示を見る（Chrome が無い環境では skip）
# 設計: docs/designs/KLK-146.md §4.10.5
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"
DESIGN = ROOT / "docs" / "designs" / "KLK-146.md"
DYNAMIC_SMOKE = ROOT / "tests" / "site" / "smoke_klk146.node.js"
# 配布物に入れない3語（check_klk115 P3 と同じ）。この行自体が検査対象にならないよう分割して持つ
FORBIDDEN = ("DA" + "DS", "デジタル" + "庁", "design" + "-system")

# 設計書 §4.2 の5行（range の文字列）＋KLK-147 のアシッド（KLK-147.md §4.3）
HUED_ROWS = (
    ("earth", "アース", "range: { h: [15, 75],  s: [0.18, 0.45], l: [0.25, 0.80], c: null }, textNote: false"),
    ("sand", "サンド", "range: { h: [32, 48],  s: [0.25, 0.45], l: [0.65, 0.80], c: null }, textNote: true"),
    ("ecru", "エクリュ", "range: { h: [40, 60],  s: [0.15, 0.50], l: [0.78, 0.95], c: null }, textNote: true"),
    ("nude", "ヌード", "range: { h: [18, 35],  s: [0.25, 0.50], l: [0.65, 0.82], c: null }, textNote: true"),
    ("sunset", "サンセット", "range: { h: [270, 50], s: [0.40, 0.52], l: [0.45, 0.85], c: null }, textNote: false"),
    ("acid", "アシッド", "range: { h: [65, 82],  s: [0.45, 0.60], l: [0.44, 0.58], c: null }, textNote: true, bgExempt: true"),  # KLK-147
)

# 設計書 §4.8 の追加4文（差し込み部分は前後の固定の文で照合する）
HUED_HEAD = "」: 4色（メイン・サブ・アクセント・背景）の色相・明るさ・彩度を系統の範囲に合わせます。"
MAIN_HUE_NOTE = ("メインカラーの傾向「", "」の色相はメインに残し、明るさ・彩度だけ系統に合わせます（サブ・アクセント・背景は系統の色相）。")
TECH_NOTE = "」の色相の関係は系統の色相の範囲に収めて（入りきらないときは縮めて）残し、明暗・彩度の条件は系統の範囲で満たせない場合があります（系統が優先）。"
MONO_NOTE = "モノトーンは系統の色相・彩度に合わせて、色みが付きます。"
LIGHT_NOTE = "4色とも明るい系統のため、見出しの色（メイン）と背景の明暗差は小さくなります。見出しや文字には濃い本文色を使ってください。"
FAM_HEAD = "色の系統「"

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


@unittest.skipUnless(shutil.which("node"), "node が見つからないため動的検査をskip")
class TestKLK146DynamicSmoke(unittest.TestCase):
    """smoke_klk146.node.js（D1 v1.7 と一致の範囲〜D13 回帰）が全PASSすること。"""

    def test_dynamic_smoke_pass(self):
        proc = subprocess.run(
            ["node", str(DYNAMIC_SMOKE)],
            capture_output=True, text=True, cwd=str(ROOT), timeout=600,
        )
        self.assertEqual(
            proc.returncode, 0,
            "smoke_klk146.node.js failed:\n" + proc.stdout + proc.stderr,
        )


class TestKLK146Static(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = PALETTE.read_text(encoding="utf-8")

    def _func_body(self, sig):
        h = self.html
        i = h.index(sig)
        j = h.index("\n}\n", i)
        return h[i:j]

    def test_hued_rows(self):
        m = re.search(r"const FAMILIES = \[(.*?)\n\];", self.html, re.S)
        self.assertIsNotNone(m, "FAMILIES が見つからない")
        blk = m.group(1) + "\n"
        rows = re.findall(r"\{ key: '([\w-]+)',[^\n]*\n\s*range: \{ h: \[", blk)
        self.assertEqual(rows, [k for k, _, _ in HUED_ROWS], "色相を持つ行の並び")
        for key, name, rng in HUED_ROWS:
            i = blk.index("key: '%s'" % key)
            row = blk[i:blk.index("\n", blk.index("\n", i) + 1)]
            self.assertIn("name: '%s'" % name, row, key)
            self.assertIn(rng, row, key)

    def test_functions_position(self):
        h = self.html
        fs = h.index("function fitSpan(")
        ff = h.index("function fitFamily(")
        for sig in ("const hueSpan = (hr) =>", "const FAM_HSPAN0 = 270;", "const FAM_HGAP = 8;", "const FAM_DE = 0.03;",
                    "function oklabOf(", "function fitHues(", "function fitHuesAvoid("):
            i = h.index(sig)
            self.assertLess(fs, i, sig + " は fitSpan より後")
            self.assertLess(i, ff, sig + " は fitFamily より前")
        self.assertLess(h.index("function fitHues("), h.index("function fitHuesAvoid("), "fitHuesAvoid は fitHues の後")
        self.assertIn("Math.max(mx - mn, FAM_HSPAN0)", self._func_body("function fitHues("))
        body = self._func_body("function fitFamily(")
        self.assertIn("if (R.h)", body)
        self.assertIn("fitHuesAvoid(", body)
        self.assertIn("ex.keepHue[r]", body)
        # tester 差し戻し 1: 色相を残す役割の蛍光（彩度を下げる）と、動かさない役割との色差
        self.assertIn("while (neonish(hslToHex(...col[r])) && col[r][1] > R.s[0] + 1e-9)", body)
        # tester 差し戻し 2: メイン・サブ・アクセントのどの2色にも必要な色差（FAM_DE）を当て、優先は メイン＞アクセント＞サブ
        self.assertIn("const need = (r, t) =>", body)
        self.assertIn("if (fixedT(r) || fixedT(t)) return FAM_DE;", body)
        self.assertIn("const order = ['main', 'accent', 'sub'].filter(r => !ex[r]);", body)
        self.assertIn("keepHue", self._func_body("function familyExempt("))
        cb = self._func_body("function computeBase(")
        self.assertIn("const mainHue = family && family.range.h", cb)
        self.assertIn("family, mainHue };", cb)

    def test_note_texts(self):
        body = self._func_body("function familyNotes(")
        for t in (HUED_HEAD, MAIN_HUE_NOTE[0], MAIN_HUE_NOTE[1], TECH_NOTE, MONO_NOTE):
            self.assertIn(t, body, t)
        self.assertIn("if (hued && b.mainHue)", body)
        self.assertRegex(body, r"if \(fam\.textNote && (!bx && )?!b\.bgOverride && !b\.metallic && ", "L3: 金属のメインでは明るい系統の文を出さない")

    def test_version(self):
        # KLK-147 で v1.9 に上げた（版数の正は check_klk005 S9）
        self.assertRegex(self.html, r"<title>[^<]*v1\.9[^<]*</title>")
        self.assertIn("<small>v1.9</small>", self.html)
        self.assertNotIn("v1.8", self.html)

    def test_forbidden_words(self):
        for src in (PALETTE, DESIGN):
            text = src.read_text(encoding="utf-8")
            for w in FORBIDDEN:
                self.assertNotIn(w, text, f"{src.name} に配布物の禁止語がある")


# 出力欄の注記（id が先）と「色の系統」欄の注記（class が先）
NOTE_OUT_RE = re.compile(r'<p id="(famNoteOut|techNoteOut)" class="out-note"( hidden="")?>(.*?)</p>', re.S)
NOTE_IN_RE = re.compile(r'<p class="editor-note" id="(famNote)"( hidden="")?>(.*?)</p>', re.S)


@unittest.skipUnless(chrome_path(), "ヘッドレス Chrome が無い環境")
class TestKLK146Browser(unittest.TestCase):
    """実ブラウザで開いた DOM を見る（URL の cf・c・tq で状態を作る）。"""

    @classmethod
    def setUpClass(cls):
        cls.profile = tempfile.mkdtemp(prefix="klk146-chrome-")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.profile, ignore_errors=True)

    def dump(self, query):
        url = PALETTE.as_uri() + (("?" + query) if query else "")
        p = subprocess.run(
            [chrome_path(), "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--user-data-dir=" + self.profile, "--virtual-time-budget=3000", "--dump-dom", url],
            capture_output=True, text=True, timeout=120,
        )
        self.assertEqual(p.returncode, 0, p.stderr[-1000:])
        got = {}
        for m in list(NOTE_OUT_RE.finditer(p.stdout)) + list(NOTE_IN_RE.finditer(p.stdout)):
            got[m.group(1)] = (m.group(2) is None, m.group(3))
        for k in ("famNoteOut", "techNoteOut", "famNote"):
            self.assertIn(k, got, "#%s が DOM に無い" % k)
        return p.stdout, got

    def test_sand_note(self):
        _, got = self.dump("cf=sand")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown, "cf=sand で #famNoteOut が隠れている")
        self.assertIn(FAM_HEAD + "サンド" + HUED_HEAD, text)
        self.assertIn(LIGHT_NOTE, text)
        self.assertEqual(got["famNote"], (True, text), "#famNote と #famNoteOut が同じ文でない")

    def test_earth_with_main_color(self):
        _, got = self.dump("cf=earth&c=blue")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertIn(MAIN_HUE_NOTE[0] + "ブルー" + MAIN_HUE_NOTE[1], text)

    def test_sunset_with_ombre(self):
        _, got = self.dump("cf=sunset&tq=ombre")
        self.assertTrue(got["techNoteOut"][0], "技法の注記が出ていない")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown, "系統の注記が出ていない")
        self.assertIn("技法「オンブレ" + TECH_NOTE, text)

    def test_metal_main_has_no_light_note(self):
        for q in ("cf=sand&c=gold", "cf=pastel&c=gold"):
            _, got = self.dump(q)
            shown, text = got["famNoteOut"]
            self.assertTrue(shown, q)
            self.assertNotIn(LIGHT_NOTE, text, q + " で「4色とも明るい系統」の文が出ている（L3）")

    def test_summary_name(self):
        dom, _ = self.dump("cf=sunset")
        self.assertRegex(dom, r'id="sumFamily"[^>]*>サンセット<', "見出しの右に系統の名前が出ていない")


if __name__ == "__main__":
    unittest.main()
