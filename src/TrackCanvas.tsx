import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  LANDSCAPE_GRID_SIZE,
  getWorldConnectors,
  getWorldPaths,
  getOpenConnectors,
  getTrainPose,
  getVisibleGridRange,
  projectPoint,
  screenDeltaToWorld,
  screenPointToGridCell,
  snapPlacement,
  type Point3,
  type TrackPlacement,
  type TrainPlacement,
  type ViewTransform,
} from "./track-model.js";
import { picture } from "./workshop.js";
import { FinishContext, RailwayScene3D } from "./RailwayScene3D.js";

type Size = { width: number; height: number };

type Interaction =
  | {
      type: "piece";
      pointerId: number;
      startX: number;
      startY: number;
      placement: TrackPlacement;
    }
  | {
      type: "pan";
      pointerId: number;
      startX: number;
      startY: number;
      originX: number;
      originY: number;
    }
  | {
      type: "paint";
      pointerId: number;
      lastCell: string;
    };

export type TerrainMaterial = "grass" | "water" | "sand" | "concrete" | "asphalt" | "mud";
export type LandscapeAssetKind =
  | "tree"
  | "bush"
  | "pine"
  | "rock"
  | "logs"
  | "flowers"
  | "mushrooms"
  | "cactus"
  | "campfire"
  | "pumpkin"
  | "large-bush"
  | "carrots"
  | "melon"
  | "bamboo"
  | "purple-flowers"
  | "house"
  | "cottage"
  | "townhouse"
  | "large-house"
  | "family-house"
  | "two-storey-house"
  | "apartment-block"
  | "bungalow"
  | "shop"
  | "office"
  | "shopfront"
  | "office-block"
  | "skyscraper"
  | "kiosk"
  | "corner-shop"
  | "retail-block"
  | "factory"
  | "warehouse"
  | "industrial-unit"
  | "works"
  | "tank"
  | "factory-complex"
  | "industrial-tower"
  | "cooling-tower"
  | "planter"
  | "parasol"
  | "tent"
  | "sign"
  | "stump"
  | "lighthouse";
export type TerrainCellPlacement = {
  id: string;
  gridX: number;
  gridY: number;
  material: TerrainMaterial;
};
export type LandscapeAssetPlacement = {
  id: string;
  kind: LandscapeAssetKind;
  x: number;
  y: number;
  rotation: number;
  ownerId: string;
};
export type LandscapeTool =
  | { type: "terrain"; material: TerrainMaterial }
  | { type: "asset"; kind: LandscapeAssetKind; rotation: number }
  | { type: "erase" };

type TrackCanvasProps = {
  // The unkeyed placeholder is replaced as soon as Jazz selects the first layout.
  deferScene?: boolean;
  playOnly?: boolean;
  onStart?: () => void;
  pieces: TrackPlacement[];
  trains: TrainPlacement[];
  myTrain?: TrainPlacement;
  weather?: import("./service-drive.js").Weather;
  driver?: import("./driver.js").Driver;
  runningDirection?: 1 | -1;
  trainSpeed: number;
  trainFailure?: "derailed";
  terrain: TerrainCellPlacement[];
  assets: LandscapeAssetPlacement[];
  mode: "track" | "landscape";
  viewMode: "plan" | "ride";
  landscapeTool: LandscapeTool;
  selectedId?: string;
  onSelect(id?: string): void;
  onMove(placement: TrackPlacement): void;
  onPathMissing?(missing: boolean): void;
  onTrainMove(train: TrainPlacement): void;
  onTrainFailure(train: TrainPlacement): void;
  onPaint(gridX: number, gridY: number, material: TerrainMaterial): void;
  onPlaceAsset(gridX: number, gridY: number, kind: LandscapeAssetKind, rotation: number): void;
  onErase(gridX: number, gridY: number): void;
  onInspectAsset(
    asset: LandscapeAssetPlacement | undefined,
    position: { x: number; y: number },
  ): void;
};

