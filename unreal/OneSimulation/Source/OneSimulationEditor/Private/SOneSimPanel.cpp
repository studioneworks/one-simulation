// Copyright (c) 2026 studioneworks. All rights reserved.
#include "SOneSimPanel.h"
#include "OneSimActions.h"
#include "OneSimCatalog.h"
#include "OneSimImporter.h"
#include "OneSimLocale.h"
#include "OneSimMaterials.h"
#include "OneSimNdi.h"
#include "OneSimProjector.h"
#include "DrawDebugHelpers.h"
#include "Editor.h"
#include "Engine/Selection.h"
#include "EngineUtils.h"
#include "HAL/PlatformProcess.h"
#include "ScopedTransaction.h"
#include "Styling/AppStyle.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Input/SCheckBox.h"
#include "Widgets/Input/SComboBox.h"
#include "Widgets/Input/SHyperlink.h"
#include "Widgets/Input/SSpinBox.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/Layout/SSeparator.h"
#include "Widgets/Layout/SSplitter.h"
#include "Widgets/Layout/SWrapBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Text/STextBlock.h"
#include "Widgets/Views/STableRow.h"

#define LOCTEXT_NAMESPACE "OneSimPanel"

using OneSimLocale::S;
using OneSimLocale::T;

const FName SOneSimPanel::TabName(TEXT("OneSimulationPanel"));

namespace
{
	/** 문자열 목록 드롭다운. 열 때마다 목록을 다시 받는다 */
	class SOneSimCombo : public SCompoundWidget
	{
	public:
		SLATE_BEGIN_ARGS(SOneSimCombo) {}
			SLATE_ARGUMENT(TFunction<TArray<FString>()>, Options)
			SLATE_ARGUMENT(TFunction<FString()>, Current)
			SLATE_ARGUMENT(TFunction<FText(const FString&)>, Label)
			SLATE_ARGUMENT(TFunction<void(const FString&)>, OnPick)
		SLATE_END_ARGS()

		void Construct(const FArguments& A)
		{
			Options = A._Options; Current = A._Current; Label = A._Label; OnPick = A._OnPick;
			ChildSlot
			[
				SAssignNew(Combo, SComboBox<TSharedPtr<FString>>)
				.OptionsSource(&Items)
				.OnComboBoxOpening_Lambda([this]() { Refill(); })
				.OnGenerateWidget_Lambda([this](TSharedPtr<FString> I) { return SNew(STextBlock).Text(Label(I.IsValid() ? *I : FString())); })
				.OnSelectionChanged_Lambda([this](TSharedPtr<FString> I, ESelectInfo::Type How)
				{
					if (I.IsValid() && How != ESelectInfo::Direct) OnPick(*I);
				})
				[
					SNew(STextBlock).Text_Lambda([this]() { return Label(Current()); })
				]
			];
		}

	private:
		void Refill()
		{
			Items.Reset();
			for (const FString& O : Options()) Items.Add(MakeShared<FString>(O));
			Combo->RefreshOptions();
		}
		TFunction<TArray<FString>()> Options;
		TFunction<FString()> Current;
		TFunction<FText(const FString&)> Label;
		TFunction<void(const FString&)> OnPick;
		TArray<TSharedPtr<FString>> Items;
		TSharedPtr<SComboBox<TSharedPtr<FString>>> Combo;
	};

	const FOneSimModel* ModelOf(const AOneSimProjector* P) { return P ? FOneSimCatalog::Get().Find(P->ModelId) : nullptr; }
	const FOneSimLens* LensOf(const AOneSimProjector* P) { const FOneSimModel* M = ModelOf(P); return M ? M->FindLens(P->LensId) : nullptr; }

	FText PicModeLabel(const FString& Id)
	{
		if (Id == TEXT("bright")) return T(TEXT("Brightest (rated)"), TEXT("가장 밝은 모드 (정격)"));
		if (Id == TEXT("standard")) return T(TEXT("Standard (white balanced)"), TEXT("표준 · 화이트 보정"));
		if (Id == TEXT("accurate")) return T(TEXT("Color accurate (Rec.709)"), TEXT("색 정확 (Rec.709)"));
		return FText::FromString(Id);
	}
}

