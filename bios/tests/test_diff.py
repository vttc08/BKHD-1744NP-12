import unittest

from fwb.diff import ChangedSector, changed_sectors, layout_text, ranges, same_code
from tests.paths import base, microcode_image


class Diff(unittest.TestCase):
    def test_microcode_candidate(self):
        s = changed_sectors(base(), microcode_image())
        self.assertEqual(len(s), 110)
        self.assertEqual(ranges(s), ((0xD91000, 0xDC8000), (0xE91000, 0xEC8000)))
        self.assertEqual(layout_text(ranges(s)), '00d91000:00dc7fff r0\n00e91000:00ec7fff r1\n')

    def test_erase_need(self):
        a = b'\xff' * 0x2000
        self.assertEqual(changed_sectors(a, b'\x0f' + a[1:]), (ChangedSector(0, 1, False),))
        self.assertEqual(changed_sectors(b'\x0f' + a[1:], a), (ChangedSector(0, 1, True),))

    def test_same_code(self):
        a = base()
        me = bytearray(a)
        me[0x240000] ^= 1
        me[0x601000] ^= 1
        self.assertTrue(same_code(a, bytes(me)))
        code = bytearray(a)
        code[0x700000] ^= 1
        self.assertFalse(same_code(a, bytes(code)))
