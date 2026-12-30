// Copyright (c) 2026 studioneworks. All rights reserved.
// One Simulation 프로젝터. 웹앱에서 계획한 위치·렌즈(투사비·시프트)대로 영상을 비춘다.
// 빛은 스포트라이트 + 라이트 함수로 만든다. 라이트 함수가 월드 위치를 프로젝터 화면 좌표로 바꿔 영상을 읽으므로
// 시프트(비대칭 투사)도 그대로 나오고, 그림자는 언리얼이 진짜로 만든다(배우·소품이 빛을 가림).
// 색: 기본(RGB 3등)은 빨강·초록·파랑 스포트라이트 3개가 각 채널을 비춘다. 기존 라이트 함수 경로가 흑백이라서다.
//     1등(Mono)은 조명 하나. UE 5.9 실측에서 흑백으로만 나왔다(기존 라이트 함수 경로는 흑백). 밝기·위치 확인용으로 3배 가볍다.
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "OneSimNdi.h"
#include "OneSimProjector.generated.h"

class USpotLightComponent;
class UStaticMeshComponent;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class UTexture;
class UTexture2D;

UENUM(BlueprintType)
enum class EOneSimColorMode : uint8
{
	RGB3 UMETA(DisplayName = "Color (3 lights)"),
	Mono UMETA(DisplayName = "Mono (1 light, brightness check)"),
};

/**
 * Projector that projects an NDI feed, a texture or a test pattern onto any mesh in the level.
 * Pick a model and lens from the built-in catalog (throw ratio, lens shift and brightness are computed like the One Simulation web app),
 * or enter the frustum yourself by leaving Model empty.
 */
/** Result of AOneSimProjector::MeasureLux. Lux values are summed over all projectors that are on */
struct FOneSimLuxStats
{
	int32 Samples = 0;   // rays cast
	int32 Hits = 0;      // rays that hit a surface
	double Min = 0, Avg = 0, Max = 0;
	double OwnAvg = 0;   // this projector alone
	double ScaleMax = 0; // top of the heat-map color scale
};

UCLASS(Blueprintable, meta = (DisplayName = "One Simulation Projector"))
class ONESIMULATION_API AOneSimProjector : public AActor
{
	GENERATED_BODY()

public:
	AOneSimProjector();

	// ── Input (영상) ──
	/** NDI source to receive. Click to pick from the sources on the network. Empty = texture below or test pattern */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Input", meta = (GetOptions = "GetNdiSourceOptions"))
	FString NdiSource;

	UFUNCTION()
	TArray<FString> GetNdiSourceOptions() const;

	/** Texture to project when no NDI source is set (media texture, render target, ...) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Input")
	TObjectPtr<UTexture> InputTexture;

	/** Part of the input to project, 0..1: X left, Y top, Z width, W height. Use it when one wide NDI canvas feeds several projectors */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Input")
	FVector4 InputRegion = FVector4(0, 0, 1, 1);

	/** Connection status */
	UPROPERTY(VisibleAnywhere, Transient, Category = "One Simulation|Input")
	FString InputStatus;

	UPROPERTY(VisibleAnywhere, Transient, Category = "One Simulation|Input")
	TArray<FString> FoundNdiSources;

	UFUNCTION(CallInEditor, Category = "One Simulation|Input", meta = (DisplayName = "Find NDI Sources"))
	void FindNdiSources();

	// ── Projector spec (모델·렌즈). 모델을 고르면 아래 Lens 값은 자동 계산 ──
	/** Catalog model id (e.g. epson-eb-l730u). Empty = enter Frustum / Resolution / Lumens by hand */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector", meta = (GetOptions = "GetModelOptions"))
	FString ModelId;

	/** Lens id of the chosen model */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector", meta = (GetOptions = "GetLensOptions"))
	FString LensId;

	/** Throw ratio (distance / image width). Clamped to the lens zoom range */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector", meta = (ClampMin = "0.1"))
	double ThrowRatio = 1.8;

	/** Vertical lens shift, % of image height (+ = up) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector")
	double ShiftV = 0;

	/** Horizontal lens shift, % of image width (+ = right) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector")
	double ShiftH = 0;

	/** Ceiling (inverted) mount: vertical shift works the other way */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector")
	bool bCeilingMount = false;

	/** Light output setting, % */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector", meta = (ClampMin = "0", ClampMax = "100"))
	double BrightnessPercent = 100;

	/** Picture mode: bright (rated) / standard / accurate */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector", meta = (GetOptions = "GetPicModeOptions"))
	FString PicMode = TEXT("standard");

	/** Light source hours (laser: 50% at 20,000 h) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector", meta = (ClampMin = "0"))
	double LightHours = 0;

	/** Site calibration: measured center lux / computed lux (1 = none) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Projector", meta = (ClampMin = "0.01"))
	double Calibration = 1;

	UFUNCTION()
	TArray<FString> GetModelOptions() const;
	UFUNCTION()
	TArray<FString> GetLensOptions() const;
	UFUNCTION()
	TArray<FString> GetPicModeOptions() const;

	// ── Lens (계산 결과 또는 직접 입력) ──
	/** Image bounds on the plane 1 m in front of the lens (m): X left, Y right, Z bottom, W top. Computed when a model is set */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Lens")
	FVector4 Frustum = FVector4(-0.5, 0.5, -0.28125, 0.28125);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Lens")
	FIntPoint Resolution = FIntPoint(1920, 1200);