void SOneSimPanel::Construct(const FArguments& Args)
{
	ChildSlot
	[
		SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().Padding(6) [ Toolbar() ]
		+ SVerticalBox::Slot().FillHeight(1.f)
		[
			SNew(SSplitter)
			+ SSplitter::Slot().Value(0.32f)
			[
				SNew(SBorder).BorderImage(FAppStyle::GetBrush("ToolPanel.GroupBorder")).Padding(4)
				[
					SAssignNew(List, SListView<TSharedPtr<FOneSimRow>>)
					.ListItemsSource(&Rows)
					.SelectionMode(ESelectionMode::Single)
					.OnGenerateRow(this, &SOneSimPanel::MakeRow)
					.OnSelectionChanged_Lambda([this](TSharedPtr<FOneSimRow> R, ESelectInfo::Type How)
					{
						if (How != ESelectInfo::Direct) SetSel(R.IsValid() ? R->P.Get() : nullptr, true);
					})
				]
			]
			+ SSplitter::Slot().Value(0.68f)
			[
				SNew(SScrollBox)
				+ SScrollBox::Slot().Padding(8) [ Details() ]
				+ SScrollBox::Slot().Padding(8, 16, 8, 8) [ Screens() ]
			]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(6) [ Footer() ]
	];
	if (FOneSimNdi* Api = FOneSimNdi::Get()) Api->FindSources(0);   // NDI 찾기를 미리 시작(첫 목록 열 때 멈춤 방지)
	RegisterActiveTimer(0.25f, FWidgetActiveTimerDelegate::CreateSP(this, &SOneSimPanel::Poll));
	SyncRows();
}

SOneSimPanel::~SOneSimPanel()
{
	DragTx.Reset();
}

EActiveTimerReturnType SOneSimPanel::Poll(double, float)
{
	SyncRows();
	// 뷰포트·아웃라이너에서 프로젝터를 고르면 창도 따라간다
	if (GEditor)
	{
		AOneSimProjector* Picked = nullptr;
		int32 Count = 0;
		for (FSelectionIterator It(GEditor->GetSelectedActorIterator()); It; ++It)
		{
			++Count;
			if (AOneSimProjector* A = Cast<AOneSimProjector>(*It)) Picked = A;
		}
		if (Picked && Count == 1 && Picked != P()) SetSel(Picked, false);
	}
	return EActiveTimerReturnType::Continue;
}

void SOneSimPanel::SyncRows()
{
	TArray<AOneSimProjector*> Now;
	if (UWorld* W = OneSimActions::EditorWorld())
		for (TActorIterator<AOneSimProjector> It(W); It; ++It) Now.Add(*It);
	bool bSame = Now.Num() == Rows.Num();
	for (int32 i = 0; bSame && i < Now.Num(); ++i) bSame = Rows[i]->P.Get() == Now[i];
	if (bSame) return;
	Rows.Reset();
	for (AOneSimProjector* A : Now) { TSharedPtr<FOneSimRow> R = MakeShared<FOneSimRow>(); R->P = A; Rows.Add(R); }
	if (!Sel.IsValid() && Now.Num()) Sel = Now[0];
	if (List.IsValid())
	{
		List->RequestListRefresh();
		for (const TSharedPtr<FOneSimRow>& R : Rows) if (R->P == Sel) List->SetSelection(R, ESelectInfo::Direct);
	}
}

void SOneSimPanel::SetSel(AOneSimProjector* NewSel, bool bSelectInEditor)
{
	DragTx.Reset();
	Sel = NewSel;
	if (NewSel)
	{
		if (const FOneSimModel* M = ModelOf(NewSel)) LastModel = M->Id;
		if (bSelectInEditor) OneSimActions::Select(NewSel);
	}
	if (List.IsValid())
		for (const TSharedPtr<FOneSimRow>& R : Rows) if (R->P == Sel) List->SetSelection(R, ESelectInfo::Direct);
}

TSharedRef<ITableRow> SOneSimPanel::MakeRow(TSharedPtr<FOneSimRow> Row, const TSharedRef<STableViewBase>& Owner)
{
	TWeakObjectPtr<AOneSimProjector> W = Row->P;
	return SNew(STableRow<TSharedPtr<FOneSimRow>>, Owner).Padding(FMargin(2, 3))
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 6, 0)
		[
			SNew(SCheckBox)
			.ToolTipText(T(TEXT("Projector on / off"), TEXT("프로젝터 켜기 / 끄기")))
			.IsChecked_Lambda([W]() { return W.IsValid() && W->bProjectorOn ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
			.OnCheckStateChanged_Lambda([W](ECheckBoxState St)
			{
				if (!W.IsValid()) return;
				FScopedTransaction Tx(LOCTEXT("Toggle", "Projector on/off"));
				W->Modify();
				W->bProjectorOn = St == ECheckBoxState::Checked;
				W->PostEditChange();
			})
		]
		+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock)
				.Text_Lambda([W]() { return W.IsValid() ? FText::FromString(W->GetActorLabel()) : FText::GetEmpty(); })
				.ColorAndOpacity_Lambda([W]() { return W.IsValid() ? FSlateColor(W->FrustumColor) : FSlateColor::UseForeground(); })
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Font(FAppStyle::GetFontStyle("SmallFont")).ColorAndOpacity(FSlateColor::UseSubduedForeground())
				.Text_Lambda([W]()
				{
					if (!W.IsValid()) return FText::GetEmpty();
					return FText::FromString(FString::Printf(TEXT("%s · %.0f lm"), W->ModelName.IsEmpty() ? *S(TEXT("Manual"), TEXT("직접 입력")) : *W->ModelName, W->Lumens));
				})
			]
		]
	];
}

void SOneSimPanel::Edit(TFunctionRef<void(AOneSimProjector&)> Fn)
{
	AOneSimProjector* A = P();
	if (!A) return;
	TUniquePtr<FScopedTransaction> Tx;
	if (!DragTx) Tx = MakeUnique<FScopedTransaction>(LOCTEXT("Edit", "Edit One Simulation projector"));
	A->Modify();
	Fn(*A);
	A->PostEditChange();
	if (const FOneSimModel* M = ModelOf(A)) LastModel = M->Id;
}

TSharedRef<SWidget> SOneSimPanel::Section(const FText& Title)
{
	return SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 10, 0, 2)
		[ SNew(STextBlock).Text(Title).Font(FAppStyle::GetFontStyle("NormalFontBold")) ]
		+ SVerticalBox::Slot().AutoHeight() [ SNew(SSeparator) ];
}

TSharedRef<SWidget> SOneSimPanel::Field(const FText& Label, TSharedRef<SWidget> Content)
{
	return SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 2, 8, 2)
		[ SNew(SBox).WidthOverride(130.f) [ SNew(STextBlock).Text(Label) ] ]
		+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center).Padding(0, 2) [ Content ];
}

TSharedRef<SWidget> SOneSimPanel::Number(TFunction<double(const AOneSimProjector&)> Get, TFunction<void(AOneSimProjector&, double)> Set,
	TFunction<TOptional<double>()> Min, TFunction<TOptional<double>()> Max, double Delta, int32 Decimals)
{
	return SNew(SSpinBox<double>)
		.Value_Lambda([this, Get]() { return P() ? Get(*P()) : 0.0; })
		.MinValue_Lambda([Min]() { return Min(); }).MaxValue_Lambda([Max]() { return Max(); })
		.MinSliderValue_Lambda([Min]() { return Min(); }).MaxSliderValue_Lambda([Max]() { return Max(); })
		.Delta(Delta)
		.MinFractionalDigits(Decimals).MaxFractionalDigits(Decimals)
		.OnBeginSliderMovement_Lambda([this]()
		{
			if (P()) { DragTx = MakeUnique<FScopedTransaction>(LOCTEXT("Drag", "Adjust One Simulation projector")); P()->Modify(); }
		})
		.OnEndSliderMovement_Lambda([this](double) { DragTx.Reset(); })
		.OnValueChanged_Lambda([this, Set](double V) { if (DragTx) Edit([&](AOneSimProjector& A) { Set(A, V); }); })
		.OnValueCommitted_Lambda([this, Set](double V, ETextCommit::Type) { if (!DragTx) Edit([&](AOneSimProjector& A) { Set(A, V); }); });
}

