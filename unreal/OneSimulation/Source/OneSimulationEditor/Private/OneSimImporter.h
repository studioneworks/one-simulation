// Copyright (c) 2026 studioneworks. All rights reserved.
#pragma once

#include "CoreMinimal.h"

/** One Simulation GLB를 지금 레벨로 불러온다: 메시(에셋으로 저장)·프로젝터·조명 */
namespace OneSimImporter
{
	/** 파일 고르기 창부터 */
	void ImportWithDialog();
	/** 플러그인에 들어 있는 예제 극장(가상 블랙박스, Resources/Examples/Example_BlackBox.glb)을 불러온다 */
	void ImportExample();
	/** 결과 요약 문구를 돌려준다. 실패하면 false */
	bool Import(const FString& Path, FString& OutMessage);
}
