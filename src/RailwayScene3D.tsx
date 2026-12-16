import { validateService } from "./services.js";
import { Atmosphere } from "./Atmosphere.js";
import { OperationsScenery } from "./OperationsScenery.js";
import { RemoteTrainMotion } from "./remote-train.js";
import { DriverScenery } from "./DriverScenery.js";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import {
  Box3,
  Color,
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
} from "three";
import { modelMaterial, modelGeometry, type Finish } from "./workshop.js";
import {
  getOpenConnectors,
  getProceduralGridOrigin,
  getActivePathIndex,
  getRideCameraPose,
  getTrackSupportPosts,
  driverRoute,
  operationsAhead,
  signalAspect,
  getTrainFailure,
  advanceTrain,
  hasTrainPath,
  trainSpeedMmPerSecond,
  getTrainPose,
  getTrainPoseAtOffset,
  getWorldPaths,
  PLAN_CAMERA_OFFSET,
  screenDeltaToWorld,
  type Point3,
  type TrackPlacement,
  type TrainPlacement,
  type ViewTransform,
} from "./track-model.js";
import type {
  LandscapeAssetKind,
  LandscapeAssetPlacement,
  TerrainCellPlacement,
  TerrainMaterial,
} from "./TrackCanvas.js";

type RailwayScene3DProps = {
  pieces: TrackPlacement[];
  trains: TrainPlacement[];
  myTrain?: TrainPlacement;
  weather?: import("./service-drive.js").Weather;
  driver?: import("./driver.js").Driver;
  runningDirection?: 1 | -1;
  trainSpeed?: number;
  trainFailure?: "derailed";
  onPathMissing?(missing: boolean): void;
  onTrainMove(train: TrainPlacement): void;
  onTrainFailure?(train: TrainPlacement): void;
  terrain: TerrainCellPlacement[];
  assets: LandscapeAssetPlacement[];
  selectedId?: string;
  mode: "track" | "landscape";
  view: ViewTransform;
  viewMode: "plan" | "ride";
};

const TERRAIN_COLOURS: Record<TerrainMaterial, string> = {
  grass: "#91b56a",
  water: "#69a9c7",
  sand: "#d9c58a",
  concrete: "#aeb7ba",
  asphalt: "#59636a",
  mud: "#87664d",
};
const ASSET_FIT_SIZES: Record<LandscapeAssetKind, number> = {
  tree: 90,
  bush: 48,
  pine: 100,
  rock: 38,
  logs: 46,
  flowers: 30,
  mushrooms: 28,
  cactus: 54,
  campfire: 42,
  pumpkin: 34,
  "large-bush": 62,
  carrots: 30,
  melon: 34,
  bamboo: 48,
  "purple-flowers": 30,
  house: 100,
  cottage: 100,
  townhouse: 100,
  "large-house": 100,
  "family-house": 100,
  "two-storey-house": 100,
  "apartment-block": 100,
  bungalow: 100,
  shop: 100,
  office: 100,
  shopfront: 100,
  "office-block": 100,
  skyscraper: 200,
  kiosk: 100,
  "corner-shop": 100,
  "retail-block": 100,
  factory: 100,
  warehouse: 100,
  "industrial-unit": 100,
  works: 100,
  tank: 64,
  "factory-complex": 100,
  "industrial-tower": 100,
  "cooling-tower": 76,
  planter: 34,
  parasol: 48,
  tent: 62,
  sign: 42,
  stump: 38,
  lighthouse: 132,
};
const DERAILMENT_DURATION = 2;
const DERAILMENT_BURST = [
  { position: [-10, 0, 0] as [number, number, number], colour: "#ff9f1c" },
  { position: [9, 3, -4] as [number, number, number], colour: "#ffcf33" },
  { position: [0, 10, 3] as [number, number, number], colour: "#ef3e36" },
  { position: [-4, 6, -9] as [number, number, number], colour: "#ffcf33" },
  { position: [7, -3, 8] as [number, number, number], colour: "#ff6b1a" },
  { position: [-7, -2, 7] as [number, number, number], colour: "#ef3e36" },
];
const TERRAIN_SURFACE_HEIGHT = 1;
const TURNTABLE_SURFACE_HEIGHT = 1.5;
const GROUND_PIECE_DEPTH = 5;

function setFloorClearance(model: Group, clearance: number): number {
  const bounds = new Box3().setFromObject(model);
  model.position.y += TERRAIN_SURFACE_HEIGHT + clearance - bounds.min.y;
  return clearance;
}

const toScene = ({ x, y, z }: Point3): [number, number, number] => [x, z, y];