TSharedRef<SWidget> SOneSimPanel::Check(TFunction<bool(const AOneSimProjector&)> Get, TFunction<void(AOneSimProjector&, bool)> Set, const FText& Label)
{
	return SNew(SCheckBox)
		.IsChecked_Lambda([this, Get]() { return P() && Get(*P()) ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
		.OnCheckStateChanged_Lambda([this, Set](ECheckBoxState St) { Edit([&](AOneSimProjector& A) { Set(A, St == ECheckBoxState::Checked); }); })
		[ SNew(STextBlock).Text(Label) ];
}

TSharedRef<SWidget> SOneSimPanel::Toolbar()
{
	auto Button = [](const FText& Label, const FText& Tip, TFunction<void()> Do)
	{
		return SNew(SButton).Text(Label).ToolTipText(Tip).OnClicked_Lambda([Do]() { Do(); return FReply::Handled(); });
	};
	return SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(4, 4))
			+ SWrapBox::Slot()
			[
				Button(T(TEXT("+ Projector"), TEXT("+ 프로젝터")),
					T(TEXT("Add a projector at the current view, aimed where you are looking"), TEXT("지금 시점에 프로젝터를 놓습니다. 보는 방향으로 비춥니다")),
					[this]() { if (AOneSimProjector* A = OneSimActions::AddProjector(LastModel)) { SyncRows(); SetSel(A, false); } })
			]
			+ SWrapBox::Slot()
			[
				Button(T(TEXT("Duplicate"), TEXT("복제")), T(TEXT("Duplicate the selected projector"), TEXT("고른 프로젝터를 복제합니다")),
					[this]() { if (AOneSimProjector* A = OneSimActions::Duplicate(P())) { SyncRows(); SetSel(A, false); } })
			]
			+ SWrapBox::Slot()
			[
				Button(T(TEXT("Delete"), TEXT("삭제")), T(TEXT("Delete the selected projector"), TEXT("고른 프로젝터를 지웁니다")),
					[this]() { OneSimActions::Delete(P()); Sel.Reset(); SyncRows(); })
			]
			+ SWrapBox::Slot()
			[
				Button(T(TEXT("Fit exposure"), TEXT("노출 맞추기")),
					T(TEXT("Set a manual exposure so the brightest projected white reads as white"), TEXT("가장 밝은 투사면의 흰색이 화면 흰색이 되게 수동 노출을 맞춥니다")),
					[this]() { Message = OneSimActions::FitExposure(); })
			]
			+ SWrapBox::Slot()
			[
				Button(T(TEXT("Import web app file..."), TEXT("웹앱 파일 불러오기...")),
					T(TEXT("Import a .glb exported from the One Simulation web app (venue, projectors, lights)"), TEXT("One Simulation 웹앱에서 내보낸 .glb(극장·프로젝터·조명)를 불러옵니다")),
					[]() { OneSimImporter::ImportWithDialog(); })
			]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)
		[
			SNew(STextBlock).AutoWrapText(true).ColorAndOpacity(FSlateColor::UseSubduedForeground())
			.Visibility_Lambda([this]() { return Message.IsEmpty() ? EVisibility::Collapsed : EVisibility::Visible; })
			.Text_Lambda([this]() { return FText::FromString(Message); })
		];
}

