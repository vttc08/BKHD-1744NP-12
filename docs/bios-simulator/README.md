# BKHD BIOS Simulator

Browse the Setup menus of this board without flashing anything: [open the simulator](https://vttc08.github.io/BKHD-1744NP-12/bios-simulator/).

It also works offline, just open `index.html` from disk. To host it yourself, copy the `docs` folder to any static host, the bar on top needs `path.css` and the other pages. There is nothing to build and it loads nothing from outside.

## Try it

- Choose **R004** or **S006B** from the BIOS selector. Each one keeps its own edits, and it tries to stay on the same menu when you switch.
- Compare **Stock** and **Unlocked** in **Chipset**. Open **PCH-IO Configuration → PCI Express Configuration → PCI Express Root Port 5 → ASPM** and choose **L1**.
- In **Advanced → Power & Performance → CPU - Power Management Control**, disable **C states**. The options that depend on it disappear. The experimental **All settings** view also shows options that the firmware normally hides because of other settings or the hardware.
- Search for **TDC Current Limit**. There is one for Core/IA and one for GT, the path in the result shows which. In Core/IA, the default changes from 2000 to 0 when you switch from R004 to S006B.
- Click the change count in the lower left to see your edits with the previous values, and undo them one by one. Save, discard or load defaults from **Save & Exit**. **Reset** below the monitor clears the current profile, including saved user defaults. After you exit, you get a screen where you can enter Setup again.

## Controls

| Key | Action |
| --- | --- |
| Left / right | Change top-level tab |
| Up / down | Move between editable items |
| Home, End, Page Up, Page Down | Navigate long menus |
| Enter | Open a menu or edit the selected setting |
| Plus / minus | Cycle choices or step a number |
| Digits | Start entering a number. The step only applies to plus / minus, you can type any whole number in the allowed range. |
| Esc | Cancel a dialog, go back one level or request exit |
| / | Search visible settings and menus |
| F1, F2, F9, F10 | Help, load previous values, load optimized defaults, save and exit |

You can also click or tap everything. The right pane shows the help text and shortcuts, on phones it's below the menu. Some browsers keep the function keys for themselves, so there are on-screen buttons too.

## What is simulated

It starts with R004 and the Unlocked menus. The values are the board defaults where I have them, otherwise the form defaults or a valid example, so some can differ from what your machine has. Saving only writes to your browser's storage. Edits you haven't saved are gone after a reload. If your browser blocks storage, it still works until you close the page.

The forms, choices, help and ranges come from the English AMI Setup exports for GF1744NP12V11R004 and 1744NP12V11S006 (vendor package S006B). The R004 layouts use the 73 conditions switched off by the [modified BIOS](../../bios/) and the experimental 1,406-condition version, which was never flashed. Only the 73-condition menus were checked on the real board. The S006B unlock is an approximation, made by matching its forms with R004. The simulated hardware is the i3-1215U board.

These parts are not like the real thing:

- **Discard Changes and Exit** discards the changes here like the label says, but **on the real board that item saved the changes**. Use Discard Changes and Reset there.
- Main only shows a summary of the board, the rest is in System Information.
- Menus made by drivers, sensors, device slots and capability checks are approximate, and you can't reach every internal form.
- The password items only change an example status and don't take a password.
- Security keys, booting, device I/O and firmware writes do nothing.

## Site layout

- `data/r004.js` and `data/s006b.js` have the menus, conditions and defaults of each BIOS. They are scripts and not JSON, so the site works even when opened from disk.
- `model.js` decides what is shown, adds the simulated hardware, and keeps the unsaved and saved values. Fields with the same variable address share their value.
- `index.html`, `style.css` and `display.js` are the screen, controls, search and dialogs.

## Fonts

[WebPlus IBM VGA 9x16](https://int10h.org/oldschool-pc-fonts/) by VileR is bundled unchanged under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See `assets/WebPlus-LICENSE.txt`. Manrope uses the SIL Open Font License in `assets/OFL.txt`.
