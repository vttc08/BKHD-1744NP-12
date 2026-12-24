"""Independent, fail-closed checks of an R004 rebuild against its original read."""
import difflib
import hashlib
import os
import shutil
import subprocess
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID

from . import ffs, lzma_edk2 as lz
from .diff import ChangedSector, changed_sectors, ranges
from .image import (BuildError, IMAGE_SIZE, MAIN_FV, MAIN_FV_LEN, NESTED_OFFSET, Replaced,
                    nested_volume, outer_file_stream, unpack_main)

UEFIEXTRACT_ENV = 'FWB_UEFIEXTRACT'


def find_uefiextract():
    """The tool named by FWB_UEFIEXTRACT, else UEFIExtract from PATH."""
    return os.environ.get(UEFIEXTRACT_ENV) or shutil.which('UEFIExtract') or shutil.which('uefiextract')


@dataclass(frozen=True)
class Check:
    name: str
    ok: bool
    detail: str


@dataclass(frozen=True)
class LeafDigest:
    guid: UUID
    section_type: int
    sha256: str
    payload_status: str


@dataclass(frozen=True)
class Proof:
    checks: tuple[Check, ...]
    sectors: tuple[ChangedSector, ...]
    ranges: tuple[tuple[int, int], ...]
    tree_diff: str
    replaced: tuple[Replaced, ...] = ()
    raw_ranges: tuple[tuple[int, int], ...] = ()
    leaf_digests: tuple[LeafDigest, ...] = ()
    message_rows: tuple[tuple[int, str, str], ...] = ()

    @property
    def ok(self):
        return bool(self.checks) and all(c.ok for c in self.checks)

    def failed(self) -> list[str]:
        return [c.name for c in self.checks if not c.ok]


def _equal_outside(a, b, allowed):
    if len(a) != len(b):
        raise BuildError('lengths differ')
    end = 0
    for start, stop in sorted(allowed):
        if not 0 <= start < stop <= len(a):
            raise BuildError(f'invalid declared range [{start:#x}, {stop:#x})')
        if a[end:start] != b[end:start]:
            raise BuildError(f'bytes differ in [{end:#x}, {start:#x})')
        end = max(end, stop)
    if a[end:] != b[end:]:
        raise BuildError(f'bytes differ in [{end:#x}, {len(a):#x})')


def _file_bytes(nested, f):
    return nested[f.offset:f.offset + f.size]


def _preserved_sections(blob, declared_types, bodies):
    """Keep the section tree and wrapper headers, masking only declared bodies and sizes."""
    sections = []
    for s in ffs.parse_sections(blob):
        header = blob[s.offset + 3:s.offset + s.header_size]  # Size can change with a descendant.
        body = ffs.section_body(blob, s)
        if s.guid == ffs.LZMA_GUID:
            count = len(bodies)
            children = _preserved_sections(lz.decompress(body), declared_types, bodies)
            if len(bodies) != count:
                body = children  # An unaffected sibling wrapper keeps its exact encoded bytes.
        elif s.type in declared_types:
            bodies.append((s.type, body))
            body = None
        sections.append((header, body))
    return tuple(sections)


def _check_streams(old, new):
    """Match nested LZMA wrappers by section ordinal within their parent."""
    before = ffs.parse_sections(old)
    for i, s in enumerate(ffs.parse_sections(new)):
        if s.guid != ffs.LZMA_GUID:
            continue
        stream = ffs.section_body(new, s)
        prior = None
        if i < len(before) and before[i].guid == ffs.LZMA_GUID:
            prior = ffs.section_body(old, before[i])
        if stream != prior:
            if not lz.is_vendor_form(stream):
                raise BuildError(f'non-vendor LZMA stream at section {i}')
            _check_streams(lz.decompress(prior) if prior is not None else b'', lz.decompress(stream))


def _extract(image, tool, scratch):
    # Reuse exactly the same input path, with a fresh directory for each run.
    scratch.mkdir()
    try:
        path = scratch / 'firmware.bin'
        path.write_bytes(image)
        # A Windows build started from WSL needs a Windows path. A Linux build takes the path as it is.
        target = path
        if str(tool).lower().endswith('.exe'):
            target = subprocess.check_output(['wslpath', '-w', path], text=True).rstrip('\r\n')
        proc = subprocess.run([tool, target, 'report'], capture_output=True, timeout=120)
        report = path.with_suffix('.bin.report.txt').read_text(encoding='utf-8-sig')
        if not report.strip():
            raise BuildError('UEFIExtract returned an empty report')
        return proc, report
    finally:
        shutil.rmtree(scratch)


