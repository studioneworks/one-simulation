// Copyright (c) 2026 studioneworks. All rights reserved.
#include "OneSimActions.h"
#include "OneSimMaterials.h"
#include "OneSimProjector.h"
#include "OneSimLocale.h"
#include "Components/StaticMeshComponent.h"
#include "Editor.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/Selection.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "EngineUtils.h"
#include "FileHelpers.h"
#include "LevelEditorViewport.h"
#include "Materials/MaterialInterface.h"
#include "ScopedTransaction.h"
#include "UObject/Package.h"

#define LOCTEXT_NAMESPACE "OneSimActions"

namespace
{
	const FName ExposureTag(TEXT("OneSimExposure"));

	void SavePackages(TArray<UPackage*>& Pkgs)
	{
		if (!Pkgs.Num()) return;
		for (UPackage* P : Pkgs) P->MarkPackageDirty();
		UEditorLoadingAndSavingUtils::SavePackages(Pkgs, true);
	}

	void ViewTransform(FVector& Loc, FRotator& Rot)
	{
		Loc = FVector(0, 0, 200); Rot = FRotator::ZeroRotator;
		if (FLevelEditorViewportClient* V = GCurrentLevelEditingViewportClient)
		{
			Loc = V->GetViewLocation();
			Rot = V->GetViewRotation();
		}
	}

	FString UniqueLabel(UWorld* W, const FString& Base)
	{
		int32 N = 0;   // 방금 만든 것까지 세므로 0부터
		for (TActorIterator<AOneSimProjector> It(W); It; ++It) ++N;
		return FString::Printf(TEXT("%s %d"), *Base, N);
	}
}

UWorld* OneSimActions::EditorWorld()
{
	return GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
}

void OneSimActions::Select(AOneSimProjector* P)
{
	if (!GEditor || !P) return;
	GEditor->SelectNone(false, true, false);
	GEditor->SelectActor(P, true, true, true);
}

AOneSimProjector* OneSimActions::AddProjector(const FString& ModelId)
{
	UWorld* W = EditorWorld();
	if (!W) return nullptr;
	FVector Loc; FRotator Rot;
	ViewTransform(Loc, Rot);
	TArray<UPackage*> Pkgs;
	UMaterialInterface* LF = OneSimMaterials::ProjectorLightFunction(Pkgs);
	SavePackages(Pkgs);

	FScopedTransaction Tx(LOCTEXT("Add", "Add One Simulation projector"));
	const FRotator Aim(Rot.Pitch, Rot.Yaw, 0);
	AOneSimProjector* A = W->SpawnActor<AOneSimProjector>(Loc + Aim.Vector() * 60.0, Aim);   // 시점 바로 앞, 보는 방향으로
	if (!A) return nullptr;
	A->LightFunctionMaterial = LF;
	A->SetActorLabel(UniqueLabel(W, OneSimLocale::S(TEXT("Projector"), TEXT("프로젝터"))));
	A->SetModel(ModelId);
	Select(A);
	return A;
}

AOneSimProjector* OneSimActions::Duplicate(AOneSimProjector* Src)
{
	UWorld* W = EditorWorld();
	if (!W || !Src) return nullptr;
	FScopedTransaction Tx(LOCTEXT("Dup", "Duplicate One Simulation projector"));
	FActorSpawnParameters SP;
	SP.Template = Src;
	AOneSimProjector* A = W->SpawnActor<AOneSimProjector>(Src->GetClass(), Src->GetActorLocation() + Src->GetActorRightVector() * 100.0, Src->GetActorRotation(), SP);
	if (!A) return nullptr;
	A->SetActorLabel(UniqueLabel(W, OneSimLocale::S(TEXT("Projector"), TEXT("프로젝터"))));
	A->SetFolderPath(Src->GetFolderPath());
	A->ApplySettings();
	Select(A);
	return A;
}

void OneSimActions::Delete(AOneSimProjector* P)
{
	UWorld* W = EditorWorld();
	if (!W || !P) return;
	FScopedTransaction Tx(LOCTEXT("Del", "Delete One Simulation projector"));
	GEditor->SelectNone(false, true, false);
	W->EditorDestroyActor(P, true);
}

