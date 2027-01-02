#import "NDIBridge.h"
#include <stdatomic.h>

#if __has_include(<Processing.NDI.Lib.h>)
#include <Processing.NDI.Lib.h>
#define OS_HAS_NDI 1
#else
#define OS_HAS_NDI 0
#endif

static const NSUInteger kHead = 16;
static atomic_int gMaxW = 1920, gMaxH = 1080;

/// 수신기 하나: 스레드가 최신 프레임을 넣고 웹뷰가 가져간다
@interface OSReceiver : NSObject
@property (atomic) BOOL stop;
@property (atomic) BOOL dead;
@property (nonatomic) uint32_t seq;
@property (nonatomic, strong, nullable) NSMutableData *data;
@end
@implementation OSReceiver
@end

static NSMutableDictionary<NSNumber *, OSReceiver *> *gReceivers;
static int gNextId = 1;
static NSObject *gLock;

/// 맥 앱 ndi.rs 의 pack(): 가장 가까운 픽셀로 줄이고 위아래를 뒤집는다. UYVY 는 두 픽셀 묶음 단위
static NSMutableData *_Nullable OSPack(const uint8_t *src, int w, int h, int stride, int fmt) {
    BOOL yuv = fmt == 1;
    int bpp = yuv ? 2 : 4;
    if (w <= 0 || h <= 0 || w > 16384 || h > 16384 || stride < w * bpp || stride > w * 8 || (yuv && w < 2)) return nil;
    int mw = MAX(16, atomic_load(&gMaxW)), mh = MAX(16, atomic_load(&gMaxH));
    double scale = MIN(1.0, MIN((double)mw / w, (double)mh / h));
    int ow = MAX(1, MIN(w, (int)lround(w * scale)));
    if (yuv) ow = MAX(2, ow & ~1);
    int oh = MAX(1, MIN(h, (int)lround(h * scale)));
    size_t rowBytes = (size_t)ow * bpp;
    NSMutableData *out = [NSMutableData dataWithLength:kHead + rowBytes * oh];
    uint8_t *o = out.mutableBytes;
    uint32_t head[4] = { (uint32_t)ow, (uint32_t)oh, 0, (uint32_t)fmt };
    memcpy(o, head, 16);   // 아이패드는 리틀 엔디언
    uint8_t *body = o + kHead;
    for (int oy = 0; oy < oh; oy++) {
        int sy = (int)((long)oy * h / oh);
        const uint8_t *row = src + (size_t)sy * stride;
        uint8_t *dst = body + (size_t)(oh - 1 - oy) * rowBytes;
        if (ow == w) {
            memcpy(dst, row, (size_t)w * bpp);
            if (!yuv) for (int x = 0; x < w; x++) dst[x * 4 + 3] = 255;
        } else if (yuv) {
            int pairs = ow / 2, half = w / 2;
            for (int m = 0; m < pairs; m++) {
                int s = MIN((2 * m * w / ow) / 2, half - 1) * 4;
                memcpy(dst + m * 4, row + s, 4);
            }
        } else {
            for (int ox = 0; ox < ow; ox++) {
                int s = (int)((long)ox * w / ow) * 4;
                memcpy(dst + ox * 4, row + s, 3);
                dst[ox * 4 + 3] = 255;
            }
        }
    }
    return out;
}

@implementation OSNDI

#if OS_HAS_NDI
static BOOL gInit = NO;
static NDIlib_find_instance_t gFinder = NULL;

+ (void)initialize {
    if (self != [OSNDI class]) return;
    gReceivers = [NSMutableDictionary dictionary];
    gLock = [NSObject new];
    gInit = NDIlib_initialize();
}

+ (BOOL)available { return gInit; }

+ (NSArray<NSString *> *)sources {
    if (!gInit) return @[];
    BOOL first = NO;
    @synchronized (gLock) {
        if (!gFinder) {
            NDIlib_find_create_t cfg = { .show_local_sources = true, .p_groups = NULL, .p_extra_ips = NULL };
            gFinder = NDIlib_find_create_v2(&cfg);
            first = YES;
        }
    }
    if (!gFinder) return @[];
    NDIlib_find_wait_for_sources(gFinder, first ? 2500 : 400);
    uint32_t n = 0;
    const NDIlib_source_t *list = NDIlib_find_get_current_sources(gFinder, &n);
    NSMutableArray *names = [NSMutableArray array];
    for (uint32_t i = 0; list && i < MIN(n, 64u); i++) {
        if (list[i].p_ndi_name) [names addObject:[NSString stringWithUTF8String:list[i].p_ndi_name] ?: @""];
    }
    [names sortUsingSelector:@selector(compare:)];
    return names;
}

