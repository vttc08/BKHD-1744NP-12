"""Read and rebuild the compressed main firmware volume of a full R004 SPI image."""
import hashlib
from dataclasses import dataclass
from uuid import UUID

from . import ffs, lzma_edk2 as lz
from .errors import BuildError

IMAGE_SIZE = 0x1000000
MAIN_FV = 0x670000
MAIN_FV_LEN = 0x400000
NESTED_OFFSET = 0x10
NESTED_LEN = 0xFF5000
MAIN_GUID = UUID('4F1C52D3-D824-4D2A-A2F0-EC40C23C5916')
OUTER_GUID = UUID('9E21FD93-9C72-4C15-8C4B-E77F1DB2D792')
NESTED_GUID = UUID('5C60F367-A505-419A-859E-2A4FF6CA6FE5')
LOGO_GUID = UUID('7BB28B99-61BB-11D5-9A5D-0090273FC14D')
SETUP_GUID = UUID('899407D7-99FE-43D8-9A21-79EC328CAC21')
_DESCRIPTOR = bytes.fromhex('5aa5f00f0300040008021046b0011400')
BIOS_VERSION = 'GF1744NP12V11R004'
# Early boot code that neither the microcode, the menu nor the logo change touches. The two gaps are the
# microcode slots. The version text itself is only stored compressed, so the code identifies the release.
_VERSION_RANGES = ((0xA70000, 0xD91000), (0xDCB000, 0xE91000), (0xECB000, IMAGE_SIZE))
_VERSION_SHA256 = 'a6f1f8da88905284a2c4b809c6f3d906d20fc326d177135072c0b54e6b301f2a'


@dataclass(frozen=True)
class Replacement:
    guid: UUID
    section_type: int
    body: bytes


@dataclass(frozen=True)
class Replaced:
    guid: UUID
    section_type: int
    offset: int
    old_size: int
    new_size: int
    pad_size: int


@dataclass(frozen=True)
class BuildResult:
    image: bytes
    nested: bytes
    replaced: tuple[Replaced, ...]


def check_version(image: bytes) -> None:
    """Refuse everything but a full dump of the one BIOS release this builder was written for."""
    if len(image) != IMAGE_SIZE:
        raise BuildError(f'expected a 16 MiB dump ({IMAGE_SIZE} bytes), got {len(image)} bytes')
    digest = hashlib.sha256(b''.join(image[a:b] for a, b in _VERSION_RANGES)).hexdigest()
    if digest != _VERSION_SHA256:
        raise BuildError(f'boot code does not match BIOS {BIOS_VERSION}: a different version, or a bad read '
                         f'(SHA-256 {digest}, expected {_VERSION_SHA256})')


def outer_file_stream(image, strict):
    if len(image) != IMAGE_SIZE or image[16:32] != _DESCRIPTOR:
        raise BuildError('expected a 16 MiB R004 flash read with its descriptor')
    buf = image[MAIN_FV:MAIN_FV + MAIN_FV_LEN]
    v = ffs.parse_volume(buf)
    if (v.guid, v.length) != (MAIN_GUID, MAIN_FV_LEN) or not v.files:
        raise BuildError('unexpected main volume')
    outer, *rest = v.files
    if (outer.guid, outer.offset, outer.type, outer.attrs) != (OUTER_GUID, 0x78, 0x0b, 0):
        raise BuildError('unexpected main volume file')
    if rest:
        raise BuildError(f'unexpected file after outer file at image offset {MAIN_FV + rest[0].offset:#x}')
    sections = buf[outer.offset + ffs.FILE_HEADER:outer.offset + outer.size]
    entries = ffs.parse_sections(sections)
    if len(entries) != 1 or (entries[0].guid, entries[0].attrs, entries[0].header_size) != (ffs.LZMA_GUID, 1, 24):
        raise BuildError('expected a single LZMA GUID-defined section')
    return outer, ffs.section_body(sections, entries[0])


def nested_volume(stream: bytes) -> bytes:
    return stream[NESTED_OFFSET:NESTED_OFFSET + NESTED_LEN]


def unpack_main(image: bytes, strict: bool = True) -> bytes:
    try:
        _, stream = outer_file_stream(image, strict)
        if len(stream) < 13 or int.from_bytes(stream[5:13], 'little') != NESTED_OFFSET + NESTED_LEN:
            raise BuildError('unexpected expanded main volume size')
        if strict and not lz.is_vendor_form(stream):
            raise BuildError('outer stream differs from vendor form')
        plain = lz.decompress(stream)
        sections = ffs.parse_sections(plain)
        if tuple((s.type, s.size) for s in sections) != ((0x19, 12), (0x17, NESTED_LEN + 4)):
            raise BuildError('unexpected unpacked main sections')
        nested = ffs.parse_volume(nested_volume(plain))
        if (nested.guid, nested.length) != (NESTED_GUID, NESTED_LEN):
            raise BuildError('unexpected nested volume')
        return plain
    except (ffs.FormatError, lz.StreamFormError, OSError) as exc:
        raise BuildError(f'cannot unpack main volume: {exc}') from exc


