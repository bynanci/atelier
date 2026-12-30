// Freestanding bridge to unmodified upstream zlib. No files, clocks or host imports.
// Reserve a bounded arena for one synchronous deflate stream at a time.
#include "zlib.h"
static _Alignas(16) unsigned char pool[384 * 1024];
static unsigned used;
static void *alloc(void *ctx, unsigned n, unsigned size) {
    if (size && n > (sizeof pool - used) / size) return 0;
    void *p = pool + used;
    used = (used + n * size + 15) & ~15u;
    return p;
}
static void release(void *ctx, void *p) {}
extern unsigned char __heap_base;
unsigned start(void) { return (unsigned)&__heap_base; }
unsigned encode(unsigned len, unsigned cap, int level, int raw) {
    z_stream s = {0};
    s.zalloc = alloc;
    s.zfree = release;
    used = 0;
    if (deflateInit2(&s, level, Z_DEFLATED, raw ? -15 : 15, 8, Z_DEFAULT_STRATEGY) != Z_OK) return 0;
    s.next_in = &__heap_base;
    s.avail_in = len;
    s.next_out = (unsigned char *)(start() + len);
    s.avail_out = cap;
    int ok = deflate(&s, Z_FINISH) == Z_STREAM_END;
    deflateEnd(&s);
    return ok ? s.total_out : 0;
}
