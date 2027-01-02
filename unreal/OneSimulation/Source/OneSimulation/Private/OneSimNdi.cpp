// Copyright (c) 2026 studioneworks. All rights reserved.
#include "OneSimNdi.h"
#include "HAL/PlatformProcess.h"
#include "HAL/RunnableThread.h"
#include "Async/Async.h"
#include <atomic>
#include "Misc/Paths.h"
#include "OneSimLocale.h"
#include "Engine/Texture2D.h"
#include "TextureResource.h"

namespace
{
	FOneSimNdi* GApi = nullptr;
	bool GTried = false;
	FString GOneSimNdiError;
	FCriticalSection GLoadLock;

	constexpr int32 RecvColorBgrxBgra = 0;   // NDIlib_recv_color_format_BGRX_BGRA
	constexpr int32 RecvColorUyvyBgra = 1;   // NDIlib_recv_color_format_UYVY_BGRA: 알파 없으면 UYVY, 있으면 BGRA
	constexpr int32 FourCCUyvy = 'U' | 'Y' << 8 | 'V' << 16 | 'Y' << 24;
	constexpr int32 RecvBandwidthHighest = 100;
	constexpr int32 FrameTypeVideo = 1;
	constexpr int32 FrameTypeError = 4;

	template <typename T>
	bool Bind(void* Dll, const TCHAR* Name, T& Out)
	{
		Out = reinterpret_cast<T>(FPlatformProcess::GetDllExport(Dll, Name));
		return Out != nullptr;
	}
}

FOneSimNdi* FOneSimNdi::Get()
{
	FScopeLock L(&GLoadLock);
	if (GTried) return GApi;
	GTried = true;

	TArray<FString> Candidates;
	for (const TCHAR* Key : { TEXT("NDI_RUNTIME_DIR_V6"), TEXT("NDI_RUNTIME_DIR_V5"), TEXT("NDI_RUNTIME_DIR_V4") })
	{
		const FString Dir = FPlatformMisc::GetEnvironmentVariable(Key);
		if (!Dir.IsEmpty()) Candidates.Add(FPaths::Combine(Dir, TEXT("Processing.NDI.Lib.x64.dll")));
	}
	// NDI Tools 6 기본 설치 위치(환경 변수가 아직 반영되지 않은 경우: 설치 뒤 에디터를 다시 켜지 않음)
	Candidates.Add(TEXT("C:/Program Files/NDI/NDI 6 Runtime/v6/Processing.NDI.Lib.x64.dll"));
	Candidates.Add(TEXT("C:/Program Files/NDI/NDI 6 Tools/Runtime/Processing.NDI.Lib.x64.dll"));
	Candidates.Add(TEXT("Processing.NDI.Lib.x64.dll"));

	void* Dll = nullptr;
	for (const FString& Path : Candidates)
	{
		if (Path.Contains(TEXT("/")) && !FPaths::FileExists(Path)) continue;
		Dll = FPlatformProcess::GetDllHandle(*Path);
		if (Dll) { UE_LOG(LogOneSim, Log, TEXT("NDI 런타임: %s"), *Path); break; }
	}
	if (!Dll)
	{
		GOneSimNdiError = OneSimLocale::S(TEXT("NDI runtime not found. Install NDI Tools (https://ndi.video/tools/) and restart the Unreal Editor."), TEXT("NDI 런타임을 찾지 못했습니다. NDI Tools(https://ndi.video/tools/)를 설치한 뒤 언리얼 에디터를 다시 켜 주세요."));
		return nullptr;
	}

	FOneSimNdi* Api = new FOneSimNdi();
	Api->Dll = Dll;
	bool (*Init)() = nullptr;
	const bool bOk = Bind(Dll, TEXT("NDIlib_initialize"), Init)
		&& Bind(Dll, TEXT("NDIlib_find_create_v2"), Api->FindCreate)
		&& Bind(Dll, TEXT("NDIlib_find_wait_for_sources"), Api->FindWait)
		&& Bind(Dll, TEXT("NDIlib_find_get_current_sources"), Api->FindGetSources)
		&& Bind(Dll, TEXT("NDIlib_find_destroy"), Api->FindDestroy)
		&& Bind(Dll, TEXT("NDIlib_recv_create_v3"), Api->RecvCreate)
		&& Bind(Dll, TEXT("NDIlib_recv_capture_v2"), Api->RecvCapture)
		&& Bind(Dll, TEXT("NDIlib_recv_free_video_v2"), Api->RecvFreeVideo)
		&& Bind(Dll, TEXT("NDIlib_recv_destroy"), Api->RecvDestroy)
		&& Bind(Dll, TEXT("NDIlib_destroy"), Api->LibDestroy);
	if (!bOk)
	{
		GOneSimNdiError = OneSimLocale::S(TEXT("The NDI runtime version does not match (a required function is missing). Reinstall the latest NDI Tools."), TEXT("NDI 런타임 버전이 맞지 않습니다(필요한 함수가 없음). NDI Tools를 최신으로 다시 설치해 주세요."));
		FPlatformProcess::FreeDllHandle(Dll);
		delete Api;
		return nullptr;
	}
	if (!Init())
	{
		GOneSimNdiError = OneSimLocale::S(TEXT("Could not initialize NDI (unsupported CPU)."), TEXT("NDI를 초기화하지 못했습니다(지원하지 않는 CPU)."));
		FPlatformProcess::FreeDllHandle(Dll);
		delete Api;
		return nullptr;
	}
	GApi = Api;
	return GApi;
}

