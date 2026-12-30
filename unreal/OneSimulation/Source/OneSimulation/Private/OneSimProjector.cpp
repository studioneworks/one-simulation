// Copyright (c) 2026 studioneworks. All rights reserved.
#include "OneSimProjector.h"
#include "OneSimNdi.h"
#include "OneSimCatalog.h"
#include "OneSimLocale.h"
#include "Components/SpotLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "DrawDebugHelpers.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "UObject/ConstructorHelpers.h"
#include "TextureResource.h"
#include "EngineUtils.h"

const TCHAR* AOneSimProjector::LightFunctionPath = TEXT("/Game/OneSimulation/Materials/M_OneSimProjectorLF.M_OneSimProjectorLF");

namespace
{
	// 라이트 함수 재질의 파라미터 이름(에디터 모듈의 재질 생성 코드와 같아야 한다)
	const FName PPos(TEXT("ProjPos")), PFwd(TEXT("ProjFwd")), PRight(TEXT("ProjRight")), PUp(TEXT("ProjUp"));
	const FName PFL(TEXT("FrustumL")), PFR(TEXT("FrustumR")), PFB(TEXT("FrustumB")), PFT(TEXT("FrustumT")), PChannel(TEXT("Channel")), PMono(TEXT("Mono")), PEdge(TEXT("Edge")), PRMax(TEXT("RMax3")), PVideo(TEXT("Video")), PYuvW(TEXT("YuvW")), PCrop(TEXT("Crop"));

	USpotLightComponent* MakeLight(AActor* Owner, USceneComponent* Parent, const TCHAR* Name)
	{
		USpotLightComponent* L = Owner->CreateDefaultSubobject<USpotLightComponent>(Name);
		L->SetupAttachment(Parent);
		L->SetMobility(EComponentMobility::Movable);
		L->bUseInverseSquaredFalloff = true;
		L->IntensityUnits = ELightUnits::Candelas;
		L->AttenuationRadius = 10000.f;   // 100 m
		L->SourceRadius = 0.f;            // 점광원: 가상 그림자 지도가 광선당 8번이 아니라 1번만 읽는다(8대+샤막 끊김 해결, PC 실측 하위 1% 37→77 fps)
		L->SoftSourceRadius = 0.f;
		L->DisabledBrightness = 0.f;   // 라이트 함수가 꺼질 때 원뿔 전체가 하얗게 켜지지 않게
		return L;
	}
}

AOneSimProjector::AOneSimProjector()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.bStartWithTickEnabled = true;

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	SetRootComponent(Root);
	Root->SetMobility(EComponentMobility::Movable);

	Body = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Body"));
	Body->SetupAttachment(Root);
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	if (Cube.Succeeded()) Body->SetStaticMesh(Cube.Object);
	// 렌즈가 본체 안(앞면)에 있으므로 본체가 자기 빛을 가리면 안 된다
	Body->SetCastShadow(false);
	Body->bAffectDistanceFieldLighting = false;
	Body->bAffectDynamicIndirectLighting = false;
	Body->bVisibleInRayTracing = false;
	Body->SetCollisionEnabled(ECollisionEnabled::QueryOnly);

	// 렌즈 통·천장 브래킷·파이프: 그림자·충돌 없이 보이기만(빛을 가리지 않게)
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cyl(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	auto Part = [this](const TCHAR* Name, UStaticMesh* Mesh)
	{
		UStaticMeshComponent* C = CreateDefaultSubobject<UStaticMeshComponent>(Name);
		C->SetupAttachment(Root);
		if (Mesh) C->SetStaticMesh(Mesh);
		C->SetCastShadow(false);
		C->bAffectDistanceFieldLighting = false;
		C->bAffectDynamicIndirectLighting = false;
		C->bVisibleInRayTracing = false;
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		return C;
	};
	LensBarrel = Part(TEXT("LensBarrel"), Cyl.Succeeded() ? Cyl.Object : nullptr);
	Bracket = Part(TEXT("Bracket"), Cube.Succeeded() ? Cube.Object : nullptr);
	Pipe = Part(TEXT("Pipe"), Cyl.Succeeded() ? Cyl.Object : nullptr);

	LightR = MakeLight(this, Root, TEXT("LightR"));
	LightG = MakeLight(this, Root, TEXT("LightG"));
	LightB = MakeLight(this, Root, TEXT("LightB"));
}