def _validate_message_rows(rows):
    bases, candidates = set(), set()
    for old, new in rows:
        if old == new:
            raise BuildError('declared message row has equal base and candidate lines')
        if old in bases or new in candidates:
            raise BuildError('duplicate base or candidate line in declared message rows')
        bases.add(old)
        candidates.add(new)


def _row_detail(number, old, new):
    return f'declared row at line {number}: {old} -> {new}'


def _compare_messages(before, after, message_rows):
    ok = before.returncode == after.returncode == 0 and before.stderr == after.stderr
    matched = []
    remaining = set(message_rows)
    old_lines = before.stdout.splitlines(keepends=True)
    new_lines = after.stdout.splitlines(keepends=True)
    ending_errors = []
    if message_rows:
        ok = ok and len(old_lines) == len(new_lines)
        for number, (old, new) in enumerate(zip(old_lines, new_lines), 1):
            if old == new:
                continue
            old_body, new_body = old.rstrip(b'\r\n'), new.rstrip(b'\r\n')
            old_end, new_end = old[len(old_body):], new[len(new_body):]
            if old_end != new_end:
                ending_errors.append(f'line {number} terminator differs: {old_end!r} -> {new_end!r}')
                ok = False
                continue
            try:
                pair = (old_body.decode('utf-8'), new_body.decode('utf-8'))
            except UnicodeDecodeError:
                ok = False
                continue
            if pair in remaining:
                matched.append((number, *pair))
                remaining.remove(pair)
            else:
                ok = False
        ok = ok and not remaining
    else:
        ok = ok and before.stdout == after.stdout
    detail = (f'exit {before.returncode}/{after.returncode}, '
              f'{len(old_lines)}/{len(new_lines)} stdout lines, '
              f'{len(before.stderr.splitlines())}/{len(after.stderr.splitlines())} stderr lines')
    if ok:
        for row in matched:
            detail += '\n' + _row_detail(*row)
    else:
        for error in ending_errors:
            detail += '\n' + error
        for old, new in sorted(remaining):
            detail += f'\nunmatched declared row: {old} -> {new}'
        msgs = difflib.unified_diff((before.stdout + before.stderr).decode(errors='backslashreplace').splitlines(),
                                    (after.stdout + after.stderr).decode(errors='backslashreplace').splitlines(),
                                    fromfile='base messages', tofile='candidate messages', n=0, lineterm='')
        detail += '\n' + '\n'.join(msgs)
    return Check('uefiextract-messages', ok, detail), tuple(matched) if ok else ()


def _compare_extractions(base, image, tool, message_rows):
    with TemporaryDirectory(prefix='fwb-extract-') as tmp:
        scratch = Path(tmp) / 'input'
        before, old_tree = _extract(base, tool, scratch)
        after, new_tree = _extract(image, tool, scratch)
    diff = ''.join(difflib.unified_diff(old_tree.splitlines(True), new_tree.splitlines(True),
                                        fromfile='base.report.txt', tofile='image.report.txt'))
    check, matched = _compare_messages(before, after, message_rows)
    return check, matched, diff


