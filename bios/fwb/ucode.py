"""Replace and verify the two reset-time Intel microcode updates in an R004 read."""
import hashlib
import struct
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from . import ffs
from .diff import changed_sectors, ranges
from .errors import BuildError
from .image import IMAGE_SIZE
from .proof import Check, _equal_outside

MAPPED_BASE = (1 << 32) - IMAGE_SIZE
SLOT_SIZE = 0x3A000
FIT_SIZE = 6 * 16
MPDT = bytes.fromhex('4d5044540000000000a0030000001000')
MICROCODE_FILE = UUID('17088572-377F-44EF-8F4E-B09FFF46A070')
APPROVED_UPDATES = {
    0x43A: '20bf98e0746680bc9f8b0f4b02071bade7f8c2970699136b4560a0b0ee56e164',
    0x43B: '176940cb2251131fbe7c64d7e8db4d9c36d26bda824d34a9f6d244d03b49999f',
}


@dataclass(frozen=True)
class Slot:
    volume: int
    length: int
    guid: UUID
    fit_pointer: int
    fit: int

    @property
    def start(self):
        return self.volume + 0x1000


SLOTS = (
    Slot(0xD90000, 0x100000, UUID('4409A1B5-8D3E-436C-B424-B0C9F7AF1C9F'), 0xFBFFC0, 0xD90100),
    Slot(0xE90000, 0x0F0000, UUID('AFDD39F1-19D7-4501-A730-CE5A27E1154B'), 0xFFFFC0, 0xE90980),
)


@dataclass(frozen=True)
class Microcode:
    revision: int
    date: str
    signature: int
    total_size: int
    coverage: frozenset[tuple[int, int]]


@dataclass(frozen=True)
class FitEntry:
    address: int
    version: int
    checksum: int

    def message(self, record):
        return (f'{self.address:016X}h | {record.total_size:08X}h | {self.version:04X}h | '
                f'{self.checksum:02X}h | Microcode | CpuSignature: {record.signature:08X}h, '
                f'Revision: {record.revision:08X}h, Date: {record.date}')


@dataclass(frozen=True)
class UcodeResult:
    image: bytes
    raw_ranges: tuple[tuple[int, int], ...]
    message_rows: tuple[tuple[str, str], ...]
    checks: tuple[Check, ...]
    old_revision: int
    new_revision: int


def _require(condition, message):
    if not condition:
        raise BuildError(message)


def _dword_sum(data):
    return sum(value for (value,) in struct.iter_unpack('<I', data)) & 0xffffffff


def _read_microcode(data):
    _require(48 <= len(data) <= SLOT_SIZE and len(data) % 1024 == 0, 'invalid microcode size for slot')
    header, rev, date, sig, checksum, loader, flags, size, total = struct.unpack_from('<9I', data)
    _require(header == loader == 1, 'unsupported microcode header or loader version')
    end = 48 + size
    _require(total == len(data) and size > 0 and end <= total and end % 4 == 0,
             'invalid microcode header sizes')
    try:
        date_text = datetime.strptime(f'{date:08x}', '%m%d%Y').strftime('%d.%m.%Y')
    except ValueError as exc:
        raise BuildError(f'invalid microcode BCD date {date:08x}') from exc
    _require(_dword_sum(data[:end]) == 0, 'microcode header/data checksum mismatch')
    table = data[end:]
    _require(len(table) >= 20, 'missing extended signature table')
    count, = struct.unpack_from('<I', table)
    _require(len(table) == 20 + 12 * count, 'extended signature table size mismatch')
    _require(_dword_sum(table) == 0, 'extended signature table checksum mismatch')
    extended = set()
    for alt_sig, alt_flags, alt_sum in struct.iter_unpack('<3I', table[20:]):
        _require((alt_sig + alt_flags + alt_sum - sig - flags - checksum) & 0xffffffff == 0,
                 f'extended signature checksum mismatch for {alt_sig:08X}')
        extended.add((alt_sig, alt_flags))
    _require(_dword_sum(data) == 0, 'whole update checksum mismatch')
    _require((sig, flags) == (0x906A3, 0x80) and (0x906A4, 0x80) in extended,
             'expected primary 906A3 and extended 906A4 with platform flags 80h')
    return Microcode(rev, date_text, sig, total, frozenset(extended | {(sig, flags)}))


def _approved(record, payload):
    digest = hashlib.sha256(payload).hexdigest()
    _require(APPROVED_UPDATES.get(record.revision) == digest, 'microcode payload SHA-256 is not approved')
    return digest


def select_update(data: bytes) -> bytes:
    """Pick the newest known update from an Intel microcode file, which can hold several."""
    found, pos = [], 0
    while pos + 48 <= len(data):
        header, revision = struct.unpack_from('<2I', data, pos)
        total, = struct.unpack_from('<I', data, pos + 32)
        if header != 1 or not 48 <= total <= len(data) - pos:
            break
        found.append((revision, data[pos:pos + total]))
        pos += total
    known = [(revision, update) for revision, update in found
             if hashlib.sha256(update).hexdigest() == APPROVED_UPDATES.get(revision)]
    if not known:
        listed = ', '.join(f'{revision:#x}' for revision, _ in found) or 'none'
        raise BuildError(f'no known update for this CPU in the microcode file (revisions found: {listed})')
    return max(known)[1]


