# KLK-139 配色の技法を名前で選べるようにする のテストを unittest スイートへ束ねるラッパー
# - 動的検査: tests/site/smoke_klk139.node.js（B1-B13・Node.jsが無い環境ではskip）
# - 静的検査: palette/index.html のチップの置き場所・TECHNIQUES・彩度の上限の表・リセット・イベント・URL・注記・配布物の禁止語
# 設計: docs/designs/KLK-139.md §4.9.6
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"
DYNAMIC_SMOKE = ROOT / "tests" / "site" / "smoke_klk139.node.js"
# 配布物に入れない3語（check_klk115 P3 と同じ）。この行自体が検査対象にならないよう分割して持つ
FORBIDDEN = ("DA" + "DS", "デジタル" + "庁", "design" + "-system")
T_SCAP_L = [1, 1, 1, 1, 1, 1, .89, .67, .55, .49, .49, .53, .56, .65, .75, .92, 1, 1, 1, 1]
T_SCAP_H = [.85, .72, .62, .50, .49, .72, .72, 1, .83, .53, .53, .72]


@unittest.skipUnless(shutil.which("node"), "node が見つからないため動的検査をskip")
class TestKLK139DynamicSmoke(unittest.TestCase):
    """smoke_klk139.node.js（B1 未指定時の一致の範囲〜B13 基準カラーの総当たり）が全PASSすること。"""

    def test_dynamic_smoke_pass(self):
        proc = subprocess.run(
            ["node", str(DYNAMIC_SMOKE)],
            capture_output=True, text=True, cwd=str(ROOT), timeout=180,
        )
        self.assertEqual(
            proc.returncode, 0,
            "smoke_klk139.node.js failed:\n" + proc.stdout + proc.stderr,
        )


class TestKLK139Static(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = PALETTE.read_text(encoding="utf-8")

    def _techniques_block(self):
        m = re.search(r"const TECHNIQUES = \[(.*?)\n\];", self.html, re.S)
        self.assertIsNotNone(m, "TECHNIQUES が見つからない")
        return m

    def test_chips_in_mood_section(self):
        h = self.html
        i = h.index('id="sumMood"')
        j = h.rindex("<details", 0, i)
        k = h.index("</details>", i)
        sec = h[j:k]
        self.assertIn('id="technique"', sec)
        self.assertIn('id="techNote"', sec)
        self.assertLess(sec.index('id="technique"'), sec.index('id="sameHue"'))

    def test_techniques_keys_and_names(self):
        blk = self._techniques_block().group(1)
        keys = re.findall(r"\{ key: '([\w-]+)'", blk)
        # 先頭4件が KLK-139 の技法（後ろに足した行の検査は test_palette_klk144）
        self.assertEqual(keys[:4], ["camaieu", "tone-on-tone", "tone-in-tone", "dyad"])
        for name in ("カマイユ", "トーンオントーン", "ドミナントカラー", "トーンイントーン", "ドミナントトーン", "ダイアード"):
            self.assertIn(f"'{name}'", blk, name)

    def test_saturation_cap_tables(self):
        def nums(name):
            m = re.search(r"const " + name + r" = \[([^\]]*)\];", self.html)
            self.assertIsNotNone(m, name)
            return [float(x) for x in m.group(1).split(",")]
        self.assertEqual(nums("T_SCAP_L"), T_SCAP_L)
        self.assertEqual(nums("T_SCAP_H"), T_SCAP_H)
        self.assertEqual(len(T_SCAP_L), 20)
        self.assertEqual(len(T_SCAP_H), 12)

    def test_table_position(self):
        h = self.html
        t = self._techniques_block().start()
        s0 = h.index("const SCHEMES")
        s1 = h.index("// 色相の平均は円環なので")
        self.assertFalse(s0 <= t <= s1, "TECHNIQUES が SCHEMES の範囲の中にある")
        self.assertLess(t, h.index("/* ===== 3パターン生成"))
        self.assertLess(h.index("function accentFamOf("), t)

    def test_reset_event_init_url(self):
        h = self.html
        self.assertIn("document.querySelector('input[name=technique][value=\"\"]').checked = true;", h)
        m = re.search(r"document\.querySelectorAll\('(#colorfam input, [^']*\.panel \.slider input)'\)", h)
        self.assertIsNotNone(m, "入力イベントのセレクタが見つからない")
        self.assertIn("#technique input", m.group(1).split(", "))
        self.assertIn("buildAccentFams();\nbuildTechniques();", h)
        k = re.search(r"const KNOWN = \[([^\]]*)\]", h)
        self.assertIsNotNone(k)
        self.assertIn("'tq'", k.group(1))
        self.assertIn("p.set('tq', tqKey)", h)

    def test_notes(self):
        h = self.html
        self.assertIn("（同系色は効きません）", h)
        self.assertIn("技法を選んでいるため、「同系色でまとめる」は効きません（技法が優先）。", h)
        self.assertIn("アクセントは「アクセント固定」または「アクセントカラーの傾向」の色が優先され、技法はメイン・サブに効きます。", h)

    def test_no_forbidden_words(self):
        for w in FORBIDDEN:
            self.assertNotIn(w, self.html, w)


if __name__ == "__main__":
    unittest.main()
