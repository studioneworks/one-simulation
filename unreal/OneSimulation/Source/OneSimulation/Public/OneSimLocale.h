// Copyright (c) 2026 studioneworks. All rights reserved.
// Bilingual UI text: Korean when the editor language is Korean, English otherwise.
// (에디터 언어가 한국어면 한국어, 아니면 영어)
#pragma once

#include "CoreMinimal.h"
#include "Internationalization/Internationalization.h"
#include "Internationalization/Culture.h"

namespace OneSimLocale
{
	inline bool IsKorean()
	{
		const FCultureRef C = FInternationalization::Get().GetCurrentLanguage();
		return C->GetTwoLetterISOLanguageName() == TEXT("ko");
	}
	inline FString S(const TCHAR* En, const TCHAR* Ko) { return IsKorean() ? FString(Ko) : FString(En); }
	inline FText T(const TCHAR* En, const TCHAR* Ko) { return FText::FromString(S(En, Ko)); }
}
