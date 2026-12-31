#!/usr/bin/env python3
"""aptio.py - read and drive the AMI Aptio BIOS Setup of a machine over its serial port.

  aptio.py bridge PORT [--baud 115200] [--record FILE]   keep the port open, run it in the background
                                        PORT is COM5, /dev/ttyUSB0, or socket://HOST:PORT for a serial server
  aptio.py status                       is the bridge there, does data arrive
  aptio.py wait [SECONDS]               wait until Setup is on the screen
  aptio.py read [--all] [--json]        the page as text, --all scrolls through a long page
  aptio.py find TEXT ... [--tab NAME]   search the menus for settings, takes minutes, changes nothing
  aptio.py options LABEL                the choices of an option
  aptio.py screen                       the raw characters, for everything that is not Setup
  aptio.py open TAB [MENU ...]          go to the top, choose the tab, enter the menus one after another
  aptio.py enter LABEL                  open a submenu of this page
  aptio.py goto LABEL                   move the highlight
  aptio.py set LABEL VALUE              choose VALUE from the list of an option ("." = the highlighted item)
  aptio.py back                         one level up
  aptio.py key NAME [TIMES]             up down left right enter esc tab plus minus f1..f12 pgup pgdn home end
  aptio.py type TEXT
  aptio.py stop                         end the bridge
                                        add --listen NUMBER to every command to run a second bridge (default 7790)
  aptio.py frame PICTURE [--json]       read a 1920x1080 photo of the screen from an HDMI capture card

Every step reads the page again and stops with FAILED if it is not what was expected. Nothing here saves on its own:
Enter on anything that saves, resets or loads defaults needs --confirm.
"""
import argparse, json, os, re, socket, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from page import line, parse, render  # noqa: E402

RISKY = re.compile(r"sav|reset|default|discard|exit|erase|clear|flash|format|delete|provision|enroll|override|update|sanitize", re.I)
QUIT = "without saving"


class Failed(Exception):
    pass


def ask(do, timeout=60, **more):
    try:
        with socket.create_connection(("127.0.0.1", args.listen), timeout=timeout) as s:
            s.sendall((json.dumps({"do": do, **more}) + "\n").encode())
            reply = json.loads(s.makefile(encoding="utf-8").readline())
    except (OSError, ValueError):
        raise Failed("the bridge does not answer. Start it with: aptio.py bridge PORT")
    if reply.get("error"):
        raise Failed(f"bridge: {reply['error']}")
    return reply


def settled(quiet=0.45, limit=8):
    """The screen once the BIOS has stopped sending. A full page takes about 0.7 s at 115200."""
    end, count, since = time.time() + limit, -1, time.time()
    while time.time() < end:
        now = ask("status")["received"]
        if now != count:
            count, since = now, time.time()
        elif time.time() - since >= quiet:
            return ask("cells")
        time.sleep(0.1)
    raise Failed("the screen does not stop changing")


def read():
    page = parse(settled())
    if not page["setup"]:
        raise Failed("Setup is not on the screen. If it should be, press a key that redraws the page (aptio.py key esc) and read again")
    return page


def press(name, times=1):
    if name == "esc":       # ESC also starts every arrow key, so the BIOS waits a moment before it takes it as Esc
        for _ in range(times):
            ask("key", name="esc")
            time.sleep(1.5)
    elif times:
        ask("key", name=name, times=times, timeout=60 + times)
    time.sleep(0.15)


def plain(text):
    return re.sub(r"\s+", "", (text or "").strip().strip("[]")).lower()


def at(page):
    return next((i for i in page["items"] if i["selected"]), None)


def quit_question(page):
    return bool(page["popup"]) and any(QUIT in e["text"].lower() for e in page["popup"]["entries"] + [{"text": page["popup"]["title"]}])


def entries(page):
    """The rows, to compare two pages. A running clock is not a change."""
    return [(i["label"], re.sub(r"\d+:\d\d:\d\d", "clock", i["value"] or "")) for i in page["items"]]


def overlap(old, new):
    """How many rows at the end of the old part are the start of the new one"""
    return next((n for n in range(min(len(old), len(new)), 0, -1) if old[-n:] == new[:n]), 0)


