#pragma once

#include "CoreMinimal.h"
#include "Engine/DataAsset.h"
#include "GFWeaponData.generated.h"

class UAnimMontage;
class UCameraShakeBase;
class UNiagaraSystem;
class USoundBase;
class UStaticMesh;

/** Everything that makes one weapon look, hit and sound right. One asset per weapon; no per-weapon code. */
UCLASS(BlueprintType)
class GAMEFACTORYCOMBAT_API UGFWeaponData : public UDataAsset
{
	GENERATED_BODY()

public:
	/** Mesh origin must sit at the main-hand grip, blade along +Z. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Grip")
	TObjectPtr<UStaticMesh> Mesh;

	/** Socket or bone on the character. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Grip")
	FName AttachSocket = TEXT("HandGrip_R");

	/** Fine adjustment applied on top of AttachSocket. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Grip")
	FTransform GripOffset;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Grip")
	bool bTwoHanded = false;

	/** Off-hand grip in weapon space; consumed by the left-hand IK node. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Grip", meta = (EditCondition = "bTwoHanded"))
	FTransform OffHandGrip;

	/** Blade segment in weapon space, guard to tip. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Blade", meta = (Units = "cm"))
	FVector BladeBase = FVector(0, 0, 10);

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Blade", meta = (Units = "cm"))
	FVector BladeTip = FVector(0, 0, 95);

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Blade", meta = (ClampMin = 1, ClampMax = 30, Units = "cm"))
	float BladeRadius = 4.f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit", meta = (ClampMin = 0))
	float Damage = 1.f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit", meta = (Units = "cm/s"))
	float Knockback = 250.f;

	/** Real-time seconds both fighters freeze. Light 0.05, heavy 0.10, finisher 0.14. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Hit", meta = (ClampMin = 0, ClampMax = 0.25, Units = "s"))
	float Hitstop = 0.06f;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feedback")
	TObjectPtr<UNiagaraSystem> ImpactVFX;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feedback")
	TArray<TObjectPtr<USoundBase>> ImpactSounds;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feedback")
	TArray<TObjectPtr<USoundBase>> SwingSounds;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Feedback")
	TSubclassOf<UCameraShakeBase> ImpactShake;
};
