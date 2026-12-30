// Copyright (c) 2026 studioneworks. All rights reserved.
// Projector & lens catalog (Resources/Projectors.json, generated from the One Simulation web app list).
// 프로젝터·렌즈 목록. 웹앱 src/data/projectors.js에서 scripts/make-unreal-catalog.mjs로 만든다.
#pragma once

#include "CoreMinimal.h"

struct ONESIMULATION_API FOneSimLens
{
	FString Id, NameEn, Type, TypeEn;
	double TrMin = 1, TrMax = 1;
	bool bShiftV = false, bShiftH = false;   // 렌즈가 본체 시프트 범위를 덮어쓰는지
	FVector2D ShiftV = FVector2D::ZeroVector, ShiftH = FVector2D::ZeroVector;
	bool bDigitalZoom = false;

	FString DisplayName() const;
	FString DisplayType() const;
};

struct ONESIMULATION_API FOneSimModel
{
	FString Id, Brand, Model, Tech, TechEn, DefaultLens;
	double Lumens = 0;
	FIntPoint Res = FIntPoint(1920, 1200);
	bool bDims = false;
	FVector Dims = FVector::ZeroVector;      // 폭·높이·깊이(m)
	bool bLensOffset = false;
	FVector2D LensOffset = FVector2D::ZeroVector;   // 본체 중심에서 렌즈 중심(m): x 프로젝터 오른쪽, y 위
	FVector2D ShiftV = FVector2D::ZeroVector, ShiftH = FVector2D::ZeroVector;   // %
	TArray<FOneSimLens> Lenses;

	const FOneSimLens* FindLens(const FString& LensId) const;   // 없으면 기본 렌즈, 그것도 없으면 첫 렌즈
	FVector2D ShiftVFor(const FOneSimLens& L) const { return L.bShiftV ? L.ShiftV : ShiftV; }
	FVector2D ShiftHFor(const FOneSimLens& L) const { return L.bShiftH ? L.ShiftH : ShiftH; }
	FString DisplayName() const { return Brand + TEXT(" ") + Model; }
};

struct ONESIMULATION_API FOneSimPicMode
{
	FString Id, Name;
	double K = 1;
};

class ONESIMULATION_API FOneSimCatalog
{
public:
	static const FOneSimCatalog& Get();

	const FOneSimModel* Find(const FString& Id) const;
	const FOneSimPicMode* FindPicMode(const FString& Id) const;
	/** 줌 손실: 망원 쪽으로 갈수록 어두워짐(웹앱 zoomFactor와 같은 근사) */
	double ZoomFactor(const FOneSimLens& L, double Tr) const;
	/** 광원 시간 손실: 수명(밝기 50%) 기준 지수 감소 */
	double AgeFactor(double Hours) const { return FMath::Pow(0.5, FMath::Max(0.0, Hours) / LifeHours); }

	TArray<FOneSimModel> Models;
	TArray<FString> Brands;
	TArray<FOneSimPicMode> PicModes;
	double ZoomLossPerDoubling = 0.3;
	double LifeHours = 20000;
	double EdgeDefault = 85;
	FString LoadError;

private:
	void Load();
};
