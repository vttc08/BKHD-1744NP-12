# Evidence

Short write-ups of the measurements behind the claims. Raw logs are not published, because they are full of addresses and names from my network. Times are UTC.

| Page | Question |
|---|---|
| [microcode-in-linux.md](microcode-in-linux.md) | Does 0x43B help when Linux loads it? |
| [microcode-in-bios.md](microcode-in-bios.md) | Does it help when the BIOS loads it? |
| [storm-runs.md](storm-runs.md) | What else was tried, and what survived the stress test? |
| [bit-flips.md](bit-flips.md) | Why do I blame the CPU and not Linux? |
| [idle-power.md](idle-power.md) | How much power does each setup use? |
| [dmi-breakthrough.md](dmi-breakthrough.md) | What unlocked the deep package states? |
| [pc10-with-ethernet.md](pc10-with-ethernet.md) | Can it reach PC10 with a network link up? |

**Test machine:** BKHD 1744NP-12, i3-1215U, BIOS GF1744NP12V11R004, 32 GB DDR4, SK hynix BC901 NVMe, 4x Intel I226-V.

**Wall power** comes from a smart plug that reports in steps of 1.06 W. Averages over a few minutes are useful, but differences under about 1 W are not certain. Package power comes from the CPU's own counters and is more precise.