const GRID_SIZE = LANDSCAPE_GRID_SIZE;
const TERRAIN_COLOURS: Record<TerrainMaterial, string> = {
  grass: "#91b56a",
  water: "#6baac3",
  sand: "#d9c58a",
  concrete: "#aeb7ba",
  asphalt: "#59636a",
  mud: "#87664d",
};

function segmentDistance(
  pointX: number,
  pointY: number,
  start: { x: number; y: number },
  end: { x: number; y: number },
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return Math.hypot(pointX - start.x, pointY - start.y);
  const t = Math.max(
    0,
    Math.min(1, ((pointX - start.x) * dx + (pointY - start.y) * dy) / lengthSquared),
  );
  return Math.hypot(pointX - (start.x + t * dx), pointY - (start.y + t * dy));
}

function hitPiece(
  pieces: TrackPlacement[],
  view: ViewTransform,
  x: number,
  y: number,
): TrackPlacement | undefined {
  return [...pieces]
    .reverse()
    .find((piece) =>
      getWorldPaths(piece).some((path) =>
        path
          .slice(1)
          .some(
            (pathPoint, index) =>
              segmentDistance(
                x,
                y,
                projectPoint(path[index], view),
                projectPoint(pathPoint, view),
              ) < 18,
          ),
      ),
    );
}

function strokePath(context: CanvasRenderingContext2D, path: Point3[], view: ViewTransform): void {
  context.beginPath();
  path.forEach((pathPoint, index) => {
    const projected = projectPoint(pathPoint, view);
    if (index === 0) context.moveTo(projected.x, projected.y);
    else context.lineTo(projected.x, projected.y);
  });
  context.stroke();
}

function drawGrid(context: CanvasRenderingContext2D, size: Size): void {
  context.fillStyle = "#e9eef2";
  context.fillRect(0, 0, size.width, size.height);
}

const point = (x: number, y: number, z = 0): Point3 => ({ x, y, z });

function drawTerrain(
  context: CanvasRenderingContext2D,
  cells: TerrainCellPlacement[],
  view: ViewTransform,
): void {
  for (const cell of cells) {
    const centreX = cell.gridX * GRID_SIZE;
    const centreY = cell.gridY * GRID_SIZE;
    const corners = [
      point(centreX - GRID_SIZE / 2, centreY - GRID_SIZE / 2),
      point(centreX + GRID_SIZE / 2, centreY - GRID_SIZE / 2),
      point(centreX + GRID_SIZE / 2, centreY + GRID_SIZE / 2),
      point(centreX - GRID_SIZE / 2, centreY + GRID_SIZE / 2),
    ].map((corner) => projectPoint(corner, view));
    context.beginPath();
    corners.forEach((corner, index) =>
      index ? context.lineTo(corner.x, corner.y) : context.moveTo(corner.x, corner.y),
    );
    context.closePath();
    context.fillStyle = TERRAIN_COLOURS[cell.material];
    context.fill();
  }
}

function drawAsset(
  context: CanvasRenderingContext2D,
  asset: LandscapeAssetPlacement,
  view: ViewTransform,
): void {
  const base = projectPoint(point(asset.x, asset.y), view);
  const scale = view.zoom;
  context.save();
  context.translate(base.x, base.y);
  context.rotate((asset.rotation / 180) * Math.PI);

  if (asset.kind === "house") {
    context.fillStyle = "#e8d6b4";
    context.strokeStyle = "#654e3d";
    context.lineWidth = 2;
    context.fillRect(-17 * scale, -25 * scale, 34 * scale, 25 * scale);
    context.strokeRect(-17 * scale, -25 * scale, 34 * scale, 25 * scale);
    context.beginPath();
    context.moveTo(-22 * scale, -25 * scale);
    context.lineTo(0, -43 * scale);
    context.lineTo(22 * scale, -25 * scale);
    context.closePath();
    context.fillStyle = "#a95743";
    context.fill();
    context.stroke();
  } else {
    const tree = asset.kind === "tree";
    if (tree) {
      context.fillStyle = "#72533d";
      context.fillRect(-3 * scale, -24 * scale, 6 * scale, 24 * scale);
    }
    context.beginPath();
    context.arc(0, (tree ? -32 : -10) * scale, (tree ? 16 : 13) * scale, 0, Math.PI * 2);
    context.fillStyle = tree ? "#397451" : "#5b8b58";
    context.fill();
    context.strokeStyle = "#315f45";
    context.lineWidth = 1.5;
    context.stroke();
  }
  context.restore();
}

