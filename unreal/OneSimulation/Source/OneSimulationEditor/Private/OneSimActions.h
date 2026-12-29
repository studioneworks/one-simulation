// Copyright (c) 2026 studioneworks. All rights reserved.
// Editor actions used by the One Simulation window (창에서 쓰는 동작들)
#pragma once

#include "CoreMinimal.h"

class AOneSimProjector;
class UWorld;

namespace OneSimActions
{
	UWorld* EditorWorld();
	/** 지금 뷰포트 시점에서, 보는 방향으로 비추는 프로젝터를 놓는다 */
	AOneSimProjector* AddProjector(const FString& ModelId);
	AOneSimProjector* Duplicate(AOneSimProjector* Src);
	void Delete(AOneSimProjector* P);
	/** 뷰포트 앞 5 m에 시점을 바라보는 평면 스크린(가로·세로 m) */
	void AddScreen(int32 Preset, double WidthM, double HeightM);
	/** 선택한 스태틱 메시의 모든 재질 칸에 스크린 재질 */
	int32 ApplyScreenToSelection(int32 Preset);
	/** 켜진 프로젝터 중 가장 밝은 화면 가운데 흰 면(반사율 0.8)이 화면 흰색이 되게 수동 노출 볼륨을 맞춘다. 결과 문구 */
	FString FitExposure();
	void Select(AOneSimProjector* P);
}
