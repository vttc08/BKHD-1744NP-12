# BIOS Builder

[Open it](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/). The steps from reading the chip to flashing are in the [guide](../../bios/). It puts newer Intel microcode into your own BIOS dump and shows the hidden menus. Everything happens in your browser. The page's security policy blocks every connection, so it can't upload your dump. Its files are on GitHub like the rest of the repo.

It is meant for mini PCs with an Intel CPU and an AMI Aptio V BIOS, which most of the Chinese ones have. It has no list of boards. It reads the layout from your dump and refuses if it finds something it doesn't understand.

## What it was tested with

| BIOS | Board | Microcode | Menus | Flashed |
|---|---|---|---|---|
| `GF1744NP12V11R004` | BKHD 1744NP-12, 16 MB | 0x426 → 0x43B | 73 conditions | The same microcode slots and the same menu changes run on my box. The builder's own file has not been flashed. |
| `1744NP12V11S006` (package S006B) | BKHD 1744NP-12, 16 MB | 0x426 → 0x43B | 73 conditions | No |
| `174412V11SV08A` | BKHD 1744NP-12, 32 MB | 0x426 → 0x43B | 78 conditions | No |
| `BKHD1744NP144LV10S05` | BKHD 1744NP-14, 12th/13th gen | 0x434 → 0x43B | 78 conditions | No |
| `BKHD1264NP124LV11R10B` | BKHD 1264NP-12, 4 LAN, N100 | 0x10 → 0x21 | 90 conditions | No |
| `BKHD1264NP126LV11R003B` | BKHD 1264NP-12, 6 LAN, N150/N300 | 0x10 → 0x21 | 88 conditions | No |
| `BHNAS411` | BKHD 1264-NAS, N100 | 0xE → 0x21 | 50 conditions | No |
| `TW4L102` | CWWK F4/F6, 4 LAN, N150 to N355 | 0x1C → 0x21 | 60 conditions | No |

All but the first are the vendors' own BIOS files from their download pages, not chip reads. "No" means that the file passed every check on a computer, and nothing more. If you flash one, please [tell how it went](https://github.com/vttc08/BKHD-1744NP-12/issues).

Newer microcode fixed the freezes on **one** i3-1215U. On an N100 or another CPU it is a normal update. It may or may not fix a freeze there.

## How it finds things

**Microcode.** The CPU itself finds its microcode at power-on through a small table, the FIT. Its address is always 64 bytes before the end of the chip. The builder follows it, and also the second copy that some boards keep. For each entry it checks the header and the checksum, and measures the free space behind it. It takes the update from Intel's file that covers the same CPUs, writes it over the old one and fills the rest with FF. The table stays as it is. If the new one is too big, it refuses.

**Menus.** The main part of the BIOS is one packed volume. The builder unpacks it and finds the Setup program by its ID, then the menu description inside it (IFR). A hidden entry has a condition in front of it. It switches off only two kinds:

- conditions that only test the vendor's own "show this" flag (`AmiSetupFormSetVar`)
- conditions that are always true

Conditions that depend on other settings or on the hardware stay. If a BIOS has none of the two kinds, the page says so, and [UEFI Editor](https://github.com/BoringBoredom/UEFI-Editor) is the next thing to try.

**Packing.** The packed volume must fit back into its place. The builder keeps the vendor's packing and changes it only where the data changed, so the size stays within about 50 bytes. On one of the eight images the file behind it has to move by a few bytes. That is allowed only for files that are loaded to memory by name.

## What it checks

Before you can download anything, it opens the finished image again from scratch and checks that

- only the declared areas differ from your dump
- the table points to valid microcode everywhere, and the new ones match Intel's file
- every other file in the unpacked volume is identical, and all checksums are valid
- in Setup only the listed conditions changed

It refuses if the two reads differ outside the areas that the running system writes, if Boot Guard is active, or if the BIOS is signed.

I also opened all eight results with other programs: Python's LZMA, TianoCore's unpacker, and UEFIExtract, which showed no message besides the new microcode revision. For `R004` the Setup program is identical to the one from [`make_bios.py`](../../bios/make-bios.md), which was written separately. These checks can't prove that a board starts.

## Files

- `firmware.js` reads and changes the image, `lzma.js` unpacks and packs. They also run in Node.
- `worker.js` runs them in the background, `page.js` is the page.

```bash
FWB_TEST_IMAGES="read1.bin;other.bin" FWB_TEST_MICROCODE=06-9a-04 node --test bios/tests/builder.test.mjs
```

To try the page offline, serve the `docs` folder: `python3 -m http.server 8000`. It doesn't work when opened as a local file.