TSharedRef<SWidget> SOneSimPanel::Details()
{
	const FOneSimCatalog& Cat = FOneSimCatalog::Get();
	auto Has = [this]() { return P() ? EVisibility::Visible : EVisibility::Collapsed; };
	auto Catalog = [this]() { return ModelOf(P()) ? EVisibility::Visible : EVisibility::Collapsed; };
	auto Manual = [this]() { return P() && !ModelOf(P()) ? EVisibility::Visible : EVisibility::Collapsed; };

	return SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(STextBlock).AutoWrapText(true)
			.Visibility_Lambda([this]() { return P() ? EVisibility::Collapsed : EVisibility::Visible; })
			.Text(T(TEXT("No projector selected. Press \"+ Projector\" to place one at the current view."),
				TEXT("고른 프로젝터가 없습니다. \"+ 프로젝터\"를 누르면 지금 시점에 놓입니다.")))
		]
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SVerticalBox).Visibility_Lambda(Has)

			// ── 이름 ──
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Font(FAppStyle::GetFontStyle("HeadingExtraSmall"))
				.Text_Lambda([this]() { return P() ? FText::FromString(P()->GetActorLabel()) : FText::GetEmpty(); })
			]

			// ── 기종 ──
			+ SVerticalBox::Slot().AutoHeight() [ Section(T(TEXT("Projector"), TEXT("프로젝터"))) ]
			+ SVerticalBox::Slot().AutoHeight()
			[
				Field(T(TEXT("Brand"), TEXT("브랜드")), SNew(SOneSimCombo)
					.Options([&Cat]() { TArray<FString> O = Cat.Brands; O.Add(FString()); return O; })
					.Current([this]() { const FOneSimModel* M = ModelOf(P()); return M ? M->Brand : FString(); })
					.Label([](const FString& B) { return B.IsEmpty() ? T(TEXT("Manual (enter frustum)"), TEXT("직접 입력 (화면 범위)")) : FText::FromString(B); })
					.OnPick([this, &Cat](const FString& B)
					{
						if (B.IsEmpty()) { Edit([](AOneSimProjector& A) { A.ModelId.Reset(); }); return; }
						for (const FOneSimModel& M : Cat.Models) if (M.Brand == B) { const FString Id = M.Id; Edit([&](AOneSimProjector& A) { A.SetModel(Id); }); return; }
					}))
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Model"), TEXT("모델")), SNew(SOneSimCombo)
						.Options([this, &Cat]()
						{
							TArray<FString> O;
							const FOneSimModel* Cur = ModelOf(P());
							for (const FOneSimModel& M : Cat.Models) if (!Cur || M.Brand == Cur->Brand) O.Add(M.Id);
							return O;
						})
						.Current([this]() { return P() ? P()->ModelId : FString(); })
						.Label([&Cat](const FString& Id)
						{
							const FOneSimModel* M = Cat.Find(Id);
							return M ? FText::FromString(FString::Printf(TEXT("%s  ·  %.0f lm  ·  %d×%d"), *M->Model, M->Lumens, M->Res.X, M->Res.Y)) : FText::FromString(Id);
						})
						.OnPick([this](const FString& Id) { Edit([&](AOneSimProjector& A) { A.SetModel(Id); }); }))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Lens"), TEXT("렌즈")), SNew(SOneSimCombo)
						.Options([this]() { TArray<FString> O; if (const FOneSimModel* M = ModelOf(P())) for (const FOneSimLens& L : M->Lenses) O.Add(L.Id); return O; })
						.Current([this]() { return P() ? P()->LensId : FString(); })
						.Label([this](const FString& Id)
						{
							const FOneSimModel* M = ModelOf(P());
							const FOneSimLens* L = M ? M->FindLens(Id) : nullptr;
							if (!L || L->Id != Id) return FText::FromString(Id);
							const FString Tr = L->TrMax > L->TrMin + 1e-3 ? FString::Printf(TEXT("%.2f–%.2f"), L->TrMin, L->TrMax) : FString::Printf(TEXT("%.2f"), L->TrMin);
							return FText::FromString(FString::Printf(TEXT("%s  ·  %s  ·  %s:1"), *L->DisplayName(), *L->DisplayType(), *Tr));
						})
						.OnPick([this](const FString& Id) { const FString Model = P() ? P()->ModelId : FString(); Edit([&](AOneSimProjector& A) { A.SetModel(Model, Id); }); }))
				]
			]

			// ── 렌즈 조절 ──
			+ SVerticalBox::Slot().AutoHeight() [ SNew(SBox).Visibility_Lambda(Catalog) [ Section(T(TEXT("Zoom & shift"), TEXT("줌 · 시프트"))) ] ]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Throw ratio"), TEXT("투사비")), Number(
						[](const AOneSimProjector& A) { return A.ThrowRatio; },
						[](AOneSimProjector& A, double V) { A.ThrowRatio = V; },
						[this]() { const FOneSimLens* L = LensOf(P()); return L ? TOptional<double>(L->TrMin) : TOptional<double>(); },
						[this]() { const FOneSimLens* L = LensOf(P()); return L ? TOptional<double>(L->TrMax) : TOptional<double>(); },
						0.01, 3))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Shift V (%)"), TEXT("수직 시프트 (%)")), Number(
						[](const AOneSimProjector& A) { return A.ShiftV; },
						[](AOneSimProjector& A, double V) { A.ShiftV = V; },
						[this]() { const FOneSimModel* M = ModelOf(P()); const FOneSimLens* L = LensOf(P()); return M && L ? TOptional<double>(FMath::Min(M->ShiftVFor(*L).X, M->ShiftVFor(*L).Y)) : TOptional<double>(); },
						[this]() { const FOneSimModel* M = ModelOf(P()); const FOneSimLens* L = LensOf(P()); return M && L ? TOptional<double>(FMath::Max(M->ShiftVFor(*L).X, M->ShiftVFor(*L).Y)) : TOptional<double>(); },
						0.5, 1))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Shift H (%)"), TEXT("수평 시프트 (%)")), Number(
						[](const AOneSimProjector& A) { return A.ShiftH; },
						[](AOneSimProjector& A, double V) { A.ShiftH = V; },
						[this]() { const FOneSimModel* M = ModelOf(P()); const FOneSimLens* L = LensOf(P()); return M && L ? TOptional<double>(FMath::Min(M->ShiftHFor(*L).X, M->ShiftHFor(*L).Y)) : TOptional<double>(); },
						[this]() { const FOneSimModel* M = ModelOf(P()); const FOneSimLens* L = LensOf(P()); return M && L ? TOptional<double>(FMath::Max(M->ShiftHFor(*L).X, M->ShiftHFor(*L).Y)) : TOptional<double>(); },
						0.5, 1))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(FText::GetEmpty(), Check([](const AOneSimProjector& A) { return A.bCeilingMount; }, [](AOneSimProjector& A, bool b) { A.bCeilingMount = b; },
						T(TEXT("Ceiling mount (inverted)"), TEXT("천장 설치 (뒤집어 달기)"))))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Visibility_Lambda(Catalog).ColorAndOpacity(FSlateColor::UseSubduedForeground()).AutoWrapText(true)
				.Text_Lambda([this]() { return LensRangeText(); })
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).AutoWrapText(true).ColorAndOpacity(FLinearColor(1.f, 0.81f, 0.44f))
				.Visibility_Lambda([this]() { return ShiftComboOver() ? EVisibility::Visible : EVisibility::Collapsed; })
				.Text_Lambda([]() { return T(TEXT("Large vertical and horizontal shift together. Real lenses often can't reach both maximums at once; check the maker's shift chart (ellipse estimate)."),
					TEXT("상하·좌우 시프트를 함께 크게 썼습니다. 실제 렌즈는 둘을 동시에 최대로 못 쓰는 경우가 많으니 제조사 시프트 도표로 확인하세요(타원 근사).")); })
			]

			// ── 직접 입력(목록에 없는 기종) ──
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Visibility_Lambda(Manual).AutoWrapText(true).ColorAndOpacity(FSlateColor::UseSubduedForeground())
				.Text(T(TEXT("Manual projector: edit Frustum, Resolution and Lumens in the Details panel, or pick a brand above."),
					TEXT("직접 입력 프로젝터: 디테일 패널에서 Frustum·Resolution·Lumens를 고치거나 위에서 브랜드를 고르세요.")))
			]

			// ── 밝기 ──
			+ SVerticalBox::Slot().AutoHeight() [ Section(T(TEXT("Brightness"), TEXT("밝기"))) ]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Output (%)"), TEXT("출력 (%)")), Number(
						[](const AOneSimProjector& A) { return A.BrightnessPercent; }, [](AOneSimProjector& A, double V) { A.BrightnessPercent = V; },
						[]() { return TOptional<double>(0.0); }, []() { return TOptional<double>(100.0); }, 1, 0))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Picture mode"), TEXT("화질 모드")), SNew(SOneSimCombo)
						.Options([&Cat]() { TArray<FString> O; for (const FOneSimPicMode& M : Cat.PicModes) O.Add(M.Id); return O; })
						.Current([this]() { return P() ? P()->PicMode : FString(); })
						.Label([](const FString& Id) { return PicModeLabel(Id); })
						.OnPick([this](const FString& Id) { Edit([&](AOneSimProjector& A) { A.PicMode = Id; }); }))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SBox).Visibility_Lambda(Catalog)
				[
					Field(T(TEXT("Light hours"), TEXT("광원 사용 시간")), Number(
						[](const AOneSimProjector& A) { return A.LightHours; }, [](AOneSimProjector& A, double V) { A.LightHours = V; },
						[]() { return TOptional<double>(0.0); }, []() { return TOptional<double>(40000.0); }, 100, 0))
				]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				Field(T(TEXT("Edge brightness"), TEXT("주변부 밝기")), Number(
					[](const AOneSimProjector& A) { return A.EdgeBrightness * 100.0; }, [](AOneSimProjector& A, double V) { A.EdgeBrightness = (float)(V / 100.0); },
					[]() { return TOptional<double>(0.0); }, []() { return TOptional<double>(100.0); }, 1, 0))
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				Field(T(TEXT("Color"), TEXT("색")), SNew(SOneSimCombo)
					.Options([]() { return TArray<FString>{ TEXT("rgb"), TEXT("mono") }; })
					.Current([this]() { return P() && P()->ColorMode == EOneSimColorMode::Mono ? FString(TEXT("mono")) : FString(TEXT("rgb")); })
					.Label([](const FString& Id)
					{
						return Id == TEXT("mono") ? T(TEXT("Mono, 1 light (fast brightness check)"), TEXT("흑백 1등 (가벼움, 밝기 확인용)"))
							: T(TEXT("Color, 3 lights"), TEXT("컬러 3등"));
					})
					.OnPick([this](const FString& Id) { Edit([&](AOneSimProjector& A) { A.ColorMode = Id == TEXT("mono") ? EOneSimColorMode::Mono : EOneSimColorMode::RGB3; }); }))
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().Padding(0, 2, 12, 2)
				[ Check([](const AOneSimProjector& A) { return A.bProjectorOn; }, [](AOneSimProjector& A, bool b) { A.bProjectorOn = b; }, T(TEXT("On"), TEXT("켜기"))) ]
				+ SHorizontalBox::Slot().AutoWidth().Padding(0, 2, 12, 2)
				[ Check([](const AOneSimProjector& A) { return A.bCastShadows; }, [](AOneSimProjector& A, bool b) { A.bCastShadows = b; }, T(TEXT("Shadows"), TEXT("그림자"))) ]
				+ SHorizontalBox::Slot().AutoWidth().Padding(0, 2, 12, 2)
				[ Check([](const AOneSimProjector& A) { return A.bShowFrustum; }, [](AOneSimProjector& A, bool b) { A.bShowFrustum = b; }, T(TEXT("Frustum lines"), TEXT("범위 선"))) ]
				+ SHorizontalBox::Slot().AutoWidth().Padding(0, 2, 12, 2)
				[ Check([](const AOneSimProjector& A) { return A.bShowBody; }, [](AOneSimProjector& A, bool b) { A.bShowBody = b; }, T(TEXT("Body"), TEXT("본체"))) ]
			]

			// ── 입력 ──
			+ SVerticalBox::Slot().AutoHeight() [ Section(T(TEXT("Input"), TEXT("입력"))) ]
			+ SVerticalBox::Slot().AutoHeight()
			[
				Field(T(TEXT("Source"), TEXT("소스")), SNew(SOneSimCombo)
					.Options([this]() { return NdiOptions(); })
					.Current([this]() { return P() ? P()->NdiSource : FString(); })
					.Label([this](const FString& N)
					{
						if (!N.IsEmpty()) return FText::FromString(TEXT("NDI · ") + N);
						return P() && P()->InputTexture ? T(TEXT("Texture (Details panel)"), TEXT("텍스처 (디테일 패널)")) : T(TEXT("Test pattern"), TEXT("테스트 패턴"));
					})
					.OnPick([this](const FString& N) { Edit([&](AOneSimProjector& A) { A.NdiSource = N; }); }))
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).ColorAndOpacity(FSlateColor::UseSubduedForeground()).AutoWrapText(true)
				.Text_Lambda([this]() { return P() ? FText::FromString(P()->InputStatus) : FText::GetEmpty(); })
			]

			+ SVerticalBox::Slot().AutoHeight()
			[
				Field(T(TEXT("Region"), TEXT("영상 영역")), SNew(SOneSimCombo)
					.Options([]()
					{
						TArray<FString> O = { TEXT("1/1") };
						for (int32 N = 2; N <= 6; ++N) for (int32 K = 1; K <= N; ++K) O.Add(FString::Printf(TEXT("%d/%d"), K, N));
						O.Add(TEXT("custom"));
						return O;
					})
					.Current([this]()
					{
						if (!P()) return FString();
						const FVector4 R = P()->InputRegion;
						if (FMath::IsNearlyEqual(R.Y, 0.0) && FMath::IsNearlyEqual(R.W, 1.0))
							for (int32 N = 1; N <= 6; ++N) for (int32 K = 1; K <= N; ++K)
								if (FMath::IsNearlyEqual(R.Z, 1.0 / N, 1e-4) && FMath::IsNearlyEqual(R.X, (K - 1.0) / N, 1e-4)) return FString::Printf(TEXT("%d/%d"), K, N);
						return FString(TEXT("custom"));
					})
					.Label([](const FString& Id)
					{
						if (Id == TEXT("1/1")) return T(TEXT("Whole image"), TEXT("영상 전체"));
						if (Id == TEXT("custom")) return T(TEXT("Custom (fields below)"), TEXT("직접 입력 (아래 칸)"));
						int32 K = 0, N = 0;
						FString A, B; Id.Split(TEXT("/"), &A, &B); K = FCString::Atoi(*A); N = FCString::Atoi(*B);
						return FText::FromString(OneSimLocale::IsKorean() ? FString::Printf(TEXT("가로 %d등분 중 %d번째 (왼쪽부터)"), N, K)
							: FString::Printf(TEXT("Split across %d, part %d (from left)"), N, K));
					})
					.OnPick([this](const FString& Id)
					{
						if (Id == TEXT("custom")) return;
						FString A, B; Id.Split(TEXT("/"), &A, &B);
						const double K = FCString::Atoi(*A), N = FMath::Max(1, FCString::Atoi(*B));
						Edit([&](AOneSimProjector& Pr) { Pr.InputRegion = FVector4((K - 1) / N, 0, 1 / N, 1); });
					}))
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				Field(T(TEXT("X · Y · W · H (%)"), TEXT("X · Y · 폭 · 높이 (%)")),
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
					[ Number([](const AOneSimProjector& A) { return A.InputRegion.X * 100.0; }, [](AOneSimProjector& A, double V) { A.InputRegion.X = V / 100.0; },
						[]() { return TOptional<double>(0.0); }, []() { return TOptional<double>(100.0); }, 0.5, 1) ]
					+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
					[ Number([](const AOneSimProjector& A) { return A.InputRegion.Y * 100.0; }, [](AOneSimProjector& A, double V) { A.InputRegion.Y = V / 100.0; },
						[]() { return TOptional<double>(0.0); }, []() { return TOptional<double>(100.0); }, 0.5, 1) ]
					+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
					[ Number([](const AOneSimProjector& A) { return A.InputRegion.Z * 100.0; }, [](AOneSimProjector& A, double V) { A.InputRegion.Z = V / 100.0; },
						[]() { return TOptional<double>(0.1); }, []() { return TOptional<double>(100.0); }, 0.5, 1) ]
					+ SHorizontalBox::Slot().FillWidth(1.f)
					[ Number([](const AOneSimProjector& A) { return A.InputRegion.W * 100.0; }, [](AOneSimProjector& A, double V) { A.InputRegion.W = V / 100.0; },
						[]() { return TOptional<double>(0.1); }, []() { return TOptional<double>(100.0); }, 0.5, 1) ])
			]

			// ── 위치 ──
			+ SVerticalBox::Slot().AutoHeight() [ Section(T(TEXT("Position (m) & aim (deg)"), TEXT("위치 (m) · 방향 (도)"))) ]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
				[ Number([](const AOneSimProjector& A) { return A.GetActorLocation().X / 100.0; }, [](AOneSimProjector& A, double V) { FVector L = A.GetActorLocation(); L.X = V * 100.0; A.SetActorLocation(L); },
					[]() { return TOptional<double>(); }, []() { return TOptional<double>(); }, 0.05, 2) ]
				+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
				[ Number([](const AOneSimProjector& A) { return A.GetActorLocation().Y / 100.0; }, [](AOneSimProjector& A, double V) { FVector L = A.GetActorLocation(); L.Y = V * 100.0; A.SetActorLocation(L); },
					[]() { return TOptional<double>(); }, []() { return TOptional<double>(); }, 0.05, 2) ]
				+ SHorizontalBox::Slot().FillWidth(1.f)
				[ Number([](const AOneSimProjector& A) { return A.GetActorLocation().Z / 100.0; }, [](AOneSimProjector& A, double V) { FVector L = A.GetActorLocation(); L.Z = V * 100.0; A.SetActorLocation(L); },
					[]() { return TOptional<double>(); }, []() { return TOptional<double>(); }, 0.05, 2) ]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
				[ Number([](const AOneSimProjector& A) { return A.GetActorRotation().Yaw; }, [](AOneSimProjector& A, double V) { FRotator R = A.GetActorRotation(); R.Yaw = V; A.SetActorRotation(R); },
					[]() { return TOptional<double>(-180.0); }, []() { return TOptional<double>(180.0); }, 0.5, 1) ]
				+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
				[ Number([](const AOneSimProjector& A) { return A.GetActorRotation().Pitch; }, [](AOneSimProjector& A, double V) { FRotator R = A.GetActorRotation(); R.Pitch = V; A.SetActorRotation(R); },
					[]() { return TOptional<double>(-90.0); }, []() { return TOptional<double>(90.0); }, 0.5, 1) ]
				+ SHorizontalBox::Slot().FillWidth(1.f)
				[ Number([](const AOneSimProjector& A) { return A.GetActorRotation().Roll; }, [](AOneSimProjector& A, double V) { FRotator R = A.GetActorRotation(); R.Roll = V; A.SetActorRotation(R); },
					[]() { return TOptional<double>(-180.0); }, []() { return TOptional<double>(180.0); }, 0.5, 1) ]
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Font(FAppStyle::GetFontStyle("SmallFont")).ColorAndOpacity(FSlateColor::UseSubduedForeground())
				.Text(T(TEXT("X · Y · Z      /      Pan · Tilt · Roll"), TEXT("X · Y · Z      /      팬 · 틸트 · 롤")))
			]

			// ── 계산 결과 ──
			+ SVerticalBox::Slot().AutoHeight() [ Section(T(TEXT("On the surface"), TEXT("투사면"))) ]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).AutoWrapText(true).Text_Lambda([this]() { return ReadoutText(); })
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 6, 0, 0)
			[
				SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(4, 4))
				+ SWrapBox::Slot()
				[
					SNew(SButton).Text(T(TEXT("Measure lux"), TEXT("lux 재기")))
					.ToolTipText(T(TEXT("Cast rays across this image and sum every projector that is on (full-white image). Meshes need collision."),
						TEXT("이 화면 전체에 레이를 쏴서 켜진 프로젝터를 모두 더합니다(흰 화면 기준). 메시에 충돌이 있어야 잽니다.")))
					.OnClicked_Lambda([this]() { MeasureLux(false); return FReply::Handled(); })
				]
				+ SWrapBox::Slot()
				[
					SNew(SButton).Text(T(TEXT("Lux map (all)"), TEXT("lux 지도 (전체)")))
					.ToolTipText(T(TEXT("Paint colored points on every projector's image: blue low → red high. Stays until you clear it."),
						TEXT("모든 프로젝터 화면에 색 점을 찍습니다: 파랑 낮음 → 빨강 높음. 지우기 전까지 남습니다.")))
					.OnClicked_Lambda([this]() { MeasureLux(true); return FReply::Handled(); })
				]
				+ SWrapBox::Slot()
				[
					SNew(SButton).Text(T(TEXT("Clear map"), TEXT("지도 지우기")))
					.IsEnabled_Lambda([this]() { return bLuxMap; })
					.OnClicked_Lambda([this]() { ClearLuxMap(); return FReply::Handled(); })
				]
			]
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)
			[
				SNew(STextBlock).AutoWrapText(true).Text_Lambda([this]() { return LuxText(); })
			]
		];
}

