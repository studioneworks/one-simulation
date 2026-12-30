// Copyright (c) 2026 studioneworks. All rights reserved.
#include "OneSimImporter.h"
#include "Interfaces/IPluginManager.h"
#include "OneSimGlb.h"
#include "OneSimMaterials.h"
#include "OneSimProjector.h"
#include "OneSimCatalog.h"
#include "OneSimLocale.h"
#include "OneSimNdi.h"

#include "AssetRegistry/AssetRegistryModule.h"
#include "Components/SpotLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "DesktopPlatformModule.h"
#include "Editor.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/SpotLight.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "EngineUtils.h"
#include "FileHelpers.h"
#include "Framework/Application/SlateApplication.h"
#include "IDesktopPlatform.h"
#include "Materials/MaterialInstanceConstant.h"
#include "Misc/MessageDialog.h"
#include "Misc/PackageName.h"
#include "ObjectTools.h"
#include "Misc/Paths.h"
#include "PhysicsEngine/BodySetup.h"
#include "ScopedTransaction.h"
#include "StaticMeshAttributes.h"
#include "UObject/Package.h"

#define LOCTEXT_NAMESPACE "OneSimImporter"

namespace
{
	const FName ImportTag(TEXT("OneSimulation"));

	FString SafeName(const FString& In)
	{
		FString S = ObjectTools::SanitizeObjectName(In);   // 한글은 남기고 경로에 못 쓰는 글자만 바꾼다
		S.ReplaceInline(TEXT(" "), TEXT("_"));
		return S.IsEmpty() ? TEXT("OneSim") : S.Left(48);
	}

	// 다시 불러올 때 같은 이름 에셋을 덮어써서 _2, _3…이 쌓이지 않게 한다(GReuse).
	// "하나 더 놓기"를 고르면 기존 액터가 쓰는 에셋을 건드리지 않도록 새 이름을 만든다.
	bool GReuse = true;
	TSet<FString> GUsed;   // 이번 불러오기에서 이미 쓴 경로(같은 이름 노드가 둘이면 두 번째는 _2)

	/** 이번 불러오기에서 쓸 패키지 경로. GReuse면 예전 것을 다시 쓰고, 아니면 비어 있는 이름 */
	FString UniquePackage(const FString& Dir, const FString& Base)
	{
		FString Name = Base;
		for (int32 i = 2; ; ++i)
		{
			const FString P = Dir + Name;
			const bool bExists = FPackageName::DoesPackageExist(P) || FindPackage(nullptr, *P);
			if (!GUsed.Contains(P) && (!bExists || GReuse)) { GUsed.Add(P); return P; }
			Name = FString::Printf(TEXT("%s_%d"), *Base, i);
		}
	}

	/** 경로에 이미 있는 에셋(같은 종류)을 불러오거나 새로 만든다 */
	template <typename T>
	T* ReuseOrCreate(const FString& Path, UPackage*& OutPkg)
	{
		const FString Short = FPackageName::GetShortName(Path);
		if (T* Old = LoadObject<T>(nullptr, *(Path + TEXT(".") + Short), nullptr, LOAD_NoWarn | LOAD_Quiet))
		{
			Old->Modify();
			OutPkg = Old->GetOutermost();
			return Old;
		}
		OutPkg = CreatePackage(*Path);
		T* New = NewObject<T>(OutPkg, *Short, RF_Public | RF_Standalone | RF_Transactional);
		FAssetRegistryModule::AssetCreated(New);
		return New;
	}

	FLinearColor HexColor(const FString& Hex)
	{
		const FColor C = FColor::FromHex(Hex);
		return FLinearColor::FromSRGBColor(C);
	}

	FVector ReadVec(const TSharedPtr<FJsonObject>& O, const TCHAR* Field, bool bDir)
	{
		const TArray<TSharedPtr<FJsonValue>>* A;
		if (!O->TryGetArrayField(Field, A) || A->Num() != 3) return FVector::ZeroVector;
		const double X = (*A)[0]->AsNumber(), Y = (*A)[1]->AsNumber(), Z = (*A)[2]->AsNumber();
		return bDir ? OneSimDirToUE(X, Y, Z) : OneSimToUE(X, Y, Z);
	}

