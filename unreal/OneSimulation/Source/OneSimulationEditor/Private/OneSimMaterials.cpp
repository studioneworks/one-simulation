#include "OneSimMaterials.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Factories/MaterialFactoryNew.h"
#include "MaterialEditingLibrary.h"
#include "Materials/Material.h"
#include "Materials/MaterialExpressionCustom.h"
#include "Materials/MaterialExpressionScalarParameter.h"
#include "Materials/MaterialExpressionTextureObjectParameter.h"
#include "Materials/MaterialExpressionTruncateLWC.h"
#include "Materials/MaterialExpressionVectorParameter.h"
#include "Materials/MaterialExpressionWorldPosition.h"
#include "Engine/Texture2D.h"
#include "UObject/Package.h"

namespace
{
	const TCHAR* OneSimMaterialDir = TEXT("/Game/OneSimulation/Materials/");

	UMaterial* Find(const FString& Name)
	{
		return LoadObject<UMaterial>(nullptr, *(FString(OneSimMaterialDir) + Name + TEXT(".") + Name), nullptr, LOAD_NoWarn | LOAD_Quiet);
	}

	UMaterial* Create(const FString& Name, TArray<UPackage*>& NewPackages)
	{
		UPackage* Pkg = CreatePackage(*(FString(OneSimMaterialDir) + Name));
		UMaterialFactoryNew* F = NewObject<UMaterialFactoryNew>();
		UMaterial* M = Cast<UMaterial>(F->FactoryCreateNew(UMaterial::StaticClass(), Pkg, *Name, RF_Public | RF_Standalone | RF_Transactional, nullptr, GWarn));
		FAssetRegistryModule::AssetCreated(M);
		NewPackages.Add(Pkg);
		return M;
	}

	template <typename T>
	T* Expr(UMaterial* M, int32 X, int32 Y) { return Cast<T>(UMaterialEditingLibrary::CreateMaterialExpression(M, T::StaticClass(), X, Y)); }

	UMaterialExpressionScalarParameter* Scalar(UMaterial* M, const TCHAR* Name, float Def, int32 Y)
	{
		auto* E = Expr<UMaterialExpressionScalarParameter>(M, -500, Y);
		E->ParameterName = Name; E->DefaultValue = Def;
		return E;
	}
	UMaterialExpressionVectorParameter* Vector(UMaterial* M, const TCHAR* Name, const FLinearColor& Def, int32 Y)
	{
		auto* E = Expr<UMaterialExpressionVectorParameter>(M, -500, Y);
		E->ParameterName = Name; E->DefaultValue = Def;
		return E;
	}

