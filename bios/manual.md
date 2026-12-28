# The same by hand, with other tools

The [BIOS Builder page](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/) does all of this for you. Use this page if the builder refuses your BIOS, or if you want to see how it works or check its result.

You need a [CH341A programmer](https://vttc08.github.io/BKHD-1744NP-12/ch341a/) and two equal reads of **your own** chip. Keep one copy on another computer. Never flash someone else's dump.

## 1. Is Boot Guard active?

On the mini PC, as root, with the package `msr-tools`:

```bash
modprobe msr; rdmsr -p 0 0x13a
```

Look at the last two characters (add zeros in front if there is only one). The last one must be even, and the one before it `0` or `8`. My box shows `1000000000`. With anything else Boot Guard may be active, and a changed BIOS will probably not start. Stop there.

## 2. Microcode

Tools: [MC Extractor](https://github.com/platomav/MCExtractor) and a hex editor such as HxD.

A BIOS often holds two copies of each microcode, and you must replace **both**. On the boards I looked at, each has free space behind it, so the new one fits over the old one and nothing else has to change.

1. Open your dump in MC Extractor. It lists every microcode with its CPUID, revision, size and **offset**. Write down the offsets for your CPU. On `GF1744NP12V11R004` they are `0xD91000` and `0xE91000`.
2. Get Intel's file for your CPU from [Intel's repo](https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/tree/main/intel-ucode). The name is family-model-stepping, for example `06-9a-04` for the i3-1215U and `06-be-00` for the N100. In Linux:

   ```bash
   printf '%02x-%02x-%02x\n' $(awk -F: '/^cpu family|^model\t|^stepping/{print $2}' /proc/cpuinfo | head -3)
   ```

3. Open that file in MC Extractor too. It splits it and saves the parts in its folder `Extracted/Intel`. Take the part with the **same CPUID and platform as in your dump**. For the i3-1215U that is `906A3` and `80`, although the CPU itself is a 906A4.
4. In the hex editor, go to the first offset in your dump. Behind the old microcode there must be only `FF` up to where the new one will end. **If there is anything else, stop.** The new one doesn't fit and other parts of the BIOS would have to move.
5. Paste the new microcode **over** the old one (overwrite, never insert). If it is shorter than the old one, fill the rest of the old one with `FF`.
6. Repeat at the second offset. Save as a new file. It must have exactly the same size as your dump.
7. Open the new file in MC Extractor. Both places must show the new revision. Then open it in [UEFITool](https://github.com/LongSoft/UEFITool/releases) (the "NE" version). The messages at the bottom must be the same as for your dump, apart from the new revision.

I did these steps on my dump, and the result is byte for byte what the builder makes with only the microcode chosen.

Older guides use [UBU](https://winraid.level1techs.com/t/tool-guide-news-uefi-bios-updater-ubu/30357) for this. It needs AMI's own tool MMTool, which is not free to share.

## 3. Hidden menus

The menus are in a program called Setup, which is packed inside the BIOS. Each entry can have a condition in front of it that hides it. Unhiding means changing those conditions, and then packing Setup again.

**I have not flashed anything made this way**, so take it as a starting point:

1. In the new UEFITool, search for the text `Setup` and extract the parts that the [UEFI Editor](https://github.com/BoringBoredom/UEFI-Editor) asks for. Its readme has the list. For the text version of the menus it needs [IFRExtractor-RS](https://github.com/LongSoft/IFRExtractor-RS).
2. In UEFI Editor (it runs in the browser), find the entry you want. Change its access level **or** remove its "suppress if" condition, not both at once. Change only what you need.
3. The new UEFITool can't write. Put the changed parts back with the old [UEFITool 0.28.0](https://github.com/LongSoft/UEFITool/releases/tag/0.28.0): search for the part, choose "Replace body" or "Replace as is" to match how you extracted it, and save.
4. Open both files in the new UEFITool. Look for new messages, and check that nothing else moved or disappeared. The old version is no longer maintained and has damaged some images.

## 4. Write and check

Use the programmer, as in the [guide](https://vttc08.github.io/BKHD-1744NP-12/ch341a/). The write must end with `VERIFIED`. After the first start:

```bash
grep -m1 microcode /proc/cpuinfo      # the new revision
dmesg | grep -i microcode             # must not say that Linux updated it from the old one
```

If the board doesn't start, write your own first read back.

## More to read

- [Win-Raid forum](https://winraid.level1techs.com/): the place where most BIOS mods are discussed, with [a guide for microcode](https://winraid.level1techs.com/t/32169) (marked as possibly outdated)
- [How the builder decides what to change](../docs/bios-builder/)
