# KLK-147 配色ジェネレーターで色の系統にアシッドを足す（ネオンは入れない）のテストを unittest スイートへ束ねるラッパー
# - 動的検査: tests/site/smoke_klk147.node.js（E1-E6・Node.jsが無い環境ではskip）
# - 静的検査: palette/index.html の FAMILIES の最後の行（アシッド）・背景を系統に入れない印 bgExempt・fitFamily が v1.8 と同じ・
#   注記の文言と条件・版数・配布物の禁止語
# - 実ブラウザ: ヘッドレス Chrome で注記と見出しの右の表示を見る（Chrome が無い環境では skip）
# 設計: docs/designs/KLK-147.md §4.8.5
import hashlib
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"
DESIGN = ROOT / "docs" / "designs" / "KLK-147.md"
DYNAMIC_SMOKE = ROOT / "tests" / "site" / "smoke_klk147.node.js"
# 配布物に入れない3語（check_klk115 P3 と同じ）。この行自体が検査対象にならないよう分割して持つ
FORBIDDEN = ("DA" + "DS", "デジタル" + "庁", "design" + "-system")

# 設計書 §4.3 の行
ACID_RANGE = "range: { h: [65, 82],  s: [0.45, 0.60], l: [0.44, 0.58], c: null }, textNote: true, bgExempt: true"
OLD_KEYS = ["pastel", "sherbet", "nuance", "neutral", "earth", "sand", "ecru", "nude", "sunset"]
# v1.8（e31157d）の fitFamily の本文（`function fitFamily(` から `function familyExempt(` の直前まで）の sha256。
# palette を変える前に測った値（設計書 §4.8.5）
FIT_FAMILY_SHA256_V18 = "da0b642dbad19fd75048df1a554c1343abce0a3871c6047f7d13b212691ed843"

# 設計書 §4.6 の追加2文（差し込み部分は前後の固定の文で照合する）
FAM_HEAD = "色の系統「"
BX_HEAD = "」: 3色（メイン・サブ・アクセント）の色相・明るさ・彩度を系統の範囲に合わせます。背景は系統に入れず、そのまま使います。"
BX_LIGHT = ("系統「", "」の3色は明るく見える色のため、明るい背景の案では見出しの色（メイン）と背景の明暗差が小さくなります。見出しや文字には濃い本文色を使ってください。")
OLD_LIGHT = "4色とも明るい系統"
OLD_DARK = "暗い背景の案は"
OLD_BG = "背景カラーの指定は"
# メインカラーの傾向の文（KLK-147 改訂: bgExempt の行は背景に触れない）
MAIN_HUE_BX = "」の色相はメインに残し、明るさ・彩度だけ系統に合わせます（サブ・アクセントは系統の色相）。"
METAL_BX = "金属（ゴールド・シルバー）のメインは金属らしい明るさ・彩度を優先し、系統はサブ・アクセントに効きます。"
METAL_OLD = "金属（ゴールド・シルバー）のメインは金属らしい明るさ・彩度を優先し、系統はサブ・アクセント・背景に効きます。"
MAIN_HUE_OLD = "」の色相はメインに残し、明るさ・彩度だけ系統に合わせます（サブ・アクセント・背景は系統の色相）。"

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
class TestKLK147DynamicSmoke(unittest.TestCase):
    """smoke_klk147.node.js（E1 v1.8 と一致の範囲〜E6 注記の材料）が全PASSすること。"""

    def test_dynamic_smoke_pass(self):
        proc = subprocess.run(
            ["node", str(DYNAMIC_SMOKE)],
            capture_output=True, text=True, cwd=str(ROOT), timeout=900,
        )
        self.assertEqual(
            proc.returncode, 0,
            "smoke_klk147.node.js failed:\n" + proc.stdout + proc.stderr,
        )


