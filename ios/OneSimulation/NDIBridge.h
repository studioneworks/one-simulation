#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// NDI 수신(아이패드). 맥 앱 `src-tauri/src/ndi.rs` 와 같은 동작:
/// 받은 프레임을 최대 가로×세로 안으로 줄이고 위아래를 뒤집어 [w][h][seq][fmt] 머리글(16바이트)과 함께
/// 최신 한 장만 들고 있다가 웹뷰가 가져간다. 형식 0 = RGBA, 1 = UYVY(RGB 변환은 웹 쪽 셰이더가 한다).
/// NDI SDK 없이 빌드하면 `available` 이 NO 이고 나머지는 아무 일도 하지 않는다.
@interface OSNDI : NSObject
@property (class, readonly) BOOL available;
/// 네트워크에서 보이는 소스 이름(오래 걸릴 수 있으니 메인 스레드에서 부르지 않는다)
+ (NSArray<NSString *> *)sources;
/// 연결하고 수신 스레드를 띄운다. 실패하면 0 과 error
+ (int)connect:(NSString *)name error:(NSString *_Nullable *_Nullable)error;
/// 최신 프레임. since 와 같으면 머리글만(w = 0). 닫힌 수신기면 nil
+ (nullable NSData *)frame:(int)rid since:(uint32_t)since;
+ (void)setMaxWidth:(int)w height:(int)h;
+ (void)disconnect:(int)rid;
+ (void)reset;
@end

NS_ASSUME_NONNULL_END
