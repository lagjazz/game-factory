#include "GFMontageTools.h"

#include "Animation/AnimMontage.h"

#if WITH_EDITOR
#include "Editor.h"
#include "Settings/LevelEditorPlaySettings.h"
#endif

bool UGFMontageTools::SetMontageSections(UAnimMontage* Montage, const TArray<FName>& Names, const TArray<float>& Starts)
{
	if (!Montage || Names.Num() == 0 || Names.Num() != Starts.Num() || Starts[0] != 0.f)
	{
		return false;
	}
	for (int32 i = 1; i < Starts.Num(); ++i)
	{
		if (Starts[i] <= Starts[i - 1] || Starts[i] >= Montage->GetPlayLength())
		{
			return false;
		}
	}
	Montage->Modify();
	Montage->CompositeSections.Reset();
	for (int32 i = 0; i < Names.Num(); ++i)
	{
		Montage->AddAnimCompositeSection(Names[i], Starts[i]);
	}
	for (FCompositeSection& Section : Montage->CompositeSections)
	{
		Section.NextSectionName = NAME_None;
	}
	Montage->MarkPackageDirty();
	return true;
}

bool UGFMontageTools::PlayInNewWindow()
{
#if WITH_EDITOR
	if (GEditor)
	{
		FRequestPlaySessionParams Params;
		Params.EditorPlaySettings = DuplicateObject(GetDefault<ULevelEditorPlaySettings>(), GetTransientPackage());
		Params.EditorPlaySettings->NewWindowWidth = 1280;
		Params.EditorPlaySettings->NewWindowHeight = 720;
		GEditor->RequestPlaySession(Params);
		return true;
	}
#endif
	return false;
}
