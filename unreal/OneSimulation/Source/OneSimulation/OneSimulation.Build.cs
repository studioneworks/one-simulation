// Copyright (c) 2026 studioneworks. All rights reserved.
using UnrealBuildTool;

public class OneSimulation : ModuleRules
{
	public OneSimulation(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new string[] { "RenderCore", "RHI", "Projects", "Json" });
		// 프로젝터 목록(JSON)을 패키지 빌드에도 넣는다
		RuntimeDependencies.Add(System.IO.Path.Combine(PluginDirectory, "Resources", "Projectors.json"));
		// NDI 런타임(Processing.NDI.Lib.x64.dll)은 넣지 않는다. 사용자가 설치한 NDI Tools/Runtime을 실행 중에 불러온다.
	}
}