void SOneSimPanel::MeasureLux(bool bAllProjectors)
{
	AOneSimProjector* A = P();
	UWorld* World = A ? A->GetWorld() : OneSimActions::EditorWorld();
	if (!World) return;
	FlushPersistentDebugLines(World);
	bLuxMap = false;
	if (!bAllProjectors)
	{
		if (!A) return;
		LuxStats = A->MeasureLux(15, false);
		LuxOf = A;
		bLuxValid = true;
		return;
	}
	// 전체 지도: 먼저 모든 화면을 재서 공통 색 눈금(최대값)을 정한 뒤 같은 눈금으로 찍는다
	TArray<AOneSimProjector*> All;
	for (TActorIterator<AOneSimProjector> It(World); It; ++It) if (It->bProjectorOn) All.Add(*It);
	double Top = 0;
	for (AOneSimProjector* X : All) Top = FMath::Max(Top, X->MeasureLux(15, false).Max);
	for (AOneSimProjector* X : All)
	{
		const FOneSimLuxStats St = X->MeasureLux(31, true, Top, 0.f);
		if (X == A) { LuxStats = St; LuxOf = A; bLuxValid = true; }
	}
	if (!A && All.Num()) { LuxStats = All[0]->MeasureLux(15, false); LuxOf = All[0]; bLuxValid = true; }
	LuxStats.ScaleMax = Top;
	bLuxMap = All.Num() > 0;
}

