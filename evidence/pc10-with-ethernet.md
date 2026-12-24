# PC10 with a network link up

**It works, but it isn't worth it for a router.** I left it off.

With a 2.5G link up, the package normally stops at PC6. The I226-V network controllers report how long they can wait for memory (LTR), and the chipset groups those reports as `SOUTHPORT_B`. On my box it asks for about 110 µs, which is too short for PC10. Linux can ignore that request:

```bash
grep SOUTHPORT_B /sys/kernel/debug/pmc_core/ltr_show    # find its line, the first one is number 0
echo 1 > /sys/kernel/debug/pmc_core/ltr_ignore          # it was number 1 on kernel 7.0, check yours
echo 1 > /sys/kernel/debug/pmc_core/ltr_restore         # undo (or reboot)
```

`ltr_restore` needs a recent kernel. The other settings were DMI L1, ASPM L1 on all links, and L1.1 & L1.2 on the SSD.

## Host only, guests off (December 19)

Three windows of 2 minutes on one boot, with pings and web requests to the box the whole time:

| `SOUTHPORT_B` | PC6 | PC10 | Wall, mean | Wall, median | Slowest ping |
|---|---:|---:|---:|---:|---:|
| Normal | 86 % | 0 % | 5.78 W | 5.30 W | 1.3 ms |
| **Ignored** | 1 % | **79 %** | 5.26 W | 5.30 W | **14.0 ms** |
| Normal again | 87 % | 0 % | 5.92 W | 5.30 W | 1.3 ms |

No ping was lost and the link stayed at 2.35 Gb/s in a throughput test. The mean fell by about 0.5 W, while the median did not move and the CPU package itself used slightly more. So the saving is at most half a watt.

## With OPNsense routing (December 19)

| `SOUTHPORT_B` | PC10 | Wall, mean | Routed pings above 5 ms |
|---|---:|---:|---:|
| Normal | 0 % | 6.55 W | 0 of 96 |
| Ignored | 2.9 % | 6.40 W | 30 of 96 |
| Ignored, Energy Efficient Ethernet requested | 2.0 % | 6.68 W | 33 of 96 |
| Normal, Energy Efficient Ethernet requested | 0 % | 6.69 W | 0 of 96 |

A single VM and light traffic are enough to lose nearly all PC10 time. A third of the routed pings (63 of 192) took longer than 5 ms, and no power was saved that the plug could show. Under steady traffic the package doesn't reach PC6 or deeper with either setting.

The request exists for a reason: the controller has a small receive buffer and has to empty it in time. Ignoring it could drop packets when a quiet link suddenly gets a burst. I saw no drops, but I did not test that case thoroughly.
