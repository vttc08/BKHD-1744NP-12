# The Python script `make_bios.py`

Only for the BKHD 1744NP-12 with BIOS `GF1744NP12V11R004`. Check with `dmidecode -s bios-version`. It refuses anything else. Don't work around that. For another BIOS use the [web builder](README.md#web-builder).

Reading the chip, flashing, checking and the way back are in the [main guide](README.md). This page is only about the building step.

`make_bios.py` takes a dump of **your own** chip and makes two changes:

1. Intel microcode **0x43B** replaces 0x426 in both boot slots, so the CPU has it from power-on. This stopped the freezes.
2. 73 hidden-menu conditions are switched off, so Setup shows the vendor's own menus, including the [power settings](settings.md). You can look at them first in the [BIOS simulator](https://vttc08.github.io/BKHD-1744NP-12/bios-simulator/).

It changes no setting by itself, with one exception: the serial console on COM0 becomes the factory default. Add `--no-console-default` if you don't want that.

**This exact combination has not been flashed.** I flashed the microcode and the menus on two separate nights, on top of a boot logo change. Both nights passed a warm and a cold start. The combined build from a factory dump passes every offline check and contains the same microcode slots and the same Setup module as the image on my box. If you want smaller steps, build with `--microcode-only` first.

## Prepare a Linux PC or WSL

```bash
sudo apt install python3 git build-essential flashrom
git clone https://github.com/vttc08/BKHD-1744NP-12
cd BKHD-1744NP-12/bios
bash native/build.sh        # fetches part of TianoCore EDK2 and builds two small LZMA tools
```

Then get:

- **UEFIExtract** from the [UEFITool releases](https://github.com/LongSoft/UEFITool/releases). It gives a second opinion on the finished image. Point the builder at it: `export FWB_UEFIEXTRACT=/path/to/UEFIExtract`. I used the Windows build of version NE alpha 76 from WSL. A native Linux build should work but is untested.
- **The microcode file** `intel-ucode/06-9a-04` from Intel's [microcode release 20260210](https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/releases/tag/microcode-20260210) or [20261110](https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/releases/tag/microcode-20261110). The builder picks the right update out of it and checks its SHA-256 (`176940cb…999f`).

## Build

```bash
python3 make_bios.py read1.bin read2.bin 06-9a-04 out
```

It takes under a minute and must end with `All checks passed`. If anything is off, no `bios.bin` is written and `REPORT.md` in the step's folder says why.

```
out/bios.bin                 the finished image
out/bios.layout              the regions that changed
out/1-microcode/REPORT.md    what changed in step 1, and every check
out/2-menus/REPORT.md        the same for step 2
out/2-menus/CHANGES.tsv      every menu condition that was switched off
```

From a factory dump there are four regions: `00670000-00670fff`, `00751000-00983fff`, `00d91000-00dc7fff` and `00e91000-00ec7fff`. The checksum of `bios.bin` is different for everyone, because your dump contains your own settings.

## How the builder checks its work

It fails closed: an image is written only if all checks pass. Among other things it checks that

- the early boot code of the dump matches `GF1744NP12V11R004` byte for byte,
- only the declared areas differ from your dump,
- the rebuilt volume has the same files at the same places, the same compression format and valid checksums,
- both boot slots hold the pinned microcode and the boot table points to them,
- in the Setup module only the 73 listed conditions and the console default changed (95 bytes),
- UEFIExtract reads both images without new messages.

You can compare these with your own result:

| Part | SHA-256 |
|---|---|
| Both microcode slots (`0xD91000-0xDC7FFF` + `0xE91000-0xEC7FFF`) | `14c1e290b47c70e951a5c6d76e2db46ab1f14539162a817b3ab2f7f261c10087` |
| Setup module after the menu change | `2f644df3eb447a8b2357c07868c8872b8d8cbce60be1b939a56129cde294a6dd` |

The single steps are available too: `python3 -m fwb build --help` (microcode, or a boot logo as a 684 x 372 baseline JPEG), `python3 -m fwb.unhide --help` and `python3 -m fwb prove --help`. `fwb.unhide --tier all` switches off 1,406 conditions. **I never flashed that one** and don't recommend it.

## Tests

```bash
python3 -m unittest discover -s tests -t .
```

Without a dump most tests are skipped. For the full set (about 6 minutes), point them at a **factory** read of your chip:

```bash
FWB_TEST_READ=read1.bin FWB_TEST_MICROCODE=06-9a-04 python3 -m unittest discover -s tests -t .
```
