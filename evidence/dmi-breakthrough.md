# DMI ASPM: from PC3 to PC10

My CPU never slept deeper than PC3 because of one hidden BIOS setting, `DMI Link ASPM Control`. DMI is the link between the CPU and the chipset, and the factory setting is Disabled.

I measured this from a live Linux USB stick (SystemRescue, kernel 6.18), so nothing from my PVE install could interfere:

| DMI Link ASPM | Network | Deepest state | CPU package | Wall |
|---|---|---:|---:|---:|
| Disabled | links down | PC3 98.6% | 1.251W | 4.56W |
| **L1** | links down | **PC10 93.2%** | 0.094W | 3.29W |
| **L1** | one 2.5G link up | PC6 95.9% | 0.143W | 4.91W |

I compared the stored settings before and after, and only this one byte differed (`PchSetup` offset `0x517`). The chipset register at `0xFD882600` went from 0 to 8.

On the installed PVE 8 with no guests, the package then spent 48-70% of its time in PC6. Before, it never got past PC3. On PVE 9 I later got [87-91%](idle-power.md).

## Why we missed it at first

I already had ASPM on for the SSD and the network ports, and a long list of other settings made no difference. Claude Fable had read the BIOS code, found the function that reads the DMI setting, saw that it only applies to desktop chips, and ruled the setting out. Then GPT-6.3-Astra found another function that reads the same setting on mobile chips and writes it to the chipset. Just trying the setting would've taken five minutes.

DMI ASPM alone is probably not enough, because the SSD and the network links also have to be allowed to sleep. Set [all six](../bios/settings.md).
