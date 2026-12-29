#pragma once

#include "CoreMinimal.h"

class UMaterial;
class UPackage;

/** 플러그인이 쓰는 기본 재질을 /Game/OneSimulation/Materials에 (없으면) 만든다 */
namespace OneSimMaterials
{
	/** 불투명 양면 표면: BaseColor·Roughness·Metallic·Emissive */
	UMaterial* Surface(TArray<UPackage*>& NewPackages);
	/** 반투명(샤막 등): 위 + Opacity */
	UMaterial* SurfaceTranslucent(TArray<UPackage*>& NewPackages);
	/** 프로젝터 라이트 함수 */
	UMaterial* ProjectorLightFunction(TArray<UPackage*>& NewPackages);
	/** 라이트 함수 그래프 짜기(이전 버전 재질을 고칠 때도) */
	void ProjectorGraph(UMaterial* M);
}
