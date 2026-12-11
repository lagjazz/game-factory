#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimNotifies/AnimNotifyState.h"
#include "GFAnimNotifyState_WeaponTrace.generated.h"

/** Place over the frames of an attack montage in which the blade should cut. */
UCLASS(meta = (DisplayName = "GF Weapon Trace"))
class GAMEFACTORYCOMBAT_API UGFAnimNotifyState_WeaponTrace : public UAnimNotifyState
{
	GENERATED_BODY()

public:
	UPROPERTY(EditAnywhere, Category = "Melee", meta = (ClampMin = 0))
	float DamageScale = 1.f;

	virtual void NotifyBegin(USkeletalMeshComponent* Mesh, UAnimSequenceBase* Anim, float Duration, const FAnimNotifyEventReference& Ref) override;
	virtual void NotifyEnd(USkeletalMeshComponent* Mesh, UAnimSequenceBase* Anim, const FAnimNotifyEventReference& Ref) override;
	virtual FString GetNotifyName_Implementation() const override { return TEXT("GF Weapon Trace"); }
};
