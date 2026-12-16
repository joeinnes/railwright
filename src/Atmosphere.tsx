import { useFrame } from "@react-three/fiber";
import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react";
import {
  CanvasTexture,
  type Group,
  type ShaderMaterial,
  type Sprite,
} from "three";
import {
  getTrainPose,
  PLAN_CAMERA_OFFSET,
  type TrackPlacement,
  type TrainPlacement,
} from "./track-model.js";

type Props = {
  train: RefObject<TrainPlacement | undefined>;
  pieces: TrackPlacement[];
  weather: "clear" | "rain" | "mist";
  ride: boolean;
};

const preference = () => window.matchMedia("(prefers-reduced-motion: reduce)");
function listen(change: () => void) {
  const query = preference();
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

// Soft billows shared by every puff in a layer.
function useBillow() {
  const map = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    for (const [x, y, r] of [
      [48, 68, 43],
      [77, 73, 41],
      [64, 46, 40],
    ]) {
      const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
      fill.addColorStop(0, "white");
      fill.addColorStop(0.45, "rgba(255,255,255,0.8)");
      fill.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 128, 128);
    }
    return new CanvasTexture(canvas);
  }, []);
  useEffect(() => () => map.dispose(), [map]);
  return map;
}

function Steam({ train, pieces }: Pick<Props, "train" | "pieces">) {
  const map = useBillow();
  const group = useRef<Group>(null);
  const pool = useMemo(
    () => Array.from({ length: 8 }, () => ({ age: Infinity })),
    [],
  );
  const next = useRef(0);
  const owner = useRef<string | undefined>(undefined);
  useFrame((_, dt) => {
    const current = train.current;
    const engine =
      current && !current.derailed && (current.style ?? "classic") === "classic"
        ? current
        : undefined;
    const sprites = group.current!.children as Sprite[];
    if (owner.current !== engine?.id) {
      owner.current = engine?.id;
      pool.forEach((puff) => (puff.age = Infinity));
      next.current = 0;
    }
    if (engine && (next.current -= dt) <= 0) {
      const pose = getTrainPose(engine, pieces);
      const i = pool.findIndex((puff) => puff.age >= 1.5);
      if (pose && i >= 0) {
        const angle = (pose.heading * Math.PI) / 180;
        // The turned chimney is 11 units ahead and 28 above the wheels.
        sprites[i].position.set(
          pose.x + 11 * Math.cos(angle),
          pose.z + 32,
          pose.y + 11 * Math.sin(angle),
        );
        pool[i].age = 0;
      }
      next.current = 0.24;
    }
    pool.forEach((puff, i) => {
      const sprite = sprites[i];
      sprite.visible = puff.age < 1.5;
      if (!sprite.visible) return;
      const t = puff.age / 1.5;
      sprite.scale.setScalar(9 + 23 * t);
      sprite.material.opacity = 0.78 * (1 - t) ** 2;
      sprite.position.y += dt * (29 - 12 * t);
      sprite.position.x += dt * (5 + 4 * t);
      sprite.position.z += dt * Math.sin(i * 4);
      puff.age += dt;
    });
  });
  return (
    <group ref={group} name="Chimney steam">
      {pool.map((_, i) => (
        <sprite key={i} visible={false}>
          <spriteMaterial map={map} depthWrite={false} color="#fff8e9" />
        </sprite>
      ))}
    </group>
  );
}

// World-space wisps wrap beyond the camera, fading at the edge of each tile.
function Clouds({
  ride,
  raining,
  still,
}: {
  ride: boolean;
  raining: boolean;
  still: boolean;
}) {
  const map = useBillow();
  const group = useRef<Group>(null);
  const elapsed = useRef(0);
  useFrame(({ camera }, delta) => {
    if (!still) elapsed.current += delta;
    const x = camera.position.x - (ride ? 0 : PLAN_CAMERA_OFFSET.x);
    const z = camera.position.z - (ride ? 0 : PLAN_CAMERA_OFFSET.z);
    const radius = ride ? 850 : 1450;
    const wrap = (n: number) => n - 2 * radius * Math.round(n / (2 * radius));
    group.current!.children.forEach((child, i) => {
      const sprite = child as Sprite;
      const dx = wrap(i * 1109 + elapsed.current * (9 + (i % 5)) - x);
      const dz = wrap(i * 677 - z);
      const h = (raining ? 130 : 34) + ((i * 37) % 110);
      sprite.position.set(x + dx, h, z + dz);
      const fade = Math.max(
        0,
        Math.min(1, (1 - Math.max(Math.abs(dx), Math.abs(dz)) / radius) * 5),
      );
      const near = ride ? Math.min(1, Math.hypot(dx, dz) / 200) : 1;
      sprite.material.opacity = near * fade * (raining ? 0.13 : 0.27);
    });
  });
  return (
    <group ref={group} name="Drifting clouds">
      {Array.from({ length: 24 }, (_, i) => (
        <sprite key={i} scale={[620 + (i % 4) * 110, ride ? 165 : 285, 1]}>
          <spriteMaterial
            map={map}
            color={raining ? "#71859b" : "#e0eeee"}
            depthWrite={false}
          />
        </sprite>
      ))}
    </group>
  );
}

// One batch of near-camera streaks. Move them in clip space so zooming
// and switching cameras never change the apparent scale of a raindrop.
function Rain({ still }: { still: boolean }) {
  const positions = useMemo(() => {
    const data = new Float32Array(480 * 6);
    for (let i = 0; i < data.length; i += 6) {
      const x = Math.random(),
        y = Math.random();
      data.set([x, y, 0, x, y, 1], i);
    }
    return data;
  }, []);
  const material = useRef<ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({ time: { value: 0 }, ratio: { value: 1 } }),
    [],
  );
  useFrame(({ size }, dt) => {
    const live = material.current!.uniforms;
    if (!still) live.time.value += dt;
    live.ratio.value = size.height / Math.max(1, size.width);
  });
  return (
    <lineSegments name="Rain" frustumCulled={false} renderOrder={20}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        depthTest={false}
        uniforms={uniforms}
        vertexShader={`
        uniform float time, ratio;
        varying float alpha;
        void main() {
          float speed = 0.55 + fract(position.x * 71.) * 0.65;
          vec2 drop = fract(position.xy + vec2(-0.12 * ratio, -1.) * time * speed);
          vec2 tail = vec2(0.12 * ratio, 1.) * position.z * speed * 0.037;
          gl_Position = vec4(drop * 2.08 - 1.04 + tail, 0., 1.);
          alpha = 0.33 * speed * (1. - position.z);
        }`}
        fragmentShader={`
        varying float alpha;
        void main() { gl_FragColor = vec4(0.80, 0.91, 1., alpha); }
      `}
      />
    </lineSegments>
  );
}

export function Atmosphere({ train, pieces, weather, ride }: Props) {
  const still = useSyncExternalStore(listen, () => preference().matches);
  return (
    <>
      {!ride && !still && <Steam train={train} pieces={pieces} />}
      {weather !== "clear" && (
        <Clouds ride={ride} raining={weather === "rain"} still={still} />
      )}
      {weather === "rain" && <Rain still={still} />}
    </>
  );
}
