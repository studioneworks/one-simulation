// Copyright (c) 2026 studioneworks. All rights reserved.
#include "OneSimMaterials.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Factories/MaterialFactoryNew.h"
#include "MaterialEditingLibrary.h"
#include "Materials/Material.h"
#include "Materials/MaterialExpressionAppendVector.h"
#include "Materials/MaterialExpressionCustom.h"
#include "Materials/MaterialExpressionShadowReplace.h"
#include "Materials/MaterialInstanceConstant.h"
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
	// 화면 밖이면 0, 주변부 밝기(웹앱 식, OneSimLF v4)와 비스듬한 면의 (r/rMax)³ 보정을 곱한다. RGB 3등 모드는 Channel로 한 채널만 낸다.
	const TCHAR* ProjectionHlsl = TEXT(R"HLSL(
float3 D = WP - ProjPos.xyz;
float z = dot(D, Fwd.xyz);
if (z <= 1.0) return 0;
float u = dot(D, Rt.xyz) / z;
float v = dot(D, Up.xyz) / z;
float s = (u - FL) / max(FR - FL, 1e-5);
float t = (FT - v) / max(FT - FB, 1e-5);
if (s < 0 || s > 1 || t < 0 || t > 1) return 0;
// 영상 영역 자르기(넓은 캔버스 하나를 여러 대가 나눠 쓸 때): Crop = (왼쪽, 위, 폭, 높이), 0..1
float s0 = s, t0 = t;   // OneSimLF v4
s = Crop.x + s * Crop.z;
t = Crop.y + t * Crop.w;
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
// 주변부 밝기: 웹앱과 같은 식. 렌즈 광축(시프트하면 화면 중심에서 벗어남)에서 잰 거리, 가로는 화면비로 가중,
// 총 광량이 유지되도록 평균값 1 − (1 − Edge)/3 으로 나눈다. 영역 자르기 전 좌표(s0, t0)로 잰다
float a = (FR - FL) / max(FT - FB, 1e-5), wx = a * a / (1 + a * a);
float2 q = 2 * (float2(s0, t0) - float2(-FL / max(FR - FL, 1e-5), FT / max(FT - FB, 1e-5)));
float r2 = q.x * q.x * wx + q.y * q.y * (1 - wx);
float k = max(0.2, 1 - (1 - Edge) * r2) / (1 - (1 - Edge) / 3) * pow(1 + u * u + v * v, 1.5) / max(RMax3, 1e-4);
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
		// 이전 버전(UYVY 풀기·영역 자르기 없음)이면 그래프를 새로 짠다
		bool bCurrent = false;
		for (UMaterialExpression* E : Old->GetExpressions()) if (const UMaterialExpressionCustom* C = Cast<UMaterialExpressionCustom>(E)) bCurrent |= C->Code.Contains(TEXT("OneSimLF v4"));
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
	const TCHAR* InputNames[] = { TEXT("WP"), TEXT("ProjPos"), TEXT("Fwd"), TEXT("Rt"), TEXT("Up"), TEXT("FL"), TEXT("FR"), TEXT("FB"), TEXT("FT"), TEXT("Ch"), TEXT("Mono"), TEXT("Edge"), TEXT("RMax3"), TEXT("YuvW"), TEXT("Crop"), TEXT("Tex") };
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
	Link(Scalar(M, TEXT("YuvW"), 0.f, Y), TEXT("YuvW"));
	// 벡터 파라미터 기본 출력은 float3라 알파(높이)를 붙여 float4로 넘긴다
	auto* Crop = Vector(M, TEXT("Crop"), FLinearColor(0, 0, 1, 1), Y);
	auto* Crop4 = Expr<UMaterialExpressionAppendVector>(M, -300, Y);
	UMaterialEditingLibrary::ConnectMaterialExpressions(Crop, TEXT(""), Crop4, TEXT("A"));
	UMaterialEditingLibrary::ConnectMaterialExpressions(Crop, TEXT("A"), Crop4, TEXT("B"));
	Link(Crop4, TEXT("Crop"));
	auto* Tex = Expr<UMaterialExpressionTextureObjectParameter>(M, -500, Y);
	Tex->ParameterName = TEXT("Video");
	Tex->Texture = LoadObject<UTexture2D>(nullptr, TEXT("/Engine/EngineResources/WhiteSquareTexture.WhiteSquareTexture"));
	Tex->SamplerType = SAMPLERTYPE_Color;
	UMaterialEditingLibrary::ConnectMaterialExpressions(Tex, TEXT(""), C, TEXT("Tex"));

	UMaterialEditingLibrary::ConnectMaterialProperty(C, TEXT(""), MP_EmissiveColor);
	UMaterialEditingLibrary::RecompileMaterial(M);
}