def _read_slot(image, slot):
    try:
        volume = ffs.parse_volume(image[slot.volume:slot.volume + slot.length])
    except ffs.FormatError as exc:
        raise BuildError(f'volume at {slot.volume:#x}: {exc}') from exc
    _require((volume.guid, volume.length) == (slot.guid, slot.length), f'unexpected volume at {slot.volume:#x}')
    matches = [f for f in volume.files if f.guid == MICROCODE_FILE]
    raw_file = ffs.FfsFile(slot.start - slot.volume - ffs.FILE_HEADER, MICROCODE_FILE, 1, 0x0c,
                           ffs.FILE_HEADER + SLOT_SIZE + len(MPDT))
    _require(matches == [raw_file], f'unexpected microcode file at {slot.start - ffs.FILE_HEADER:#x}')
    start = slot.start
    end = start + SLOT_SIZE
    total, = struct.unpack_from('<I', image, start + 32)
    _require(total <= SLOT_SIZE, f'microcode exceeds slot at {start:#x}')
    payload = image[start:start + total]
    record = _read_microcode(payload)
    _require(image[start + total:end] == b'\xff' * (SLOT_SIZE - total), f'occupied padding at {start + total:#x}')
    _require(image[end:end + len(MPDT)] == MPDT, f'invalid MPDT footer at {end:#x}')
    return record, payload


def _read_slots(image):
    alternate, normal = (_read_slot(image, slot) for slot in SLOTS)
    _require(alternate == normal, 'boot-path microcode slots differ')
    return normal


def _read_fit(image, slot):
    pointer, = struct.unpack_from('<Q', image, slot.fit_pointer)
    _require(pointer == MAPPED_BASE + slot.fit, f'unexpected reset FIT pointer at {slot.fit_pointer:#x}')
    table = image[slot.fit:slot.fit + FIT_SIZE]
    entries = list(struct.iter_unpack('<QIHBB', table))
    _require(table[:8] == b'_FIT_   ' and entries[0][1] == 6, f'invalid FIT header at {slot.fit:#x}')
    _require(all(size >> 24 == 0 for _, size, _, _, _ in entries), 'reserved FIT size byte is nonzero')
    _require([kind & 0x7f for _, _, _, kind, _ in entries] == [0, 1, 2, 0x0a, 0x0b, 0x0c],
             f'unexpected FIT entry types at {slot.fit:#x}')
    _require(not entries[0][3] & 0x80 or sum(table) & 0xff == 0, 'FIT checksum mismatch')
    address, size, version, kind, checksum = entries[1]
    _require((address, size, version, kind, checksum) == (MAPPED_BASE + slot.start, 0, 0x100, 1, 0),
             f'unexpected FIT microcode entry at {slot.fit + 16:#x}')
    return FitEntry(address, version, checksum)


def verify_ucode(base: bytes, image: bytes, update: bytes) -> UcodeResult:
    """Validate the reference inputs, then report independent checks of the candidate."""
    _require(len(base) == IMAGE_SIZE and base[16:32] == bytes.fromhex('5aa5f00f0300040008021046b0011400'),
             'expected a full 16 MiB R004 read with its descriptor')
    previous, original = _read_slots(base)
    base_fits = tuple(_read_fit(base, slot) for slot in SLOTS)
    replacement = _read_microcode(update)
    digest = _approved(replacement, update)
    _require(replacement.coverage == previous.coverage, 'replacement would change processor coverage')
    _require(replacement.revision > previous.revision, 'replacement revision must exceed installed revision')
    # Derive declarations from the validated base and requested update, even on a failed proof.
    relative = ranges(changed_sectors(original.ljust(SLOT_SIZE, b'\xff'), update.ljust(SLOT_SIZE, b'\xff')))
    changed = tuple((slot.start + start, slot.start + end) for slot in SLOTS for start, end in relative)
    rows = ((base_fits[-1].message(previous), base_fits[-1].message(replacement)),)

    try:
        _require(len(image) == IMAGE_SIZE, 'expected a full 16 MiB candidate')
        for slot in SLOTS:
            installed, payload = _read_slot(image, slot)
            _require(payload == update, f'slot at {slot.start:#x} holds revision {installed.revision:#x}, '
                     f'expected the requested update {replacement.revision:#x}')
        _equal_outside(base, image, [(s.start, s.start + SLOT_SIZE) for s in SLOTS])
        slots = Check('ucode-slots', True, f'both slots hold revision {replacement.revision:#x}, SHA-256 {digest}, '
                      'with erased padding and intact MPDT footers')
    except BuildError as exc:
        slots = Check('ucode-slots', False, str(exc))

    try:
        # The validated base pointers and tables establish the expected address for each boot path.
        for slot in SLOTS:
            for start, size, kind in [(slot.fit_pointer, 8, 'pointer'), (slot.fit, FIT_SIZE, 'table')]:
                _require(image[start:start + size] == base[start:start + size],
                         f'FIT {kind} at {start:#x} differs from the base')
        fit = Check('ucode-fit', True, 'both reset FIT pointers and tables match the base and point to their respective slots')
    except BuildError as exc:
        fit = Check('ucode-fit', False, str(exc))
    return UcodeResult(image, changed, rows, (slots, fit), previous.revision, replacement.revision)


def build_ucode(base: bytes, update: bytes) -> UcodeResult:
    _require(len(update) <= SLOT_SIZE, 'invalid microcode size for slot')
    edited = bytearray(base)
    for slot in SLOTS:
        edited[slot.start:slot.start + SLOT_SIZE] = update.ljust(SLOT_SIZE, b'\xff')
    return verify_ucode(base, bytes(edited), update)
