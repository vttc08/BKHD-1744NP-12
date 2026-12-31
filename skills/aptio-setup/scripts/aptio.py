#!/usr/bin/env python3
"""aptio.py - read and drive the AMI Aptio BIOS Setup of a machine over its serial port.

  aptio.py bridge PORT [--baud 115200] [--record FILE]   keep the port open (COM5, /dev/ttyUSB0), run it in the background
  aptio.py status                       is the bridge there, does data arrive
  aptio.py wait [SECONDS]               wait until Setup is on the screen
  aptio.py read [--json]                the page as text
  aptio.py screen                       the raw characters, for everything that is not Setup
  aptio.py open TAB [MENU ...]          go to the top, choose the tab, enter the menus one after another
  aptio.py enter LABEL                  open a submenu of this page
  aptio.py goto LABEL                   move the highlight
  aptio.py set LABEL VALUE              choose VALUE from the list of an option ("." = the highlighted item)
  aptio.py back                         one level up
  aptio.py key NAME [TIMES]             up down left right enter esc tab plus minus f1..f12 pgup pgdn home end
  aptio.py type TEXT
  aptio.py stop                         end the bridge
  aptio.py frame PICTURE [--json]       read a 1920x1080 photo of the screen from an HDMI capture card

Every step reads the page again and stops with FAILED if it is not what was expected. Nothing here saves on its own:
Enter on anything that saves, resets or loads defaults needs --confirm.
"""
import argparse, json, os, re, socket, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from page import parse, render  # noqa: E402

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


def goto(label):
    page, stuck, first = read(), 0, None
    for _ in range(150):
        if page["popup"]:
            raise Failed("a popup is open")
        live = [i for i in page["items"] if i["selectable"]]
        now = next((n for n, i in enumerate(live) if i["selected"]), None)
        if now is None:
            raise Failed("no highlighted item on this page")
        found = [n for n, i in enumerate(live) if plain(i["label"]) == plain(label)]
        if len(found) > 1:
            raise Failed(f"'{label}' is on this page {len(found)} times. Use 'key down N', check with 'read', then 'set . VALUE'")
        if found == [now]:
            return page
        grey = next((i for i in page["items"] if not i["selectable"] and plain(i["label"]) == plain(label)), None)
        if grey and not found:
            raise Failed(f"'{label}' is read-only here ({grey['value']})")
        here = live[now]["label"], live[now]["row"], [i["label"] for i in live]
        if found:
            press("down" if found[0] > now else "up", abs(found[0] - now))
        else:
            if first is None:
                first = here
            elif here == first:
                raise Failed(f"'{label}' is not on this page")
            press("down")
        page = read()
        after = at(page)
        stuck = stuck + 1 if after and (after["label"], after["row"]) == here[:2] else 0
        if stuck >= 3:
            raise Failed(f"the highlight does not move from '{here[0]}'")
    raise Failed(f"could not reach '{label}'")


def guard(page, confirm):
    popup = page["popup"]
    what = " ".join([popup["title"]] + [e["text"] for e in popup["entries"]]) if popup else (at(page) or {}).get("label", "")
    if RISKY.search(what) and not confirm:
        raise Failed(f"Enter would answer '{what}'. If the owner agreed to exactly this, add --confirm")


def enter(label, confirm=False):
    before = goto(label)
    guard(before, confirm)
    press("enter")
    page = read()
    if [i["label"] for i in page["items"]] == [i["label"] for i in before["items"]] and not page["popup"]:
        raise Failed(f"Enter on '{label}' did not open anything")
    return page


def back():
    press("esc")
    page = read()
    if quit_question(page):         # already at the top: a second Esc keeps the changes and closes the question
        press("esc")
        page = read()
        if page["popup"]:
            raise Failed("the question 'Quit without saving?' did not close")
        return page, True
    return page, False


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
        press("right")
        page = read()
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
    press("enter")
    try:
        page, way, seen = read(), "down", []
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
    press("enter")
    page = read()
    if page["popup"]:
        raise Failed("a question opened after the choice, read it")
    item = at(page)
    if not item or item["label"] != name or item["row"] != row or plain(item["value"]) != plain(want):
        raise Failed(f"expected {name} = {want}, but the highlighted item is {item and item['label']} = {item and item['value']}")
    return page, f"{name}: {old} -> {item['value']} (not saved)"


def show(page, note=None):
    print(json.dumps(page, ensure_ascii=False, indent=1) if args.json else render(page))
    if note:
        print("OK " + note)


def main():
    a, c = args.words, args.command
    need = {"goto": 1, "enter": 1, "set": 2, "open": 1, "key": 1, "type": 1, "bridge": 1, "frame": 1}.get(c, 0)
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
        show(read())
    elif c == "screen":
        print("\n".join(r.rstrip() for r in ask("cells")["chars"]))
    elif c == "open":
        show(open_path(a[0], a[1:]))
    elif c == "enter":
        show(enter(a[0], args.confirm))
    elif c == "goto":
        show(goto(a[0]))
    elif c == "set":
        show(*choose(a[0], a[1]))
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
    p.add_argument("--confirm", action="store_true")
    p.add_argument("--baud", type=int, default=115200)
    p.add_argument("--record", help="also write everything the machine sends to this file")
    p.add_argument("--listen", type=int, default=7790, help=argparse.SUPPRESS)
    args = p.parse_args()
    try:
        main()
    except Failed as e:
        print(f"FAILED: {e}", file=sys.stderr)
        sys.exit(2)