void AOneSimProjector::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	ApplySettings();
}

#if WITH_EDITOR
void AOneSimProjector::PostEditChangeProperty(FPropertyChangedEvent& E)
{
	Super::PostEditChangeProperty(E);
	if (E.GetPropertyName() == GET_MEMBER_NAME_CHECKED(AOneSimProjector, NdiSource)) Feed.Reset();
	ApplySettings();
}
#endif

void AOneSimProjector::EnsureMids()
{
	if (!LightFunctionMaterial) LightFunctionMaterial = LoadObject<UMaterialInterface>(nullptr, LightFunctionPath);
	if (!LightFunctionMaterial) return;
	if (Mids.Num() == 3 && Mids[0] && Mids[0]->GetOuter() == this && Mids[0]->Parent == LightFunctionMaterial) return;   // 복제본이 원본 재질을 같이 쓰지 않게
	Mids.Reset();
	USpotLightComponent* Lights[3] = { LightR, LightG, LightB };
	for (int32 i = 0; i < 3; ++i)
	{
		UMaterialInstanceDynamic* M = UMaterialInstanceDynamic::Create(LightFunctionMaterial, this);
		Mids.Add(M);
		Lights[i]->SetLightFunctionMaterial(M);
	}
	float Dummy = 0.f;
	bMaterialYuv = Mids[0] && Mids[0]->GetScalarParameterValue(FHashedMaterialParameterInfo(PYuvW), Dummy);
	BoundTexture = nullptr;
	BoundYuvW = -1.f;
}

void AOneSimProjector::SetModel(const FString& InModelId, const FString& InLensId)
{
	const FOneSimModel* M = FOneSimCatalog::Get().Find(InModelId);
	if (!M) { ModelId.Reset(); ApplySettings(); return; }
	ModelId = M->Id;
	const FOneSimLens* L = M->FindLens(InLensId);
	LensId = L ? L->Id : FString();
	if (L)
	{
		ThrowRatio = L->TrMin;   // 렌즈를 바꾸면 줌은 광각 끝, 시프트는 0(범위 안으로)
		const FVector2D SV = M->ShiftVFor(*L), SH = M->ShiftHFor(*L);
		ShiftV = FMath::Clamp(0.0, SV.X, SV.Y);
		ShiftH = FMath::Clamp(0.0, SH.X, SH.Y);
	}
	ApplySettings();
}

void AOneSimProjector::ApplySpec()
{
	const FOneSimCatalog& Cat = FOneSimCatalog::Get();
	const FOneSimModel* M = Cat.Find(ModelId);
	if (!M) return;
	const FOneSimLens* L = M->FindLens(LensId);
	if (!L) return;
	LensId = L->Id;
	// 웹앱 optics()와 같은 계산: 1 m 앞 화면 폭 W = 1/투사비, 시프트는 화면 높이·폭 대비 %, 천장 설치면 수직 시프트 반대
	ThrowRatio = FMath::Clamp(ThrowRatio, L->TrMin, L->TrMax);
	const FVector2D SV = M->ShiftVFor(*L), SH = M->ShiftHFor(*L);
	ShiftV = FMath::Clamp(ShiftV, FMath::Min(SV.X, SV.Y), FMath::Max(SV.X, SV.Y));
	ShiftH = FMath::Clamp(ShiftH, FMath::Min(SH.X, SH.Y), FMath::Max(SH.X, SH.Y));
	Resolution = M->Res;
	const double Aspect = (double)M->Res.X / FMath::Max(1, M->Res.Y);
	const double W = 1.0 / ThrowRatio, H = W / Aspect;
	const double Flip = bCeilingMount ? -1.0 : 1.0;
	const double Cx = ShiftH / 100.0 * W, Cy = Flip * ShiftV / 100.0 * H;
	Frustum = FVector4(Cx - W * 0.5, Cx + W * 0.5, Cy - H * 0.5, Cy + H * 0.5);
	const FOneSimPicMode* PM = Cat.FindPicMode(PicMode);
	Lumens = (float)(M->Lumens * FMath::Clamp(BrightnessPercent, 0.0, 100.0) / 100.0 * Cat.ZoomFactor(*L, ThrowRatio)
		* (PM ? PM->K : 0.85) * Cat.AgeFactor(LightHours) * FMath::Max(0.01, Calibration));
	if (M->bDims) BodySize = FVector(M->Dims.Z, M->Dims.X, M->Dims.Y) * 100.0;   // 폭·높이·깊이(m) → X 깊이, Y 폭, Z 높이(cm)
	LensOffset = M->bLensOffset ? M->LensOffset * 100.0 : FVector2D::ZeroVector;   // 모르는 기종은 가운데
	if (ModelId != BodyColorModel)   // 기종을 바꿀 때만 브랜드 색으로(사용자가 고친 색은 유지)
	{
		BodyColorModel = ModelId;
		const bool bWhite = M->Brand == TEXT("Epson") || M->Brand == TEXT("Sony") || M->Brand == TEXT("Optoma");
		BodyColor = bWhite ? FLinearColor(0.80f, 0.80f, 0.78f) : FLinearColor(0.03f, 0.03f, 0.035f);
	}
	ModelName = M->DisplayName();
	LensName = L->DisplayName();
}

