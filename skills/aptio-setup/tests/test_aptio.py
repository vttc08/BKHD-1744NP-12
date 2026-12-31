"""python -m unittest skills/aptio-setup/tests/test_aptio.py     (needs pyserial and pyte)"""
import os, socket, subprocess, sys, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "scripts")]
import fake_setup  # noqa: E402

APTIO = os.path.join(HERE, "..", "scripts", "aptio.py")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Case(unittest.TestCase):
    size, drop = (80, 24), 0

    def setUp(self):
        port, self.setup = fake_setup.start(*self.size, drop=self.drop)
        self.listen = str(free_port())
        self.bridge = subprocess.Popen([sys.executable, APTIO, "bridge", f"socket://127.0.0.1:{port}", "--listen", self.listen], stdout=subprocess.PIPE, text=True)
        self.addCleanup(self.bridge.stdout.close)
        self.addCleanup(self.bridge.wait)
        self.addCleanup(self.bridge.kill)
        self.assertIn("listening", self.bridge.stdout.readline())
        self.ok("wait", "10")

    def run_aptio(self, *words):
        r = subprocess.run([sys.executable, APTIO, *words, "--listen", self.listen], capture_output=True, text=True, encoding="utf-8", timeout=90)
        return r.returncode, r.stdout + r.stderr

    def ok(self, *words):
        code, text = self.run_aptio(*words)
        self.assertEqual(code, 0, text)
        return text

    def no(self, why, *words):
        code, text = self.run_aptio(*words)
        self.assertEqual(code, 2, text)
        self.assertIn(why, text)

    def value(self, tab, menu, label):
        page = next(i for i in self.setup.tabs[tab]["items"] if i["label"] == menu)["menu"]
        return [i["value"] for i in page["items"] if i["label"] == label]


class Recorded(unittest.TestCase):
    """real-setup.raw is what a BKHD 1744NP-12 sent while the list of "ASPM" was open"""

    def test_real_board(self):
        from bridge import Terminal
        from page import parse
        term = Terminal()
        with open(os.path.join(HERE, "real-setup.raw"), "rb") as f:
            term.feed(f.read())
        page = parse(term.cells())
        self.assertEqual(page["problems"], [])
        self.assertEqual(page["selected"], "ASPM")
        self.assertEqual([(e["text"], e["selected"]) for e in page["popup"]["entries"]],
                         [("Disabled", False), ("L0s", False), ("L1", True), ("L0sL1", False)])


class Small(Case):
    def test_read_and_options(self):
        text = self.ok("open", "Advanced", "PCI Express")
        self.assertIn(">>  3   Hot Plug = [Disabled]", text)
        self.assertIn("PTM = Enabled   (read-only)", text)
        self.assertIn("trust: OK", text)
        self.assertIn("ASPM: [Auto] -> [L1] (not saved)", self.ok("set", "ASPM", "L1"))
        self.assertEqual(self.value("Advanced", "PCI Express", "ASPM"), ["L1"])
        self.assertIn("already", self.ok("set", "ASPM", "L1"))
        self.ok("set", "Package C State Limit", "C10")
        self.assertEqual(self.value("Advanced", "PCI Express", "Package C State Limit"), ["C10"])
        self.no("not in the list of 'ASPM': L1", "set", "ASPM", "L2")
        self.no("read-only", "set", "PTM", "Disabled")
        self.no("not on this page", "goto", "Nothing")
        self.assertEqual(self.value("Advanced", "PCI Express", "ASPM"), ["L1"])

    def test_nothing_is_saved_without_confirm(self):
        self.ok("open", "Save & Exit")
        self.no("--confirm", "enter", "Save Changes and Reset")
        self.no("--confirm", "key", "enter")
        self.ok("key", "f10")
        self.no("Save configuration and exit?", "key", "enter")
        self.no("normal characters", "type", "\r")
        self.assertIsNone(self.setup.saved)
        self.ok("key", "esc")
        self.assertIn("POPUP 'Save & reset': Save configuration and reset? / >>Yes<< / No", self.ok("enter", "Save Changes and Reset", "--confirm"))
        self.assertIn("no longer", self.ok("key", "enter", "--confirm"))
        self.assertTrue(self.setup.saved)


class Large(Case):
    size = (100, 31)

    def test_long_page_and_twins(self):
        self.ok("open", "Advanced", "CPU Configuration")
        self.ok("set", "C6DRAM", "Disabled")
        self.assertEqual(self.value("Advanced", "CPU Configuration", "C6DRAM"), ["Disabled"])
        self.ok("open", "Advanced", "Twins")
        self.no("2 times", "set", "TDC Current Limit", "Enabled")
        self.ok("key", "down", "2")
        self.ok("set", ".", "Enabled")
        self.assertEqual(self.value("Advanced", "Twins", "TDC Current Limit"), ["Disabled", "Enabled"])


class LostKeys(Case):
    drop = 4

    def test_a_lost_key_never_sets_the_wrong_thing(self):
        for _ in range(3):
            if self.run_aptio("open", "Advanced", "PCI Express")[0] == 0:
                break
        before = {l: self.value("Advanced", "PCI Express", l) for l in ("Hot Plug", "Package C State Limit")}
        for want in ("L0s", "Disabled", "L1", "Auto", "L0sL1"):
            code, text = self.run_aptio("set", "ASPM", want)
            if code == 0:
                self.assertEqual(self.value("Advanced", "PCI Express", "ASPM"), [want], text)
            self.run_aptio("key", "esc") if "popup" in text else None
        self.assertEqual(before, {l: self.value("Advanced", "PCI Express", l) for l in before})


if __name__ == "__main__":
    unittest.main()
