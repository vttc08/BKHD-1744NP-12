import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from fwb import ffs, lzma_edk2 as lz
from fwb.image import MAIN_FV, MAIN_FV_LEN, NESTED_OFFSET, outer_file_stream, unpack_main
from fwb import proof as proof_module
from fwb.errors import BuildError
from fwb.proof import Check, prove, report_markdown
from tests.paths import LOGO_JPG, base as factory, base_path, data, microcode_image, sha256
from tests.test_ffs import damaged_header
from tests.test_image import JPG, LOGO, LOGO_GUID, NESTED, R, Replacement, SETUP_GUID, UI, build, leaf_sections

LOGO_CH = [(LOGO_GUID, 0x19)]
UC = [(0xD91000, 0xDC8000), (0xE91000, 0xEC8000)]
FIT_ROW = (
    '00000000FFE91000h | 00035400h | 0100h | 00h | Microcode | CpuSignature: 000906A3h, Revision: 00000426h, Date: 14.11.2022',
    '00000000FFE91000h | 00037000h | 0100h | 00h | Microcode | CpuSignature: 000906A3h, Revision: 0000043Bh, Date: 12.10.2025',
)


def reencode(plain):
    base = factory()
    outer, _ = outer_file_stream(base, strict=True)
    section = ffs.build_guided_section(ffs.LZMA_GUID, 1, lz.compress(plain))
    file = ffs.build_file(outer.guid, outer.type, outer.attrs, section)
    start = MAIN_FV + outer.offset
    return base[:start] + file + b'\xff' * max(0, outer.size - len(file)) + base[start + max(outer.size, len(file)):]


def run_fwb(*args):
    return subprocess.run([sys.executable, '-m', 'fwb', *args]).returncode


def run_build(out, base2=None, logo=LOGO_JPG):
    return run_fwb('build', '--base', base_path(), '--base2', base2 or base_path(), '--logo', logo,
                   '--name', 'logo', '--out', out)