TArray<FString> AOneSimProjector::GetModelOptions() const
{
	TArray<FString> Out;
	Out.Add(FString());   // 빈 칸: 직접 입력
	for (const FOneSimModel& M : FOneSimCatalog::Get().Models) Out.Add(M.Id);
	return Out;
}

TArray<FString> AOneSimProjector::GetLensOptions() const
{
	TArray<FString> Out;
	if (const FOneSimModel* M = FOneSimCatalog::Get().Find(ModelId)) for (const FOneSimLens& L : M->Lenses) Out.Add(L.Id);
	return Out;
}

TArray<FString> AOneSimProjector::GetPicModeOptions() const
{
	TArray<FString> Out;
	for (const FOneSimPicMode& P : FOneSimCatalog::Get().PicModes) Out.Add(P.Id);
	return Out;
}

bool AOneSimProjector::TraceCenter(double& OutDistanceCm, FVector& OutHit) const
{
	UWorld* World = GetWorld();
	if (!World) return false;
	const FVector O = GetActorLocation();
	const FVector Dir = (GetActorForwardVector() + GetActorRightVector() * (Frustum.X + Frustum.Y) * 0.5 + GetActorUpVector() * (Frustum.Z + Frustum.W) * 0.5).GetSafeNormal();
	FCollisionQueryParams Q(TEXT("OneSimCenter"), true, this);
	FHitResult HR;
	if (!World->LineTraceSingleByChannel(HR, O, O + Dir * 10000.0, ECC_Visibility, Q)) return false;
	OutHit = HR.ImpactPoint;
	OutDistanceCm = HR.Distance;
	return true;
}

bool AOneSimProjector::CenterReadout(double& OutLux, double& OutDistanceM, FVector2D& OutImageSizeM) const
{
	double DistCm; FVector Hit;
	if (!TraceCenter(DistCm, Hit)) return false;
	const FVector Dir = (Hit - GetActorLocation()).GetSafeNormal();
	const double Along = DistCm / 100.0 * FMath::Max(1e-3, FVector::DotProduct(Dir, GetActorForwardVector()));   // 투사 축 방향 거리(m)
	const double W = FMath::Max(1e-4, Frustum.Y - Frustum.X), H = FMath::Max(1e-4, Frustum.W - Frustum.Z);
	OutDistanceM = DistCm / 100.0;
	OutImageSizeM = FVector2D(W * Along, H * Along);
	OutLux = Lumens / (OutImageSizeM.X * OutImageSizeM.Y);
	return true;
}

