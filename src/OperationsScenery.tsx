import { extend, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, SRGBColorSpace, type MeshBasicMaterial } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  getActivePathIndex,
  getTrainPose,
  type TrackPlacement,
} from "./track-model.js";

type Aspect = "red" | "amber" | "green";
type ReadAspect = (piece: TrackPlacement, direction: 1 | -1) => Aspect;
const RoundedBox = extend(RoundedBoxGeometry);
const birch = "#e6ae70",
  walnut = "#854724",
  enamel = "#193e46",
  brass = "#ffbe43";
const lamps = { red: "#ff3022", amber: "#ffb300", green: "#22ec85" };

function Block({
  size,
  at,
  paint,
}: {
  size: [number, number, number];
  at: [number, number, number];
  paint: string;
}) {
  return (
    <mesh position={at}>
      <RoundedBox args={[...size, 1, 1.2]} />
      <meshStandardMaterial color={paint} roughness={0.72} />
    </mesh>
  );
}

function SignalFace({
  piece,
  direction,
  aspect,
}: {
  piece: TrackPlacement;
  direction: 1 | -1;
  aspect: ReadAspect;
}) {
  const lenses = useRef<Partial<Record<Aspect, MeshBasicMaterial>>>({});
  const last = useRef<Aspect | undefined>(undefined);
  useFrame(() => {
    const active = aspect(piece, direction);
    if (last.current === active) return;
    last.current = active;
    for (const colour of Object.keys(lamps) as Aspect[]) {
      lenses.current[colour]?.color.set(
        active === colour ? lamps[colour] : "#372f29",
      );
    }
  });
  // Local +X follows the active path. The forward train sees the -X face.
  return (
    <group
      rotation={[0, (-direction * Math.PI) / 2, 0]}
      position={[-direction * 4, 32, 0]}
    >
      {(["red", "amber", "green"] as const).map((colour, index) => (
        <group key={colour} position={[0, 9 - index * 9, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[3.95, 3.95, 1.6, 20]} />
            <meshStandardMaterial color={brass} />
          </mesh>
          <mesh position={[0, 0, 0.8]} scale={[3.25, 3.25, 2]}>
            <sphereGeometry args={[1, 16, 10]} />
            <meshBasicMaterial
              ref={(material) => {
                if (material) lenses.current[colour] = material;
              }}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function StationBoard({ name }: { name: string }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 768;
    canvas.height = 192;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = birch;
    ctx.beginPath();
    ctx.roundRect(0, 0, 768, 192, 32);
    ctx.fill();
    ctx.fillStyle = enamel;
    ctx.beginPath();
    ctx.roundRect(12, 12, 744, 168, 23);
    ctx.fill();
    ctx.fillStyle = "#fff2cd";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 112px sans-serif";
    ctx.fillText(name, 384, 101, 652);
    for (const x of [36, 732]) {
      ctx.fillStyle = brass;
      ctx.beginPath();
      ctx.arc(x, 96, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
  }, [name]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={[0, 38, -39]} scale={[72, 18, 1]}>
      <spriteMaterial
        map={texture}
        toneMapped={false}
        transparent
        alphaTest={0.1}
      />
    </sprite>
  );
}

function Platform({
  name,
  length,
  elevation,
}: {
  name: string;
  length: number;
  elevation: number;
}) {
  return (
    <group>
      <Block
        size={[length - 4, 8 + elevation, 23]}
        at={[0, 5 - elevation / 2, -32]}
        paint={walnut}
      />
      <Block size={[length, 4, 27]} at={[0, 10, -32]} paint={birch} />
      <Block size={[length - 2, 1, 2]} at={[0, 12, -21]} paint={brass} />
      <Block size={[4, 20, 4]} at={[0, 21, -39]} paint={walnut} />
      <StationBoard name={name} />
      {/* White stop line and a red diamond at the exact stopping point. */}
      <Block size={[3, 1, 13]} at={[0, 12.2, -26]} paint="#fff2cd" />
      <group position={[0, 19, -27]} rotation={[Math.PI / 4, 0, 0]}>
        <Block size={[2, 10, 10]} at={[0, 0, 0]} paint="#d83224" />
        {[-1, 1].map((side) => (
          <group key={side} rotation={[-Math.PI / 4, 0, 0]}>
            <Block size={[0.6, 2, 7]} at={[side, 0, 0]} paint="#fff2cd" />
          </group>
        ))}
      </group>
    </group>
  );
}

export function OperationsScenery({
  pieces,
  aspect,
}: {
  pieces: TrackPlacement[];
  aspect: ReadAspect;
}) {
  return (
    <>
      {pieces.map((piece) => {
        if (!piece.signal && !piece.station) return null;
        const pose = getTrainPose(
          {
            id: piece.id,
            pieceId: piece.id,
            pathIndex: getActivePathIndex(piece),
            progress: 0.5,
            direction: 1,
          },
          [piece],
        );
        if (!pose) return null;
        const elevation = Math.max(0, pose.z);
        return (
          <group
            key={piece.id}
            position={[pose.x, pose.z, pose.y]}
            rotation={[0, (-pose.heading * Math.PI) / 180, 0]}
          >
            {piece.signal && (
              <group position={[0, 0, 29]}>
                <Block size={[15, 5, 15]} at={[0, 3, 0]} paint={walnut} />
                <Block
                  size={[5, 19 + elevation, 5]}
                  at={[0, 10 - elevation / 2, 0]}
                  paint={birch}
                />
                <Block size={[8, 29, 13]} at={[0, 32, 0]} paint={enamel} />
                <Block size={[11, 3, 16]} at={[0, 47, 0]} paint={birch} />
                <SignalFace piece={piece} direction={1} aspect={aspect} />
                <SignalFace piece={piece} direction={-1} aspect={aspect} />
              </group>
            )}
            {piece.station && (
              <Platform
                name={piece.station}
                length={piece.kind === "straight-mini" ? 50 : 78}
                elevation={elevation}
              />
            )}
          </group>
        );
      })}
    </>
  );
}
