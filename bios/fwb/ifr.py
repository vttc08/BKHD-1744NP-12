"""Read the HII forms package in an R004 Setup PE32 body. Offsets are body-relative."""
from dataclasses import dataclass
from uuid import UUID

from .errors import BuildError


END = 0x29
LINK = 0x0f
QUESTION_OPS = frozenset((0x05, 0x06, 0x07, 0x08, 0x0c, LINK, 0x1a, 0x1b, 0x1c, 0x23))
_CONSTANT_OPS = frozenset({
    0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x52, 0x53, 0x54,  # literals
    0x2f, 0x30, 0x31, 0x32, 0x33, 0x34,  # comparisons
    0x15, 0x16, 0x17, END,
})
_CONDITIONAL = {0x0a: 'suppressif', 0x19: 'grayoutif', 0x1e: 'disableif'}


@dataclass(frozen=True)
class Op:
    offset: int
    opcode: int
    length: int
    scope: bool


@dataclass(frozen=True)
class Question:
    offset: int
    opcode: int
    question_id: int
    store_id: int
    store_info: int
    flags: int
    link_target: int | None
    external_form_set: UUID | None


@dataclass(frozen=True)
class Condition:
    offset: int
    kind: str
    form_id: int | None
    expr_offset: int
    span: int
    scoped: bool
    constant: bool
    tested_stores: frozenset[str]
    unresolved: bool
    guarded_stores: frozenset[int]
    guarded_names: frozenset[str | None]
    guarded_questions: tuple[int, ...]
    guarded_links: tuple[Question, ...]
    options: int
    owner_question: int | None
    interactive: tuple[int, ...]

    @property
    def question_count(self):
        return len(self.guarded_questions)

    @property
    def link_count(self):
        return len(self.guarded_links)

    @property
    def link_targets(self):
        return tuple(q.link_target for q in self.guarded_links
                     if q.external_form_set is None and q.link_target is not None)

    @property
    def external_links(self):
        return tuple((q.external_form_set, q.link_target) for q in self.guarded_links
                     if q.external_form_set is not None)


def walk(body: bytes, offset: int, length: int) -> tuple[Op, ...]:
    """Walk one package, including its four-byte header in the supplied range."""
    end = offset + length
    if offset < 0 or length < 4 or end > len(body):
        raise BuildError(f'invalid form package range at {offset:#x}')
    if body[offset + 3] != 2 or int.from_bytes(body[offset:offset + 3], 'little') != length:
        raise BuildError(f'invalid form package header at {offset:#x}')
    pos = offset + 4
    depth = 0
    ops = []
    while pos < end:
        if pos + 2 > end:
            raise BuildError(f'truncated opcode header at {pos:#x}')
        opcode, flags = body[pos:pos + 2]
        size = flags & 0x7f
        scoped = bool(flags & 0x80)
        if size < 2 or pos + size > end:
            raise BuildError(f'invalid opcode length {size} at {pos:#x}')
        if opcode == END:
            if depth == 0 or flags != 0x02:
                raise BuildError(f'invalid END at {pos:#x}')
            depth -= 1
        elif scoped:
            depth += 1
        ops.append(Op(pos, opcode, size, scoped))
        pos += size
    if depth:
        raise BuildError(f'{depth} unclosed scopes at package end {end:#x}')
    return tuple(ops)


def find_form_package(body: bytes) -> tuple[int, int]:
    matches = []
    # Type byte of the package header followed by FORM_SET with its R004 length.
    marker = b'\x02\x0e\xa7'
    index = body.find(marker, 3)
    while index >= 0:
        offset = index - 3
        length = int.from_bytes(body[offset:index], 'little')
        if length >= 4 + 0x27:
            try:
                walk(body, offset, length)
            except BuildError:
                pass
            else:
                matches.append((offset, length))
        index = body.find(marker, index + 1)
    if len(matches) != 1:
        raise BuildError(f'expected one balanced form package, found {len(matches)}')
    return matches[0]


def _word(body, op, field):
    if field + 2 > op.length:
        raise BuildError(f'truncated field at +{field:#x} of opcode {op.offset:#x}')
    start = op.offset + field
    return int.from_bytes(body[start:start + 2], 'little')


def stores(body, ops) -> dict[int, str]:
    result = {}
    for op in ops:
        if op.opcode not in (0x24, 0x25, 0x26):
            continue
        store_id = _word(body, op, 18 if op.opcode == 0x24 else 2)
        if op.opcode == 0x25:
            name = 'namevalue'
        else:
            start = op.offset + (22 if op.opcode == 0x24 else 26)
            nul = body.find(b'\0', start, op.offset + op.length)
            if nul < 0:
                raise BuildError(f'unterminated store name at {op.offset:#x}')
            try:
                name = body[start:nul].decode('ascii')
            except UnicodeDecodeError as exc:
                raise BuildError(f'non-ASCII store name at {op.offset:#x}') from exc
        if store_id in result or store_id == 0:
            raise BuildError(f'duplicate or reserved store id {store_id:#x} at {op.offset:#x}')
        result[store_id] = name
    return result


