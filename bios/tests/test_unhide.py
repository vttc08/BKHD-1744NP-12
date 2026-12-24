import csv
import hashlib
import operator
import subprocess
import sys
import unittest
from collections import Counter
from dataclasses import replace
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID

from fwb import ffs, ifr, image, unhide
from fwb.errors import BuildError
from fwb.image import SETUP_GUID, leaf_sections, nested_volume, unpack_main
from fwb.proof import Check, Proof
from tests.paths import ROOT, base as factory_image, base_path, setup_body

CONSOLE_BYTE = 0x3BDBC
FACTS = {
    'menus': (70, 3, 94, 'a652d9a3579850fbd1cb830cf0b1ac24d895fc0721495dcb6a5d822dfdae0150'),
    'all': (1187, 219, 1968, '6bf31118b966f57164e5b1322b681534d85dd582eb72cd2100063c2ff41712b4'),
}
HEADER = ['body_offset', 'kind', 'clause', 'form_id', 'old_expression', 'new_first_two',
          'guarded_questions', 'guarded_link_targets', 'owner_question', 'guarded_options',
          'interactive', 'external_links']
AMITSE_HASH = '0f75ded4997966317a426e5c831941d82fe5e58aa703b5fbd9d0eb5bf9d96495'
SPF_LEAF_HASH = 'bc476abbe3c201532a287a245f07eb838484b4e0051c7510c22461dd4323c1a0'


@cache
def factory():
    body = setup_body()
    start, length = ifr.find_form_package(body)
    ops = ifr.walk(body, start, length)
    return body, start, ops, ifr.conditions(body, ops)


@cache
def edited(tier, console):
    body, _ = unhide.apply(setup_body(), tier, console)
    return body


def evaluate(body, start, question_value):
    """Step by encoded lengths. Return the single stack result and first statement offset."""
    compare = (operator.eq, operator.ne, operator.gt, operator.ge, operator.lt, operator.le)
    pos = start
    scoped = bool(body[start + 1] & 0x80)
    stack = []
    while True:
        op = body[pos]
        size = body[pos + 1] & 0x7f
        if size < 2 or pos + size > len(body):
            raise ValueError(f'invalid expression length at {pos:#x}')
        args = body[pos + 2:pos + size]
        if op == 0x12:  # EQ_ID_VAL
            stack.append(question_value == int.from_bytes(args[2:4], 'little'))
        elif op == 0x13:  # EQ_ID_ID, both questions have the assigned value
            stack.append(True)
        elif op == 0x14:  # EQ_ID_VAL_LIST
            count = int.from_bytes(args[2:4], 'little')
            if len(args) != 4 + 2 * count:
                raise ValueError('bad EQ_ID_VAL_LIST count')
            stack.append(any(question_value == int.from_bytes(args[i:i + 2], 'little')
                             for i in range(4, len(args), 2)))
        elif op in (0x15, 0x16):
            right, left = bool(stack.pop()), bool(stack.pop())
            stack.append((left and right) if op == 0x15 else (left or right))
        elif op == 0x17:
            stack.append(not stack.pop())
        elif 0x2f <= op <= 0x34:
            right, left = stack.pop(), stack.pop()
            stack.append(compare[op - 0x2f](left, right))
        elif op == 0x40:
            stack.append(question_value)
        elif 0x42 <= op <= 0x45:
            stack.append(int.from_bytes(args, 'little'))
        elif op in (0x46, 0x47):
            stack.append(op == 0x46)
        else:
            raise ValueError(f'unsupported test opcode {op:#x} at {pos:#x}')
        pos += size
        if not scoped:
            break
        if body[pos:pos + 2] == b'\x29\x02':
            pos += 2
            break
    value, = stack
    return bool(value), pos


def statements(body, start, length, selected):
    """Walk all opcode boundaries from the wire and retain the non-expression bytes."""
    expressions = {byte for c, _ in selected for byte in range(c.expr_offset, c.expr_offset + c.span)}
    pos = start + 4
    while pos < start + length:
        size = body[pos + 1] & 0x7f
        if size < 2 or pos + size > start + length:
            raise ValueError(f'bad statement length at {pos:#x}')
        if pos not in expressions:
            yield pos, body[pos:pos + size]
        pos += size


