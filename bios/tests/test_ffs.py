import struct
import unittest
from uuid import UUID

from fwb import ffs, lzma_edk2 as lz
from tests.paths import base, outer_stream

MAIN = base()[0x670000:0xA70000]
NESTED = lz.decompress(outer_stream(base()))[0x10:0x10 + 0xFF5000]


def by_guid(volume, name):
    file, = (f for f in volume.files if f.guid == UUID(name))
    return file


def damaged_header(buf, offset, value):
    header = bytearray(buf[:0x48])
    header[offset:offset + len(value)] = value
    header[0x32:0x34] = b'\0\0'
    struct.pack_into('<H', header, 0x32, -sum(struct.unpack('<36H', header)) & 0xffff)
    return bytes(header) + buf[len(header):]


class Structures(unittest.TestCase):
    def test_checksummed_but_invalid_volume_headers(self):
        for volume in (MAIN, NESTED):
            attrs = int.from_bytes(volume[0x2c:0x30], 'little')
            for offset, value in [(0x37, b'\0'), (0x10, UUID(int=0).bytes_le),
                                  (0x2c, (attrs & ~0x800).to_bytes(4, 'little')),
                                  (0x38, (1).to_bytes(4, 'little')), (0x40, b'\x01')]:
                with self.subTest(length=len(volume), offset=offset):
                    with self.assertRaises(ffs.FormatError):
                        ffs.parse_volume(damaged_header(volume, offset, value))

    def test_nested_volume(self):
        v = ffs.parse_volume(NESTED)
        self.assertEqual((str(v.guid).upper(), v.length, v.first_file, len(v.files), v.free_offset),
                         ('5C60F367-A505-419A-859E-2A4FF6CA6FE5', 0xFF5000, 0x78, 348, 0xFF4970))
        logo = by_guid(v, '7BB28B99-61BB-11D5-9A5D-0090273FC14D')
        self.assertEqual((logo.offset, logo.size, logo.type), (0xF3DF58, 0x806D, 0x02))
        setup = by_guid(v, '899407D7-99FE-43D8-9A21-79EC328CAC21')
        self.assertEqual((setup.offset, setup.size, setup.type), (0x5A7430, 0xFF72A, 0x07))
        tse = by_guid(v, 'B1DA0ADF-4F77-4070-A88E-BFFE1C60529A')
        self.assertEqual((tse.offset, tse.size), (0xF0EF50, 0x2F001))
        self.assertFalse(any(f.type == ffs.PAD_TYPE for f in v.files))
    def test_main_volume(self):
        v = ffs.parse_volume(MAIN)
        self.assertEqual(len(v.files), 1)
        f = v.files[0]
        self.assertEqual((str(f.guid).upper(), f.offset, f.size, f.type, f.attrs, v.free_offset),
                         ('9E21FD93-9C72-4C15-8C4B-E77F1DB2D792', 0x78, 0x313B70, 0x0B, 0x00, 0x313BE8))
    def test_setup_sections(self):
        f = by_guid(ffs.parse_volume(NESTED), '899407D7-99FE-43D8-9A21-79EC328CAC21')
        secs = ffs.parse_sections(NESTED[f.offset + 24:f.offset + f.size])
        self.assertEqual([s.type for s in secs], [0x13, 0x10, 0x15, 0x14])
        self.assertEqual(secs[1].size, 0xFF684)
    def test_every_file_rebuilds_to_its_own_bytes(self):
        for f in ffs.parse_volume(NESTED).files:
            raw = NESTED[f.offset:f.offset + f.size]
            self.assertEqual(ffs.build_file(f.guid, f.type, f.attrs, raw[24:]), raw)
    def test_logo_section_rebuilds_to_its_own_bytes(self):
        raw = NESTED[0xF3DF58 + 24:0xF3DF58 + 0x806D]
        (s,) = ffs.parse_sections(raw)
        self.assertEqual((s.type, s.guid, s.attrs, s.header_size), (0x02, ffs.LZMA_GUID, 1, 0x18))
        self.assertEqual(ffs.build_guided_section(ffs.LZMA_GUID, 1, ffs.section_body(raw, s)), raw)
        inner = lz.decompress(ffs.section_body(raw, s))
        a, b = ffs.parse_sections(inner)
        self.assertEqual((a.type, a.size, b.type, b.size, len(inner)), (0x19, 0x92C5, 0x15, 0x16, 0x92DE))
        self.assertEqual(ffs.join_sections([ffs.build_section(0x19, ffs.section_body(inner, a)),
                                            ffs.build_section(0x15, ffs.section_body(inner, b))]), inner)
    def test_pad_file_is_factory_form(self):
        self.assertEqual(ffs.build_pad_file(0x58), bytes.fromhex('ff' * 16 + 'c8aaf000580000f8') + b'\xff' * 0x40)
        self.assertEqual(ffs.build_pad_file(0x2E8)[:24], bytes.fromhex('ff' * 16 + '36aaf000e80200f8'))
        with self.assertRaises(ffs.FormatError):
            ffs.build_pad_file(23)
    def test_damage_is_detected(self):
        bad = bytearray(NESTED); bad[0xF3DF58 + 20] ^= 1            # logo file size field
        with self.assertRaises(ffs.FormatError): ffs.parse_volume(bytes(bad))
        bad = bytearray(NESTED); bad[0xFF4970 + 5] = 0               # free space not empty
        with self.assertRaises(ffs.FormatError): ffs.parse_volume(bytes(bad))
        bad = bytearray(NESTED); bad[0x30] ^= 1                      # volume header
        with self.assertRaises(ffs.FormatError): ffs.parse_volume(bytes(bad))
