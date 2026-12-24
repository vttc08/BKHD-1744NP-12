"""EDK2 LZMA streams as stored in the R004 GUID-defined sections."""
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

HEADER_SIZE = 13
VENDOR_PROPS = bytes.fromhex('5d00000001')
_BIN = Path(__file__).resolve().parent.parent / 'native' / 'bin'


class StreamFormError(ValueError):
    pass


@dataclass(frozen=True)
class DecodeInfo:
    res: int
    status: int
    consumed: int
    produced: int


def _run(tool, *args):
    try:
        return subprocess.run([_BIN / tool, *args], check=True, capture_output=True).stdout
    except subprocess.CalledProcessError as exc:
        raise StreamFormError(f'{tool} exited {exc.returncode}: {exc.stderr.decode(errors="replace").strip()}') from exc
    except OSError as exc:
        raise StreamFormError(f'{tool}: {exc}') from exc


def _decode(stream, output):
    if len(stream) < HEADER_SIZE:
        raise StreamFormError('truncated LZMA header')
    with TemporaryDirectory(prefix='fwb-lz-') as tmp:
        src, dst = Path(tmp) / 'stream', Path(tmp) / 'plain'
        src.write_bytes(stream)
        line = _run('lzcheck', src, *([dst] if output else []))
        match = re.fullmatch(rb'res=(\d+) status=(\d+) consumed=(\d+) produced=(\d+)\n', line)
        if not match:
            raise StreamFormError(f'unexpected lzcheck output: {line!r}')
        info = DecodeInfo(*map(int, match.groups()))
        return info, dst.read_bytes() if output else None


def check(stream: bytes) -> DecodeInfo:
    return _decode(stream, False)[0]


def decompress(stream: bytes) -> bytes:
    info, plain = _decode(stream, True)
    if info.res or info.produced != int.from_bytes(stream[5:13], 'little') or len(plain) != info.produced:
        raise StreamFormError(f'incomplete LZMA decode: {info}')
    return plain


def is_vendor_form(stream: bytes) -> bool:
    if not stream.startswith(VENDOR_PROPS) or len(stream) < HEADER_SIZE:
        return False
    return check(stream) == DecodeInfo(0, 4, len(stream) - HEADER_SIZE, int.from_bytes(stream[5:13], 'little'))


def compress(data: bytes) -> bytes:
    with TemporaryDirectory(prefix='fwb-lz-') as tmp:
        src, dst = Path(tmp) / 'plain', Path(tmp) / 'stream'
        src.write_bytes(data)
        _run('LzmaCompress', '-e', '-o', dst, src)
        stream = dst.read_bytes()
    if not is_vendor_form(stream) or decompress(stream) != data:
        raise StreamFormError('compressed output failed vendor form or round trip')
    return stream
