// Copyright (c) 2026 studioneworks. All rights reserved.
// One Simulation이 내보낸 GLB(glTF 2.0 바이너리) 읽기. 우리 내보내기가 쓰는 것만 읽는다:
// 삼각형 메시(POSITION·NORMAL·indices), pbrMetallicRoughness 색·거칠기·금속, 발광, 불투명도, scene extras.
#pragma once

#include "CoreMinimal.h"
#include "Dom/JsonObject.h"

struct FOneSimGlbMaterial
{
	FString Name;
	FLinearColor BaseColor = FLinearColor(0.6f, 0.6f, 0.6f, 1.f);   // 선형
	float Roughness = 0.8f;
	float Metallic = 0.f;
	FLinearColor Emissive = FLinearColor::Black;
	bool bBlend = false;
};

struct FOneSimGlbPrimitive
{
	TArray<FVector3f> Positions;   // glTF 좌표(m, Y 위, 오른손)
	TArray<FVector3f> Normals;     // 없으면 비어 있음
	TArray<uint32> Indices;
	int32 Material = -1;
};

struct FOneSimGlbNode
{
	FString Name;
	TArray<FOneSimGlbPrimitive> Primitives;
	TSharedPtr<FJsonObject> Extras;
};

struct FOneSimGlb
{
	TArray<FOneSimGlbNode> Nodes;
	TArray<FOneSimGlbMaterial> Materials;
	TSharedPtr<FJsonObject> SceneExtras;   // 프로젝터·조명 등(format: "one-simulation/unreal")

	/** 실패하면 false, Error에 이유 */
	bool Load(const FString& Path, FString& Error);
};

/** glTF(m, Y 위, 오른손: X 오른쪽, -Z 앞) → 언리얼(cm, Z 위, 왼손: X 앞, Y 오른쪽) */
inline FVector OneSimToUE(double X, double Y, double Z, double Scale = 100.0) { return FVector(-Z, X, Y) * Scale; }
inline FVector OneSimDirToUE(double X, double Y, double Z) { return FVector(-Z, X, Y).GetSafeNormal(); }
