#include "GFMeleeComponent.h"

#include "GFWeaponData.h"
#include "Animation/AnimMontage.h"
#include "Camera/CameraShakeBase.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/DamageEvents.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "NiagaraFunctionLibrary.h"

namespace
{
	/** Longest blade-tip travel between two sweeps. Smaller than a forearm, so a fast swing cannot tunnel. */
	constexpr float MaxTipStepCm = 8.f;
	constexpr int32 MaxSubsteps = 24;
	/** CustomTimeDilation must stay above zero or animation notifies stall. */
	constexpr float HitstopDilation = 0.02f;
	constexpr float HopSpeed = 120.f;
	const FName PlayerTag(TEXT("Player"));

	/** A different take every time: the same sample twice in a row is what makes combat sound cheap. */
	USoundBase* PickSound(const TArray<TObjectPtr<USoundBase>>& Sounds)
	{
		return Sounds.IsEmpty() ? nullptr : Sounds[FMath::RandRange(0, Sounds.Num() - 1)].Get();
	}

	float RandomPitch()
	{
		return FMath::FRandRange(0.94f, 1.06f);
	}
}

UGFMeleeComponent::UGFMeleeComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	// After animation, so the blade is sampled where it was actually drawn.
	PrimaryComponentTick.TickGroup = TG_PostPhysics;
}

void UGFMeleeComponent::BeginPlay()
{
	Super::BeginPlay();
	if (Weapon)
	{
		Equip(Weapon);
	}
}

void UGFMeleeComponent::EndPlay(const EEndPlayReason::Type Reason)
{
	if (bDilated && GetOwner())
	{
		GetOwner()->CustomTimeDilation = 1.f;
	}
	Super::EndPlay(Reason);
}

void UGFMeleeComponent::Equip(UGFWeaponData* InWeapon)
{
	EndSwing();
	Weapon = InWeapon;
	if (WeaponMesh)
	{
		WeaponMesh->DestroyComponent();
		WeaponMesh = nullptr;
	}
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	if (!Weapon || !Weapon->Mesh || !Character)
	{
		return;
	}
	if (!Character->GetMesh()->DoesSocketExist(Weapon->AttachSocket))
	{
		// Attaching to a missing socket silently drops the weapon at the feet, so refuse loudly.
		UE_LOG(LogTemp, Error, TEXT("GFMelee: %s has no socket '%s'"), *Character->GetName(), *Weapon->AttachSocket.ToString());
		return;
	}
	WeaponMesh = NewObject<UStaticMeshComponent>(GetOwner(), TEXT("GFWeaponMesh"));
	WeaponMesh->SetStaticMesh(Weapon->Mesh);
	WeaponMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	WeaponMesh->SetupAttachment(Character->GetMesh(), Weapon->AttachSocket);
	WeaponMesh->SetRelativeTransform(Weapon->GripOffset);
	WeaponMesh->RegisterComponent();
	// Sample the blade only once the mesh pose for this frame is final.
	AddTickPrerequisiteComponent(Character->GetMesh());
}

void UGFMeleeComponent::BeginSwing(float DamageScale)
{
	if (!WeaponMesh)
	{
		return;
	}
	HitThisSwing.Reset();
	PrevBlade = WeaponMesh->GetComponentTransform();
	SwingDamageScale = DamageScale;
	bSwinging = true;
	if (USoundBase* Sound = PickSound(Weapon->SwingSounds))
	{
		UGameplayStatics::SpawnSoundAttached(Sound, WeaponMesh, NAME_None, FVector::ZeroVector, EAttachLocation::KeepRelativeOffset, false, 1.f, RandomPitch());
	}
}

void UGFMeleeComponent::EndSwing()
{
	bSwinging = false;
}

bool UGFMeleeComponent::GetOffHandTarget(FTransform& OutTransform) const
{
	if (!WeaponMesh || !Weapon || !Weapon->bTwoHanded)
	{
		return false;
	}
	OutTransform = Weapon->OffHandGrip * WeaponMesh->GetComponentTransform();
	return true;
}

EGFHitDirection UGFMeleeComponent::ClassifySide(const FTransform& Victim, const FVector& FromLocation)
{
	const FVector Local = Victim.InverseTransformPositionNoScale(FromLocation);
	if (FMath::Abs(Local.X) >= FMath::Abs(Local.Y))
	{
		return Local.X >= 0.f ? EGFHitDirection::Front : EGFHitDirection::Back;
	}
	return Local.Y >= 0.f ? EGFHitDirection::Right : EGFHitDirection::Left;
}

void UGFMeleeComponent::TickComponent(float DeltaTime, ELevelTick Tick, FActorComponentTickFunction* Fn)
{
	Super::TickComponent(DeltaTime, Tick, Fn);

	// Real time: the owner's own clock is nearly stopped while in hitstop.
	if (bDilated && GetWorld()->GetRealTimeSeconds() >= HitstopEndsAt)
	{
		GetOwner()->CustomTimeDilation = 1.f;
		bDilated = false;
	}

	if (bSwinging && WeaponMesh)
	{
		const FTransform Now = WeaponMesh->GetComponentTransform();
		SweepBlade(PrevBlade, Now);
		PrevBlade = Now;
	}
}

