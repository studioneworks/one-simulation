using UnrealBuildTool;

public class OneSimulation : ModuleRules
{
	public OneSimulation(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new string[] { "RenderCore", "RHI", "Projects" });
		// NDI 런타임(Processing.NDI.Lib.x64.dll)은 넣지 않는다. 사용자가 설치한 NDI Tools/Runtime을 실행 중에 불러온다.
	}
}
