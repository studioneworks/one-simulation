// Syphon 수신 얇은 층(맥 전용). Syphon.framework는 링크하지 않고 실행 중에 dlopen으로 불러온다.
// 프레임워크가 없거나 못 불러와도 앱은 그대로 뜨고, Syphon 입력만 쓸 수 없다.
// 새 프레임이 오면 Metal 텍스처 뒤의 IOSurface를 잠가 BGRA 픽셀을 Rust 콜백으로 넘긴다(콜백이 줄이고 복사한다).
// ARC(-fobjc-arc)로 컴파일한다.
#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#import <IOSurface/IOSurface.h>
#include <dlfcn.h>
#include <objc/message.h>

typedef void (*onesim_syphon_cb)(void *ctx, const uint8_t *data, size_t w, size_t h, size_t stride);

// 프레임워크 헤더 없이 메시지를 보내려고 쓰는 선언(실제 클래스는 실행 중에 찾는다)
@protocol OSSyphonDirectory <NSObject>
@property (readonly) NSArray<NSDictionary *> *servers;
@end
@protocol OSSyphonMetalClient <NSObject>
- (id)initWithServerDescription:(NSDictionary *)description device:(id<MTLDevice>)device options:(NSDictionary *)options newFrameHandler:(void (^)(id client))handler;
- (id<MTLTexture>)newFrameImage;
- (void)stop;
@property (readonly) BOOL isValid;
@end

static NSString *const kUUID = @"SyphonServerDescriptionUUIDKey";
static NSString *const kName = @"SyphonServerDescriptionNameKey";
static NSString *const kApp = @"SyphonServerDescriptionAppNameKey";

static int g_loaded = -1;
static char g_error[512];
static id<MTLDevice> g_device;

static NSArray<NSString *> *candidates(void) {
    NSMutableArray *a = [NSMutableArray array];
    NSString *fw = [[NSBundle mainBundle] privateFrameworksPath];
    if (fw) [a addObject:[fw stringByAppendingPathComponent:@"Syphon.framework/Syphon"]];
    [a addObject:@"/Library/Frameworks/Syphon.framework/Syphon"];
    [a addObject:[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Frameworks/Syphon.framework/Syphon"]];
    return a;
}

static id<OSSyphonDirectory> shared_directory(void) {
    Class c = NSClassFromString(@"SyphonServerDirectory");
    return c ? ((id (*)(id, SEL))objc_msgSend)((id)c, sel_registerName("sharedDirectory")) : nil;
}

// 1이면 쓸 수 있음. 0이면 onesim_syphon_error()에 이유
int onesim_syphon_load(void) {
    @synchronized ([NSObject class]) {
        if (g_loaded >= 0) return g_loaded;
        g_loaded = 0;
        NSMutableString *why = [NSMutableString string];
        for (NSString *p in candidates()) {
            if (dlopen(p.fileSystemRepresentation, RTLD_NOW | RTLD_GLOBAL)) { why = nil; break; }
            const char *e = dlerror();
            [why appendFormat:@"%@: %s; ", p, e ? e : "?"];
        }
        if (why) { snprintf(g_error, sizeof g_error, "Syphon.framework를 불러오지 못했습니다. %s", why.UTF8String); return 0; }
        if (!NSClassFromString(@"SyphonServerDirectory") || !NSClassFromString(@"SyphonMetalClient")) {
            snprintf(g_error, sizeof g_error, "Syphon.framework 버전이 맞지 않습니다(SyphonMetalClient 없음).");
            return 0;
        }
        g_device = MTLCreateSystemDefaultDevice();
        if (!g_device) { snprintf(g_error, sizeof g_error, "Metal 장치를 찾지 못했습니다."); return 0; }
        g_loaded = 1;
        return 1;
    }
}

const char *onesim_syphon_error(void) { return g_error; }

// 서버 목록: JSON 배열 [{"id","name","app"}]. 돌려받은 문자열은 onesim_syphon_free로 푼다
char *onesim_syphon_list(void) {
    @autoreleasepool {
        if (!onesim_syphon_load()) return NULL;
        id<OSSyphonDirectory> dir = shared_directory();
        NSMutableArray *out = [NSMutableArray array];
        for (NSDictionary *d in dir.servers) {
            NSString *uuid = d[kUUID];
            if (![uuid isKindOfClass:NSString.class]) continue;
            NSString *name = [d[kName] isKindOfClass:NSString.class] ? d[kName] : @"";
            NSString *app = [d[kApp] isKindOfClass:NSString.class] ? d[kApp] : @"";
            [out addObject:@{ @"id": uuid, @"name": name, @"app": app }];
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:out options:0 error:nil];
        if (!json) return NULL;
        char *s = malloc(json.length + 1);
        memcpy(s, json.bytes, json.length);
        s[json.length] = 0;
        return s;
    }
}

void onesim_syphon_free(char *s) { free(s); }

// 서버에 연결. 돌려받은 핸들은 onesim_syphon_disconnect로 닫는다. 실패하면 NULL
void *onesim_syphon_connect(const char *uuid, void *ctx, onesim_syphon_cb cb) {
    @autoreleasepool {
        if (!onesim_syphon_load() || !uuid || !cb) return NULL;
        id<OSSyphonDirectory> dir = shared_directory();
        NSString *want = [NSString stringWithUTF8String:uuid];
        NSDictionary *desc = nil;
        for (NSDictionary *d in dir.servers) if ([d[kUUID] isEqual:want]) { desc = d; break; }
        if (!desc) { snprintf(g_error, sizeof g_error, "Syphon 서버가 사라졌습니다. 목록을 새로 고쳐 주세요."); return NULL; }
        Class cls = NSClassFromString(@"SyphonMetalClient");
        id<OSSyphonMetalClient> client = [(id<OSSyphonMetalClient>)[cls alloc] initWithServerDescription:desc device:g_device options:nil newFrameHandler:^(id c) {
            @autoreleasepool {
                id<MTLTexture> tex = [(id<OSSyphonMetalClient>)c newFrameImage];
                IOSurfaceRef surf = tex.iosurface;
                if (!surf) return;
                if (IOSurfaceLock(surf, kIOSurfaceLockReadOnly, NULL) != kIOReturnSuccess) return;
                const uint8_t *base = IOSurfaceGetBaseAddress(surf);
                size_t w = IOSurfaceGetWidth(surf), h = IOSurfaceGetHeight(surf), stride = IOSurfaceGetBytesPerRow(surf);
                if (base && w && h) cb(ctx, base, w, h, stride);
                IOSurfaceUnlock(surf, kIOSurfaceLockReadOnly, NULL);
            }
        }];
        if (!client || !client.isValid) { [client stop]; snprintf(g_error, sizeof g_error, "Syphon 서버에 연결하지 못했습니다."); return NULL; }
        return (__bridge_retained void *)client;
    }
}

void onesim_syphon_disconnect(void *handle) {
    if (!handle) return;
    @autoreleasepool {
        id<OSSyphonMetalClient> client = (__bridge_transfer id<OSSyphonMetalClient>)handle;
        [client stop];
    }
}