function drawPiece(
  context: CanvasRenderingContext2D,
  piece: TrackPlacement,
  view: ViewTransform,
  selected: boolean,
): void {
  const paths = getWorldPaths(piece);
  const elevated = paths.flat().some(({ z }) => z > 0);

  if (elevated) {
    context.strokeStyle = "rgba(39, 55, 68, 0.28)";
    context.lineWidth = 3;
    for (const connector of getWorldConnectors(piece).filter(({ z }) => z > 0)) {
      const top = projectPoint(connector, view);
      const ground = projectPoint({ ...connector, z: 0 }, view);
      context.beginPath();
      context.moveTo(ground.x, ground.y);
      context.lineTo(top.x, top.y);
      context.stroke();
      context.fillStyle = "#92a2ae";
      context.fillRect(ground.x - 10, ground.y - 4, 20, 8);
    }
  }

  context.lineCap = "round";
  context.lineJoin = "round";
  for (const [pathIndex, path] of paths.entries()) {
    const inactiveSwitchLine =
      ["switch-straight", "switch-curved"].includes(piece.kind) && pathIndex !== (piece.route ?? 0);
    context.strokeStyle = "rgba(39, 55, 68, 0.22)";
    context.lineWidth = 32 * view.zoom;
    strokePath(context, path, view);

    context.strokeStyle = inactiveSwitchLine ? "#b9a184" : selected ? "#ffb000" : "#d4a56d";
    context.lineWidth = 27 * view.zoom;
    strokePath(context, path, view);

    context.strokeStyle = selected ? "#815600" : "#8d6948";
    context.lineWidth = 2 * view.zoom;
    strokePath(context, path, view);
  }
}

function drawOpenConnector(
  context: CanvasRenderingContext2D,
  connector: ReturnType<typeof getWorldConnectors>[number],
  view: ViewTransform,
): void {
  const projected = projectPoint(connector, view);
  const angle = (connector.heading / 180) * Math.PI;
  const outward = projectPoint(
    point(connector.x + Math.cos(angle) * 12, connector.y + Math.sin(angle) * 12, connector.z),
    view,
  );
  const dx = outward.x - projected.x;
  const dy = outward.y - projected.y;
  const length = Math.hypot(dx, dy) || 1;
  const unitX = dx / length;
  const unitY = dy / length;

  context.lineCap = "round";
  context.strokeStyle = "#8d6948";
  context.fillStyle = connector.gender === "male" ? "#d4a56d" : "#e9eef2";
  context.lineWidth = 9 * view.zoom;
  if (connector.gender === "male") {
    context.beginPath();
    context.moveTo(projected.x, projected.y);
    context.lineTo(projected.x + unitX * 8 * view.zoom, projected.y + unitY * 8 * view.zoom);
    context.stroke();
  }
  context.beginPath();
  context.arc(
    projected.x + unitX * (connector.gender === "male" ? 9 : -1) * view.zoom,
    projected.y + unitY * (connector.gender === "male" ? 9 : -1) * view.zoom,
    (connector.gender === "male" ? 5.5 : 6.5) * view.zoom,
    0,
    Math.PI * 2,
  );
  context.fill();
  context.strokeStyle = "#76583f";
  context.lineWidth = 1.5;
  context.stroke();
}