export function getSegmentTransform(start: Point3, end: Point3) {
  const from = new Vector3(...toScene(start));
  const to = new Vector3(...toScene(end));
  const direction = to.clone().sub(from);
  const tangent = direction.clone().normalize();
  const side = new Vector3(-tangent.z, 0, tangent.x).normalize();
  const up = side.clone().cross(tangent).normalize();
  return {
    length: direction.length() + 1,
    midpoint: from.add(to).multiplyScalar(0.5),
    quaternion: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(tangent, up, side)),
  };
}

export function getDerailmentOffset(heading: number, forward: number, sideways: number) {
  const angle = (heading / 180) * Math.PI;
  return {
    x: forward * Math.cos(angle) - sideways * Math.sin(angle),
    y: forward * Math.sin(angle) + sideways * Math.cos(angle),
  };
}

function useContinuousTrain(
  train: TrainPlacement | undefined,
  pieces: TrackPlacement[],
  runningDirection: 1 | -1 | undefined,
  trainSpeed: number,
  onStop?: (train: TrainPlacement) => void,
  onFailure?: (train: TrainPlacement) => void,
  onPathMissing?: (missing: boolean) => void,
  driver?: import("./driver.js").Driver,
  otherTrains?: () => TrainPlacement[],
) {
  const visualTrain = useRef<TrainPlacement | undefined>(undefined);
  const wasRunning = useRef(false);
  const previousRunningDirection = useRef<1 | -1 | undefined>(undefined);
  const failureReported = useRef(false);
  useLayoutEffect(() => {
    const run = driver?.run;
    if (driver && run && !run.complete && !run.failure && validateService(run.service, pieces)) {
      run.failure = "The layout changed and this service can no longer run.";
      driver.speed = driver.throttle = 0;
    }
  }, [driver, pieces]);
  useLayoutEffect(() => {
    if (driver) {
      visualTrain.current = driver.train;
      wasRunning.current = false;
      previousRunningDirection.current = undefined;
      onPathMissing?.(!hasTrainPath(driver.train, pieces));
      driver.route = driverRoute(driver.train, pieces);
      return;
    }
    if (visualTrain.current?.id !== train?.id) {
      visualTrain.current = undefined;
      previousRunningDirection.current = undefined;
      wasRunning.current = false;
    }
    // Live progress can be several pieces beyond the saved checkpoint. Never
    // publish a stop from a deleted segment over a replacement placement.
    if (visualTrain.current && !hasTrainPath(visualTrain.current, pieces)) {
      if (runningDirection) {
        onPathMissing?.(true);
        return;
      }
      visualTrain.current = undefined;
      wasRunning.current = false;
      previousRunningDirection.current = undefined;
    }
    onPathMissing?.(false);
    const previous = previousRunningDirection.current;
    if (!visualTrain.current && train) visualTrain.current = { ...train };
    if (!runningDirection && wasRunning.current && visualTrain.current) {
      onStop?.(visualTrain.current);
    } else if (!runningDirection && !train?.derailed) {
      visualTrain.current = train ? { ...train } : undefined;
    } else if (
      visualTrain.current &&
      runningDirection !== previous &&
      (previous !== undefined || runningDirection === -1)
    ) {
      visualTrain.current.direction = visualTrain.current.direction === 1 ? -1 : 1;
    }
    if (visualTrain.current && runningDirection) {
      visualTrain.current.runningDirection = runningDirection;
    }
    wasRunning.current = Boolean(runningDirection);
    if (runningDirection) {
      previousRunningDirection.current = runningDirection;
      failureReported.current = false;
    }
  }, [onStop, runningDirection, train, pieces, onPathMissing, driver]);
  useFrame((_, delta) => {
    if (driver) {
      if (hasTrainPath(driver.train, pieces)) {
        if (otherTrains) {
          driver.operations = operationsAhead(driver.train, pieces, otherTrains());
        } else driver.operations = {};
        const run = driver.run;
        if (run?.complete || run?.failure) return;
        const dt = Math.min(delta, 0.05);
        driver.step(pieces, dt, onStop, train => {
          if (run) run.failure = "Derailed above the speed limit.";
          else onFailure?.(train);
        });
        if (run && !run.failure) run.tick(dt, driver);
        if (run && (run.complete || run.failure)) {
          driver.speed = driver.throttle = 0;
          onStop?.(driver.train);
        }
        visualTrain.current = driver.train;
      }
      return;
    }
    if (!runningDirection || !visualTrain.current || !hasTrainPath(visualTrain.current, pieces)) return;
    if (getTrainFailure(visualTrain.current, pieces, trainSpeed)) {
      if (!failureReported.current) {
        failureReported.current = true;
        onFailure?.({ ...visualTrain.current });
      }
      return;
    }
    visualTrain.current = advanceTrain(
      visualTrain.current,
      pieces,
      Math.min(delta, 0.05) * trainSpeedMmPerSecond(trainSpeed),
    );
  });
  return visualTrain;
}