class Prove(unittest.TestCase):
    def test_extra_pad_file_after_outer_file_refused(self):
        candidate = bytearray(R.image)
        outer, = ffs.parse_volume(candidate[MAIN_FV:MAIN_FV + MAIN_FV_LEN]).files
        offset = MAIN_FV + ffs.align8(outer.offset + outer.size)
        pad = ffs.build_pad_file(24)
        self.assertEqual(candidate[offset:offset + len(pad)], b'\xff' * len(pad))
        candidate[offset:offset + len(pad)] = pad
        base = factory()
        candidate = bytes(candidate)
        proof = prove(base, candidate, LOGO_CH, payloads={LOGO_CH[0]: JPG})
        report = report_markdown('extra pad', base, candidate, proof)
        self.assertEqual(report.splitlines()[-1], 'VERDICT: FAIL',
                         f'{sum(c.ok for c in proof.checks)} checks passed, {len(proof.sectors)} sectors')
        self.assertIn('main-volume-shape', proof.failed())
        detail = next(c.detail for c in proof.checks if c.name == 'main-volume-shape')
        self.assertIn(f'{offset:#x}', detail)

    def test_garbage_after_outer_file_refused(self):
        candidate = bytearray(R.image)
        offset = MAIN_FV + MAIN_FV_LEN - 1
        self.assertEqual(candidate[offset], 0xff)
        candidate[offset] = 0x00
        proof = prove(factory(), bytes(candidate), LOGO_CH, payloads={LOGO_CH[0]: JPG})
        self.assertIn('main-volume-shape', proof.failed())
        detail = next(c.detail for c in proof.checks if c.name == 'main-volume-shape')
        self.assertIn('non-erased free space', detail)

    def test_changed_expanded_prefix_fails_outside_files(self):
        plain = bytearray(unpack_main(R.image))
        plain[4] ^= 1
        proof = prove(factory(), reencode(plain), LOGO_CH)
        self.assertIn('unpacked-outside-files', proof.failed())

    def test_payload_identity_and_candidate_digest(self):
        original = dict(leaf_sections(NESTED[0xf3df58:0xf3df58 + 0x806d]))[0x19]
        for candidate, actual, requested, matches in [
                (R.image, JPG, JPG, True), (R.image, JPG, JPG[:-1] + bytes([JPG[-1] ^ 1]), False),
                (factory(), original, JPG, False)]:
            with self.subTest(actual=sha256(actual), matches=matches):
                proof = prove(factory(), candidate, LOGO_CH, payloads={LOGO_CH[0]: requested})
                self.assertEqual(proof.failed(), [] if matches else ['leaf-bodies'])
                if not matches:
                    detail = next(c.detail for c in proof.checks if c.name == 'leaf-bodies')
                    self.assertIn('does not hold the requested payload', detail)
                report = report_markdown('identity', factory(), candidate, proof)
                line, = (line for line in report.splitlines() if sha256(actual) in line)
                self.assertIn('payload matched' if matches else 'payload mismatch', line)

    def test_preserves_sibling_and_guided_wrapper(self):
        plain = unpack_main(R.image)
        rep, = R.replaced
        slot_end = ffs.align8(rep.offset + rep.old_size)
        for name, attrs in [('Other.bmp', 1), ('Logo.bmp', 0)]:
            inner = ffs.join_sections([ffs.build_section(0x19, JPG),
                                       ffs.build_section(0x15, (name + '\0').encode('utf-16-le'))])
            wrapper = ffs.build_guided_section(ffs.LZMA_GUID, attrs, lz.compress(inner))
            file = ffs.build_file(LOGO_GUID, 2, 0, wrapper)
            pad = ffs.build_pad_file(slot_end - rep.offset - ffs.align8(len(file)))
            slot = file + b'\xff' * (-len(file) % 8) + pad
            candidate = reencode(plain[:16 + rep.offset] + slot + plain[16 + slot_end:])
            with self.subTest(name=name, attrs=attrs):
                self.assertIn('leaf-bodies', prove(factory(), candidate, LOGO_CH).failed())

    def test_matching_invalid_revisions_fail(self):
        def damaged(image):
            return image[:MAIN_FV] + damaged_header(image[MAIN_FV:], 0x37, b'\0')

        proof = prove(damaged(factory()), damaged(R.image), LOGO_CH)
        self.assertIn('main-volume-shape', proof.failed())

    def test_matching_nonzero_extractor_exits_fail(self):
        with TemporaryDirectory(prefix='fwb-test-extract-') as tmp:
            tool = Path(tmp) / 'extract'
            tool.write_text('#!/bin/sh\npath=$1\n'
                            'echo "partial tree" > "$path.report.txt"\necho "diagnostic"\nexit 7\n')
            tool.chmod(0o700)
            proof = prove(factory(), R.image, LOGO_CH, uefiextract=str(tool))
        self.assertEqual(proof.failed(), ['uefiextract-messages'])
        self.assertIn('exit 7/7', proof.checks[-1].detail)

    def test_declared_row_compares_stdout_bytes(self):
        with TemporaryDirectory(prefix='fwb-test-extract-') as tmp:
            root = Path(tmp)
            tool = root / 'extract'
            tool.write_text('#!/bin/sh\nset -e\npath=$1\n'
                            'echo tree > "$path.report.txt"\ncd "$(dirname "$0")"\n'
                            'if [ -f base ]; then cat base; rm base; else cat candidate; fi\n')
            tool.chmod(0o700)
            for byte, expected in [(b'\xfe', False), (b'\xff', True)]:
                with self.subTest(byte=byte):
                    (root / 'base').write_bytes(b'\xff\nbefore\n')
                    (root / 'candidate').write_bytes(byte + b'\nafter\n')
                    proof = prove(factory(), R.image, LOGO_CH, uefiextract=str(tool),
                                  message_rows=[('before', 'after')])
                    self.assertEqual(proof.failed(), [] if expected else ['uefiextract-messages'])
                    self.assertEqual(proof.message_rows, ((2, 'before', 'after'),) if expected else ())

    def test_logo_build_passes(self):
        p = prove(factory(), R.image, LOGO_CH)
        self.assertEqual(p.failed(), [])
        self.assertEqual((p.ranges[0][0], p.ranges[-1][1]), (0x670000, 0x984000))
        self.assertIn('VERDICT: PASS', report_markdown('logo', factory(), R.image, p))
    def test_microcode_candidate_requires_declared_row_and_ranges(self):
        p = prove(factory(), microcode_image(), [], UC)
        self.assertEqual(p.failed(), ['uefiextract-messages'])
        detail = next(c.detail for c in p.checks if c.name == 'uefiextract-messages')
        changed = [l for l in detail.splitlines() if l[:1] in '+-' and l[:3] not in ('+++', '---')]
        self.assertEqual(len(changed), 2)
        self.assertTrue(all('| Microcode |' in l for l in changed))
        self.assertEqual(changed, ['-' + FIT_ROW[0], '+' + FIT_ROW[1]])
        report = report_markdown('ucode', factory(), microcode_image(), p)
        self.assertIn('PASS changes-confined', report)
        self.assertIn('FAIL uefiextract-messages', report)
        self.assertIn('## Declared message differences\n\nNone.', report)
        self.assertIn('changes-confined', prove(factory(), microcode_image(), []).failed())

    def test_declared_microcode_row(self):
        p = prove(factory(), microcode_image(), [], UC, message_rows=[FIT_ROW])
        self.assertEqual(p.failed(), [])
        (number, old, new), = p.message_rows
        self.assertGreater(number, 0)
        self.assertEqual((old, new), FIT_ROW)
        self.assertIn(f'declared row at line {number}: {old} -> {new}', p.checks[-1].detail)

    def test_invalid_declarations_refused(self):
        for rows in ([FIT_ROW, FIT_ROW], [FIT_ROW, (FIT_ROW[0], 'other')],
                     [FIT_ROW, ('other', FIT_ROW[1])], [('same', 'same')]):
            with self.subTest(rows=rows), self.assertRaises(BuildError):
                prove(factory(), microcode_image(), [], UC, message_rows=rows)

    def test_message_position_and_multiplicity(self):
        old, new = FIT_ROW
        for before, after, declarations in [
                ([old], [new], [(old, new + ' ')]),
                ([old], [new], [FIT_ROW, ('absent', 'missing')]),
                ([old, old], [new, new], [FIT_ROW]),
                ([old, 'a'], [new, 'b'], [FIT_ROW]),
                ([old], [new, 'extra'], [FIT_ROW]),
                ([old, 'same'], ['same', new], [FIT_ROW])]:
            with self.subTest(after=after, declarations=declarations):
                def proc(lines):
                    return subprocess.CompletedProcess([], 0, '\n'.join(lines).encode(), b'')
                check, _ = proof_module._compare_messages(proc(before), proc(after), declarations)
                self.assertFalse(check.ok)

    def test_declared_row_requires_identical_terminators(self):
        for old_end, new_end in [(b'\n', b'\r\n'), (b'\n', b''), (b'\r\n', b'\r\n'),
                                 (b'\r', b'\r'), (b'', b'')]:
            with self.subTest(old_end=old_end, new_end=new_end):
                before = subprocess.CompletedProcess([], 0, b'before' + old_end, b'')
                after = subprocess.CompletedProcess([], 0, b'after' + new_end, b'')
                check, matched = proof_module._compare_messages(before, after, [('before', 'after')])
                self.assertEqual(check.ok, old_end == new_end)
                self.assertEqual(matched, ((1, 'before', 'after'),) if old_end == new_end else ())

    def test_extra_check_counts_towards_verdict(self):
        extra = Check('test-extra', False, 'test refusal')
        # The base can already contain a replaced logo and its padding file.
        candidate = bytearray(R.image)
        for start, end in UC:
            candidate[start:end] = microcode_image()[start:end]
        p = prove(R.image, bytes(candidate), [], UC, message_rows=[FIT_ROW], extra_checks=[extra])
        self.assertEqual(p.failed(), [extra.name])
        self.assertEqual([c.name for c in p.checks[-3:]], ['checksums', extra.name, 'uefiextract-messages'])
        self.assertFalse(p.ok)

    def test_setup_replacement_on_logo_base_preserves_existing_pad(self):
        files = ffs.parse_volume(R.nested).files
        setup, = (f for f in files if f.guid == SETUP_GUID)
        pad, = (f for f in files if f.type == ffs.PAD_TYPE)
        pe = dict(leaf_sections(R.nested[setup.offset:setup.offset + setup.size]))[0x10]
        changed_body = pe[:-1] + bytes([pe[-1] ^ 1])
        candidate = build(R.image, [Replacement(SETUP_GUID, 0x10, changed_body)]).image
        plain = bytearray(unpack_main(candidate))
        plain[NESTED_OFFSET + pad.offset + ffs.FILE_HEADER] ^= 1
        damaged = reencode(plain)
        for image, intact in [(candidate, True), (damaged, False)]:
            with self.subTest(intact=intact):
                proof = prove(R.image, image, [(SETUP_GUID, 0x10)])
                if intact:
                    self.assertEqual(proof.failed(), [])
                else:
                    leaf = next(c for c in proof.checks if c.name == 'leaf-bodies')
                    self.assertFalse(leaf.ok)
                    self.assertIn(f'unexpected padding at {pad.offset:#x}', leaf.detail)
    def test_undeclared_module_change_fails(self):
        pe = dict(leaf_sections(NESTED[0x5A7430:0x5A7430 + 0xFF72A]))[0x10]
        both = build(factory(), [LOGO, Replacement(SETUP_GUID, 0x10, pe[:-1] + bytes([pe[-1] ^ 1]))])
        failed = prove(factory(), both.image, LOGO_CH).failed()
        self.assertIn('leaf-bodies', failed); self.assertIn('unpacked-outside-files', failed)
    def test_change_outside_the_volume_fails(self):
        bad = bytearray(R.image); bad[0xFC0100] ^= 1
        self.assertIn('changes-confined', prove(factory(), bytes(bad), LOGO_CH).failed())
    def test_broken_checksum_fails(self):
        bad = bytearray(R.image); bad[0x670078 + 16] ^= 1
        self.assertFalse(prove(factory(), bytes(bad), LOGO_CH).ok)
    def test_missing_uefiextract_fails(self):
        self.assertIn('uefiextract-messages',
                      prove(factory(), R.image, LOGO_CH, uefiextract='/nonexistent').failed())

    def test_success_exit_without_extractor_report_fails(self):
        base = factory()
        proof = prove(base, base, [], uefiextract='/bin/true')
        self.assertEqual(proof.failed(), ['uefiextract-messages'])
        self.assertFalse(proof.ok)