def state(page):
    return page["tab"], entries(page), place(page), page["popup"] and (page["popup"]["title"], [e["selected"] for e in page["popup"]["entries"]])


def place(page):
    """(which of the items is highlighted, how many there are), None if none is"""
    live = [i["selected"] for i in page["items"] if i["selectable"]]
    return (live.index(True), len(live)) if True in live else None


def move(page, name, times=1):
    """Press a key that must change something, and again if it got lost. Never for an Enter that can save."""
    for _ in range(4):
        press(name, times)
        new = read()
        if state(new) != state(page):
            return new
    raise Failed(f"the key '{name}' does nothing. Is the machine still in Setup, and the cable all right?")


def parts(page):
    """A long page part by part, from where the highlight is, until everything was seen once.
    Gives (page, True when this part starts at the top again)"""
    yield page, False
    known, wrapped = set(entries(page)), False
    for _ in range(80):
        if not page["long"]:
            return
        if not place(page):
            raise Failed("no highlighted item on this page")
        while place(page)[0] < place(page)[1] - 1:              # to the last visible item
            page = move(page, "down", place(page)[1] - 1 - place(page)[0])
        before = entries(page)
        page = move(page, "down", max(place(page)[1] - 2, 1))   # then on, with two rows kept in view
        if overlap(before, entries(page)) and not set(entries(page)) <= known:
            known |= set(entries(page))
            yield page, False
            continue
        if wrapped:
            return
        wrapped, first = True, entries(page)
        while entries(page) == first:                           # went past the end and is at the top again: look at the end from there
            page = move(page, "up", place(page)[0] + 1)
        known |= set(entries(page))
        yield page, False
        page = move(page, "down")
        if set(entries(page)) <= known:
            return
        known |= set(entries(page))
        yield page, True
    raise Failed("this page does not end")


def goto(label):
    page = None
    for page, _ in parts(read()):
        if page["popup"]:
            raise Failed("a popup is open")
        if any(plain(i["label"]) == plain(label) for i in page["items"]):
            break
    else:
        raise Failed(f"'{label}' is not on this page")
    for _ in range(8):
        live = [i for i in page["items"] if i["selectable"]]
        now = next((n for n, i in enumerate(live) if i["selected"]), None)
        found = [n for n, i in enumerate(live) if plain(i["label"]) == plain(label)]
        if now is None:
            raise Failed("no highlighted item on this page")
        if len(found) > 1:
            raise Failed(f"'{label}' is on this page {len(found)} times. Use 'key down N', check with 'read', then 'set . VALUE'")
        if not found:
            grey = next((i for i in page["items"] if plain(i["label"]) == plain(label)), None)
            raise Failed(f"'{label}' is read-only here ({grey['value']})" if grey else f"lost sight of '{label}', read again")
        if found == [now]:
            return page
        press("down" if found[0] > now else "up", abs(found[0] - now))
        page = read()
    raise Failed(f"could not reach '{label}', the highlight is on '{(at(page) or {}).get('label')}'")


def whole():
    """All items of a page that may be longer than the screen"""
    if read()["popup"]:
        raise Failed("a popup is open")
    runs, last = [[]], []
    for page, again in parts(read()):
        if again:
            runs, last = runs + [[]], []
        runs[-1] += page["items"][overlap(last, entries(page)):]
        last = entries(page)
    items = runs[-1]
    if len(runs) > 1:                                       # started in the middle, so the top came last
        top, rest = entries({"items": runs[1]}), entries({"items": runs[0]})
        if not any(top[n:n + len(rest)] == rest for n in range(len(top))):
            items = runs[1] + runs[0][overlap(top, rest):]
    return {**page, "items": [{**i, "selected": False} for i in items], "long": False}


