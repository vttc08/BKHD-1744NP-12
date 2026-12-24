import unittest
from collections import Counter
from uuid import UUID

from fwb import ifr
from fwb.errors import BuildError
from tests.paths import setup_body, sha256


FORM_SET = bytes.fromhex('0e a7') + bytes(37)
END = bytes.fromhex('29 02')


def package(*statements):
    stream = b''.join(statements)
    return (4 + len(stream)).to_bytes(3, 'little') + b'\x02' + stream


class FramingTests(unittest.TestCase):
    def test_walk(self):
        body = b'PE' + package(FORM_SET, END)
        self.assertEqual(ifr.walk(body, 2, len(body) - 2), (
            ifr.Op(6, 0x0e, 39, True), ifr.Op(45, 0x29, 2, False)))

    def test_malformed_walk(self):
        for problem, stream in {
                'zero length': b'\x46\x00', 'one byte length': b'\x46\x01',
                'short header': b'\x46', 'overrun': b'\x46\x03',
                'extra end': END, 'missing end': FORM_SET, 'scoped end': FORM_SET + b'\x29\x82',
                'long end': FORM_SET + b'\x29\x03\0',
        }.items():
            with self.subTest(problem=problem), self.assertRaises(BuildError):
                body = package(stream)
                ifr.walk(body, 0, len(body))
        body = package(FORM_SET, END)
        for offset, length in ((-1, len(body)), (0, 3), (0, len(body) + 1)):
            with self.subTest(offset=offset, length=length), self.assertRaises(BuildError):
                ifr.walk(body, offset, length)

    def test_discover_only_balanced_form_packages(self):
        good = package(FORM_SET, END)
        bad = package(FORM_SET)
        prefix = b'PE' + bad
        self.assertEqual(ifr.find_form_package(prefix + good), (len(prefix), len(good)))
        for body in (b'', good[3:], good[:-1], good[:3] + b'\x03' + good[4:],
                     package(FORM_SET, END, END), good + good):
            with self.subTest(body=body), self.assertRaises(BuildError):
                ifr.find_form_package(body)


