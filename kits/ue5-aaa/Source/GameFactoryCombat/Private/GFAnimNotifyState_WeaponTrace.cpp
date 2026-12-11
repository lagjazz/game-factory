#include "GFAnimNotifyState_WeaponTrace.h"

#include "Components/SkeletalMeshComponent.h"
#include "GFMeleeComponent.h"

namespace
{
	UGFMeleeComponent* FindMelee(const USkeletalMeshComponent* Mesh)
	{
		return Mesh && Mesh->GetOwner() ? Mesh->GetOwner()->FindComponentByClass<UGFMeleeComponent>() : nullptr;
	}
}

void UGFAnimNotifyState_WeaponTrace::NotifyBegin(USkeletalMeshComponent* Mesh, UAnimSequenceBase* Anim, float Duration, const FAnimNotifyEventReference& Ref)
{
	Super::NotifyBegin(Mesh, Anim, Duration, Ref);
	if (UGFMeleeComponent* Melee = FindMelee(Mesh))
	{
		Melee->BeginSwing(DamageScale);
	}
}

void UGFAnimNotifyState_WeaponTrace::NotifyEnd(USkeletalMeshComponent* Mesh, UAnimSequenceBase* Anim, const FAnimNotifyEventReference& Ref)
{
	Super::NotifyEnd(Mesh, Anim, Ref);
	if (UGFMeleeComponent* Melee = FindMelee(Mesh))
	{
		Melee->EndSwing();
	}
}