void SOneSimPanel::ClearLuxMap()
{
	if (UWorld* World = OneSimActions::EditorWorld()) FlushPersistentDebugLines(World);
	bLuxMap = false;
}

FText SOneSimPanel::LuxText() const
{
	if (!bLuxValid || !LuxOf.IsValid()) return T(TEXT("Lux is measured only when you press the button (it does not follow edits)."),
		TEXT("lux는 버튼을 누를 때만 잽니다(이후 바꾼 내용은 따라가지 않습니다)."));
	const FOneSimLuxStats& St = LuxStats;
	if (!St.Hits) return T(TEXT("No ray hit a surface (meshes need collision)."), TEXT("면에 닿은 레이가 없습니다(메시에 충돌이 있어야 합니다)."));
	FString Out = FString::Printf(TEXT("%s: %s\n%s %.0f · %s %.0f · %s %.0f lx (%s %.0f%%)\n%s %.0f lx · %s %d/%d"),
		*S(TEXT("Measured"), TEXT("잰 프로젝터")), *LuxOf->GetActorLabel(),
		*S(TEXT("Min"), TEXT("최소")), St.Min, *S(TEXT("Avg"), TEXT("평균")), St.Avg, *S(TEXT("Max"), TEXT("최대")), St.Max,
		*S(TEXT("uniformity min/avg"), TEXT("균일도 최소/평균")), St.Avg > 0 ? St.Min / St.Avg * 100.0 : 0.0,
		*S(TEXT("This projector alone, avg"), TEXT("이 프로젝터만 평균")), St.OwnAvg,
		*S(TEXT("rays on a surface"), TEXT("면에 닿은 레이")), St.Hits, St.Samples);
	if (bLuxMap) Out += FString::Printf(TEXT("\n%s 0 → %.0f lx"), *S(TEXT("Map colors: blue → green → yellow → red ="), TEXT("지도 색: 파랑 → 초록 → 노랑 → 빨강 =")), St.ScaleMax);
	Out += TEXT("\n") + S(TEXT("Full-white image, includes overlap from other projectors that are on. Real content is darker."),
		TEXT("흰 화면 기준이며 켜진 다른 프로젝터의 겹침을 포함합니다. 실제 영상은 더 어둡습니다."));
	return FText::FromString(Out);
}