void UGFMeleeComponent::SweepBlade(const FTransform& From, const FTransform& To)
{
	const FVector TipFrom = From.TransformPosition(Weapon->BladeTip);
	const FVector TipTo = To.TransformPosition(Weapon->BladeTip);
	const int32 Steps = FMath::Clamp(FMath::CeilToInt(FVector::Dist(TipFrom, TipTo) / MaxTipStepCm), 1, MaxSubsteps);

	const FVector Mid = (Weapon->BladeBase + Weapon->BladeTip) * 0.5f;
	const float HalfHeight = FVector::Dist(Weapon->BladeBase, Weapon->BladeTip) * 0.5f;
	const FQuat BladeAxis = FQuat::FindBetweenVectors(FVector::UpVector, Weapon->BladeTip - Weapon->BladeBase);
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Weapon->BladeRadius, FMath::Max(HalfHeight, Weapon->BladeRadius));

	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
	Objects.AddObjectTypesToQuery(ECC_WorldDynamic);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GFBladeSweep), false, GetOwner());

	const FVector BladeDir = (TipTo - TipFrom).GetSafeNormal(UE_SMALL_NUMBER, GetOwner()->GetActorForwardVector());
	for (int32 i = 0; i < Steps; ++i)
	{
		FTransform A, B;
		A.Blend(From, To, static_cast<float>(i) / Steps);
		B.Blend(From, To, static_cast<float>(i + 1) / Steps);
		TArray<FHitResult> Hits;
		GetWorld()->SweepMultiByObjectType(Hits, A.TransformPosition(Mid), B.TransformPosition(Mid), B.GetRotation() * BladeAxis, Objects, Shape, Params);
		for (const FHitResult& Hit : Hits)
		{
			ResolveHit(Hit, BladeDir);
		}
	}
}

void UGFMeleeComponent::ResolveHit(const FHitResult& Hit, const FVector& BladeDir)
{
	AActor* Target = Hit.GetActor();
	if (!Target || !Target->CanBeDamaged() || HitThisSwing.Contains(Target))
	{
		return;
	}
	// Enemies share a weapon and crowd the player: without this they cut each other down.
	if (Cast<ACharacter>(Target) && GetOwner()->ActorHasTag(PlayerTag) == Target->ActorHasTag(PlayerTag))
	{
		return;
	}
	// Triggers and volumes are not bodies: they must not cause hitstop or sparks.
	if (!Hit.GetComponent() || Hit.GetComponent()->GetCollisionResponseToChannel(ECC_Pawn) != ECR_Block)
	{
		return;
	}
	HitThisSwing.Add(Target);

	// An initial overlap reports no impact point; the closest point on the body is the honest substitute.
	FVector Point = Hit.ImpactPoint;
	if (Hit.bStartPenetrating && Hit.GetComponent())
	{
		FVector Closest;
		const FVector BladeMid = WeaponMesh->GetComponentTransform().TransformPosition((Weapon->BladeBase + Weapon->BladeTip) * 0.5f);
		Point = Hit.GetComponent()->GetClosestPointOnCollision(BladeMid, Closest) > 0.f ? Closest : BladeMid;
	}

	FGFMeleeHit Out;
	Out.Target = Target;
	Out.Location = Point;
	Out.BladeVelocityDir = BladeDir;
	Out.Side = ClassifySide(Target->GetActorTransform(), GetOwner()->GetActorLocation());

	UGameplayStatics::ApplyPointDamage(Target, Weapon->Damage * SwingDamageScale, BladeDir, Hit, GetOwner()->GetInstigatorController(), GetOwner(), nullptr);

	if (ACharacter* Victim = Cast<ACharacter>(Target))
	{
		const FVector Away = (Target->GetActorLocation() - GetOwner()->GetActorLocation()).GetSafeNormal2D();
		// The small hop matters: the template only ends its partial ragdoll when the victim lands.
		Victim->LaunchCharacter(Away * Weapon->Knockback + FVector::UpVector * HopSpeed, true, true);
		UGFMeleeComponent* VictimMelee = Victim->FindComponentByClass<UGFMeleeComponent>();
		if (VictimMelee && VictimMelee->HitReact && !Victim->GetMesh()->IsSimulatingPhysics())
		{
			Victim->StopAnimMontage();
			Victim->PlayAnimMontage(VictimMelee->HitReact, VictimMelee->HitReactRate);
		}
	}
	if (Weapon->ImpactVFX)
	{
		UNiagaraFunctionLibrary::SpawnSystemAtLocation(this, Weapon->ImpactVFX, Point, BladeDir.Rotation());
	}
	if (USoundBase* Sound = PickSound(Weapon->ImpactSounds))
	{
		UGameplayStatics::PlaySoundAtLocation(this, Sound, Point, 1.f, RandomPitch());
	}
	if (const APawn* Pawn = Cast<APawn>(GetOwner()))
	{
		APlayerController* PC = Cast<APlayerController>(Pawn->GetController());
		if (PC && Weapon->ImpactShake)
		{
			PC->ClientStartCameraShake(Weapon->ImpactShake);
		}
	}

	ApplyHitstop(Weapon->Hitstop);
	if (UGFMeleeComponent* Other = Target->FindComponentByClass<UGFMeleeComponent>())
	{
		Other->ApplyHitstop(Weapon->Hitstop);
	}
	UE_LOG(LogTemp, Display, TEXT("GF_MELEE_HIT attacker=%s target=%s at=%s"), *GetOwner()->GetName(), *Target->GetName(), *Point.ToCompactString());
	OnMeleeHit.Broadcast(Out);
}

void UGFMeleeComponent::ApplyHitstop(float Seconds)
{
	if (Seconds <= 0.f)
	{
		return;
	}
	GetOwner()->CustomTimeDilation = HitstopDilation;
	bDilated = true;
	HitstopEndsAt = FMath::Max(HitstopEndsAt, GetWorld()->GetRealTimeSeconds() + Seconds);
}
