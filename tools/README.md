# c6storm

**This is made to freeze your machine.** Shut down your guests, unmount what you can, and make sure you can cut the power. An affected box needs a hard power cycle afterwards.

All CPUs go to sleep and wake together about 400 times a second. Right after each wake, every CPU runs heavy calculations with a known result. A stuck P-core freezes the box. A wrong result is printed as `MISCOMPARE`, a crash of the test program as `WORKER-EXIT`.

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

This is the "storm" in [the results](../evidence/storm-runs.md). Check the `STAT` line every 5 seconds:

- `w400` or so per CPU: the wake rate is right.
- `pc2` and `pc3` well above 0: the package really sleeps. In my runs they were about 27 % and 36 %. If they stay at 0, the test proves nothing.

**How long to run it.** With the original microcode and 8 containers running, my box froze about once per 18 minutes. Single runs froze anywhere from 19 seconds to 21 minutes in. Without guests it took longer, and once it ran 90 minutes with no freeze at all. So one quiet hour says little. Compare with a setup that still freezes on the same day.

A reboot undoes the settings. Without a reboot, write 0 to every `disable` file and set the governor back.
