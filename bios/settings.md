# BIOS settings for low idle power

These are hidden in the stock BIOS and show up with the [modified one](README.md). All six were Disabled on my box. **Fix the freeze first**: these settings let the CPU package sleep deeper, and package sleep triggers it.

## The six that matter

**Chipset > System Agent (SA) Configuration > PCI Express Configuration > PCI Express Root Port 1** (the NVMe slot)

- `ASPM`: **L1**

**Chipset > PCH-IO Configuration > PCI Express Configuration**

- `DMI Link ASPM Control`: **L1**. Without this one, the CPU never got past package state PC3. There is also a "DMI/OPI Configuration" menu on the SA side. That is not the one.
- `PCI Express Root Port 5`, `6`, `7` and `8` (the four network ports) > `ASPM`: **L1**

Result with guests off and one 2.5G link up: from 10.5 W to about 5.5 W at the wall. [Measurements](../evidence/idle-power.md)

## Optional

- **Root Port 1 > `L1 Substates`: L1.1 & L1.2.** No measurable saving while a network link is up. It was on in the 3.4 W measurement with all links down. It also replaces the [udev rule for the BC901](../workaround/).
- **Chipset > `Tcc Activation Offset`: 20 to 10.** The CPU then throttles at 90 °C instead of 80 °C. This is about speed under load, not idle power. My fanless box reached 91 °C and throttled within a 20 second all-core test.

Save with F10. In Linux, check with `lspci -vv | grep "LnkCtl:"`: the SSD and the network controllers should say `ASPM L1 Enabled`. `turbostat` should show `Pkg%pc6` with the box idle.

## Leave these alone

- **"Discard Changes and Exit" saved my changes.** It is one of the rows that the unlock makes visible. To leave without saving, use **"Discard Changes and Reset"**.
- **`OverClocking Feature`: keep Disabled.** Enabling it sends overclocking values to the CPU, including current limits of 1 A.
- **The two "Anti-Rollback SVN" items: never touch.** They can't be undone, not even by flashing.
- **`InterfaceType` under TPM 2.0:** leave as it is.
- Don't type in voltages or current limits. VRM settings [did not help](../evidence/storm-runs.md) against the freeze.
- Don't disable a root port. Root Port 1 is your SSD.

A CMOS reset puts the settings back to Disabled. The modified BIOS itself stays, so just set them again.
