#include "OneSimNdi.h"
#include "HAL/PlatformProcess.h"
#include "HAL/RunnableThread.h"
#include "Misc/Paths.h"

namespace
{
	FOneSimNdi* GApi = nullptr;
	bool GTried = false;
	FString GOneSimNdiError;
	FCriticalSection GLoadLock;

	constexpr int32 RecvColorBgrxBgra = 0;   // NDIlib_recv_color_format_BGRX_BGRA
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
		GOneSimNdiError = TEXT("NDI 런타임을 찾지 못했습니다. NDI Tools(https://ndi.video/tools/)를 설치한 뒤 언리얼 에디터를 다시 켜 주세요.");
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
		&& Bind(Dll, TEXT("NDIlib_recv_destroy"), Api->RecvDestroy);
	if (!bOk)
	{
		GOneSimNdiError = TEXT("NDI 런타임 버전이 맞지 않습니다(필요한 함수가 없음). NDI Tools를 최신으로 다시 설치해 주세요.");
		FPlatformProcess::FreeDllHandle(Dll);
		delete Api;
		return nullptr;
	}
	if (!Init())
	{
		GOneSimNdiError = TEXT("NDI를 초기화하지 못했습니다(지원하지 않는 CPU).");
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
	FScopeLock L(&GLoadLock);
	if (GApi)
	{
		if (GApi->Finder) GApi->FindDestroy(GApi->Finder);
		// DLL은 내리지 않는다: 아직 끝나지 않은 수신 스레드가 있을 수 있다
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
	FindWait(Finder, bFirst ? WaitMs : 300);
	uint32 N = 0;
	const FSource* List = FindGetSources(Finder, &N);
	for (uint32 i = 0; List && i < FMath::Min<uint32>(N, 64); ++i)
	{
		if (List[i].Name) Names.Add(UTF8_TO_TCHAR(List[i].Name));
	}
	Names.Sort();
	return Names;
}

FOneSimNdiReceiver::FOneSimNdiReceiver(const FString& InSource) : Source(InSource)
{
	Thread = FRunnableThread::Create(this, TEXT("OneSimNdiReceiver"), 0, TPri_AboveNormal);
}

FOneSimNdiReceiver::~FOneSimNdiReceiver()
{
	bStop = true;
	if (Thread)
	{
		Thread->WaitForCompletion();
		delete Thread;
	}
}

bool FOneSimNdiReceiver::TakeFrame(TArray<uint8>& Out, int32& OutW, int32& OutH)
{
	FScopeLock L(&Lock);
	if (!bNew) return false;
	Swap(Out, Pixels);
	OutW = W; OutH = H;
	bNew = false;
	return true;
}

FString FOneSimNdiReceiver::Status() const
{
	FScopeLock L(&Lock);
	return Frames ? FString::Printf(TEXT("%s · %d×%d · %llu 프레임"), *State, W, H, Frames) : State;
}

uint32 FOneSimNdiReceiver::Run()
{
	FOneSimNdi* Api = FOneSimNdi::Get();
	if (!Api)
	{
		FScopeLock L(&Lock);
		State = FOneSimNdi::Error();
		return 1;
	}
	const FTCHARToUTF8 Name(*Source);
	const FTCHARToUTF8 RecvName(TEXT("One Simulation (Unreal)"));
	FOneSimNdi::FRecvCreateV3 Cfg;
	Cfg.Source = { Name.Get(), nullptr };
	Cfg.ColorFormat = RecvColorBgrxBgra;
	Cfg.Bandwidth = RecvBandwidthHighest;
	Cfg.bAllowVideoFields = false;
	Cfg.RecvName = RecvName.Get();
	void* Recv = Api->RecvCreate(&Cfg);
	if (!Recv)
	{
		FScopeLock L(&Lock);
		State = TEXT("NDI 수신기를 만들지 못했습니다");
		return 1;
	}
	TArray<uint8> Back;
	while (!bStop)
	{
		FOneSimNdi::FVideoFrameV2 F;
		FMemory::Memzero(F);
		const int32 Type = Api->RecvCapture(Recv, &F, nullptr, nullptr, 100);
		if (Type == FrameTypeError)
		{
			FScopeLock L(&Lock);
			State = TEXT("연결 끊김 · 다시 찾는 중");
			continue;
		}
		if (Type != FrameTypeVideo || !F.Data) continue;
		const int32 FW = F.XRes, FH = F.YRes, Stride = F.LineStride;
		if (FW > 0 && FH > 0 && FW <= 16384 && FH <= 16384 && Stride >= FW * 4)
		{
			Back.SetNumUninitialized(FW * FH * 4, EAllowShrinking::No);
			for (int32 Y = 0; Y < FH; ++Y)
			{
				FMemory::Memcpy(Back.GetData() + Y * FW * 4, F.Data + int64(Y) * Stride, FW * 4);
			}
			FScopeLock L(&Lock);
			Swap(Back, Pixels);
			W = FW; H = FH; bNew = true; ++Frames;
			State = TEXT("받는 중");
		}
		Api->RecvFreeVideo(Recv, &F);
	}
	Api->RecvDestroy(Recv);
	return 0;
}
