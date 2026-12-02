# KLK-149 配色ジェネレーターのゴールデンファイルの肥大を抑える のテストを unittest スイートへ束ねるラッパー
# - 動的検査: tests/site/smoke_klk149.node.js（G1-G4・Node.jsが無い環境ではskip）
# - 静的検査: tests/fixtures/klk149/palette-golden.json の形と大きさ（100,000 バイト未満）・
#   旧ゴールデン6本（fixtures/klk139・142・144〜147）が無いこと・旧パスの参照と --write-golden の複製が無いこと
# 設計: docs/designs/KLK-149.md §4.8
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDEN = ROOT / "tests" / "fixtures" / "klk149" / "palette-golden.json"
SITE = ROOT / "tests" / "site"
DYNAMIC_SMOKE = SITE / "smoke_klk149.node.js"
SIZE_LIMIT = 100000


@unittest.skipUnless(shutil.which("node"), "node が見つからないため動的検査をskip")
class TestKLK149DynamicSmoke(unittest.TestCase):
    """smoke_klk149.node.js（G1 形と範囲〜G3 family: '' でも一致）が全PASSすること。"""

    def test_dynamic_smoke_pass(self):
        proc = subprocess.run(
            ["node", str(DYNAMIC_SMOKE)],
            capture_output=True, text=True, cwd=str(ROOT), timeout=600,
        )
        self.assertEqual(
            proc.returncode, 0,
            "smoke_klk149.node.js failed:\n" + proc.stdout + proc.stderr,
        )


class TestKLK149GoldenFile(unittest.TestCase):
    """ゴールデンが1本で、§4.2 の形・100,000 バイト未満であること。"""

    def test_golden_shape_and_size(self):
        self.assertTrue(GOLDEN.is_file(), f"{GOLDEN.relative_to(ROOT)} が無い")
        size = GOLDEN.stat().st_size
        self.assertLess(size, SIZE_LIMIT, f"ゴールデンが {size} バイト（{SIZE_LIMIT} バイト未満であること）")
        g = json.loads(GOLDEN.read_text(encoding="utf-8"))
        self.assertEqual(g.get("schema"), "klk149-palette-golden")
        self.assertEqual(g.get("schemaVersion"), 1)
        ax = g["axes"]
        for k in ("seeds", "words", "families", "techniques", "options"):
            self.assertIsInstance(ax.get(k), list, f"axes.{k}")
            self.assertTrue(ax[k], f"axes.{k} が空")
        groups = g["groups"]
        self.assertEqual(len(groups), len(ax["families"]) * len(ax["techniques"]))
        for f in ax["families"]:
            for t in ax["techniques"]:
                row = groups.get(f"{f}|{t}")
                self.assertIsInstance(row, dict, f"groups の行 {f}|{t}")
                self.assertEqual(len(row), len(ax["options"]), f"groups の行 {f}|{t} の件数")

    def test_one_line_per_group(self):
        """groups の1キーを1行に書く（§4.2）。"""
        g = json.loads(GOLDEN.read_text(encoding="utf-8"))
        lines = GOLDEN.read_text(encoding="utf-8").splitlines()
        n = len(g["groups"])
        self.assertEqual(len(lines), 16 + n, "行数が「固定の16行＋groups の行数」でない")


class TestKLK149OldGoldensRemoved(unittest.TestCase):
    """版ごとの旧ゴールデン6本が無く、それを参照するコード・書き出しの複製が無いこと（AC1・AC11）。"""

    OLD_DIRS = ("klk139", "klk142", "klk144", "klk145", "klk146", "klk147")

    def test_old_dirs_absent(self):
        for d in self.OLD_DIRS:
            self.assertFalse((ROOT / "tests" / "fixtures" / d).exists(), f"tests/fixtures/{d} が残っている")

    def test_no_reference_to_old_paths(self):
        bad = []
        for p in sorted(SITE.glob("*.js")):
            text = p.read_text(encoding="utf-8")
            for d in self.OLD_DIRS:
                if f"fixtures/{d}" in text or f"'fixtures', '{d}'" in text:
                    bad.append(f"{p.name}: {d}")
            for name in ("unspecified-v1.", "golden-v1."):
                if name in text:
                    bad.append(f"{p.name}: {name}")
        self.assertEqual(bad, [], "旧ゴールデンを参照するコードがある")

    def test_write_golden_only_in_klk149(self):
        have = sorted(p.name for p in SITE.glob("*.js") if "--write-golden" in p.read_text(encoding="utf-8"))
        self.assertTrue(set(have) <= {"smoke_klk149.node.js", "klk149_golden.js"},
                        f"--write-golden を持つファイル: {have}")
        self.assertIn("smoke_klk149.node.js", have)


if __name__ == "__main__":
    unittest.main()