	UMaterialInstanceConstant* MakeMaterialInstance(const FOneSimGlbMaterial& G, int32 Index, const FString& Dir, UMaterial* Opaque, UMaterial* Translucent, TArray<UPackage*>& Pkgs)
	{
		const FString Path = UniquePackage(Dir, FString::Printf(TEXT("MI_OneSim_%d"), Index));
		UPackage* Pkg = nullptr;
		UMaterialInstanceConstant* MI = ReuseOrCreate<UMaterialInstanceConstant>(Path, Pkg);
		MI->ClearParameterValuesEditorOnly();
		MI->SetParentEditorOnly(G.bBlend ? Translucent : Opaque);
		MI->SetVectorParameterValueEditorOnly(FMaterialParameterInfo(TEXT("BaseColor")), FLinearColor(G.BaseColor.R, G.BaseColor.G, G.BaseColor.B, 1.f));
		MI->SetScalarParameterValueEditorOnly(FMaterialParameterInfo(TEXT("Roughness")), G.Roughness);
		MI->SetScalarParameterValueEditorOnly(FMaterialParameterInfo(TEXT("Metallic")), G.Metallic);
		MI->SetVectorParameterValueEditorOnly(FMaterialParameterInfo(TEXT("Emissive")), G.Emissive);
		if (G.bBlend) MI->SetScalarParameterValueEditorOnly(FMaterialParameterInfo(TEXT("Opacity")), G.BaseColor.A);
		MI->PostEditChange();
		Pkgs.Add(Pkg);
		return MI;
	}

