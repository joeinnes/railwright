import { act, createRoot, extend } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LineSegments,
  Scene,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
} from "three";
import { expect, it, vi } from "vitest";
import { Atmosphere } from "../../src/Atmosphere.js";
import { startAmbience } from "../../src/ambience.js";
import { placeTrain, type TrackPlacement } from "../../src/track-model.js";

it("follows the classic chimney, changes weather and respects motion preferences", async () => {
  extend({
    BufferAttribute,
    BufferGeometry,
    Group,
    LineSegments,
    ShaderMaterial,
    Sprite,
    SpriteMaterial,
  });
  const piece: TrackPlacement = {
    id: "rail",
    kind: "straight-long",
    rotation: 90,
    x: 10,
    y: 15,
    z: 0,
  };
  const train = { current: placeTrain(piece) };
  const scene = new Scene();
  const root = createRoot(document.createElement("canvas"));
  await root.configure({
    scene,
    frameloop: "never",
    size: { width: 400, height: 300, left: 0, top: 0 },
  });
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  Object.defineProperty(query, "matches", { value: false, configurable: true });
  const media = vi.spyOn(window, "matchMedia").mockReturnValue(query);
  let state!: ReturnType<typeof root.render>;
  async function render(weather: "clear" | "rain" | "mist", ride = false) {
    await act(async () => {
      state = root.render(
        <Atmosphere
          pieces={[piece]}
          train={train}
          weather={weather}
          ride={ride}
        />,
      );
    });
  }
  try {
    await render("rain");
    const frame = (time: number) => state.getState().advance(time);
    frame(0);
    const steam = scene.getObjectByName("Chimney steam")!;
    expect(steam.children[0].position.toArray()).toEqual([10, 32, 26]);
    const mist = scene.getObjectByName("Drifting clouds")!.children[0];
    const rain = scene.getObjectByName("Rain") as LineSegments<
      BufferGeometry,
      ShaderMaterial
    >;
    const start = mist.position.x;
    frame(0.1);
    expect(mist.position.x).toBeGreaterThan(start);
    expect(rain.material.uniforms.time.value).toBeGreaterThan(0);
    expect(steam.children[0].position.y).toBeGreaterThan(32);
    train.current.style = "tram";
    frame(0.2);
    expect(steam.children.some((s) => s.visible)).toBe(false);
    Object.defineProperty(query, "matches", { value: true });
    await act(async () => {
      query.dispatchEvent(new Event("change"));
    });
    const frozen = rain.material.uniforms.time.value;
    const still = mist.position.x;
    frame(1);
    expect(scene.getObjectByName("Chimney steam")).toBeUndefined();
    expect(rain.material.uniforms.time.value).toBe(frozen);
    expect(mist.position.x).toBe(still);
    await render("mist", true);
    expect(scene.getObjectByName("Rain")).toBeUndefined();
    expect(scene.getObjectByName("Drifting clouds")).toBeDefined();
    await render("clear", true);
    expect(scene.children).toHaveLength(0);
  } finally {
    media.mockRestore();
    await act(async () => root.unmount());
  }
});

it("loops bounded outdoor sound, with stronger rain, and releases it on mute", async () => {
  const ctx = new AudioContext();
  const create = vi.spyOn(ctx, "createBufferSource");
  try {
    const levels = [];
    for (const weather of ["mist", "clear", "rain"] as const) {
      const stop = startAmbience(ctx, weather);
      const source = create.mock.results.at(-1)!.value as AudioBufferSourceNode;
      const halt = vi.spyOn(source, "stop");
      expect(source.loop).toBe(true);
      const samples = source.buffer!.getChannelData(0);
      expect(samples[0]).toBeCloseTo(0);
      expect(samples.at(-1)).toBeCloseTo(0);
      const power = samples.reduce((sum, x) => sum + x * x, 0) / samples.length;
      expect(power).toBeGreaterThan(0);
      levels.push(power);
      stop();
      stop();
      expect(halt).toHaveBeenCalledTimes(1);
      expect(ctx.state).not.toBe("closed");
    }
    expect(levels[2]).toBeGreaterThan(levels[1]);
  } finally {
    create.mockRestore();
    await ctx.close();
  }
});