def _leaves(blob):
    for section in ffs.parse_sections(blob):
        body = ffs.section_body(blob, section)
        if section.guid == ffs.LZMA_GUID:
            yield from _leaves(lz.decompress(body))
        else:
            yield section.type, body


def leaf_sections(file_bytes: bytes) -> tuple[tuple[int, bytes], ...]:
    try:
        return tuple(_leaves(file_bytes[ffs.FILE_HEADER:]))
    except (ffs.FormatError, lz.StreamFormError, OSError, RecursionError) as exc:
        raise BuildError(f'cannot read file sections: {exc}') from exc


def _replace_sections(blob, replacement):
    """Keep the full original encoding of each unaffected sibling and subtree."""
    parts = []
    matches = 0
    for section in ffs.parse_sections(blob):
        raw = blob[section.offset:section.offset + section.size]
        body = ffs.section_body(blob, section)
        if section.guid == ffs.LZMA_GUID:
            plain = lz.decompress(body)
            edited, count = _replace_sections(plain, replacement)
            matches += count
            if edited != plain:
                if section.header_size != 24 or section.attrs != 1:
                    raise BuildError('unexpected LZMA wrapper around replacement')
                raw = ffs.build_guided_section(ffs.LZMA_GUID, 1, lz.compress(edited))
        elif section.type == replacement.section_type:
            matches += 1
            if body != replacement.body:
                raw = ffs.build_section(section.type, raw[4:section.header_size] + replacement.body)
        parts.append(raw)
    return ffs.join_sections(parts), matches


def replace_leaf(nested: bytes, r: Replacement) -> tuple[bytes, Replaced]:
    try:
        candidates = [f for f in ffs.parse_volume(nested).files if f.guid == r.guid and f.type != ffs.PAD_TYPE]
        if len(candidates) != 1:
            raise BuildError(f'expected exactly one file named {r.guid}')
        f = candidates[0]
        end = f.offset + f.size
        body = nested[f.offset + ffs.FILE_HEADER:end]
        edited, count = _replace_sections(body, r)
        if count != 1:
            raise BuildError(f'expected one leaf of type {r.section_type:#x} in {f.guid}, found {count}')
        if body == edited:
            return nested, Replaced(f.guid, r.section_type, f.offset, f.size, f.size, 0)
        file = ffs.build_file(f.guid, f.type, f.attrs, edited)
        slot_end = ffs.align8(end)
        gap = slot_end - ffs.align8(f.offset + len(file))
        if gap < 0:
            raise BuildError(f'too large for {f.guid} slot by {-gap:#x} bytes after alignment')
        if 0 < gap < ffs.FILE_HEADER:
            raise BuildError(f'pad gap of {gap} bytes is too small for a file')
        pad = ffs.build_pad_file(gap) if gap else b''
        slot = file + b'\xff' * (-len(file) % 8) + pad
        result = nested[:f.offset] + slot + nested[slot_end:]
        return result, Replaced(f.guid, r.section_type, f.offset, f.size, len(file), gap)
    except (ffs.FormatError, lz.StreamFormError, OSError, RecursionError) as exc:
        raise BuildError(f'cannot replace leaf in {r.guid}: {exc}') from exc


def build(base: bytes, replacements: list[Replacement]) -> BuildResult:
    plain = unpack_main(base)
    original = nested_volume(plain)
    if len({r.guid for r in replacements}) != len(replacements):
        raise BuildError('duplicate file replacement')
    nested = original
    replaced = []
    for r in replacements:
        nested, record = replace_leaf(nested, r)
        replaced.append(record)
    if nested == original:
        return BuildResult(base, original, tuple(replaced))
    try:
        outer, _ = outer_file_stream(base, True)
        stream = lz.compress(plain[:NESTED_OFFSET] + nested)
        section = ffs.build_guided_section(ffs.LZMA_GUID, 1, stream)
        file = ffs.build_file(outer.guid, outer.type, outer.attrs, section)
    except (ffs.FormatError, lz.StreamFormError, OSError) as exc:
        raise BuildError(f'cannot rebuild outer file: {exc}') from exc
    if outer.offset + len(file) > MAIN_FV_LEN:
        raise BuildError('too large for main volume')
    start = MAIN_FV + outer.offset
    end = start + max(outer.size, len(file))
    image = base[:start] + file + b'\xff' * (end - start - len(file)) + base[end:]
    if nested_volume(unpack_main(image)) != nested:
        raise BuildError('nested volume failed read-back')
    return BuildResult(image, nested, tuple(replaced))
