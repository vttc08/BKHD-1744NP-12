"""python -m unittest skills/aptio-setup/tests/test_aptio.py     (needs pyserial and pyte)"""
import contextlib, io, random
import os, socket, subprocess, sys, time, unittest
from unittest import mock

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


class Quick(unittest.TestCase):
    """Straight to the pretend Setup without a cable, so that many pages and many lost keys can be tried"""

    def setUp(self):
        import argparse
        import aptio
        from bridge import Terminal
        self.aptio, self.new_terminal = aptio, Terminal
        aptio.args = argparse.Namespace()
        for what in (mock.patch.object(aptio, "ask", self.ask), mock.patch.object(aptio, "settled", lambda: self.term.cells()), mock.patch("time.sleep")):
            what.start()
            self.addCleanup(what.stop)

    def begin(self, seed=0, loss=0.0):
        self.setup, self.term, self.random, self.loss = fake_setup.Setup(80, 24), self.new_terminal(), random.Random(seed), loss
        self.term.feed(self.setup.draw())

    def ask(self, do, name, times=1, **_):
        for _ in range(times):
            if self.random.random() >= self.loss:
                self.setup.key(name)
                self.term.feed(self.setup.draw())

    def long_page(self, count, start, seed=0, loss=0.0):
        self.begin(seed, loss)
        names = [f"Setting {n}" for n in range(count)]
        self.setup.path, self.setup.pos = [fake_setup.menu("Long", *[fake_setup.option(n, "A", "A", "B") for n in names])], [0, start]
        self.term.feed(self.setup.draw())
        with self.subTest(count=count, start=start, seed=seed, loss=loss):
            self.assertEqual([i["label"] for i in self.aptio.whole()["items"]], names)
            for n in {0, count // 2, count - 1}:
                self.aptio.goto(names[n])
                self.assertEqual(self.setup.pos[-1], n)
            with self.assertRaisesRegex(self.aptio.Failed, "not on this page"):
                self.aptio.goto("Nothing")

    def test_every_item_is_seen(self):
        for count in (1, 5, 17, 18, 19, 20, 21, 33, 34, 35, 36, 37, 52, 70):
            for start in {0, count // 2, count - 1}:
                self.long_page(count, start)

    def test_long_page_with_lost_keys(self):
        for seed in range(60):
            self.long_page((19, 21, 35, 41, 52)[seed % 5], (seed * 7) % 19, seed, 0.12)

    def test_find_and_set_with_lost_keys(self):
        for seed in range(25):
            self.begin(seed, 0.12)
            with self.subTest(seed=seed), contextlib.redirect_stdout(io.StringIO()) as out:
                self.aptio.find(["c6dram", "aspm"], None)
                self.aptio.open_path("Advanced", ["PCI Express"])
                self.aptio.options("ASPM")
                self.aptio.choose("ASPM", "L1")
                text = out.getvalue()
                self.assertIn("Advanced > CPU Configuration > C6DRAM = [Enabled]\nAdvanced > PCI Express > ASPM = [Auto]\n", text)
                self.assertIn("2 found on 6 pages\n", text)
                self.assertIn("ASPM: Disabled / L0s / L1 / L0sL1 / >>Auto<<", text)
                items = [i for m in self.setup.tabs["Advanced"]["items"] for i in m["menu"]["items"]]
                self.assertEqual({i["label"]: i["value"] for i in items if i["value"] not in ("Disabled", "Enabled", "A")}, {"ASPM": "L1", "Package C State Limit": "C0/C1"})
                self.assertIsNone(self.setup.saved)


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

    def test_find(self):
        text = self.ok("find", "c6dram")
        self.assertIn("Advanced > CPU Configuration > C6DRAM = [Enabled]", text)
        self.assertIn("1 found on 6 pages", text)
        self.assertIsNone(self.setup.saved)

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

    def test_long_page(self):
        self.ok("open", "Advanced", "CPU Configuration")
        text = self.ok("read", "--all")
        self.assertEqual([text.count(f" Setting {n} = ") for n in range(40)], [1] * 40)
        self.assertEqual(text.count("C6DRAM"), 1)
        self.assertIn("Disabled / >>Enabled<<", self.ok("options", "C6DRAM"))
        self.ok("set", "C6DRAM", "Disabled")
        self.assertEqual(self.value("Advanced", "CPU Configuration", "C6DRAM"), ["Disabled"])

    def test_missing_item_on_a_long_page(self):
        self.ok("open", "Advanced", "CPU Configuration")
        self.no("not on this page", "goto", "Setting 99")

    def test_twins(self):
        self.ok("open", "Advanced", "Twins")
        self.no("2 times", "set", "TDC Current Limit", "Enabled")
        self.ok("key", "down", "2")
        self.ok("set", ".", "Enabled")
        self.assertEqual(self.value("Advanced", "Twins", "TDC Current Limit"), ["Disabled", "Enabled"])


class LostEnter(Case):
    def test_enter_in_the_list_is_sent_again(self):
        self.ok("open", "Advanced", "PCI Express")
        real, lost = self.setup.key, []

        def key(k):
            if k == "enter" and self.setup.popup and len(lost) < self.losses:
                return lost.append(k)
            real(k)
        self.setup.key, self.losses = key, 1
        self.ok("set", "ASPM", "L1")
        self.assertEqual(self.value("Advanced", "PCI Express", "ASPM"), ["L1"])
        lost.clear()
        self.losses = 9
        self.no("did not close", "set", "ASPM", "L0s")
        self.assertIsNone(self.setup.popup)
        self.assertEqual(self.value("Advanced", "PCI Express", "ASPM"), ["L1"])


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


class BadCable(Case):
    drop = 9

    def test_long_page(self):
        self.ok("open", "Advanced", "CPU Configuration")
        text = self.ok("read", "--all")
        self.assertEqual([text.count(f" Setting {n} = ") for n in range(40)], [1] * 40)
        self.assertEqual(text.count("C6DRAM"), 1)

    def test_set_on_a_long_page(self):
        self.ok("open", "Advanced", "CPU Configuration")
        self.ok("set", "C6DRAM", "Disabled")
        self.assertEqual(self.value("Advanced", "CPU Configuration", "C6DRAM"), ["Disabled"])


if __name__ == "__main__":
    unittest.main()
