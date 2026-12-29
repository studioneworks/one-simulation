// Copyright (c) 2026 studioneworks. All rights reserved.
#include "Modules/ModuleManager.h"
#include "Misc/CoreDelegates.h"
#include "OneSimNdi.h"

DEFINE_LOG_CATEGORY(LogOneSim);

class FOneSimulationModule : public IModuleInterface
{
public:
	// 엔진 종료 직전에 NDI 수신 스레드와 라이브러리를 정리한다(안 하면 에디터를 닫아도 프로세스가 남는다)
	virtual void StartupModule() override { PreExit = FCoreDelegates::OnEnginePreExit.AddStatic(&FOneSimNdi::Shutdown); }
	virtual void ShutdownModule() override
	{
		FCoreDelegates::OnEnginePreExit.Remove(PreExit);
		FOneSimNdi::Shutdown();
	}

private:
	FDelegateHandle PreExit;
};

IMPLEMENT_MODULE(FOneSimulationModule, OneSimulation)
