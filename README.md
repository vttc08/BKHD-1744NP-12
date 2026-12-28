# BKHD-1744NP-12: random freezes and high idle power, fixed

Notes and tools for the BKHD 1744NP-12 (G31F), a fanless 4-port mini PC with an Intel i3-1215U. Mine froze every few hours to days with nothing in the logs. It no longer freezes under a stress test that used to freeze it within minutes, and it idles at about 5.5 W instead of 10.5 W.

## Does this apply to you?

- The box locks up completely: no network, a still picture on screen, nothing in the logs. Only cutting the power helps.
- It happens at idle or light load, and stops with `intel_idle.max_cstate=1`.
- Your CPU has P-cores (i3-1215U or similar Alder Lake). In every freeze I could examine, a P-core stopped first and never an E-core. An N100 or N150 has only E-cores, so its problem may be a different one.

Everything here was tested on **one** unit, with BIOS `GF1744NP12V11R004`.

## The cause, as far as I can tell

When the whole CPU package wakes from sleep and a P-core runs at high clocks right after, that core sometimes computes a wrong value or stops. The other cores wait for it forever. Keeping the P-cores slow stopped the freezes, and so did keeping the package awake with the cores limited to C6. One run doesn't fit this simple picture: with the package awake but the cores free to use C8 and C10, it [still froze once](evidence/storm-runs.md). So deep core sleep seems to matter too. All of this is my conclusion from the tests below. Intel has not confirmed it.

## Fix it

| | What | Cost | Tested |
|---|---|---|---|
| **No flashing** | [Keep one E-core in light sleep](workaround/) | About 1.5 W at idle | 0 freezes in 1,130 min of stress testing |
| **BIOS** | [Microcode 0x43B inside the BIOS](bios/) | You flash the chip | 0 freezes in 1,691 min of stress testing |

Installing the same microcode in Linux did **not** help: [7 freezes in 29 hours](evidence/microcode-in-linux.md).

You have another BIOS version, or another mini PC with an AMI BIOS? The [BIOS Builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/) page makes the same two changes to your own dump in the browser, if it recognises the layout. The [guide](bios/) has every step, also by hand. Only this board has been flashed so far.

The modified BIOS also shows the hidden power settings. [Six of them](bios/settings.md) cut idle power by about half. Do this only after the microcode fix, because it lets the CPU package sleep more deeply, and package sleep is what triggers the freeze.

## What is here

| Folder | Content |
|---|---|
| [workaround/](workaround/) | Script and systemd unit, and a udev rule for the SK hynix BC901 SSD |
| [bios/](bios/) | Guide to make and flash the modified BIOS from a dump of **your own** chip, also for other mini PCs, and the [settings](bios/settings.md) |
| [tools/](tools/) | `c6storm`, the program that freezes an affected box in minutes |
| [evidence/](evidence/) | The numbers behind each claim |
| [docs/](docs/) | Web pages: 3D guides for the [teardown](https://vttc08.github.io/BKHD-1744NP-12/teardown/) and the [CH341A programmer](https://vttc08.github.io/BKHD-1744NP-12/ch341a/), a [BIOS Builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/) and a [BIOS simulator](https://vttc08.github.io/BKHD-1744NP-12/bios-simulator/) |

There is no BIOS image here. A dump holds data of the machine it came from (mine has RAM serial numbers, boot entries and Secure Boot keys), and the rest is AMI's and Intel's code, which I may not redistribute.

## Limits

- One machine. Your board revision, BIOS version and CPU may differ.
- A stress test cannot prove that a freeze will never happen again.
- A lot of the code and text was written with AI (Claude and Codex) and checked against measurements on the real box. Read before you run, above all in `bios/`.

[MIT licence](LICENSE), no warranty. Flashing a BIOS can leave you with a board that does not start.
