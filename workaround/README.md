# Workaround without flashing

`bkhd-idle-hold` keeps the CPU package awake and the cores out of their deepest idle states. cpu7 (an E-core) can only use the light idle state C1E, and the other CPUs can only use C6.

I ran it for 1,130 minutes of [stress testing](../evidence/storm-runs.md) with 0 freezes. Without it, the same test froze the box after 18 minutes on average. It costs about 1.5W at idle.

**You need both halves.** When I only limited cpu7 and left C8 and C10 on for the other cores, the box froze after 12 minutes, even though the package never slept.

## Install

As root, from this folder:

```bash
install -m 755 bkhd-idle-hold /usr/local/sbin/
install -m 644 bkhd-idle-hold.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now bkhd-idle-hold
bkhd-idle-hold status
```

`status` should show `C1E` for cpu7 and `C6` for all others:

```
cpu0: C6
...
cpu7: C1E
```

If it says a CPU has no idle state C6, you probably have an `intel_idle.max_cstate` limit on the kernel command line. Remove it and reboot.

To undo it: `systemctl disable --now bkhd-idle-hold`.

I only tested the i3-1215U. On another CPU, cpu7 may not be an E-core.
- `cat /sys/devices/cpu_atom/cpus` lists the E-cores
- to hold a different one, add `Environment=HOLD=<number>` to the unit

## Simpler: a kernel parameter

`intel_idle.max_cstate=2` leaves only C1E on every core. It idled about 1W higher than the script.

**I haven't properly tested its stability.** It probably prevents the freeze, because the CPU package never sleeps, but I don't have enough data to confirm it. I wanted a fix that still allowed PC3, so this one only got a single 40-minute stress run with all cores limited to C1E. It didn't freeze.

`max_cstate=1` also works, but then my box idled at 36W.

## udev rule for the SK hynix BC901

[`85-bc901-ltr.rules`](85-bc901-ltr.rules) is for power, it does **not** fix the freeze. With firmware HPS2, this SSD reports a latency limit that kept my CPU at package state PC2. The rule turns that report off, so the CPU can reach PC3 and deeper. In one comparison it saved about 1.9W at the wall.

Only use it when

- you already have the [BIOS fix](../bios/), because the rule allows deeper package sleep and that triggers the freeze
- your SSD is `SK hynix BC901 HFS001TEJ9X108N` with firmware `HPS2` in the M.2 slot, the rule ignores everything else
- `L1 Substates` for the SSD is still Disabled in the BIOS, with `L1.1 & L1.2` you don't need the rule

```bash
apt install pciutils
install -m 644 85-bc901-ltr.rules /etc/udev/rules.d/
update-initramfs -u
reboot
```

It does nothing while `bkhd-idle-hold` is active, because the package never sleeps.
