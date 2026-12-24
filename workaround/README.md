# Workaround without flashing

`bkhd-idle-hold` keeps the CPU package awake and the cores out of their deepest idle states. cpu7 (an E-core) may only use the light idle state C1E. The other CPUs may only use C6.

It ran 1,130 minutes of [stress testing](../evidence/storm-runs.md) with 0 freezes. Without it, the same test froze the box after 18 minutes on average. It costs about 1.5 W at idle.

**Both halves are needed.** With only cpu7 limited and the other cores free to use C8 and C10, the box froze after 12 minutes, although the package never slept.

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

If it says a CPU has no idle state C6, there is probably an `intel_idle.max_cstate` limit on your kernel command line. Remove it and reboot.

Undo: `systemctl disable --now bkhd-idle-hold`.

On another CPU model, cpu7 may not be an E-core. `cat /sys/devices/cpu_atom/cpus` lists the E-cores. To hold a different one, add `Environment=HOLD=<number>` to the unit. Only the i3-1215U is tested.

## Simpler: a kernel parameter

`intel_idle.max_cstate=2` leaves only C1E on every core. It idled about 1 W higher than the script.

**Its stability is not properly tested.** It probably prevents the freeze, because the CPU package never sleeps, but I don't have enough data to confirm it. I was looking for a fix that still allowed PC3, so this one only got a single 40-minute stress run with all cores limited to C1E. It didn't freeze.

`max_cstate=1` also works, but my box then idled at 36 W.

## udev rule for the SK hynix BC901

[`85-bc901-ltr.rules`](85-bc901-ltr.rules) is a power fix, **not** a freeze fix. With firmware HPS2, this SSD reports a latency limit that held my CPU at package state PC2. The rule turns that report off, and the CPU then reaches PC3 and deeper. In one comparison that saved about 1.9 W at the wall.

Use it only when all of these are true:

- You already have the [BIOS fix](../bios/). The rule allows deeper package sleep, and package sleep triggers the freeze.
- Your SSD is `SK hynix BC901 HFS001TEJ9X108N` with firmware `HPS2` in the M.2 slot. The rule ignores everything else.
- `L1 Substates` for the SSD is left Disabled in the BIOS. With `L1.1 & L1.2` enabled you don't need the rule.

```bash
apt install pciutils
install -m 644 85-bc901-ltr.rules /etc/udev/rules.d/
update-initramfs -u
reboot
```

It has no effect while `bkhd-idle-hold` is active, because the package never sleeps then.
