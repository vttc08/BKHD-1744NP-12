# PC10 with a network link up

It works, but it's not worth it for a router, so I left it off.

With a 2.5G link up, the package normally stops at PC6. The I226-V network controllers report how long they can wait for memory (LTR), and the chipset groups those reports as `SOUTHPORT_B`. On my box it asks for about 110 µs, which is too short for PC10. You can tell Linux to ignore that request:

```bash
grep SOUTHPORT_B /sys/kernel/debug/pmc_core/ltr_show    # find its line, the first one is number 0
echo 1 > /sys/kernel/debug/pmc_core/ltr_ignore          # it was number 1 on kernel 7.0, check yours
echo 1 > /sys/kernel/debug/pmc_core/ltr_restore         # undo (or reboot)
```

`ltr_restore` needs a recent kernel. I also had DMI L1, ASPM L1 on all links, and L1.1 & L1.2 on the SSD.

## Host only, guests off (December 19)

Three windows of 2 minutes on the same boot. I kept sending pings and web requests to the box the whole time:

| `SOUTHPORT_B` | PC6 | PC10 | Wall, mean | Wall, median | Slowest ping |
|---|---:|---:|---:|---:|---:|
| Normal | 86% | 0% | 5.78W | 5.30W | 1.3ms |
| **Ignored** | 1% | **79%** | 5.26W | 5.30W | **14.0ms** |
| Normal again | 87% | 0% | 5.92W | 5.30W | 1.3ms |

I lost no pings, and a throughput test still got 2.35 Gb/s. The mean fell by about 0.5W, but the median didn't move and the CPU package itself used slightly more. So it saves half a watt at best.

## With OPNsense routing (December 19)

| `SOUTHPORT_B` | PC10 | Wall, mean | Routed pings above 5ms |
|---|---:|---:|---:|
| Normal | 0% | 6.55W | 0 of 96 |
| Ignored | 2.9% | 6.40W | 30 of 96 |
| Ignored, Energy Efficient Ethernet requested | 2.0% | 6.68W | 33 of 96 |
| Normal, Energy Efficient Ethernet requested | 0% | 6.69W | 0 of 96 |

With just one VM and light traffic, nearly all the PC10 time is gone. A third of the routed pings (63 of 192) took longer than 5ms, and the plug didn't show any savings. Under steady traffic the package doesn't reach PC6 or deeper with either setting.

The controller makes that request because it has a small receive buffer and has to empty it in time. If you ignore it, a quiet link that suddenly gets a burst could drop packets. I saw no drops, but I didn't test that thoroughly.
