#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "GFMontageTools.generated.h"

class UAnimMontage;

/** Editor operations that Python cannot reach. */
UCLASS()
class GAMEFACTORYCOMBAT_API UGFMontageTools : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/**
	 * Replaces every section. Starts must be ascending and begin at 0.
	 * Sections do not flow into one another: without a new input the montage ends with its section.
	 */
	UFUNCTION(BlueprintCallable, Category = "GameFactory|Editor")
	static bool SetMontageSections(UAnimMontage* Montage, const TArray<FName>& Names, const TArray<float>& Starts);

	/**
	 * Starts Play In Editor in its own window. Playing inside the level viewport can crash the editor on
	 * exit (assert GameViewport.IsUnique, SLevelViewport.cpp). Returns false outside the editor.
	 */
	UFUNCTION(BlueprintCallable, Category = "GameFactory|Editor")
	static bool PlayInNewWindow();
};