const FString& FOneSimNdi::Error() { return GOneSimNdiError; }

void FOneSimNdi::Shutdown()
{
	FOneSimNdiFeed::FinishAll();   // 잠그기 전에: 막 시작한 수신 스레드가 Get()에서 같은 잠금을 기다릴 수 있다
	FScopeLock L(&GLoadLock);
	if (GApi)
	{
		if (GApi->Finder) GApi->FindDestroy(GApi->Finder);
		// 이걸 부르지 않으면 영상을 한 번이라도 받은 뒤 에디터를 닫을 때 프로세스가 끝나지 않고 남는다(NDI 6.3.1에서 확인). DLL은 내리지 않는다
		GApi->LibDestroy();
		delete GApi;
		GApi = nullptr;
	}
}

TArray<FString> FOneSimNdi::FindSources(uint32 WaitMs)
{
	FScopeLock L(&FinderLock);
	TArray<FString> Names;
	const bool bFirst = Finder == nullptr;
	if (bFirst)
	{
		struct { bool bShowLocal; const char* Groups; const char* ExtraIps; } Cfg = { true, nullptr, nullptr };
		Finder = FindCreate(&Cfg);
		if (!Finder) return Names;
	}
	if (bFirst && WaitMs) FindWait(Finder, WaitMs);   // 목록은 백그라운드에서 쌓이므로 다시 기다리지 않는다(창이 0.3초 멈추던 문제)
	uint32 N = 0;
	const FSource* List = FindGetSources(Finder, &N);
	Urls.Reset();   // 지금 보이는 소스만: 송출 프로그램을 다시 켜면 주소(포트)가 바뀐다
	for (uint32 i = 0; List && i < FMath::Min<uint32>(N, 64); ++i)
	{
		if (!List[i].Name) continue;
		const FString Nm = UTF8_TO_TCHAR(List[i].Name);
		Names.Add(Nm);
		if (List[i].Url) Urls.Add(Nm, UTF8_TO_TCHAR(List[i].Url));
	}
	Names.Sort();
	return Names;
}

void FOneSimNdi::RestartFinder(uint32 WaitMs)
{
	// 새 찾기는 잠금 밖에서 만들고 기다린다(창의 소스 목록이 그동안 멈추지 않게). 준비되면 바꿔 끼운다
	struct { bool bShowLocal; const char* Groups; const char* ExtraIps; } Cfg = { true, nullptr, nullptr };
	void* NewFinder = FindCreate(&Cfg);
	if (!NewFinder) return;
	if (WaitMs) FindWait(NewFinder, WaitMs);
	void* Old = nullptr;
	{
		FScopeLock L(&FinderLock);
		Old = Finder;
		Finder = NewFinder;
	}
	if (Old) FindDestroy(Old);
	FindSources(0);   // 주소 표를 새 찾기로 다시 채운다
}

FOneSimNdiReceiver::FOneSimNdiReceiver(const FString& InSource, bool bInYuv) : Source(InSource), bYuvWanted(bInYuv)
{
	Thread = FRunnableThread::Create(this, TEXT("OneSimNdiReceiver"), 0, TPri_AboveNormal);
}