double AOneSimProjector::LuxAt(const FVector& P, const FVector& N, bool bTrace) const
{
	if (!bProjectorOn || Lumens <= 0.f) return 0.0;
	const FVector O = GetActorLocation();
	const FVector D = P - O;
	const double R = D.Size();
	if (R < 1.0) return 0.0;
	const double Z = FVector::DotProduct(D, GetActorForwardVector());
	if (Z <= 1.0) return 0.0;
	const double U = FVector::DotProduct(D, GetActorRightVector()) / Z, V = FVector::DotProduct(D, GetActorUpVector()) / Z;
	const double W = FMath::Max(1e-5, Frustum.Y - Frustum.X), H = FMath::Max(1e-5, Frustum.W - Frustum.Z);
	const double S = (U - Frustum.X) / W, T = (Frustum.W - V) / H;
	if (S < 0 || S > 1 || T < 0 || T > 1) return 0.0;
	// 라이트 함수·웹앱과 같은 식: 렌즈 광축에서 잰 주변부 감소(가로는 화면비 가중), 총 광량 유지, 정면 평면에서 고르게 (1+u²+v²)^1.5
	const double Aspect = W / H, Wx = Aspect * Aspect / (1 + Aspect * Aspect);
	const double Qx = 2 * (S - (-Frustum.X / W)), Qy = 2 * (T - (Frustum.W / H));
	const double E0 = EdgeBrightness;
	const double Edge = FMath::Max(0.2, 1 - (1 - E0) * (Qx * Qx * Wx + Qy * Qy * (1 - Wx))) / (1 - (1 - E0) / 3);
	const double Candela = Lumens / (W * H) * Edge * FMath::Pow(1.0 + U * U + V * V, 1.5);   // 1 m 앞 정면 평면 기준
	const double Cos = FMath::Abs(FVector::DotProduct(N.GetSafeNormal(), D / R));            // 스크린·샤막은 양면
	const double Rm = R / 100.0;
	if (bTrace && bCastShadows)
	{
		if (UWorld* World = GetWorld())
		{
			FCollisionQueryParams Q(TEXT("OneSimLux"), true, this);
			FHitResult HR;
			if (World->LineTraceSingleByChannel(HR, O, P - D / R * 2.0, ECC_Visibility, Q)) return 0.0;   // 앞에 가린 것이 있다
		}
	}
	return Candela * Cos / (Rm * Rm);
}

static FColor OneSimHeat(double X)
{
	// 0 파랑 → 0.33 초록 → 0.66 노랑 → 1 빨강
	X = FMath::Clamp(X, 0.0, 1.0);
	const FLinearColor A[4] = { FLinearColor(0.1f, 0.2f, 1.f), FLinearColor(0.1f, 0.9f, 0.3f), FLinearColor(1.f, 0.9f, 0.1f), FLinearColor(1.f, 0.15f, 0.1f) };
	const double F = X * 3.0;
	const int32 I = FMath::Min(2, (int32)F);
	return FMath::Lerp(A[I], A[I + 1], (float)(F - I)).ToFColor(true);
}

