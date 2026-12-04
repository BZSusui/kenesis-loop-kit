# KLK-145 配色ジェネレーターで色の系統（パステル・シャーベット・ニュアンス・ニュートラル）を選べるようにする のテストを
# unittest スイートへ束ねるラッパー
# - 動的検査: tests/site/smoke_klk145.node.js（C1-C13・Node.jsが無い環境ではskip）
# - 静的検査: palette/index.html の FAMILIES の9行（KLK-146 で5行追加）・丸めの関数の置き場所・欄と注記の置き場所・URL・
#   makePatterns の呼び出し位置・注記の文言・配布物の禁止語
# - 実ブラウザ: ヘッドレス Chrome で注記の表示を見る（Chrome が無い環境では skip）
# 設計: docs/designs/KLK-145.md §4.10.6
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"
DESIGN = ROOT / "docs" / "designs" / "KLK-145.md"
DYNAMIC_SMOKE = ROOT / "tests" / "site" / "smoke_klk145.node.js"
# 配布物に入れない3語（check_klk115 P3 と同じ）。この行自体が検査対象にならないよう分割して持つ
FORBIDDEN = ("DA" + "DS", "デジタル" + "庁", "design" + "-system")

# 設計書 §4.8 の注記の10文（{name} などの差し込み部分は前後の固定の文で照合する）
NOTE_TEXTS = (
    "」: 4色（メイン・サブ・アクセント・背景）の明るさ・彩度を系統の範囲に合わせます。",
    "4色とも明るい系統のため、見出しの色（メイン）と背景の明暗差は小さくなります。見出しや文字には濃い本文色を使ってください。",
    "トーンやスライダーによる明るさ・鮮やかさの調整は、系統の範囲の中に収めます（系統が優先）。",
    "背景カラーの指定はそのまま使い、系統はメイン・サブ・アクセントに効きます。",
    "暗い背景の案は背景を暗いまま使い、系統はメイン・サブ・アクセントに効きます。",
    "金属（ゴールド・シルバー）のメインは金属らしい明るさ・彩度を優先し、系統はサブ・アクセント・背景に効きます。",
    "固定したアクセントはそのまま使います。",
    "アクセントの傾向は色相として使い、明るさ・彩度は系統に合わせます。",
    "」の色相の関係は保ちますが、明暗・彩度の条件は系統の範囲で満たせない場合があります（系統が優先）。",
    "モノトーンは系統の彩度に合わせて、うっすら色みが付きます。",
)
FAM_HEAD = "色の系統「"
LIGHT_NOTE = NOTE_TEXTS[1]
DARK_NOTE = NOTE_TEXTS[4]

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
class TestKLK145DynamicSmoke(unittest.TestCase):
    """smoke_klk145.node.js（C1 v1.6 と一致の範囲〜C13 3色が背景と潰れない）が全PASSすること。"""

    def test_dynamic_smoke_pass(self):
        proc = subprocess.run(
            ["node", str(DYNAMIC_SMOKE)],
            capture_output=True, text=True, cwd=str(ROOT), timeout=300,
        )
        self.assertEqual(
            proc.returncode, 0,
            "smoke_klk145.node.js failed:\n" + proc.stdout + proc.stderr,
        )


