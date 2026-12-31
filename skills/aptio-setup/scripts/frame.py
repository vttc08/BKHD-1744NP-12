"""frame.py - reads the 100x31 characters of Aptio Setup from a picture of an HDMI capture card.

Only for Setup drawn at 800x600 and captured at 1920x1080, which is what a cheap MS2109 USB card delivers for the
BKHD 1744NP-12. glyphs.npz holds about 10 averaged examples of each character, learned from that card's pictures.
"""
import os

import numpy as np
from PIL import Image, ImageOps

COLS, ROWS, W, H = 100, 31, 8, 19
X0, Y0, SX, SY = -1.4, 10.24, 2.4040, 1.7963        # measured on the frame lines: the card does not scale exactly 2.4 x 1.8
COLOURS = np.array([[168, 168, 168], [0, 0, 190], [0, 0, 0], [255, 255, 255]], float)
NAMES = ["gray", "blue", "black", "white"]


def cells(picture):
    img = Image.open(picture).convert("RGB")
    if img.size != (1920, 1080):
        raise SystemExit(f"FAILED: the picture is {img.width}x{img.height}, this reader only knows 1920x1080. Look at the picture instead.")
    pad = 4
    img = ImageOps.expand(img, border=pad, fill=(0, 0, 0)).resize(
        (COLS * W, ROWS * H), Image.BOX, box=(X0 + pad, Y0 + pad, X0 + pad + COLS * W * SX, Y0 + pad + ROWS * H * SY))
    block = np.asarray(img, float).reshape(ROWS, H, COLS, W, 3).transpose(0, 2, 1, 3, 4)
    bg = (np.linalg.norm(block[..., None, :] - COLOURS, axis=-1) < 45).sum((2, 3)).argmax(-1)
    paper = COLOURS[bg][:, :, None, None, :]
    away = np.linalg.norm(block - paper, axis=-1)
    best, fg, ink = np.full(bg.shape, np.inf), np.full(bg.shape, -1), np.zeros(block.shape[:4])
    for k, colour in enumerate(COLOURS):            # the text colour is the one that explains the strokes best
        axis = colour - paper
        length = (axis ** 2).sum(-1)
        length[length == 0] = np.inf
        t = np.clip(((block - paper) * axis).sum(-1) / length, 0, 1)
        off = np.linalg.norm(block - (paper + t[..., None] * axis), axis=-1)
        error = np.where(away > 50, off, 0).sum((2, 3)) / np.maximum((away > 50).sum((2, 3)), 1)
        better = (error < best) & (bg != k)
        best[better], fg[better], ink[better] = error[better], k, t[better]
    blank = (away > 90).sum((2, 3)) < 3
    fg[blank], ink[blank] = -1, 0
    return np.clip(ink / np.maximum(ink.max((2, 3), keepdims=True), 0.35), 0, 1), bg, fg


def grid(picture):
    with np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "glyphs.npz")) as z:
        known, labels = z["protos"].astype(np.float32) / 255, z["labels"]
    ink, bg, fg = cells(picture)
    chars = np.full(ROWS * COLS, " ", dtype=object)
    where = np.nonzero((fg >= 0).ravel())[0]
    unknown = ""
    if len(where):
        x = ink.reshape(ROWS * COLS, -1)[where].astype(np.float32)
        d = (x ** 2).sum(1)[:, None] + (known ** 2).sum(1)[None] - 2 * x @ known.T
        near = d.argmin(1)
        far = np.sqrt(np.maximum(d.min(1), 0) / x.shape[1]) > 0.30
        chars[where] = np.where(far, "?", labels[near])
        unknown = "?" if far.any() else ""
    rows = ["".join(chars[r * COLS:(r + 1) * COLS]) for r in range(ROWS)]
    return {"chars": rows, "fg": [[NAMES[c] if c >= 0 else "" for c in r] for r in fg],
            "bg": [[NAMES[c] for c in r] for r in bg], "unknown": unknown}
