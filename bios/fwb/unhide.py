"""Unhide Setup menus by editing form conditions, and check the result independently."""
import argparse
import hashlib
import ntpath
import sys
from collections import Counter
from pathlib import Path
from uuid import UUID

from . import ffs, ifr, image
from .diff import layout_text, same_code
from .errors import BuildError
from .proof import Check, prove, report_markdown


VENDOR_FLAG = 'AmiSetupFormSetVar'
CODE_OWNED = frozenset({
    'SystemAccess', 'AMICallback', 'AMITSESetup', 'BootManager', 'Timeout', 'BootOrder',
    'AddBootOption', 'DelBootOption', 'LegacyDev', 'LegacyGroup', 'LegacyDevOrder',
    'BootNowCount', 'Shell', 'PlatformLang', 'PlatformLangCodes', 'DriverManager',
    'DriverOrder', 'DynamicPageCount', 'DriverHlthEnable', 'DriverHealthCount',
    'DrvHealthCtrlCnt', 'FixedBootPriorities', 'FixedBootGroup', 'FboSubmenuShow',
    'UsbMassDevNum', 'UsbMassDevValid', 'UsbControllerNum', 'SdioDevConfiguration',
    'TerminalPortsEnableVar', 'SecureVarPresent', 'VendorKeys', 'SetupMode', 'SecureBoot',
    'AuditMode', 'DeployedMode', 'AuthVarPreBootPhase', VENDOR_FLAG,
})
DEFAULT_VALUE = bytes.fromhex('5b 85 00 00 08  5a 82  45 0a 00 00 00 00 00 00 00 00  29 02  29 02')
SETUP_LEAF = (image.SETUP_GUID, 0x10)
SETUP_SHA256 = '751830fab09de5e58f054bf61c93eb0987f69ad057156bf4617b7978f6c198d1'
BROWSER_PINS = {
    (UUID('B1DA0ADF-4F77-4070-A88E-BFFE1C60529A'), 0x10):
        ('AMITSE PE32', '0f75ded4997966317a426e5c831941d82fe5e58aa703b5fbd9d0eb5bf9d96495'),
    (UUID('FE612B72-203C-47B1-8560-A66D946EB371'), 0x18):
        ('AMITSESetupData 0x18', 'bc476abbe3c201532a287a245f07eb838484b4e0051c7510c22461dd4323c1a0'),
}
SELECTION_PINS = {
    'menus': (73, 'a652d9a3579850fbd1cb830cf0b1ac24d895fc0721495dcb6a5d822dfdae0150'),
    'all': (1406, '6bf31118b966f57164e5b1322b681534d85dd582eb72cd2100063c2ff41712b4'),
}


def _clause(c):
    if c.kind not in ('suppressif', 'grayoutif') or c.unresolved or c.span > 0x7f:
        return None
    if None in c.guarded_names or CODE_OWNED.intersection(c.guarded_names):
        return None
    if c.tested_stores == {VENDOR_FLAG}:
        return 'A'
    if not (c.guarded_questions or c.link_count or c.options):
        return None
    if not c.tested_stores and c.constant:
        return 'B'
    if c.tested_stores.isdisjoint(CODE_OWNED - {VENDOR_FLAG}):
        return 'C'
    return None


def select(conditions, tier):
    if tier not in ('menus', 'all'):
        raise BuildError(f'unknown unhide tier {tier!r}')
    selected = []
    for condition in conditions:
        clause = _clause(condition)
        if clause and (tier == 'all' or clause != 'C'):
            selected.append((condition, clause))
    return tuple(sorted(selected, key=lambda pair: pair[0].expr_offset))


def _console_offset(body, ops):
    names = ifr.stores(body, ops)
    candidates = {q.offset for q in ifr.questions(body, ops).values()
                  if q.opcode == 0x06 and names.get(q.store_id) == 'Setup' and q.store_info == 0xc60}
    if len(candidates) != 1:
        raise BuildError(f'expected one console checkbox at Setup[0xc60], found {len(candidates)}')
    checkbox = next(op for op in ops if op.offset in candidates)
    start = checkbox.offset + checkbox.length
    end = start + len(DEFAULT_VALUE)
    if (not checkbox.scope or end > ops[-1].offset + ops[-1].length
            or body[start:end] != DEFAULT_VALUE):
        raise BuildError(f'unexpected console default statements at {start:#x}')
    return start + 9  # DEFAULT header (5), VALUE (2), UINT64 header (2)


def _check_identity(name, body, expected):
    actual = hashlib.sha256(body).hexdigest()
    detail = f'base {name} body SHA-256 {actual}'
    if actual != expected:
        raise BuildError(f'{detail}, expected {expected}')
    return detail


