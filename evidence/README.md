# Evidence

These are my measurements. I'm not publishing the raw logs, because they're full of addresses and names from my network. Times are UTC.

| Page | Question |
|---|---|
| [microcode-in-linux.md](microcode-in-linux.md) | Does 0x43B help when Linux loads it? |
| [microcode-in-bios.md](microcode-in-bios.md) | Does it help when the BIOS loads it? |
| [storm-runs.md](storm-runs.md) | What else was tried, and what survived the stress test? |
| [bit-flips.md](bit-flips.md) | Why do I blame the CPU and not Linux? |
| [idle-power.md](idle-power.md) | How much power does each setup use? |
| [dmi-breakthrough.md](dmi-breakthrough.md) | What unlocked the deep package states? |
| [pc10-with-ethernet.md](pc10-with-ethernet.md) | Can it reach PC10 with a network link up? |

**Test machine:** BKHD 1744NP-12, i3-1215U, BIOS GF1744NP12V11R004, 32GB DDR4, SK hynix BC901 NVMe, 4x Intel I226-V.

**Wall power** comes from a smart plug that reports in steps of 1.06W. I average over a few minutes, but don't trust a difference under about 1W. Package power comes from the CPU's own counters and is more precise.