	/** Actual light output (lm) after zoom, picture mode and light-hour losses. Computed when a model is set */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0"))
	float Lumens = 6000.f;

	/** Edge brightness relative to center (0..1) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0", ClampMax = "1"))
	float EdgeBrightness = 0.85f;

	/** Overall brightness multiplier (1 = physical) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0"))
	float BrightnessScale = 1.f;

	/** Indirect (Lumen GI) intensity multiplier */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0"))
	float IndirectIntensity = 1.f;

	/** Off = no light (body stays, frustum lines hidden) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light")
	bool bProjectorOn = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light")
	EOneSimColorMode ColorMode = EOneSimColorMode::RGB3;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light")
	bool bCastShadows = true;

	/** Draw the projection frustum (to the first surface hit) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	bool bShowFrustum = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	FLinearColor FrustumColor = FLinearColor(1.f, 0.69f, 0.13f);

	/** Body size (cm): X depth, Y width, Z height. The lens is at the actor origin, the body extends backwards (-X) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	FVector BodySize = FVector(50.f, 59.f, 21.f);

	/** Lens position on the front face relative to the body center (cm): X to the projector's right, Y up. Set from the catalog when known */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	FVector2D LensOffset = FVector2D::ZeroVector;

	/** Body color (set from the brand when a model is picked) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	FLinearColor BodyColor = FLinearColor(0.75f, 0.75f, 0.75f);

	/** Show the body, lens barrel and ceiling bracket */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	bool bShowBody = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Info")
	FString ModelName;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Info")
	FString LensName;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Info")
	FString OneSimId;

	/** Light function material (M_OneSimProjectorLF). Found by path when empty */
	UPROPERTY(EditAnywhere, Category = "One Simulation|Advanced")
	TObjectPtr<UMaterialInterface> LightFunctionMaterial;

	/** 모델·렌즈를 고르고 줌·시프트·밝기를 기본값으로(렌즈 범위 안으로) */
	UFUNCTION(BlueprintCallable, Category = "One Simulation")
	void SetModel(const FString& InModelId, const FString& InLensId = TEXT(""));

	/** Image center ray: distance to the first surface (cm), hit point. false if nothing is hit within 100 m */
	bool TraceCenter(double& OutDistanceCm, FVector& OutHit) const;
	/** Center illuminance (lux) on a surface square to the axis at the traced distance, image size (m) there */
	bool CenterReadout(double& OutLux, double& OutDistanceM, FVector2D& OutImageSizeM) const;

	/** Illuminance (lx) this projector puts on world point P with surface normal N, for a full-white image.
	 *  Same falloff as the light function (edge brightness, oblique distance). Checks occlusion with a line trace when bTrace. */
	double LuxAt(const FVector& P, const FVector& N, bool bTrace = true) const;

	/** Samples this projector's image where it lands (Grid × Grid rays) and sums every projector that is on at each point.
	 *  bDraw paints the points as a heat map (blue → green → yellow → red up to DrawMaxLux, 0 = use the max found). */
	FOneSimLuxStats MeasureLux(int32 Grid = 15, bool bDraw = false, double DrawMaxLux = 0.0, float DrawSeconds = 0.f) const;

	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void Tick(float DeltaSeconds) override;
	virtual bool ShouldTickIfViewportsOnly() const override { return true; }
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void BeginDestroy() override;
#if WITH_EDITOR
	virtual void PostEditChangeProperty(FPropertyChangedEvent& E) override;
#endif

	/** 렌즈·밝기를 조명에 다시 반영 */
	UFUNCTION(BlueprintCallable, Category = "One Simulation")
	void ApplySettings();

	static const TCHAR* LightFunctionPath;

private:
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<USceneComponent> Root;
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<UStaticMeshComponent> Body;
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<UStaticMeshComponent> LensBarrel;
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<UStaticMeshComponent> Bracket;
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<UStaticMeshComponent> Pipe;
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> BodyMid;
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> DarkMid;
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<USpotLightComponent> LightR;
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<USpotLightComponent> LightG;
	UPROPERTY(VisibleAnywhere, Category = "One Simulation")
	TObjectPtr<USpotLightComponent> LightB;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UMaterialInstanceDynamic>> Mids;
	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> PatternTexture;

	/** 같은 NDI 소스를 비추는 프로젝터끼리 받기·올리기를 나눠 쓴다 */
	TSharedPtr<FOneSimNdiFeed> Feed;
	FString FeedSource;
	UPROPERTY()
	FString BodyColorModel;
	UTexture* BoundTexture = nullptr;
	float BoundYuvW = -1.f;
	/** 라이트 함수 재질이 UYVY를 풀 줄 아는지(예전에 만든 재질이면 BGRA로 받는다) */
	bool bMaterialYuv = false;

	void EnsureMids();
	/** 모델이 있으면 Frustum·Resolution·Lumens·BodySize를 스펙으로 계산 */
	void ApplySpec();
	void ApplyBody();
	void BindTexture(UTexture* Tex, float YuvW = 0.f);
	void PumpNdi();
	void DrawFrustum() const;
	UTexture2D* Pattern();
};