class Selection(unittest.TestCase):
    def test_tier_selections(self):
        body, start, _, conditions = factory()
        for tier, (suppressed, greyed, count, digest) in FACTS.items():
            with self.subTest(tier=tier):
                selection = unhide.select(conditions, tier)
                clauses = {'A': 31, 'B': 42}
                if tier == 'all':
                    clauses['C'] = 1333
                self.assertEqual(Counter(clause for _, clause in selection), clauses)
                self.assertEqual(Counter(c.kind for c, _ in selection),
                                 {'suppressif': suppressed, 'grayoutif': greyed})
                packed = b''.join((c.expr_offset - start).to_bytes(4, 'little') + bytes([c.span])
                                  for c, _ in selection)
                self.assertEqual(hashlib.sha256(packed).hexdigest(), digest)
                new = edited(tier, False)
                self.assertEqual(sum(a != b for a, b in zip(body, new, strict=True)), count)

    def test_named_conditions(self):
        body, _, _, conditions = factory()
        by_offset = {c.offset: c for c in conditions}
        # Prompts from the en-US form dump. Offsets name the conditional.
        examples = {
            0x2DE1C: 'A',  # BIOS Vendor, Core Version, Compliancy and Project Version
            0x2DF7A: 'A',  # Microcode Revision, GT Info and eDRAM Size
            0x2E16C: 'A',  # RC ACPI Settings link
            0x2E20C: 'A',  # OverClocking Performance Menu link
            0x2E40E: 'A',  # PCI Subsystem Settings link
            0x2EDEE: 'C',  # Wi-Fi Core and BT Core gray-out
            0x5BC15: 'C',  # runtime string comparison
            0x3042D: 'B',  # Antenna A Current Set
            0x30469: 'B',  # Antenna B Current Set
            0x312E9: 'B',  # Limit CPUID Maximum
            0x36A02: 'B',  # Expose CIO2 SDEV Entry
            0x2E270: 'C',  # Trusted Computing links
            0x2E3C5: 'C',  # AMI Graphic Output Protocol Policy link
            0x2E52B: 'C',  # Native PCIE Enable
            0x2E556: 'C',  # Native ASPM
            0x2E62B: 'C',  # D3Cold option
        }
        self.assertEqual(by_offset[0x2DE1C].expr_offset, 0x2DE1E)
        flag = by_offset[0x2DE7A]
        self.assertEqual((flag.kind, flag.guarded_questions), ('suppressif', (7,)))
        self.assertEqual(body[flag.expr_offset:flag.expr_offset + flag.span], b'\x46\x02')
        for tier in FACTS:
            clauses = {c.offset: clause for c, clause in unhide.select(conditions, tier)}
            self.assertNotIn(flag.offset, clauses)
            self.assertNotIn(0x60A45, clauses)
            for offset, clause in examples.items():
                with self.subTest(tier=tier, offset=hex(offset)):
                    self.assertEqual(clauses.get(offset), None if tier == 'menus' and clause == 'C' else clause)

    def test_evaluation_and_statement_boundaries(self):
        body, start, _, conditions = factory()
        length = int.from_bytes(body[start:start + 3], 'little')
        for tier in FACTS:
            selected = unhide.select(conditions, tier)
            new = edited(tier, False)
            self.assertEqual(list(statements(body, start, length, selected)),
                             list(statements(new, start, length, selected)))
            for c, _ in selected:
                end = c.expr_offset + c.span + (2 if c.scoped else 0)
                for value in (0, 1):
                    self.assertEqual(evaluate(new, c.expr_offset, value), (False, end),
                                     f'{tier} condition {c.offset:#x}, question value {value}')

    def test_span_and_content_boundaries(self):
        _, _, _, conditions = factory()
        by_offset = {c.offset: c for c in conditions}
        option = by_offset[0x2E62B]  # D3Cold, guarded by its own dependency
        self.assertEqual((option.guarded_questions, option.link_targets, option.options), ((), (), 1))
        self.assertEqual(unhide.select([option], 'all'), ((option, 'C'),))
        constant = replace(option, tested_stores=frozenset(), constant=True)
        self.assertEqual(unhide.select([constant], 'menus'), ((constant, 'B'),))
        for clause in (option, constant):
            self.assertEqual(unhide.select([replace(clause, options=0)], 'all'), ())
            self.assertEqual(unhide.select([replace(clause, span=128)], 'all'), ())

    def test_evaluator_on_factory_expressions(self):
        body = setup_body()
        # EQ_ID_VAL for the hide flag; EqIdVal/ EqIdVal/ OR for a Trusted Computing link.
        for value in (0, 1):
            self.assertEqual(evaluate(body, 0x2DE1E, value), (bool(value), 0x2DE24))
            self.assertEqual(evaluate(body, 0x2E27A, value), (bool(value), 0x2E28A))