def questions(body, ops) -> dict[int, Question]:
    result = {}
    form_set = None
    for op in ops:
        if op.opcode == 0x0e:
            form_set = _guid(body, op, 2)
        if op.opcode in QUESTION_OPS:
            if op.length < 13:
                raise BuildError(f'truncated question header at {op.offset:#x}')
            qid = _word(body, op, 6)
            if qid in result:
                raise BuildError(f'duplicate question id {qid:#x} at {op.offset:#x}')
            target = external = None
            if op.opcode == LINK:
                # REF5 ends at the question header. REF/2/3/4 successively add
                # a form ID, question ID, form-set GUID and device-path string ID.
                if op.length not in (13, 15, 17, 33, 35):
                    raise BuildError(f'invalid REF length {op.length} at {op.offset:#x}')
                if op.length >= 15:
                    target = _word(body, op, 13)
                if op.length >= 33:
                    guid = _guid(body, op, 17)
                    if guid.int and guid != form_set:
                        external = guid
            result[qid] = Question(op.offset, op.opcode, qid, _word(body, op, 8),
                                   _word(body, op, 10), body[op.offset + 12], target, external)
    return result


def _guid(body, op, field):
    if field + 16 > op.length:
        raise BuildError(f'truncated GUID at +{field:#x} of opcode {op.offset:#x}')
    start = op.offset + field
    return UUID(bytes_le=bytes(body[start:start + 16]))


def _tested_stores(body, expression, by_id, store_names):
    """Resolve forward question references against the complete form set."""
    store_ids = set()
    question_ids = set()
    unresolved = False
    for op in expression:
        if op.opcode in (0x12, 0x13, 0x14, 0x40):
            question_ids.add(_word(body, op, 2))
            if op.opcode == 0x13:
                question_ids.add(_word(body, op, 4))
        elif op.opcode == 0x2b:
            store_ids.add(_word(body, op, 2))
        elif op.opcode in (0x41, 0x51, 0x2c):
            unresolved = True
    for qid in question_ids:
        if qid in by_id:
            store_ids.add(by_id[qid].store_id)
        else:
            unresolved = True
    names = frozenset(store_names[sid] for sid in store_ids if sid in store_names)
    return names, unresolved or not store_ids.issubset(store_names)


def conditions(body, ops) -> tuple[Condition, ...]:
    """Read scoped statement ranges and resolve their expressions independently."""
    by_id = questions(body, ops)
    by_offset = {q.offset: q for q in by_id.values()}
    store_names = stores(body, ops)

    # walk has validated nesting. Index each opener's END so a condition's
    # expression, its guarded statements and its enclosing form have exact bounds.
    ends = {}
    openers = []
    for index, op in enumerate(ops):
        if op.scope:
            openers.append(index)
        elif op.opcode == END:
            ends[openers.pop()] = index

    forms = []
    owners = []
    result = []
    for index, op in enumerate(ops):
        if forms and forms[-1][0] == index:
            forms.pop()
        if owners and owners[-1][0] == index:
            owners.pop()
        if op.scope and op.offset in by_offset and op.opcode != LINK:
            owners.append((ends[index], by_offset[op.offset]))
        if op.opcode == 0x01:
            if not op.scope:
                raise BuildError(f'form without scope at {op.offset:#x}')
            forms.append((ends[index], _word(body, op, 2)))
        if op.opcode not in _CONDITIONAL:
            continue
        first = index + 1
        if not op.scope or first >= ends[index]:
            raise BuildError(f'conditional without scoped expression or body at {op.offset:#x}')
        expr = ops[first]
        after = ends[first] + 1 if expr.scope else first + 1
        span = ops[after - 1].offset - expr.offset if expr.scope else expr.length
        expression = ops[first:after]
        constant = all(part.opcode in _CONSTANT_OPS for part in expression)
        tested, unresolved = _tested_stores(body, expression, by_id, store_names)

        guarded = []
        links = []
        owner = owners[-1][1] if owners else None
        store_ids = {owner.store_id} if owner else set()
        interactive = [owner.question_id] if owner and owner.flags & 0x04 else []
        options = 0
        for stmt in ops[after:ends[index]]:
            if stmt.opcode == 0x09:
                options += 1
            elif stmt.offset in by_offset:
                q = by_offset[stmt.offset]
                if q.flags & 0x04:
                    interactive.append(q.question_id)
                if q.opcode == LINK:
                    links.append(q)
                else:
                    guarded.append(q.question_id)
                    store_ids.add(q.store_id)
        result.append(Condition(op.offset, _CONDITIONAL[op.opcode], forms[-1][1] if forms else None,
                                expr.offset, span, expr.scope, constant, tested, unresolved, frozenset(store_ids),
                                frozenset(store_names.get(sid) for sid in store_ids),
                                tuple(guarded), tuple(links), options,
                                owner.question_id if owner else None, tuple(interactive)))
    return tuple(result)
