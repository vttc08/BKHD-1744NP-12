"""page.py - turns the character grid of an AMI Aptio Setup screen into a page: tabs, items, values, popup, help.

Colours carry the state: white text = highlighted, blue = can be selected, black = only information.
A grid is a dict with "chars" (one string per row), "fg" and "bg" (colour names per cell, "" for blank).
"""
import re

LINES = "│|"
VALUE = 0.5     # values start in the right half of the left pane


def pieces(text, first=0):
    """[(column, text)] of the parts that are separated by two or more spaces"""
    return [(first + m.start(), m.group()) for m in re.finditer(r"\S+(?: \S+)*", text)]


def main_colour(colours):
    seen = [c for c in colours if c]
    return max(set(seen), key=seen.count) if seen else ""


def find_popup(chars, fg, bg):
    rows, cols = len(chars), len(chars[0])
    for top in range(3, rows - 3):
        # on a picture from a capture card a corner can look like a T
        m = re.search(r"[┌┬][^│┌┐]*?─[^│┌┐]*?─[┐┬]", chars[top][1:cols - 1])
        if not m:
            continue
        left, right = 1 + m.start(), m.end()
        for bottom in range(top + 2, rows - 1):
            if chars[bottom][left] in "└┴" and chars[bottom][right] in "┘┴":
                break
        else:
            continue
        entries = []
        for r in range(top + 1, bottom):
            inner = chars[r][left + 1:right]
            if not inner.strip(" ─├┤"):
                continue
            for c, text in pieces(inner, left + 1):
                span = range(c, c + len(text))
                text = text.strip("│[]▲▼█░ ")
                if text:
                    entries.append({"text": text, "row": r, "selected": sum(bg[r][x] == "black" for x in span) > len(span) / 2})
        return {"title": chars[top][left + 1:right].strip(" ─"), "box": (top, bottom, left, right), "entries": entries}
    return None


def parse(grid):
    chars, fg, bg = grid["chars"], grid["fg"], grid["bg"]
    rows, cols = len(chars), len(chars[0])
    body = range(3, rows - 2)
    split = max(range(int(cols * 0.4), int(cols * 0.95)), key=lambda c: sum(chars[r][c] in LINES for r in body))
    popup = find_popup(chars, fg, bg)

    def covered(r, c):
        if not popup:
            return False
        top, bottom, left, right = popup["box"]
        return top <= r <= bottom + 1 and left <= c <= right + 2         # with its shadow

    tabs = [{"name": t.strip(), "active": main_colour(bg[1][c:c + len(t)]) == "gray"} for c, t in pieces(chars[1])]
    left, right = 1, split - 2                                          # split - 1 is the scroll bar
    half, items = left + (right - left) * VALUE, []
    for r in range(2, rows - 1):
        line = "".join(" " if covered(r, c) else chars[r][c] for c in range(left, right))
        parts = [(c, t) for c, t in pieces(line, left) if set(t) - set("─│┌┐└┘├┤┬┴█░▲▼")]
        if not parts:
            continue
        c, label = parts[0]
        submenu = c <= 2 and label[0] in "►▶>"
        if submenu:
            c, label = c + len(label) - len(label.lstrip("►▶> ")), label.lstrip("►▶> ")
            if not label:
                parts = parts[1:]
                if not parts:
                    continue
                c, label = parts[0]
        hidden = popup and popup["box"][0] <= r <= popup["box"][1] + 1      # its value may be behind the popup
        last = items[-1] if items and items[-1]["end"] == r - 1 and not hidden else None
        if last and last["value"] is not None and not submenu and c >= half:         # second line of a value
            last["value"] += " " + " ".join(t for _, t in parts)
            last["end"] = r
            continue
        values = [p for p in parts[1:] if p[0] >= half]
        more = [p for p in parts[1:] if p[0] < half]
        if more:
            label = line[c - left:more[-1][0] + len(more[-1][1]) - left].strip()
        value = " ".join(t for _, t in values) if values else None
        colour = main_colour(fg[r][c:c + len(label)])
        if last and value is None and last["value"] is not None and not submenu and c == last["col"] and colour == last["colour"] \
                and colour in ("blue", "white"):                                     # second line of a label
            last["label"] += " " + label
            last["end"] = r
            continue
        live = colour in ("blue", "white")
        kind = ("submenu" if submenu else "option" if value and value.startswith("[") else "input" if value and live
                else "info" if value else "action" if live else "text")
        items.append({"row": r, "end": r, "col": c, "label": label, "value": value, "kind": kind, "colour": colour,
                      "selectable": live, "selected": colour == "white"})
    for i in items:
        del i["end"], i["colour"]

    text = []
    for r in range(3, rows - 1):
        t = chars[r][split + 1:cols - 1].strip()
        if t and set(t) <= set("─"):
            break
        text.append("" if any(covered(r, c) for c in range(split + 1, cols - 1)) else t)
    chosen = [i["label"] for i in items if i["selected"]]
    bar = [chars[r][split - 1] for r in range(2, rows - 1)]
    page = {"title": chars[0].strip(), "tabs": tabs, "tab": next((t["name"] for t in tabs if t["active"]), None), "items": items,
            "selected": chosen[0] if chosen else None, "popup": popup, "help": " ".join(t for t in text if t),
            "long": "▼" in bar or "▲" in bar, "footer": chars[-1].strip()}
    page["setup"] = "Aptio Setup" in page["title"]
    problems = []
    if not re.match(r"Version \d+\.\d+\.\d+.*(AMI|American Megatrends)", page["footer"]):
        problems.append("the last line is not AMI's version line")
    if len(chosen) > 1:
        problems.append("more than one highlighted item")
    if not chosen and not (popup and any(e["selected"] for e in popup["entries"])):
        problems.append("no highlighted item")
    if "?" in grid.get("unknown", ""):
        problems.append("characters that could not be read")
    page["problems"] = problems
    return page


def line(i):
    marks = {"submenu": "► ", "action": "• "}
    return (f"{'>>' if i['selected'] else '  '} {i['row']:2} {marks.get(i['kind'], '  ')}{i['label']}"
            + (f" = {i['value']}" if i["value"] is not None else "")
            + ("   (read-only)" if i["value"] is not None and not i["selectable"] else ""))


def render(page):
    if not page["setup"]:
        return "NOT SETUP: the first line is not 'Aptio Setup'. Use 'aptio.py screen' to see what is there."
    out = ["tabs: " + " | ".join(f"*{t['name']}*" if t["active"] else t["name"] for t in page["tabs"])]
    out += [line(i) for i in page["items"]]
    if page["long"]:
        out.append("   (longer than the screen, 'read --all' shows everything)")
    if page["popup"]:
        out.append(f"POPUP '{page['popup']['title']}': " + " / ".join(
            f">>{e['text']}<<" if e["selected"] else e["text"] for e in page["popup"]["entries"]))
    if page["help"]:
        out.append(f"help: {page['help']}")
    out.append("trust: " + ("OK" if not page["problems"] else "CHECK, " + ", ".join(page["problems"])))
    return "\n".join(out)
