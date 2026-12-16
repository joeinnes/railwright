import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, SRGBColorSpace, type SpotLight } from "three";
import {
  getTrainPose,
  placeTrain,
  speedLimit,
  type TrackPlacement,
} from "./track-model.js";
import type { Driver } from "./driver.js";

function face(n: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#b83220";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = "#fff3d4";
  ctx.beginPath();
  ctx.arc(64, 64, 51, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = "#241e15";
  ctx.font = "bold 85px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(String(n), 64, 94);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function DriverScenery({
  pieces,
  driver,
}: {
  pieces: TrackPlacement[];
  driver: Driver;
}) {
  const lamp = useRef<SpotLight>(null);
  const faces = useMemo(() => [face(2), face(4)], []);
  useEffect(() => () => faces.forEach((t) => t.dispose()), [faces]);
  useFrame(({ camera }) => {
    const light = lamp.current;
    if (!light) return;
    light.visible = driver.light;
    if (!driver.light) return;
    light.position.copy(camera.position);
    camera
      .getWorldDirection(light.target.position)
      .multiplyScalar(180)
      .add(camera.position);
    light.target.updateMatrixWorld();
  });
  const signs = useMemo(() => {
    const seen = new Set<string>();
    return pieces.flatMap((piece) => {
      const limit = speedLimit(piece.kind);
      if (limit === 5) return [];
      return ([1, -1] as const).map((direction) => {
        const pose = getTrainPose(
          {
            ...placeTrain(piece),
            direction,
            progress: direction === 1 ? 0 : 1,
          },
          [piece],
        )!;
        const key = [pose.x, pose.y, pose.z, limit].map(Math.round).join("/");
        if (seen.has(key)) return null;
        seen.add(key);
        const middle = getTrainPose(
          { ...placeTrain(piece), direction, progress: 0.5 },
          [piece],
        )!;
        const side =
          Math.sin(((middle.heading - pose.heading) * Math.PI) / 180) > 0
            ? -1
            : 1;
        const a = (pose.heading * Math.PI) / 180;
        return (
          <group
            key={piece.id + ":" + direction}
            position={[
              pose.x - side * 32 * Math.sin(a),
              pose.z,
              pose.y + side * 32 * Math.cos(a),
            ]}
            rotation={[0, -a - Math.PI / 2, 0]}
          >
            <mesh position={[0, 14, 0]}>
              <boxGeometry args={[3, 36, 3]} />
              <meshStandardMaterial color="#ac733d" />
            </mesh>
            <mesh position={[0, 30, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[12, 12, 3, 32]} />
              <meshStandardMaterial color="#cb9753" />
            </mesh>
            <mesh rotation={[0, Math.PI, 0]} position={[0, 30, -1.55]}>
              <circleGeometry args={[11.6, 32]} />
              <meshBasicMaterial map={faces[limit === 2 ? 0 : 1]} />
            </mesh>
            <mesh position={[0, 30, 1.55]}>
              <circleGeometry args={[11.6, 32]} />
              <meshBasicMaterial map={faces[limit === 2 ? 0 : 1]} />
            </mesh>
          </group>
        );
      });
    });
  }, [pieces, faces]);
  return (
    <>
      <spotLight
        ref={lamp}
        color="#ffdf98"
        intensity={52000}
        distance={390}
        angle={0.43}
        penumbra={0.6}
      />
      {signs}
    </>
  );
}
