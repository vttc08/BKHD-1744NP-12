// c6storm: drive every CPU through deep-idle entry/exit at a high rate and run
// self-checking code immediately after each wake.
//
// One pinned worker process per CPU. Each cycle: block (timer, synchronized
// timer, or cross-CPU eventfd wake), then for burst_us run
//   - a JIT chain that jumps through thousands of distinct 4K code pages
//     (cold instruction fetch + iTLB walks right after the core's caches and
//     TLBs were flushed by C6), checked against a value computed in C,
//   - an AVX2 integer kernel (current step right after wake), checked against
//     a scalar reference.
// Faults (SIGILL/SIGSEGV/SIGBUS/SIGFPE/SIGTRAP) and miscompares are recorded
// with CPU and RIP, the worker is respawned. Each worker also sends a UDP
// heartbeat so an off-host receiver can tell which CPU went silent first.
//
// Build: gcc -O2 -static -o c6storm c6storm.c -lm
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <immintrin.h>
#include <netinet/in.h>
#include <poll.h>
#include <sched.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <time.h>
#include <ucontext.h>
#include <unistd.h>

#define MAXCPU 64

struct stat_s {
    volatile uint64_t iters, wakes, jit_runs, miscompare, faults, respawns, hb_seq;
    volatile uint64_t last_sig, last_addr, last_rip, last_iter;
    volatile uint8_t last_code[16];
    volatile uint64_t mis_kind, mis_got, mis_exp, memerr, memprobes;
    char pad[64];
};

static struct stat_s *st;          // shared, indexed by cpu
static int efd[MAXCPU];
static int cpus[MAXCPU], ncpu;
static long min_us = 200, max_us = 3000, burst_us = 300, hb_ms = 100;
static int jit_pages = 2048;
static char mode = 't';            // t independent timer, s synchronized, r ring (cross-CPU wake)
static struct sockaddr_in dst;
static int have_dst, usock = -1;
static int mycpu = -1;
static long sync_slot_us = 100, sync_mod = 10;
static int mem_mb = 0, mem_lines = 256;
static long burn_us = 0; static uint64_t burn_expect;
static uint64_t *mbuf, mseed; static size_t mwords;

static uint64_t now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ull + ts.tv_nsec;
}

static uint64_t rng_s;
static uint64_t rng(void) {            // xorshift64*
    rng_s ^= rng_s >> 12; rng_s ^= rng_s << 25; rng_s ^= rng_s >> 27;
    return rng_s * 0x2545F4914F6CDD1Dull;
}

static void udp(const char *fmt, ...) {
    if (!have_dst) return;
    char b[400];
    va_list ap;
    va_start(ap, fmt);
    int n = vsnprintf(b, sizeof b, fmt, ap);
    va_end(ap);
    if (n > 0) sendto(usock, b, n > (int)sizeof b ? (int)sizeof b : n, MSG_DONTWAIT, (struct sockaddr *)&dst, sizeof dst);
}

// ---------------- JIT chain ----------------
static uint8_t *jit;
static uint64_t jit_expect, jit_seed;
typedef uint64_t (*jitfn)(void);

static uint64_t rol64(uint64_t x, int k) { return (x << k) | (x >> (64 - k)); }