	void SurfaceGraph(UMaterial* M, bool bTranslucent)
	{
		M->TwoSided = true;
		UMaterialEditingLibrary::ConnectMaterialProperty(Vector(M, TEXT("BaseColor"), FLinearColor(0.6f, 0.6f, 0.6f), 0), TEXT(""), MP_BaseColor);
		UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(M, TEXT("Roughness"), 0.8f, 200), TEXT(""), MP_Roughness);
		UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(M, TEXT("Metallic"), 0.f, 300), TEXT(""), MP_Metallic);
		UMaterialEditingLibrary::ConnectMaterialProperty(Vector(M, TEXT("Emissive"), FLinearColor::Black, 400), TEXT(""), MP_EmissiveColor);
		if (bTranslucent)
		{
			M->BlendMode = BLEND_Translucent;
			M->TranslucencyLightingMode = TLM_Surface;
			UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(M, TEXT("Opacity"), 0.5f, 600), TEXT(""), MP_Opacity);
		}
		UMaterialEditingLibrary::RecompileMaterial(M);
	}

	// 프로젝터 라이트 함수: 빛을 받는 점의 월드 위치 → 프로젝터 화면 좌표(s, t) → 영상 색.
	// 화면 밖이면 0, 주변부 밝기와 비스듬한 면의 (r/rMax)³ 보정을 곱한다. RGB 3등 모드는 Channel로 한 채널만 낸다.
	const TCHAR* ProjectionHlsl = TEXT(R"HLSL(
float3 D = WP - ProjPos.xyz;
float z = dot(D, Fwd.xyz);
if (z <= 1.0) return 0;
float u = dot(D, Rt.xyz) / z;
float v = dot(D, Up.xyz) / z;
float s = (u - FL) / max(FR - FL, 1e-5);
float t = (FT - v) / max(FT - FB, 1e-5);
if (s < 0 || s > 1 || t < 0 || t > 1) return 0;
float3 c;
if (YuvW > 0.5)
{
	// NDI UYVY: 텍셀 하나 = 픽셀 두 개 (B=U, G=Y0, R=V, A=Y1). BT.709 제한 범위 → 감마 RGB → 선형
	float px = min(floor(s * YuvW), YuvW - 1);
	float4 q4 = Texture2DSampleLevel(Tex, TexSampler, float2((floor(px * 0.5) + 0.5) / (YuvW * 0.5), t), 0);
	float yy = (fmod(px, 2.0) < 0.5 ? q4.g : q4.a) * 1.164384 - 0.073059;
	float cb = q4.b * 1.138393 - 0.571429, cr = q4.r * 1.138393 - 0.571429;
	float3 g = saturate(float3(yy + 1.5748 * cr, yy - 0.1873 * cb - 0.4681 * cr, yy + 1.8556 * cb));
	c = lerp(g / 12.92, pow((g + 0.055) / 1.055, 2.4), step(0.04045, g));   // 벡터 삼항은 HLSL 2021에서 오류라 lerp로
}
else c = Texture2DSampleLevel(Tex, TexSampler, float2(s, t), 0).rgb;
float2 q = float2(s, t) * 2 - 1;
float k = lerp(1, Edge, saturate(dot(q, q) * 0.5)) * pow(1 + u * u + v * v, 1.5) / max(RMax3, 1e-4);
return (Mono > 0.5 ? c : dot(c, Ch.xyz).xxx) * k;
)HLSL");
}

UMaterial* OneSimMaterials::Surface(TArray<UPackage*>& NewPackages)
{
	if (UMaterial* M = Find(TEXT("M_OneSimSurface"))) return M;
	UMaterial* M = Create(TEXT("M_OneSimSurface"), NewPackages);
	SurfaceGraph(M, false);
	return M;
}

UMaterial* OneSimMaterials::SurfaceTranslucent(TArray<UPackage*>& NewPackages)
{
	if (UMaterial* M = Find(TEXT("M_OneSimSurfaceTranslucent"))) return M;
	UMaterial* M = Create(TEXT("M_OneSimSurfaceTranslucent"), NewPackages);
	SurfaceGraph(M, true);
	return M;
}

UMaterial* OneSimMaterials::ProjectorLightFunction(TArray<UPackage*>& NewPackages)
{
	if (UMaterial* Old = Find(TEXT("M_OneSimProjectorLF")))
	{
		// 이전 버전(UYVY 풀기 없음)이면 그래프를 새로 짠다
		bool bCurrent = false;
		for (UMaterialExpression* E : Old->GetExpressions())
			if (const UMaterialExpressionCustom* C = Cast<UMaterialExpressionCustom>(E)) bCurrent |= C->Code.Contains(TEXT("YuvW"));
		if (bCurrent) return Old;
		UMaterialEditingLibrary::DeleteAllMaterialExpressions(Old);
		ProjectorGraph(Old);
		Old->MarkPackageDirty();
		NewPackages.AddUnique(Old->GetOutermost());
		return Old;
	}
	UMaterial* M = Create(TEXT("M_OneSimProjectorLF"), NewPackages);
	ProjectorGraph(M);
	return M;
}

