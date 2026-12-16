import { act, createRoot, extend } from "@react-three/fiber";
import * as THREE from "three";
import { Mesh, MeshBasicMaterial, Scene, Sprite, Vector3 } from "three";
import { expect, it } from "vitest";
import { OperationsScenery } from "../../src/OperationsScenery.js";
import type { TrackPlacement } from "../../src/track-model.js";

it("places a station opposite live signals and faces each approaching train", async () => {
  const piece: TrackPlacement = {
    id: "test",
    kind: "straight-long",
    x: 20,
    y: 100,
    z: 0,
    rotation: 90,
    station: "Oak Hill",
    signal: true,
  };
  extend({
    Mesh,
    MeshBasicMaterial,
    Sprite,
    Group: THREE.Group,
    SpriteMaterial: THREE.SpriteMaterial,
    MeshStandardMaterial: THREE.MeshStandardMaterial,
    CylinderGeometry: THREE.CylinderGeometry,
    SphereGeometry: THREE.SphereGeometry,
  });
  const scene = new Scene();
  const root = createRoot(document.createElement("canvas"));
  await root.configure({ scene, frameloop: "never" });
  let forward: "red" | "green" = "red";
  try {
    let state!: ReturnType<typeof root.render>;
    await act(async () => {
      state = root.render(
        <OperationsScenery
          pieces={[piece]}
          aspect={(_, d) => (d === 1 ? forward : "amber")}
        />,
      );
    });
    function lights(time: number) {
      state.getState().advance(time);
      const lit: string[] = [];
      scene.traverse((node) => {
        if (node instanceof Sprite)
          expect(node.getWorldPosition(new Vector3()).x).toBeGreaterThan(20);
        if (!(
          node instanceof Mesh && node.material instanceof MeshBasicMaterial
        ))
          return;
        const colour = node.material.color.getHexString();
        if (colour === "372f29") return;
        const pos = node.getWorldPosition(new Vector3());
        expect(pos.x).toBeLessThan(20);
        lit.push((pos.z < 100 ? "forward " : "reverse ") + colour);
      });
      return lit.sort();
    }
    expect(lights(1)).toEqual(["forward ff3022", "reverse ffb300"]);
    expect(scene.getObjectByProperty("isSprite", true)).toBeDefined();
    forward = "green";
    expect(lights(2)).toEqual(["forward 22ec85", "reverse ffb300"]);
  } finally {
    await act(async () => root.unmount());
  }
});
