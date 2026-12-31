# Make and flash your own BIOS

This puts newer Intel microcode into your BIOS and shows its hidden menus. You always start from a dump of **your own** chip.

## Which way is for you?

| Your mini PC | Use |
|---|---|
| **BKHD 1744NP-12 with the i3-1215U** and BIOS `GF1744NP12V11R004` | The [web builder](#web-builder), or the [Python script](make-bios.md) if you want more checks |
| **Any other mini PC with an Intel CPU and an AMI BIOS**, for example a BKHD or CWWK with an N100, N150 or i5 | The [web builder](#web-builder) |
| **The web builder refuses your BIOS** | [By hand](#by-hand), with free tools |

`dmidecode -s bios-version` in Linux shows your BIOS version. The web builder reads the layout from your dump, so your board doesn't have to be on a list. So far I've built images for [eight BIOS versions](../docs/bios-builder/#what-it-was-tested-with) from BKHD and CWWK, including ones for the i3-1215U, N100 and N150.

**What to expect**

- **Only my board has run these changes.** I flashed the microcode and the menus on two separate nights. I haven't flashed a file straight from the web builder on any board yet. All eight versions passed every check on a computer, but that doesn't prove your board will start. If you flash one, please [tell me how it went](https://github.com/vttc08/BKHD-1744NP-12/issues).
- **The microcode fixed the freezes on my i3-1215U.** On an N100 or another CPU it's a normal update and may not fix your freeze.
- All eight have power settings such as "DMI Link ASPM Control" in the hidden menus. I only measured [what they save](settings.md) on my board.

## Before you start

- **Have a CH341A programmer and a SOIC8 clip.** If the board doesn't start after a write, the clip is the only way back. See the [programmer guide](https://vttc08.github.io/BKHD-1744NP-12/ch341a/), and the [teardown](https://vttc08.github.io/BKHD-1744NP-12/teardown/) for how to reach the chip in the BKHD G31F case.
- **Check the marking on your BIOS chip.** The CH341A is for 3.3V chips. Chips for 1.8V, often with FW, DW or JW at the end of the name, need an adapter.
- **Never flash someone else's dump**, including mine. Don't use a vendor's update file in place of your own dump either.
- **Check Boot Guard.** If it's active, a changed BIOS will probably not start. On the mini PC, as root, with the package `msr-tools`:

  ```bash
  modprobe msr; rdmsr -p 0 0x13a
  ```

  The last character must be even, and the one before it `0` or `8`. My box shows `1000000000`. If you get anything else, stop here.

## 1. Read your chip twice

Unplug the mini PC, [connect the clip](https://vttc08.github.io/BKHD-1744NP-12/ch341a/#2) and run on another computer:

```bash
flashrom -p ch341a_spi -r read1.bin
flashrom -p ch341a_spi -r read2.bin
```

If flashrom finds more than one chip type, add `-c` with the one that matches the marking. **Keep `read1.bin` somewhere that is not the mini PC**, you need it if the board doesn't start.

<details><summary>Without the clip, from Linux on the mini PC</summary>

This works on my board, but other boards may block it. Still read the chip with the clip once before you flash. If your box freezes, keep the CPU awake first, see [workaround](../workaround/).

```bash
bkhd-idle-hold apply        # only on the BKHD 1744NP-12 with the i3-1215U
flashrom -p internal -r read1.bin
flashrom -p internal -r read2.bin
```

These two reads may differ, because the running system writes to the settings area and the management engine area. The builders compare everything else.

</details>

## 2. Build

### Web builder

**[Open the BIOS Builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/)**. You don't have to install anything, and your dump never leaves your computer.

1. Pick `read1.bin` and `read2.bin`. The page shows your BIOS version, the microcode in it and how many hidden menus it can show.
2. Tick **Update the microcode** and choose your CPU. The page tells you how to find its number and links to the right file from Intel. Download that file and pick it.
3. Tick **Show the hidden menus** if you want them. "What will appear" lists them. For smaller steps, flash the microcode first and the menus another day.
4. Paste the Boot Guard value from above and confirm that you have a backup.
5. Press **Build my BIOS**. If every check passes, you can download `bios.bin`, `bios.layout` and a report.

If something doesn't fit, you get no file and the page says why. [How it works](../docs/bios-builder/)

### By hand

Use this if the web builder refuses your BIOS, or if you want to check its result.

#### Microcode

You need [MC Extractor](https://github.com/platomav/MCExtractor) and a hex editor such as HxD. A BIOS often holds two copies of each microcode, and you must replace **both**. On the eight BIOS versions I looked at, each copy has free space behind it, so the new one fits over the old one and nothing else has to change.

1. Open your dump in MC Extractor. It lists every microcode with its CPUID, revision, size and **offset**. Write down the offsets for your CPU. On `GF1744NP12V11R004` they are `0xD91000` and `0xE91000`.
2. Get Intel's file for your CPU from [Intel's repo](https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/tree/main/intel-ucode). The name is family-model-stepping, eg. `06-9a-04` for the i3-1215U and `06-be-00` for the N100. In Linux:

   ```bash
   printf '%02x-%02x-%02x\n' $(awk -F: '/^cpu family|^model\t|^stepping/{print $2}' /proc/cpuinfo | head -3)
   ```

3. Open that file in MC Extractor too. It splits it and saves the parts in its folder `Extracted/Intel`. Take the part with the **same CPUID and platform as in your dump**. For the i3-1215U that is `906A3` and `80`, although the CPU itself is a 906A4.
4. In the hex editor, go to the first offset in your dump. Behind the old microcode there must be only `FF` up to where the new one will end. **If there is anything else, stop.** The new one doesn't fit and other parts of the BIOS would have to move.
5. Paste the new microcode **over** the old one (overwrite, never insert). If it's shorter than the old one, fill the rest of the old one with `FF`.
6. Repeat at the second offset. Save as a new file. It must have exactly the same size as your dump.
7. Open the new file in MC Extractor. Both places must show the new revision. Then open it in [UEFITool](https://github.com/LongSoft/UEFITool/releases) (the "NE" version). The messages at the bottom must be the same as for your dump, apart from the new revision.

Doing this by hand on my dump gives the same file, byte for byte, as the builder with only the microcode chosen.

Older guides use [UBU](https://winraid.level1techs.com/t/tool-guide-news-uefi-bios-updater-ubu/30357) for this. It needs AMI's own tool MMTool, which is not free to share.

#### Hidden menus

The menus are in a program called Setup, which is packed inside the BIOS. An entry is hidden by a condition in front of it. To show it, you change the condition and pack Setup again.

**I have not flashed anything made this way**, so treat it as a starting point:

1. In the new UEFITool, search for the text `Setup` and extract the parts that the [UEFI Editor](https://github.com/BoringBoredom/UEFI-Editor) asks for. Its readme has the list. For the text version of the menus it needs [IFRExtractor-RS](https://github.com/LongSoft/IFRExtractor-RS).
2. In UEFI Editor (it runs in the browser), find the entry you want. Change its access level **or** remove its "suppress if" condition, not both at once. Change only what you need.
3. The new UEFITool can't write. Put the changed parts back with the old [UEFITool 0.28.0](https://github.com/LongSoft/UEFITool/releases/tag/0.28.0): search for the part, choose "Replace body" or "Replace as is" to match how you extracted it, and save.
4. Open both files in the new UEFITool. Look for new messages, and check that nothing else moved or disappeared. The old version is no longer maintained and has damaged some images.

### Python script

Only for `GF1744NP12V11R004`: [make-bios.md](make-bios.md).

## 3. Flash

With the programmer ([last step of the guide](https://vttc08.github.io/BKHD-1744NP-12/ch341a/#8)), power unplugged:

```bash
flashrom -p ch341a_spi -w bios.bin
```

It must end with `VERIFIED`. Then take the clip off and [close the case](https://vttc08.github.io/BKHD-1744NP-12/teardown/#8).

<details><summary>Without the clip, from Linux on the mini PC</summary>

This is how I wrote my chip, from PVE 8 (kernel 6.1). On PVE 9 (kernel 7.0) I've only read it. Other boards may block it. Have the clip within reach.

Copy `bios.bin` and `bios.layout` to the mini PC and shut down your guests. Then, as root:

```bash
bkhd-idle-hold status       # only on the BKHD 1744NP-12: must show C1E for cpu7, or a freeze can hit during the write
flashrom -p internal -l bios.layout -i r0 -i r1 -i r2 -i r3 -N -w bios.bin
```

- Use one `-i` for each line in `bios.layout`. The web builder shows the exact command. If you built it by hand there is no layout file, so use the programmer.
- This writes only the changed regions. Your settings, the network controllers' data and the management engine stay as they are.
- **If it does not end with `VERIFIED`, don't reboot or cut the power.** The running system doesn't need the chip, so you can write again, or write `read1.bin` back with the same command.

</details>

## 4. Check

After the first start:

```bash
grep -m1 microcode /proc/cpuinfo      # the new revision, 0x43b on the i3-1215U
dmesg | grep -i microcode             # must not say that Linux updated it from the old one
```

If Linux still updates the microcode, the chip has the old one. On my board that means the freeze is not fixed, even though `/proc/cpuinfo` shows 0x43b, see [this test](../evidence/microcode-in-linux.md).

Also do one cold start: shut down, unplug, plug in, start. On the BKHD 1744NP-12 you can then remove the workaround (`systemctl disable --now bkhd-idle-hold`) and set up the [power settings](settings.md).

**In the new menus, leave these alone:** anything with "Anti-Rollback SVN" (can't be undone, not even by flashing), "OverClocking Feature", voltages and current limits. On my board "Discard Changes and Exit" **saved** the changes, use "Discard Changes and Reset" instead.

A BIOS update from the vendor, or writing back an old backup, brings back the old microcode.

## If the board does not start

Unplug it, clip on, and write your own first read back:

```bash
flashrom -p ch341a_spi -w read1.bin
```

## More to read

- [Skills for AI agents](../skills/): if you use Claude Code or Codex, `bios-mod` takes it through this guide
- [BIOS simulator](https://vttc08.github.io/BKHD-1744NP-12/bios-simulator/): click through the stock and unlocked menus of the BKHD 1744NP-12
- [Win-Raid forum](https://winraid.level1techs.com/): most BIOS modding is discussed here, they have [a guide for microcode](https://winraid.level1techs.com/t/32169) (marked as possibly outdated)