void OneSimActions::AddScreen(int32 Preset, double WidthM, double HeightM)
{
	UWorld* W = EditorWorld();
	if (!W) return;
	TArray<UPackage*> Pkgs;
	UMaterialInterface* Mat = OneSimMaterials::ScreenPreset(Preset, Pkgs);
	SavePackages(Pkgs);
	UStaticMesh* Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
	if (!Plane) return;

	FVector Loc; FRotator Rot;
	ViewTransform(Loc, Rot);
	FVector Dir = Rot.Vector(); Dir.Z = 0;
	if (!Dir.Normalize()) Dir = FVector::ForwardVector;
	// 평면(100×100 cm, 법선 +Z)을 세워 시점을 바라보게: 로컬 Z = 시점 쪽, 로컬 X = 위
	const FRotator R = FRotationMatrix::MakeFromZX(-Dir, FVector::UpVector).Rotator();

	FScopedTransaction Tx(LOCTEXT("Screen", "Add One Simulation screen"));
	AStaticMeshActor* A = W->SpawnActor<AStaticMeshActor>(Loc + Dir * 500.0, R);
	if (!A) return;
	UStaticMeshComponent* C = A->GetStaticMeshComponent();
	C->SetMobility(EComponentMobility::Movable);
	C->SetStaticMesh(Plane);
	for (int32 i = 0; i < C->GetNumMaterials(); ++i) C->SetMaterial(i, Mat);
	A->SetActorScale3D(FVector(FMath::Max(0.1, HeightM), FMath::Max(0.1, WidthM), 1.0));
	const OneSimMaterials::FScreenPreset& P = OneSimMaterials::ScreenPresets()[Preset];
	A->SetActorLabel(FString::Printf(TEXT("%s %.1fx%.1f m"), OneSimLocale::IsKorean() ? P.NameKo : P.NameEn, WidthM, HeightM));
	A->SetFolderPath(FName(TEXT("OneSimulation/Screens")));
	GEditor->SelectNone(false, true, false);
	GEditor->SelectActor(A, true, true, true);
}

int32 OneSimActions::ApplyScreenToSelection(int32 Preset)
{
	if (!GEditor) return 0;
	TArray<UPackage*> Pkgs;
	UMaterialInterface* Mat = OneSimMaterials::ScreenPreset(Preset, Pkgs);
	SavePackages(Pkgs);
	if (!Mat) return 0;
	FScopedTransaction Tx(LOCTEXT("Apply", "Apply One Simulation screen material"));
	int32 N = 0;
	for (FSelectionIterator It(GEditor->GetSelectedActorIterator()); It; ++It)
	{
		AActor* A = Cast<AActor>(*It);
		if (!A || A->IsA<AOneSimProjector>()) continue;
		TArray<UStaticMeshComponent*> Comps;
		A->GetComponents(Comps);
		for (UStaticMeshComponent* C : Comps)
		{
			C->Modify();
			for (int32 i = 0; i < C->GetNumMaterials(); ++i) C->SetMaterial(i, Mat);
			++N;
		}
	}
	return N;
}

FString OneSimActions::FitExposure()
{
	UWorld* W = EditorWorld();
	if (!W) return FString();
	double Nits = 0;
	int32 Missed = 0;
	for (TActorIterator<AOneSimProjector> It(W); It; ++It)
	{
		if (!It->bProjectorOn) continue;
		double Lux, Dist; FVector2D Size;
		if (It->CenterReadout(Lux, Dist, Size)) Nits = FMath::Max(Nits, Lux * It->BrightnessScale * 0.8 / PI);
		else ++Missed;
	}
	if (Nits <= 0)
		return OneSimLocale::S(TEXT("No projector hits a surface. Turn a projector on and aim it at a mesh with collision."),
			TEXT("면에 닿는 프로젝터가 없습니다. 프로젝터를 켜고 충돌이 있는 메시를 향하게 하세요."));

	APostProcessVolume* V = nullptr;
	for (TActorIterator<APostProcessVolume> It(W); It; ++It) if (It->Tags.Contains(ExposureTag)) { V = *It; break; }
	FScopedTransaction Tx(LOCTEXT("Exposure", "Fit exposure to projectors"));
	if (!V)
	{
		V = W->SpawnActor<APostProcessVolume>(FVector::ZeroVector, FRotator::ZeroRotator);
		V->Tags.Add(ExposureTag);
		V->SetFolderPath(FName(TEXT("OneSimulation")));
	}
	V->Modify();
	// 언리얼 장면 값 ≈ cd/m², 물리 카메라 노출을 끄면 장면 값 × 2^보정 → 흰 면 휘도가 1.0이 되게
	const float Bias = (float)FMath::Clamp(-FMath::Log2(Nits), -14.0, 4.0);
	V->bUnbound = true;
	FPostProcessSettings& S = V->Settings;
	S.bOverride_AutoExposureMethod = true; S.AutoExposureMethod = AEM_Manual;
	S.bOverride_AutoExposureBias = true; S.AutoExposureBias = Bias;
	S.bOverride_AutoExposureApplyPhysicalCameraExposure = true; S.AutoExposureApplyPhysicalCameraExposure = false;
	V->SetActorLabel(FString::Printf(TEXT("Exposure (white %.0f nit)"), Nits));
	FString Msg = FString::Printf(TEXT("%s %.0f nit · %s %.2f"), *OneSimLocale::S(TEXT("Brightest image center:"), TEXT("가장 밝은 화면 가운데:")), Nits,
		*OneSimLocale::S(TEXT("exposure"), TEXT("노출")), Bias);
	if (Missed) Msg += FString::Printf(TEXT(" · %s %d"), *OneSimLocale::S(TEXT("not hitting a surface:"), TEXT("면에 안 닿는 프로젝터:")), Missed);
	return Msg;
}

#undef LOCTEXT_NAMESPACE
