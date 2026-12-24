"""Test inputs. No dump is shipped, so tests that need one are skipped unless you name your own.

FWB_TEST_READ       a factory GF1744NP12V11R004 read (microcode 0x426, menus still hidden)
FWB_TEST_MICROCODE  Intel's intel-ucode/06-9a-04 file, or the single 0x43B update
FWB_UEFIEXTRACT     UEFIExtract, unless it is on PATH
"""
import hashlib
import os
import unittest
from functools import lru_cache
from pathlib import Path
from uuid import UUID

from fwb.image import SETUP_GUID, check_version, leaf_sections, nested_volume, unpack_main
from fwb.proof import find_uefiextract
from fwb.ucode import select_update
from fwb import ffs

ROOT = Path(__file__).resolve().parent.parent
LOGO_JPG = Path(__file__).with_name('logo-684x372.jpg')
SLOT_RANGES_SHA256 = '14c1e290b47c70e951a5c6d76e2db46ab1f14539162a817b3ab2f7f261c10087'
SPANS = ((0xD91000, 0xDC8000), (0xE91000, 0xEC8000))


def _from_env(name):
    value = os.environ.get(name)
    if not value:
        raise unittest.SkipTest(f'{name} is not set')
    return Path(value).resolve()


def base_path():
    path = _from_env('FWB_TEST_READ')
    if find_uefiextract() is None:
        raise unittest.SkipTest('UEFIExtract not found')
    return path


@lru_cache(maxsize=None)
def data(path):
    return Path(path).read_bytes()


def base():
    image = data(base_path())
    check_version(image)
    return image


def microcode_path():
    return _from_env('FWB_TEST_MICROCODE')


def microcode():
    return select_update(data(microcode_path()))


@lru_cache(maxsize=None)
def setup_body():
    """The factory Setup module of the test read."""
    nested = nested_volume(unpack_main(base()))
    file, = (f for f in ffs.parse_volume(nested).files if f.guid == UUID(str(SETUP_GUID)))
    return dict(leaf_sections(nested[file.offset:file.offset + file.size]))[0x10]


@lru_cache(maxsize=None)
def microcode_image():
    """The test read with both slots replaced by hand, to compare the builder with."""
    image = bytearray(base())
    for start, _ in SPANS:
        image[start:start + 0x3A000] = microcode().ljust(0x3A000, b'\xff')
    assert sha256(b''.join(image[a:b] for a, b in SPANS)) == SLOT_RANGES_SHA256
    return bytes(image)


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def outer_stream(image):
    """The LZMA stream of the main volume's one file (header included)."""
    size = int.from_bytes(image[0x670090:0x670093], 'little')
    return image[0x6700A8:0x670090 + size]