const TArray<OneSimMaterials::FScreenPreset>& OneSimMaterials::ScreenPresets()
{
	// 반사율·투과율은 눈대중(웹앱 screens.js와 같은 출발점). 원단마다 다르니 재질 인스턴스에서 고쳐 쓴다
	static const TArray<FScreenPreset> P = {
		{ TEXT("White"), TEXT("White screen (solid)"), TEXT("화이트 스크린 (판)"), FLinearColor(0.80f, 0.80f, 0.80f), 0.f, 0.9f },
		{ TEXT("Black"), TEXT("Black screen (solid)"), TEXT("블랙 스크린 (판)"), FLinearColor(0.06f, 0.06f, 0.06f), 0.f, 0.9f },
		{ TEXT("WhiteCloth"), TEXT("White cloth"), TEXT("화이트 면막 (천)"), FLinearColor(0.75f, 0.75f, 0.73f), 0.12f, 0.95f },
		{ TEXT("WhiteScrim"), TEXT("White scrim (sharkstooth)"), TEXT("화이트 샤막"), FLinearColor(0.75f, 0.75f, 0.75f), 0.5f, 0.95f },
		{ TEXT("BlackScrim"), TEXT("Black scrim"), TEXT("블랙 샤막"), FLinearColor(0.03f, 0.03f, 0.03f), 0.6f, 0.95f },
		{ TEXT("Holonet"), TEXT("Holo gauze (holonet)"), TEXT("홀로넷"), FLinearColor(0.60f, 0.60f, 0.60f), 0.85f, 0.7f },
	};
	return P;
}

// 화면 픽셀(그림자 지도에서는 그림자 텍셀) 8×8 베이어 무늬: (1 − Pass)만큼만 막는다.
// 그림자도 같은 무늬로 뚫려 뒤쪽 무대에 투과율만큼 빛이 떨어진다. 고정 무늬라 가까이서 보면 점이 보인다.
// 그림자 지도를 읽을 때 빛이 조금 더 샌다(라이트 반지름 0, UE 5.9 HDR 실측: 50%→56%, 60%→66%).
// 그래서 그림자 패스에서만 Pass를 1 − (1 − Pass)^(1/ShadowK)로 줄여 맞춘다(실측 맞춤 k=1.15: 50→51, 60→61, 85→85%. 라이트 반지름을 바꾸면 다시 잴 것). 화면에 보이는 무늬는 그대로.
static UMaterialExpressionCustom* Dither(UMaterial* M, int32 Y)
{
	auto* C = Expr<UMaterialExpressionCustom>(M, -150, Y);
	C->Description = TEXT("OneSimScreenDither");
	C->OutputType = CMOT_Float1;
	C->Code = TEXT(R"HLSL(
// 8×8 베이어(64단계). 비트 섞기로 계산: x^y와 y의 비트를 엇갈려 뒤집는다
uint2 q = uint2(Parameters.SvPosition.xy) & 7u;
uint v = q.x ^ q.y, w = q.y;
uint r = ((v & 1u) << 5) | ((w & 1u) << 4) | ((v & 2u) << 2) | ((w & 2u) << 1) | ((v & 4u) >> 1) | ((w & 4u) >> 2);
float b = (float(r) + 0.5) / 64.0;   // OneSimScreen v4
float a = saturate(Pass);
if (K > 1.0) a = 1.0 - pow(1.0 - a, 1.0 / K);
return (1.0 - a) > b ? 1.0 : 0.0;
)HLSL");
	C->Inputs.Reset();
	{ FCustomInput In; In.InputName = TEXT("Pass"); C->Inputs.Add(In); }
	{ FCustomInput In; In.InputName = TEXT("K"); C->Inputs.Add(In); }
	return C;
}

