#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GFMeleeComponent.generated.h"

class UAnimMontage;
class UGFWeaponData;
class UStaticMeshComponent;

UENUM(BlueprintType)
enum class EGFHitDirection : uint8
{
	Front,
	Back,
	Left,
	Right
};

USTRUCT(BlueprintType)
struct FGFMeleeHit
{
	GENERATED_BODY()

	UPROPERTY(BlueprintReadOnly, Category = "Melee")
	TObjectPtr<AActor> Target;

	UPROPERTY(BlueprintReadOnly, Category = "Melee")
	FVector Location = FVector::ZeroVector;

	/** Direction the blade was travelling. Drive knockback, blood and camera from this. */
	UPROPERTY(BlueprintReadOnly, Category = "Melee")
	FVector BladeVelocityDir = FVector::ForwardVector;

	/** Side of the victim that was struck; picks the hit-react montage. */
	UPROPERTY(BlueprintReadOnly, Category = "Melee")
	EGFHitDirection Side = EGFHitDirection::Front;
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FGFMeleeHitSignature, const FGFMeleeHit&, Hit);

/**
 * Holds the weapon and resolves real blade contact.
 * A hit exists only where the swept blade touched a collision body: there is no range/angle fallback.
 */
UCLASS(ClassGroup = (GameFactory), meta = (BlueprintSpawnableComponent))
class GAMEFACTORYCOMBAT_API UGFMeleeComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGFMeleeComponent();

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Melee")
	TObjectPtr<UGFWeaponData> Weapon;

	/** Played when this character is struck. Also interrupts whatever it was doing. */
	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Melee")
	TObjectPtr<UAnimMontage> HitReact;

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Melee", meta = (ClampMin = 0.1, ClampMax = 5))
	float HitReactRate = 1.8f;

	/** Fires once per target per swing. */
	UPROPERTY(BlueprintAssignable, Category = "Melee")
	FGFMeleeHitSignature OnMeleeHit;

	UFUNCTION(BlueprintCallable, Category = "Melee")
	void Equip(UGFWeaponData* InWeapon);

	/** Opens the damage window. Normally driven by the GF Weapon Trace notify state. */
	UFUNCTION(BlueprintCallable, Category = "Melee")
	void BeginSwing(float DamageScale = 1.f);

	UFUNCTION(BlueprintCallable, Category = "Melee")
	void EndSwing();

	/** World-space off-hand target for left-hand IK. Returns false for one-handed or missing weapons. */
	UFUNCTION(BlueprintPure, Category = "Melee")
	bool GetOffHandTarget(FTransform& OutTransform) const;

	UFUNCTION(BlueprintPure, Category = "Melee")
	static EGFHitDirection ClassifySide(const FTransform& Victim, const FVector& FromLocation);

	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void TickComponent(float DeltaTime, ELevelTick Tick, FActorComponentTickFunction* Fn) override;

private:
	UPROPERTY(Transient)
	TObjectPtr<UStaticMeshComponent> WeaponMesh;

	TSet<TWeakObjectPtr<AActor>> HitThisSwing;
	FTransform PrevBlade;
	float SwingDamageScale = 1.f;
	bool bSwinging = false;
	bool bDilated = false;
	double HitstopEndsAt = 0.0;

	void SweepBlade(const FTransform& From, const FTransform& To);
	void ResolveHit(const FHitResult& Hit, const FVector& BladeDir);
	void ApplyHitstop(float Seconds);
};
