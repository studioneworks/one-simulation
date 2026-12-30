// Copyright (c) 2026 studioneworks. All rights reserved.
#include "OneSimCatalog.h"
#include "OneSimLocale.h"
#include "OneSimNdi.h"
#include "Dom/JsonObject.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
	FVector2D Range(const TSharedPtr<FJsonObject>& O, const TCHAR* Field, bool& bHas)
	{
		const TArray<TSharedPtr<FJsonValue>>* A;
		bHas = O->TryGetArrayField(Field, A) && A->Num() == 2;
		return bHas ? FVector2D((*A)[0]->AsNumber(), (*A)[1]->AsNumber()) : FVector2D::ZeroVector;
	}
}

FString FOneSimLens::DisplayName() const { return OneSimLocale::IsKorean() ? Id : NameEn; }
FString FOneSimLens::DisplayType() const { return OneSimLocale::IsKorean() ? Type : TypeEn; }

const FOneSimLens* FOneSimModel::FindLens(const FString& LensId) const
{
	for (const FOneSimLens& L : Lenses) if (L.Id == LensId) return &L;
	for (const FOneSimLens& L : Lenses) if (L.Id == DefaultLens) return &L;
	return Lenses.Num() ? &Lenses[0] : nullptr;
}

const FOneSimCatalog& FOneSimCatalog::Get()
{
	static FOneSimCatalog C;
	static bool bLoaded = false;
	if (!bLoaded) { bLoaded = true; C.Load(); }
	return C;
}

const FOneSimModel* FOneSimCatalog::Find(const FString& Id) const
{
	for (const FOneSimModel& M : Models) if (M.Id == Id) return &M;
	return nullptr;
}

const FOneSimPicMode* FOneSimCatalog::FindPicMode(const FString& Id) const
{
	for (const FOneSimPicMode& P : PicModes) if (P.Id == Id) return &P;
	return nullptr;
}

double FOneSimCatalog::ZoomFactor(const FOneSimLens& L, double Tr) const
{
	if (L.bDigitalZoom) return FMath::Square(L.TrMin / FMath::Max(Tr, 1e-3));   // 디지털 줌: 쓰는 패널 면적만큼
	if (!(L.TrMax > L.TrMin) || !(Tr > L.TrMin)) return 1;
	return FMath::Max(0.5, 1 - ZoomLossPerDoubling * FMath::Log2(Tr / L.TrMin));
}

void FOneSimCatalog::Load()
{
	TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("OneSimulation"));
	const FString Path = Plugin.IsValid() ? FPaths::Combine(Plugin->GetBaseDir(), TEXT("Resources"), TEXT("Projectors.json")) : FString();
	FString Text;
	if (Path.IsEmpty() || !FFileHelper::LoadFileToString(Text, *Path))
	{
		LoadError = FString::Printf(TEXT("Projector catalog not found: %s"), *Path);
		UE_LOG(LogOneSim, Warning, TEXT("%s"), *LoadError);
		return;
	}
	TSharedPtr<FJsonObject> Root;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Root) || !Root.IsValid())
	{
		LoadError = TEXT("Projector catalog is not valid JSON");
		UE_LOG(LogOneSim, Warning, TEXT("%s"), *LoadError);
		return;
	}
	Root->TryGetNumberField(TEXT("zoomLossPerDoubling"), ZoomLossPerDoubling);
	Root->TryGetNumberField(TEXT("lightLifeHours"), LifeHours);
	Root->TryGetNumberField(TEXT("edgeDefault"), EdgeDefault);
	const TArray<TSharedPtr<FJsonValue>>* Arr;
	if (Root->TryGetArrayField(TEXT("picModes"), Arr))
		for (const TSharedPtr<FJsonValue>& V : *Arr)
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			FOneSimPicMode P;
			O->TryGetStringField(TEXT("id"), P.Id);
			O->TryGetStringField(TEXT("name"), P.Name);
			O->TryGetNumberField(TEXT("k"), P.K);
			PicModes.Add(P);
		}
	if (Root->TryGetArrayField(TEXT("models"), Arr))
		for (const TSharedPtr<FJsonValue>& V : *Arr)
		{
			const TSharedPtr<FJsonObject> O = V->AsObject();
			FOneSimModel M;
			O->TryGetStringField(TEXT("id"), M.Id);
			O->TryGetStringField(TEXT("brand"), M.Brand);
			O->TryGetStringField(TEXT("model"), M.Model);
			O->TryGetStringField(TEXT("tech"), M.Tech);
			O->TryGetStringField(TEXT("techEn"), M.TechEn);
			O->TryGetStringField(TEXT("defaultLens"), M.DefaultLens);
			O->TryGetNumberField(TEXT("lumens"), M.Lumens);
			bool bHas;
			const FVector2D Res = Range(O, TEXT("res"), bHas);
			if (bHas) M.Res = FIntPoint((int32)Res.X, (int32)Res.Y);
			M.ShiftV = Range(O, TEXT("shiftV"), bHas);
			M.ShiftH = Range(O, TEXT("shiftH"), bHas);
			const TArray<TSharedPtr<FJsonValue>>* D;
			if (O->TryGetArrayField(TEXT("dims"), D) && D->Num() == 3)
			{
				M.bDims = true;
				M.Dims = FVector((*D)[0]->AsNumber(), (*D)[1]->AsNumber(), (*D)[2]->AsNumber());
			}
			const TArray<TSharedPtr<FJsonValue>>* LensOff;
			if (O->TryGetArrayField(TEXT("lensOffset"), LensOff) && LensOff->Num() == 2)
			{
				M.bLensOffset = true;
				M.LensOffset = FVector2D((*LensOff)[0]->AsNumber(), (*LensOff)[1]->AsNumber());
			}
			const TArray<TSharedPtr<FJsonValue>>* LA;
			if (O->TryGetArrayField(TEXT("lenses"), LA))
				for (const TSharedPtr<FJsonValue>& LV : *LA)
				{
					const TSharedPtr<FJsonObject> LO = LV->AsObject();
					FOneSimLens L;
					LO->TryGetStringField(TEXT("id"), L.Id);
					LO->TryGetStringField(TEXT("nameEn"), L.NameEn);
					LO->TryGetStringField(TEXT("type"), L.Type);
					LO->TryGetStringField(TEXT("typeEn"), L.TypeEn);
					const FVector2D Tr = Range(LO, TEXT("tr"), bHas);
					if (bHas) { L.TrMin = Tr.X; L.TrMax = Tr.Y; }
					L.ShiftV = Range(LO, TEXT("shiftV"), L.bShiftV);
					L.ShiftH = Range(LO, TEXT("shiftH"), L.bShiftH);
					LO->TryGetBoolField(TEXT("digitalZoom"), L.bDigitalZoom);
					M.Lenses.Add(L);
				}
			Brands.AddUnique(M.Brand);
			Models.Add(MoveTemp(M));
		}
	UE_LOG(LogOneSim, Log, TEXT("Projector catalog: %d models"), Models.Num());
}