def _base_forms(body):
    _check_identity('Setup PE32', body, SETUP_SHA256)
    offset, length = ifr.find_form_package(body)
    ops = ifr.walk(body, offset, length)
    if any(op.opcode == 0x47 for op in ops):
        raise BuildError('base form package already contains a FALSE opcode')
    return offset, length, ops


def apply(body, tier, console_default=True):
    _, _, ops = _base_forms(body)
    changes = select(ifr.conditions(body, ops), tier)
    result = bytearray(body)
    for c, _ in changes:
        if c.span > 0x7f:
            raise BuildError(f'expression at {c.expr_offset:#x} exceeds the IFR length field')
        result[c.expr_offset] = 0x47
        if c.scoped:
            result[c.expr_offset + 1] = 0x80 | c.span
    if console_default:
        result[_console_offset(body, ops)] = 1
    return bytes(result), changes


def _digest(changes, package_offset):
    digest = hashlib.sha256()
    for c, _ in changes:
        digest.update((c.expr_offset - package_offset).to_bytes(4, 'little'))
        digest.update(bytes([c.span]))
    return digest.hexdigest()


def _change_lines(old, new, changes, tier, digest, console):
    kinds = Counter(c.kind for c, _ in changes)
    tally = ', '.join(f'{kind} {kinds[kind]}' for kind in ('suppressif', 'grayoutif', 'disableif'))
    count = sum(a != b for a, b in zip(old, new, strict=True))
    return (
        f'tier {tier}',
        f'{len(changes)} conditions ({tally})',
        f'{count} bytes changed ({count - (console is not None)} by conditions)',
        f'selection digest {digest}',
        'console default unchanged' if console is None else
        f'console default {console:#x}: {old[console]:02x} -> {new[console]:02x}',
    )


def _inspect(old, new, tier, console_default):
    start, size, old_ops = _base_forms(old)
    end = start + size
    if len(new) != len(old):
        raise BuildError('Setup body lengths differ')
    if old[:start + 4] != new[:start + 4] or old[end:] != new[end:]:
        raise BuildError('bytes outside the form opcode stream differ')
    if ifr.find_form_package(new) != (start, size):
        raise BuildError('form package location changed')
    new_ops = ifr.walk(new, start, size)
    changes = select(ifr.conditions(old, old_ops), tier)
    digest = _digest(changes, start)
    expected_count, expected_digest = SELECTION_PINS[tier]
    if len(changes) != expected_count or digest != expected_digest:
        raise BuildError(f'{tier} selection has {len(changes)} conditions, digest {digest}; '
                         f'expected {expected_count} conditions, digest {expected_digest}')
    targets = {c.expr_offset: c for c, _ in changes}
    if {op.offset for op in new_ops if op.opcode == 0x47} != targets.keys():
        raise BuildError(f'FALSE opcode offsets differ from the {tier} selection')
    console = _console_offset(old, old_ops) if console_default else None
    if console is not None and new[console] != 1:
        raise BuildError(f'missing console default at {console:#x}')

    # Walk both streams in lockstep. Only FALSE may consume several base opcodes.
    prior = iter(old_ops)
    original = next(prior, None)
    for op in new_ops:
        pos = op.offset
        stop = pos + op.length
        if original is None or original.offset != pos:
            raise BuildError(f'statement boundary differs at {pos:#x}')
        if pos in targets:
            c = targets[pos]
            if op.scope != c.scoped or op.length != c.span or new[pos + 2:stop] != old[pos + 2:stop]:
                raise BuildError(f'FALSE encoding or operands differ at {pos:#x}')
            while original is not None and original.offset < stop:
                original = next(prior, None)
        else:
            if op != original:
                raise BuildError(f'statement header differs at {pos:#x}')
            if console is not None and pos <= console < stop:
                equal = old[pos:console] == new[pos:console] and old[console + 1:stop] == new[console + 1:stop]
            else:
                equal = old[pos:stop] == new[pos:stop]
            if not equal:
                raise BuildError(f'statement bytes differ at {pos:#x}')
            original = next(prior, None)
    if original is not None:
        raise BuildError('new stream ended before the original')

    return _change_lines(old, new, changes, tier, digest, console)


def check(old_body, new_body, tier, console_default):
    try:
        return Check('setup-form-data', True, '\n'.join(_inspect(old_body, new_body, tier, console_default)))
    except BuildError as exc:
        return Check('setup-form-data', False, str(exc))


def _leaf_bodies(chip, leaves):
    nested = image.nested_volume(image.unpack_main(chip))
    files = ffs.parse_volume(nested).files
    result = {}
    for guid, kind in leaves:
        matches = [f for f in files if f.guid == guid and f.type != ffs.PAD_TYPE]
        if len(matches) != 1:
            raise BuildError(f'expected one {guid} file, found {len(matches)}')
        file, = matches
        sections = image.leaf_sections(nested[file.offset:file.offset + file.size])
        bodies = [body for section_type, body in sections if section_type == kind]
        if len(bodies) != 1:
            raise BuildError(f'expected one {kind:#x} leaf in {guid}, found {len(bodies)}')
        result[guid, kind] = bodies[0]
    return result


