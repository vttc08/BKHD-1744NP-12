"""fake_setup.py - a small imitation of Aptio Setup on a TCP port, drawn with the same colours and escape codes that
a real BKHD 1744NP-12 sends. It only sends what changed, in small pieces, and it can drop keys."""
import socketserver, threading, time

GRAY, BLUE, BLACK, WHITE = "47", "44", "40", "0"
COLOURS = {("blue", "gray"): "0;34;47", ("black", "gray"): "0;30;47", ("white", "gray"): "1;37;47", ("white", "blue"): "1;37;44", ("white", "black"): "1;37;40",
           ("gray", "blue"): "0;37;44"}


def menu(title, *items):
    return {"title": title, "items": list(items)}


def option(label, value, *choices, locked=False):
    return {"label": label, "value": value, "choices": choices, "locked": locked}


def tree():
    ports = [option("Hot Plug", "Disabled", "Disabled", "Enabled"), option("ASPM", "Auto", "Disabled", "L0s", "L1", "L0sL1", "Auto")]
    long = [option(f"Setting {n}", "Disabled", "Disabled", "Enabled") for n in range(40)] + [option("C6DRAM", "Enabled", "Disabled", "Enabled")]
    twins = [option("TDC Current Limit", "Disabled", "Disabled", "Enabled"), option("Other", "A", "A", "B"), option("TDC Current Limit", "Disabled", "Disabled", "Enabled")]
    many = [option("Package C State Limit", "C0/C1", *["C0/C1", "C2", "C3", "C6", "C7", "C7S", "C8", "C9", "C10", "Cpu Default", "Auto"])]
    return {"Main": menu("Main", option("BIOS Version", "TEST01", locked=True), option("Access Level", "User", "User", "Administrator")),
            "Advanced": menu("Advanced", {"label": "CPU Configuration", "menu": menu("CPU Configuration", *long)},
                             {"label": "PCI Express", "menu": menu("PCI Express", *ports, option("PTM", "Enabled", "Disabled", "Enabled", locked=True), *many)},
                             {"label": "Twins", "menu": menu("Twins", *twins)}),
            "Save & Exit": menu("Save & Exit", {"label": "Save Changes and Reset", "ask": ("Save & reset", "Save configuration and reset?", "save")},
                                {"label": "Discard Changes and Reset", "ask": ("Exit Without Saving", "Quit without saving?", "quit")})}