function drawTrain(
  context: CanvasRenderingContext2D,
  train: TrainPlacement,
  pieces: TrackPlacement[],
  view: ViewTransform,
  mine: boolean,
): void {
  const pose = getTrainPose(train, pieces);
  if (!pose) return;
  const projected = projectPoint({ ...pose, z: pose.z + 10 }, view);
  context.save();
  context.translate(projected.x, projected.y);
  context.rotate(((pose.heading / 180) * Math.PI) / 2);
  context.fillStyle = mine ? "#d74435" : "#3f76a1";
  context.strokeStyle = "#263e50";
  context.lineWidth = 1.5;
  context.fillRect(-12 * view.zoom, -7 * view.zoom, 24 * view.zoom, 14 * view.zoom);
  context.strokeRect(-12 * view.zoom, -7 * view.zoom, 24 * view.zoom, 14 * view.zoom);
  context.fillStyle = "#f2c84b";
  context.fillRect(2 * view.zoom, -5 * view.zoom, 7 * view.zoom, 10 * view.zoom);
  context.restore();
}

function drawScene(
  canvas: HTMLCanvasElement,
  size: Size,
  view: ViewTransform,
  pieces: TrackPlacement[],
  trains: TrainPlacement[],
  myTrain: TrainPlacement | undefined,
  terrain: TerrainCellPlacement[],
  assets: LandscapeAssetPlacement[],
  viewMode: "plan" | "ride",
  selectedId?: string,
): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(size.width * ratio);
  canvas.height = Math.round(size.height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  if (viewMode === "ride" && myTrain) {
    drawRideScene(context, size, pieces, terrain, assets, myTrain);
    return;
  }

  drawGrid(context, size);
  drawTerrain(context, terrain, view);
  drawGridLines(context, size, view);

  [...assets]
    .sort((a, b) => a.x + a.y - (b.x + b.y))
    .forEach((asset) => drawAsset(context, asset, view));

  [...pieces]
    .sort((a, b) => a.x + a.y + a.z - (b.x + b.y + b.z))
    .forEach((piece) => drawPiece(context, piece, view, piece.id === selectedId));
  for (const piece of pieces) {
    for (const connector of getOpenConnectors(piece, pieces)) {
      drawOpenConnector(context, connector, view);
    }
  }
  for (const train of trains) drawTrain(context, train, pieces, view, train.id === myTrain?.id);
}

function drawGridLines(context: CanvasRenderingContext2D, size: Size, view: ViewTransform): void {
  context.strokeStyle = "rgba(68, 86, 103, 0.1)";
  context.lineWidth = 1;
  const range = getVisibleGridRange(view, size, GRID_SIZE);
  for (let x = range.minX; x <= range.maxX; x += 1) {
    strokePath(
      context,
      [point(x * GRID_SIZE, range.minY * GRID_SIZE), point(x * GRID_SIZE, range.maxY * GRID_SIZE)],
      view,
    );
  }
  for (let y = range.minY; y <= range.maxY; y += 1) {
    strokePath(
      context,
      [point(range.minX * GRID_SIZE, y * GRID_SIZE), point(range.maxX * GRID_SIZE, y * GRID_SIZE)],
      view,
    );
  }
}

function rideProjection(
  world: Point3,
  camera: Point3 & { heading: number },
  size: Size,
): { x: number; y: number; depth: number } | undefined {
  const angle = (camera.heading / 180) * Math.PI;
  const dx = world.x - camera.x;
  const dy = world.y - camera.y;
  const depth = dx * Math.cos(angle) + dy * Math.sin(angle);
  if (depth < 6) return undefined;
  const right = -dx * Math.sin(angle) + dy * Math.cos(angle);
  const focal = Math.min(size.width, size.height) * 0.95;
  return {
    x: size.width / 2 + (right / depth) * focal,
    y: size.height * 0.46 - ((world.z - camera.z - 24) / depth) * focal,
    depth,
  };
}

