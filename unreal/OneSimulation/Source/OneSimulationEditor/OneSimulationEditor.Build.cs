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
			"Json", "MeshDescription", "StaticMeshDescription", "MaterialEditor", "AssetRegistry", "AssetTools"
		});
	}
}