TSharedRef<SWidget> SOneSimPanel::Screens()
{
	return SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight() [ Section(T(TEXT("Screens & scrims"), TEXT("스크린 · 샤막"))) ]
		+ SVerticalBox::Slot().AutoHeight()
		[
			Field(T(TEXT("Type"), TEXT("종류")), SNew(SOneSimCombo)
				.Options([]() { TArray<FString> O; for (int32 i = 0; i < OneSimMaterials::ScreenPresets().Num(); ++i) O.Add(FString::FromInt(i)); return O; })
				.Current([this]() { return FString::FromInt(ScreenPreset); })
				.Label([](const FString& I)
				{
					const int32 Idx = FCString::Atoi(*I);
					if (!OneSimMaterials::ScreenPresets().IsValidIndex(Idx)) return FText::GetEmpty();
					const OneSimMaterials::FScreenPreset& Pr = OneSimMaterials::ScreenPresets()[Idx];
					return FText::FromString(FString::Printf(TEXT("%s  ·  %s %.0f%%"), OneSimLocale::IsKorean() ? Pr.NameKo : Pr.NameEn,
						*S(TEXT("light through"), TEXT("투과")), Pr.Pass * 100.f));
				})
				.OnPick([this](const FString& I) { ScreenPreset = FCString::Atoi(*I); }))
		]
		+ SVerticalBox::Slot().AutoHeight()
		[
			Field(T(TEXT("Size W × H (m)"), TEXT("크기 가로 × 세로 (m)")),
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.f).Padding(0, 0, 4, 0)
				[ SNew(SSpinBox<double>).MinValue(0.1).MaxValue(100.0).Delta(0.1).Value_Lambda([this]() { return ScreenW; }).OnValueChanged_Lambda([this](double V) { ScreenW = V; }) ]
				+ SHorizontalBox::Slot().FillWidth(1.f)
				[ SNew(SSpinBox<double>).MinValue(0.1).MaxValue(100.0).Delta(0.1).Value_Lambda([this]() { return ScreenH; }).OnValueChanged_Lambda([this](double V) { ScreenH = V; }) ])
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 4, 0)
			[
				SNew(SButton).Text(T(TEXT("+ Screen"), TEXT("+ 스크린")))
				.ToolTipText(T(TEXT("Add a flat screen 5 m in front of the view"), TEXT("시점 앞 5 m에 평면 스크린을 놓습니다")))
				.OnClicked_Lambda([this]() { OneSimActions::AddScreen(ScreenPreset, ScreenW, ScreenH); return FReply::Handled(); })
			]
			+ SHorizontalBox::Slot().AutoWidth()
			[
				SNew(SButton).Text(T(TEXT("Apply to selected meshes"), TEXT("고른 메시에 입히기")))
				.ToolTipText(T(TEXT("Use this screen material on every slot of the selected static meshes"), TEXT("고른 스태틱 메시의 모든 재질 칸에 이 스크린 재질을 씁니다")))
				.OnClicked_Lambda([this]()
				{
					const int32 N = OneSimActions::ApplyScreenToSelection(ScreenPreset);
					Message = FString::Printf(TEXT("%s %d"), *S(TEXT("Screen material applied to meshes:"), TEXT("스크린 재질을 입힌 메시:")), N);
					return FReply::Handled();
				})
			]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)
		[
			SNew(STextBlock).AutoWrapText(true).ColorAndOpacity(FSlateColor::UseSubduedForeground())
			.Text(T(TEXT("Scrims let light through in a fine dot pattern, so the image lands on the scrim and on the stage behind it. Edit color and \"Pass\" in the material instance (Content/OneSimulation/Materials/Screens)."),
				TEXT("샤막·홀로넷은 촘촘한 점 무늬로 빛을 통과시켜 면에도 맺히고 뒤 무대에도 떨어집니다. 색과 투과율(Pass)은 재질 인스턴스(Content/OneSimulation/Materials/Screens)에서 고칩니다.")))
		];
}

