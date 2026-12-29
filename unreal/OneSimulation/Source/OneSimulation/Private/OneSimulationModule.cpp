#include "Modules/ModuleManager.h"
#include "OneSimNdi.h"

DEFINE_LOG_CATEGORY(LogOneSim);

class FOneSimulationModule : public IModuleInterface
{
public:
	virtual void ShutdownModule() override { FOneSimNdi::Shutdown(); }
};

IMPLEMENT_MODULE(FOneSimulationModule, OneSimulation)
