# DMI ASPM: from PC3 to PC10

**One hidden BIOS setting kept the CPU from sleeping deeper than PC3: `DMI Link ASPM Control`.** DMI is the link between the CPU and the chipset. The factory setting is Disabled.

Measured from a live Linux USB stick (SystemRescue, kernel 6.18), so that nothing from the installed system could interfere:

| DMI Link ASPM | Network | Deepest state | CPU package | Wall |
|---|---|---:|---:|---:|
| Disabled | links down | PC3 98.6 % | 1.251 W | 4.56 W |
| **L1** | links down | **PC10 93.2 %** | 0.094 W | 3.29 W |
| **L1** | one 2.5G link up | PC6 95.9 % | 0.143 W | 4.91 W |

I compared the stored settings before and after: only this one byte differed (`PchSetup` offset `0x517`). The chipset register at `0xFD882600` went from 0 to 8.

On the installed PVE 8 with no guests, the package then spent 48-70 % of its time in PC6, where it had never got past PC3 before. [Later figures from PVE 9](idle-power.md) are 87-91 %.

## Why it was missed at first

By then, ASPM for the SSD and the network ports was already on, and a long list of other settings had made no difference. An earlier review of the BIOS code found the function that reads the DMI setting, saw that it only applies to desktop chips, and ruled the setting out. A second pass found another function that reads the same setting on mobile chips and writes it to the chipset. The lesson: find every place that reads a setting before you rule it out. Trying it would have taken five minutes.

DMI ASPM alone is probably not enough. The SSD and the network links also have to be allowed to sleep, so set [all six](../bios/settings.md).
