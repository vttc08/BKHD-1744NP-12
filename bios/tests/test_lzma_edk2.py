import unittest

from fwb import lzma_edk2 as lz
from tests.paths import base, outer_stream, sha256


class StreamForm(unittest.TestCase):
    def test_factory_stream_is_vendor_form(self):
        s = outer_stream(base())
        self.assertEqual(len(s), 0x313B40)
        self.assertEqual(lz.check(s), lz.DecodeInfo(res=0, status=4, consumed=0x313B33, produced=0xFF5010))
        self.assertTrue(lz.is_vendor_form(s))
        self.assertEqual(sha256(lz.decompress(s)), '7e609e6ec038b147e49d2bc04370b156032a24cf4cb6185e36a422132cf2de51')
    def test_compress_gives_vendor_form(self):
        plain = lz.decompress(outer_stream(base()))
        s = lz.compress(plain)
        self.assertEqual(s[:13], bytes.fromhex('5d00000001') + (0xFF5010).to_bytes(8, 'little'))
        self.assertTrue(lz.is_vendor_form(s))
        self.assertEqual(lz.decompress(s), plain)
    def test_small_input_keeps_16mib_dictionary(self):
        s = lz.compress(b'A' * 1000)
        self.assertEqual(s[:13], bytes.fromhex('5d00000001') + (1000).to_bytes(8, 'little'))
        self.assertTrue(lz.is_vendor_form(s))
    def test_truncated_stream_is_rejected(self):
        s = outer_stream(base())
        self.assertFalse(lz.is_vendor_form(s[:-1]))
        with self.assertRaises(lz.StreamFormError):
            lz.decompress(s[:-1])