class CommandLine(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory(prefix='fwb-test-cli-')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.seq = 0

    def new_dir(self):
        self.seq += 1
        return self.root / str(self.seq)

    def flipped_at(self, pos):
        bad = bytearray(factory())
        bad[pos] ^= 1
        path = self.root / 'read'
        path.write_bytes(bad)
        return path

    def png_file(self):
        path = self.root / 'picture'
        path.write_bytes(b'\x89PNG' + data(LOGO_JPG)[4:])
        return path

    def test_build_logo(self):
        out_dir = self.new_dir()
        self.assertEqual(run_build(out_dir), 0)
        self.assertEqual(sorted(p.name for p in out_dir.iterdir()), ['REPORT.md', 'base.sha256', 'logo.bin', 'logo.layout'])
        self.assertIn('VERDICT: PASS', (out_dir / 'REPORT.md').read_text())
        self.assertIn('payload matched', (out_dir / 'REPORT.md').read_text())
        self.assertEqual(run_build(out_dir), 2)                              # existing folder

    def test_repeatable_prove_payload(self):
        image = self.root / 'candidate'
        image.write_bytes(R.image)
        ui = self.root / 'ui'
        ui.write_bytes(UI)
        out = self.new_dir()
        rc = run_fwb('prove', '--base', base_path(), '--image', image, '--out', out, '--name', 'two',
                     '--changed', f'{LOGO_GUID}:0x19', '--changed', f'{LOGO_GUID}:0x15',
                     '--payload', f'{LOGO_GUID}:0x19={LOGO_JPG}', '--payload', f'{LOGO_GUID}:0x15={ui}')
        self.assertEqual(rc, 0)
        self.assertEqual((out / 'REPORT.md').read_text().count('payload matched'), 2)
    def test_reads_that_differ_in_code_are_refused(self):
        self.assertEqual(run_build(self.new_dir(), base2=self.flipped_at(0x700000)), 2)
        self.assertEqual(run_build(self.new_dir(), base2=self.flipped_at(0x240000)), 0)
    def test_bad_picture_is_refused(self):
        self.assertEqual(run_build(self.new_dir(), logo=self.png_file()), 2)

    def test_failed_proof_writes_only_the_report(self):
        out = self.new_dir()
        rc = run_fwb('prove', '--base', base_path(), '--image', self.flipped_at(0xfc0100),
                     '--name', 'damaged', '--out', out)
        self.assertEqual(rc, 1)
        self.assertEqual([p.name for p in out.iterdir()], ['REPORT.md'])
        self.assertEqual((out / 'REPORT.md').read_text().splitlines()[-1], 'VERDICT: FAIL')
    def test_prove_microcode(self):
        out_dir = self.new_dir()
        row = self.root / 'row.txt'
        row.write_text('\n'.join(FIT_ROW) + '\n', encoding='utf-8')
        image = self.root / 'image.bin'
        image.write_bytes(microcode_image())
        rc = run_fwb('prove', '--base', base_path(), '--image', image, '--raw', 'd91000:dc8000', '--raw', 'e91000:ec8000',
                     '--message-row', row, '--name', 'ucode', '--out', out_dir)
        self.assertEqual(rc, 0)
        self.assertTrue((out_dir / 'ucode.bin').read_bytes() == microcode_image())
        self.assertEqual((out_dir / 'ucode.layout').read_text(), '00d91000:00dc7fff r0\n00e91000:00ec7fff r1\n')
        report = (out_dir / 'REPORT.md').read_text()
        section = report.split('## Declared message differences\n')[1].split('## UEFIExtract tree diff')[0]
        self.assertIn(' -> '.join(FIT_ROW), section)
        self.assertIn('VERDICT: PASS', report)

    def test_malformed_message_row_file_refused(self):
        from fwb.__main__ import _message_row
        path = self.root / 'row'
        for contents in (b'', b'before\n', b'before\n\n', b'\nafter', b'a\nb\nc', b'a\n\xff'):
            with self.subTest(contents=contents), self.assertRaises(BuildError):
                path.write_bytes(contents)
                _message_row(path)