TSharedRef<SWidget> SOneSimPanel::Footer()
{
	// NDI 상표 표기와 ndi.video 링크(NDI SDK 사용 조건)
	return SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center)
		[
			SNew(STextBlock).Font(FAppStyle::GetFontStyle("SmallFont")).ColorAndOpacity(FSlateColor::UseSubduedForeground())
			.Text(FText::FromString(TEXT("NDI\u00AE is a registered trademark of Vizrt NDI AB.")))
		]
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
		[
			SNew(SHyperlink).Text(FText::FromString(TEXT("ndi.video")))
			.OnNavigate_Lambda([]() { FPlatformProcess::LaunchURL(TEXT("https://ndi.video"), nullptr, nullptr); })
		];
}

bool SOneSimPanel::ShiftComboOver() const
{
	// 웹앱 shiftCombo와 같은 판단: (v/V)²+(h/H)² > 1 이면 경고만(막지 않음).
	const AOneSimProjector* A = P();
	const FOneSimModel* M = ModelOf(P());
	const FOneSimLens* L = LensOf(P());
	if (!A || !M || !L || A->ShiftV == 0.0 || A->ShiftH == 0.0) return false;
	const FVector2D SV = M->ShiftVFor(*L), SH = M->ShiftHFor(*L);
	const double Va = A->ShiftV >= 0 ? SV.Y : -SV.X, Ha = A->ShiftH >= 0 ? SH.Y : -SH.X;
	if (Va <= 0 || Ha <= 0) return false;
	return FMath::Square(A->ShiftV / Va) + FMath::Square(A->ShiftH / Ha) > 1.0;
}

FText SOneSimPanel::LensRangeText() const
{
	const FOneSimModel* M = ModelOf(P());
	const FOneSimLens* L = LensOf(P());
	if (!M || !L) return FText::GetEmpty();
	const FVector2D SV = M->ShiftVFor(*L), SH = M->ShiftHFor(*L);
	return FText::FromString(FString::Printf(TEXT("%s %.2f–%.2f:1 · %s %+.0f~%+.0f%% · %s %+.0f~%+.0f%% · %s %.0f lm · %d×%d"),
		*S(TEXT("Zoom"), TEXT("줌")), L->TrMin, L->TrMax, *S(TEXT("V"), TEXT("수직")), SV.X, SV.Y, *S(TEXT("H"), TEXT("수평")), SH.X, SH.Y,
		*S(TEXT("rated"), TEXT("정격")), M->Lumens, M->Res.X, M->Res.Y));
}

FText SOneSimPanel::ReadoutText() const
{
	AOneSimProjector* A = P();
	if (!A) return FText::GetEmpty();
	double Lux, Dist; FVector2D Size;
	FString Out = FString::Printf(TEXT("%s %.0f lm"), *S(TEXT("Light output"), TEXT("실제 광출력")), A->Lumens);
	if (A->CenterReadout(Lux, Dist, Size))
	{
		Out += FString::Printf(TEXT("\n%s %.2f m · %s %.2f × %.2f m\n%s %.0f lx · %s %.0f nit"),
			*S(TEXT("Distance"), TEXT("거리")), Dist, *S(TEXT("Image"), TEXT("화면")), Size.X, Size.Y,
			*S(TEXT("Center"), TEXT("가운데")), Lux, *S(TEXT("on white (80%)"), TEXT("흰 면(80%)")), Lux * 0.8 / PI);
	}
	else
	{
		Out += TEXT("\n") + S(TEXT("The image center does not hit a surface (meshes need collision)."), TEXT("화면 가운데가 닿는 면이 없습니다(메시에 충돌이 있어야 잽니다)."));
	}
	return FText::FromString(Out);
}

TArray<FString> SOneSimPanel::NdiOptions()
{
	TArray<FString> Out;
	Out.Add(FString());   // 테스트 패턴(또는 텍스처)
	if (FOneSimNdi* Api = FOneSimNdi::Get())
	{
		const double Now = FPlatformTime::Seconds();
		if (Now - NdiCacheTime > 2.0) { NdiCache = Api->FindSources(1000); NdiCacheTime = Now; }
		for (const FString& N : NdiCache) Out.AddUnique(N);
	}
	else
	{
		Message = FOneSimNdi::Error();
	}
	if (P() && !P()->NdiSource.IsEmpty()) Out.AddUnique(P()->NdiSource);
	return Out;
}

#undef LOCTEXT_NAMESPACE
