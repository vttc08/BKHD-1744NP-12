# Build and flash the modified BIOS

There are three ways:

| | For | |
|---|---|---|
| **[BIOS Builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/)** | Any mini PC with an AMI Aptio V BIOS that it recognises | A web page, nothing to install. [How it works and what it was tested with](../docs/bios-builder/) |
| **`make_bios.py`** | Only `GF1744NP12V11R004` | Linux or WSL, with more checks. This page |
| **[By hand](manual.md)** | If the builder refuses your BIOS | MC Extractor, a hex editor and UEFITool |

The steps for flashing and checking below are the same for all three. The addresses are for `GF1744NP12V11R004`.

## About `make_bios.py`

`make_bios.py` takes a dump of **your own** chip and makes two changes:

1. Intel microcode **0x43B** replaces 0x426 in both boot slots, so the CPU has it from power-on. This stopped the freezes.
2. 73 hidden-menu conditions are switched off, so Setup shows the vendor's own menus, including the [power settings](settings.md). You can look at them first in the [BIOS simulator](https://vttc08.github.io/BKHD-1744NP-12/bios-simulator/).

It changes no setting by itself, with one exception: the serial console on COM0 becomes the factory default. Add `--no-console-default` if you don't want that.

## Before you start

- **Only BIOS `GF1744NP12V11R004`.** Check with `dmidecode -s bios-version`. `make_bios.py` refuses anything else. Don't work around that. For another BIOS use the [web page](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/).
- **Have a CH341A programmer and a SOIC8 clip, and read the chip with it once before you flash.** If the board does not start after a write, the clip is the only way back. See the [programmer guide](https://vttc08.github.io/BKHD-1744NP-12/ch341a/) and the [teardown](https://vttc08.github.io/BKHD-1744NP-12/teardown/).
- **Never flash someone else's dump**, mine included.
- **This exact combination has not been flashed.** I flashed the microcode and the menus on two separate nights, on top of a boot logo change. Both nights passed a warm and a cold start. The combined build from a factory dump passes every offline check and contains the same microcode slots and the same Setup module as the image on my box. If you want smaller steps, build with `--microcode-only` first.
- A BIOS update from the vendor, or writing back an old backup, brings back microcode 0x426 and the freezes.

## 1. Prepare a Linux PC or WSL

```bash
sudo apt install python3 git build-essential flashrom
git clone https://github.com/vttc08/BKHD-1744NP-12
cd BKHD-1744NP-12/bios
bash native/build.sh        # fetches part of TianoCore EDK2 and builds two small LZMA tools
```

Then get:

- **UEFIExtract** from the [UEFITool releases](https://github.com/LongSoft/UEFITool/releases). It gives a second opinion on the finished image. Point the builder at it: `export FWB_UEFIEXTRACT=/path/to/UEFIExtract`. I used the Windows build of version NE alpha 76 from WSL. A native Linux build should work but is untested.
- **The microcode file** `intel-ucode/06-9a-04` from Intel's [microcode release 20260210](https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/releases/tag/microcode-20260210) or [20261110](https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/releases/tag/microcode-20261110). The builder picks the right update out of it and checks its SHA-256 (`176940cb…999f`).

## 2. Read your chip twice

On the mini PC, as root. First keep the CPU awake so that it can't freeze in the middle, see [workaround](../workaround/):

```bash
bkhd-idle-hold apply
flashrom -p internal -r read1.bin
flashrom -p internal -r read2.bin
```

Copy both files to the PC you build on. **Also keep `read1.bin` somewhere that is not the mini PC.** It is your way back.

The two reads may differ, because the running system writes to the settings area and the management engine area. The builder compares everything else.

## 3. Build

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

## 4. Flash

Copy `bios.bin` and `bios.layout` to the mini PC. Shut down your guests. Then, as root:

```bash
bkhd-idle-hold status       # must show C1E for cpu7, or a freeze can hit during the write
flashrom -p internal -l bios.layout -i r0 -i r1 -i r2 -i r3 -N -w bios.bin
```

- Use one `-i` for each line in `bios.layout` (with `--microcode-only` there are two).
- This writes only the changed regions. Your settings, the network controllers' data and the management engine stay as they are.
- It must end with `VERIFIED`. **If it does not, don't reboot or cut the power.** The running system does not need the chip, so you can write again, or write `read1.bin` back with the same command.

I wrote my chip this way from PVE 8 (kernel 6.1). From PVE 9 (kernel 7.0) I have only read it.

With the programmer instead, power unplugged: `flashrom -p ch341a_spi -c W25Q128.V -w bios.bin`.

## 5. Check

Reboot, then:

```bash
grep -m1 microcode /proc/cpuinfo      # 0x43b
dmesg | grep -i microcode             # must not say "updated early" from 0x426
```

If Linux still updates the microcode from 0x426, the chip has the old one and the freeze is not fixed, even though `/proc/cpuinfo` shows 0x43b. That is the situation in [this test](../evidence/microcode-in-linux.md).

Also do one cold start: shut down, unplug, plug in, start. Then remove the workaround (`systemctl disable --now bkhd-idle-hold`) and set up the [power settings](settings.md).

## If the board does not start

Unplug it, clip on, and write your own first read back:

```bash
flashrom -p ch341a_spi -c W25Q128.V -w read1.bin
```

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
