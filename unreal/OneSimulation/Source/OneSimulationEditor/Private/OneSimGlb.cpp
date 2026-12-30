// Copyright (c) 2026 studioneworks. All rights reserved.
#include "OneSimGlb.h"
#include "OneSimLocale.h"
#include "Misc/FileHelper.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
	struct FBin { const uint8* Data = nullptr; int64 Size = 0; };

	uint32 ReadU32(const uint8* P) { return uint32(P[0]) | uint32(P[1]) << 8 | uint32(P[2]) << 16 | uint32(P[3]) << 24; }

	/** 노드 변환(4×4, 열 우선, glTF 좌표). matrix 또는 TRS */
	FMatrix44d NodeMatrix(const TSharedPtr<FJsonObject>& N)
	{
		const TArray<TSharedPtr<FJsonValue>>* A;
		if (N->TryGetArrayField(TEXT("matrix"), A) && A->Num() == 16)
		{
			FMatrix44d M;
			for (int32 c = 0; c < 4; ++c) for (int32 r = 0; r < 4; ++r) M.M[c][r] = (*A)[c * 4 + r]->AsNumber();   // M[행][열]: 열 우선 → UE의 행 벡터 규약과 맞도록 전치해 담는다
			return M;
		}
		FVector3d T(0), S(1);
		FQuat4d Q = FQuat4d::Identity;
		if (N->TryGetArrayField(TEXT("translation"), A) && A->Num() == 3) T = FVector3d((*A)[0]->AsNumber(), (*A)[1]->AsNumber(), (*A)[2]->AsNumber());
		if (N->TryGetArrayField(TEXT("scale"), A) && A->Num() == 3) S = FVector3d((*A)[0]->AsNumber(), (*A)[1]->AsNumber(), (*A)[2]->AsNumber());
		if (N->TryGetArrayField(TEXT("rotation"), A) && A->Num() == 4) Q = FQuat4d((*A)[0]->AsNumber(), (*A)[1]->AsNumber(), (*A)[2]->AsNumber(), (*A)[3]->AsNumber());
		// 여기서는 glTF 좌표 그대로 계산만 한다(언리얼 좌표 변환은 메시를 만들 때 한 번)
		return FTransform3d(Q, T, S).ToMatrixWithScale();
	}

	bool ReadAccessor(const TSharedPtr<FJsonObject>& J, const FBin& Bin, int32 Index, int32 WantComps, TArray<double>& Out, FString& Error)
	{
		const TArray<TSharedPtr<FJsonValue>>& Accs = J->GetArrayField(TEXT("accessors"));
		const TArray<TSharedPtr<FJsonValue>>& Views = J->GetArrayField(TEXT("bufferViews"));
		if (!Accs.IsValidIndex(Index)) { Error = OneSimLocale::S(TEXT("Invalid accessor index"), TEXT("accessor 번호가 잘못됨")); return false; }
		const TSharedPtr<FJsonObject> A = Accs[Index]->AsObject();
		const int32 Count = A->GetIntegerField(TEXT("count"));
		const int32 CT = A->GetIntegerField(TEXT("componentType"));
		const FString Type = A->GetStringField(TEXT("type"));
		const int32 Comps = Type == TEXT("SCALAR") ? 1 : Type == TEXT("VEC2") ? 2 : Type == TEXT("VEC3") ? 3 : Type == TEXT("VEC4") ? 4 : 0;
		if (Comps != WantComps) { Error = OneSimLocale::S(TEXT("Unexpected accessor type"), TEXT("accessor 형식이 예상과 다름")); return false; }
		int32 ViewIdx = -1;
		if (!A->TryGetNumberField(TEXT("bufferView"), ViewIdx) || !Views.IsValidIndex(ViewIdx)) { Error = OneSimLocale::S(TEXT("Missing bufferView (sparse accessors are not supported)"), TEXT("bufferView 없음(희소 accessor는 지원 안 함)")); return false; }
		const TSharedPtr<FJsonObject> V = Views[ViewIdx]->AsObject();
		const int64 VOff = V->HasField(TEXT("byteOffset")) ? (int64)V->GetNumberField(TEXT("byteOffset")) : 0;
		const int64 AOff = A->HasField(TEXT("byteOffset")) ? (int64)A->GetNumberField(TEXT("byteOffset")) : 0;
		const int32 CSize = (CT == 5126 || CT == 5125) ? 4 : (CT == 5123 || CT == 5122) ? 2 : 1;
		const int32 Stride = V->HasField(TEXT("byteStride")) ? V->GetIntegerField(TEXT("byteStride")) : CSize * Comps;
		const int64 Start = VOff + AOff;
		if (Count <= 0 || Start < 0 || Start + int64(Count - 1) * Stride + CSize * Comps > Bin.Size) { Error = OneSimLocale::S(TEXT("Accessor is outside the buffer"), TEXT("버퍼 범위를 벗어남")); return false; }
		Out.SetNumUninitialized(Count * Comps);
		for (int32 i = 0; i < Count; ++i)
		{
			const uint8* P = Bin.Data + Start + int64(i) * Stride;
			for (int32 c = 0; c < Comps; ++c)
			{
				const uint8* Q = P + c * CSize;
				double Val = 0;
				switch (CT)
				{
				case 5126: { float F; FMemory::Memcpy(&F, Q, 4); Val = F; break; }
				case 5125: Val = ReadU32(Q); break;
				case 5123: Val = uint16(Q[0] | Q[1] << 8); break;
				case 5121: Val = Q[0]; break;
				default: Error = OneSimLocale::S(TEXT("Unsupported component type"), TEXT("지원하지 않는 숫자 형식")); return false;
				}
				Out[i * Comps + c] = Val;
			}
		}
		return true;
	}
}