def prove(base: bytes, image: bytes, changed: list[tuple[UUID, int]],
          raw_ranges: list[tuple[int, int]] = (), uefiextract: str | None = None,
          payloads: dict[tuple[UUID, int], bytes] | None = None, *,
          message_rows: list[tuple[str, str]] = (), extra_checks: list[Check] = ()) -> Proof:
    _validate_message_rows(message_rows)
    named = {}
    for guid, kind in changed:
        named.setdefault(guid, set()).add(kind)
    requested = payloads if payloads is not None else {}
    allowed_raw = tuple(raw_ranges)
    checks = []
    records = []
    tree_diff = ''

    @cache
    def outer(candidate):
        return outer_file_stream(image if candidate else base, strict=not candidate)

    @cache
    def expanded(candidate):
        return unpack_main(image if candidate else base, strict=not candidate)

    @cache
    def nested(candidate):
        blob = nested_volume(expanded(candidate))
        return blob, ffs.parse_volume(blob)

    @cache
    def named_file(candidate, guid):
        _, v = nested(candidate)
        files = [f for f in v.files if f.guid == guid and f.type != ffs.PAD_TYPE]
        if len(files) != 1:
            raise BuildError(f'declared file {guid} missing or ambiguous')
        return files[0]

    @cache
    def contents(candidate, guid):
        f = named_file(candidate, guid)
        blob = nested(candidate)[0][f.offset + ffs.FILE_HEADER:f.offset + f.size]
        bodies = []
        layout = _preserved_sections(blob, named[guid], bodies)
        return layout, bodies

    def confinement():
        if len(base) != IMAGE_SIZE or len(image) != IMAGE_SIZE:
            raise BuildError('both inputs must be full 16 MiB reads')
        allowed = list(allowed_raw)
        if named:
            old, new = outer(False)[0], outer(True)[0]
            start = MAIN_FV + old.offset
            allowed.append((start, start + max(old.size, new.size)))
        _equal_outside(base, image, [(0x660000, 0xf80000)])
        _equal_outside(base, image, allowed)
        return 'all differing bytes lie within the permitted spans'

    def shape():
        nested(False)
        nested(True)
        return 'base and candidate main and nested volumes have the R004 layout'

    def streams():
        old, new = outer(False)[1], outer(True)[1]
        if old != new and not lz.is_vendor_form(new):
            raise BuildError('outer stream differs from vendor form')
        for guid in named:
            a = _file_bytes(nested(False)[0], named_file(False, guid))[ffs.FILE_HEADER:]
            b = _file_bytes(nested(True)[0], named_file(True, guid))[ffs.FILE_HEADER:]
            if a != b:
                _check_streams(a, b)
        return 'every changed LZMA stream has factory properties, length and decoder status'

    def outside():
        slots = []
        for guid in named:
            f = named_file(False, guid)
            slots.append((NESTED_OFFSET + f.offset, NESTED_OFFSET + ffs.align8(f.offset + f.size)))
        _equal_outside(expanded(False), expanded(True), slots)
        return f'whole unpacked stream matches outside {len(slots)} declared file slots'

    def leaves():
        if identity_errors:
            raise BuildError('; '.join(identity_errors))
        old, ov = nested(False)
        new, nv = nested(True)
        old_files = [f for f in ov.files if f.type != ffs.PAD_TYPE]
        new_files = [f for f in nv.files if f.type != ffs.PAD_TYPE]
        if [(f.guid, f.offset, f.type, f.attrs) for f in old_files] != [
                (f.guid, f.offset, f.type, f.attrs) for f in new_files]:
            raise BuildError('non-padding file names, positions, types or attributes differ')
        pads = {}
        old_pads = {f for f in ov.files if f.type == ffs.PAD_TYPE}
        for i, f in enumerate(nv.files):
            if f.type != ffs.PAD_TYPE:
                continue
            pad_bytes = _file_bytes(new, f)
            if pad_bytes != ffs.build_pad_file(f.size):
                raise BuildError(f'unexpected padding at {f.offset:#x}')
            if f in old_pads and _file_bytes(old, f) == pad_bytes:
                continue
            if not i or nv.files[i - 1].type == ffs.PAD_TYPE or nv.files[i - 1].guid not in named:
                raise BuildError(f'unexpected padding at {f.offset:#x}')
            pads[nv.files[i - 1].guid] = f.size
        for a, b in zip(old_files, new_files):
            if a.guid not in named:
                if _file_bytes(old, a) != _file_bytes(new, b):
                    raise BuildError(f'undeclared file {a.guid} differs')
                continue
            if contents(False, a.guid)[0] != contents(True, a.guid)[0]:
                raise BuildError(f'section headers, nesting or undeclared bodies differ in {a.guid}')
            pad = pads.get(b.guid, 0)
            if ffs.align8(a.offset + a.size) != ffs.align8(b.offset + b.size) + pad:
                raise BuildError(f'replacement does not occupy the original slot of {a.guid}')
            for t in sorted(named[a.guid]):
                records.append(Replaced(a.guid, t, a.offset, a.size, b.size, pad))
        return f'{len(new_files)} files retain their positions and all undeclared leaf bodies match'

    def checksums():
        ffs.parse_volume(image[MAIN_FV:MAIN_FV + MAIN_FV_LEN])
        _, v = nested(True)
        return f'main and nested checksums verified, {len(v.files)} nested file headers'

    failures = (ValueError, OSError, subprocess.SubprocessError, RecursionError)
    digests = []
    identity_errors = []
    for key in dict.fromkeys(changed):
        guid, kind = key
        label = f'declared leaf {guid}:{kind:#x}'
        digest = 'unavailable'
        status = 'payload not given' if key not in requested else 'payload unverified'
        try:
            matches = [body for t, body in contents(True, guid)[1] if t == kind]
            if len(matches) != 1:
                raise BuildError(f'{label} missing or ambiguous')
            body, = matches
            digest = hashlib.sha256(body).hexdigest()
            if key in requested:
                if body == requested[key]:
                    status = 'payload matched'
                else:
                    status = 'payload mismatch'
                    identity_errors.append(f'{label} does not hold the requested payload')
        except failures as exc:
            identity_errors.append(str(exc))
        digests.append(LeafDigest(guid, kind, digest, status))
    for name, verify in [('changes-confined', confinement), ('main-volume-shape', shape),
                         ('stream-form', streams), ('unpacked-outside-files', outside),
                         ('leaf-bodies', leaves), ('checksums', checksums)]:
        try:
            checks.append(Check(name, True, verify()))
        except failures as exc:
            checks.append(Check(name, False, str(exc)))
    checks.extend(extra_checks)
    matched = ()
    try:
        uefiextract = uefiextract or find_uefiextract()
        if uefiextract is None:
            raise BuildError(f'UEFIExtract not found: set {UEFIEXTRACT_ENV} or put it on PATH')
        extraction, matched, tree_diff = _compare_extractions(base, image, uefiextract, message_rows)
        checks.append(extraction)
    except failures as exc:
        checks.append(Check('uefiextract-messages', False, str(exc)))
    sectors = changed_sectors(base, image) if len(base) == len(image) else ()
    return Proof(tuple(checks), sectors, ranges(sectors), tree_diff, tuple(records), allowed_raw,
                 tuple(digests), matched)


