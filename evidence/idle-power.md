# Idle power

I measured all of these on PVE 9 (kernel 7.0.14-34) with microcode 0x43B in the BIOS, all guests shut down and one 2.5G link up, unless noted. Each row is an average over about 2 to 5 minutes, and the plug reports in steps of 1.06W.

## Close to stock: ASPM off on the SSD and network controllers

DMI ASPM was at L1 here, which is not how the stock BIOS has it. The package still stayed at PC3, because the other links were awake.

| Setup | Wall | CPU package | Package state |
|---|---:|---:|---|
| Normal idle | **10.5W** | 3.14W | PC3 94% |
| [Workaround](../workaround/) (`powersave`) | **11.8W** | 3.63W | never sleeps |
| `intel_idle.max_cstate=2` | 12.7W | 3.88W | never sleeps |
| One E-core in a NOP loop | **18.2W** | 3.72W | never sleeps |
| One E-core in a PAUSE loop | 17.8W | 3.73W | never sleeps |

## All ASPM settings on

| Setup | Wall | CPU package | Package state |
|---|---:|---:|---|
| `intel_idle.max_cstate=1` | **36.2W** | 12.79W | never sleeps |
| `intel_idle.max_cstate=2` | 9.1W | 2.35W | never sleeps |
| `intel_idle.max_cstate=3` | 6.7W | 1.48W | PC3 93% |
| Workaround, `powersave` | 7.9W | 1.98W | never sleeps |
| Workaround, `performance` | 8.6W | 2.06W | never sleeps |
| **Normal idle, no workaround** | **5.6-6.1W** | 0.32-0.44W | PC6 87-91% |
| Same, 11 guests running | 7.9-8.3W | 1.95-2.07W | PC6 23-26% |

`max_cstate=1` uses so much because on this CPU it leaves no real idle state at all, the cores just poll.

## L1 Substates on the SSD

Three windows of 4 minutes, one after another, on December 21:

| Setting | Wall, mean | Wall, median |
|---|---:|---:|
| Disabled, with the BC901 udev rule | 5.61W | 5.30W |
| **L1.1 & L1.2**, no udev rule | 5.45W | 5.30W |
| Disabled again | 5.49W | 5.30W |

I can't measure any difference with this plug.

## All network links down

With L1.1 & L1.2 on the SSD and the four interfaces down, the box spent 87.8% of 150 seconds in PC10 and averaged **3.36W** at the wall (package 0.21W). The system SSD stayed mounted. With the link back up it went to 5.4W and PC6. Obviously a router with no network is useless, so I also tried [PC10 with a link up](pc10-with-ethernet.md).

## BC901 latency report

With the PCIe links held awake, turning off the SSD's latency report (the [udev rule](../workaround/)) moved the package from PC2 (97%) to PC3 (95%) and saved about 1.9W at the wall and 0.75W in the package.
