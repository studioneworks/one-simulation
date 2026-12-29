// Copyright (c) 2026 studioneworks. All rights reserved.
// One Simulation window: projector list on the left, controls on the right (웹앱처럼 조작하는 창)
#pragma once

#include "CoreMinimal.h"
#include "OneSimProjector.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/Views/SListView.h"

class AOneSimProjector;
class FScopedTransaction;
class ITableRow;
class STableViewBase;

struct FOneSimRow
{
	TWeakObjectPtr<AOneSimProjector> P;
};

class SOneSimPanel : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SOneSimPanel) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& Args);
	virtual ~SOneSimPanel() override;

	static const FName TabName;

private:
	TArray<TSharedPtr<FOneSimRow>> Rows;
	TSharedPtr<SListView<TSharedPtr<FOneSimRow>>> List;
	TWeakObjectPtr<AOneSimProjector> Sel;
	TUniquePtr<FScopedTransaction> DragTx;
	FString LastModel = TEXT("epson-eb-l730u");
	int32 ScreenPreset = 0;
	double ScreenW = 6, ScreenH = 3.5;
	FString Message;
	TArray<FString> NdiCache;
	double NdiCacheTime = -100;
	// lux 측정(버튼을 눌렀을 때만, 레이 Grid² × 프로젝터 수)
	TWeakObjectPtr<AOneSimProjector> LuxOf;
	FOneSimLuxStats LuxStats;
	bool bLuxValid = false;
	bool bLuxMap = false;
	void MeasureLux(bool bAllProjectors);
	void ClearLuxMap();
	FText LuxText() const;

	AOneSimProjector* P() const { return Sel.Get(); }
	EActiveTimerReturnType Poll(double Time, float Dt);
	void SyncRows();
	void SetSel(AOneSimProjector* NewSel, bool bSelectInEditor);
	TSharedRef<ITableRow> MakeRow(TSharedPtr<FOneSimRow> Row, const TSharedRef<STableViewBase>& Owner);

	/** 고른 프로젝터를 바꾼다(되돌리기 가능). 슬라이더를 끄는 중이면 한 덩어리로 */
	void Edit(TFunctionRef<void(AOneSimProjector&)> Fn);

	TSharedRef<SWidget> Toolbar();
	TSharedRef<SWidget> Details();
	TSharedRef<SWidget> Screens();
	TSharedRef<SWidget> Footer();
	TSharedRef<SWidget> Field(const FText& Label, TSharedRef<SWidget> Content);
	TSharedRef<SWidget> Section(const FText& Title);
	TSharedRef<SWidget> Number(TFunction<double(const AOneSimProjector&)> Get, TFunction<void(AOneSimProjector&, double)> Set,
		TFunction<TOptional<double>()> Min, TFunction<TOptional<double>()> Max, double Delta, int32 Decimals);
	TSharedRef<SWidget> Check(TFunction<bool(const AOneSimProjector&)> Get, TFunction<void(AOneSimProjector&, bool)> Set, const FText& Label);

	FText ReadoutText() const;
	FText LensRangeText() const;
	bool ShiftComboOver() const;
	TArray<FString> NdiOptions();
};
