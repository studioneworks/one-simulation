// Copyright (c) 2026 studioneworks. All rights reserved.
#include "Modules/ModuleManager.h"
#include "OneSimImporter.h"
#include "OneSimLocale.h"
#include "SOneSimPanel.h"
#include "Framework/Docking/TabManager.h"
#include "ToolMenus.h"
#include "Styling/AppStyle.h"
#include "Widgets/Docking/SDockTab.h"
#include "Framework/Application/SlateApplication.h"

#define LOCTEXT_NAMESPACE "OneSimulationEditor"

class FOneSimulationEditorModule : public IModuleInterface
{
public:
	virtual void StartupModule() override
	{
		FGlobalTabmanager::Get()->RegisterNomadTabSpawner(SOneSimPanel::TabName, FOnSpawnTab::CreateStatic(&FOneSimulationEditorModule::SpawnTab))
			.SetDisplayName(LOCTEXT("TabTitle", "One Simulation"))
			.SetTooltipText(OneSimLocale::T(TEXT("Projectors, lenses, NDI input and screens"), TEXT("프로젝터·렌즈·NDI 입력·스크린")))
			.SetIcon(FSlateIcon(FAppStyle::GetAppStyleSetName(), "ClassIcon.SpotLight"))
			.SetMenuType(ETabSpawnerMenuType::Hidden);
		UToolMenus::RegisterStartupCallback(FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FOneSimulationEditorModule::RegisterMenus));
	}

	virtual void ShutdownModule() override
	{
		UToolMenus::UnRegisterStartupCallback(this);
		UToolMenus::UnregisterOwner(this);
		if (FSlateApplication::IsInitialized()) FGlobalTabmanager::Get()->UnregisterNomadTabSpawner(SOneSimPanel::TabName);
	}

private:
	static TSharedRef<SDockTab> SpawnTab(const FSpawnTabArgs&)
	{
		return SNew(SDockTab).TabRole(ETabRole::NomadTab) [ SNew(SOneSimPanel) ];
	}

	static void OpenTab() { FGlobalTabmanager::Get()->TryInvokeTab(SOneSimPanel::TabName); }

	void RegisterMenus()
	{
		FToolMenuOwnerScoped Owner(this);
		const FUIAction Open(FExecuteAction::CreateStatic(&FOneSimulationEditorModule::OpenTab));
		const FUIAction Import(FExecuteAction::CreateStatic(&OneSimImporter::ImportWithDialog));
		const FText OpenLabel = OneSimLocale::T(TEXT("One Simulation Window"), TEXT("One Simulation 창"));
		const FText OpenTip = OneSimLocale::T(TEXT("Place and control projectors, NDI input and screens"), TEXT("프로젝터·NDI 입력·스크린을 놓고 조절합니다"));
		const FText ImportLabel = OneSimLocale::T(TEXT("Import One Simulation File..."), TEXT("One Simulation 파일 불러오기..."));
		const FText ImportTip = OneSimLocale::T(TEXT("Import a .glb exported from the One Simulation web app (venue, projectors, lights)"),
			TEXT("One Simulation 웹앱의 \"언리얼로 내보내기 (.glb)\" 파일을 지금 레벨로 불러옵니다"));
		const FSlateIcon Icon(FAppStyle::GetAppStyleSetName(), "ClassIcon.SpotLight");

		if (UToolMenu* Tools = UToolMenus::Get()->ExtendMenu("LevelEditor.MainMenu.Tools"))
		{
			FToolMenuSection& S = Tools->FindOrAddSection("OneSimulation", LOCTEXT("Section", "One Simulation"));
			S.AddMenuEntry("OneSimOpen", OpenLabel, OpenTip, Icon, Open);
			S.AddMenuEntry("OneSimImport", ImportLabel, ImportTip, FSlateIcon(FAppStyle::GetAppStyleSetName(), "LevelEditor.Tabs.Viewports"), Import);
			S.AddMenuEntry("OneSimExample", OneSimLocale::T(TEXT("Load Example Black Box"), TEXT("예제 블랙박스 불러오기")),
				OneSimLocale::T(TEXT("A fictional 16 × 14 m black box with a back wall, a cube and two projectors, to try the plugin"), TEXT("플러그인을 바로 써 볼 수 있는 가상 블랙박스(16 × 14 m, 뒷벽·큐브·프로젝터 2대)")),
				FSlateIcon(FAppStyle::GetAppStyleSetName(), "LevelEditor.Tabs.Viewports"), FUIAction(FExecuteAction::CreateStatic(&OneSimImporter::ImportExample)));
		}
		if (UToolMenu* Bar = UToolMenus::Get()->ExtendMenu("LevelEditor.LevelEditorToolBar.PlayToolBar"))
		{
			FToolMenuSection& S = Bar->FindOrAddSection("OneSimulation");
			S.AddEntry(FToolMenuEntry::InitToolBarButton("OneSimOpenButton", Open, OpenLabel, OpenTip, Icon));
		}
	}
};

IMPLEMENT_MODULE(FOneSimulationEditorModule, OneSimulationEditor)

#undef LOCTEXT_NAMESPACE