class TestKLK147Static(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = PALETTE.read_text(encoding="utf-8")

    def _func_body(self, sig):
        h = self.html
        i = h.index(sig)
        j = h.index("\n}\n", i)
        return h[i:j]

    def _families_block(self):
        m = re.search(r"const FAMILIES = \[(.*?)\n\];", self.html, re.S)
        self.assertIsNotNone(m, "FAMILIES が見つからない")
        return m.group(1) + "\n"

    def test_acid_row_last(self):
        blk = self._families_block()
        keys = re.findall(r"\{ key: '([\w-]+)'", blk)
        self.assertEqual(keys, OLD_KEYS + ["acid"], "アシッドは FAMILIES の最後の行")
        i = blk.index("key: 'acid'")
        row = blk[i:]
        self.assertIn("name: 'アシッド'", row)
        self.assertIn(ACID_RANGE, row)
        # 既存9行は bgExempt を持たない
        self.assertNotIn("bgExempt", blk[:i])
        self.assertEqual(blk.count("bgExempt"), 1)

    def test_exempt_and_fit_family(self):
        self.assertIn("|| !!b.family.bgExempt", self._func_body("function familyExempt("))
        h = self.html
        body = h[h.index("function fitFamily("):h.index("function familyExempt(")]
        self.assertEqual(hashlib.sha256(body.encode("utf-8")).hexdigest(), FIT_FAMILY_SHA256_V18,
                         "fitFamily の本文が v1.8 と違う（KLK-147 では変えない）")

    def test_note_texts(self):
        body = self._func_body("function familyNotes(")
        self.assertIn("const bx = !!fam.bgExempt;", body)
        self.assertIn(BX_HEAD, body)
        self.assertIn(BX_LIGHT[0], body)
        self.assertIn(BX_LIGHT[1], body)
        self.assertIn("if (fam.textNote && !bx && !b.bgOverride && !b.metallic && ", body)
        self.assertIn("if (fam.textNote && bx && !b.metallic && pats.some(p => p.bg[2] >= 0.40))", body)
        self.assertIn("if (!bx && b.bgOverride) notes.push(", body)
        self.assertIn("else if (!bx && pats.some(keptDark)) notes.push(", body)

    def test_version(self):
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
class TestKLK147Browser(unittest.TestCase):
    """実ブラウザで開いた DOM を見る（URL の cf・c・dm で状態を作る）。"""

    @classmethod
    def setUpClass(cls):
        cls.profile = tempfile.mkdtemp(prefix="klk147-chrome-")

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
        for k in ("famNoteOut", "famNote"):
            self.assertIn(k, got, "#%s が DOM に無い" % k)
        return p.stdout, got

    def test_acid_note(self):
        _, got = self.dump("cf=acid")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown, "cf=acid で #famNoteOut が隠れている")
        self.assertIn(FAM_HEAD + "アシッド" + BX_HEAD, text)
        self.assertIn(BX_LIGHT[0] + "アシッド" + BX_LIGHT[1], text)
        self.assertNotIn(OLD_LIGHT, text)
        self.assertNotIn(OLD_DARK, text)
        self.assertEqual(got["famNote"], (True, text), "#famNote と #famNoteOut が同じ文でない")

    def test_acid_bg_override_note(self):
        _, got = self.dump("cf=acid&bg=f4f1ea")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertIn(FAM_HEAD + "アシッド" + BX_HEAD, text)
        self.assertNotIn(OLD_BG, text)

    def test_metal_main_has_no_light_note(self):
        _, got = self.dump("cf=acid&c=gold")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertNotIn(BX_LIGHT[1], text, "金属のメインで明るい背景の明暗の文が出ている")

    def test_dark_mode_has_no_light_note(self):
        _, got = self.dump("cf=acid&dm=dark")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertNotIn(BX_LIGHT[1], text, "表示モード「ダーク」で明るい背景の明暗の文が出ている")

    def test_main_hue_note(self):
        _, got = self.dump("cf=acid&c=blue")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertIn("メインカラーの傾向「ブルー" + MAIN_HUE_BX, text)
        self.assertNotIn(MAIN_HUE_OLD, text, "アシッドで背景に触れる文が出ている")
        _, got = self.dump("cf=earth&c=blue")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertIn("メインカラーの傾向「ブルー" + MAIN_HUE_OLD, text, "既存の系統の文が変わった")

    def test_metal_note(self):
        _, got = self.dump("cf=acid&c=gold")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertIn(METAL_BX, text)
        self.assertNotIn(METAL_OLD, text, "アシッドで背景に触れる金属の文が出ている")
        _, got = self.dump("cf=earth&c=gold")
        shown, text = got["famNoteOut"]
        self.assertTrue(shown)
        self.assertIn(METAL_OLD, text, "既存の系統の金属の文が変わった")

    def test_summary_name(self):
        dom, _ = self.dump("cf=acid")
        self.assertRegex(dom, r'id="sumFamily"[^>]*>アシッド<', "見出しの右に系統の名前が出ていない")


if __name__ == "__main__":
    unittest.main()
