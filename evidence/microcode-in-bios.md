# Microcode 0x43B in the BIOS

**With 0x43B loaded by the BIOS: 0 freezes in 1,691 minutes (28 hours) of stress testing, without any workaround. With the old microcode written back on the same evening: 2 freezes in 43 minutes.**

The factory BIOS carries microcode 0x426 (November 2022). I replaced it in both boot slots with 0x43B (October 2025) and ran [`c6storm`](../tools/), which used to freeze the box within minutes. Only the idle state C6 was allowed unless noted, with the performance governor.

| When (UTC) | Microcode in the BIOS | System | Guests | Test time | Freezes |
|---|---|---|---|---:|---:|
| Dec 11 | 0x43B | PVE 8, kernel 6.1 | 8 containers | 313.1 min | 0 |
| Dec 11, evening | **0x426** (Linux then loads 0x43A) | PVE 8, kernel 6.1 | none | 42.7 min | **2** |
| Dec 11-12 | 0x43B | PVE 8, kernel 6.1 | none | 391.0 min | 0 |
| Dec 11-12 | 0x43B | PVE 8, kernel 6.1 | 8 containers | 591.2 min | 0 |
| Dec 16 | 0x43B | PVE 9, kernel 7.0 | none | 115.0 min | 0 |
| Dec 16 | 0x43B, all idle states allowed | PVE 9, kernel 7.0 | none | 97.2 min | 0 |
| Dec 16 | 0x43B, all idle states, slower wakes, package at PC6 34-38 % | PVE 9, kernel 7.0 | none | 184.0 min | 0 |

The control froze after 380 s and 804 s, and got through one full 23-minute block. If both setups had the same freeze rate, the chance of both freezes landing in those 43 minutes, out of the 1,025 minutes tested from that evening on, would be about 0.2 %.

## Limits

- Zero freezes does not prove a rate of zero. For the first 1,295 minutes, the 95 % upper limit is about one freeze per 6 hours *of stress test*. Before, it was one per 18 minutes.
- There was no control for the PC6 test on December 16. I don't know how fast the old microcode would freeze there.
- The old and new BIOS differ in both the revision and the way it is loaded, because with 0x426 in the BIOS, Linux loaded 0x43A. I did not test 0x43A inside the BIOS.
- **Why it has to be in the BIOS is not known.** Intel's [microcode guidance](https://www.intel.com/content/www/us/en/developer/articles/technical/software-security-guidance/best-practices/microcode-update-guidance.html) says some parts of an update may not take effect when it is loaded later than by the firmware. It does not say which. Intel's errata list for these CPUs (document 682436) does include hangs around package C6, with a BIOS workaround.
