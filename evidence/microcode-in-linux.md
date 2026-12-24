# Microcode 0x43B loaded by Linux

**It did not help: 7 freezes in 29 hours of normal use.**

On October 27 I installed Debian's `intel-microcode` 3.20260227.1. After the reboot all 8 CPUs reported 0x43B. The BIOS still had 0x426, so Linux loaded the update during boot. The box ran PVE 9 with its normal guests, `intel_idle.max_cstate=3` and the performance governor. I kept changing kernels in that period.

| Start (UTC) | Hours up | Kernel | Ended by |
|---|---:|---|---|
| Oct 27 23:09 | 2.4 | 6.8.12-43 | **freeze** |
| Oct 28 01:33 | 3.1 | 6.8.12-43 | **freeze** |
| Oct 28 04:41 | 2.0 | 6.8.12-43 | planned reboot |
| Oct 28 06:43 | 3.3 | 6.2.16-20 | **freeze** |
| Oct 28 10:04 | 5.1 | 6.2.16-20 | **freeze** |
| Oct 28 15:09 | 0.8 | 6.2.16-20 | **freeze** |
| Oct 28 15:59 | 3.0 | 6.2.16-20 | planned reboot |
| Oct 28 19:03 | 1.8 | 6.2.16-20 | planned reboot |
| Oct 28 20:50 | 5.8 | 6.1.15-1 | **freeze** |
| Oct 29 02:38 | 0.6 | 6.2.16-20 | planned reboot |
| Oct 29 03:15 | 0.9 | 6.1.15-1 | **freeze** |
| Oct 29 04:10 | 0.1 | 6.1.15-1 | unknown |

That is one freeze per 4 hours. It is no better than the rest of October by any margin I would trust:

| Setup, normal use | Hours | Freezes | One per |
|---|---:|---:|---:|
| PVE 9, `max_cstate=1` | 3,148 | 0 | - |
| PVE 9, `max_cstate=3`, performance governor (includes the 29 hours above) | 237 | 81 | 2.9 h |
| PVE 8, all idle states, powersave governor | 701 | 17 | 41 h |

The same revision in the BIOS gave [0 freezes in 28 hours of stress testing](microcode-in-bios.md).

**How to tell the two apart.** `/proc/cpuinfo` shows 0x43b in both cases. If `dmesg | grep microcode` reports an early update from an older revision, Linux loaded it and the BIOS still has the old one.

Another owner reports the same with a Pentium Gold 8505 on a BKHD 1744NP: freezes at low load with microcode 0x43B. See [intel/crashlog issue 113](https://github.com/intel/crashlog/issues/113). Their BIOS is dated before 0x43B was built, so there too it must have come from the operating system. That last step is my reasoning, not something they wrote.
