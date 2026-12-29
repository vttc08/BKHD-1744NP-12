# Wrong results and flipped bits

This is why I blame the CPU and not Linux. A kernel or driver bug can freeze a machine, but it doesn't make `a * b + c` come out wrong. I caught something like that three times.

## 1. A wrong calculation (November 28)

`c6storm` repeats the same calculation after each wake-up and compares the result. After 37 minutes one P-core thread got:

```
got      c1e00002fa0a312f
expected c1e00002fa0a312d
```

That's one flipped bit. The box froze 17 minutes later.

## 2. A jump to the wrong address in the test program (November 28)

`c6storm` itself crashed while fetching an instruction. No virtual machine was running.

```
instruction pointer  0x402940
address fetched      0x002940
```

Again one bit, this time bit 22 (`0x400000`).

## 3. The same in the kernel (October 22)

The kernel crashed on a P-core thread (cpu3) in `intel_guest_get_msrs`, on kernel 6.17.13-2. From the crash dump:

```
instruction pointer  0xffffffff835150bb
address fetched      0xffffffff831150bb
```

Only bit 22 differs here too. The code at the instruction pointer was in memory and intact, so the CPU had no reason to fetch from the other address.

## Other crashes I'm less sure about

- **October 25**, cpu1: a similar kernel crash on 6.8.12-43, but the two addresses (`0xffffffff938c91b7` and `0xffffffffd79c0846`) differ in 12 bits. Going by the saved registers, the kernel may have been heading for an address that is 2 bits away, but that's a guess.
- **October 23**, cpu3: one corrected hardware error in the instruction cache (bank 0, status `0x8400004000050150`). Since it was corrected, it did no harm itself.
- **October 26**: a crash from reading address 0. It looks like an ordinary bad pointer, and I can't tie it to the rest.

## My conclusion

The wrong results came from P-cores, both in a test program and in the kernel, and on different kernels. Memtest found nothing. So I think it's the CPU, its microcode or its power delivery, and not software. I also think the freezes come from the same problem, but I can't prove it, because a frozen core leaves no record of what went wrong.