FOneSimLuxStats AOneSimProjector::MeasureLux(int32 Grid, bool bDraw, double DrawMaxLux, float DrawSeconds) const
{
	FOneSimLuxStats St;
	UWorld* World = GetWorld();
	if (!World) return St;
	Grid = FMath::Clamp(Grid, 2, 64);
	TArray<const AOneSimProjector*> All;
	for (TActorIterator<AOneSimProjector> It(World); It; ++It) if (It->bProjectorOn) All.Add(*It);
	const FVector O = GetActorLocation(), F = GetActorForwardVector(), Rt = GetActorRightVector(), Up = GetActorUpVector();
	struct FPt { FVector P; double Lux; };
	TArray<FPt> Pts;
	double Sum = 0, Own = 0;
	St.Min = TNumericLimits<double>::Max();
	FCollisionQueryParams Q(TEXT("OneSimLuxGrid"), true, this);
	for (int32 j = 0; j < Grid; ++j)
		for (int32 i = 0; i < Grid; ++i)
		{
			++St.Samples;
			const double Sx = (i + 0.5) / Grid, Ty = (j + 0.5) / Grid;
			const double U = FMath::Lerp((double)Frustum.X, (double)Frustum.Y, Sx), V = FMath::Lerp((double)Frustum.W, (double)Frustum.Z, Ty);
			const FVector Dir = (F + Rt * U + Up * V).GetSafeNormal();
			FHitResult HR;
			if (!World->LineTraceSingleByChannel(HR, O, O + Dir * 20000.0, ECC_Visibility, Q)) continue;
			++St.Hits;
			double Lux = 0;
			for (const AOneSimProjector* A : All)
			{
				const double L = A == this ? LuxAt(HR.ImpactPoint, HR.ImpactNormal, false) : A->LuxAt(HR.ImpactPoint, HR.ImpactNormal, true);
				Lux += L;
				if (A == this) Own += L;
			}
			Sum += Lux;
			St.Min = FMath::Min(St.Min, Lux);
			St.Max = FMath::Max(St.Max, Lux);
			Pts.Add({ HR.ImpactPoint + HR.ImpactNormal * 1.0, Lux });
		}
	if (!St.Hits) { St.Min = 0; return St; }
	St.Avg = Sum / St.Hits;
	St.OwnAvg = Own / St.Hits;
	St.ScaleMax = DrawMaxLux > 0 ? DrawMaxLux : St.Max;
	if (bDraw)
	{
		const float Size = FMath::Clamp(600.f / Grid, 6.f, 24.f);
		for (const FPt& Pt : Pts)
			DrawDebugPoint(World, Pt.P, Size, OneSimHeat(Pt.Lux / FMath::Max(1e-6, St.ScaleMax)), DrawSeconds <= 0.f, DrawSeconds);
	}
	return St;
}

void AOneSimProjector::ApplyBody()
{
	// 렌즈(빛이 나오는 점)가 액터 원점. 렌즈 통은 본체 앞면에서 조금 나오고, 본체는 그 뒤
	const FVector Sz = BodySize.ComponentMax(FVector(5.0));
	const double R = FMath::Min(Sz.Z * 0.42, 11.0);                               // 반지름(cm), 웹앱과 같은 비율
	const double Len = FMath::Min(16.0, Sz.X * 0.3);
	const double Front = -Len * 0.4;                                              // 본체 앞면(렌즈 통이 60% 나옴)
	// 렌즈가 본체 가운데가 아니면 본체를 반대로 민다(렌즈 = 빛이 나오는 점 = 액터 원점은 그대로)
	const double Oy = FMath::Clamp((double)LensOffset.X, -Sz.Y * 0.5 + R, Sz.Y * 0.5 - R), Oz = FMath::Clamp((double)LensOffset.Y, -Sz.Z * 0.5, Sz.Z * 0.5);
	// 천장 설치는 본체를 뒤집어 다는 것이라 렌즈의 좌우·위아래 위치도 반대가 된다
	const double Flip = bCeilingMount ? -1.0 : 1.0;
	const double Ly = Flip * Oy, Lz = Flip * Oz;
	Body->SetRelativeLocation(FVector(Front - Sz.X * 0.5, -Ly, -Lz));
	Body->SetRelativeScale3D(Sz / 100.0);
	// 원기둥(지름 100, 높이 100, Z축)을 앞쪽(X)으로 눕힌다
	LensBarrel->SetRelativeRotation(FRotator(-90.0, 0, 0));
	LensBarrel->SetRelativeLocation(FVector(Front + Len * 0.5 - 0.5, 0, 0));
	LensBarrel->SetRelativeScale3D(FVector(R * 2.0 / 100.0, R * 2.0 / 100.0, Len / 100.0));
	// 천장 설치: 본체 위 브래킷 판 + 위로 올라가는 파이프
	Bracket->SetRelativeLocation(FVector(Front - Sz.X * 0.5, -Ly, -Lz + Sz.Z * 0.5 + 1.5));
	Bracket->SetRelativeScale3D(FVector(Sz.X * 0.6, Sz.Y * 0.6, 3.0) / 100.0);
	Pipe->SetRelativeLocation(FVector(Front - Sz.X * 0.5, -Ly, -Lz + Sz.Z * 0.5 + 3.0 + 25.0));
	Pipe->SetRelativeScale3D(FVector(5.0, 5.0, 50.0) / 100.0);

	Body->SetVisibility(bShowBody);
	LensBarrel->SetVisibility(bShowBody);
	Bracket->SetVisibility(bShowBody && bCeilingMount);
	Pipe->SetVisibility(bShowBody && bCeilingMount);

	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	if (Base)
	{
		if (!BodyMid || BodyMid->GetOuter() != this) BodyMid = UMaterialInstanceDynamic::Create(Base, this);
		if (!DarkMid || DarkMid->GetOuter() != this) { DarkMid = UMaterialInstanceDynamic::Create(Base, this); DarkMid->SetVectorParameterValue(TEXT("Color"), FLinearColor(0.02f, 0.02f, 0.02f)); }
		BodyMid->SetVectorParameterValue(TEXT("Color"), BodyColor);
		Body->SetMaterial(0, BodyMid);
		LensBarrel->SetMaterial(0, DarkMid);
		Bracket->SetMaterial(0, DarkMid);
		Pipe->SetMaterial(0, DarkMid);
	}
}

