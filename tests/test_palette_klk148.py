# KLK-148 配色ジェネレーターのガンメタル表記と技法の注記の場所を直す
# - 静的検査: palette/index.html に「ル」の付かない「ガンメタ」が無い・出力欄の注記の置き場所と見た目（コントラスト比）・
#   見本の帯の aria-hidden
# - 動的検査: ヘッドレス Chrome で palette を開き、出力欄の注記が「技法＋背景指定」で出て、技法なし・空表示では出ないこと
#   （Chrome が無い環境では skip）
# 設計: docs/designs/KLK-148.md §9
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ROOT / "palette" / "index.html"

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


def _lum(hexstr):
    c = [int(hexstr[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def _cr(a, b):
    la, lb = _lum(a), _lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


NOTE_RE = re.compile(r'<p id="techNoteOut" class="out-note"( hidden="")?>(.*?)</p>', re.S)
BG_NOTE = "背景カラーを指定しているため、技法の明暗の条件を満たせない場合があります。"


class TestKLK148Static(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = PALETTE.read_text(encoding="utf-8")

    def test_no_short_gunmetal_label(self):
        self.assertEqual(re.findall(r"ガンメタ(?!ル)", self.html), [], "「ガンメタ」（ル無し）が残っている")
        self.assertIn("{ key: 'gunmetal', name: 'ガンメタル',", self.html)

    def test_output_note_position(self):
        h = self.html
        tools = h.index('<div id="outputTools"')
        note = h.index('<p id="techNoteOut" class="out-note" hidden></p>')
        out = h.index('<div id="output" class="patterns">')
        self.assertLess(tools, note)
        self.assertLess(note, out, "注記は #output の外（前）に置く（paintOutput の書き換えで消えない）")
        # 「配色の傾向」欄の中の注記も残す
        self.assertIn('<p class="editor-note" id="techNote" hidden></p>', h)

    def test_output_note_contrast(self):
        m = re.search(r"\.out-note \{(.*?)\}", self.html, re.S)
        self.assertIsNotNone(m, ".out-note の CSS が無い")
        css = m.group(1)
        ink = re.search(r"--ink:\s*(#[0-9a-fA-F]{6})", self.html).group(1)
        accent = re.search(r"--accent:\s*(#[0-9a-fA-F]{6})", self.html).group(1)
        page = re.search(r"--bg:\s*(#[0-9a-fA-F]{6})", self.html).group(1)
        self.assertIn("color: var(--ink)", css)
        bg = re.search(r"background:\s*(#[0-9a-fA-F]{6})", css).group(1)
        size = int(re.search(r"font-size:\s*(\d+)px", css).group(1))
        self.assertGreaterEqual(size, 13, "注記は 11px の補足文字より大きくする")
        self.assertGreaterEqual(_cr(ink, bg), 4.5, "注記の文字と背景のコントラスト比")
        self.assertIn("border-left: 4px solid var(--accent)", css)
        self.assertGreaterEqual(_cr(accent, bg), 3.0, "左の線と注記の背景")
        self.assertGreaterEqual(_cr(accent, page), 3.0, "左の線とページの背景")

    def test_tech_strip_aria_hidden(self):
        strips = re.findall(r'<div class="tech-strip"[^>]*>', self.html)
        self.assertEqual(len(strips), 2)
        for s in strips:
            self.assertIn('aria-hidden="true"', s)


@unittest.skipUnless(chrome_path(), "ヘッドレス Chrome が無い環境")
class TestKLK148Browser(unittest.TestCase):
    """実ブラウザで開いた DOM を見る（URL の c・mv・tq・bg で状態を作る）。"""

    @classmethod
    def setUpClass(cls):
        cls.profile = tempfile.mkdtemp(prefix="klk148-chrome-")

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
        m = NOTE_RE.search(p.stdout)
        self.assertIsNotNone(m, "#techNoteOut が DOM に無い")
        return p.stdout, (m.group(1) is None), m.group(2)

    def test_note_shown_with_technique_and_background(self):
        dom, shown, text = self.dump("c=silver&mv=gunmetal&tq=bicolor&bg=808080")
        self.assertTrue(shown, "技法＋背景指定で出力欄の注記が隠れている")
        self.assertIn(BG_NOTE, text)
        # 「配色の傾向」欄の中の注記と同じ文
        inner = re.search(r'<p class="editor-note" id="techNote">(.*?)</p>', dom, re.S)
        self.assertIsNotNone(inner)
        self.assertEqual(inner.group(1), text)
        # 表示名
        self.assertIn("シルバー（ガンメタル）", dom)
        self.assertIsNone(re.search(r"<span>(?:<i[^>]*></i>)?ガンメタ</span>", dom))
        self.assertIn("ガンメタル</span>", dom)

    def test_note_hidden_without_technique(self):
        _, shown, text = self.dump("c=silver&mv=gunmetal&bg=808080")
        self.assertFalse(shown, "技法なしで出力欄の注記が出ている")
        self.assertEqual(text, "")

    def test_summary_not_ellipsized(self):
        """見出しの要約が省略（…）されず全文見える（「シルバー（ガンメタ…」が旧表記に見えたため）。"""
        src = PALETTE.read_text(encoding="utf-8")
        probe = ("<script>setTimeout(() => { document.body.dataset.klk148 = JSON.stringify("
                 "['sumColor', 'sumAccentFam', 'sumMood', 'sumBg'].map(id => { const e = document.getElementById(id); "
                 "return [id, e.textContent, e.scrollWidth, e.clientWidth, getComputedStyle(e).textOverflow]; })); }, 300);</script>")
        self.assertIn("</body>", src)
        tmp = Path(self.profile) / "palette-probe"
        tmp.mkdir(exist_ok=True)
        page = tmp / "index.html"
        page.write_text(src.replace("</body>", probe + "</body>", 1), encoding="utf-8")
        q = "c=silver&mv=gunmetal&tq=bicolor&bg=808080&ac=blue&sh=1&accent=e8590c"
        for width in (1400, 900):
            p = subprocess.run(
                [chrome_path(), "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
                 "--user-data-dir=" + self.profile, "--window-size=%d,1000" % width, "--virtual-time-budget=3000",
                 "--dump-dom", page.as_uri() + "?" + q],
                capture_output=True, text=True, timeout=120,
            )
            m = re.search(r'data-klk148="([^"]*)"', p.stdout)
            self.assertIsNotNone(m, "計測用の属性が DOM に無い")
            import html as _html
            import json as _json
            rows = _json.loads(_html.unescape(m.group(1)))
            got = {r[0]: r for r in rows}
            self.assertEqual(got["sumColor"][1], "シルバー（ガンメタル）")
            for rid, text, sw, cw, to in rows:
                self.assertTrue(text, "%s が空（入力が効いていない）" % rid)
                self.assertNotEqual(to, "ellipsis", "%s が省略表示の設定のまま" % rid)
                self.assertLessEqual(sw, cw, "%s が幅 %d で切れている: %s（%d > %d）" % (rid, width, text, sw, cw))

    def test_note_hidden_when_output_empty(self):
        _, shown, _ = self.dump("")
        self.assertFalse(shown, "空表示で出力欄の注記が出ている")


if __name__ == "__main__":
    unittest.main()