FOneSimNdiReceiver::~FOneSimNdiReceiver() { Finish(); }

void FOneSimNdiReceiver::Finish()
{
	bStop = true;
	if (Thread)
	{
		Thread->WaitForCompletion();
		delete Thread;
		Thread = nullptr;
	}
}

bool FOneSimNdiReceiver::TakeFrame(TArray<uint8>& Out, int32& OutW, int32& OutH, bool& bOutYuv)
{
	FScopeLock L(&Lock);
	if (!bNew) return false;
	Swap(Out, Pixels);
	OutW = W; OutH = H; bOutYuv = bFrameYuv;
	bNew = false;
	return true;
}

FString FOneSimNdiReceiver::Status() const
{
	using OneSimLocale::S;
	FScopeLock L(&Lock);
	// 프레임이 2초 넘게 안 오면(송출을 껐거나 네트워크가 멈춤) 마지막 화면을 둔 채 "신호 없음"으로 알린다
	const double Idle = Frames ? FPlatformTime::Seconds() - LastFrameTime : 0.0;
	FString St;
	switch (State)
	{
	case 1: St = S(TEXT("Could not create the NDI receiver"), TEXT("NDI 수신기를 만들지 못했습니다")); break;
	case 2: St = S(TEXT("Reconnecting"), TEXT("다시 연결")); break;
	case 3: St = S(TEXT("Disconnected, searching"), TEXT("연결 끊김 · 다시 찾는 중")); break;
	case 4: St = S(TEXT("Receiving"), TEXT("받는 중")); break;
	case 5: St = FOneSimNdi::Error(); break;
	default: St = S(TEXT("Connecting"), TEXT("연결 중")); break;
	}
	if (Frames && Idle > 2.0)
	{
		St = FString::Printf(TEXT("%s %.0f%s"), *S(TEXT("No signal for"), TEXT("신호 없음")), Idle, *S(TEXT(" s (showing last frame)"), TEXT("초째 (마지막 화면 유지)")));
		if (State == 2) St += S(TEXT(" · reconnecting"), TEXT(" · 다시 연결 중"));
	}
	return Frames ? FString::Printf(TEXT("%s · %d×%d %s · %llu %s"), *St, W, H, bFrameYuv ? TEXT("UYVY") : TEXT("BGRA"), Frames, *S(TEXT("frames"), TEXT("프레임"))) : St;
}

FString FOneSimNdi::UrlFor(const FString& Name)
{
	FindSources(0);   // 기다리지 않고 지금 보이는 목록을 새로 읽는다
	FScopeLock L(&FinderLock);
	return Urls.FindRef(Name);
}