def find(texts, only):
    hits, seen, missed = 0, 0, 0

    def look(path):
        nonlocal hits, seen, missed
        items = whole()["items"]
        seen += 1
        for i in items:
            if any(plain(t) in plain(i["label"]) for t in texts):
                hits += 1
                print(" > ".join(path + [i["label"]]) + (f" = {i['value']}" if i["value"] is not None else ""), flush=True)
        for label in dict.fromkeys(i["label"] for i in items if i["kind"] == "submenu"):
            inside = path + [label]
            try:
                if len(path) > 6 or RISKY.search(label):
                    raise Failed("left out")
                enter(label)
                look(inside)
                back()
            except Failed as e:
                missed += 1
                print(f"   NOT SEARCHED {' > '.join(inside)}: {e}", flush=True)
                open_path(path[0], path[1:])
    for t in [t["name"] for t in top()["tabs"]]:
        if not only or plain(t) == plain(only):
            open_path(t, [])
            look([t])
    if not seen:
        raise Failed(f"no tab '{only}'")
    print(f"{hits} found on {seen} pages" + (f", {missed} pages NOT searched" if missed else ""))


def options(label):
    page = goto(label)
    if at(page)["kind"] != "option":
        raise Failed(f"'{label}' is not an option with a list")
    page = move(page, "enter")
    popup = page["popup"]
    if not popup:
        raise Failed(f"the list of '{label}' did not open")
    while page["popup"]:
        page = move(page, "esc")
    print(f"{label}: " + " / ".join(f">>{e['text']}<<" if e["selected"] else e["text"] for e in popup["entries"]))


def guard(page, confirm):
    popup = page["popup"]
    what = " ".join([popup["title"]] + [e["text"] for e in popup["entries"]]) if popup else (at(page) or {}).get("label", "")
    if RISKY.search(what) and not confirm:
        raise Failed(f"Enter would answer '{what}'. If the owner agreed to exactly this, add --confirm")


def enter(label, confirm=False):
    before = goto(label)
    guard(before, confirm)
    if not RISKY.search(at(before)["label"]):
        return move(before, "enter")
    press("enter")                  # only once, the next Enter may answer a question
    page = read()
    if state(page) == state(before):
        raise Failed(f"Enter on '{label}' did not open anything")
    return page


def back():
    page = move(read(), "esc")
    if not quit_question(page):
        return page, False
    while page["popup"]:            # already at the top: a second Esc keeps the changes and closes the question
        page = move(page, "esc")
    return page, True


def top():
    for _ in range(10):
        page, done = back()
        if done:
            return page
    raise Failed("did not reach the top level")


def open_path(tab, menus):
    page = top()
    for _ in range(len(page["tabs"]) + 1):
        if plain(page["tab"]) == plain(tab):
            break
        page = move(page, "right")
    else:
        raise Failed(f"no tab '{tab}', there are: {', '.join(t['name'] for t in page['tabs'])}")
    for m in menus:
        page = enter(m)
    return page


def choose(label, want):
    page = read() if label == "." else goto(label)
    item = at(page)
    if not item or item["kind"] != "option":
        raise Failed(f"'{label}' is not an option with a list. For a number use 'type' and 'key enter', and read it back")
    name, old = item["label"], item["value"]
    if plain(old) == plain(want):
        return page, f"{name} is already {old}"
    row = item["row"]
    try:
        page, way, seen = move(page, "enter"), "down", []
        if not page["popup"] or plain(page["popup"]["title"]) not in plain(name) and plain(name) not in plain(page["popup"]["title"]):
            raise Failed(f"the list of '{name}' did not open")
        for _ in range(120):
            entries = page["popup"]["entries"] if page["popup"] else []
            now = next((n for n, e in enumerate(entries) if e["selected"]), None)
            if now is None:
                raise Failed("cannot see which entry of the list is highlighted")
            if plain(entries[now]["text"]) == plain(want):
                break
            seen.append(entries[now]["text"])
            goal = [n for n, e in enumerate(entries) if plain(e["text"]) == plain(want)]
            if goal:
                press("down" if goal[0] > now else "up", abs(goal[0] - now))
            else:
                if len(seen) > 1 and seen[-1] == seen[-2]:
                    if way == "up":
                        raise Failed("")
                    way = "up"
                elif seen.count(seen[-1]) > 2:
                    raise Failed("")
                press(way)
            page = read()
        else:
            raise Failed("")
    except Failed as e:
        if (page or {}).get("popup"):
            press("esc")
        raise Failed(str(e) or f"'{want}' is not in the list of '{name}': {', '.join(dict.fromkeys(seen))}")
    title = page["popup"]["title"]
    for _ in range(3):
        press("enter")
        page = read()
        if not page["popup"] or page["popup"]["title"] != title:
            break
        if not any(e["selected"] and plain(e["text"]) == plain(want) for e in page["popup"]["entries"]):
            break                       # an Enter got lost, but the highlight is no longer where it was
    if page["popup"]:
        if page["popup"]["title"] == title:
            press("esc")
            raise Failed(f"the list did not close, nothing was chosen for '{name}'")
        raise Failed("a question opened after the choice, read it")
    item = at(page)
    if not item or item["label"] != name or item["row"] != row or plain(item["value"]) != plain(want):
        raise Failed(f"expected {name} = {want}, but the highlighted item is {item and item['label']} = {item and item['value']}")
    return page, f"{name}: {old} -> {item['value']} (not saved)"