class TestKLK145Static(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = PALETTE.read_text(encoding="utf-8")

    def _families_block(self):
        m = re.search(r"const FAMILIES = \[(.*?)\n\];", self.html, re.S)
        self.assertIsNotNone(m, "FAMILIES が見つからない")
        return m

    def _func_body(self, sig):
        h = self.html
        i = h.index(sig)
        j = h.index("\n}\n", i)
        return h[i:j]

    def test_families_keys_and_names(self):
        blk = self._families_block().group(1)
        keys = re.findall(r"\{ key: '([\w-]+)'", blk)
        self.assertEqual(keys, ["pastel", "sherbet", "nuance", "neutral", "earth", "sand", "ecru", "nude", "sunset", "acid"])
        for name in ("パステル", "シャーベット", "ニュアンス", "ニュートラル", "アース", "サンド", "エクリュ", "ヌード", "サンセット", "アシッド"):
            self.assertIn(f"'{name}'", blk, name)
        self.assertIn("const FAM_GAP = 0.04;", self.html, "smoke_klk145 の FAM_GAP と同じ値")

    def test_functions_position(self):
        h = self.html
        tb = h.index("function techniqueBg(")
        gen = h.index("/* ===== 3パターン生成")
        for sig in ("const FAMILIES = [", "function fitFamily(", "function familyExempt("):
            i = h.index(sig)
            self.assertLess(tb, i, sig + " は techniqueBg より後")
            self.assertLess(i, gen, sig + " は 3パターン生成 より前")

    def test_section_position(self):
        h = self.html
        tone = h.index('<span class="sec-title">トーン（色調）</span>')
        tone_end = h.index("</details>", tone)
        fam = h.index('<span class="sec-title">色の系統</span>')
        self.assertEqual(h.index('<span class="sec-title">', tone_end), fam, "「色の系統」の欄はトーンの欄の直後")
        fam_end = h.index("</details>", fam)
        body = h[fam:fam_end]
        for frag in ('id="sumFamily"', 'id="family"', 'id="famNote"'):
            self.assertIn(frag, body)
        self.assertIn(
            '<p id="techNoteOut" class="out-note" hidden></p>\n'
            '    <!-- KLK-145: 色の系統の注記の写し（技法の注記の下。中身と表示は render が決める） -->\n'
            '    <p id="famNoteOut" class="out-note" hidden></p>', h,
            "#famNoteOut は #techNoteOut の直後")

    def test_url_and_compute_base(self):
        h = self.html
        self.assertIn("input[name=family]:checked", self._func_body("function computeBase("))
        self.assertRegex(self._func_body("function restoreFromURL("), r"const KNOWN = \[[^\]]*'cf'")
        self.assertIn("p.set('cf'", self._func_body("function syncURL("))

    def test_make_patterns_calls(self):
        body = self._func_body("function makePatterns(")
        lines = body.split("\n")
        tech = [i for i, ln in enumerate(lines) if "fitTechnique(" in ln]
        fam = [i for i, ln in enumerate(lines) if "familyFit(b, c, bgc, fixedAccent)" in ln and "({ c, bgc }" in ln]
        self.assertEqual(len(tech), 2, "fitTechnique の呼び出しは2か所")
        self.assertEqual(len(fam), 2, "系統の丸めの呼び出しは2か所（金属・それ以外）")
        self.assertLess(tech[0], fam[0])
        self.assertLess(tech[1], fam[1])
        self.assertLess(fam[0], tech[1], "金属の分岐の丸めは金属の return の前")

    def test_note_texts(self):
        for t in NOTE_TEXTS:
            self.assertIn(t, self.html, t)
        self.assertIn(FAM_HEAD, self.html)

    def test_forbidden_words(self):
        for src in (PALETTE, DESIGN):
            text = src.read_text(encoding="utf-8")
            for w in FORBIDDEN:
                self.assertNotIn(w, text, f"{src.name} に配布物の禁止語がある")


# 出力欄の注記（id が先）と「色の系統」欄の注記（class が先）
NOTE_OUT_RE = re.compile(r'<p id="(famNoteOut|techNoteOut)" class="out-note"( hidden="")?>(.*?)</p>', re.S)
NOTE_IN_RE = re.compile(r'<p class="editor-note" id="(famNote)"( hidden="")?>(.*?)</p>', re.S)


@unittest.skipUnless(chrome_path(), "ヘッドレス Chrome が無い環境")
class TestKLK145Browser(unittest.TestCase):
    """実ブラウザで開いた DOM を見る（URL の cf・dm・tq で状態を作る）。"""

    @classmethod
    def setUpClass(cls):
        cls.profile = tempfile.mkdtemp(prefix="klk145-chrome-")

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

    def test_pastel_note(self):
        dom, got = self.dump("cf=pastel")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown, "cf=pastel で #famNoteOut が隠れている")
        self.assertIn(FAM_HEAD + "パステル", text)
        self.assertIn(LIGHT_NOTE, text)
        self.assertEqual(got["famNote"], (True, text), "#famNote と #famNoteOut が同じ文でない")
        self.assertFalse(got["techNoteOut"][0], "技法なしで #techNoteOut が出ている")
        self.assertRegex(dom, r'id="sumFamily"[^>]*>パステル<', "見出しの右に系統の名前が出ていない")

    def test_pastel_dark_note(self):
        _, got = self.dump("cf=pastel&dm=dark")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertIn(DARK_NOTE, text)

    def test_neutral_with_technique(self):
        _, got = self.dump("cf=neutral&tq=bicolor")
        self.assertTrue(got["techNoteOut"][0], "技法の注記が出ていない")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown, "系統の注記が出ていない")
        self.assertIn("技法「バイカラー」", text)

    def test_hidden_without_family(self):
        _, got = self.dump("tq=bicolor")
        self.assertFalse(got["famNoteOut"][0], "系統なしで #famNoteOut が出ている")
        self.assertEqual(got["famNoteOut"][1], "")


if __name__ == "__main__":
    unittest.main()