class RecordTests(unittest.TestCase):
    def test_nearest_option_owner_and_interactive_headers(self):
        outer = bytes.fromhex('05 8d 00 00 00 00 01 00 02 00 00 00 00')
        inner = bytes.fromhex('05 8d 00 00 00 00 02 00 00 00 00 00 04')
        link = bytes.fromhex('0f 8f 00 00 00 00 03 00 00 00 00 00 04 07 00')
        guard = bytes.fromhex('0a 82 46 02')
        option = bytes.fromhex('09 07 00 00 00 00 01')
        body = package(FORM_SET, guard, outer, inner, link, guard, option, END, END,
                       END, guard, option, END, END, END, END)
        a, b, c = ifr.conditions(body, ifr.walk(body, 0, len(body)))
        self.assertEqual((a.owner_question, a.interactive), (None, (2, 3)))
        self.assertEqual((b.owner_question, b.guarded_stores, b.guarded_names, b.interactive),
                         (2, {0}, {None}, (2,)))
        self.assertEqual((c.owner_question, c.guarded_stores, c.interactive), (1, {2}, ()))

    def test_reference_variants(self):
        local = UUID('11112222-3333-4444-8555-666677778888')
        foreign = UUID('12345678-9abc-def0-aaaa-bbbbccccdddd')
        form_set = FORM_SET[:2] + local.bytes_le + FORM_SET[18:]
        for tail, targets, external in (
                (b'', (), ()),  # REF5, target supplied at runtime
                (b'\x07\0', (7,), ()),  # REF
                (b'\x07\0\x12\0', (7,), ()),  # REF2
                (b'\x07\0\x12\0' + bytes(16), (7,), ()),
                (b'\x07\0\x12\0' + local.bytes_le, (7,), ()),
                (b'\x07\0\x12\0' + foreign.bytes_le, (), ((foreign, 7),)),
                (b'\x07\0\x12\0' + foreign.bytes_le + b'\x08\0', (), ((foreign, 7),))):
            link = bytes([0x0f, 13 + len(tail)]) + bytes(11) + tail
            body = package(form_set, bytes.fromhex('0a 82 46 02'), link, END, END)
            with self.subTest(tail=tail):
                c, = ifr.conditions(body, ifr.walk(body, 0, len(body)))
                self.assertEqual((c.link_count, c.link_targets, c.external_links), (1, targets, external))

    def test_ordered_list_is_a_question(self):
        ordered = bytes.fromhex('23 0f 00 00 00 00 71 00 02 00 0a 00 00 01 00')
        body = package(FORM_SET, ordered, bytes.fromhex('22 82'), END, END)
        questions = ifr.questions(body, ifr.walk(body, 0, len(body)))
        self.assertEqual(list(questions), [0x71])
        self.assertEqual(questions[0x71].opcode, 0x23)

    def test_constant_expression_range(self):
        for expression, expected in (
                ('46 02', True),
                ('42 83 4e 53 02 2f 02 17 02 29 02', True),
                ('46 82 4e 04 01 00 29 02', False)):
            with self.subTest(expression=expression):
                body = package(FORM_SET, bytes.fromhex('19 82'), bytes.fromhex(expression),
                               bytes.fromhex('09 07 00 00 00 00 01'), END, END)
                c, = ifr.conditions(body, ifr.walk(body, 0, len(body)))
                self.assertEqual(c.constant, expected)

    def test_nested_conditions_and_forward_references(self):
        # The outer condition guards the checkbox, the inner condition and its children.
        store = b'\x24\x1c' + bytes(16) + bytes.fromhex('02 00 10 00') + b'Setup\0'
        efi = b'\x26\x1d\x03\x00' + bytes(22) + b'NV\0'
        namevalue = b'\x25\x14\x04\x00' + bytes(16)
        form = bytes.fromhex('01 86 10 01 00 00')
        outer = bytes.fromhex('0a 82 12 06 71 00 01 00')
        checkbox = bytes.fromhex('06 0e 00 00 00 00 71 00 02 00 0a 00 00 00')
        inner = bytes.fromhex('19 82 40 84 71 00 2b 07 03 00 00 00 00 2f 02')
        link = bytes.fromhex('0f 0f 00 00 00 00 72 00 00 00 00 00 00 11 01')
        option = bytes.fromhex('09 07 00 00 00 00 01')
        body = package(FORM_SET, store, efi, namevalue, form, outer, checkbox,
                       inner, END, link, option, END, END, END, END)
        ops = ifr.walk(body, 0, len(body))
        self.assertEqual(ifr.stores(body, ops), {2: 'Setup', 3: 'NV', 4: 'namevalue'})
        questions = ifr.questions(body, ops)
        self.assertEqual(set(questions), {0x71, 0x72})
        q = questions[0x71]
        self.assertEqual((q.offset, q.opcode, q.store_id, q.store_info),
                         (body.index(checkbox), 0x06, 2, 10))
        a, b = ifr.conditions(body, ops)
        for c, start, kind, span, scoped, names, guards, ids in (
                (a, body.index(outer), 'suppressif', 6, False, {'Setup'}, {2}, (0x71,)),
                (b, body.index(inner), 'grayoutif', 13, True, {'Setup', 'NV'}, set(), ())):
            self.assertEqual((c.offset, c.kind, c.expr_offset, c.span, c.scoped),
                             (start, kind, start + 2, span, scoped))
            self.assertEqual((c.tested_stores, c.unresolved, c.guarded_stores),
                             (names, False, guards))
            self.assertEqual((c.form_id, c.guarded_questions, c.link_targets, c.options),
                             (0x110, ids, (0x111,), 1))
        self.assertEqual(a.guarded_names, {'Setup'})
        self.assertEqual(b.guarded_names, set())

    def test_unresolved_and_undeclared(self):
        # Undefined question, undeclared GET store and the three dynamic references.
        for expression in ('13 06 01 00 02 00', '14 06 01 00 00 00', '2b 07 27 00 00 00 00',
                           '41 02', '51 02', '2c 07 01 00 00 00 00'):
            question = bytes.fromhex('07 0d 00 00 00 00 01 00 00 00 00 00 00')
            body = package(FORM_SET, b'\x1e\x82', bytes.fromhex(expression), question, END, END)
            with self.subTest(expression=expression):
                c, = ifr.conditions(body, ifr.walk(body, 0, len(body)))
                self.assertEqual(c.kind, 'disableif')
                self.assertIsNone(c.form_id)
                self.assertTrue(c.unresolved)
                self.assertEqual((c.guarded_names, c.guarded_stores), ({None}, {0}))

    def test_duplicate_questions_and_invalid_operands(self):
        q = bytes.fromhex('06 0e 00 00 00 00 71 00 02 00 0a 00 00 00')
        for statements in ((q, q), (b'\x06\x04\0\0',), (b'\x0f\x20' + bytes(30),),
                           (b'\x24\x18' + bytes(20) + b'NV',),
                           (b'\x26\x1c' + bytes(24) + b'\xff\0',),
                           (b'\x0a\x82', END), (b'\x19\x82', b'\x40\x02', END)):
            body = package(FORM_SET, *statements, END)
            with self.subTest(statements=statements), self.assertRaises(BuildError):
                ifr.conditions(body, ifr.walk(body, 0, len(body)))


class FactoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.body = setup_body()
        cls.package = ifr.find_form_package(cls.body)
        cls.ops = ifr.walk(cls.body, *cls.package)
        cls.conditions = ifr.conditions(cls.body, cls.ops)

    def test_identity_and_counts(self):
        self.assertEqual(sha256(self.body), '751830fab09de5e58f054bf61c93eb0987f69ad057156bf4617b7978f6c198d1')
        self.assertEqual(self.package, (0x2d434, 0x354c2))
        kinds = Counter(op.opcode for op in self.ops)
        self.assertEqual((kinds[0x01], kinds[0x0f], kinds[0x47]), (252, 263, 0))
        self.assertEqual(len(ifr.questions(self.body, self.ops)), 4968)
        self.assertEqual(len(ifr.stores(self.body, self.ops)), 63)

    def test_external_link_questions(self):
        c = next(c for c in self.conditions if c.offset == 0x2e2e8)
        self.assertEqual(tuple(q.question_id for q in c.guarded_links), (0x1b, 0x1c))
        self.assertEqual(c.link_targets, ())
        self.assertEqual(c.external_links, (
            (UUID('80E1202E-2697-4264-9CC9-80762C3E5863'), 4),
            (UUID('78B68387-38AE-4554-AB94-3E11CDF324FD'), 1)))

    def test_conditions(self):
        self.assertEqual(Counter(c.kind for c in self.conditions),
                         {'suppressif': 1486, 'grayoutif': 367, 'disableif': 1})
        self.assertEqual(Counter(c.scoped for c in self.conditions), {False: 1083, True: 771})
        self.assertEqual(max(c.span for c in self.conditions if c.scoped), 96)
        boot = next(c for c in self.conditions if c.offset == 0x60a45)
        self.assertEqual((boot.expr_offset, boot.owner_question, boot.guarded_names,
                          boot.options, boot.interactive),
                         (0x60a47, 0x2a07, {'FixedBootPriorities'}, 1, (0x2a07,)))
        c, = (c for c in self.conditions if c.offset == 0x2de7a)
        self.assertEqual((c.kind, self.body[c.expr_offset:c.expr_offset + c.span],
                          c.guarded_names, c.guarded_questions),
                         ('suppressif', b'\x46\x02', {'AmiSetupFormSetVar'}, (7,)))
        # This guard encloses form 0x275a. The preceding form has already ended.
        c, = (c for c in self.conditions if c.form_id is None)
        self.assertEqual((c.offset, c.tested_stores, c.guarded_names, c.question_count, c.options),
                         (0x3166b, {'SetupCpuFeatures'}, {'CpuSetup'}, 4, 8))
