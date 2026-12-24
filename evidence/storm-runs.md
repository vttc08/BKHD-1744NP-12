# Stress test results

[`c6storm`](../tools/) makes all cores sleep and wake together about 400 times a second and checks their calculations. "Stock" below means the factory BIOS with microcode 0x42A or 0x43A loaded by Linux, only the idle state C6 allowed, and the performance governor.

**Read the short tests with care.** Stock itself froze only once per 18 minutes on average, and slower without guests. One run that survives 40 or 60 minutes is a hint, not proof. The rows marked "same day" had a stock run beside them that did freeze.

## Pooled results, 8 containers running (December)

| Setup | Freezes | Time |
|---|---:|---:|
| Stock | 22 | 391 min |
| **cpu7 only C1E, other CPUs only C6** ([the workaround](../workaround/)), performance governor, same day | **0** | **680 min** |
| Stock beside it | 6 | 45 min |
| The workaround with `powersave` and energy preference `power`, two sessions | 0 | 450 min |
| cpu7 only C1E, other CPUs unrestricted (package awake) | 1 | froze after 12 min |
| C6 off + P-cores capped at 3.5 GHz + cpu7 only C1E | 0 | 75 min |
| P-cores capped at 2.5 GHz, C6 only | 0 | 150 min |
| `powersave` and energy preference `power`, no cpu7 limit | 0 | 115 min |
| BIOS: VRM low-power modes PS3 and PS4 off, same day | 4 | 35 min |
| Stock beside it | 2 | 14 min |
| **BIOS: microcode 0x43B** ([details](microcode-in-bios.md)) | **0** | **1,691 min** |

The 1,691 minutes include 787 without guests. A P-core cap of 2.5 GHz costs about a third of single-core speed.

## First round (November 28-30)

Single runs, mostly without guests.

| Setup | Result |
|---|---|
| Stock, guests on | Froze at 2.8, 17.3, 3.3 and 3.3 min |
| Stock, no guests | Test program crashed on a [flipped address bit](bit-flips.md) at 10 min, kernel crash at 22 min |
| C6 off (C1E, C8, C10 allowed), guests on | Wrong result at 37 min, froze at 55 min |
| C6 off, no guests | Survived 60 min |
| `powersave` governor | Survived 60 min |
| P-cores capped at 4.0 GHz | Froze after 42 s |
| P-cores capped at 3.5 GHz | Survived 60 min. With guests, on another day, it froze at 7.7 min |
| P-cores capped at 2.5 GHz | Survived 60 min |
| Only C1E allowed (like `intel_idle.max_cstate=2`) | Survived 40 min. Only run, not enough to judge it |
| Only the E-cores running the test | Survived 60 min |
| Only the P-cores running the test | Froze at 3.5 min |
| One thread per P-core | Froze at 8.6 min |
| cpu7 kept busy | Survived 40 min |
| BIOS: VRM limits (IccMax 80 A, TDC 43 A, thresholds lowered) | Froze at 4 min |

## What the runs have in common

- **It almost always needs package sleep.** With the package awake there was one freeze: cpu7 limited to C1E, but the other cores free to use C8 and C10. With those cores limited to C6, nothing froze. C1E on every core didn't freeze either, but it only had one 40-minute run. So deep core sleep seems able to trigger it too.
- **It needs a fast P-core right after.** Low caps and `powersave` survived. Higher caps did not.
- **P-cores only.** In every freeze where I could tell which CPU stopped first, it was a P-core thread. No E-core ever stopped first.
- **No warning.** Temperature, power, clocks and error counters looked normal up to the last sample.
- **Uptime doesn't matter.** The risk did not grow with time since boot, so rebooting every day would not help.
