from collections.abc import Iterable
from dataclasses import dataclass


SECTOR = 0x1000


@dataclass(frozen=True)
class ChangedSector:
    start: int
    changed: int
    needs_erase: bool


def changed_sectors(old: bytes, new: bytes) -> tuple[ChangedSector, ...]:
    if len(old) != len(new):
        raise ValueError("images have different lengths")
    result = []
    for start in range(0, len(old), SECTOR):
        before = old[start:start + SECTOR]
        after = new[start:start + SECTOR]
        if before == after:
            continue
        changed = 0
        needs_erase = False
        for a, b in zip(before, after):
            if a != b:
                changed += 1
                if b & ~a:
                    needs_erase = True
        result.append(ChangedSector(start, changed, needs_erase))
    return tuple(result)


def ranges(sectors: Iterable[ChangedSector]) -> tuple[tuple[int, int], ...]:
    merged = []
    for start in sorted({s.start for s in sectors}):
        if merged and merged[-1][1] == start:
            merged[-1] = (merged[-1][0], start + SECTOR)
        else:
            merged.append((start, start + SECTOR))
    return tuple(merged)


def layout_text(rngs: Iterable[tuple[int, int]]) -> str:
    return ''.join(f'{start:08x}:{end - 1:08x} r{i}\n' for i, (start, end) in enumerate(rngs))


def same_code(a: bytes, b: bytes) -> bool:
    return len(a) == len(b) and a[:0x1000] == b[:0x1000] and a[0x660000:] == b[0x660000:]