bool FOneSimGlb::Load(const FString& Path, FString& Error)
{
	TArray<uint8> Bytes;
	if (!FFileHelper::LoadFileToArray(Bytes, *Path)) { Error = OneSimLocale::S(TEXT("Could not read the file."), TEXT("파일을 읽지 못했습니다.")); return false; }
	if (Bytes.Num() < 20 || ReadU32(Bytes.GetData()) != 0x46546C67 || ReadU32(Bytes.GetData() + 4) != 2) { Error = OneSimLocale::S(TEXT("Not a GLB (binary glTF 2.0) file."), TEXT("GLB(glTF 2.0 바이너리) 파일이 아닙니다.")); return false; }
	const uint32 JsonLen = ReadU32(Bytes.GetData() + 12);
	if (ReadU32(Bytes.GetData() + 16) != 0x4E4F534A || 20 + int64(JsonLen) > Bytes.Num()) { Error = OneSimLocale::S(TEXT("The GLB JSON chunk is invalid."), TEXT("GLB의 JSON 부분이 잘못됐습니다.")); return false; }
	FBin Bin;
	const int64 BinHead = 20 + int64(JsonLen);
	if (BinHead + 8 <= Bytes.Num() && ReadU32(Bytes.GetData() + BinHead + 4) == 0x004E4942)
	{
		Bin.Size = FMath::Min<int64>(ReadU32(Bytes.GetData() + BinHead), Bytes.Num() - BinHead - 8);
		Bin.Data = Bytes.GetData() + BinHead + 8;
	}
	const FUTF8ToTCHAR Conv(reinterpret_cast<const ANSICHAR*>(Bytes.GetData() + 20), JsonLen);
	const FString JsonText(Conv.Length(), Conv.Get());
	TSharedPtr<FJsonObject> J;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(JsonText), J) || !J.IsValid()) { Error = OneSimLocale::S(TEXT("Could not parse the JSON."), TEXT("JSON을 읽지 못했습니다.")); return false; }

	// 재질
	const TArray<TSharedPtr<FJsonValue>>* Mats;
	if (J->TryGetArrayField(TEXT("materials"), Mats))
	{
		for (const TSharedPtr<FJsonValue>& V : *Mats)
		{
			const TSharedPtr<FJsonObject> M = V->AsObject();
			FOneSimGlbMaterial Out;
			M->TryGetStringField(TEXT("name"), Out.Name);
			const TSharedPtr<FJsonObject>* Pbr;
			if (M->TryGetObjectField(TEXT("pbrMetallicRoughness"), Pbr))
			{
				const TArray<TSharedPtr<FJsonValue>>* C;
				if ((*Pbr)->TryGetArrayField(TEXT("baseColorFactor"), C) && C->Num() == 4)
					Out.BaseColor = FLinearColor((*C)[0]->AsNumber(), (*C)[1]->AsNumber(), (*C)[2]->AsNumber(), (*C)[3]->AsNumber());
				double D;
				if ((*Pbr)->TryGetNumberField(TEXT("roughnessFactor"), D)) Out.Roughness = D;
				if ((*Pbr)->TryGetNumberField(TEXT("metallicFactor"), D)) Out.Metallic = D;
			}
			const TArray<TSharedPtr<FJsonValue>>* E;
			if (M->TryGetArrayField(TEXT("emissiveFactor"), E) && E->Num() == 3)
				Out.Emissive = FLinearColor((*E)[0]->AsNumber(), (*E)[1]->AsNumber(), (*E)[2]->AsNumber());
			FString Mode;
			Out.bBlend = M->TryGetStringField(TEXT("alphaMode"), Mode) && Mode == TEXT("BLEND");
			Materials.Add(Out);
		}
	}

	// 장면 노드(자식까지 따라가며 변환을 곱한다)
	const TArray<TSharedPtr<FJsonValue>>* Scenes;
	const TArray<TSharedPtr<FJsonValue>>* NodesJ;
	const TArray<TSharedPtr<FJsonValue>>* MeshesJ;
	if (!J->TryGetArrayField(TEXT("scenes"), Scenes) || Scenes->Num() == 0 || !J->TryGetArrayField(TEXT("nodes"), NodesJ)) { Error = OneSimLocale::S(TEXT("The scene is empty."), TEXT("장면이 비어 있습니다.")); return false; }
	J->TryGetArrayField(TEXT("meshes"), MeshesJ);
	int32 SceneIdx = 0;
	J->TryGetNumberField(TEXT("scene"), SceneIdx);
	if (!Scenes->IsValidIndex(SceneIdx)) SceneIdx = 0;
	const TSharedPtr<FJsonObject> Scene = (*Scenes)[SceneIdx]->AsObject();
	const TSharedPtr<FJsonObject>* SE;
	if (Scene->TryGetObjectField(TEXT("extras"), SE)) SceneExtras = *SE;

	TFunction<bool(int32, const FMatrix44d&, int32)> Visit = [&](int32 Idx, const FMatrix44d& Parent, int32 Depth) -> bool
	{
		if (!NodesJ->IsValidIndex(Idx) || Depth > 64) return true;
		const TSharedPtr<FJsonObject> N = (*NodesJ)[Idx]->AsObject();
		const FMatrix44d World = NodeMatrix(N) * Parent;
		int32 MeshIdx = -1;
		if (MeshesJ && N->TryGetNumberField(TEXT("mesh"), MeshIdx) && MeshesJ->IsValidIndex(MeshIdx))
		{
			FOneSimGlbNode Out;
			N->TryGetStringField(TEXT("name"), Out.Name);
			const TSharedPtr<FJsonObject>* Ex;
			if (N->TryGetObjectField(TEXT("extras"), Ex)) Out.Extras = *Ex;
			const FMatrix44d NM = World.Inverse().GetTransposed();
			for (const TSharedPtr<FJsonValue>& PV : (*MeshesJ)[MeshIdx]->AsObject()->GetArrayField(TEXT("primitives")))
			{
				const TSharedPtr<FJsonObject> P = PV->AsObject();
				int32 Mode = 4;
				P->TryGetNumberField(TEXT("mode"), Mode);
				if (Mode != 4) continue;   // 삼각형만
				const TSharedPtr<FJsonObject> At = P->GetObjectField(TEXT("attributes"));
				int32 PosIdx = -1, NrmIdx = -1, IdxIdx = -1;
				if (!At->TryGetNumberField(TEXT("POSITION"), PosIdx)) continue;
				TArray<double> Pos, Nrm, Ind;
				if (!ReadAccessor(J, Bin, PosIdx, 3, Pos, Error)) return false;
				if (At->TryGetNumberField(TEXT("NORMAL"), NrmIdx) && !ReadAccessor(J, Bin, NrmIdx, 3, Nrm, Error)) return false;
				if (P->TryGetNumberField(TEXT("indices"), IdxIdx) && !ReadAccessor(J, Bin, IdxIdx, 1, Ind, Error)) return false;
				FOneSimGlbPrimitive Prim;
				P->TryGetNumberField(TEXT("material"), Prim.Material);
				const int32 NV = Pos.Num() / 3;
				Prim.Positions.SetNumUninitialized(NV);
				for (int32 i = 0; i < NV; ++i)
				{
					const FVector3d W(World.TransformPosition(FVector3d(Pos[i * 3], Pos[i * 3 + 1], Pos[i * 3 + 2])));
					Prim.Positions[i] = FVector3f(W.X, W.Y, W.Z);
				}
				if (Nrm.Num() == Pos.Num())
				{
					Prim.Normals.SetNumUninitialized(NV);
					for (int32 i = 0; i < NV; ++i)
					{
						const FVector3d Nw = FVector3d(NM.TransformVector(FVector3d(Nrm[i * 3], Nrm[i * 3 + 1], Nrm[i * 3 + 2]))).GetSafeNormal();
						Prim.Normals[i] = FVector3f(Nw);
					}
				}
				if (Ind.Num())
				{
					Prim.Indices.SetNumUninitialized(Ind.Num());
					for (int32 i = 0; i < Ind.Num(); ++i) Prim.Indices[i] = (uint32)Ind[i];
				}
				else
				{
					Prim.Indices.SetNumUninitialized(NV);
					for (int32 i = 0; i < NV; ++i) Prim.Indices[i] = i;
				}
				// 범위를 벗어난 인덱스가 있으면 이 조각은 버린다
				bool bBad = Prim.Indices.Num() % 3 != 0;
				for (uint32 I : Prim.Indices) bBad |= I >= (uint32)NV;
				if (!bBad) Out.Primitives.Add(MoveTemp(Prim));
			}
			if (Out.Primitives.Num()) Nodes.Add(MoveTemp(Out));
		}
		const TArray<TSharedPtr<FJsonValue>>* Kids;
		if (N->TryGetArrayField(TEXT("children"), Kids))
			for (const TSharedPtr<FJsonValue>& K : *Kids) if (!Visit((int32)K->AsNumber(), World, Depth + 1)) return false;
		return true;
	};
	for (const TSharedPtr<FJsonValue>& R : Scene->GetArrayField(TEXT("nodes")))
		if (!Visit((int32)R->AsNumber(), FMatrix44d::Identity, 0)) return false;
	return true;
}