function drawRideScene(
  context: CanvasRenderingContext2D,
  size: Size,
  pieces: TrackPlacement[],
  terrain: TerrainCellPlacement[],
  assets: LandscapeAssetPlacement[],
  train: TrainPlacement,
): void {
  const camera = getTrainPose(train, pieces);
  if (!camera) return;
  const horizon = size.height * 0.46;
  context.fillStyle = "#b9d8e6";
  context.fillRect(0, 0, size.width, horizon);
  context.fillStyle = "#bdc7aa";
  context.fillRect(0, horizon, size.width, size.height - horizon);

  const visibleTerrain = [...terrain].sort((a, b) => {
    const aPoint = point(a.gridX * GRID_SIZE, a.gridY * GRID_SIZE);
    const bPoint = point(b.gridX * GRID_SIZE, b.gridY * GRID_SIZE);
    return (
      Math.hypot(bPoint.x - camera.x, bPoint.y - camera.y) -
      Math.hypot(aPoint.x - camera.x, aPoint.y - camera.y)
    );
  });
  for (const cell of visibleTerrain) {
    const centreX = cell.gridX * GRID_SIZE;
    const centreY = cell.gridY * GRID_SIZE;
    const corners = [
      point(centreX - GRID_SIZE / 2, centreY - GRID_SIZE / 2),
      point(centreX + GRID_SIZE / 2, centreY - GRID_SIZE / 2),
      point(centreX + GRID_SIZE / 2, centreY + GRID_SIZE / 2),
      point(centreX - GRID_SIZE / 2, centreY + GRID_SIZE / 2),
    ].map((corner) => rideProjection(corner, camera, size));
    if (corners.some((corner) => !corner)) continue;
    context.beginPath();
    corners.forEach((corner, index) =>
      index ? context.lineTo(corner!.x, corner!.y) : context.moveTo(corner!.x, corner!.y),
    );
    context.closePath();
    context.fillStyle = TERRAIN_COLOURS[cell.material];
    context.fill();
  }

  for (const piece of pieces) {
    for (const path of getWorldPaths(piece)) {
      for (let index = 1; index < path.length; index += 1) {
        const start = rideProjection(path[index - 1], camera, size);
        const end = rideProjection(path[index], camera, size);
        if (!start || !end) continue;
        context.beginPath();
        context.moveTo(start.x, start.y);
        context.lineTo(end.x, end.y);
        context.strokeStyle = "#805f43";
        context.lineWidth = Math.max(2, Math.min(34, 900 / ((start.depth + end.depth) / 2)));
        context.stroke();
        context.strokeStyle = "#d4a56d";
        context.lineWidth *= 0.78;
        context.stroke();
      }
    }
  }

  for (const asset of assets) {
    const projected = rideProjection(point(asset.x, asset.y), camera, size);
    if (!projected) continue;
    const scale = Math.max(0.15, Math.min(1.4, 90 / projected.depth));
    drawAsset(
      context,
      { ...asset, x: 0, y: 0 },
      { originX: projected.x, originY: projected.y, zoom: scale },
    );
  }

  context.fillStyle = "rgba(28, 45, 57, 0.82)";
  context.fillRect(0, size.height - 46, size.width, 46);
  context.fillStyle = "#f7fafc";
  context.font = "600 12px Avenir Next, sans-serif";
  context.textAlign = "center";
  context.fillText("Ride along", size.width / 2, size.height - 18);
}

