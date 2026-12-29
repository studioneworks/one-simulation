// Copyright (c) 2026 studioneworks. All rights reserved.
#pragma once

#include "CoreMinimal.h"

class UMaterial;
class UPackage;
class UMaterialInterface;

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

	/** 투사 스크린 종류. 투과율(Pass)만큼 빛이 지나가 뒤쪽 무대에 맺힌다 */
	struct FScreenPreset
	{
		const TCHAR* Id;          // 에셋 이름 뒤에 붙는다
		const TCHAR* NameEn;
		const TCHAR* NameKo;
		FLinearColor Color;       // 선형 반사율
		float Pass;               // 0..0.95
		float Roughness;
	};
	const TArray<FScreenPreset>& ScreenPresets();
	/** 마스크 재질(촘촘한 점 무늬로 Pass만큼 구멍): 보이는 면과 그림자가 같은 비율로 빛을 통과시킨다 */
	UMaterial* Screen(TArray<UPackage*>& NewPackages);
	/** 종류별 재질 인스턴스(/Game/OneSimulation/Materials/Screens/MI_Screen_<Id>), 없으면 만든다 */
	UMaterialInterface* ScreenPreset(int32 Index, TArray<UPackage*>& NewPackages);
}