uint32 FOneSimNdiReceiver::Run()
{
	FOneSimNdi* Api = FOneSimNdi::Get();
	if (!Api)
	{
		FScopeLock L(&Lock);
		State = 5;
		return 1;
	}
	const FTCHARToUTF8 Name(*Source);
	const FTCHARToUTF8 RecvName(TEXT("One Simulation (Unreal)"));
	// 주소를 같이 넘기면 NDI가 이름으로 다시 찾지 않아 첫 화면이 빨리 뜬다(UE 5.7·5.8에서 약 4초 → 0.6초 이내).
	// 창을 열자마자 고르면 아직 목록에 없을 수 있어 최대 1.5초까지 0.05초마다 다시 찾는다
	FString UrlStr = Api->UrlFor(Source);
	for (int32 i = 0; i < 30 && UrlStr.IsEmpty() && !bStop; ++i)
	{
		FPlatformProcess::Sleep(0.05f);
		UrlStr = Api->UrlFor(Source);
	}
	auto Connect = [&](const FString& U) -> void*
	{
		const FTCHARToUTF8 Url(*U);
		FOneSimNdi::FRecvCreateV3 Cfg;
		Cfg.Source = { Name.Get(), U.IsEmpty() ? nullptr : Url.Get() };
		Cfg.ColorFormat = bYuvWanted ? RecvColorUyvyBgra : RecvColorBgrxBgra;
		Cfg.Bandwidth = RecvBandwidthHighest;
		Cfg.bAllowVideoFields = false;
		Cfg.RecvName = RecvName.Get();
		return Api->RecvCreate(&Cfg);
	};
	void* Recv = Connect(UrlStr);
	if (!Recv)
	{
		FScopeLock L(&Lock);
		State = 1;
		return 1;
	}
	double NextUrlCheck = FPlatformTime::Seconds() + 2.0;
	// 프레임이 안 오면 찾기를 새로 만들어 다시 연결한다. 송출 맥의 와이파이·랜선이 바뀌면 찾기가 옛 주소를 계속 줘서
	// 언리얼을 다시 켜기 전에는 돌아오지 않았다(2027-01-02 학교 PC). 송출이 그냥 꺼진 경우도 있으니 6초부터 30초까지 간격을 늘린다
	double LastVideo = FPlatformTime::Seconds();
	double RescueGap = 6.0;
	double StreakStart = -1.0;   // 프레임이 1초 안 간격으로 이어지기 시작한 때. 일시정지한 송출은 다시 붙을 때마다 정지 화면 1장을 보내므로, 3초 넘게 이어질 때만 간격을 6초로 되돌린다
	FString DeadUrl;   // 프레임이 끊긴 주소. 2초 주소 확인이 이 주소로 되돌려 붙지 않게 한다
	TArray<uint8> Back;
	while (!bStop)
	{
		if (FPlatformTime::Seconds() - LastVideo > RescueGap)
		{
			Api->RestartFinder(1000);
			if (bStop) break;
			// 찾기가 방금 끊긴 주소를 또 주면(맥이 유선·와이파이 두 주소로 보일 때) 주소 없이 이름만 넘겨 NDI가 닿는 주소를 고르게 한다
			FString Now = Api->UrlFor(Source);
			if (Now == UrlStr) { DeadUrl = UrlStr; Now.Reset(); }
			UE_LOG(LogOneSim, Log, TEXT("NDI 다시 연결: %s → %s"), *Source, Now.IsEmpty() ? TEXT("(이름으로 찾기)") : *Now);
			if (void* R2 = Connect(Now))
			{
				Api->RecvDestroy(Recv);
				Recv = R2;
				UrlStr = Now;
			}
			LastVideo = FPlatformTime::Seconds();
			RescueGap = FMath::Min(RescueGap * 2.0, 30.0);
			StreakStart = -1.0;
			NextUrlCheck = FPlatformTime::Seconds() + 2.0;
			FScopeLock L(&Lock);
			if (State == 4) State = 2;
		}
		FOneSimNdi::FVideoFrameV2 F;
		FMemory::Memzero(F);
		// 송출 프로그램을 다시 켜면 주소(포트)가 바뀌고, 옛 주소를 다른 NDI 송출이 차지하면 그 영상을 계속 받는다.
		// 2초마다 지금 주소를 확인해 바뀌었으면 새 주소로 다시 연결한다
		if (FPlatformTime::Seconds() >= NextUrlCheck)
		{
			NextUrlCheck = FPlatformTime::Seconds() + 2.0;
			const FString Now = Api->UrlFor(Source);
			// 이름으로만 붙은 동안(UrlStr 비어 있음)은 NDI가 주소를 고르게 두고 건드리지 않는다
			if (!UrlStr.IsEmpty() && !Now.IsEmpty() && Now != UrlStr && Now != DeadUrl)
			{
				if (void* R2 = Connect(Now))
				{
					Api->RecvDestroy(Recv);
					Recv = R2;
					UrlStr = Now;
					FScopeLock L(&Lock);
					State = 2;
				}
			}
		}
		const int32 Type = Api->RecvCapture(Recv, &F, nullptr, nullptr, 100);
		if (Type == FrameTypeError)
		{
			FScopeLock L(&Lock);
			State = 3;
			continue;
		}
		if (Type != FrameTypeVideo || !F.Data) continue;
		const int32 FW = F.XRes, FH = F.YRes, Stride = F.LineStride;
		const bool bYuv = F.FourCC == FourCCUyvy;
		const int32 Row = FW * (bYuv ? 2 : 4);
		if (FW > 1 && FH > 0 && FW <= 16384 && FH <= 16384 && Stride >= Row && (!bYuv || FW % 2 == 0))
		{
			Back.SetNumUninitialized(Row * FH, EAllowShrinking::No);
			if (Stride == Row) FMemory::Memcpy(Back.GetData(), F.Data, int64(Row) * FH);   // 한 번에
			else for (int32 Y = 0; Y < FH; ++Y) FMemory::Memcpy(Back.GetData() + int64(Y) * Row, F.Data + int64(Y) * Stride, Row);
			FScopeLock L(&Lock);
			Swap(Back, Pixels);
			W = FW; H = FH; bFrameYuv = bYuv; bNew = true; ++Frames;
			State = 4; LastFrameTime = FPlatformTime::Seconds();
			const double T = LastFrameTime;
			DeadUrl.Reset();
			if (StreakStart < 0.0 || T - LastVideo > 1.0) StreakStart = T;
			if (T - StreakStart > 3.0) RescueGap = 6.0;
			LastVideo = T;
		}
		Api->RecvFreeVideo(Recv, &F);
	}
	Api->RecvDestroy(Recv);
	return 0;
}

