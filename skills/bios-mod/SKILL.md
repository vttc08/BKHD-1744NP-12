---
name: bios-mod
description: Use when someone wants newer Intel microcode in the BIOS of their mini PC or wants to see its hidden BIOS menus, for example BKHD, CWWK, Topton or another Chinese board with an N100, N150, i3-1215U or i5 and an AMI Aptio BIOS. Also for random freezes that a microcode update in Linux does not fix, a CH341A or flashrom dump that should be modded, or a request like "make me a BIOS for my mini PC".
---

# Mod the BIOS of an Intel mini PC

You build a changed BIOS from the owner's **own** chip dump. A script does the change and refuses what it doesn't understand. Your part is to collect true inputs, explain the result and leave every write to the owner's decision.

A bad write means a board that doesn't start, and the only way back is a programmer with a clip and the owner's own backup.

## Rules

1. **Only a dump of the owner's own chip.** Not a vendor download, not someone else's dump, not a "same model" file from a forum. Those lack the owner's network addresses and settings, and may be for another board. The script can't tell, so ask where a file came from, and compare the BIOS name from `info` with the one from the chip or the mini PC.
2. **Never make up an input.** The Boot Guard value, the CPU and the second read come from the machine. If the owner can't get one, stop there. Copying `read1.bin` to `read2.bin` defeats the check that catches a loose clip, and so does calling the builder's code yourself with a made-up value.
3. **A refusal is an answer.** If the script prints `STOPPED`, tell the owner why. Don't patch the script, edit the dump by hand or switch to another tool to get past it.
4. **Never write to the chip unless the owner said yes to this exact file**, after you told them what hasn't been tested. "Make me a BIOS" is a yes to building, not to flashing.
5. **No write without a way back:** `read1.bin` stored on another computer, and a programmer with a clip that has already read this chip once.

| Thought | What is true |
|---|---|
| "All checks passed, so it is safe to flash" | The checks prove that only the intended bytes changed. They don't prove that this board starts with it. |
| "Boot Guard is nearly always off on these boards" | Then reading the register takes the owner ten seconds. |
| "The dump has no Boot Guard signature, so it is off" | The file can't show what the CPU enforces. Only the register does. |
| "The vendor file is for the same model" | The builder can't see that it isn't their chip. You have to ask where the file came from. |
| "They're in a hurry and accept the risk" | They can only accept a risk that you told them about. The fastest way back online is to take the clip off and start the unchanged board. |
| "I'll build it now and they can decide later" | Without the Boot Guard value there is no build. A file that lies around gets flashed. |

## Tools

