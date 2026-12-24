#!/usr/bin/env python3
"""Build the modified BIOS from two reads of your own chip.

    python3 make_bios.py read1.bin read2.bin 06-9a-04 out/

Step 1 puts Intel microcode 0x43B into both boot slots, step 2 unhides the Setup menus.
Each step is checked against its input. bios.bin is written only when every check passes.
"""
import argparse
import hashlib
import shutil
import sys
from pathlib import Path

from fwb import __main__ as fwb, unhide
from fwb.diff import changed_sectors, layout_text, ranges


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('read1', type=Path, help='16 MiB read of your chip')
    parser.add_argument('read2', type=Path, help='a second, separate read of the same chip')
    parser.add_argument('microcode', type=Path, help="Intel's intel-ucode/06-9a-04 file")
    parser.add_argument('out', type=Path, help='new folder for the result')
    parser.add_argument('--microcode-only', action='store_true', help='leave the Setup menus hidden')
    parser.add_argument('--no-console-default', action='store_true',
                        help='do not make the serial console on COM0 the factory default')
    args = parser.parse_args(argv)
    if args.out.exists():
        print(f'refused: {args.out} already exists', file=sys.stderr)
        return 2

    step1 = args.out / '1-microcode'
    print('Step 1 of 2: microcode 0x43B ...', flush=True)
    code = fwb.main(['build', '--base', str(args.read1), '--base2', str(args.read2),
                     '--microcode', str(args.microcode), '--name', 'microcode', '--out', str(step1)])
    if code:
        print(f'FAILED, no BIOS written. See {step1 / "REPORT.md"}', file=sys.stderr)
        return code
    result = step1 / 'microcode.bin'

    if not args.microcode_only:
        step2 = args.out / '2-menus'
        print('Step 2 of 2: Setup menus ...', flush=True)
        # Step 1 already compared the two reads, so its output is the only input here.
        code = unhide.main(['--base', str(result), '--base2', str(result), '--tier', 'menus',
                            '--name', 'menus', '--out', str(step2),
                            *(['--no-console-default'] if args.no_console_default else [])])
        if code:
            print(f'FAILED, no BIOS written. See {step2 / "REPORT.md"}', file=sys.stderr)
            return code
        result = step2 / 'menus.bin'

    original, final = args.read1.read_bytes(), result.read_bytes()
    regions = ranges(changed_sectors(original, final))
    (args.out / 'bios.layout').write_text(layout_text(regions), encoding='ascii', newline='\n')
    shutil.copyfile(result, args.out / 'bios.bin')
    print(f'\nAll checks passed.\n  {args.out / "bios.bin"}\n  SHA-256 {sha256(final)}')
    print(f'  {args.out / "bios.layout"}: {len(regions)} changed regions, r0 to r{len(regions) - 1}')
    for start, end in regions:
        print(f'    {start:08x}-{end - 1:08x}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
