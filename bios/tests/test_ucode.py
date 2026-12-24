import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from fwb import ucode
from fwb.diff import changed_sectors, ranges
from fwb.errors import BuildError
from fwb.ucode import build_ucode
from tests.paths import SPANS, base as factory, base_path, microcode, microcode_image, microcode_path, sha256


class Microcode(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = build_ucode(factory(), microcode())

    def test_matches_reference(self):
        differences = ranges(changed_sectors(self.result.image, microcode_image()))
        self.assertEqual(differences, (), f'reference differs in {differences}')
        self.assertEqual((self.result.old_revision, self.result.new_revision), (0x426, 0x43B))
        self.assertEqual(self.result.raw_ranges, SPANS)
        self.assertEqual([c.name for c in self.result.checks if c.ok], ['ucode-slots', 'ucode-fit'])

    def test_rejects_unapproved_and_damaged_updates(self):
        original = factory()[0xD91000:0xD91000 + 0x35400]
        damaged = bytearray(microcode())
        damaged[0x200] ^= 1
        for update, reason in [(original, 'approved'), (damaged, 'checksum')]:
            with self.subTest(reason=reason), self.assertRaisesRegex(BuildError, reason):
                build_ucode(factory(), bytes(update))

    def test_slots_must_match_even_when_both_are_valid(self):
        base = bytearray(factory())
        base[0xE91000:0xECB000] = microcode().ljust(0x3A000, b'\xff')
        with self.assertRaisesRegex(BuildError, 'differ'):
            build_ucode(bytes(base), microcode())

    def test_damaged_base_refused(self):
        for offset in (0xDCB000, 0xECB00F, 0xD90110, 0xE90990,
                       0xFFFFC0, 0xFBFFC0, 0xE90FE8, 0xDC7FFF, 0xD90032):
            with self.subTest(offset=hex(offset)), self.assertRaises(BuildError):
                base = bytearray(factory())
                base[offset] ^= 1
                build_ucode(bytes(base), microcode())

    def test_upgrade_only(self):
        with self.assertRaisesRegex(BuildError, 'revision'):
            build_ucode(self.result.image, microcode())

    def test_standalone_rejects_candidate_damage(self):
        base, candidate, update = factory(), microcode_image(), microcode()
        for offset, check in [(0xD90140, 'ucode-fit'), (0xE909C0, 'ucode-fit'),
                              (0xFBFFC0, 'ucode-fit'), (0xFFFFC0, 'ucode-fit'),
                              (0xDCB000, 'ucode-slots'), (0xEC8000, 'ucode-slots'),
                              (0x1000, 'ucode-slots')]:
            with self.subTest(offset=hex(offset)):
                damaged = bytearray(candidate)
                damaged[offset] ^= 1
                result = ucode.verify_ucode(base, bytes(damaged), update)
                self.assertIn(check, [c.name for c in result.checks if not c.ok])
                self.assertEqual(result.raw_ranges, SPANS)
        short = ucode.verify_ucode(base, candidate[:-1], update)
        self.assertTrue(any(not c.ok for c in short.checks))

    def test_standalone_cli_checks_both_slots(self):
        with TemporaryDirectory(prefix='fwb-test-ucode-prove-') as tmp:
            root = Path(tmp)
            mixed = bytearray(microcode_image())
            mixed[0xD91000:0xDCB000] = factory()[0xD91000:0xDCB000]
            mixed_path = root / 'mixed.bin'
            mixed_path.write_bytes(mixed)
            good_path = root / 'good.bin'
            good_path.write_bytes(microcode_image())
            for image, expected in [(mixed_path, 1), (good_path, 0)]:
                with self.subTest(image=image.name):
                    out = root / str(expected)
                    proc = subprocess.run([sys.executable, '-m', 'fwb', 'prove', '--base', base_path(),
                                           '--image', image, '--microcode', microcode_path(), '--name', 'ucode',
                                           '--out', out], capture_output=True, text=True)
                    self.assertEqual(proc.returncode, expected, proc.stderr)
                    report = (out / 'REPORT.md').read_text()
                    self.assertIn('PASS ucode-fit', report)
                    if expected == 1:
                        self.assertEqual([p.name for p in out.iterdir()], ['REPORT.md'])
                        self.assertIn('FAIL ucode-slots', report)
                        self.assertEqual(report.splitlines()[-1], 'VERDICT: FAIL')
                    else:
                        self.assertIn('PASS ucode-slots', report)
                        self.assertEqual(report.splitlines()[-1], 'VERDICT: PASS')
                        self.assertTrue((out / 'ucode.bin').read_bytes() == microcode_image())

    def test_standalone_cli_refuses_manual_declarations(self):
        leaf = '17088572-377f-44ef-8f4e-b09fff46a070:1'
        with TemporaryDirectory(prefix='fwb-test-ucode-args-') as tmp:
            for flag, value in [('--raw', 'd91000:dc8000'), ('--changed', leaf),
                                ('--payload', leaf + '=unused'), ('--message-row', 'unused')]:
                with self.subTest(flag=flag):
                    proc = subprocess.run([sys.executable, '-m', 'fwb', 'prove', '--base', base_path(),
                                           '--image', base_path(), '--microcode', microcode_path(), flag, value,
                                           '--name', 'ucode', '--out', Path(tmp) / flag],
                                          capture_output=True, text=True)
                    self.assertEqual(proc.returncode, 2)
                    self.assertIn(flag, proc.stderr)
    def test_build_and_proof(self):
        with TemporaryDirectory(prefix='fwb-test-ucode-') as tmp:
            out = Path(tmp) / 'out'
            proc = subprocess.run([sys.executable, '-m', 'fwb', 'build', '--base', base_path(),
                                   '--base2', base_path(), '--microcode', microcode_path(), '--name', 'ucode',
                                   '--out', out], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(sorted(p.name for p in out.iterdir()),
                             ['REPORT.md', 'base.sha256', 'ucode.bin', 'ucode.layout'])
            sectors = changed_sectors(factory(), (out / 'ucode.bin').read_bytes())
            self.assertEqual(len(sectors), 110)
            self.assertEqual(ranges(sectors), SPANS)
            self.assertEqual((out / 'ucode.layout').read_text(), '00d91000:00dc7fff r0\n00e91000:00ec7fff r1\n')
            self.assertEqual((out / 'base.sha256').read_text(), sha256(factory()) + '\n')
            report = (out / 'REPORT.md').read_text()
            self.assertIn('PASS ucode-slots', report)
            self.assertIn('PASS ucode-fit', report)
            self.assertEqual(report.splitlines()[-1], 'VERDICT: PASS')


class SelectUpdate(unittest.TestCase):
    def test_picks_the_known_update_from_a_container(self):
        other = bytearray(2048)
        other[:4], other[4:8], other[32:36] = b'\x01\0\0\0', b'\x0c\0\0\0', (2048).to_bytes(4, 'little')
        update = microcode()
        for container in (update, bytes(other) + update, update + bytes(other)):
            self.assertTrue(ucode.select_update(container) == update)

    def test_refuses_files_without_a_known_update(self):
        other = bytearray(2048)
        other[:4], other[4:8], other[32:36] = b'\x01\0\0\0', b'\x0c\0\0\0', (2048).to_bytes(4, 'little')
        for bad, listed in ((b'', 'none'), (b'<html>' * 100, 'none'), (bytes(other), '0xc')):
            with self.subTest(listed=listed), self.assertRaisesRegex(BuildError, listed):
                ucode.select_update(bad)