def report_markdown(name: str, base: bytes, image: bytes, proof: Proof, *,
                    base_name='base read', image_name=None, base2=None) -> str:
    lines = [f'# {name}', '', '## Inputs', '', '| File | Bytes | SHA-256 |', '|---|---:|---|']
    inputs = [(base_name, base)]
    if base2 is not None:
        inputs.append(base2)
    inputs.append((image_name or (name + '.bin'), image))
    for path, data in inputs:
        lines.append(f'| {path} | {len(data)} | {hashlib.sha256(data).hexdigest()} |')
    lines += ['', '## What changed', '']
    if proof.replaced:
        lines += ['| File | Leaf type | Nested offset | Old size | New size | Pad size |', '|---|---:|---:|---:|---:|---:|']
        for r in proof.replaced:
            lines.append(f'| {r.guid} | {r.section_type:#x} | {r.offset:#x} | {r.old_size:#x} | {r.new_size:#x} | {r.pad_size:#x} |')
    for start, end in proof.raw_ranges:
        lines.append(f'- Declared raw bytes [{start:#x}, {end:#x})')
    if not proof.replaced and not proof.raw_ranges:
        lines.append('No verified file replacements or declared raw ranges.')
    if proof.leaf_digests:
        lines.append('')
        for leaf in proof.leaf_digests:
            lines.append(f'- {leaf.guid}:{leaf.section_type:#x} candidate body SHA-256 '
                         f'`{leaf.sha256}` — {leaf.payload_status}')
    lines += ['', '## Sectors', '', f'{len(proof.sectors)} changed sectors, '
              f'{sum(s.needs_erase for s in proof.sectors)} need erase, '
              f'{sum(s.changed for s in proof.sectors)} differing bytes.', '']
    for start, end in proof.ranges:
        lines.append(f'- {start:#010x} through {end - 1:#010x} inclusive')
    lines += ['', '## Checks', '']
    for check in proof.checks:
        lines.append(f'- {"PASS" if check.ok else "FAIL"} {check.name} — {check.detail}')
    lines += ['', '## Compression', '']
    form = next(c for c in proof.checks if c.name == 'stream-form')
    lines.append(f'Vendor form of changed streams — {"PASS" if form.ok else "FAIL"}.')
    try:
        original = outer_file_stream(base, True)[1]
        identical = lz.compress(unpack_main(base)) == original
        detail = 'yes' if identical else 'no'
    except (ValueError, OSError) as exc:
        detail = f'unavailable ({exc})'
    lines += [f'Byte-identical recompression of the original outer stream — {detail}.',
              '', '## Declared message differences', '']
    lines.extend(['- ' + _row_detail(*row) for row in proof.message_rows] or ['None.'])
    lines += ['', '## UEFIExtract tree diff', '', '```diff', proof.tree_diff.rstrip('\n'), '```',
              '', '## Verdict', '', 'VERDICT: ' + ('PASS' if proof.ok else 'FAIL')]
    return '\n'.join(lines) + '\n'