void AOneSimProjector::ApplySettings()
{
	ApplySpec();
	EnsureMids();
	const double L = Frustum.X, R = Frustum.Y, B = Frustum.Z, T = Frustum.W;
	const double W = FMath::Max(1e-4, R - L), H = FMath::Max(1e-4, T - B);
	// 원뿔은 비대칭 화면의 네 모서리를 모두 덮게, 광도는 모서리까지 평면 위 조도가 고르게(라이트 함수가 (r/rMax)³을 곱한다)
	double MaxTan2 = 0;
	for (double U : { L, R }) for (double V : { B, T }) MaxTan2 = FMath::Max(MaxTan2, U * U + V * V);
	const double Half = FMath::RadiansToDegrees(FMath::Atan(FMath::Sqrt(MaxTan2)));
	if (Half + 1.0 > 80.0)
	{
		UE_LOG(LogOneSim, Warning, TEXT("%s: projection too wide (half angle %.1f deg); spot lights stop at 80 deg, image edges are cut."), *GetActorNameOrLabel(), Half);
	}
	const float Cone = (float)FMath::Min(80.0, Half + 1.0);
	const double RMax3 = FMath::Pow(1.0 + MaxTan2, 1.5);
	const float Candela = (float)(Lumens * BrightnessScale / (W * H) * RMax3);

	const bool bMono = ColorMode == EOneSimColorMode::Mono;
	USpotLightComponent* Lights[3] = { LightR, LightG, LightB };
	const FLinearColor Colors[3] = { bMono ? FLinearColor::White : FLinearColor(1, 0, 0), FLinearColor(0, 1, 0), FLinearColor(0, 0, 1) };
	for (int32 i = 0; i < 3; ++i)
	{
		USpotLightComponent* Li = Lights[i];
		const bool bOn = bProjectorOn && (i == 0 || !bMono);
		Li->SetVisibility(bOn);
		Li->SetLightColor(Colors[i], false);   // 선형 색 그대로
		Li->SetIntensityUnits(ELightUnits::Candelas);
		Li->SetIntensity(Candela);
		Li->SetInnerConeAngle(Cone);
		Li->SetOuterConeAngle(Cone);
		Li->SetCastShadows(bCastShadows);
		Li->SetIndirectLightingIntensity(IndirectIntensity);
		if (Mids.IsValidIndex(i) && Mids[i])
		{
			Mids[i]->SetScalarParameterValue(PFL, (float)L); Mids[i]->SetScalarParameterValue(PFR, (float)R);
			Mids[i]->SetScalarParameterValue(PFB, (float)B); Mids[i]->SetScalarParameterValue(PFT, (float)T);
			Mids[i]->SetVectorParameterValue(PChannel, FLinearColor(i == 0, i == 1, i == 2, 0));
			Mids[i]->SetScalarParameterValue(PMono, bMono ? 1.f : 0.f);
			Mids[i]->SetScalarParameterValue(PEdge, EdgeBrightness);
			Mids[i]->SetScalarParameterValue(PRMax, (float)RMax3);
			const double CX = FMath::Clamp(InputRegion.X, 0.0, 1.0), CY = FMath::Clamp(InputRegion.Y, 0.0, 1.0);
			Mids[i]->SetVectorParameterValue(PCrop, FLinearColor((float)CX, (float)CY,
				(float)FMath::Clamp(InputRegion.Z, 0.001, FMath::Max(0.001, 1.0 - CX)), (float)FMath::Clamp(InputRegion.W, 0.001, FMath::Max(0.001, 1.0 - CY))));
		}
	}
	ApplyBody();
}