export function TrackCanvas({
  deferScene,
  playOnly,
  onStart,
  pieces,
  trains,
  myTrain,
  weather,
  driver,
  runningDirection,
  trainSpeed,
  trainFailure,
  terrain,
  assets,
  mode,
  viewMode,
  landscapeTool,
  selectedId,
  onSelect,
  onMove,
  onTrainMove,
  onPathMissing,
  onTrainFailure,
  onPaint,
  onPlaceAsset,
  onErase,
  onInspectAsset,
}: TrackCanvasProps) {
  const finish = useContext(FinishContext);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const interactionRef = useRef<Interaction | undefined>(undefined);
  const derailmentFocused = useRef(false);
  const [size, setSize] = useState<Size>({ width: 900, height: 700 });
  const [view, setView] = useState<ViewTransform>({ originX: 450, originY: 350, zoom: 0.9 });
  const [preview, setPreview] = useState<TrackPlacement>();

  const visiblePieces = useMemo(
    () => pieces.map((piece) => (piece.id === preview?.id ? preview : piece)),
    [pieces, preview],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let previous: Size = { width: 900, height: 700 };
    const observer = new ResizeObserver(([entry]) => {
      const next = { width: entry.contentRect.width, height: entry.contentRect.height };
      setSize(next);
      const before = previous;
      previous = next;
      setView((current) => ({
        ...current,
        originX: current.originX + (next.width - before.width) / 2,
        originY: current.originY + (next.height - before.height) / 2,
      }));
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const focusOnTrain = (train: TrainPlacement): void => {
    const pose = getTrainPose(train, pieces);
    if (!pose) return;
    derailmentFocused.current = true;
    setView((current) => {
      const focused = { ...current, zoom: Math.max(1.25, current.zoom) };
      const projected = projectPoint(pose, focused);
      return {
        ...focused,
        originX: focused.originX + size.width / 2 - projected.x,
        originY: focused.originY + size.height / 2 - projected.y,
      };
    });
  };

  useEffect(() => {
    if (!trainFailure) {
      derailmentFocused.current = false;
      return;
    }
    if (!derailmentFocused.current && myTrain) focusOnTrain(myTrain);
  }, [myTrain, pieces, size.height, size.width, trainFailure]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      setView((current) => ({
        ...current,
        zoom: Math.min(1.8, Math.max(0.35, current.zoom * factor)),
      }));
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas)
      drawScene(
        canvas,
        size,
        view,
        visiblePieces,
        trains,
        myTrain,
        terrain,
        assets,
        viewMode,
        selectedId,
      );
  }, [assets, myTrain, selectedId, size, terrain, trains, view, viewMode, visiblePieces]);

  const localPosition = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0) return;
    const position = localPosition(event);
    if (viewMode === "ride") return;
    if (mode === "landscape" && !event.altKey) {
      const cell = screenPointToGridCell(position, view, GRID_SIZE);
      if (landscapeTool.type === "terrain") {
        onPaint(cell.x, cell.y, landscapeTool.material);
        interactionRef.current = {
          type: "paint",
          pointerId: event.pointerId,
          lastCell: `${cell.x}:${cell.y}`,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      } else if (landscapeTool.type === "asset") {
        onPlaceAsset(cell.x, cell.y, landscapeTool.kind, landscapeTool.rotation);
      } else {
        onErase(cell.x, cell.y);
        interactionRef.current = {
          type: "paint",
          pointerId: event.pointerId,
          lastCell: `${cell.x}:${cell.y}`,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }
    if (mode === "landscape") {
      event.currentTarget.setPointerCapture(event.pointerId);
      interactionRef.current = {
        type: "pan",
        pointerId: event.pointerId,
        startX: position.x,
        startY: position.y,
        originX: view.originX,
        originY: view.originY,
      };
      return;
    }
    const piece = hitPiece(visiblePieces, view, position.x, position.y);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (piece) {
      onSelect(piece.id);
      if (playOnly) return;
      interactionRef.current = {
        type: "piece",
        pointerId: event.pointerId,
        startX: position.x,
        startY: position.y,
        placement: piece,
      };
      setPreview(piece);
      return;
    }

    onSelect(undefined);
    interactionRef.current = {
      type: "pan",
      pointerId: event.pointerId,
      startX: position.x,
      startY: position.y,
      originX: view.originX,
      originY: view.originY,
    };
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLCanvasElement>): void => {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    if (viewMode === "ride") {
      onInspectAsset(undefined, position);
      return;
    }
    const cell = screenPointToGridCell(position, view, GRID_SIZE);
    onInspectAsset(
      assets.find(({ x, y }) => x === cell.x * GRID_SIZE && y === cell.y * GRID_SIZE),
      position,
    );
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    const position = localPosition(event);
    if (interaction.type === "paint") {
      const cell = screenPointToGridCell(position, view, GRID_SIZE);
      const cellKey = `${cell.x}:${cell.y}`;
      if (cellKey === interaction.lastCell) return;
      interaction.lastCell = cellKey;
      if (landscapeTool.type === "terrain") onPaint(cell.x, cell.y, landscapeTool.material);
      if (landscapeTool.type === "erase") onErase(cell.x, cell.y);
      return;
    }
    const dx = position.x - interaction.startX;
    const dy = position.y - interaction.startY;
    if (interaction.type === "pan") {
      setView((current) => ({
        ...current,
        originX: interaction.originX + dx,
        originY: interaction.originY + dy,
      }));
      return;
    }

    const delta = screenDeltaToWorld(dx, dy, view.zoom);
    setPreview({
      ...interaction.placement,
      x: Math.round(interaction.placement.x + delta.x),
      y: Math.round(interaction.placement.y + delta.y),
    });
  };

  const finishPointer = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (interactionRef.current?.pointerId !== event.pointerId) return;
    if (preview) onMove(snapPlacement(preview, pieces));
    interactionRef.current = undefined;
    setPreview(undefined);
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div className="canvas-shell">
      {!deferScene && (
        <RailwayScene3D
          pieces={visiblePieces}
          trains={trains}
          myTrain={myTrain}
          weather={weather}
          driver={driver}
          runningDirection={runningDirection}
          trainSpeed={trainSpeed}
          trainFailure={trainFailure}
          onTrainMove={onTrainMove}
          onPathMissing={onPathMissing}
          onTrainFailure={(train) => {
            focusOnTrain(train);
            onTrainFailure(train);
          }}
          terrain={terrain}
          assets={assets}
          selectedId={selectedId}
          mode={mode}
          view={view}
          viewMode={viewMode}
        />
      )}
      {/* ponytail: keep the proven hit-testing layer until 3D picking is needed. */}
      <canvas
        ref={canvasRef}
        className="interaction-canvas"
        data-piece-count={pieces.length}
        data-train-count={trains.length}
        data-my-train-progress={myTrain?.progress}
        data-mode={mode}
        data-view={viewMode}
        aria-label="Track layout controls"
        onContextMenu={handleContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
      />
      {!pieces.length &&
        !assets.length &&
        !terrain.length &&
        mode === "track" &&
        viewMode === "plan" && (
          <div className="empty-canvas">
            <img alt="" src={deferScene ? undefined : picture("welcome", finish)} draggable={false} />
            <span>Your first railway</span>
            <p>Start with a village loop or pick a piece from the parts box.</p>
            <button
              type="button"
              disabled={!onStart}
              onClick={() => {
                setView({
                  originX: size.width / 2,
                  originY: size.height / 2,
                  zoom: Math.max(
                    0.35,
                    Math.min(1.35, (size.width - 36) / 480, (size.height - 120) / 320),
                  ),
                });
                onStart?.();
              }}
            >
              Build village loop
            </button>
          </div>
        )}
      {viewMode === "plan" && (
        <div className="view-hint">
          <button
            aria-label="Zoom out"
            disabled={view.zoom <= 0.35}
            onClick={() => setView({ ...view, zoom: Math.max(0.35, view.zoom - 0.1) })}
          >
            −
          </button>
          <button
            aria-label="Reset view"
            title="Reset view"
            onClick={() =>
              setView({ originX: size.width / 2, originY: size.height / 2, zoom: 0.9 })
            }
          >
            {Math.round(view.zoom * 100)}%
          </button>
          <button
            aria-label="Zoom in"
            disabled={view.zoom >= 1.8}
            onClick={() => setView({ ...view, zoom: Math.min(1.8, view.zoom + 0.1) })}
          >
            +
          </button>
        </div>
      )}
    </div>
  );
}