void OneSimMaterials::ProjectorGraph(UMaterial* M)
{
	M->MaterialDomain = MD_LightFunction;

	auto* C = Expr<UMaterialExpressionCustom>(M, -150, 0);
	C->Description = TEXT("OneSimProjection");
	C->OutputType = CMOT_Float3;
	C->Code = ProjectionHlsl;
	C->Inputs.Reset();
	const TCHAR* InputNames[] = { TEXT("WP"), TEXT("ProjPos"), TEXT("Fwd"), TEXT("Rt"), TEXT("Up"), TEXT("FL"), TEXT("FR"), TEXT("FB"), TEXT("FT"), TEXT("Ch"), TEXT("Mono"), TEXT("Edge"), TEXT("RMax3"), TEXT("YuvW"), TEXT("Tex") };
	for (const TCHAR* N : InputNames) { FCustomInput In; In.InputName = N; C->Inputs.Add(In); }

	// 월드 위치는 큰 좌표용 형식(LWC)이라 Custom 노드에 넣기 전에 float로 줄인다(극장 크기에서는 정밀도 문제 없음)
	auto* WP = Expr<UMaterialExpressionWorldPosition>(M, -900, -200);
	auto* Trunc = Expr<UMaterialExpressionTruncateLWC>(M, -700, -200);
	UMaterialEditingLibrary::ConnectMaterialExpressions(WP, TEXT(""), Trunc, TEXT(""));
	UMaterialEditingLibrary::ConnectMaterialExpressions(Trunc, TEXT(""), C, TEXT("WP"));

	int32 Y = -100;
	auto Link = [&](UMaterialExpression* E, const TCHAR* In) { UMaterialEditingLibrary::ConnectMaterialExpressions(E, TEXT(""), C, In); Y += 90; };
	Link(Vector(M, TEXT("ProjPos"), FLinearColor(0, 0, 0, 0), Y), TEXT("ProjPos"));
	Link(Vector(M, TEXT("ProjFwd"), FLinearColor(1, 0, 0, 0), Y), TEXT("Fwd"));
	Link(Vector(M, TEXT("ProjRight"), FLinearColor(0, 1, 0, 0), Y), TEXT("Rt"));
	Link(Vector(M, TEXT("ProjUp"), FLinearColor(0, 0, 1, 0), Y), TEXT("Up"));
	// 화면 경계는 스칼라 넷으로(벡터 파라미터의 출력이 float3인지 float4인지에 기대지 않으려고)
	Link(Scalar(M, TEXT("FrustumL"), -0.5f, Y), TEXT("FL"));
	Link(Scalar(M, TEXT("FrustumR"), 0.5f, Y), TEXT("FR"));
	Link(Scalar(M, TEXT("FrustumB"), -0.3f, Y), TEXT("FB"));
	Link(Scalar(M, TEXT("FrustumT"), 0.3f, Y), TEXT("FT"));
	Link(Vector(M, TEXT("Channel"), FLinearColor(1, 0, 0, 0), Y), TEXT("Ch"));
	Link(Scalar(M, TEXT("Mono"), 0.f, Y), TEXT("Mono"));
	Link(Scalar(M, TEXT("Edge"), 0.85f, Y), TEXT("Edge"));
	Link(Scalar(M, TEXT("RMax3"), 1.f, Y), TEXT("RMax3"));
	Link(Scalar(M, TEXT("YuvW"), 0.f, Y), TEXT("YuvW"));   // 0이면 RGB 텍스처, 아니면 UYVY 영상의 픽셀 가로 수
	auto* Tex = Expr<UMaterialExpressionTextureObjectParameter>(M, -500, Y);
	Tex->ParameterName = TEXT("Video");
	Tex->Texture = LoadObject<UTexture2D>(nullptr, TEXT("/Engine/EngineResources/WhiteSquareTexture.WhiteSquareTexture"));
	Tex->SamplerType = SAMPLERTYPE_Color;
	UMaterialEditingLibrary::ConnectMaterialExpressions(Tex, TEXT(""), C, TEXT("Tex"));

	UMaterialEditingLibrary::ConnectMaterialProperty(C, TEXT(""), MP_EmissiveColor);
	UMaterialEditingLibrary::RecompileMaterial(M);
}
