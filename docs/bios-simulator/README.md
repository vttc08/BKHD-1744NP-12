# BKHD BIOS Simulator

Browse the Setup menus of this board without flashing anything: [open the simulator](https://vttc08.github.io/BKHD-1744NP-12/bios-simulator/).

You can also open `index.html` from disk or publish this folder on a static host. Keep the directory layout intact. Relative paths also work under a subdirectory. The simulator needs no build step, server API, CDN, firmware image or device connection.

## Try it

- Choose **R004** or **S006B** from the BIOS selector. Switching builds keeps each build's edits separate and tries to follow the same menu path.
- Compare **Stock** and **Unlocked** in **Chipset**. Open **PCH-IO Configuration → PCI Express Configuration → PCI Express Root Port 5 → ASPM** and choose **L1**.
- In **Advanced → Power & Performance → CPU - Power Management Control**, disable **C states**. Dependent options disappear in the normal views. The experimental **All settings** view also exposes options that the firmware normally hides based on other settings or hardware capabilities.
- Search for **TDC Current Limit**. The result path distinguishes Core/IA and GT. In Core/IA, the default changes from 2000 to 0 when switching from R004 to S006B.
- The lower-left change count opens a list of edits with previous values and individual undo buttons. Save, discard or load defaults from **Save & Exit**. **Reset** below the monitor clears the current profile, including saved user defaults. A simulated exit returns to a screen where you can re-enter Setup.

## Controls

| Key | Action |
| --- | --- |
| Left / right | Change top-level tab |
| Up / down | Move between editable items |
| Home, End, Page Up, Page Down | Navigate long menus |
| Enter | Open a menu or edit the selected setting |
| Plus / minus | Cycle choices or step a number |
| Digits | Start entering a number. The step controls increments, while typed integers use the full allowed range. |
| Esc | Cancel a dialog, go back one level or request exit |
| / | Search visible settings and menus |
| F1, F2, F9, F10 | Help, load previous values, load optimized defaults, save and exit |

Click or tap tabs, rows and dialog choices directly. The right pane shows context and desktop shortcuts. On phones the help moves underneath the menu. Some browsers reserve function keys, so the on-screen commands are available too.

## What is simulated

The simulator starts with R004 and the Unlocked menu layout. It uses board defaults where available, then form defaults or a valid example. Some values can differ from a particular machine's saved configuration. Saving writes only browser-local settings for this profile. Pending edits are held in memory and disappear on reload. Local files and hosted copies may use separate browser storage. Browsers that restrict storage can still run the simulator for the current session.

The forms, choices, help and ranges come from the English AMI Setup exports for GF1744NP12V11R004 and 1744NP12V11S006 (vendor package S006B). The R004 layouts use the 73 conditions switched off by the [modified BIOS](../../bios/) and the experimental 1,406-condition version, which was never flashed. Only the 73-condition menus were checked on the real board. The S006B unlock is an approximation based on matching form structures. The simulator uses the i3-1215U board as its hardware example.

Main summarizes the board and moves extended information into System Information. Driver-generated menus, sensors, device slots and capability checks are approximate. Not every internal form is reachable. Password controls change an example status without accepting passwords. Security-key operations, real boot, device I/O and firmware writes are unavailable. The simulator follows the label of Discard Changes and Exit but **on the real board that item saved the changes**. Use Discard Changes and Reset there.

## Site layout

- `data/r004.js` and `data/s006b.js` contain separate form trees, conditional rules and defaults. They are data assignments so the site works even when opened from disk.
- `model.js` applies shared display rules, overlays simulated hardware, and handles pending and saved values. Fields with the same variable address share their value.
- `index.html`, `style.css` and `display.js` implement the shared screen, controls, search and dialogs.

## Fonts

[WebPlus IBM VGA 9x16](https://int10h.org/oldschool-pc-fonts/) by VileR is bundled unchanged under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See `assets/WebPlus-LICENSE.txt`. Manrope uses the SIL Open Font License in `assets/OFL.txt`.
