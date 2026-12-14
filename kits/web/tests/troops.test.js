import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { makeTroop } from "../shooter/troops.js";

// a tiny soldier: hips, spine, chest, an arm and a hand holding the gun; "aim" holds the arm up level, the back
// run lets it hang (as Mixamo's rifle_run_back does: the rifle carried in one hand)
function kit() {
  const bone = (name, y = 0.2) => Object.assign(new THREE.Bone(), { name }).translateY(y);
  const [hips, spine, chest, arm, hand] = ["mixamorigHips", "mixamorigSpine", "mixamorigSpine1", "mixamorigRightArm", "mixamorigRightHand"].map((n) => bone(n));
  hips.add(spine);
  spine.add(chest);
  chest.add(arm);
  arm.add(hand);
  hand.add(Object.assign(new THREE.Object3D(), { name: "weapon" }));
  const scene = new THREE.Group();
  scene.add(hips);
  const up = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const down = new THREE.Quaternion();
  const hold = (name, q) => new THREE.AnimationClip(name, 1, [new THREE.QuaternionKeyframeTrack("mixamorigRightArm.quaternion", [0, 1], [...q.toArray(), ...q.toArray()])]);
  return { scene, animations: [hold("aim", up), hold("run_back", down), hold("walk_back", down), hold("run", up)], up };
}
const unit = (vx) => ({ x: 0, y: 0, vx, vy: 0, alive: true, aimYaw: 0, moving: vx !== 0, roll: 0, reload: 0, throwCool: 0, firedAt: -9, side: "us", alert: true, aware: 1, flinch: 0, hurtAt: -9, guns: [], gun: 0 });
const sim = { time: 0, stance: () => "stand", laser: () => ({ to: [10, 0, 1.4] }) };

describe("a soldier backing off", () => {
  it("keeps the gun up: the back run moves the legs, the chest and arms hold the aim", () => {
    const k = kit();
    const u = unit(-3.5);
    const troop = makeTroop(new THREE.Scene(), k, {}, u);
    for (let i = 0; i < 20; i++) troop.draw(sim, 1 / 60, () => 0);
    const arm = troop.g.getObjectByName("mixamorigRightArm");
    expect(arm.quaternion.angleTo(k.up)).toBeLessThan(0.01);
  });
  it("lets the arm hang on the back run when it has no aim clip to hold", () => {
    const k = kit();
    k.animations = k.animations.filter((c) => c.name !== "aim");
    const troop = makeTroop(new THREE.Scene(), k, {}, unit(-3.5));
    for (let i = 0; i < 20; i++) troop.draw(sim, 1 / 60, () => 0);
    expect(troop.g.getObjectByName("mixamorigRightArm").quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(0.01);
  });
});
