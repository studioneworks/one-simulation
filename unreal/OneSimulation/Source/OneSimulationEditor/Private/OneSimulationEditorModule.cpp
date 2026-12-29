#include "Modules/ModuleManager.h"
#include "OneSimImporter.h"
#include "ToolMenus.h"
#include "Styling/AppStyle.h"

#define LOCTEXT_NAMESPACE "OneSimulationEditor"

class FOneSimulationEditorModule : public IModuleInterface
{
public:
	virtual void StartupModule() override
	{
		UToolMenus::RegisterStartupCallback(FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FOneSimulationEditorModule::RegisterMenus));
	}

	virtual void ShutdownModule() override
	{
		UToolMenus::UnRegisterStartupCallback(this);
		UToolMenus::UnregisterOwner(this);
	}

private:
	void RegisterMenus()
	{
		FToolMenuOwnerScoped Owner(this);
		const FUIAction Action(FExecuteAction::CreateStatic(&OneSimImporter::ImportWithDialog));
		const FText Label = LOCTEXT("ImportLabel", "One Simulation 불러오기");
		const FText Tip = LOCTEXT("ImportTip", "One Simulation 웹앱의 \"언리얼로 내보내기 (.glb)\" 파일을 지금 레벨로 불러옵니다: 극장·스크린 메시, 프로젝터(위치·렌즈·NDI), 조명");
		const FSlateIcon Icon(FAppStyle::GetAppStyleSetName(), "LevelEditor.Tabs.Viewports");

		if (UToolMenu* Tools = UToolMenus::Get()->ExtendMenu("LevelEditor.MainMenu.Tools"))
		{
			FToolMenuSection& S = Tools->FindOrAddSection("OneSimulation", LOCTEXT("Section", "One Simulation"));
			S.AddMenuEntry("OneSimImport", Label, Tip, Icon, Action);
		}
		if (UToolMenu* Bar = UToolMenus::Get()->ExtendMenu("LevelEditor.LevelEditorToolBar.PlayToolBar"))
		{
			FToolMenuSection& S = Bar->FindOrAddSection("OneSimulation");
			S.AddEntry(FToolMenuEntry::InitToolBarButton("OneSimImportButton", Action, Label, Tip, Icon));
		}
	}
};

IMPLEMENT_MODULE(FOneSimulationEditorModule, OneSimulationEditor)

#undef LOCTEXT_NAMESPACE