class FormProof(unittest.TestCase):
    def test_refuses_equal_trailers(self):
        body = setup_body()
        proof = unhide.check(body + b'\0', edited('menus', True) + b'\0', 'menus', True)
        self.assertFalse(proof.ok, proof.detail)
        self.assertIn(hashlib.sha256(body + b'\0').hexdigest(), proof.detail)
        self.assertIn(hashlib.sha256(body).hexdigest(), proof.detail)

    def test_refuses_changed_setup_body(self):
        body, start, _, _ = factory()
        self.assertGreater(start, 0)
        changed = bytes([body[0] ^ 1]) + body[1:]
        with self.assertRaises(BuildError) as refused:
            unhide.apply(changed, 'menus')
        for version in (body, changed):
            self.assertIn(hashlib.sha256(version).hexdigest(), str(refused.exception))

    def test_selection_must_match_pinned_count_and_digest(self):
        body = setup_body()
        new = edited('menus', False)
        digest = FACTS['menus'][3]
        for pin in ((73, '0' * 64), (74, digest)):
            with self.subTest(pin=pin), patch.dict(unhide.SELECTION_PINS, menus=pin):
                proof = unhide.check(body, new, 'menus', False)
                self.assertEqual(proof.name, 'setup-form-data')
                self.assertFalse(proof.ok, proof.detail)
                self.assertIn(digest, proof.detail)

    def test_both_console_defaults(self):
        body = setup_body()
        for tier, (_, _, count, digest) in FACTS.items():
            for console in (False, True):
                with self.subTest(tier=tier, console=console):
                    new = edited(tier, console)
                    self.assertEqual(len(new), len(body))
                    self.assertEqual(sum(x != y for x, y in zip(body, new)), count + console)
                    self.assertEqual((body[CONSOLE_BYTE], new[CONSOLE_BYTE]), (0, int(console)))
                    proof = unhide.check(body, new, tier, console)
                    self.assertEqual(proof.name, 'setup-form-data')
                    self.assertTrue(proof.ok, proof.detail)
                    self.assertIn(digest, proof.detail)
                    self.assertIn(tier, proof.detail)
                    self.assertIn('0x3bdbc' if console else 'console default unchanged', proof.detail.lower())

    def test_mutations_fail_proof(self):
        body, start, _, conditions = factory()
        new = edited('menus', False)
        selected = unhide.select(conditions, 'menus')
        single = next(c for c, _ in selected if not c.scoped)
        scoped = next(c for c, _ in selected if c.scoped)
        flag = next(c for c in conditions if c.offset == 0x2DE7A)
        mutations = {
            'inside package': (start + 6, new[start + 6] ^ 1),  # form set GUID, valid walk
            'outside package': (0, new[0] ^ 1),
            'missing edit': (single.expr_offset, body[single.expr_offset]),
            'unselected edit': (flag.expr_offset, 0x47),
            'short FALSE': (scoped.expr_offset + 1, new[scoped.expr_offset + 1] - 1),
            'edited operand': (single.expr_offset + 2, new[single.expr_offset + 2] ^ 1),
            'unauthorized console default': (CONSOLE_BYTE, 1),
        }
        for label, (pos, value) in mutations.items():
            with self.subTest(mutation=label):
                changed = new[:pos] + bytes([value]) + new[pos + 1:]
                proof = unhide.check(body, changed, 'menus', False)
                self.assertFalse(proof.ok, proof.detail)
        for tier, other in [('menus', 'all'), ('all', 'menus')]:
            self.assertFalse(unhide.check(body, edited(tier, True), other, True).ok)
        self.assertFalse(unhide.check(body, new[:-1], 'menus', False).ok)
        self.assertFalse(unhide.check(body, new, 'menus', True).ok)

    def test_rejects_factory_false_or_unrecognized_console(self):
        body = setup_body()
        # FALSE can appear as data anywhere. At these offsets it is an actual expression opcode.
        for pos, value, reason in ((0x2DE1E, 0x47, 'already contains a FALSE opcode'),
                                   (0x2DE7C, 0x47, 'already contains a FALSE opcode'),
                                   (CONSOLE_BYTE + 1, 1, 'unexpected console default statements'),
                                   (0x3BDA5 + 10, 0, 'expected one console checkbox')):
            changed = body[:pos] + bytes([value]) + body[pos + 1:]
            with (self.subTest(offset=hex(pos)),
                  patch.object(unhide, 'SETUP_SHA256', hashlib.sha256(changed).hexdigest()),
                  self.assertRaisesRegex(BuildError, reason)):
                unhide.apply(changed, 'menus')

    def test_console_lookup_tracks_relocated_package(self):
        body = setup_body()
        prefix = b'offset shift'
        relocated = prefix + body
        with patch.object(unhide, 'SETUP_SHA256', hashlib.sha256(relocated).hexdigest()):
            candidate, _ = unhide.apply(relocated, 'menus')
        self.assertEqual(candidate, prefix + edited('menus', True))


