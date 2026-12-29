# c6storm

**This is made to freeze your machine.** Shut down your guests, unmount what you can, and make sure you can cut the power. If your box is affected, you'll have to power cycle it afterwards.

It puts all CPUs to sleep and wakes them together about 400 times a second. Right after each wake, every CPU does heavy calculations where the result is already known. If a P-core gets stuck, the box freezes. A wrong result prints `MISCOMPARE`, and a crash of the test program prints `WORKER-EXIT`.

```bash
gcc -O2 -static -o c6storm c6storm.c -lm      # needs a CPU with AVX2 and FMA
modprobe msr                                  # for the pc2 / pc3 / pc6 figures

# performance governor, and only the idle state C6 on every CPU
for f in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do echo performance > $f; done
for s in /sys/devices/system/cpu/cpu*/cpuidle/state*; do
  grep -qx C6 $s/name && echo 0 > $s/disable || echo 1 > $s/disable
done

./c6storm -m s -S 100,20 -A 100 -b 0 -j 256 -M 64 -L 64
```

This is the "storm" in [my results](../evidence/storm-runs.md). It prints a `STAT` line every 5 seconds, check that

- `w400` or so shows per CPU, that's the wake rate
- `pc2` and `pc3` are well above 0, so the package really sleeps. I got about 27% and 36%. If they stay at 0, the test is useless.

**How long to run it.** With the original microcode and 8 containers running, my box froze about once per 18 minutes. Some runs froze after 19 seconds, others after 21 minutes. Without guests it took longer, and once it ran 90 minutes with no freeze at all. So one hour without a freeze doesn't tell you much, compare it with a setup that still freezes on the same day.

A reboot undoes the settings. To undo them without a reboot, write 0 to every `disable` file and set the governor back.
