"""Build or independently prove an R004 image using local files."""
import argparse
import hashlib
import ntpath
import sys
from pathlib import Path
from uuid import UUID

from .diff import layout_text, same_code
from .errors import BuildError
from .image import LOGO_GUID, Replacement, build, check_version
from .logo import check_logo_jpeg
from .proof import prove, report_markdown
from .ucode import build_ucode, select_update, verify_ucode


def _leaf(text):
    try:
        guid, kind = text.split(':')
        value = int(kind, 0)
        if not 0 <= value <= 255:
            raise ValueError
        return UUID(guid), value
    except ValueError as exc:
        raise argparse.ArgumentTypeError('expected GUID:TYPE with a one-byte section type') from exc


def _replacement(text):
    leaf, equals, path = text.partition('=')
    if not equals or not path:
        raise argparse.ArgumentTypeError('expected GUID:TYPE=FILE')
    return *_leaf(leaf), Path(path)


def _range(text):
    try:
        start, end = (int(n, 16) for n in text.split(':'))
        if not 0 <= start < end <= 0x1000000:
            raise ValueError
        return start, end
    except ValueError as exc:
        raise argparse.ArgumentTypeError('expected hex START:END, end exclusive') from exc


def _message_row(path):
    try:
        lines = path.read_text(encoding='utf-8').splitlines()
    except (OSError, UnicodeError) as exc:
        raise BuildError(f'cannot read message row {path}: {exc}') from exc
    if len(lines) != 2 or not all(lines):
        raise BuildError(f'{path}: expected exactly two non-empty message lines')
    return tuple(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(prog='fwb')
    commands = parser.add_subparsers(dest='command', required=True)
    builder = commands.add_parser('build')
    prover = commands.add_parser('prove')
    for command in (builder, prover):
        command.add_argument('--base', type=Path, required=True)
        command.add_argument('--out', type=Path, required=True)
        command.add_argument('--name', required=True)
    builder.add_argument('--base2', type=Path, required=True)
    target = builder.add_mutually_exclusive_group(required=True)
    target.add_argument('--logo', type=Path)
    target.add_argument('--microcode', type=Path, metavar='FILE',
                        help="Intel's 06-9a-04 file, or the single 0x43B update from it")
    target.add_argument('--replace', type=_replacement, metavar='GUID:TYPE=FILE')
    prover.add_argument('--image', type=Path, required=True)
    prover.add_argument('--microcode', type=Path, metavar='FILE', help='verify both boot paths against this update')
    prover.add_argument('--changed', type=_leaf, action='append', default=[])
    prover.add_argument('--payload', type=_replacement, action='append', default=[], metavar='GUID:TYPE=FILE',
                        help='expected body for a leaf declared with --changed')
    prover.add_argument('--raw', type=_range, action='append', default=[])
    prover.add_argument('--message-row', type=Path, metavar='FILE', action='append', default=[],
                        help='declare an extractor message change (not sufficient for a microcode image)')
    args = parser.parse_args(argv)
    if args.command == 'prove' and args.microcode is not None and (
            args.changed or args.payload or args.raw or args.message_row):
        prover.error('--microcode cannot be combined with --changed, --payload, --raw or --message-row')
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
        check_version(base)
        base2 = None
        if args.command == 'build':
            second = args.base2.read_bytes()
            base2 = (args.base2, second)
            if not same_code(base, second):
                raise BuildError('reads differ in length or outside the ME and settings banks')
            if args.microcode is not None:
                result = build_ucode(base, select_update(args.microcode.read_bytes()))
                image = result.image
            else:
                if args.logo is not None:
                    jpeg = args.logo.read_bytes()
                    check_logo_jpeg(jpeg)
                    r = Replacement(LOGO_GUID, 0x19, jpeg)
                else:
                    guid, kind, path = args.replace
                    r = Replacement(guid, kind, path.read_bytes())
                image = build(base, [r]).image
                key = (r.guid, r.section_type)
                proof = prove(base, image, [key], payloads={key: r.body})
            image_name = args.name + '.bin'
        else:
            image = args.image.read_bytes()
            image_name = args.image
            if args.microcode is not None:
                result = verify_ucode(base, image, select_update(args.microcode.read_bytes()))
            else:
                payloads = {}
                for guid, kind, path in args.payload:
                    key = (guid, kind)
                    if key not in args.changed or key in payloads:
                        raise BuildError(f'expected one payload per declared leaf, got {guid}:{kind:#x}')
                    payloads[key] = path.read_bytes()
                rows = [_message_row(path) for path in args.message_row]
                proof = prove(base, image, args.changed, args.raw, payloads=payloads, message_rows=rows)
        if args.microcode is not None:
            proof = prove(base, image, [], result.raw_ranges,
                          message_rows=result.message_rows, extra_checks=result.checks)
        report = report_markdown(args.name, base, image, proof, base_name=args.base,
                                 image_name=image_name, base2=base2)
        if proof.ok:
            for filename, contents in [(args.name + '.bin', image),
                                       (args.name + '.layout', layout_text(proof.ranges).encode('ascii')),
                                       ('base.sha256', (hashlib.sha256(base).hexdigest() + '\n').encode('ascii'))]:
                path = out / filename
                with path.open('xb') as f:
                    artifacts.append(path)
                    f.write(contents)
        (out / 'REPORT.md').write_text(report, encoding='utf-8')
        return 0 if proof.ok else 1
    except (BuildError, OSError) as exc:
        print(f'{args.command} refused: {exc}', file=sys.stderr)
        for path in artifacts:
            path.unlink(missing_ok=True)
        try:
            (out / 'REPORT.md').write_text(f'# Refused {args.command}\n\n{exc}\n\nVERDICT: FAIL\n', encoding='utf-8')
        except OSError as report_error:
            print(f'cannot write refusal report: {report_error}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
