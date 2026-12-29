# Microcode 0x43B in the BIOS

With 0x43B loaded by the BIOS and no workaround, I got **0 freezes in 1,691 minutes** (28 hours) of stress testing. One evening I flashed the old microcode back to check, and it froze **2 times in 43 minutes**.

The factory BIOS carries microcode 0x426 (November 2022). I replaced it in both boot slots with 0x43B (October 2025) and ran [`c6storm`](../tools/), which used to freeze the box within minutes. I used the performance governor and only allowed the idle state C6, unless noted.

| When (UTC) | Microcode in the BIOS | System | Guests | Test time | Freezes |
|---|---|---|---|---:|---:|
| Dec 11 | 0x43B | PVE 8, kernel 6.1 | 8 containers | 313.1 min | 0 |
| Dec 11, evening | **0x426** (Linux then loads 0x43A) | PVE 8, kernel 6.1 | none | 42.7 min | **2** |
| Dec 11-12 | 0x43B | PVE 8, kernel 6.1 | none | 391.0 min | 0 |
| Dec 11-12 | 0x43B | PVE 8, kernel 6.1 | 8 containers | 591.2 min | 0 |
| Dec 16 | 0x43B | PVE 9, kernel 7.0 | none | 115.0 min | 0 |
| Dec 16 | 0x43B, all idle states allowed | PVE 9, kernel 7.0 | none | 97.2 min | 0 |
| Dec 16 | 0x43B, all idle states, slower wakes, package at PC6 34-38% | PVE 9, kernel 7.0 | none | 184.0 min | 0 |

The old microcode froze after 380 s and 804 s, and got through one full 23-minute block. From that evening on I tested 1,025 minutes in total. If both setups froze at the same rate, there would only be about a 0.2% chance that both freezes land in those 43 minutes.

## What I don't know

- Whether it's really zero. For the first 1,295 minutes, the 95% upper limit is about one freeze per 6 hours *of stress test*. Before, it was one per 18 minutes.
- How fast the old microcode would freeze in the PC6 test on December 16. I didn't run it there.
- Whether 0x43A inside the BIOS would also work. With 0x426 in the BIOS, Linux loaded 0x43A, so my old and new BIOS differ in both the revision and the way it's loaded.
- **Why it has to be in the BIOS.** Intel's [microcode guidance](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/best-practices/microcode-update-guidance.html) says some parts of an update may not take effect when it is loaded later than by the firmware. It doesn't say which. Intel's errata list for these CPUs (document 682436) does include hangs around package C6, with a BIOS workaround.
