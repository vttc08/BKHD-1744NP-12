# Idle power

All rows: PVE 9, kernel 7.0.14-34, microcode 0x43B in the BIOS, all guests shut down, one 2.5G link up unless noted. Averages over about 2 to 5 minutes. The plug reports in steps of 1.06 W.

## Close to stock: ASPM off on the SSD and network controllers

DMI ASPM was at L1 here, unlike in the stock BIOS. The package still stayed at PC3 because the other links were awake.

| Setup | Wall | CPU package | Package state |
|---|---:|---:|---|
| Normal idle | **10.5 W** | 3.14 W | PC3 94 % |
| [Workaround](../workaround/) (`powersave`) | **11.8 W** | 3.63 W | never sleeps |
| `intel_idle.max_cstate=2` | 12.7 W | 3.88 W | never sleeps |
| One E-core in a NOP loop | **18.2 W** | 3.72 W | never sleeps |
| One E-core in a PAUSE loop | 17.8 W | 3.73 W | never sleeps |

## All ASPM settings on

| Setup | Wall | CPU package | Package state |
|---|---:|---:|---|
| `intel_idle.max_cstate=1` | **36.2 W** | 12.79 W | never sleeps |
| `intel_idle.max_cstate=2` | 9.1 W | 2.35 W | never sleeps |
| `intel_idle.max_cstate=3` | 6.7 W | 1.48 W | PC3 93 % |
| Workaround, `powersave` | 7.9 W | 1.98 W | never sleeps |
| Workaround, `performance` | 8.6 W | 2.06 W | never sleeps |
| **Normal idle, no workaround** | **5.6-6.1 W** | 0.32-0.44 W | PC6 87-91 % |
| Same, 11 guests running | 7.9-8.3 W | 1.95-2.07 W | PC6 23-26 % |

`max_cstate=1` is so expensive because on this CPU it leaves no real idle state at all, only polling.

## L1 Substates on the SSD

Three windows of 4 minutes after each other, December 21:

| Setting | Wall, mean | Wall, median |
|---|---:|---:|
| Disabled, with the BC901 udev rule | 5.61 W | 5.30 W |
| **L1.1 & L1.2**, no udev rule | 5.45 W | 5.30 W |
| Disabled again | 5.49 W | 5.30 W |

No difference you could measure with this plug.

## All network links down

With L1.1 & L1.2 on the SSD and the four interfaces down, the box spent 87.8 % of 150 seconds in PC10 and averaged **3.36 W** at the wall (package 0.21 W). The system SSD stayed mounted. With the link back up it went to 5.4 W and PC6. That is of no use for a router, but it shows what the hardware can do. For PC10 with a link up, see [pc10-with-ethernet.md](pc10-with-ethernet.md).

## BC901 latency report

With the PCIe links held awake, turning off the SSD's latency report (the [udev rule](../workaround/)) moved the package from PC2 (97 %) to PC3 (95 %) and saved about 1.9 W at the wall and 0.75 W in the package.
