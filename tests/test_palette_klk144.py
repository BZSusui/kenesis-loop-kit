# KLK-144 配色の技法トリコロール・バイカラー・オンブレを選べるようにする のテストを unittest スイートへ束ねるラッパー
# - 動的検査: tests/site/smoke_klk144.node.js（C1-C15・Node.jsが無い環境ではskip）
# - 静的検査: palette/index.html の TECHNIQUES の7行・丸めの関数の置き場所・fitTechnique の分岐と引数・
#   makePatterns の背景・見本の帯・注記・配布物の禁止語
# 設計: docs/designs/KLK-144.md §4.9.6
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"
DYNAMIC_SMOKE = ROOT / "tests" / "site" / "smoke_klk144.node.js"
# 配布物に入れない3語（check_klk115 P3 と同じ）。この行自体が検査対象にならないよう分割して持つ
FORBIDDEN = ("DA" + "DS", "デジタル" + "庁", "design" + "-system")


@unittest.skipUnless(shutil.which("node"), "node が見つからないため動的検査をskip")
class TestKLK144DynamicSmoke(unittest.TestCase):
    """smoke_klk144.node.js（C1 v1.5 と一致の範囲〜C15 メインを蛍光にしない）が全PASSすること。"""

    def test_dynamic_smoke_pass(self):
        proc = subprocess.run(
            ["node", str(DYNAMIC_SMOKE)],
            capture_output=True, text=True, cwd=str(ROOT), timeout=300,
        )
        self.assertEqual(
            proc.returncode, 0,
            "smoke_klk144.node.js failed:\n" + proc.stdout + proc.stderr,
        )


class TestKLK144Static(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = PALETTE.read_text(encoding="utf-8")

    def _techniques_block(self):
        m = re.search(r"const TECHNIQUES = \[(.*?)\n\];", self.html, re.S)
        self.assertIsNotNone(m, "TECHNIQUES が見つからない")
        return m

    def _func_body(self, sig):
        h = self.html
        i = h.index(sig)
        j = h.index("\n}\n", i)
        return h[i:j]

    def test_techniques_keys_and_names(self):
        blk = self._techniques_block().group(1)
        keys = re.findall(r"\{ key: '([\w-]+)'", blk)
        self.assertEqual(keys, ["camaieu", "tone-on-tone", "tone-in-tone", "dyad", "tricolore", "bicolor", "ombre"])
        for name in ("トリコロール", "バイカラー", "オンブレ"):
            self.assertIn(f"'{name}'", blk, name)
        self.assertEqual(blk.count("bgRel: {"), 3)

    def test_functions_position(self):
        h = self.html
        t = self._techniques_block().end()
        end = h.index("/* ===== 3パターン生成")
        s0 = h.index("const SCHEMES")
        s1 = h.index("// 色相の平均は円環なので")
        for sig in ("function fitTechniqueBg(", "function techniqueBg(", "function crIvs(", "const techStats"):
            i = h.index(sig)
            self.assertLess(t, i, sig)
            self.assertLess(i, end, sig)
            self.assertFalse(s0 <= i <= s1, sig + " が SCHEMES の範囲の中にある")

    def test_fit_technique_branch(self):
        h = self.html
        sig = "function fitTechnique(c, rule, keepAccent, bgc, band) {"
        self.assertIn(sig, h)
        first = h[h.index(sig) + len(sig):].lstrip("\n").split("\n", 1)[0].strip()
        self.assertTrue(first.startswith("if (rule.bgRel) return fitTechniqueBg("), first)

    def test_make_patterns(self):
        body = self._func_body("function makePatterns(b, seed) {")
        self.assertIn("bgc = techniqueBg(b, bgc, lightBg)", body)
        calls = re.findall(r"fitTechnique\((.*?)\);", body, re.S)
        self.assertEqual(len(calls), 2, calls)
        for c in calls:
            depth, parts, cur = 0, [], ""
            for ch in c:
                if ch in "([":
                    depth += 1
                elif ch in ")]":
                    depth -= 1
                if ch == "," and depth == 0:
                    parts.append(cur)
                    cur = ""
                else:
                    cur += ch
            parts.append(cur)
            self.assertEqual(len(parts), 5, c)

    def test_paint_output_strip(self):
        body = self._func_body("function paintOutput() {")
        self.assertIn("tech-strip", body)
        self.assertIn("linear-gradient(90deg, ${bgc}, ${sub}, ${main}, ${accent})", body)
        self.assertIn("${techStrip}", body)

    def test_notes(self):
        h = self.html
        self.assertIn("この技法は背景との明暗で決まるため、メインの明るさを調整し、明るい背景は白に近い色にします。", h)
        self.assertIn("この技法は背景との明暗で決まるため、メインの明るさを調整します。", h)
        self.assertIn("背景カラーを指定しているため、技法の明暗の条件を満たせない場合があります。", h)

    def test_no_forbidden_words(self):
        for w in FORBIDDEN:
            self.assertNotIn(w, self.html, w)


if __name__ == "__main__":
    unittest.main()