static void ScreenGraph(UMaterial* M)
{
	UMaterialEditingLibrary::ConnectMaterialProperty(Vector(M, TEXT("Color"), FLinearColor(0.8f, 0.8f, 0.8f), 0), TEXT(""), MP_BaseColor);
	UMaterialEditingLibrary::ConnectMaterialProperty(Scalar(M, TEXT("Roughness"), 0.9f, 150), TEXT(""), MP_Roughness);
	auto* Pass = Scalar(M, TEXT("Pass"), 0.f, 300);
	auto* One = Scalar(M, TEXT("ViewK"), 1.f, 450);        // 화면 패스: 보정 없음
	auto* K = Scalar(M, TEXT("ShadowK"), 1.15f, 600);      // 그림자 패스: 새는 빛 보정
	auto* View = Dither(M, 300);
	auto* Shadow = Dither(M, 600);
	UMaterialEditingLibrary::ConnectMaterialExpressions(Pass, TEXT(""), View, TEXT("Pass"));
	UMaterialEditingLibrary::ConnectMaterialExpressions(One, TEXT(""), View, TEXT("K"));
	UMaterialEditingLibrary::ConnectMaterialExpressions(Pass, TEXT(""), Shadow, TEXT("Pass"));
	UMaterialEditingLibrary::ConnectMaterialExpressions(K, TEXT(""), Shadow, TEXT("K"));
	auto* Sw = Expr<UMaterialExpressionShadowReplace>(M, 0, 450);
	UMaterialEditingLibrary::ConnectMaterialExpressions(View, TEXT(""), Sw, TEXT("Default"));
	UMaterialEditingLibrary::ConnectMaterialExpressions(Shadow, TEXT(""), Sw, TEXT("Shadow"));
	UMaterialEditingLibrary::ConnectMaterialProperty(Sw, TEXT(""), MP_OpacityMask);
}

UMaterial* OneSimMaterials::Screen(TArray<UPackage*>& NewPackages)
{
	if (UMaterial* Old = Find(TEXT("M_OneSimScreen")))
	{
		// 이전 버전(그림자 패스 보정 없음)이면 그래프를 새로 짠다
		bool bCurrent = false;
		for (UMaterialExpression* E : Old->GetExpressions()) if (const UMaterialExpressionCustom* C = Cast<UMaterialExpressionCustom>(E)) bCurrent |= C->Code.Contains(TEXT("OneSimScreen v4"));
		if (bCurrent) return Old;
		UMaterialEditingLibrary::DeleteAllMaterialExpressions(Old);
		ScreenGraph(Old);
		UMaterialEditingLibrary::RecompileMaterial(Old);
		Old->MarkPackageDirty();
		NewPackages.AddUnique(Old->GetOutermost());
		return Old;
	}
	UMaterial* M = Create(TEXT("M_OneSimScreen"), NewPackages);
	M->BlendMode = BLEND_Masked;
	M->TwoSided = true;
	M->OpacityMaskClipValue = 0.5f;
	ScreenGraph(M);
	UMaterialEditingLibrary::RecompileMaterial(M);
	return M;
}

UMaterialInterface* OneSimMaterials::ScreenPreset(int32 Index, TArray<UPackage*>& NewPackages)
{
	const TArray<FScreenPreset>& Ps = ScreenPresets();
	if (!Ps.IsValidIndex(Index)) return nullptr;
	const FScreenPreset& P = Ps[Index];
	const FString Name = FString(TEXT("MI_Screen_")) + P.Id;
	const FString Path = FString(OneSimMaterialDir) + TEXT("Screens/") + Name;
	UMaterial* Parent = Screen(NewPackages);   // 인스턴스가 이미 있어도 예전 부모 재질은 갱신한다
	if (UMaterialInterface* Found = LoadObject<UMaterialInterface>(nullptr, *(Path + TEXT(".") + Name), nullptr, LOAD_NoWarn | LOAD_Quiet)) return Found;
	UPackage* Pkg = CreatePackage(*Path);
	UMaterialInstanceConstant* MI = NewObject<UMaterialInstanceConstant>(Pkg, *Name, RF_Public | RF_Standalone | RF_Transactional);
	MI->SetParentEditorOnly(Parent);
	MI->SetVectorParameterValueEditorOnly(FMaterialParameterInfo(TEXT("Color")), P.Color);
	MI->SetScalarParameterValueEditorOnly(FMaterialParameterInfo(TEXT("Pass")), P.Pass);
	MI->SetScalarParameterValueEditorOnly(FMaterialParameterInfo(TEXT("Roughness")), P.Roughness);
	MI->PostEditChange();
	FAssetRegistryModule::AssetCreated(MI);
	NewPackages.Add(Pkg);
	return MI;
}
