# Stress test results

[`c6storm`](../tools/) makes all cores sleep and wake together about 400 times a second and checks their calculations. "Stock" means the factory BIOS with microcode 0x42A or 0x43A loaded by Linux, the performance governor, and only the idle state C6 allowed.

Stock froze once per 18 minutes on average, and it took longer without guests. So if something survived a single run of 40 or 60 minutes, it may just have been lucky. For the rows marked "same day" I also ran stock that day, and it did freeze.

## 8 containers running (December)

| Setup | Freezes | Time |
|---|---:|---:|
| Stock | 22 | 391 min |
| **cpu7 only C1E, other CPUs only C6** ([the workaround](../workaround/)), performance governor, same day | **0** | **680 min** |
| Stock beside it | 6 | 45 min |
| The workaround with `powersave` and energy preference `power`, two sessions | 0 | 450 min |
| cpu7 only C1E, other CPUs unrestricted (package awake) | 1 | froze after 12 min |
| C6 off + P-cores capped at 3.5GHz + cpu7 only C1E | 0 | 75 min |
| P-cores capped at 2.5GHz, C6 only | 0 | 150 min |
| `powersave` and energy preference `power`, no cpu7 limit | 0 | 115 min |
| BIOS: VRM low-power modes PS3 and PS4 off, same day | 4 | 35 min |
| Stock beside it | 2 | 14 min |
| **BIOS: microcode 0x43B** ([details](microcode-in-bios.md)) | **0** | **1,691 min** |

The 1,691 minutes include 787 without guests. Capping the P-cores at 2.5GHz costs about a third of single-core speed.

## First round (November 28-30)

I only ran most of these once, mostly without guests.

| Setup | Result |
|---|---|
| Stock, guests on | Froze at 2.8, 17.3, 3.3 and 3.3 min |
| Stock, no guests | Test program crashed on a [flipped address bit](bit-flips.md) at 10 min, kernel crash at 22 min |
| C6 off (C1E, C8, C10 allowed), guests on | Wrong result at 37 min, froze at 55 min |
| C6 off, no guests | Survived 60 min |
| `powersave` governor | Survived 60 min |
| P-cores capped at 4.0GHz | Froze after 42 s |
| P-cores capped at 3.5GHz | Survived 60 min. With guests, on another day, it froze at 7.7 min |
| P-cores capped at 2.5GHz | Survived 60 min |
| Only C1E allowed (like `intel_idle.max_cstate=2`) | Survived 40 min. I only ran it once, not enough to judge it |
| Only the E-cores running the test | Survived 60 min |
| Only the P-cores running the test | Froze at 3.5 min |
| One thread per P-core | Froze at 8.6 min |
| cpu7 kept busy | Survived 40 min |
| BIOS: VRM limits (IccMax 80A, TDC 43A, thresholds lowered) | Froze at 4 min |

## What the runs have in common

- It almost always needs package sleep. I only got one freeze with the package awake, when cpu7 was limited to C1E but the other cores could still use C8 and C10, so deep core sleep seems able to trigger it too. With those cores limited to C6, nothing froze. C1E on every core didn't freeze either, but that's the single 40-minute run.
- It needs a fast P-core right after the wake. Low caps and `powersave` survived, higher caps did not.
- Whenever I could tell which CPU stopped first, it was a P-core thread, never an E-core.
- There is no warning. Temperature, power, clocks and error counters looked normal up to the last sample.
- Uptime doesn't matter. The risk didn't grow with time since boot, so rebooting every day would not help.
