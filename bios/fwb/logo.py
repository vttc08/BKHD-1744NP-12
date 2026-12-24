"""Validate the JPEG frame used by the R004 logo file."""
from .errors import BuildError


def _scan_end(body, pos):
    has_data = False
    while pos < len(body):
        marker = body.find(b'\xff', pos)
        if marker < 0:
            break
        has_data |= marker > pos
        pos = marker + 1
        while pos < len(body) and body[pos] == 0xff:
            pos += 1
        if pos == len(body):
            break
        code = body[pos]
        if code == 0:  # A stuffed FF is one data byte.
            has_data = True
        elif not 0xd0 <= code <= 0xd7:  # Restart markers carry no data.
            if not has_data:
                raise BuildError('JPEG scan has no entropy-coded data')
            return marker
        pos += 1
    raise BuildError('unterminated JPEG scan')


def check_logo_jpeg(body: bytes) -> None:
    if not body.startswith(b'\xff\xd8') or not body.endswith(b'\xff\xd9'):
        raise BuildError('logo must be a JPEG with SOI and EOI markers')
    pos = 2
    components = set()
    saw_scan = False
    while pos < len(body) and body[pos] == 0xff:
        while pos < len(body) and body[pos] == 0xff:
            pos += 1
        marker = body[pos]
        if marker == 0xd9 and pos == len(body) - 1 and saw_scan:
            return
        if pos + 3 > len(body) or marker in (0xd8, 0xd9, 0x00) or 0xd0 <= marker <= 0xd7:
            break
        size = int.from_bytes(body[pos + 1:pos + 3], 'big')
        end = pos + 1 + size
        if size < 2 or end > len(body) - 2:
            break
        if 0xc0 <= marker <= 0xcf and marker not in (0xc4, 0xc8, 0xcc):
            if components or marker != 0xc0 or size != 17 or body[pos + 3:pos + 9] != bytes.fromhex('08017402ac03'):
                raise BuildError('logo frame must be 8-bit baseline JPEG, 684 x 372, three components')
            components = set(body[pos + 9:end:3])
            if len(components) != 3:
                raise BuildError('duplicate JPEG frame components')
        elif marker == 0xda:
            header = body[pos + 3:end]
            if not header or not 1 <= header[0] <= 3 or size != 6 + 2 * header[0]:
                raise BuildError('invalid JPEG scan header length or component count')
            selectors = set(header[1:-3:2])
            if (len(selectors) != header[0] or not selectors <= components
                    or any(t not in (0, 1, 0x10, 0x11) for t in header[2:-3:2])
                    or header[-3:] != b'\x00\x3f\x00'):
                raise BuildError('invalid baseline JPEG scan selectors or parameters')
            pos = _scan_end(body, end)
            saw_scan = True
            continue
        pos = end
    raise BuildError('missing or malformed JPEG frame or scan')
