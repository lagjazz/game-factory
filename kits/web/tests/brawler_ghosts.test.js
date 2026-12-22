// An afterimage stays where the body stood, wherever on the map that is (brawler/ghosts.js).
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { makeGhosts } from "../brawler/ghosts.js";

/** A body of one bone and one vertex, in a group that can be moved. */
function body() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 0], 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1], 3));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  const bone = new THREE.Bone();
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  const group = new THREE.Group();
  group.add(mesh);
  return { group, mesh };
}
const seen = (m) => new THREE.Vector3(0, 1, 0).applyMatrix4(m.bindMatrix).applyMatrix4(new THREE.Matrix4().fromArray(m.skeleton.boneMatrices, 0))
  .applyMatrix4(m.bindMatrixInverse).applyMatrix4(m.matrixWorld);

describe("an afterimage", () => {
  it("is left where the body stood, far from the map's middle, and stays there as the body goes on", () => {
    const scene = new THREE.Scene();
    const { group } = body();
    scene.add(group);
    group.position.set(60, 1.8, -3);
    const ghosts = makeGhosts(scene);
    ghosts.leave(group, [1, 1, 1], 0.3);
    group.position.x = 64;
    scene.updateMatrixWorld(true); // what the renderer does every frame
    const ghost = scene.children.find((o) => o.isSkinnedMesh && o.visible);
    expect(seen(ghost).toArray().map((v) => +v.toFixed(3))).toEqual([60, 2.8, -3]);
  });
});
