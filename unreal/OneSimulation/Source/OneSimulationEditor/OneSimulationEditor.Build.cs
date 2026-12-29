// Copyright (c) 2026 studioneworks. All rights reserved.
using UnrealBuildTool;

public class OneSimulationEditor : ModuleRules
{
	public OneSimulationEditor(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new string[]
		{
			"OneSimulation", "UnrealEd", "Slate", "SlateCore", "ToolMenus", "DesktopPlatform",
			"Json", "InputCore", "EditorFramework", "LevelEditor", "MeshDescription", "StaticMeshDescription", "MaterialEditor", "AssetRegistry", "AssetTools", "Projects"
		});
	}
}
