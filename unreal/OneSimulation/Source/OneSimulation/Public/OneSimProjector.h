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
	RGB3 UMETA(DisplayName = "RGB 3등 (확실, 무거움)"),
	Mono UMETA(DisplayName = "1등 흑백 (가벼움, 밝기 확인용)"),
};

UCLASS(Blueprintable, meta = (DisplayName = "One Simulation Projector"))
class ONESIMULATION_API AOneSimProjector : public AActor
{
	GENERATED_BODY()

public:
	AOneSimProjector();

	// ── 영상 ──
	/** 받을 NDI 소스. 칸을 누르면 지금 네트워크에서 보이는 소스 목록이 뜬다. 비우면 아래 텍스처 또는 테스트 패턴 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Input", meta = (GetOptions = "GetNdiSourceOptions"))
	FString NdiSource;

	/** NdiSource 드롭다운 목록: 맨 위 빈 칸(= 끄기) + 찾은 소스 + 지금 값 */
	UFUNCTION()
	TArray<FString> GetNdiSourceOptions() const;

	/** NDI 대신 쓸 텍스처(미디어 텍스처·렌더 타깃 등). NDI 소스가 있으면 NDI가 우선 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Input")
	TObjectPtr<UTexture> InputTexture;

	/** 지금 연결 상태 */
	UPROPERTY(VisibleAnywhere, Transient, Category = "One Simulation|Input")
	FString InputStatus;

	/** "NDI 소스 찾기"로 찾은 이름들(복사해서 NdiSource에 붙여 넣기) */
	UPROPERTY(VisibleAnywhere, Transient, Category = "One Simulation|Input")
	TArray<FString> FoundNdiSources;

	UFUNCTION(CallInEditor, Category = "One Simulation|Input", meta = (DisplayName = "NDI 소스 찾기"))
	void FindNdiSources();

	// ── 렌즈 ──
	/** 투사 방향 1m 앞 평면에서의 화면 경계(m): X 왼쪽, Y 오른쪽, Z 아래, W 위. 오른쪽·위가 +. 시프트가 여기 들어 있다 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Lens")
	FVector4 Frustum = FVector4(-0.5, 0.5, -0.28125, 0.28125);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Lens")
	FIntPoint Resolution = FIntPoint(1920, 1200);

	/** 실제 광속(lm). 웹앱의 줌·화질 모드·광원 시간 손실이 반영된 값 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0"))
	float Lumens = 6000.f;

	/** 주변부 밝기(가운데 대비, 0..1) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0", ClampMax = "1"))
	float EdgeBrightness = 0.85f;

	/** 전체 밝기 배율(노출 맞추기용, 1 = 실제) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0"))
	float BrightnessScale = 1.f;

	/** 간접광(루멘 GI) 세기 배율 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light", meta = (ClampMin = "0"))
	float IndirectIntensity = 1.f;

	/** 끄면 빛을 내지 않는다(본체는 남고 범위 선은 숨김). 웹앱에서 숨긴 프로젝터는 꺼진 채로 불러온다 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light")
	bool bProjectorOn = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light")
	EOneSimColorMode ColorMode = EOneSimColorMode::RGB3;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Light")
	bool bCastShadows = true;

	/** 투사 범위 선(에디터·플레이 모두). 선 끝은 처음 닿는 면 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	bool bShowFrustum = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	FLinearColor FrustumColor = FLinearColor(1.f, 0.69f, 0.13f);

	/** 본체 크기(cm): X 깊이, Y 폭, Z 높이. 렌즈가 액터 원점, 본체는 뒤쪽(-X) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Display")
	FVector BodySize = FVector(50.f, 59.f, 21.f);   // EB-L1755U 급

	/** 불러오기가 채우는 정보(참고용) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Info")
	FString ModelName;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Info")
	FString LensName;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "One Simulation|Info")
	FString OneSimId;

	/** 라이트 함수 재질(불러오기가 만든 M_OneSimProjectorLF). 비면 그 경로에서 찾는다 */
	UPROPERTY(EditAnywhere, Category = "One Simulation|Advanced")
	TObjectPtr<UMaterialInterface> LightFunctionMaterial;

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
	UTexture* BoundTexture = nullptr;
	float BoundYuvW = -1.f;
	/** 라이트 함수 재질이 UYVY를 풀 줄 아는지(예전에 만든 재질이면 BGRA로 받는다) */
	bool bMaterialYuv = false;

	void EnsureMids();
	void BindTexture(UTexture* Tex, float YuvW = 0.f);
	void PumpNdi();
	void DrawFrustum() const;
	UTexture2D* Pattern();
};