UTexture2D* AOneSimProjector::Pattern()
{
	if (PatternTexture) return PatternTexture;
	// 테스트 패턴: 16×10 격자 + 컬러 바 + 원 + 대각선 + 테두리(웹앱의 테스트 패턴과 같은 구성)
	const int32 PW = 1600, PH = 1000;
	TArray<FColor> Px;
	Px.SetNumUninitialized(PW * PH);
	const FColor Bars[8] = { FColor::White, FColor::Yellow, FColor::Cyan, FColor::Green, FColor::Magenta, FColor::Red, FColor::Blue, FColor::Black };
	for (int32 Y = 0; Y < PH; ++Y)
	{
		for (int32 X = 0; X < PW; ++X)
		{
			const float Hue = 10.f + 300.f * X / PW;
			FColor C = FLinearColor::MakeFromHSV8((uint8)(Hue / 360.f * 255.f), 170, 200).ToFColor(false);
			const int32 Cell = PW / 16;
			const bool bGrid = (X % Cell) < 2 || (Y % (PH / 10)) < 2;
			const float Dx = X - PW * 0.5f, Dy = Y - PH * 0.5f, Rr = FMath::Sqrt(Dx * Dx + Dy * Dy);
			const bool bCircle = FMath::Abs(Rr - PH * 0.4f) < 2.f;
			const bool bDiag = FMath::Abs(X * PH - Y * PW) < PW * 2 || FMath::Abs((PW - X) * PH - Y * PW) < PW * 2;
			const bool bBorder = X < 8 || Y < 8 || X >= PW - 8 || Y >= PH - 8;
			const int32 Bar = X / Cell - 4;
			if (Bar >= 0 && Bar < 8 && FMath::Abs(Y - PH / 2) < PH / 20) C = Bars[Bar];
			if (bGrid || bCircle || bDiag || bBorder) C = FColor::White;
			Px[Y * PW + X] = C;
		}
	}
	PatternTexture = UTexture2D::CreateTransient(PW, PH, PF_B8G8R8A8);
	PatternTexture->SRGB = true;
	void* Dst = PatternTexture->GetPlatformData()->Mips[0].BulkData.Lock(LOCK_READ_WRITE);
	FMemory::Memcpy(Dst, Px.GetData(), Px.Num() * 4);
	PatternTexture->GetPlatformData()->Mips[0].BulkData.Unlock();
	PatternTexture->UpdateResource();
	return PatternTexture;
}

void AOneSimProjector::BindTexture(UTexture* Tex, float YuvW)
{
	if (Tex == BoundTexture && YuvW == BoundYuvW) return;
	for (UMaterialInstanceDynamic* M : Mids)
	{
		if (!M) continue;
		M->SetTextureParameterValue(PVideo, Tex);
		if (bMaterialYuv) M->SetScalarParameterValue(PYuvW, YuvW);
	}
	BoundTexture = Tex;
	BoundYuvW = YuvW;
}

void AOneSimProjector::PumpNdi()
{
	if (NdiSource.IsEmpty())
	{
		Feed.Reset();
		InputStatus = InputTexture ? OneSimLocale::S(TEXT("Texture"), TEXT("텍스처")) : OneSimLocale::S(TEXT("Test pattern"), TEXT("테스트 패턴"));
		BindTexture(InputTexture ? InputTexture.Get() : Pattern());
		return;
	}
	if (Feed && FeedSource != NdiSource) Feed.Reset();   // 창·블루프린트에서 소스를 바꿔도 따라가게
	if (!Feed) { Feed = FOneSimNdiFeed::Get(NdiSource, bMaterialYuv); FeedSource = NdiSource; }
	Feed->Update();   // 같은 소스의 다른 프로젝터가 이번 프레임에 이미 올렸으면 아무것도 안 한다
	InputStatus = Feed->Status();
	if (UTexture2D* T = Feed->Texture()) BindTexture(T, Feed->IsYuv() ? Feed->TexelWidth() * 2.f : 0.f);
	else BindTexture(Pattern());
}

