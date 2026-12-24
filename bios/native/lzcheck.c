#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

#include "LzmaDec.h"

static void *allocate(ISzAllocPtr allocator, size_t size)
{
    (void)allocator;
    return malloc(size);
}

static void release(ISzAllocPtr allocator, void *address)
{
    (void)allocator;
    free(address);
}

int main(int argc, char **argv)
{
    if (argc != 2 && argc != 3) {
        fprintf(stderr, "usage: lzcheck IN [OUT]\n");
        return 2;
    }
    int rc = 2;
    FILE *input = fopen(argv[1], "rb");
    Byte *src = NULL, *dest = NULL;
    if (!input || fseek(input, 0, SEEK_END) != 0)
        goto done;
    long size = ftell(input);
    if (size < 13 || fseek(input, 0, SEEK_SET) != 0)
        goto done;
    src = malloc((size_t)size);
    if (!src || fread(src, 1, (size_t)size, input) != (size_t)size)
        goto done;

    uint64_t length = 0;
    for (int i = 12; i >= 5; --i)
        length = (length << 8) | src[i];
    if (length > SIZE_MAX)
        goto done;
    SizeT destLen = (SizeT)length, srcLen = (SizeT)(size - 13);
    dest = malloc(destLen ? destLen : 1);
    if (!dest)
        goto done;

    ISzAlloc alloc = { allocate, release };
    ELzmaStatus status = LZMA_STATUS_NOT_SPECIFIED;
    SRes res = LzmaDecode(dest, &destLen, src + 13, &srcLen, src, 5,
                          LZMA_FINISH_END, &status, &alloc);
    printf("res=%d status=%d consumed=%zu produced=%zu\n",
           res, (int)status, (size_t)srcLen, (size_t)destLen);
    if (argc == 3) {
        FILE *out = fopen(argv[2], "wb");
        if (!out)
            goto done;
        size_t written = fwrite(dest, 1, destLen, out);
        if (fclose(out) != 0 || written != destLen)
            goto done;
    }
    rc = 0;
done:
    if (rc != 0)
        fprintf(stderr, "lzcheck: cannot read, allocate or write stream\n");
    if (input)
        fclose(input);
    free(src);
    free(dest);
    return rc;
}
