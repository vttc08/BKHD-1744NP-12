"""bridge.py - keeps the serial port to the BIOS open and remembers what is on the screen.

The BIOS only sends what changes, so something has to listen all the time. This program does, and answers
aptio.py on 127.0.0.1. Start it with "aptio.py bridge PORT", before the machine enters Setup.
"""
import json, re, socketserver, threading, time

import pyte

# Glyphs that code page 437 puts on control codes: arrows, scroll bar, submenu marker.
SYMBOLS = {0x10: "►", 0x11: "◄", 0x18: "↑", 0x19: "↓", 0x1A: "→", 0x1E: "▲", 0x1F: "▼"}
KEYS = {
    "up": "\x1b[A", "down": "\x1b[B", "right": "\x1b[C", "left": "\x1b[D", "enter": "\r", "esc": "\x1b", "tab": "\t",
    "backspace": "\x08", "space": " ", "plus": "+", "minus": "-", "home": "\x1bh", "end": "\x1bk", "del": "\x1b-",
    "pgup": "\x1b?", "pgdn": "\x1b/", **{f"f{n}": f"\x1b{n % 10}" for n in range(1, 11)}, "f11": "\x1b!", "f12": "\x1b@",
}
CLEAR = b"\x1b[2J"


class Terminal:
    """What the BIOS has drawn. It draws 80x24 or, with "Resolution 100x31" on, 100x31."""

    def __init__(self):
        self.lock = threading.Lock()
        self.since_clear = b""
        self.received = 0
        self._new(100, 31)      # in a terminal that is too small the title would scroll away

    def _new(self, cols, rows):
        self.screen = pyte.Screen(cols, rows)
        self.stream = pyte.Stream(self.screen)

    def feed(self, data):
        with self.lock:
            self.received += len(data)
            self.since_clear += data
            cut = self.since_clear.rfind(CLEAR)
            self.since_clear = self.since_clear[max(cut, 0):][-1_000_000:]
            self._draw(data)

    def _draw(self, data):
        self.stream.feed(data.replace(b"\0", b"").decode("cp437").translate(SYMBOLS))

    def _fit(self):
        """The title is centred, so its place tells how wide the BIOS draws."""
        top = self.screen.display[0]
        if "Aptio Setup" not in top:
            return
        middle = (len(top) - len(top.lstrip()) + len(top.rstrip())) / 2
        size = (100, 31) if middle > 45 else (80, 24)
        if size != (self.screen.columns, self.screen.lines):
            self._new(*size)
            self._draw(self.since_clear)

    def cells(self):
        with self.lock:
            self._fit()
            s = self.screen
            rows = [[s.buffer[y][x] for x in range(s.columns)] for y in range(s.lines)]

        def ink(c):
            if c.data == " ":
                return ""
            return ("white" if c.bold or c.fg == "default" else "gray") if c.fg in ("white", "default") else c.fg

        paper = {"white": "gray", "default": "black"}
        return {"chars": ["".join(c.data or " " for c in r) for r in rows], "fg": [[ink(c) for c in r] for r in rows],
                "bg": [[paper.get(c.bg, c.bg) for c in r] for r in rows], "received": self.received}


class Ftdi:
    """An FTDI adapter on Windows through ftd2xx.dll. Through the normal COM port one adapter lost and repeated
    blocks of data whenever the BIOS redrew a whole page."""

    def __init__(self, port, baud):
        import ctypes
        self.c, self.d, self.h = ctypes, ctypes.WinDLL("ftd2xx.dll"), None
        count = ctypes.c_ulong()
        self._ok(self.d.FT_CreateDeviceInfoList(ctypes.byref(count)))
        for i in range(count.value):
            h, com = ctypes.c_void_p(), ctypes.c_long(-1)
            if self.d.FT_Open(i, ctypes.byref(h)):
                continue
            self.d.FT_GetComPortNumber(h, ctypes.byref(com))
            if f"COM{com.value}" == port.upper():
                self.h = h
                break
            self.d.FT_Close(h)
        if self.h is None:
            raise OSError(f"no free FTDI adapter is {port}")
        for rc in (self.d.FT_SetBaudRate(self.h, baud), self.d.FT_SetDataCharacteristics(self.h, 8, 0, 0),
                   self.d.FT_SetFlowControl(self.h, 0, 0, 0), self.d.FT_SetLatencyTimer(self.h, 2),
                   self.d.FT_SetTimeouts(self.h, 50, 1000), self.d.FT_SetDtr(self.h), self.d.FT_SetRts(self.h)):
            self._ok(rc)
        self.buffer = ctypes.create_string_buffer(65536)

    def _ok(self, rc):
        if rc:
            raise OSError(f"FTDI error {rc}")

    def read(self, size):
        waiting, got = self.c.c_ulong(), self.c.c_ulong()
        self._ok(self.d.FT_GetQueueStatus(self.h, self.c.byref(waiting)))
        if not waiting.value:
            time.sleep(0.005)
            return b""
        self._ok(self.d.FT_Read(self.h, self.buffer, min(waiting.value, size), self.c.byref(got)))
        return self.buffer.raw[:got.value]

    def write(self, data):
        self._ok(self.d.FT_Write(self.h, data, len(data), self.c.byref(self.c.c_ulong())))


def open_port(port, baud):
    if re.fullmatch(r"COM\d+", port, re.I):
        try:
            return Ftdi(port, baud), "ftdi"
        except (OSError, AttributeError):
            pass
    import serial
    return serial.serial_for_url(port, baudrate=baud, timeout=0.05), "serial"


def serve(port, baud, listen, record=None, ready=lambda: None):
    line, kind = open_port(port, baud)
    term, log, state, writing = Terminal(), open(record, "ab") if record else None, {"error": None}, threading.Lock()

    def reader():
        while True:
            try:
                data = line.read(4096)
                state["error"] = None
            except Exception as e:                      # adapter unplugged: keep the screen, say so
                state["error"] = str(e)
                time.sleep(1)
                continue
            if data:
                if log:
                    log.write(data)
                    log.flush()
                term.feed(data)

    def answer(q):
        if q["do"] == "status":
            return {"port": port, "baud": baud, "through": kind, "received": term.received, "error": state["error"]}
        if q["do"] == "cells":
            return term.cells()
        if q["do"] == "key":
            text = [KEYS[q["name"]]] * q.get("times", 1)
        elif q["do"] == "type":
            text = list(q["text"])
        elif q["do"] == "stop":
            threading.Thread(target=server.shutdown).start()
            return {"ok": True}
        else:
            return {"error": "unknown request"}
        with writing:
            for t in text:
                line.write(t.encode("cp437"))
                time.sleep(0.3 if q["do"] == "key" else 0.07)      # the BIOS polls slowly and has a small buffer
        return {"ok": True}

    class Handler(socketserver.StreamRequestHandler):
        def handle(self):
            for raw in self.rfile:
                try:
                    reply = answer(json.loads(raw))
                except Exception as e:
                    reply = {"error": f"{type(e).__name__}: {e}"}
                self.wfile.write((json.dumps(reply) + "\n").encode())

    class Server(socketserver.ThreadingTCPServer):
        daemon_threads = True

    server = Server(("127.0.0.1", listen), Handler)
    threading.Thread(target=reader, daemon=True).start()
    ready()
    with server:
        server.serve_forever()
