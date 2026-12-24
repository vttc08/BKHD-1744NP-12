import hashlib
import unittest
from uuid import UUID

from fwb import ffs, lzma_edk2 as lz
from fwb.image import (BuildError, LOGO_GUID, MAIN_FV, MAIN_FV_LEN, SETUP_GUID, Replacement, build,
                       check_version, leaf_sections, nested_volume, outer_file_stream, unpack_main)
from fwb.logo import check_logo_jpeg
from tests.paths import LOGO_JPG, base as factory, data, outer_stream

JPG = data(LOGO_JPG)
LOGO = Replacement(LOGO_GUID, 0x19, JPG)
NESTED = nested_volume(unpack_main(factory()))
UI = 'Logo.bmp\0'.encode('utf-16-le')
R = build(factory(), [LOGO])


def noise(n):
    return b''.join(hashlib.sha256(i.to_bytes(8, 'little')).digest()
                    for i in range((n + 31) // 32))[:n]


class Build(unittest.TestCase):
    def test_base_reports_first_extra_file_offset(self):
        base = bytearray(factory())
        volume = ffs.parse_volume(base[MAIN_FV:MAIN_FV + MAIN_FV_LEN])
        offset = MAIN_FV + volume.free_offset
        pads = ffs.build_pad_file(24) * 2
        base[offset:offset + len(pads)] = pads
        with self.assertRaisesRegex(BuildError, f'{offset:#x}'):
            outer_file_stream(base, strict=True)

    def test_frame_without_a_scan_is_refused(self):
        sof = JPG.index(b'\xff\xc0')
        frame_end = sof + 2 + int.from_bytes(JPG[sof + 2:sof + 4], 'big')
        truncated = JPG[:frame_end] + b'\xff\xd9'
        with self.assertRaises(BuildError):
            check_logo_jpeg(truncated)

    def test_scan_header_and_entropy_data_are_required(self):
        sos = JPG.index(b'\xff\xda')
        end = sos + 2 + int.from_bytes(JPG[sos + 2:sos + 4], 'big')
        for bad in (JPG[:sos + 2] + b'\x00\x02' + JPG[end:],
                    JPG[:sos + 5] + b'\xff' + JPG[sos + 6:],
                    JPG[:end] + b'\xff\xd9', JPG[:end] + b'\xff\xd0\xff\xd9'):
            with self.subTest(tail=bad[end:end + 8]):
                with self.assertRaises(BuildError):
                    check_logo_jpeg(bad)

    def test_no_replacement_returns_the_base(self):
        base = factory()
        self.assertEqual(build(base, []).image, base)
        same = leaf_sections(NESTED[0xF3DF58:0xF3DF58 + 0x806D])[0][1]
        self.assertEqual(build(base, [Replacement(LOGO_GUID, 0x19, same)]).image, base)
    def test_logo_changes_only_its_slot(self):
        base = factory()
        self.assertEqual(R.image[:0x670078], base[:0x670078])
        self.assertEqual(R.image[0x983BE8:], base[0x983BE8:])
        self.assertEqual(R.nested[:0xF3DF58], NESTED[:0xF3DF58])
        self.assertEqual(R.nested[0xF45FC8:], NESTED[0xF45FC8:])
        (rep,) = R.replaced
        self.assertEqual((rep.guid, rep.section_type, rep.offset, rep.old_size), (LOGO_GUID, 0x19, 0xF3DF58, 0x806D))
        self.assertEqual(ffs.align8(0xF3DF58 + rep.new_size) + rep.pad_size, 0xF45FC8)
        self.assertEqual(leaf_sections(R.nested[0xF3DF58:0xF3DF58 + rep.new_size]), ((0x19, JPG), (0x15, UI)))
    def test_logo_result_is_well_formed(self):
        v = ffs.parse_volume(R.nested)
        self.assertEqual(len(v.files), 349)
        pads = [f for f in v.files if f.type == ffs.PAD_TYPE]
        self.assertEqual(len(pads), 1)
        self.assertEqual(pads[0].offset + pads[0].size, 0xF45FC8)
        main = ffs.parse_volume(R.image[0x670000:0xA70000])
        self.assertEqual(len(main.files), 1)
        self.assertTrue(lz.is_vendor_form(outer_stream(R.image)))
        self.assertEqual(nested_volume(unpack_main(R.image)), R.nested)
    def test_same_size_change_in_setup_moves_nothing(self):
        f_bytes = NESTED[0x5A7430:0x5A7430 + 0xFF72A]
        pe = dict(leaf_sections(f_bytes))[0x10]
        patched = pe[:-1] + bytes([pe[-1] ^ 1])
        r = build(factory(), [Replacement(SETUP_GUID, 0x10, patched)])
        self.assertEqual(sum(a != b for a, b in zip(r.nested, NESTED)), 1)
        self.assertEqual((r.replaced[0].new_size, r.replaced[0].pad_size), (0xFF72A, 0))
        self.assertEqual(len(ffs.parse_volume(r.nested).files), 348)
    def test_refusals(self):
        base = factory()
        with self.assertRaisesRegex(BuildError, 'too large'):
            build(base, [Replacement(LOGO_GUID, 0x19, noise(0x10000))])
        with self.assertRaises(BuildError):
            build(base, [Replacement(UUID(int=1), 0x19, JPG)])
        with self.assertRaises(BuildError):
            build(base, [Replacement(LOGO_GUID, 0x10, JPG)])
        with self.assertRaises(BuildError):
            build(base, [LOGO, LOGO])
    def test_not_an_r004_image(self):
        for bad in (factory()[:-1], factory()[:0xFFFFF0] + bytes(16), factory()[:0xA80000] + b'x' + factory()[0xA80001:]):
            with self.assertRaises(BuildError): check_version(bad)
        with self.assertRaises(BuildError): unpack_main(factory()[:-1])
        bad = bytearray(factory()); bad[0x700000] ^= 1
        with self.assertRaises(BuildError): unpack_main(bytes(bad))
    def test_logo_picture_format(self):
        factory = leaf_sections(NESTED[0xF3DF58:0xF3DF58 + 0x806D])[0][1]
        check_logo_jpeg(factory); check_logo_jpeg(JPG)
        i = JPG.index(b'\xff\xc0')
        for bad in (b'\x89PNG' + JPG[4:], JPG[:i] + b'\xff\xc2' + JPG[i + 2:], JPG[:-2],
                    JPG[:i + 5] + b'\x01\x00' + JPG[i + 7:]):
            with self.assertRaises(BuildError): check_logo_jpeg(bad)