The script is `scripts/biosmod.mjs` next to this file. It needs Node 20 and the rest of [the repo](https://github.com/vttc08/BKHD-1744NP-12). If only this folder was copied, clone the repo and set `BIOS_BUILDER` to its `docs/bios-builder` folder.

```bash
node scripts/biosmod.mjs info read1.bin
node scripts/biosmod.mjs compare read1.bin read2.bin
node scripts/biosmod.mjs build read1.bin read2.bin --out step1 --guard VALUE --microcode 06-be-00 --cpu 06-be-00
node scripts/biosmod.mjs build new1.bin new2.bin --out step2 --guard VALUE --menus
```

`VALUE` is what `rdmsr` prints on this mini PC, see step 2. `--microcode` and `--menus` work together too. `info` also shows what is in an Intel microcode file. The dump stays on the computer, so don't upload it anywhere either. It holds network addresses and serial numbers.

If the owner would rather click, the [BIOS Builder](https://vttc08.github.io/BKHD-1744NP-12/bios-builder/) does the same in the browser.

## Steps

### 1. Ask what they want and what they have

Which mini PC and CPU, what problem they want to solve, and whether they have a programmer. Be honest about what to expect:

- Microcode 0x43B stopped the freezes on **one** i3-1215U board (BKHD 1744NP-12). On an N100 or another CPU it is a normal update and may not fix a freeze.
- Before any flashing, the owner can try newer microcode from Linux (package `intel-microcode`). It's free and easy to undo. On that i3-1215U it did **not** stop the freezes, on other CPUs nobody has reported.
- Hidden menus fix nothing by themselves. They show the vendor's settings, some of them for power saving, see [settings.md](https://github.com/vttc08/BKHD-1744NP-12/blob/main/bios/settings.md). It's written for one board, so names and port numbers can differ.
- If the box freezes and can't be flashed yet, `intel_idle.max_cstate=1` on the Linux kernel command line stopped it on the i3-1215U. It uses clearly more power, and on an N100 or N150 nobody has reported trying it.
- Power saving and freezes pull in opposite directions. On that i3-1215U the freeze came from waking up out of deep sleep. If a box freezes, first get it stable, then turn on deeper sleep.
- AMD, Insyde and Phoenix BIOSes don't work with this.

### 2. Get the facts from the mini PC

On the mini PC in Linux, as root:

```bash
dmidecode -s bios-version
printf '%02x-%02x-%02x\n' $(awk -F: '/^cpu family|^model\t|^stepping/{print $2}' /proc/cpuinfo | head -3)   # the value for --cpu
grep -m1 microcode /proc/cpuinfo
modprobe msr; rdmsr -p 0 0x13a      # package msr-tools, the value for --guard
```

If it runs OPNsense, pfSense or Windows, start it from a Linux USB stick for this.

**If the case is already open and the box is needed soon:** read the chip twice (step 3), run `info`, take the clip off and start the unchanged board. Collect the facts while it runs and build then. If the owner has left, say first in your report that someone has to do this.

### 3. Read the chip twice

Box unplugged, clip on, on another computer:

```bash
flashrom -p ch341a_spi -r read1.bin
flashrom -p ch341a_spi -r read2.bin
```

The [programmer guide](https://vttc08.github.io/BKHD-1744NP-12/ch341a/) shows the wiring in 3D. Check the marking on the chip first: a 1.8V chip (often FW, DW or JW at the end) needs an adapter.

Run `compare`. Two reads with the clip of an unplugged board must be identical. If they aren't, reseat the clip and read again. Then run `info` and check that the BIOS version is the one from step 2. If it isn't, the dump is from another machine or another chip on the board.

### 4. Build

For microcode, get Intel's file with the name from `--cpu`: `https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/raw/main/intel-ucode/06-be-00`.

If the owner wants both changes, build only the microcode now and the menus on another day, unless they insist on one flash. If something goes wrong, they know which change it was. For the menus **read the chip again after the first flash**. Building them from the old reads would put the old microcode back.

`info` lists what the menus will show. Tell the owner which entries matter for their goal, the whole list is long.

### 5. Report

Give the owner `bios.bin`, `bios.layout` and `report.txt`, and tell them in a few lines:

- what changed, with the old and new microcode revision
- whether a changed copy of this BIOS has ever run on a real board (the `Flashed` line)
- where their backup is and how to write it back
- the write command, and that it is their decision

### 6. Flash and check, only after their yes

The [main guide](https://github.com/vttc08/BKHD-1744NP-12/blob/main/bios/README.md#3-flash) has both ways. With the programmer, box unplugged:

```bash
flashrom -p ch341a_spi -w bios.bin      # must end with VERIFIED
```

This writes the whole chip, so BIOS settings that were changed after `read1.bin` go back too.

If a write from Linux on the mini PC doesn't end with `VERIFIED`, **don't reboot or cut the power**. The running system doesn't need the chip, so write again or write `read1.bin` back.

After the start, `grep -m1 microcode /proc/cpuinfo` shows the new revision, and `dmesg | grep -i microcode` must not say that Linux updated it. Then do one cold start: shut down, unplug, plug in, start.

If the board doesn't start: unplug, clip on, `flashrom -p ch341a_spi -w read1.bin`.

## In the new menus

Leave these alone: anything with "Anti-Rollback SVN" (can't be undone, not even by flashing), "OverClocking Feature", voltages and current limits. On one board "Discard Changes and Exit" **saved** the changes, so use "Discard Changes and Reset".

## When the script stops

| Message | What to do |
|---|---|
| `the two reads differ at ...` | Bad contact. Reseat the clip, read both again. |
| `not the size of a flash chip`, `not a full read` | It's an update file or a partial read. Read the whole chip. |
| `Boot Guard is active`, `signed for Intel Boot Guard` | Stop. A changed BIOS will probably not start on this board. |
| `the new microcode needs ... bytes` | It doesn't fit. Other parts would have to move, which this tool doesn't do. |
| `has no microcode for ...` | Wrong CPU value, or the dump is from another machine. |
| `no AMI Setup program found`, `no hidden menus of the kind` | Microcode may still work. For menus, the guide has a [by-hand way](https://github.com/vttc08/BKHD-1744NP-12/blob/main/bios/README.md#hidden-menus) with UEFI Editor. It's untested on hardware. |