	UStaticMesh* MakeMesh(const FOneSimGlbNode& N, const FString& Dir, const TArray<UMaterialInstanceConstant*>& Mats, UMaterialInterface* Fallback, TArray<UPackage*>& Pkgs)
	{
		FMeshDescription MD;
		FStaticMeshAttributes Attr(MD);
		Attr.Register();
		TVertexAttributesRef<FVector3f> Positions = Attr.GetVertexPositions();
		TVertexInstanceAttributesRef<FVector3f> Normals = Attr.GetVertexInstanceNormals();
		TVertexInstanceAttributesRef<FVector2f> UVs = Attr.GetVertexInstanceUVs();
		UVs.SetNumChannels(1);
		TPolygonGroupAttributesRef<FName> SlotNames = Attr.GetPolygonGroupMaterialSlotNames();

		TArray<FStaticMaterial> Slots;
		bool bNeedNormals = false;
		for (int32 p = 0; p < N.Primitives.Num(); ++p)
		{
			const FOneSimGlbPrimitive& Prim = N.Primitives[p];
			const FPolygonGroupID G = MD.CreatePolygonGroup();
			const FName Slot(*FString::Printf(TEXT("Slot%d"), p));
			SlotNames[G] = Slot;
			UMaterialInterface* M = Mats.IsValidIndex(Prim.Material) && Mats[Prim.Material] ? (UMaterialInterface*)Mats[Prim.Material] : Fallback;
			Slots.Add(FStaticMaterial(M, Slot, Slot));

			TArray<FVertexInstanceID> Inst;
			Inst.SetNumUninitialized(Prim.Positions.Num());
			for (int32 v = 0; v < Prim.Positions.Num(); ++v)
			{
				const FVector3f& P = Prim.Positions[v];
				const FVertexID V = MD.CreateVertex();
				Positions[V] = FVector3f(OneSimToUE(P.X, P.Y, P.Z));
				const FVertexInstanceID I = MD.CreateVertexInstance(V);
				if (Prim.Normals.Num() == Prim.Positions.Num())
				{
					const FVector3f& Nn = Prim.Normals[v];
					Normals[I] = FVector3f(OneSimDirToUE(Nn.X, Nn.Y, Nn.Z));
				}
				else bNeedNormals = true;
				// UV가 없으면 탄젠트를 못 만든다(경고). 법선이 가장 큰 축을 빼고 나머지 두 축(m)으로 펼친 박스 UV를 넣는다
				const FVector Pu = OneSimToUE(P.X, P.Y, P.Z, 1.0);
				const FVector Nu = Prim.Normals.Num() == Prim.Positions.Num() ? OneSimDirToUE(Prim.Normals[v].X, Prim.Normals[v].Y, Prim.Normals[v].Z) : FVector::UpVector;
				const FVector An = Nu.GetAbs();
				const FVector2f Uv = An.Z >= An.X && An.Z >= An.Y ? FVector2f(Pu.X, Pu.Y) : An.X >= An.Y ? FVector2f(Pu.Y, -Pu.Z) : FVector2f(Pu.X, -Pu.Z);
				UVs.Set(I, 0, Uv);
				Inst[v] = I;
			}
			// 점 순서는 glTF 그대로 둔다. 좌표 변환(행렬식 −1)과 언리얼의 앞면 규약(시계 방향)이 서로 상쇄된다.
			// 순서를 바꾸면 모든 면이 뒤집혀 빛을 받지 못한다(2026-12-29 UE 5.9 실측)
			for (int32 t = 0; t + 2 < Prim.Indices.Num(); t += 3)
			{
				const FVertexInstanceID Tri[3] = { Inst[Prim.Indices[t]], Inst[Prim.Indices[t + 1]], Inst[Prim.Indices[t + 2]] };
				if (Tri[0] == Tri[1] || Tri[1] == Tri[2] || Tri[0] == Tri[2]) continue;
				MD.CreateTriangle(G, MakeArrayView(Tri));
			}
		}

		const FString Path = UniquePackage(Dir, FString::Printf(TEXT("SM_%s"), *SafeName(N.Name)));
		UPackage* Pkg = nullptr;
		UStaticMesh* SM = ReuseOrCreate<UStaticMesh>(Path, Pkg);
		SM->GetStaticMaterials() = Slots;
		SM->SetNumSourceModels(1);   // 다시 쓰는 메시면 예전 LOD를 비운다
		FStaticMeshSourceModel& Src = SM->GetSourceModel(0);
		Src.BuildSettings.bRecomputeNormals = bNeedNormals;
		Src.BuildSettings.bRecomputeTangents = true;
		Src.BuildSettings.bGenerateLightmapUVs = false;   // 무버블 조명 + 루멘 기준: 라이트맵을 굽지 않는다
		Src.BuildSettings.bRemoveDegenerates = true;
		SM->CreateMeshDescription(0, MoveTemp(MD));
		SM->CommitMeshDescription(0);
		SM->CreateBodySetup();
		SM->GetBodySetup()->CollisionTraceFlag = CTF_UseComplexAsSimple;   // 투사 범위 선이 정확한 면에 닿게
		SM->Build(false);
		SM->PostEditChange();
		Pkgs.Add(Pkg);
		return SM;
	}
}

void OneSimImporter::ImportExample()
{
	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("OneSimulation"));
	const FString Path = Plugin ? FPaths::Combine(Plugin->GetBaseDir(), TEXT("Resources"), TEXT("Examples"), TEXT("Example_BlackBox.glb")) : FString();
	FString Msg;
	const bool bOk = !Path.IsEmpty() && FPaths::FileExists(Path) && Import(Path, Msg);
	if (!bOk && Msg.IsEmpty()) Msg = OneSimLocale::S(TEXT("The example file is missing from the plugin folder (Resources/Examples)."), TEXT("플러그인 폴더(Resources/Examples)에 예제 파일이 없습니다."));
	FMessageDialog::Open(EAppMsgType::Ok, FText::FromString(Msg), bOk ? LOCTEXT("Done", "One Simulation") : OneSimLocale::T(TEXT("One Simulation import failed"), TEXT("One Simulation 불러오기 실패")));
}