class BuildCommand(unittest.TestCase):
    def test_refuses_changed_browser(self):
        base = factory_image()
        nested = nested_volume(unpack_main(base))
        guid = UUID('B1DA0ADF-4F77-4070-A88E-BFFE1C60529A')
        file, = (f for f in ffs.parse_volume(nested).files if f.guid == guid)
        pe, = (v for k, v in leaf_sections(nested[file.offset:file.offset + file.size]) if k == 0x10)
        changed = pe[:-1] + bytes([pe[-1] ^ 1])
        rebuilt = image.build(base, [image.Replacement(guid, 0x10, changed)]).image
        with TemporaryDirectory(prefix='fwb-test-unhide-') as scratch:
            path = Path(scratch) / 'changed.bin'
            path.write_bytes(rebuilt)
            out = Path(scratch) / 'refused'
            status = unhide.main(['--base', str(path), '--base2', str(path), '--tier', 'menus',
                                  '--name', 'changed', '--out', str(out)])
            self.assertEqual(status, 2)
            self.assertEqual([p.name for p in out.iterdir()], ['REPORT.md'])
            report = (out / 'REPORT.md').read_text()
            self.assertIn(AMITSE_HASH, report)
            self.assertIn(hashlib.sha256(changed).hexdigest(), report)

    def test_failed_form_proof_leaves_only_report(self):
        # Model a repacker which dropped its replacement. The independent proof must
        # receive the original PE32 bytes from the finished chip, not the intended payload.
        source = factory_image()

        def form_only(base, chip, changed, *, payloads, extra_checks):
            self.assertEqual((base, chip), (source, source))
            self.assertEqual(changed, [(SETUP_GUID, 0x10)])
            self.assertEqual(payloads, {(SETUP_GUID, 0x10): edited('menus', False)})
            check, = extra_checks
            self.assertEqual(check.name, 'setup-form-data')
            self.assertFalse(check.ok)
            return Proof((check, Check('stream-form', True, 'fixture')), (), (), '')

        with TemporaryDirectory(prefix='fwb-test-unhide-') as scratch:
            base = base_path()
            out = Path(scratch) / 'failed'
            with (patch.object(unhide.image, 'build', return_value=SimpleNamespace(image=source)),
                  patch.object(unhide, 'prove', side_effect=form_only)):
                status = unhide.main(['--base', str(base), '--base2', str(base), '--tier', 'menus',
                                      '--no-console-default', '--name', 'failed', '--out', str(out)])
            self.assertEqual(status, 1)
            self.assertEqual([p.name for p in out.iterdir()], ['REPORT.md'])
            self.assertIn('FAIL setup-form-data', (out / 'REPORT.md').read_text())

    def test_refuses_existing_output_unsafe_name_and_differing_reads(self):
        with TemporaryDirectory(prefix='fwb-test-unhide-') as scratch:
            parent = Path(scratch)
            base, second = parent / 'a', parent / 'b'
            base.write_bytes(b'a')
            second.write_bytes(b'b')
            for folder, name in ((parent, 'valid'), (parent / 'bad-name', '../unsafe'), (parent / 'diff', 'valid')):
                with self.subTest(folder=folder):
                    result = subprocess.run(
                        [sys.executable, '-m', 'fwb.unhide', '--base', str(base), '--base2', str(second),
                         '--tier', 'menus', '--name', name, '--out', str(folder)],
                        cwd=ROOT, capture_output=True, text=True)
                    self.assertEqual(result.returncode, 2, result.stderr)
                    if folder == parent:
                        self.assertEqual(set(folder.iterdir()), {base, second})
                    else:
                        self.assertEqual([p.name for p in folder.iterdir()], ['REPORT.md'])
                        self.assertIn('VERDICT: FAIL', (folder / 'REPORT.md').read_text())

    def test_build_each_tier(self):
        with TemporaryDirectory(prefix='fwb-test-unhide-') as scratch:
            for tier, (suppressed, greyed, _, digest) in FACTS.items():
                with self.subTest(tier=tier):
                    out = Path(scratch) / tier
                    cmd = [sys.executable, '-m', 'fwb.unhide', '--base', str(base_path()),
                           '--base2', str(base_path()), '--tier', tier, '--name', tier, '--out', str(out)]
                    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
                    report = (out / 'REPORT.md').read_text() if (out / 'REPORT.md').exists() else ''
                    self.assertEqual(proc.returncode, 0, proc.stderr + report)
                    self.assertEqual({p.name for p in out.iterdir()},
                                     {tier + '.bin', tier + '.layout', 'base.sha256', 'REPORT.md', 'CHANGES.tsv'})
                    self.assertIn('VERDICT: PASS', report)
                    self.assertIn('PASS setup-form-data', report)
                    section = report.split('## Form data changes\n')[1].split('## Verdict\n')[0]
                    self.assertIn('CHANGES.tsv', section)
                    self.assertIn(digest, section)
                    self.assertIn(tier, section)
                    self.assertIn(AMITSE_HASH, section)
                    self.assertIn(SPF_LEAF_HASH, section)
                    with (out / 'CHANGES.tsv').open(newline='') as tsv:
                        rows = csv.DictReader(tsv, delimiter='\t')
                        self.assertEqual(rows.fieldnames, HEADER)
                        entries = list(rows)
                    self.assertEqual(len(entries), suppressed + greyed)
                    by_offset = {int(row['body_offset'], 16): row for row in entries}
                    external = by_offset[0x2E2E8]  # REF3 questions 0x1b and 0x1c
                    self.assertEqual(external['guarded_link_targets'], '')
                    self.assertEqual(external['external_links'].lower(),
                                     '80e1202e-2697-4264-9cc9-80762c3e5863:0x4,'
                                     '78b68387-38ae-4554-ab94-3e11cdf324fd:0x1')
                    self.assertEqual(by_offset[0x4DF2B]['owner_question'], '0x9f9')
                    self.assertEqual(by_offset[0x4DF2B]['guarded_options'], '1')
                    body, _, _, conditions = factory()
                    expected = edited(tier, True)
                    for row, (cond, clause) in zip(entries, unhide.select(conditions, tier), strict=True):
                        self.assertEqual(int(row['body_offset'], 16), cond.offset)
                        self.assertEqual(row['kind'], cond.kind)
                        self.assertEqual(row['clause'], clause)
                        self.assertEqual(row['owner_question'], '' if cond.owner_question is None
                                         else hex(cond.owner_question))
                        self.assertEqual(int(row['guarded_options']), cond.options)
                        if cond.form_id is None:
                            self.assertEqual((cond.offset, row['form_id']), (0x3166B, ''))
                        else:
                            self.assertEqual(int(row['form_id'], 16), cond.form_id)
                        pos = cond.expr_offset
                        self.assertEqual(bytes.fromhex(row['old_expression']), body[pos:pos + cond.span])
                        self.assertEqual(bytes.fromhex(row['new_first_two']), expected[pos:pos + 2])
                        for column, ids in [('guarded_questions', cond.guarded_questions),
                                            ('guarded_link_targets', cond.link_targets),
                                            ('interactive', cond.interactive)]:
                            listed = row[column].split(',') if row[column] else []
                            self.assertEqual(tuple(int(x, 16) for x in listed), ids)
                    nested = nested_volume(unpack_main((out / (tier + '.bin')).read_bytes()))
                    setup, = (f for f in ffs.parse_volume(nested).files if f.guid == SETUP_GUID)
                    pe, = (v for k, v in leaf_sections(nested[setup.offset:setup.offset + setup.size]) if k == 0x10)
                    self.assertEqual(pe, expected)
