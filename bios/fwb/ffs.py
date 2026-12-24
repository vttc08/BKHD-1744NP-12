"""PI firmware volume, normal FFS file and section framing used by R004."""
import struct
from dataclasses import dataclass
from uuid import UUID

LZMA_GUID = UUID('EE4E5898-3914-4259-9D6E-DC7BD79403CF')
PAD_TYPE = 0xF0
FILE_HEADER = 24
_PAD_GUID = UUID(bytes=b'\xff' * 16)
_FFS2_GUID = UUID('8C8CE578-8A3D-4F1C-9935-896185C32DD3')


class FormatError(ValueError):
    pass


@dataclass(frozen=True)
class FfsFile:
    offset: int
    guid: UUID
    type: int
    attrs: int
    size: int


@dataclass(frozen=True)
class Volume:
    guid: UUID
    length: int
    first_file: int
    files: tuple[FfsFile, ...]
    free_offset: int


@dataclass(frozen=True)
class Section:
    offset: int
    type: int
    size: int
    header_size: int
    guid: UUID | None
    attrs: int | None


def align8(n: int) -> int:
    return (n + 7) & ~7


def _uint(buf, start, width):
    return int.from_bytes(buf[start:start + width], 'little')


def file_header_ok(header: bytes) -> bool:
    return len(header) == FILE_HEADER and (sum(header) - header[17] - header[23]) & 0xff == 0


def _file(buf, pos, length):
    h = buf[pos:pos + FILE_HEADER]
    if not file_header_ok(h) or h[17] != 0xaa or h[23] != 0xf8 or h[19] & 0x41:
        raise FormatError(f'invalid file header at {pos:#x}')
    size = _uint(h, 20, 3)
    if size < FILE_HEADER or pos + size > length:
        raise FormatError(f'invalid file size at {pos:#x}')
    return FfsFile(pos, UUID(bytes_le=bytes(h[:16])), h[18], h[19], size)


def parse_volume(buf: bytes) -> Volume:
    if len(buf) < 0x48 or buf[0x28:0x2c] != b'_FVH' or _uint(buf, 0x30, 2) != 0x48:
        raise FormatError('invalid volume header')
    length = _uint(buf, 0x20, 8)
    if not 0x48 <= length <= len(buf) or sum(struct.unpack_from('<36H', buf)) & 0xffff:
        raise FormatError('invalid volume length or checksum')
    if buf[0x37] != 2 or buf[0x10:0x20] != _FFS2_GUID.bytes_le:
        raise FormatError('expected volume revision 2 and the R004 FFS v2 filesystem GUID')
    if not _uint(buf, 0x2c, 4) & 0x800:
        raise FormatError('volume erase polarity must be set')
    # The supported 0x48-byte header holds one block run and its terminator.
    blocks, block_size, end_count, end_size = struct.unpack_from('<4I', buf, 0x38)
    if blocks * block_size != length or (end_count, end_size) != (0, 0):
        raise FormatError('invalid volume block map')
    ext = _uint(buf, 0x34, 2)
    first, guid = 0x48, UUID(int=0)
    if ext:
        if ext < first or ext + 20 > length:
            raise FormatError('invalid extended volume header offset')
        size = _uint(buf, ext + 16, 4)
        first = align8(ext + size)
        if size < 20 or first > length:
            raise FormatError('invalid extended volume header size')
        guid = UUID(bytes_le=bytes(buf[ext:ext + 16]))
        if ext == 0x48 + FILE_HEADER:
            wrapper = _file(buf, 0x48, length)
            if wrapper.type != PAD_TYPE or wrapper.size != FILE_HEADER + size:
                raise FormatError('invalid extended header padding file')
        if buf[ext + size:first] != b'\xff' * (first - ext - size):
            raise FormatError('invalid extended header alignment')
    files = []
    pos = first
    while pos < length:
        if buf[pos:min(pos + FILE_HEADER, length)] == b'\xff' * min(FILE_HEADER, length - pos):
            if buf.count(b'\xff', pos, length) != length - pos:
                raise FormatError(f'non-erased free space at or after {pos:#x}')
            break
        f = _file(buf, pos, length)
        files.append(f)
        end = pos + f.size
        pos = min(align8(end), length)
        if buf[end:pos] != b'\xff' * (pos - end):
            raise FormatError(f'invalid file alignment at {end:#x}')
    return Volume(guid, length, first, tuple(files), pos)


def parse_sections(blob: bytes) -> tuple[Section, ...]:
    result = []
    pos = 0
    while pos < len(blob):
        if pos + 4 > len(blob):
            raise FormatError(f'truncated section header at {pos:#x}')
        size, kind = _uint(blob, pos, 3), blob[pos + 3]
        end = pos + size
        if size < 4 or end > len(blob) or size == 0xffffff:
            raise FormatError(f'invalid section size at {pos:#x}')
        header, guid, attrs = 4, None, None
        if kind == 2:
            header = _uint(blob, pos + 20, 2)
            if not 24 <= header <= size:
                raise FormatError(f'invalid guided section header at {pos:#x}')
            guid = UUID(bytes_le=bytes(blob[pos + 4:pos + 20]))
            attrs = _uint(blob, pos + 22, 2)
        result.append(Section(pos, kind, size, header, guid, attrs))
        if end == len(blob):
            break
        pos = (end + 3) & ~3
        if pos >= len(blob) or any(blob[end:pos]):
            raise FormatError(f'invalid section alignment at {end:#x}')
    return tuple(result)


def section_body(blob: bytes, s: Section) -> bytes:
    return blob[s.offset + s.header_size:s.offset + s.size]


def _size24(n):
    if not 0 <= n < 0xffffff:
        raise FormatError(f'size {n:#x} requires an extended header')
    return n.to_bytes(3, 'little')


def build_section(type: int, body: bytes) -> bytes:
    return _size24(4 + len(body)) + bytes([type]) + body


def build_guided_section(guid: UUID, attrs: int, payload: bytes) -> bytes:
    return build_section(2, guid.bytes_le + struct.pack('<HH', 24, attrs) + payload)


def join_sections(sections: list[bytes]) -> bytes:
    pieces = []
    for i, section in enumerate(sections):
        pieces.append(section)
        if i + 1 < len(sections):
            pieces.append(bytes(-len(section) % 4))
    return b''.join(pieces)


def build_file(guid: UUID, type: int, attrs: int, body: bytes) -> bytes:
    if attrs & 0x41:
        raise FormatError('unsupported file attributes')
    header = bytearray(guid.bytes_le + bytes((0, 0xaa, type, attrs)) + _size24(24 + len(body)) + b'\xf8')
    header[16] = (header[17] + header[23] - sum(header)) & 0xff
    return bytes(header) + body


def build_pad_file(total_size: int) -> bytes:
    if total_size < FILE_HEADER:
        raise FormatError('padding file too small')
    return build_file(_PAD_GUID, PAD_TYPE, 0, b'\xff' * (total_size - FILE_HEADER))