namespace
{
	TMap<FString, TWeakPtr<FOneSimNdiFeed>> GFeeds;
	std::atomic<int32> GRetiring{0};   // 백그라운드에서 끝나길 기다리는 수신기 수
	bool GShuttingDown = false;
}

TSharedRef<FOneSimNdiFeed> FOneSimNdiFeed::Get(const FString& Source, bool bYuv)
{
	check(IsInGameThread());
	const FString Key = Source + (bYuv ? TEXT("|yuv") : TEXT("|bgra"));
	if (TSharedPtr<FOneSimNdiFeed> F = GFeeds.FindRef(Key).Pin()) return F.ToSharedRef();
	TSharedRef<FOneSimNdiFeed> F = MakeShared<FOneSimNdiFeed>(Source, bYuv);
	GFeeds.Add(Key, F);
	return F;
}

void FOneSimNdiFeed::FinishAll()
{
	GShuttingDown = true;
	for (const TPair<FString, TWeakPtr<FOneSimNdiFeed>>& P : GFeeds) if (TSharedPtr<FOneSimNdiFeed> F = P.Value.Pin()) F->Receiver->Finish();
	// 소스를 바꾸며 백그라운드로 넘긴 수신기도 NDIlib_destroy 전에 끝나야 한다(최대 3초)
	for (int32 i = 0; i < 600 && GRetiring.load() > 0; ++i) FPlatformProcess::Sleep(0.005f);
}

FOneSimNdiFeed::~FOneSimNdiFeed()
{
	if (Receiver && !GShuttingDown)
	{
		Receiver->RequestStop();
		++GRetiring;
		FOneSimNdiReceiver* R = Receiver.Release();
		Async(EAsyncExecution::ThreadPool, [R]() { delete R; --GRetiring; });
	}
	for (auto It = GFeeds.CreateIterator(); It; ++It) if (!It->Value.IsValid()) It.RemoveCurrent();
}

void FOneSimNdiFeed::Update()
{
	if (LastFrame == GFrameCounter) return;
	LastFrame = GFrameCounter;
	int32 FW = 0, FH = 0;
	bool bYuv = false;
	if (!Receiver->TakeFrame(Buf, FW, FH, bYuv)) return;
	const int32 TW = bYuv ? FW / 2 : FW;
	if (!Tex || bTexYuv != bYuv || TexW != TW || Tex->GetSizeY() != FH)
	{
		Tex = UTexture2D::CreateTransient(TW, FH, PF_B8G8R8A8);
		// UYVY는 날것 그대로(색 공간 변환·보간 없이) 읽어 라이트 함수가 RGB로 푼다
		Tex->SRGB = !bYuv;
		Tex->Filter = bYuv ? TF_Nearest : TF_Bilinear;
		Tex->UpdateResource();
		bTexYuv = bYuv; TexW = TW;
	}
	// 버퍼를 렌더 스레드로 넘기고(복사 없음) 다 쓰면 지운다
	TArray<uint8>* Owned = new TArray<uint8>(MoveTemp(Buf));
	FUpdateTextureRegion2D* Region = new FUpdateTextureRegion2D(0, 0, 0, 0, TW, FH);
	Tex->UpdateTextureRegions(0, 1, Region, TW * 4, 4, Owned->GetData(),
		[Owned](uint8*, const FUpdateTextureRegion2D* R) { delete Owned; delete R; });
}