void AOneSimProjector::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (Mids.Num() != 3) EnsureMids();
	PumpNdi();
	// 위치·방향은 매 프레임 넣는다(에디터에서 끌어 옮기거나 시퀀서로 움직여도 따라가게)
	const FVector P = GetActorLocation();
	const FVector F = GetActorForwardVector(), Rt = GetActorRightVector(), U = GetActorUpVector();
	for (UMaterialInstanceDynamic* M : Mids)
	{
		if (!M) continue;
		M->SetVectorParameterValue(PPos, FLinearColor(P.X, P.Y, P.Z, 0));
		M->SetVectorParameterValue(PFwd, FLinearColor(F.X, F.Y, F.Z, 0));
		M->SetVectorParameterValue(PRight, FLinearColor(Rt.X, Rt.Y, Rt.Z, 0));
		M->SetVectorParameterValue(PUp, FLinearColor(U.X, U.Y, U.Z, 0));
	}
	if (bShowFrustum && bProjectorOn && !IsHidden()) DrawFrustum();
}

void AOneSimProjector::DrawFrustum() const
{
	UWorld* World = GetWorld();
	if (!World) return;
	const FVector O = GetActorLocation();
	const FVector F = GetActorForwardVector(), Rt = GetActorRightVector(), U = GetActorUpVector();
	const FColor C = FrustumColor.ToFColor(true);
	FCollisionQueryParams Q(TEXT("OneSimFrustum"), true, this);
	const double Us[4] = { Frustum.X, Frustum.Y, Frustum.Y, Frustum.X }, Vs[4] = { Frustum.W, Frustum.W, Frustum.Z, Frustum.Z };
	FVector Hit[4];
	for (int32 i = 0; i < 4; ++i)
	{
		const FVector Dir = (F + Rt * Us[i] + U * Vs[i]).GetSafeNormal();
		FHitResult HR;
		const FVector End = O + Dir * 6000.0;
		Hit[i] = World->LineTraceSingleByChannel(HR, O, End, ECC_Visibility, Q) ? HR.ImpactPoint : End;
		DrawDebugLine(World, O, Hit[i], C, false, -1.f, 0, 1.5f);
	}
	for (int32 i = 0; i < 4; ++i) DrawDebugLine(World, Hit[i], Hit[(i + 1) % 4], C, false, -1.f, 0, 1.5f);
}

void AOneSimProjector::EndPlay(const EEndPlayReason::Type Reason)
{
	Feed.Reset();
	Super::EndPlay(Reason);
}

void AOneSimProjector::BeginDestroy()
{
	Feed.Reset();
	Super::BeginDestroy();
}

void AOneSimProjector::FindNdiSources()
{
	FoundNdiSources.Reset();
	if (FOneSimNdi* Api = FOneSimNdi::Get())
	{
		FoundNdiSources = Api->FindSources();
		InputStatus = FoundNdiSources.Num() ? FString::Printf(TEXT("%d NDI source(s)"), FoundNdiSources.Num()) : OneSimLocale::S(TEXT("No NDI sources visible (check network and firewall)"), TEXT("NDI 소스가 안 보입니다(같은 네트워크·방화벽 확인)"));
	}
	else
	{
		InputStatus = FOneSimNdi::Error();
	}
}

TArray<FString> AOneSimProjector::GetNdiSourceOptions() const
{
	TArray<FString> Out;
	Out.Add(FString());   // 빈 칸: NDI 끄기(테스트 패턴·텍스처)
	if (FOneSimNdi* Api = FOneSimNdi::Get())
	{
		for (const FString& N : Api->FindSources(1000)) Out.AddUnique(N);
	}
	if (!NdiSource.IsEmpty()) Out.AddUnique(NdiSource);   // 지금은 안 보여도 고른 값은 남긴다
	return Out;
}