class Setup:
    def __init__(self, cols, rows):
        self.cols, self.rows, self.tabs, self.tab, self.path = cols, rows, tree(), 0, []
        self.pos, self.first, self.popup, self.old, self.saved, self.quit = [0], 0, None, {}, None, False

    def page(self):
        p = self.tabs[list(self.tabs)[self.tab]]
        for m in self.path:
            p = m
        return p

    def live(self):
        return [n for n, i in enumerate(self.page()["items"]) if not i.get("locked")]

    def key(self, k):
        if self.popup:
            p = self.popup
            if k in ("up", "down", "left", "right"):
                p["at"] = (p["at"] + (1 if k in ("down", "right") else -1)) % len(p["choices"])
            elif k == "esc":
                self.popup = None
            elif k == "enter":
                self.popup = None
                if p["item"]:
                    p["item"]["value"] = p["choices"][p["at"]]
                elif p["at"] == 0:
                    self.quit, self.saved = True, p["does"] == "save"
            return
        live, item = self.live(), self.page()["items"][self.live()[self.pos[-1]]]
        if k in ("up", "down"):
            self.pos[-1] = (self.pos[-1] + (1 if k == "down" else -1)) % len(live)
        elif k in ("left", "right") and not self.path:
            self.tab, self.pos = (self.tab + (1 if k == "right" else -1)) % len(self.tabs), [0]
        elif k == "enter":
            if "menu" in item:
                self.path.append(item["menu"]); self.pos.append(0)
            elif "ask" in item:
                self.question(*item["ask"])
            elif item["choices"]:
                self.popup = {"title": item["label"], "text": None, "choices": item["choices"], "at": item["choices"].index(item["value"]), "item": item}
        elif k == "esc":
            if self.path:
                self.path.pop(); self.pos.pop()
            else:
                self.question("Exit Without Saving", "Quit without saving?", "quit")
        elif k == "f10":
            self.question("Save & Exit Setup", "Save configuration and exit?", "save")

    def question(self, title, text, does):
        self.popup = {"title": title, "text": text, "choices": ("Yes", "No"), "at": 0, "item": None, "does": does}

    def draw(self):
        C, R = self.cols, self.rows
        split = C * 2 // 3 - 1
        g = {(r, c): (" ", "blue", "gray") for r in range(R) for c in range(C)}

        def put(r, c, text, fg, bg="gray"):
            for n, ch in enumerate(text):
                g[r, c + n] = (ch, fg, bg)
        for r in (0, 1, R - 1):
            put(r, 0, " " * C, "white" if r == 0 else "gray", "blue")
        title, foot = "Aptio Setup - AMI", "Version 2.22.1288 Copyright (C) 2023 AMI"
        put(0, (C - len(title)) // 2, title, "white", "blue"); put(R - 1, (C - len(foot)) // 2, foot, "white", "blue")
        c = 4
        for n, t in enumerate(self.tabs):
            put(1, c, f" {t} ", "blue" if n == self.tab else "gray", "gray" if n == self.tab else "blue"); c += len(t) + 4
        put(2, 0, "┌" + "─" * (split - 1) + "┬" + "─" * (C - split - 2) + "┐", "blue")
        put(R - 2, 0, "└" + "─" * (split - 1) + "┴" + "─" * (C - split - 2) + "┘", "blue")
        for r in range(3, R - 2):
            for x in (0, split, C - 1):
                put(r, x, "│", "blue")
        put(R // 2, split + 1, "─" * (C - split - 2), "blue"); put(R // 2 + 1, split + 1, "↑↓: Select Item", "blue")
        put(3, split + 1, "Help text", "blue")
        items, live = self.page()["items"], self.live()
        room, now = R - 6, live[self.pos[-1]]
        self.first = max(min(self.first, now), now - room + 1, 0) if len(items) > room else 0
        if len(items) > room:           # like the real one, the bar does not say when the end is reached
            put(R - 4, split - 1, "░", "blue"); put(R - 3, split - 1, "▼", "blue")
        for n, i in enumerate(items[self.first:self.first + room]):
            r, colour = 3 + n, "white" if n + self.first == now else "black" if i.get("locked") else "blue"
            if "menu" in i:
                put(r, 1, "►", colour)
            put(r, 3, i["label"], colour)
            if "value" in i:
                put(r, 3 + int(split * 0.55), i["value"] if i.get("locked") else f"[{i['value']}]", colour)
        if self.popup:
            p = self.popup
            if p["text"]:
                lines = [p["text"], None, "  " + "      ".join(p["choices"])]
            else:
                lines = list(p["choices"])
            w = max(len(x or "") for x in lines + [p["title"] + "      "]) + 3
            top, left = R // 2 - len(lines) // 2 - 1, C // 2 - w // 2
            put(top, left, "┌" + f" {p['title']} ".center(w, "─") + "┐" if not p["text"] else "┌ " + p["title"] + " " + "─" * (w - len(p["title"]) - 2) + "┐", "white", "blue")
            for n, x in enumerate(lines):
                put(top + 1 + n, left, "├" + "─" * w + "┤" if x is None else "│ " + x.ljust(w - 1) + "│", "white", "blue")
                if not p["text"] and n == p["at"]:
                    put(top + 1 + n, left + 2, x, "white", "black")
            if p["text"]:
                put(top + 3, left + 4 + (9 if p["at"] else 0), p["choices"][p["at"]], "white", "black")
            put(top + 1 + len(lines), left, "└" + "─" * w + "┘", "white", "blue")
        out, last = "", None
        for (r, c), cell in sorted(g.items()):
            if self.old.get((r, c)) == cell:
                last = None
                continue
            if last is None or last[0] != (r, c - 1):
                out += f"\x1b[{r + 1};{c + 1}H"; last = None
            if last is None or last[1] != cell[1:]:
                out += f"\x1b[{COLOURS.get(cell[1:], '0;37;44')}m"
            out += cell[0]; last = ((r, c), cell[1:])
        clear = "\x1b[2J" if not self.old else ""
        self.old = g
        return (clear + out).translate({ord("►"): "\x10", ord("↑"): "\x18", ord("↓"): "\x19", ord("▼"): "\x1f"}).encode("cp437")


KEYS = {b"\x1b[A": "up", b"\x1b[B": "down", b"\x1b[C": "right", b"\x1b[D": "left", b"\r": "enter", b"\x1b0": "f10"}


def start(cols=80, rows=24, drop=0):
    """Returns (port, setup). drop=5 loses every fifth key."""
    setup = Setup(cols, rows)

    class Handler(socketserver.BaseRequestHandler):
        def handle(self):
            def send():
                data = setup.draw()
                for n in range(0, len(data), 200):
                    self.request.sendall(data[n:n + 200]); time.sleep(0.004)
            setup.old = {}
            time.sleep(0.5)             # pyserial throws away what arrives while it connects
            send()
            buffer, heard, count = b"", 0, 0
            self.request.settimeout(0.05)
            while not setup.quit:
                try:
                    got = self.request.recv(100)
                    if not got:
                        return
                    buffer += got; heard = time.time()
                except TimeoutError:
                    pass
                except ConnectionError:
                    return
                while buffer:
                    name = next((k for k in KEYS if buffer.startswith(k)), None)
                    if name:
                        key, buffer = KEYS[name], buffer[len(name):]
                    elif buffer[:1] == b"\x1b" and time.time() - heard < 1:
                        break                                   # Esc, or the start of an arrow key?
                    else:
                        key, buffer = "esc" if buffer[:1] == b"\x1b" else "", buffer[1:]
                    count += 1
                    if key and not (drop and count % drop == 0):
                        setup.key(key); send()
            self.request.sendall(b"\x1b[0m\x1b[2J\x1b[1;1HBooting\r\n"); time.sleep(5)

    class Server(socketserver.ThreadingTCPServer):
        daemon_threads = True
    server = Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_address[1], setup