static void jit_build(void) {
    size_t len = ((size_t)jit_pages + 2) * 4096;
    jit = mmap(NULL, len, PROT_READ | PROT_WRITE | PROT_EXEC, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (jit == MAP_FAILED) { perror("mmap jit"); _exit(3); }
    madvise(jit, len, MADV_NOHUGEPAGE);
    memset(jit, 0xCC, len);                       // int3 everywhere else
    int *perm = malloc(sizeof(int) * jit_pages);
    for (int i = 0; i < jit_pages; i++) perm[i] = i + 1;   // page 0 holds the entry stub
    for (int i = jit_pages - 1; i > 0; i--) { int j = rng() % (i + 1); int t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    uint8_t **blk = malloc(sizeof(uint8_t *) * jit_pages);
    for (int i = 0; i < jit_pages; i++) blk[i] = jit + (size_t)perm[i] * 4096 + 32 + rng() % (4090 - 32);
    jit_seed = rng();
    uint64_t x = jit_seed;
    uint8_t *p = jit;                             // stub: mov rax, seed ; jmp blk[0]
    *p++ = 0x48; *p++ = 0xB8; memcpy(p, &jit_seed, 8); p += 8;
    *p++ = 0xE9; int32_t rel = (int32_t)(blk[0] - (p + 4)); memcpy(p, &rel, 4);
    for (int i = 0; i < jit_pages; i++) {
        int32_t a = (int32_t)rng(), b = (int32_t)rng();
        int k = 1 + rng() % 63;
        p = blk[i];
        *p++ = 0x48; *p++ = 0x05; memcpy(p, &a, 4); p += 4;        // add rax, imm32
        *p++ = 0x48; *p++ = 0xC1; *p++ = 0xC0; *p++ = (uint8_t)k;  // rol rax, k
        *p++ = 0x48; *p++ = 0x35; memcpy(p, &b, 4); p += 4;        // xor rax, imm32
        if (i + 1 < jit_pages) { *p++ = 0xE9; rel = (int32_t)(blk[i + 1] - (p + 4)); memcpy(p, &rel, 4); }
        else *p++ = 0xC3;
        x += (uint64_t)(int64_t)a; x = rol64(x, k); x ^= (uint64_t)(int64_t)b;
    }
    jit_expect = x;
    free(perm); free(blk);
}

// ---------------- AVX2 kernel ----------------
#define NBUF 2048
static uint32_t abuf[NBUF] __attribute__((aligned(64)));
static uint64_t avx_expect;

__attribute__((optimize("no-tree-vectorize"), noinline))
static uint64_t ref_kernel(int rounds) {
    uint32_t acc[8];
    for (int l = 0; l < 8; l++) acc[l] = 0x9E3779B9u * (l + 1);
    for (int r = 0; r < rounds; r++)
        for (int i = 0; i < NBUF; i += 8)
            for (int l = 0; l < 8; l++) {
                uint32_t v = acc[l] * 0x85EBCA6Bu + abuf[i + l];
                acc[l] = v ^ (v >> 13);
            }
    uint64_t h = 0;
    for (int l = 0; l < 8; l++) h = h * 0x100000001B3ull + acc[l];
    return h;
}

__attribute__((target("avx2"), noinline))
static uint64_t avx_kernel(int rounds) {
    uint32_t init[8] __attribute__((aligned(32)));
    for (int l = 0; l < 8; l++) init[l] = 0x9E3779B9u * (l + 1);
    __m256i acc = _mm256_load_si256((const __m256i *)init);
    const __m256i k = _mm256_set1_epi32((int)0x85EBCA6Bu);
    for (int r = 0; r < rounds; r++)
        for (int i = 0; i < NBUF; i += 8) {
            __m256i v = _mm256_add_epi32(_mm256_mullo_epi32(acc, k), _mm256_load_si256((const __m256i *)&abuf[i]));
            acc = _mm256_xor_si256(v, _mm256_srli_epi32(v, 13));
        }
    uint32_t out[8] __attribute__((aligned(32)));
    _mm256_store_si256((__m256i *)out, acc);
    uint64_t h = 0;
    for (int l = 0; l < 8; l++) h = h * 0x100000001B3ull + out[l];
    return h;
}



// ---------------- current-step burner ----------------
// Eight independent FMA chains saturate both FMA ports: the largest current step a core can make.
// The result is bit-exact reproducible, so it doubles as a datapath check.
__attribute__((target("avx2,fma"), noinline))
static uint64_t burner(uint64_t iters) {
    __m256d a0 = _mm256_set1_pd(1.0000001), a1 = _mm256_set1_pd(1.0000002), a2 = _mm256_set1_pd(1.0000003), a3 = _mm256_set1_pd(1.0000004);
    __m256d a4 = _mm256_set1_pd(1.0000005), a5 = _mm256_set1_pd(1.0000006), a6 = _mm256_set1_pd(1.0000007), a7 = _mm256_set1_pd(1.0000008);
    const __m256d m = _mm256_set1_pd(0.9999999), c = _mm256_set1_pd(1e-7);
    for (uint64_t i = 0; i < iters; i++) {
        a0 = _mm256_fmadd_pd(a0, m, c); a1 = _mm256_fmadd_pd(a1, m, c); a2 = _mm256_fmadd_pd(a2, m, c); a3 = _mm256_fmadd_pd(a3, m, c);
        a4 = _mm256_fmadd_pd(a4, m, c); a5 = _mm256_fmadd_pd(a5, m, c); a6 = _mm256_fmadd_pd(a6, m, c); a7 = _mm256_fmadd_pd(a7, m, c);
    }
    __m256d t = _mm256_add_pd(_mm256_add_pd(_mm256_add_pd(a0, a1), _mm256_add_pd(a2, a3)), _mm256_add_pd(_mm256_add_pd(a4, a5), _mm256_add_pd(a6, a7)));
    uint64_t out[4]; _mm256_storeu_si256((__m256i *)out, _mm256_castpd_si256(t));
    return out[0] ^ (out[1] << 1) ^ (out[2] << 2) ^ (out[3] << 3);
}

// ---------------- DRAM read-back probe ----------------
// A buffer far larger than the L3 holds a position-dependent pattern. Right after each wake we read
// random cache lines of it (almost all served from DRAM) and compare with the recomputed pattern.
static uint64_t mix64(uint64_t z);
static uint64_t virt_to_phys(void *va) {
    int fd = open("/proc/self/pagemap", O_RDONLY); if (fd < 0) return 0;
    uint64_t e = 0; off_t off = ((uintptr_t)va / 4096) * 8;
    if (pread(fd, &e, 8, off) != 8) e = 0;
    close(fd);
    return (e & (1ull << 63)) ? ((e & ((1ull << 55) - 1)) * 4096 + ((uintptr_t)va & 4095)) : 0;
}
static void mem_build(void) {
    if (!mem_mb) return;
    size_t len = (size_t)mem_mb << 20;
    mbuf = mmap(NULL, len, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (mbuf == MAP_FAILED) { perror("mmap mem"); _exit(4); }
    madvise(mbuf, len, MADV_NOHUGEPAGE);
    mwords = len / 8; mseed = rng();
    for (size_t i = 0; i < mwords; i++) mbuf[i] = mix64(mseed + i);
}
__attribute__((noinline)) static void mem_error(size_t idx, uint64_t got, uint64_t exp) {
    struct stat_s *s = &st[mycpu];
    volatile uint64_t *p = &mbuf[idx];
    uint64_t r0 = *p;                       // second read through the cache
    _mm_clflush((void *)p); _mm_mfence();
    uint64_t r1 = *p;                       // read after flushing the line: what DRAM holds now
    s->memerr++;
    udp("MEMERR cpu=%d va=%p phys=%llx got=%016llx exp=%016llx xor=%016llx reread_cached=%016llx reread_flushed=%016llx kind=%s iter=%llu\n",
        mycpu, (void *)p, (unsigned long long)virt_to_phys((void *)p), (unsigned long long)got, (unsigned long long)exp,
        (unsigned long long)(got ^ exp), (unsigned long long)r0, (unsigned long long)r1,
        r1 == exp ? (r0 == exp ? "transient-read" : "cached-garbage") : "stored-corruption", (unsigned long long)s->iters);
    if (r1 != exp) *p = exp;
}
static inline void mem_probe(void) {
    if (!mem_mb) return;
    size_t nlines = mwords / 8;
    for (int k = 0; k < mem_lines; k++) {
        size_t i = (rng() % nlines) * 8;
        for (int j = 0; j < 8; j++) { uint64_t g = mbuf[i + j], e = mix64(mseed + i + j); if (__builtin_expect(g != e, 0)) mem_error(i + j, g, e); }
    }
    st[mycpu].memprobes += mem_lines;
}

// ---------------- fault handling ----------------
static void on_fault(int sig, siginfo_t *si, void *ucv) {
    ucontext_t *uc = ucv;
    uint64_t rip = uc->uc_mcontext.gregs[REG_RIP];
    struct stat_s *s = &st[mycpu];
    s->last_sig = sig; s->last_addr = (uint64_t)si->si_addr; s->last_rip = rip; s->last_iter = s->iters;
    for (int i = 0; i < 16; i++) s->last_code[i] = 0;
    // code bytes as seen through the data path (may itself fault for wild RIP; only read inside our JIT/text)
    if ((rip >= (uint64_t)jit && rip < (uint64_t)jit + ((size_t)jit_pages + 2) * 4096 - 16))
        for (int i = 0; i < 16; i++) s->last_code[i] = ((uint8_t *)rip)[i];
    s->faults++;
    udp("FAULT cpu=%d sig=%d code=%d addr=%llx rip=%llx jit=%llx-%llx iter=%llu bytes=%02x%02x%02x%02x%02x%02x%02x%02x\n",
        mycpu, sig, si->si_code, (unsigned long long)si->si_addr, (unsigned long long)rip,
        (unsigned long long)jit, (unsigned long long)jit + ((size_t)jit_pages + 2) * 4096,
        (unsigned long long)s->iters, s->last_code[0], s->last_code[1], s->last_code[2], s->last_code[3],
        s->last_code[4], s->last_code[5], s->last_code[6], s->last_code[7]);
    _exit(100 + sig);
}

static void miscompare(int kind, uint64_t got, uint64_t exp) {
    struct stat_s *s = &st[mycpu];
    s->mis_kind = kind; s->mis_got = got; s->mis_exp = exp; s->miscompare++;
    udp("MISCOMPARE cpu=%d kind=%s got=%llx exp=%llx xor=%llx iter=%llu\n", mycpu, kind == 2 ? "fma" : kind ? "avx" : "jit",
        (unsigned long long)got, (unsigned long long)exp, (unsigned long long)(got ^ exp), (unsigned long long)s->iters);
}

// ---------------- worker ----------------
static uint64_t mix64(uint64_t z) { z ^= z >> 33; z *= 0xff51afd7ed558ccdull; z ^= z >> 33; z *= 0xc4ceb9fe1a85ec53ull; return z ^ (z >> 33); }

static void do_block(void) {
    if (mode == 'b') return;        // busy victim: never idles, checks continuously
    if (mode == 's') {             // all CPUs wake at the same pseudo-random slot boundaries
        uint64_t slot_ns = (uint64_t)sync_slot_us * 1000, t = now_ns() / slot_ns + 1;
        while (mix64(t) % (uint64_t)sync_mod) t++;
        struct timespec ts = { .tv_sec = (t * slot_ns) / 1000000000ull, .tv_nsec = (t * slot_ns) % 1000000000ull };
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &ts, NULL);
        return;
    }
    // log-uniform sleep in [min_us, max_us]
    double u = (double)(rng() >> 11) / 9007199254740992.0, lo = (double)min_us, hi = (double)max_us;
    double us = lo; { double r = hi / lo, f = 1.0; int n = 40; double x = u; /* r^u via exp/log-free loop */
        // pow without libm: r^u = exp(u*ln r); use repeated square-root approximation
        double base = r; f = 1.0; for (int i = 0; i < n; i++) { x *= 2; base = __builtin_sqrt(base); if (x >= 1.0) { f *= base; x -= 1.0; } }
        us = lo * f; }
    uint64_t ns = (uint64_t)(us * 1000.0);
    if (mode == 'r') {
        int tgt = cpus[rng() % ncpu];
        uint64_t one = 1;
        if (tgt != mycpu) (void)!write(efd[tgt], &one, 8);
        struct pollfd pf = { .fd = efd[mycpu], .events = POLLIN };
        struct timespec ts = { .tv_sec = ns / 1000000000ull, .tv_nsec = ns % 1000000000ull };
        if (ppoll(&pf, 1, &ts, NULL) > 0) { uint64_t v; (void)!read(efd[mycpu], &v, 8); }
        return;
    }
    struct timespec ts = { .tv_sec = ns / 1000000000ull, .tv_nsec = ns % 1000000000ull };
    clock_nanosleep(CLOCK_MONOTONIC, 0, &ts, NULL);
}

static void worker(int cpu) {
    mycpu = cpu;
    cpu_set_t set; CPU_ZERO(&set); CPU_SET(cpu, &set);
    if (sched_setaffinity(0, sizeof set, &set)) { perror("affinity"); _exit(2); }
    rng_s = 0x9E3779B97F4A7C15ull ^ ((uint64_t)cpu << 32) ^ now_ns() ^ ((uint64_t)getpid() << 16);
    if (have_dst) usock = socket(AF_INET, SOCK_DGRAM, 0);
    static uint8_t altstack[65536];
    stack_t ss = { .ss_sp = altstack, .ss_size = sizeof altstack };
    sigaltstack(&ss, NULL);
    struct sigaction sa; memset(&sa, 0, sizeof sa);
    sa.sa_sigaction = on_fault; sa.sa_flags = SA_SIGINFO | SA_ONSTACK;
    int sigs[] = { SIGILL, SIGSEGV, SIGBUS, SIGFPE, SIGTRAP };
    for (unsigned i = 0; i < sizeof sigs / sizeof *sigs; i++) sigaction(sigs[i], &sa, NULL);
    jit_build();
    mem_build();
    for (int i = 0; i < NBUF; i++) abuf[i] = (uint32_t)rng();
    avx_expect = ref_kernel(4);
    if (burn_us) burn_expect = burner((uint64_t)burn_us * 1000);
    struct stat_s *s = &st[cpu];
    uint64_t next_hb = 0;
    jitfn f = (jitfn)jit;
    for (;;) {
        do_block();
        uint64_t t0 = now_ns();
        s->wakes++;
        if (burn_us) { uint64_t b = burner((uint64_t)burn_us * 1000); if (b != burn_expect) miscompare(2, b, burn_expect); }
        mem_probe();
        do {
            uint64_t r = f();
            if (r != jit_expect) miscompare(0, r, jit_expect);
            s->jit_runs++;
            uint64_t a = avx_kernel(4);
            if (a != avx_expect) miscompare(1, a, avx_expect);
            (void)syscall(SYS_getppid);
        } while (now_ns() - t0 < (uint64_t)burst_us * 1000);
        s->iters++;
        if (have_dst && t0 >= next_hb) {
            next_hb = t0 + (uint64_t)hb_ms * 1000000ull;
            udp("HB cpu=%d seq=%llu it=%llu mis=%llu\n", cpu, (unsigned long long)++s->hb_seq,
                (unsigned long long)s->iters, (unsigned long long)s->miscompare);
        }
    }
}

// ---------------- parent ----------------
static pid_t pids[MAXCPU];

static void spawn(int cpu) {
    pid_t p = fork();
    if (p == 0) { worker(cpu); _exit(0); }
    pids[cpu] = p;
}

static uint64_t rdmsr0(uint32_t reg) {
    static int fd = -2; if (fd == -2) fd = open("/dev/cpu/0/msr", O_RDONLY);
    uint64_t v = 0; if (fd < 0 || pread(fd, &v, 8, reg) != 8) return 0; return v;
}

static uint64_t idle_usage(int cpu, int state) {
    char path[128]; snprintf(path, sizeof path, "/sys/devices/system/cpu/cpu%d/cpuidle/state%d/usage", cpu, state);
    FILE *fp = fopen(path, "r"); if (!fp) return 0;
    unsigned long long v = 0; if (fscanf(fp, "%llu", &v) != 1) v = 0; fclose(fp); return v;
}

static void parse_cpus(const char *s) {
    ncpu = 0;
    while (*s) {
        char *e; long a = strtol(s, &e, 10), b = a;
        if (*e == '-') b = strtol(e + 1, &e, 10);
        for (long c = a; c <= b && ncpu < MAXCPU; c++) cpus[ncpu++] = (int)c;
        s = (*e == ',') ? e + 1 : e;
        if (e == s && *e) break;
    }
}

int main(int argc, char **argv) {
    const char *cl = "0-7";
    int opt;
    while ((opt = getopt(argc, argv, "c:p:b:m:j:u:H:S:M:L:A:")) != -1) switch (opt) {
        case 'c': cl = optarg; break;
        case 'p': sscanf(optarg, "%ld,%ld", &min_us, &max_us); break;
        case 'b': burst_us = atol(optarg); break;
        case 'm': mode = optarg[0]; break;
        case 'j': jit_pages = atoi(optarg); break;
        case 'H': hb_ms = atol(optarg); break;
        case 'M': mem_mb = atoi(optarg); break;
        case 'A': burn_us = atol(optarg); break;
        case 'L': mem_lines = atoi(optarg); break;
        case 'S': sscanf(optarg, "%ld,%ld", &sync_slot_us, &sync_mod); break;
        case 'u': {
            char ip[64]; int port = 6677;
            sscanf(optarg, "%63[^:]:%d", ip, &port);
            dst.sin_family = AF_INET; dst.sin_port = htons(port); inet_pton(AF_INET, ip, &dst.sin_addr); have_dst = 1;
        } break;
        default:
            fprintf(stderr, "usage: %s [-c cpulist] [-p min_us,max_us] [-b burst_us] [-m t|s|r] [-j pages] [-u ip:port] [-H hb_ms] [-S slot_us,mod]\n", argv[0]);
            return 1;
    }
    parse_cpus(cl);
    if (max_us < min_us) max_us = min_us;
    st = mmap(NULL, sizeof(struct stat_s) * MAXCPU, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0);
    for (int i = 0; i < MAXCPU; i++) efd[i] = -1;
    for (int i = 0; i < ncpu; i++) efd[cpus[i]] = eventfd(0, EFD_NONBLOCK);
    if (have_dst) usock = socket(AF_INET, SOCK_DGRAM, 0);
    setvbuf(stdout, NULL, _IOLBF, 0);
    printf("c6storm start cpus=%s mode=%c sleep_us=%ld..%ld burst_us=%ld jit_pages=%d hb=%s\n", cl, mode, min_us, max_us, burst_us, jit_pages, have_dst ? "on" : "off");
    udp("START cpus=%s mode=%c sleep_us=%ld..%ld burst_us=%ld jit_pages=%d\n", cl, mode, min_us, max_us, burst_us, jit_pages);
    for (int i = 0; i < ncpu; i++) spawn(cpus[i]);
    uint64_t prev_w[MAXCPU] = {0}, prev_d[MAXCPU] = {0}, last = now_ns();
    uint64_t p_tsc = rdmsr0(0x10), p_pc2 = rdmsr0(0x60d), p_pc3 = rdmsr0(0x3f8), p_pc6 = rdmsr0(0x3f9);
    for (;;) {
        for (int k = 0; k < 50; k++) {
            int status; pid_t p = waitpid(-1, &status, WNOHANG);
            if (p > 0) {
                for (int i = 0; i < ncpu; i++) if (pids[cpus[i]] == p) {
                    int c = cpus[i]; struct stat_s *s = &st[c];
                    time_t t = time(NULL); char tb[32]; strftime(tb, sizeof tb, "%FT%TZ", gmtime(&t));
                    printf("%s WORKER-EXIT cpu=%d status=%x sig=%llu addr=%llx rip=%llx iter=%llu faults=%llu\n", tb, c, status,
                           (unsigned long long)s->last_sig, (unsigned long long)s->last_addr, (unsigned long long)s->last_rip,
                           (unsigned long long)s->last_iter, (unsigned long long)s->faults);
                    udp("WORKER-EXIT cpu=%d status=%x sig=%llu rip=%llx\n", c, status, (unsigned long long)s->last_sig, (unsigned long long)s->last_rip);
                    s->respawns++; spawn(c);
                }
            }
            usleep(100000);
        }
        uint64_t t = now_ns(); double dt = (t - last) / 1e9; last = t;
        time_t tt = time(NULL); char tb[32]; strftime(tb, sizeof tb, "%FT%TZ", gmtime(&tt));
        char line[1024]; int n = snprintf(line, sizeof line, "%s STAT", tb);
        uint64_t tf = 0, tm = 0, te = 0, tp = 0;
        for (int i = 0; i < ncpu; i++) {
            int c = cpus[i]; struct stat_s *s = &st[c];
            uint64_t w = s->wakes, d = idle_usage(c, 2) + idle_usage(c, 3) + idle_usage(c, 4);
            n += snprintf(line + n, sizeof line - n, " c%d:w%.0f/d%.0f", c, (w - prev_w[c]) / dt, (d - prev_d[c]) / dt);
            prev_w[c] = w; prev_d[c] = d; tf += s->faults; tm += s->miscompare; te += s->memerr; tp += s->memprobes;
        }
        uint64_t c_tsc = rdmsr0(0x10), c_pc2 = rdmsr0(0x60d), c_pc3 = rdmsr0(0x3f8), c_pc6 = rdmsr0(0x3f9);
        double dtsc = (double)(c_tsc - p_tsc); if (dtsc <= 0) dtsc = 1;
        n += snprintf(line + n, sizeof line - n, " pc2=%.1f%% pc3=%.1f%% pc6=%.1f%% faults=%llu miscompare=%llu memerr=%llu memlines=%llu",
                      100.0 * (c_pc2 - p_pc2) / dtsc, 100.0 * (c_pc3 - p_pc3) / dtsc, 100.0 * (c_pc6 - p_pc6) / dtsc,
                      (unsigned long long)tf, (unsigned long long)tm, (unsigned long long)te, (unsigned long long)tp);
        p_tsc = c_tsc; p_pc2 = c_pc2; p_pc3 = c_pc3; p_pc6 = c_pc6;
        puts(line);
        udp("%s\n", line);
    }
}
