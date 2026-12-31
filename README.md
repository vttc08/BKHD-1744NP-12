# BKHD-1744NP-12: random freezes and high idle power, fixed

I have a BKHD 1744NP-12 (G31F), a fanless 4-port mini PC with an Intel i3-1215U. It froze every few hours to days with nothing in the logs. Now it survives a stress test that used to freeze it within minutes, and it idles at about 5.5W instead of 10.5W.

## Does this apply to you?

- The box locks up completely. No network, the picture on the screen is stuck, nothing in the logs, and you have to cut the power.
- It happens at idle or light load, and stops with `intel_idle.max_cstate=1`.
- Your CPU has P-cores (i3-1215U or similar Alder Lake). Whenever I could tell which core stopped first, it was a P-core, never an E-core. The N100 and N150 only have E-cores, so your problem may be a different one.

I only have **one** unit to test on, with BIOS `GF1744NP12V11R004`.

## What I think causes it

When the whole CPU package wakes from sleep and a P-core goes straight to high clocks, that core sometimes computes a wrong value or just stops. The other cores then wait for it forever. The freezes stopped when I kept the P-cores slow, and also when I kept the package awake with the cores limited to C6.

That doesn't explain everything. With the package awake but the cores still free to use C8 and C10, it [froze once](evidence/storm-runs.md), so deep core sleep seems to matter too. This is all from my own testing, Intel has not confirmed it.

## Fix it

| | What | Cost | Tested |
|---|---|---|---|
| **No flashing** | [Keep one E-core in light sleep](workaround/) | About 1.5W at idle | 0 freezes in 1,130 min of stress testing |
| **BIOS** | [Microcode 0x43B inside the BIOS](bios/) | You flash the chip | 0 freezes in 1,691 min of stress testing |

Installing the same microcode in Linux did **not** help, I still got [7 freezes in 29 hours](evidence/microcode-in-linux.md).

The modified BIOS also shows the hidden power settings, and [six of them](bios/settings.md) cut idle power by about half. Only change those after the microcode fix. They let the CPU package sleep deeper, and package sleep is what triggers the freeze.

If you have another BIOS version, or another mini PC with an AMI BIOS, the [BIOS Builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/) can make the same two changes to your own dump in the browser, as long as it recognises the layout. The [guide](bios/) has every step, including how to do it by hand. So far I've only flashed my own board.

## What is here

| Folder | Content |
|---|---|
| [workaround/](workaround/) | Script and systemd unit, and a udev rule for the SK hynix BC901 SSD |
| [bios/](bios/) | Guide to make and flash the modified BIOS from a dump of **your own** chip, also for other mini PCs, and the [settings](bios/settings.md) |
| [tools/](tools/) | `c6storm`, the program that freezes an affected box in minutes |
| [evidence/](evidence/) | My measurements |
| [docs/](docs/) | Web pages: 3D guides for the [teardown](https://vttc08.github.io/BKHD-1744NP-12/teardown/) and the [CH341A programmer](https://vttc08.github.io/BKHD-1744NP-12/ch341a/), a [BIOS Builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/) and a [BIOS simulator](https://vttc08.github.io/BKHD-1744NP-12/bios-simulator/) |
| [skills/](skills/) | Skills for AI agents: make a modified BIOS, and read or change the BIOS Setup over a serial cable |

I'm not sharing my BIOS image. A dump has data from the machine it came from (mine has RAM serial numbers, boot entries and Secure Boot keys), and the rest is AMI's and Intel's code, which I'm not allowed to redistribute.

## Before you try this

- This is one machine. Your board revision, BIOS version and CPU may differ.
- A stress test can't prove it will never freeze again.
- A lot of the code and text was written with AI (Claude and Codex) and checked against measurements on the real box. Read before you run, especially in `bios/`.

[MIT licence](LICENSE), no warranty. Flashing a BIOS can leave you with a board that doesn't start.
