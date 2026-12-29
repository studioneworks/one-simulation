// NDI 수신. NDI SDK 헤더·DLL은 넣지 않고, 사용자가 설치한 NDI Runtime(NDI Tools에 포함)의
// Processing.NDI.Lib.x64.dll을 실행 중에 불러온다. 구조체 배치는 NDI 6 C API와 같다(웹앱 맥 버전 src-tauri/src/ndi.rs와 같은 정의).
#pragma once

#include "CoreMinimal.h"
#include "HAL/Runnable.h"
#include "HAL/ThreadSafeBool.h"

ONESIMULATION_API DECLARE_LOG_CATEGORY_EXTERN(LogOneSim, Log, All);

class FRunnableThread;

/** NDI 런타임 함수 모음(한 번만 불러온다) */
class ONESIMULATION_API FOneSimNdi
{
public:
	/** 불러온 API. 실패하면 nullptr이고 Error()에 이유가 남는다 */
	static FOneSimNdi* Get();
	static const FString& Error();
	static void Shutdown();

	/** 네트워크에서 보이는 소스 이름들. 처음 부르면 최대 WaitMs 동안 찾는다 */
	TArray<FString> FindSources(uint32 WaitMs = 1500);

	struct FSource { const char* Name; const char* Url; };
	struct FRecvCreateV3 { FSource Source; int32 ColorFormat; int32 Bandwidth; bool bAllowVideoFields; const char* RecvName; };
	struct FVideoFrameV2
	{
		int32 XRes, YRes, FourCC, FrameRateN, FrameRateD; float AspectRatio; int32 FrameFormatType;
		int64 Timecode; uint8* Data; int32 LineStride; const char* Metadata; int64 Timestamp;
	};

	void* (*FindCreate)(const void*) = nullptr;
	bool (*FindWait)(void*, uint32) = nullptr;
	const FSource* (*FindGetSources)(void*, uint32*) = nullptr;
	void (*FindDestroy)(void*) = nullptr;
	void* (*RecvCreate)(const FRecvCreateV3*) = nullptr;
	int32 (*RecvCapture)(void*, FVideoFrameV2*, void*, void*, uint32) = nullptr;
	void (*RecvFreeVideo)(void*, const FVideoFrameV2*) = nullptr;
	void (*RecvDestroy)(void*) = nullptr;

private:
	void* Dll = nullptr;
	void* Finder = nullptr;
	FCriticalSection FinderLock;
};

/** 소스 하나를 받는 작업 스레드. 최신 프레임(BGRA) 한 장만 들고 있다 */
class ONESIMULATION_API FOneSimNdiReceiver : public FRunnable
{
public:
	explicit FOneSimNdiReceiver(const FString& InSource);
	virtual ~FOneSimNdiReceiver() override;

	const FString& SourceName() const { return Source; }
	/** 새 프레임이 있으면 꺼내 Out에 넣고 true. 크기는 OutW·OutH, 한 줄 = OutW*4 바이트 */
	bool TakeFrame(TArray<uint8>& Out, int32& OutW, int32& OutH);
	/** 연결 상태 문구(디테일 패널 표시용) */
	FString Status() const;

	virtual uint32 Run() override;
	virtual void Stop() override { bStop = true; }

private:
	FString Source;
	FRunnableThread* Thread = nullptr;
	FThreadSafeBool bStop = false;
	mutable FCriticalSection Lock;
	TArray<uint8> Pixels;
	int32 W = 0, H = 0;
	bool bNew = false;
	uint64 Frames = 0;
	FString State = TEXT("연결 중");
};