void OneSimImporter::ImportWithDialog()
{
	IDesktopPlatform* DP = FDesktopPlatformModule::Get();
	if (!DP) return;
	TArray<FString> Files;
	const void* Parent = FSlateApplication::Get().FindBestParentWindowHandleForDialogs(nullptr);
	if (!DP->OpenFileDialog(Parent, *OneSimLocale::S(TEXT("Import One Simulation file"), TEXT("One Simulation 파일 불러오기")), FPaths::GetPath(FPaths::ProjectDir()), TEXT(""),
		TEXT("One Simulation export (*.glb)|*.glb"), EFileDialogFlags::None, Files) || Files.Num() == 0) return;
	FString Msg;
	const bool bOk = Import(Files[0], Msg);
	FMessageDialog::Open(EAppMsgType::Ok, FText::FromString(Msg), bOk ? LOCTEXT("Done", "One Simulation") : OneSimLocale::T(TEXT("One Simulation import failed"), TEXT("One Simulation 불러오기 실패")));
}

bool OneSimImporter::Import(const FString& Path, FString& OutMessage)
{
	FOneSimGlb Glb;
	FString Err;
	if (!Glb.Load(Path, Err)) { OutMessage = Err; return false; }
	FString Format;
	if (!Glb.SceneExtras.IsValid() || !Glb.SceneExtras->TryGetStringField(TEXT("format"), Format) || Format != TEXT("one-simulation/unreal"))
	{
		OutMessage = OneSimLocale::S(TEXT("This .glb was not made with \"Export for Unreal\" in One Simulation. Use Unreal's regular import for other GLB files."), TEXT("One Simulation에서 \"언리얼로 내보내기\"로 만든 .glb가 아닙니다. (일반 GLB는 언리얼의 기본 가져오기를 쓰세요.)"));
		return false;
	}
	UWorld* World = GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
	if (!World) { OutMessage = OneSimLocale::S(TEXT("No level is open."), TEXT("열린 레벨이 없습니다.")); return false; }

	FString Project = TEXT("OneSim");
	Glb.SceneExtras->TryGetStringField(TEXT("project"), Project);
	const FString Safe = SafeName(Project);
	const FName Folder(*(TEXT("OneSimulation/") + Project));

	// 이 프로젝트를 전에 불러온 액터가 있으면 지우고 다시 놓을지 묻는다
	TArray<AActor*> Old;
	for (TActorIterator<AActor> It(World); It; ++It) if (It->Tags.Contains(ImportTag) && It->GetFolderPath() == Folder) Old.Add(*It);
	// 에셋은 "세트" 폴더 하나에 모은다: /Game/OneSimulation/<프로젝트>/, 새로 만들면 <프로젝트>_2/, _3/ …
	// "덮어쓰기"는 지금 액터가 쓰는 세트 폴더에만 써서, 다른 레벨이 쓰는 세트를 말없이 바꾸지 않는다
	const FString Base = FString::Printf(TEXT("/Game/OneSimulation/%s"), *Safe);
	auto HasAssets = [](const FString& Path)
	{
		TArray<FAssetData> A;
		FAssetRegistryModule::GetRegistry().GetAssetsByPath(FName(*Path), A, true);
		return A.Num();
	};
	auto FreshSet = [&]()
	{
		FString P = Base;
		for (int32 i = 2; HasAssets(P) > 0; ++i) P = FString::Printf(TEXT("%s_%d"), *Base, i);
		return P;
	};
	FString SetDir = Base;
	if (Old.Num())
	{
		const EAppReturnType::Type R = FMessageDialog::Open(EAppMsgType::YesNoCancel,
			FText::FromString(OneSimLocale::IsKorean()
				? FString::Printf(TEXT("이 레벨에 전에 불러온 액터가 %d개 있습니다(\"%s\").\n\n예: 지우고 새로 놓기\n아니요: 그대로 두고 하나 더 놓기"), Old.Num(), *Project)
				: FString::Printf(TEXT("This level already has %d actors imported from \"%s\".\n\nYes: delete them and import again\nNo: keep them and import another copy"), Old.Num(), *Project)));
		if (R == EAppReturnType::Cancel) { OutMessage = OneSimLocale::S(TEXT("Cancelled."), TEXT("취소했습니다.")); return false; }
		if (R == EAppReturnType::Yes)
		{
			// 지우는 액터가 쓰던 세트 폴더를 찾아 거기에 덮어쓴다
			for (AActor* A : Old)
			{
				TArray<UStaticMeshComponent*> Comps;
				A->GetComponents(Comps);
				for (UStaticMeshComponent* C : Comps)
					if (UStaticMesh* M = C ? C->GetStaticMesh() : nullptr)
					{
						const FString P = FPackageName::GetLongPackagePath(M->GetOutermost()->GetName());   // .../<세트>/Meshes
						if ((P == Base + TEXT("/Meshes") || P.StartsWith(Base + TEXT("_"))) && P.EndsWith(TEXT("/Meshes"))) { SetDir = P.LeftChop(7); break; }
					}
				if (SetDir != Base) break;
			}
			for (AActor* A : Old) World->EditorDestroyActor(A, true);
		}
		else SetDir = FreshSet();   // 하나 더 놓기: 기존 에셋은 그대로 두고 새 세트로
	}
	else if (HasAssets(Base))
	{
		// 이 레벨에는 없지만 다른 레벨에서 같은 이름 프로젝트를 불러와 에셋이 이미 있으면, 덮어쓸지 묻는다
		const int32 N = HasAssets(Base);
		const EAppReturnType::Type R = FMessageDialog::Open(EAppMsgType::YesNoCancel,
			FText::FromString(OneSimLocale::IsKorean()
				? FString::Printf(TEXT("\"%s\" 에셋이 이미 %d개 있습니다(다른 레벨에서 불러온 것일 수 있음).\n\n예: 덮어쓰기 — 그 에셋을 쓰는 다른 레벨의 극장도 같이 바뀝니다\n아니요: 새 이름으로 만들기 — 기존 에셋은 그대로"), *Project, N)
				: FString::Printf(TEXT("%d assets for \"%s\" already exist (possibly imported in another level).\n\nYes: overwrite them — other levels that use them change too\nNo: create new ones — existing assets stay as they are"), N, *Project)));
		if (R == EAppReturnType::Cancel) { OutMessage = OneSimLocale::S(TEXT("Cancelled."), TEXT("취소했습니다.")); return false; }
		if (R == EAppReturnType::No) SetDir = FreshSet();
	}
	GReuse = true;   // 세트 폴더 안에서는 같은 이름을 덮어쓴다
	GUsed.Reset();

	FScopedTransaction Tx(LOCTEXT("Import", "Import One Simulation file"));
	TArray<UPackage*> Pkgs;
	UMaterial* Opaque = OneSimMaterials::Surface(Pkgs);
	UMaterial* Translucent = OneSimMaterials::SurfaceTranslucent(Pkgs);
	UMaterial* LightFn = OneSimMaterials::ProjectorLightFunction(Pkgs);

	const FString Dir = SetDir + TEXT("/");
	TArray<UMaterialInstanceConstant*> Mats;
	for (int32 i = 0; i < Glb.Materials.Num(); ++i) Mats.Add(MakeMaterialInstance(Glb.Materials[i], i, Dir + TEXT("Materials/"), Opaque, Translucent, Pkgs));

	int32 Meshes = 0;
	for (const FOneSimGlbNode& N : Glb.Nodes)
	{
		UStaticMesh* SM = MakeMesh(N, Dir + TEXT("Meshes/"), Mats, Opaque, Pkgs);
		AStaticMeshActor* A = World->SpawnActor<AStaticMeshActor>(FVector::ZeroVector, FRotator::ZeroRotator);
		A->GetStaticMeshComponent()->SetStaticMesh(SM);
		A->SetActorLabel(N.Name.IsEmpty() ? TEXT("OneSim Mesh") : N.Name);
		A->SetFolderPath(Folder);
		A->Tags.Add(ImportTag);
		++Meshes;
	}

	// 프로젝터
	int32 Projectors = 0;
	TArray<FString> Ndi;
	const TArray<TSharedPtr<FJsonValue>>* PJ;
	if (Glb.SceneExtras->TryGetArrayField(TEXT("projectors"), PJ))
	{
		for (const TSharedPtr<FJsonValue>& V : *PJ)
		{
			const TSharedPtr<FJsonObject> P = V->AsObject();
			const FVector Loc = ReadVec(P, TEXT("position"), false), Fwd = ReadVec(P, TEXT("forward"), true), Up = ReadVec(P, TEXT("up"), true);
			const FRotator Rot = FRotationMatrix::MakeFromXZ(Fwd, Up).Rotator();
			AOneSimProjector* A = World->SpawnActor<AOneSimProjector>(Loc, Rot);
			if (!A) continue;
			const TSharedPtr<FJsonObject>* Fr;
			if (P->TryGetObjectField(TEXT("frustum"), Fr))
				A->Frustum = FVector4((*Fr)->GetNumberField(TEXT("left")), (*Fr)->GetNumberField(TEXT("right")), (*Fr)->GetNumberField(TEXT("bottom")), (*Fr)->GetNumberField(TEXT("top")));
			const TArray<TSharedPtr<FJsonValue>>* Res;
			if (P->TryGetArrayField(TEXT("resolution"), Res) && Res->Num() == 2) A->Resolution = FIntPoint((int32)(*Res)[0]->AsNumber(), (int32)(*Res)[1]->AsNumber());
			const TArray<TSharedPtr<FJsonValue>>* Body;
			if (P->TryGetArrayField(TEXT("body"), Body) && Body->Num() == 3)   // 폭·높이·깊이(m) → X 깊이, Y 폭, Z 높이(cm)
				A->BodySize = FVector((*Body)[2]->AsNumber(), (*Body)[0]->AsNumber(), (*Body)[1]->AsNumber()) * 100.0;
			double D;
			if (P->TryGetNumberField(TEXT("lumens"), D)) A->Lumens = D;
			if (P->TryGetNumberField(TEXT("edge"), D)) A->EdgeBrightness = D;
			FString S;
			if (P->TryGetStringField(TEXT("color"), S)) A->FrustumColor = HexColor(S);
			if (P->TryGetStringField(TEXT("model"), S)) A->ModelName = S;
			if (P->TryGetStringField(TEXT("lens"), S)) A->LensName = S;
			if (P->TryGetStringField(TEXT("id"), S)) A->OneSimId = S;
			const TSharedPtr<FJsonObject>* In;
			FString Kind;
			if (P->TryGetObjectField(TEXT("input"), In) && (*In)->TryGetStringField(TEXT("kind"), Kind) && Kind == TEXT("ndi") && (*In)->TryGetStringField(TEXT("name"), S))
			{
				A->NdiSource = S;
				Ndi.Add(S);
			}
			// 웹앱 설정이 플러그인 목록에 있는 모델이면 그 값으로(창에서 줌·시프트·렌즈를 바로 조절할 수 있게)
			const TSharedPtr<FJsonObject>* Spec;
			if (P->TryGetObjectField(TEXT("spec"), Spec) && (*Spec)->TryGetStringField(TEXT("modelId"), S) && FOneSimCatalog::Get().Find(S))
			{
				A->ModelId = S;
				(*Spec)->TryGetStringField(TEXT("lensId"), A->LensId);
				(*Spec)->TryGetNumberField(TEXT("tr"), A->ThrowRatio);
				(*Spec)->TryGetNumberField(TEXT("shiftV"), A->ShiftV);
				(*Spec)->TryGetNumberField(TEXT("shiftH"), A->ShiftH);
				(*Spec)->TryGetNumberField(TEXT("brightness"), A->BrightnessPercent);
				(*Spec)->TryGetStringField(TEXT("picMode"), A->PicMode);
				(*Spec)->TryGetNumberField(TEXT("hours"), A->LightHours);
				(*Spec)->TryGetNumberField(TEXT("calib"), A->Calibration);
				P->TryGetBoolField(TEXT("ceiling"), A->bCeilingMount);
			}
			bool bVisible = true;
			P->TryGetBoolField(TEXT("visible"), bVisible);
			A->bProjectorOn = bVisible;   // 웹앱에서 숨긴 프로젝터는 꺼 둔다(레벨을 다시 열어도 유지)
			A->LightFunctionMaterial = LightFn;
			FString Name = TEXT("Projector");
			P->TryGetStringField(TEXT("name"), Name);
			A->SetActorLabel(Name);
			A->SetFolderPath(Folder);
			A->Tags.Add(ImportTag);
			A->ApplySettings();
			++Projectors;
		}
	}

	// 노출 고정: 극장이 거의 까매서 자동 노출은 투사면을 하얗게 날린다(UE 5.9 실측).
	// 켜진 프로젝터 중 가장 밝은 화면 가운데의 흰 면(반사율 0.8) 휘도가 화면 흰색(1.0)이 되게 맞춘다.
	// (언리얼 장면 값 ≈ cd/m², 물리 카메라 노출을 끄면 장면 값 × 2^보정)
	double BrightestNits = 0;
	for (TActorIterator<AOneSimProjector> It(World); It; ++It)
	{
		AOneSimProjector* P = *It;
		if (!P->Tags.Contains(ImportTag) || P->GetFolderPath() != Folder || !P->bProjectorOn) continue;
		const FVector4 F = P->Frustum;
		const double W = FMath::Max(1e-3, F.Y - F.X), H = FMath::Max(1e-3, F.W - F.Z);
		const FVector RayDir = (P->GetActorForwardVector() + P->GetActorRightVector() * (F.X + F.Y) * 0.5 + P->GetActorUpVector() * (F.Z + F.W) * 0.5).GetSafeNormal();
		const FVector O = P->GetActorLocation();
		// 투사면까지의 거리는 불러온 삼각형으로 직접 잰다. 방금 만든 메시는 충돌 검사(LineTrace)에 아직 잡히지 않는다(UE 5.9 실측)
		const FVector End = O + RayDir * 6000.0;
		double Nearest = TNumericLimits<double>::Max();
		for (const FOneSimGlbNode& N : Glb.Nodes) for (const FOneSimGlbPrimitive& Prim : N.Primitives)
		{
			for (int32 t = 0; t + 2 < Prim.Indices.Num(); t += 3)
			{
				FVector Tri[3];
				for (int32 k = 0; k < 3; ++k) { const FVector3f& Pt = Prim.Positions[Prim.Indices[t + k]]; Tri[k] = OneSimToUE(Pt.X, Pt.Y, Pt.Z); }
				if (((Tri[1] - Tri[0]) ^ (Tri[2] - Tri[0])).IsNearlyZero()) continue;
				FVector HitPoint, HitNormal;
				if (FMath::SegmentTriangleIntersection(O, End, Tri[0], Tri[1], Tri[2], HitPoint, HitNormal)) Nearest = FMath::Min(Nearest, FVector::Dist(O, HitPoint));
			}
		}
		const double Dist = Nearest < 6000.0 ? FMath::Max(50.0, Nearest) : 600.0;   // 안 닿으면 6 m로 본다
		const double Along = Dist / 100.0 * FVector::DotProduct(RayDir, P->GetActorForwardVector());   // 투사 축 방향 거리(m)
		const double Lux = P->Lumens * P->BrightnessScale / (W * H * Along * Along);
		BrightestNits = FMath::Max(BrightestNits, Lux * 0.8 / PI);
	}
	if (BrightestNits > 0)
	{
		const float Bias = (float)FMath::Clamp(-FMath::Log2(BrightestNits), -14.0, 4.0);
		APostProcessVolume* V = World->SpawnActor<APostProcessVolume>(FVector::ZeroVector, FRotator::ZeroRotator);
		V->bUnbound = true;
		FPostProcessSettings& S = V->Settings;
		S.bOverride_AutoExposureMethod = true; S.AutoExposureMethod = AEM_Manual;
		S.bOverride_AutoExposureBias = true; S.AutoExposureBias = Bias;
		S.bOverride_AutoExposureApplyPhysicalCameraExposure = true; S.AutoExposureApplyPhysicalCameraExposure = false;
		V->SetActorLabel(FString::Printf(TEXT("Exposure (white %.0f nit)"), BrightestNits));
		V->SetFolderPath(Folder);
		V->Tags.Add(ImportTag);
		V->Tags.Add(FName(TEXT("OneSimExposure")));   // 창의 "노출 맞추기"가 이 볼륨을 고쳐 쓴다
	}

	// 무대 조명(스팟·워시 등): 밝기(cd)·각도·색·그림자만. 고보·컷은 아직
	int32 Lights = 0;
	const TArray<TSharedPtr<FJsonValue>>* LJ;
	if (Glb.SceneExtras->TryGetArrayField(TEXT("lights"), LJ))
	{
		for (const TSharedPtr<FJsonValue>& V : *LJ)
		{
			const TSharedPtr<FJsonObject> L = V->AsObject();
			const FVector Loc = ReadVec(L, TEXT("position"), false), Fwd = ReadVec(L, TEXT("forward"), true);
			ASpotLight* A = World->SpawnActor<ASpotLight>(Loc, Fwd.Rotation());
			if (!A) continue;
			USpotLightComponent* C = A->SpotLightComponent;
			C->SetMobility(EComponentMobility::Movable);
			double Angle = 20, Soft = 0.2, Cd = 1000;
			L->TryGetNumberField(TEXT("angle"), Angle);
			L->TryGetNumberField(TEXT("soft"), Soft);
			L->TryGetNumberField(TEXT("candela"), Cd);
			C->SetIntensityUnits(ELightUnits::Candelas);
			C->SetIntensity((float)Cd);
			C->SetOuterConeAngle((float)FMath::Min(80.0, Angle * 0.5));
			C->SetInnerConeAngle((float)FMath::Min(80.0, Angle * 0.5) * (float)FMath::Clamp(1.0 - Soft, 0.0, 1.0));
			C->SetAttenuationRadius(6000.f);
			FString S;
			if (L->TryGetStringField(TEXT("color"), S)) C->SetLightColor(HexColor(S), false);
			bool bShadow = true, bVisible = true;
			L->TryGetBoolField(TEXT("shadow"), bShadow);
			L->TryGetBoolField(TEXT("visible"), bVisible);
			C->SetCastShadows(bShadow);
			C->SetVisibility(bVisible);
			FString Name = TEXT("Light");
			L->TryGetStringField(TEXT("name"), Name);
			A->SetActorLabel(Name);
			A->SetFolderPath(Folder);
			A->Tags.Add(ImportTag);
			++Lights;
		}
	}

	// 새로 만든 재질·메시 에셋을 저장(레벨은 사용자가 저장)
	for (UPackage* P : Pkgs) P->MarkPackageDirty();
	UEditorLoadingAndSavingUtils::SavePackages(Pkgs, true);

	OutMessage = OneSimLocale::IsKorean()
		? FString::Printf(TEXT("\"%s\"를 불러왔습니다.\n메시 %d개, 프로젝터 %d대, 조명 %d개.\n에셋 위치: %s\n월드 아웃라이너 폴더: %s"),
			*Project, Meshes, Projectors, Lights, *Dir, *Folder.ToString())
		: FString::Printf(TEXT("Imported \"%s\".\n%d meshes, %d projectors, %d lights.\nAssets: %s\nOutliner folder: %s"),
			*Project, Meshes, Projectors, Lights, *Dir, *Folder.ToString());
	if (Ndi.Num()) OutMessage += OneSimLocale::IsKorean()
		? FString::Printf(TEXT("\n\nNDI 소스 %d개를 프로젝터에 연결했습니다: %s"), Ndi.Num(), *FString::Join(Ndi, TEXT(", ")))
		: FString::Printf(TEXT("\n\nConnected %d NDI source(s) to projectors: %s"), Ndi.Num(), *FString::Join(Ndi, TEXT(", ")));
	else OutMessage += OneSimLocale::S(TEXT("\n\nProjectors show a test pattern. Pick an NDI source in the One Simulation window."), TEXT("\n\n프로젝터는 테스트 패턴을 비춥니다. One Simulation 창에서 NDI 소스를 고르세요."));
	if (!FOneSimNdi::Get()) OutMessage += TEXT("\n\n※ ") + FOneSimNdi::Error();
	return true;
}

#undef LOCTEXT_NAMESPACE