function TrackSupport({ top }: { top: Point3 }) {
  const height = top.z - TERRAIN_SURFACE_HEIGHT - 3.5;
  if (height <= 0) return null;
  return (
    <mesh position={[top.x, TERRAIN_SURFACE_HEIGHT + height / 2, top.y]}>
      <boxGeometry args={[3, height, 3]} />
      <meshStandardMaterial color="#765035" roughness={0.88} />
    </mesh>
  );
}

function Segment({ start, end, selected }: { start: Point3; end: Point3; selected: boolean }) {
  const finish = useContext(FinishContext);
  const { length, midpoint, quaternion } = useMemo(
    () => getSegmentTransform(start, end),
    [end, start],
  );

  if (finish !== "wood") {
    const count = Math.max(1, Math.round(length / 12));
    return (
      <group position={midpoint} quaternion={quaternion}>
        <mesh>
          <boxGeometry args={[length, 4, 28]} />
          <meshStandardMaterial color={selected ? "#df9435" : "#74706a"} />
        </mesh>
        {Array.from({ length: count }, (_, i) => (
          <mesh key={i} position={[((i + 0.5) * length) / count - length / 2, 2.4, 0]}>
            <boxGeometry args={[Math.min(5, length * 0.7), 1.5, 23]} />
            <meshStandardMaterial color="#543b32" />
          </mesh>
        ))}
        {[-7, 7].map((z) => (
          <mesh key={z} position={[0, 4, z]}>
            <boxGeometry args={[length, 2, 1.7]} />
            <meshStandardMaterial color="#c2cacc" metalness={0.3} />
          </mesh>
        ))}
      </group>
    );
  }
  return (
    <group position={midpoint} quaternion={quaternion}>
      <mesh position={[0, -0.4, 0]}>
        <boxGeometry args={[length, 6.2, 28]} />
        <meshStandardMaterial color={selected ? "#e9a72f" : "#c99053"} roughness={0.72} />
      </mesh>
      {[
        { offset: -10.55, width: 6.9 },
        { offset: 0, width: 11.8 },
        { offset: 10.55, width: 6.9 },
      ].map(({ offset, width }) => (
        <mesh key={offset} position={[0, 3.1, offset]}>
          <boxGeometry args={[length, 0.8, width]} />
          <meshStandardMaterial color={selected ? "#e9a72f" : "#c99053"} roughness={0.72} />
        </mesh>
      ))}
      {[-6.5, 6.5].map((offset) => (
        <mesh key={offset} position={[0, 2.78, offset]}>
          <boxGeometry args={[length, 0.16, 1.2]} />
          <meshStandardMaterial color="#75482d" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function TurntableBridge({ piece, selected }: { piece: TrackPlacement; selected: boolean }) {
  const bridge = useRef<Group>(null);
  const targetAngle = -(((piece.rotation + getActivePathIndex(piece) * 45) / 180) * Math.PI);
  const angle = useRef(targetAngle);
  useFrame((_, delta) => {
    if (!bridge.current) return;
    const difference =
      Math.atan2(
        Math.sin((targetAngle - angle.current) * 2),
        Math.cos((targetAngle - angle.current) * 2),
      ) / 2;
    angle.current += difference * (1 - Math.exp(-10 * delta));
    bridge.current.rotation.y = angle.current;
  });
  return (
    <group ref={bridge} position={toScene(piece)}>
      <Segment start={{ x: -90, y: 0, z: 0 }} end={{ x: 90, y: 0, z: 0 }} selected={selected} />
    </group>
  );
}

function WoodenPiece({
  piece,
  selected,
  allPieces,
  showConnectors,
}: {
  piece: TrackPlacement;
  selected: boolean;
  allPieces: TrackPlacement[];
  showConnectors: boolean;
}) {
  const paths = getWorldPaths(piece);
  return (
    <group>
      {getTrackSupportPosts(piece).map((top, index) => (
        <TrackSupport key={index} top={top} />
      ))}
      {piece.kind === "turntable" && (
        <mesh
          position={toScene({
            x: piece.x,
            y: piece.y,
            z: piece.z + TURNTABLE_SURFACE_HEIGHT - GROUND_PIECE_DEPTH / 2,
          })}
        >
          <cylinderGeometry args={[72, 72, GROUND_PIECE_DEPTH, 36]} />
          <meshStandardMaterial color={selected ? "#d99637" : "#a87542"} roughness={0.78} />
        </mesh>
      )}
      {piece.kind === "turntable" ? (
        <TurntableBridge piece={piece} selected={selected} />
      ) : (
        paths.flatMap((path, pathIndex) =>
          path
            .slice(1)
            .map((end, pointIndex) => (
              <Segment
                key={`${pathIndex}:${pointIndex}`}
                start={path[pointIndex]}
                end={end}
                selected={selected}
              />
            )),
        )
      )}
      {showConnectors &&
        getOpenConnectors(piece, allPieces).map((connector, index) => {
          const angle = (connector.heading / 180) * Math.PI;
          const outward = connector.gender === "male" ? 7 : 0;
          return (
            <mesh
              key={index}
              position={toScene({
                x: connector.x + Math.cos(angle) * outward,
                y: connector.y + Math.sin(angle) * outward,
                z: connector.z + 3.7,
              })}
            >
              {connector.gender === "male" ? (
                <sphereGeometry args={[7, 18, 10]} />
              ) : (
                <cylinderGeometry args={[6.5, 6.5, 0.7, 20]} />
              )}
              <meshStandardMaterial
                color={connector.gender === "male" ? "#c99053" : "#68472f"}
                roughness={0.8}
              />
            </mesh>
          );
        })}
    </group>
  );
}

export const FinishContext = createContext<Finish>("wood");
function Model({ kind, size = 1 }: { kind: Parameters<typeof modelGeometry>[0]; size?: number }) {
  const finish = useContext(FinishContext);
  const geometry = modelGeometry(kind, finish);
  return (
    <mesh dispose={null} geometry={geometry} material={modelMaterial(geometry)} scale={size} />
  );
}

function PreviewCamera() {
  const camera = useThree(({ camera }) => camera);
  useEffect(() => {
    camera.lookAt(0, 0.45, 0);
  }, [camera]);
  return null;
}

export function SceneryModelPreview({ kind }: { kind: LandscapeAssetKind }) {
  return (
    <div className="asset-model-preview" data-testid="scenery-model-preview">
      <Canvas camera={{ position: [2, 1.5, 2], fov: 34 }} dpr={1} frameloop="demand">
        <ambientLight intensity={2.2} />
        <directionalLight intensity={2.4} position={[2, 4, 3]} />
        <PreviewCamera />
        <Model kind={kind} />
      </Canvas>
    </div>
  );
}

function SceneCamera({
  view,
  viewMode,
  pieces,
  visualTrain,
  trainFailure,
}: Pick<RailwayScene3DProps, "view" | "viewMode" | "pieces" | "trainFailure"> & {
  visualTrain: RefObject<TrainPlacement | undefined>;
}) {
  const { set, size } = useThree();
  const canvas = useThree(({ gl }) => gl.domElement);
  const planCamera = useMemo(() => new OrthographicCamera(), []);
  const rideCamera = useMemo(() => new PerspectiveCamera(58, 1, 1, 4000), []);
  const rideLook = useRef(new Vector3());
  const rideTargetPosition = useRef(new Vector3());
  const rideTargetLook = useRef(new Vector3());
  const rideInitialised = useRef(false);
  useEffect(() => {
    planCamera.left = -size.width / 2;
    planCamera.right = size.width / 2;
    planCamera.top = size.height / 2;
    planCamera.bottom = -size.height / 2;
    planCamera.near = 0.1;
    planCamera.far = 4000;
    planCamera.updateProjectionMatrix();
    rideCamera.aspect = size.width / size.height;
    rideCamera.updateProjectionMatrix();
  }, [planCamera, rideCamera, size.height, size.width]);
  useEffect(() => {
    set({ camera: viewMode === "ride" ? rideCamera : planCamera });
  }, [planCamera, rideCamera, set, viewMode]);
  useFrame(({ camera }, delta) => {
    if (visualTrain.current && hasTrainPath(visualTrain.current, pieces)) {
      canvas.dataset.visualTrainProgress = String(visualTrain.current.progress);
    } else {
      delete canvas.dataset.visualTrainProgress;
    }
    if (viewMode === "ride" && visualTrain.current) {
      const ridePose = getRideCameraPose(visualTrain.current, pieces);
      if (!ridePose) {
        rideInitialised.current = false;
        return;
      }
      const targetPosition = rideTargetPosition.current.set(...toScene(ridePose.position));
      const targetLook = rideTargetLook.current.set(...toScene(ridePose.target));
      if (!rideInitialised.current) {
        camera.position.copy(targetPosition);
        rideLook.current.copy(targetLook);
        rideInitialised.current = true;
      } else {
        const blend = 1 - Math.exp(-12 * delta);
        camera.position.lerp(targetPosition, blend);
        rideLook.current.lerp(targetLook, blend);
      }
      camera.lookAt(rideLook.current);
      return;
    }
    rideInitialised.current = false;
    if (!(camera instanceof OrthographicCamera)) return;
    const derailmentPose =
      trainFailure && visualTrain.current ? getTrainPose(visualTrain.current, pieces) : undefined;
    const centre = screenDeltaToWorld(
      size.width / 2 - view.originX,
      size.height / 2 - view.originY,
      view.zoom,
    );
    camera.position.set(
      centre.x + PLAN_CAMERA_OFFSET.x,
      PLAN_CAMERA_OFFSET.y,
      centre.y + PLAN_CAMERA_OFFSET.z,
    );
    camera.lookAt(centre.x, 0, centre.y);
    camera.zoom = view.zoom;
    camera.updateProjectionMatrix();
    canvas.dataset.planCameraZoom = String(camera.zoom);
    if (derailmentPose) {
      camera.updateMatrixWorld();
      const projectedTarget = new Vector3(
        derailmentPose.x,
        derailmentPose.z,
        derailmentPose.y,
      ).project(camera);
      canvas.dataset.derailmentFocusDistance = String(
        Math.hypot(projectedTarget.x, projectedTarget.y),
      );
    } else {
      delete canvas.dataset.derailmentFocusDistance;
    }
  });
  return null;
}

function CanvasMetadata(props: RailwayScene3DProps & { modelsReady: boolean }) {
  const canvas = useThree(({ gl }) => gl.domElement);
  useEffect(() => {
    canvas.dataset.renderer = "three";
    canvas.dataset.sceneReady = "true";
    canvas.dataset.pieceCount = String(props.pieces.length);
    canvas.dataset.signals = String(props.pieces.filter(p => p.signal).length);
    canvas.dataset.stations = JSON.stringify(props.pieces.flatMap(p => p.station ? [p.station] : []));
    canvas.dataset.piecePlacements = JSON.stringify(
      props.pieces.map(({ id, kind, x, y }) => ({ id, kind, x, y })),
    );
    canvas.dataset.trainCount = String(props.trains.length);
    canvas.dataset.terrainCount = String(props.terrain.length);
    canvas.dataset.assetCount = String(props.assets.length);
    canvas.dataset.assetKinds = [...new Set(props.assets.map(({ kind }) => kind))].sort().join(",");
    canvas.dataset.trackKinds = [...new Set(props.pieces.map(({ kind }) => kind))].sort().join(",");
    canvas.dataset.modelsReady = String(props.modelsReady);
    canvas.dataset.animationMode = "interpolated";
    canvas.dataset.hitTesting = "camera-aligned";
    canvas.dataset.trainFacing = "forward";
    canvas.dataset.trainSpeed = String(props.trainSpeed ?? 3);
    canvas.dataset.runningDirection = String(props.runningDirection ?? 0);
    if (props.trainFailure) {
      canvas.dataset.trainFailure = props.trainFailure;
      canvas.dataset.derailmentEffect = "cartoon-burst";
    } else {
      delete canvas.dataset.trainFailure;
      delete canvas.dataset.derailmentEffect;
      delete canvas.dataset.derailmentFocusDistance;
      delete canvas.dataset.trainFloorClearance;
    }
    canvas.dataset.trainStyle = props.myTrain?.style ?? "classic";
    canvas.dataset.trainModels = [
      canvas.dataset.trainStyle + "-engine",
      canvas.dataset.trainStyle + "-coach",
    ].join(",");
    canvas.dataset.assetPalette = "colour-tinted";
    canvas.dataset.assetScale = "play-set";
    canvas.dataset.assetGrounding = "tile-surface";
    canvas.dataset.skyscraperHeight = String(ASSET_FIT_SIZES.skyscraper);
    canvas.dataset.assetRotations = [...new Set(props.assets.map(({ rotation }) => rotation))]
      .sort((a, b) => a - b)
      .join(",");
    canvas.dataset.modelLoading = "isolated";
    canvas.dataset.trackGrooves = "recessed-contrast";
    canvas.dataset.trackElevationCue = "edge-supports";
    canvas.dataset.sceneShadows = "none";
    canvas.dataset.turntableTerrainClearance = String(
      TURNTABLE_SURFACE_HEIGHT - TERRAIN_SURFACE_HEIGHT,
    );
    canvas.dataset.mode = props.mode;
    canvas.dataset.view = props.viewMode;
    canvas.setAttribute("aria-label", "3D track layout scene");
    if (props.myTrain) {
      canvas.dataset.myTrainProgress = String(props.myTrain.progress);
      canvas.dataset.myTrainPathIndex = String(props.myTrain.pathIndex);
    } else {
      delete canvas.dataset.myTrainProgress;
      delete canvas.dataset.myTrainPathIndex;
    }
    const remoteTrain = props.trains.find(({ id }) => id !== props.myTrain?.id);
    if (remoteTrain) {
      canvas.dataset.remoteTrainSpeed = String(remoteTrain.speed ?? 0);
    } else {
      delete canvas.dataset.remoteTrainSpeed;
    }
  }, [
    canvas,
    props.assets,
    props.mode,
    props.modelsReady,
    props.myTrain,
    props.pieces,
    props.trains,
    props.terrain.length,
    props.trainSpeed,
    props.runningDirection,
    props.trainFailure,
    props.viewMode,
  ]);
  return null;
}

function AnimatedTrain({
  train,
  pieces,
  visualTrain,
  derailed,
  reportRemoteProgress = false,
}: {
  train: TrainPlacement;
  pieces: TrackPlacement[];
  visualTrain?: RefObject<TrainPlacement | undefined>;
  derailed: boolean;
  reportRemoteProgress?: boolean;
}) {
  const finish = useContext(FinishContext);
  const night = finish === "night";
  const railHeight = finish === "wood" ? 3.5 : 5;
  const style = train.style ?? "classic";
  const locomotive = useRef<Group>(null);
  const carriage = useRef<Group>(null);
  const locomotiveTarget = useRef(new Vector3());
  const carriageTarget = useRef(new Vector3());
  const initialised = useRef(false);
  const derailmentElapsed = useRef(0);
  const burst = useRef<Group>(null);
  const canvas = useThree(({ gl }) => gl.domElement);
  const stationaryTrain = useRef<TrainPlacement | undefined>(train);
  useEffect(() => {
    stationaryTrain.current = train;
  }, [train]);
  useEffect(() => {
    derailmentElapsed.current = 0;
  }, [derailed]);
  useEffect(
    () => () => {
      if (reportRemoteProgress) {
        delete canvas.dataset.remoteTrainProgress;
        delete canvas.dataset.remoteTrainDerailed;
      }
    },
    [canvas, reportRemoteProgress],
  );
  const renderedTrain = visualTrain ?? stationaryTrain;
  useFrame((_, delta) => {
    if (!locomotive.current || !carriage.current) return;
    const current = renderedTrain.current;
    const locomotivePose = current && getTrainPose(current, pieces);
    const carriagePose = current && getTrainPoseAtOffset(current, pieces, -42);
    if (!current || !locomotivePose || !carriagePose) {
      locomotive.current.visible = carriage.current.visible = false;
      if (burst.current) burst.current.visible = false;
      initialised.current = false;
      if (reportRemoteProgress) {
        delete canvas.dataset.remoteTrainProgress;
        delete canvas.dataset.remoteTrainDerailed;
      }
      return;
    }
    locomotive.current.visible = carriage.current.visible = true;
    if (reportRemoteProgress) {
      canvas.dataset.remoteTrainProgress = String(current.progress);
      canvas.dataset.remoteTrainDerailed = String(derailed);
    }
    if (derailed) {
      const elapsed = Math.min(DERAILMENT_DURATION, (derailmentElapsed.current += delta));
      const settlingProgress = elapsed / DERAILMENT_DURATION;
      const landingArc = 18 * elapsed * (DERAILMENT_DURATION - elapsed);
      const locomotiveOffset = getDerailmentOffset(
        locomotivePose.heading,
        elapsed * 24,
        elapsed * 14,
      );
      const carriageOffset = getDerailmentOffset(
        carriagePose.heading,
        elapsed * -18,
        elapsed * -20,
      );
      locomotive.current.position.set(
        locomotivePose.x + locomotiveOffset.x,
        locomotivePose.z + railHeight,
        locomotivePose.y + locomotiveOffset.y,
      );
      carriage.current.position.set(
        carriagePose.x + carriageOffset.x,
        carriagePose.z + railHeight,
        carriagePose.y + carriageOffset.y,
      );
      locomotive.current.rotation.x = elapsed * 5;
      locomotive.current.rotation.z = elapsed * 7;
      carriage.current.rotation.x = -elapsed * 6;
      carriage.current.rotation.z = elapsed * 4;
      canvas.dataset.trainFloorClearance = String(
        Math.min(
          setFloorClearance(
            locomotive.current,
            (locomotivePose.z + railHeight - TERRAIN_SURFACE_HEIGHT) * (1 - settlingProgress) +
              landingArc,
          ),
          setFloorClearance(
            carriage.current,
            (carriagePose.z + railHeight - TERRAIN_SURFACE_HEIGHT) * (1 - settlingProgress) +
              landingArc * 0.8,
          ),
        ),
      );
      if (burst.current) {
        const burstScale = Math.sin(Math.min(1, elapsed / 1.2) * Math.PI) * 3.6;
        burst.current.position.set(locomotivePose.x, locomotivePose.z + 14, locomotivePose.y);
        burst.current.scale.setScalar(burstScale);
        burst.current.visible = elapsed < 1.2;
      }
      return;
    }
    locomotive.current.rotation.x = 0;
    locomotive.current.rotation.z = 0;
    carriage.current.rotation.x = 0;
    carriage.current.rotation.z = 0;
    if (burst.current) burst.current.visible = false;
    const onTurntable = pieces.some(
      ({ id, kind }) => id === renderedTrain.current?.pieceId && kind === "turntable",
    );
    const blend = initialised.current && onTurntable ? 1 - Math.exp(-10 * delta) : 1;
    locomotive.current.position.lerp(
      locomotiveTarget.current.set(
        locomotivePose.x,
        locomotivePose.z + railHeight,
        locomotivePose.y,
      ),
      blend,
    );
    carriage.current.position.lerp(
      carriageTarget.current.set(carriagePose.x, carriagePose.z + railHeight, carriagePose.y),
      blend,
    );
    const locomotiveRotation = -(locomotivePose.heading / 180) * Math.PI;
    const carriageRotation = -(carriagePose.heading / 180) * Math.PI;
    locomotive.current.rotation.y +=
      Math.atan2(
        Math.sin(locomotiveRotation - locomotive.current.rotation.y),
        Math.cos(locomotiveRotation - locomotive.current.rotation.y),
      ) * blend;
    carriage.current.rotation.y +=
      Math.atan2(
        Math.sin(carriageRotation - carriage.current.rotation.y),
        Math.cos(carriageRotation - carriage.current.rotation.y),
      ) * blend;
    initialised.current = true;
  });
  return (
    <>
      <group ref={locomotive}>
        {night && (
          <pointLight position={[30, 12, 0]} color="#ffcc72" intensity={1400} distance={95} />
        )}
        <Model kind={`${style}-engine`} />
      </group>
      <group ref={carriage}>
        <Model kind={`${style}-coach`} />
      </group>
      <group ref={burst} visible={false}>
        {DERAILMENT_BURST.map(({ position, colour }, index) => (
          <mesh key={index} position={position}>
            <sphereGeometry args={[7, 10, 8]} />
            <meshBasicMaterial color={colour} />
          </mesh>
        ))}
      </group>
    </>
  );
}

function SyncedTrain({
  train,
  pieces,
  reportProgress,
  onPosition,
}: {
  train: TrainPlacement;
  pieces: TrackPlacement[];
  reportProgress: boolean;
  onPosition?: (train: TrainPlacement) => void;
}) {
  const speed = train.speed ?? 0;
  const freePlay = useContinuousTrain(
    train,
    pieces,
    speed > 0 ? (train.runningDirection ?? 1) : undefined,
    speed,
  );
  const motion = useMemo(() => new RemoteTrainMotion(), [train.id]);
  const visualTrain = useRef(train);
  useFrame((_, delta) => {
    visualTrain.current = motion.frame(train, pieces, delta, freePlay.current ?? train);
    onPosition?.(visualTrain.current);
  });
  return (
    <AnimatedTrain
      train={train}
      pieces={pieces}
      visualTrain={visualTrain}
      derailed={train.derailed ?? false}
      reportRemoteProgress={reportProgress}
    />
  );
}

function ProceduralGround({ view }: { view: ViewTransform }) {
  const size = useThree(({ size }) => size);
  const finish = useContext(FinishContext);
  const origin = getProceduralGridOrigin(view, size, 108);
  return (
    <group position={[origin.x, 0, origin.y]}>
      <gridHelper
        args={[
          4320,
          40,
          new Color(finish === "night" ? "#35505a" : "#98aa98"),
          new Color(finish === "night" ? "#293f4b" : finish === "wood" ? "#c5d0bf" : "#90ac74"),
        ]}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -4, 0]}>
        <planeGeometry args={[4320, 4320]} />
        <meshBasicMaterial
          color={finish === "wood" ? "#e1e9d8" : finish === "country" ? "#adc78b" : "#203540"}
        />
      </mesh>
    </group>
  );
}

function SceneContents(props: RailwayScene3DProps) {
  const positions = useRef(new Map<string, TrainPlacement>());
  const active = useMemo(() => props.pieces.some(piece => piece.station || piece.signal), [props.pieces]);
  useLayoutEffect(() => {
    const present = new Set(props.trains.map(t => t.id));
    for (const id of positions.current.keys()) if (!present.has(id)) positions.current.delete(id);
  }, [props.trains]);
  const otherTrains = () => props.trains
    .filter(train => train.id !== props.myTrain?.id && !train.derailed)
    .map(train => positions.current.get(train.id) ?? train);
  const visualTrain = useContinuousTrain(
    props.myTrain,
    props.pieces,
    props.runningDirection,
    props.trainSpeed ?? 3,
    props.onTrainMove,
    props.onTrainFailure,
    props.onPathMissing,
    props.driver,
    active ? otherTrains : undefined,
  );
  const night = useContext(FinishContext) === "night";
  const firstRemoteTrainId = props.trains.find(({ id }) => id !== props.myTrain?.id)?.id;

  return (
    <>
      <CanvasMetadata {...props} modelsReady={true} />
      <color attach="background" args={[night ? "#132139" : "#d6ecf1"]} />
      <Atmosphere train={visualTrain} pieces={props.pieces} weather={props.weather ?? "clear"} ride={props.viewMode === "ride"} />
      <fog attach="fog" args={[night ? "#132139" : "#d6ecf1", 900, 2400]} />
      <hemisphereLight args={[night ? "#8db8ff" : "#fff7e6", "#ba9981", night ? 1 : 1.75]} />
      <directionalLight intensity={night ? 1.1 : 2.4} position={[350, 650, 250]} />
      <SceneCamera {...props} visualTrain={visualTrain} />
      {active && (
        <OperationsScenery pieces={props.pieces} aspect={(piece, direction) => {
          const trains = otherTrains();
          if (props.viewMode === "plan" && visualTrain.current && !props.myTrain?.derailed) {
            trains.push(visualTrain.current);
          }
          return signalAspect(piece, direction, props.pieces, trains);
        }} />
      )}
      {props.driver && <DriverScenery pieces={props.pieces} driver={props.driver} />}
      <ProceduralGround view={props.view} />
      {props.terrain.map((cell) => (
        <mesh
          key={cell.id}
          position={[
            cell.gridX * 108,
            TERRAIN_SURFACE_HEIGHT - GROUND_PIECE_DEPTH / 2,
            cell.gridY * 108,
          ]}
        >
          <boxGeometry args={[108, GROUND_PIECE_DEPTH, 108]} />
          <meshStandardMaterial color={TERRAIN_COLOURS[cell.material]} roughness={0.95} />
        </mesh>
      ))}
      {props.pieces.map((piece) => (
        <WoodenPiece
          key={piece.id}
          piece={piece}
          selected={props.viewMode === "plan" && piece.id === props.selectedId}
          allPieces={props.pieces}
          showConnectors={props.viewMode === "plan"}
        />
      ))}
      {props.assets.map((asset) => (
        <group
          key={asset.id}
          position={[asset.x, TERRAIN_SURFACE_HEIGHT, asset.y]}
          rotation={[0, (-asset.rotation * Math.PI) / 180, 0]}
        >
          <Model kind={asset.kind} size={ASSET_FIT_SIZES[asset.kind]} />
        </group>
      ))}
      {props.trains.map((train) => {
        const mine = train.id === props.myTrain?.id;
        if (props.viewMode === "ride" && mine && !props.trainFailure) return null;
        return (
          <group key={train.id}>
            {mine ? (
              <AnimatedTrain
                train={train}
                pieces={props.pieces}
                visualTrain={visualTrain}
                derailed={props.trainFailure === "derailed"}
              />
            ) : (
              <SyncedTrain
                train={train}
                pieces={props.pieces}
                onPosition={position => positions.current.set(train.id, position)}
                reportProgress={train.id === firstRemoteTrainId}
              />
            )}
          </group>
        );
      })}
    </>
  );
}

export function RailwayScene3D(props: RailwayScene3DProps) {
  const trains = useMemo(
    () => props.trains.filter((train) => hasTrainPath(train, props.pieces)),
    [props.trains, props.pieces],
  );
  const myTrain = props.myTrain && hasTrainPath(props.myTrain, props.pieces) ? props.myTrain : undefined;
  return (
    <Canvas
      className="scene-canvas"
      camera={{ near: 0.1, far: 4000, fov: 58 }}
      dpr={[1, 1.5]}
      gl={{ antialias: true, outputColorSpace: SRGBColorSpace }}
      aria-label="3D track layout scene"
    >
      <SceneContents
        {...props}
        trains={trains}
        myTrain={myTrain}
        runningDirection={myTrain && props.runningDirection}
        viewMode={myTrain ? props.viewMode : "plan"}
      />
    </Canvas>
  );
}