def show(page, note=None, brief=False):
    if args.json:
        print(json.dumps(page, ensure_ascii=False, indent=1))
    elif brief and at(page) and not page["problems"]:
        print(line(at(page)) + (f"\nhelp: {page['help']}" if page["help"] else ""))
    else:
        print(render(page))
    if note:
        print("OK " + note)


def main():
    a, c = args.words, args.command
    need = {"goto": 1, "enter": 1, "set": 2, "open": 1, "find": 1, "options": 1, "key": 1, "type": 1, "bridge": 1, "frame": 1}.get(c, 0)
    if len(a) < need:
        raise Failed(f"'{c}' needs more words, see aptio.py --help")
    if c == "bridge":
        from bridge import serve
        serve(a[0], args.baud, args.listen, args.record, lambda: print(f"listening to {a[0]}", flush=True))
    elif c == "frame":
        from frame import grid
        show(parse(grid(a[0])))
    elif c == "status":
        s = ask("status")
        print(json.dumps(s))
        if not s["received"]:
            print("Nothing received yet. Is console redirection on in the BIOS, and is it the right port?")
    elif c == "wait":
        end = time.time() + float(a[0] if a else 180)
        while "Aptio Setup" not in ask("cells")["chars"][0]:
            if time.time() > end:
                raise Failed("Setup did not appear")
            time.sleep(0.5)
        show(read())
    elif c == "read":
        show(whole() if args.all else read())
    elif c == "find":
        find(a, args.tab)
    elif c == "options":
        options(a[0])
    elif c == "screen":
        print("\n".join(r.rstrip() for r in ask("cells")["chars"]))
    elif c == "open":
        show(open_path(a[0], a[1:]))
    elif c == "enter":
        show(enter(a[0], args.confirm))
    elif c == "goto":
        show(goto(a[0]), brief=True)
    elif c == "set":
        show(*choose(a[0], a[1]), brief=True)
    elif c == "back":
        show(back()[0])
    elif c == "key":
        if a[0].lower() == "enter":
            page = parse(settled())
            if page["setup"]:
                guard(page, args.confirm)
        press(a[0].lower(), int(a[1]) if len(a) > 1 else 1)
        page = parse(settled())
        show(page) if page["setup"] else print("OK, Setup is no longer on the screen")
    elif c == "type":
        if not a[0].isprintable():
            raise Failed("'type' only takes normal characters. For Enter use 'key enter'")
        ask("type", text=a[0])
        show(read())
    elif c == "stop":
        ask("stop")
    else:
        raise Failed(f"unknown command '{c}', see aptio.py --help")


if __name__ == "__main__":
    for out in (sys.stdout, sys.stderr):
        out.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command")
    p.add_argument("words", nargs="*")
    p.add_argument("--json", action="store_true")
    p.add_argument("--all", action="store_true")
    p.add_argument("--tab")
    p.add_argument("--confirm", action="store_true")
    p.add_argument("--baud", type=int, default=115200)
    p.add_argument("--record", help="also write everything the machine sends to this file")
    p.add_argument("--listen", type=int, default=7790, help="local port between the bridge and the other commands")
    args = p.parse_args()
    try:
        main()
    except Failed as e:
        print(f"FAILED: {e}", file=sys.stderr)
        sys.exit(2)
