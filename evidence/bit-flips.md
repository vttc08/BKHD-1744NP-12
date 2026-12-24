# Wrong results and flipped bits

A kernel or driver bug can freeze a machine. It does not make `a * b + c` come out wrong. Three times I caught something that looks like the CPU itself going wrong.

## 1. A wrong calculation (November 28)

`c6storm` repeats the same calculation after each wake-up and compares the result. After 37 minutes one P-core thread got:

```
got      c1e00002fa0a312f
expected c1e00002fa0a312d
```

One bit differs. The box froze 17 minutes later.

## 2. A jump to the wrong address in the test program (November 28)

The program crashed while fetching an instruction. No virtual machine was running.

```
instruction pointer  0x402940
address fetched      0x002940
```

One bit differs (bit 22, `0x400000`).

## 3. The same in the kernel (October 22)

The kernel crashed on a P-core thread (cpu3) in `intel_guest_get_msrs`, on kernel 6.17.13-2. From the crash dump:

```
instruction pointer  0xffffffff835150bb
address fetched      0xffffffff831150bb
```

Again only bit 22 differs. The code at the instruction pointer was present in memory and intact, so there was no reason to fetch from the other address.

## What does not fit as neatly

- **October 25**, cpu1: a similar kernel crash on 6.8.12-43, but the two addresses (`0xffffffff938c91b7` and `0xffffffffd79c0846`) differ in 12 bits. An address the kernel could plausibly have been heading for is 2 bits away. That is a guess from the saved registers.
- **October 23**, cpu3: one corrected hardware error in the instruction cache (bank 0, status `0x8400004000050150`). It was corrected, so it did no harm itself.
- **October 26**: a crash from reading address 0. It looks like an ordinary bad pointer and I can't tie it to the rest.

## What this shows, and what not

Wrong results on P-cores, in a test program and in the kernel, across different kernels, point to the CPU, its microcode or its power delivery rather than to software. Memtest found nothing. That the freezes have the same origin is my conclusion: a frozen core leaves no record of what went wrong.