+ (int)connect:(NSString *)name error:(NSString **)error {
    if (!gInit) { if (error) *error = @"NDI를 초기화하지 못했습니다."; return 0; }
    if (name.length == 0 || name.length > 256) { if (error) *error = @"bad source name"; return 0; }
    OSReceiver *r = [OSReceiver new];
    int rid;
    @synchronized (gLock) {
        if (gReceivers.count >= 8) { if (error) *error = @"입력 영상은 NDI 합쳐 최대 8개까지 열 수 있습니다."; return 0; }
        rid = gNextId++;
        gReceivers[@(rid)] = r;
    }
    NSString *source = [name copy];
    NSThread *t = [[NSThread alloc] initWithBlock:^{
        NDIlib_recv_create_v3_t cfg = {0};
        cfg.source_to_connect_to.p_ndi_name = source.UTF8String;
        cfg.color_format = NDIlib_recv_color_format_UYVY_RGBA;
        cfg.bandwidth = NDIlib_recv_bandwidth_highest;
        cfg.allow_video_fields = false;
        cfg.p_ndi_recv_name = "LUMIEUM Simulation iPad";
        NDIlib_recv_instance_t inst = NDIlib_recv_create_v3(&cfg);
        if (!inst) { r.dead = YES; return; }
        while (!r.stop) {
            @autoreleasepool {
                NDIlib_video_frame_v2_t v;
                NDIlib_frame_type_e type = NDIlib_recv_capture_v2(inst, &v, NULL, NULL, 500);
                if (type == NDIlib_frame_type_video) {
                    int fmt = -1;
                    if (v.FourCC == NDIlib_FourCC_video_type_UYVY) fmt = 1;
                    else if (v.FourCC == NDIlib_FourCC_video_type_RGBA || v.FourCC == NDIlib_FourCC_video_type_RGBX) fmt = 0;
                    if (fmt >= 0 && v.p_data && v.line_stride_in_bytes > 0) {
                        NSMutableData *out = OSPack(v.p_data, v.xres, v.yres, v.line_stride_in_bytes, fmt);
                        if (out) @synchronized (r) { r.seq = MAX(1u, r.seq + 1); r.data = out; }
                    }
                    NDIlib_recv_free_video_v2(inst, &v);
                } else if (type == NDIlib_frame_type_error) {
                    break;
                }
            }
        }
        NDIlib_recv_destroy(inst);
        r.dead = YES;
    }];
    t.name = @"ndi-recv";
    t.qualityOfService = NSQualityOfServiceUserInteractive;
    [t start];
    return rid;
}
#else
+ (void)initialize {
    if (self != [OSNDI class]) return;
    gReceivers = [NSMutableDictionary dictionary];
    gLock = [NSObject new];
}
+ (BOOL)available { return NO; }
+ (NSArray<NSString *> *)sources { return @[]; }
+ (int)connect:(NSString *)name error:(NSString **)error {
    if (error) *error = @"이 빌드에는 NDI가 들어 있지 않습니다.";
    return 0;
}
#endif

+ (nullable NSData *)frame:(int)rid since:(uint32_t)since {
    OSReceiver *r;
    @synchronized (gLock) {
        r = gReceivers[@(rid)];
        if (!r) return nil;
        if (r.dead) { [gReceivers removeObjectForKey:@(rid)]; r.stop = YES; return nil; }
    }
    uint32_t seq;
    NSMutableData *data = nil;
    @synchronized (r) {
        seq = r.seq;
        if (seq != since && seq != 0 && r.data.length > kHead) { data = r.data; r.data = nil; }
    }
    NSMutableData *out = data ?: [NSMutableData dataWithLength:kHead];   // 가져간 프레임은 복사하지 않고 넘긴다
    memcpy((uint8_t *)out.mutableBytes + 8, &seq, 4);
    return out;
}

+ (void)setMaxWidth:(int)w height:(int)h {
    atomic_store(&gMaxW, MAX(320, MIN(7680, w)));
    atomic_store(&gMaxH, MAX(180, MIN(7680, h)));
}

+ (void)disconnect:(int)rid {
    @synchronized (gLock) {
        gReceivers[@(rid)].stop = YES;
        [gReceivers removeObjectForKey:@(rid)];
    }
}

+ (void)reset {
    @synchronized (gLock) {
        for (OSReceiver *r in gReceivers.allValues) r.stop = YES;
        [gReceivers removeAllObjects];
    }
}

@end
