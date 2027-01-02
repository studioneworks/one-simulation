// Copyright (c) 2026 studioneworks. All rights reserved.
// NDI 수신. NDI SDK 헤더·DLL은 넣지 않고, 사용자가 설치한 NDI Runtime(NDI Tools에 포함)의
// Processing.NDI.Lib.x64.dll을 실행 중에 불러온다. 구조체 배치는 NDI 6 C API와 같다(웹앱 맥 버전 src-tauri/src/ndi.rs와 같은 정의).
#pragma once

#include "CoreMinimal.h"
#include "HAL/Runnable.h"
#include "HAL/ThreadSafeBool.h"
#include "UObject/GCObject.h"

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
	/** 찾은 소스의 주소("ip:port"). 모르면 빈 문자열. 주소를 같이 넘기면 수신기가 다시 찾지 않아 첫 화면이 빨리 뜬다 */
	FString UrlFor(const FString& Name);
	/** 소스 찾기를 새로 만든다. 송출 PC의 네트워크(와이파이↔유선)가 바뀌면 옛 찾기는 옛 주소를 계속 준다. 게임 스레드에서 부르지 말 것(최대 WaitMs 기다림) */
	void RestartFinder(uint32 WaitMs = 1000);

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
	void (*LibDestroy)() = nullptr;

private:
	void* Dll = nullptr;
	void* Finder = nullptr;
	FCriticalSection FinderLock;
	TMap<FString, FString> Urls;   // 소스 이름 → 주소 (FinderLock)
};

/**
 * 소스 하나를 받는 작업 스레드. 최신 프레임 한 장만 들고 있다.
 * bYuv면 NDI가 푼 UYVY(픽셀당 2바이트)를 그대로 받는다: NDI의 CPU 색 변환이 없고 올리는 양도 절반이다(색 변환은 GPU 라이트 함수에서).
 * 알파가 있는 소스는 그래도 BGRA로 온다.
 */
class ONESIMULATION_API FOneSimNdiReceiver : public FRunnable
{
public:
	FOneSimNdiReceiver(const FString& InSource, bool bInYuv);
	virtual ~FOneSimNdiReceiver() override;
	/** 수신 스레드를 끝내고 기다린다(여러 번 불러도 된다) */
	void Finish();
	/** 멈추라고만 알리고 기다리지 않는다 */
	void RequestStop() { bStop = true; }

	const FString& SourceName() const { return Source; }
	/** 새 프레임이 있으면 꺼내 Out에 넣고 true. 크기는 픽셀 OutW·OutH, bOutYuv면 한 줄 = OutW*2 바이트(UYVY), 아니면 OutW*4(BGRA) */
	bool TakeFrame(TArray<uint8>& Out, int32& OutW, int32& OutH, bool& bOutYuv);
	/** 연결 상태 문구(디테일 패널 표시용) */
	FString Status() const;

	virtual uint32 Run() override;
	virtual void Stop() override { bStop = true; }

private:
	FString Source;
	bool bYuvWanted = true;
	FRunnableThread* Thread = nullptr;
	FThreadSafeBool bStop = false;
	mutable FCriticalSection Lock;
	TArray<uint8> Pixels;
	int32 W = 0, H = 0;
	bool bNew = false, bFrameYuv = false;
	uint64 Frames = 0;
	/** 0 연결 중, 1 수신기 못 만듦, 2 주소 바뀌어 다시 연결, 3 연결 끊김, 4 받는 중, 5 NDI 런타임 못 불러옴(FOneSimNdi::Error). 글은 Status()에서 게임 스레드 언어로 */
	int32 State = 0;
	double LastFrameTime = 0;
};

class UTexture2D;

/**
 * NDI 소스 하나 = 수신 스레드 하나 + 텍스처 하나. 같은 소스를 비추는 프로젝터들이 함께 쓴다
 * (프로젝터마다 받고 올리면 네트워크·CPU·GPU 업로드가 대수만큼 든다). 한 프레임에 한 번만 올린다.
 */
class ONESIMULATION_API FOneSimNdiFeed : public FGCObject
{
public:
	static TSharedRef<FOneSimNdiFeed> Get(const FString& Source, bool bYuv);
	/** 모든 수신 스레드를 끝낸다(에디터 종료용) */
	static void FinishAll();
	virtual ~FOneSimNdiFeed() override;

	/** 이번 엔진 프레임에 아직 안 했으면 새 영상 프레임을 텍스처로 올린다 */
	void Update();
	UTexture2D* Texture() const { return Tex; }
	bool IsYuv() const { return bTexYuv; }
	/** 텍스처 가로 텍셀 수(UYVY면 픽셀의 절반) */
	int32 TexelWidth() const { return TexW; }
	FString Status() const { return Receiver->Status(); }

	virtual void AddReferencedObjects(FReferenceCollector& Collector) override { Collector.AddReferencedObject(Tex); }
	virtual FString GetReferencerName() const override { return TEXT("FOneSimNdiFeed"); }

	FOneSimNdiFeed(const FString& Source, bool bYuv) : Receiver(MakeUnique<FOneSimNdiReceiver>(Source, bYuv)) {}

private:
	/** 소스를 바꿀 때 수신 스레드가 끝나길 게임 스레드에서 기다리면 30~45 ms 멈춰서, 소멸 때 백그라운드로 넘긴다 */
	TUniquePtr<FOneSimNdiReceiver> Receiver;
	TObjectPtr<UTexture2D> Tex = nullptr;
	bool bTexYuv = false;
	int32 TexW = 0;
	uint64 LastFrame = MAX_uint64;
	TArray<uint8> Buf;
};
