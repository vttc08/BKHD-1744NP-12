# BIOS settings for low idle power

These are hidden in the stock BIOS and show up with the [modified one](README.md). All six were Disabled on my box. **Fix the freeze first.** These settings let the CPU package sleep deeper, and package sleep triggers it.

## The six that matter

**Chipset > System Agent (SA) Configuration > PCI Express Configuration > PCI Express Root Port 1** (the NVMe slot)

- `ASPM`: **L1**

**Chipset > PCH-IO Configuration > PCI Express Configuration**

- `DMI Link ASPM Control`: **L1**. Without this one, my CPU never got past PC3. There is also a "DMI/OPI Configuration" menu on the SA side, that's the wrong one.
- `PCI Express Root Port 5`, `6`, `7` and `8` (the four network ports) > `ASPM`: **L1**

With guests off and one 2.5G link up, this took my box from 10.5W to about 5.5W at the wall. [Measurements](../evidence/idle-power.md)

## Optional

- **Root Port 1 > `L1 Substates`: L1.1 & L1.2.** I couldn't measure any saving while a network link is up. It was on when I measured 3.4W with all links down. It also replaces the [udev rule for the BC901](../workaround/).
- **Chipset > `Tcc Activation Offset`: 20 to 10.** The CPU then throttles at 90°C instead of 80°C. This is for speed under load and does nothing for idle power. My fanless box reached 91°C and throttled within a 20 second all-core test.

Save with F10. To check in Linux

- `lspci -vv | grep "LnkCtl:"` should say `ASPM L1 Enabled` for the SSD and the network controllers
- `turbostat` should show `Pkg%pc6` when the box is idle

## Leave these alone

- **"Discard Changes and Exit" saved my changes.** The unlock makes this row visible. To leave without saving, use **"Discard Changes and Reset"**.
- **`OverClocking Feature`: keep Disabled.** Enabling it sends overclocking values to the CPU, including current limits of 1A.
- **The two "Anti-Rollback SVN" items: never touch.** They can't be undone, not even by flashing.
- **`InterfaceType` under TPM 2.0:** leave as it is.
- Don't type in voltages or current limits. I tried VRM settings against the freeze and they [did not help](../evidence/storm-runs.md).
- Don't disable a root port. Root Port 1 is your SSD.

A CMOS reset puts the settings back to Disabled. The modified BIOS stays, so you just have to set them again.