def _tsv(old, new, changes):
    rows = ['body_offset\tkind\tclause\tform_id\told_expression\tnew_first_two\tguarded_questions\t'
            'guarded_link_targets\towner_question\tguarded_options\tinteractive\texternal_links']
    for c, clause in changes:
        pos = c.expr_offset
        rows.append('\t'.join((
            hex(c.offset), c.kind, clause, '' if c.form_id is None else hex(c.form_id),
            old[pos:pos + c.span].hex(), new[pos:pos + 2].hex(),
            ','.join(map(hex, c.guarded_questions)), ','.join(map(hex, c.link_targets)),
            '' if c.owner_question is None else hex(c.owner_question), str(c.options),
            ','.join(map(hex, c.interactive)),
            ','.join(f'{guid}:{target:#x}' for guid, target in c.external_links),
        )))
    return ('\n'.join(rows) + '\n').encode('ascii')


def main(argv=None):
    parser = argparse.ArgumentParser(prog='python3 -m fwb.unhide')
    parser.add_argument('--base', type=Path, required=True)
    parser.add_argument('--base2', type=Path, required=True)
    parser.add_argument('--tier', choices=('menus', 'all'), required=True)
    parser.add_argument('--no-console-default', action='store_false', dest='console_default')
    parser.add_argument('--name', required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args(argv)
    out = args.out
    try:
        out.mkdir(parents=True, exist_ok=False)
    except OSError as exc:
        print(f'output refused: {exc}', file=sys.stderr)
        return 2

    artifacts = []
    try:
        if (args.name in ('', '.', '..') or Path(args.name).name != args.name
                or ntpath.isreserved(args.name) or '\\' in args.name):
            raise BuildError('name must be a single filename')
        base = args.base.read_bytes()
        second = args.base2.read_bytes()
        image.check_version(base)
        if not same_code(base, second):
            raise BuildError('reads differ in length or outside the ME and settings banks')
        bodies = _leaf_bodies(base, (SETUP_LEAF, *BROWSER_PINS))
        browser_details = [_check_identity(name, bodies[leaf], digest)
                           for leaf, (name, digest) in BROWSER_PINS.items()]
        old = bodies[SETUP_LEAF]
        payload, changes = apply(old, args.tier, args.console_default)
        chip = image.build(base, [image.Replacement(*SETUP_LEAF, payload)]).image
        try:
            finished = _leaf_bodies(chip, (SETUP_LEAF,))[SETUP_LEAF]
            form_check = check(old, finished, args.tier, args.console_default)
        except BuildError as exc:
            form_check = Check('setup-form-data', False, f'cannot extract finished Setup: {exc}')
        form_check = Check(form_check.name, form_check.ok, '\n'.join([form_check.detail, *browser_details]))
        proof = prove(base, chip, [SETUP_LEAF], payloads={SETUP_LEAF: payload}, extra_checks=[form_check])
        report = report_markdown(args.name, base, chip, proof, base_name=args.base,
                                 image_name=args.name + '.bin', base2=(args.base2, second))
        if proof.ok:
            clauses = Counter(clause for _, clause in changes)
            lines = form_check.detail.splitlines()
            lines.insert(1, ', '.join(f'Clause {key} {clauses[key]}' for key in 'ABC'))
            section = ('## Form data changes\n\n' + ''.join(f'- {line}\n' for line in lines)
                       + '\nThe full list is in `CHANGES.tsv`.\n\n')
            before, verdict = report.rsplit('## Verdict', 1)
            report = before + section + '## Verdict' + verdict
            for filename, contents in (
                (args.name + '.bin', chip),
                (args.name + '.layout', layout_text(proof.ranges).encode('ascii')),
                ('base.sha256', (hashlib.sha256(base).hexdigest() + '\n').encode('ascii')),
                ('CHANGES.tsv', _tsv(old, finished, changes)),
            ):
                path = out / filename
                with path.open('xb') as f:
                    artifacts.append(path)
                    f.write(contents)
        (out / 'REPORT.md').write_text(report, encoding='utf-8')
        return 0 if proof.ok else 1
    except (BuildError, OSError) as exc:
        print(f'unhide refused: {exc}', file=sys.stderr)
        for path in artifacts:
            path.unlink(missing_ok=True)
        try:
            (out / 'REPORT.md').write_text(f'# Refused unhide\n\n{exc}\n\nVERDICT: FAIL\n', encoding='utf-8')
        except OSError as report_error:
            print(f'cannot write refusal report: {report_error}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
