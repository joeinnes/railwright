import { TrackOperations } from "./TrackOperations.js";
import { Driver } from "./driver.js";
import { DriverCab } from "./DriverCab.js";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useDb } from "jazz-tools/react";
import { app, type LandscapeAssetRow, type TerrainCellRow } from "../railway.js";
import {
  TrackCanvas,
  type LandscapeAssetKind,
  type LandscapeAssetPlacement,
  type LandscapeTool,
  type TerrainCellPlacement,
  type TerrainMaterial,
} from "./TrackCanvas.js";
import { finishes, picture, type Finish } from "./workshop.js";
import { FinishContext, SceneryModelPreview } from "./RailwayScene3D.js";
import { GalleryPage } from "./GalleryPage.js";
import { LayoutManager, LayoutNavigation } from "./LayoutManagement.js";
import { ServiceMenu } from "./ServiceMenu.js";
import { readServices } from "./gallery.js";
import { validateService, type Service } from "./services.js";
import { serviceDriver, type Weather } from "./service-drive.js";
import { PlanTrainControls } from "./PlanTrainControls.js";
import { RailwayWebMcp } from "./RailwayWebMcp.js";
import { UndoRedoControls, useRailwayHistory } from "./UndoRedoControls.js";
import { EditConflict } from "./railway-history.js";
import { type RailwayMutation } from "./railway-mutations.js";
import {
  encodeTrainDirection,
  type LocalFirstDbConfigOverrides,
  memberName,
  trackPlacementFromRow,
  trainPlacementFromRow,
  useLocalJazzWrites,
  useRailwayLayouts,
  useRailwaySceneRows,
} from "./railway-jazz.js";
import {
  TRACK_CATALOGUE,
  buildStarterLoop,
  flipSlopePlacement,
  LANDSCAPE_GRID_SIZE,
  mirrorTrackPlacement,
  placeAtOpenEnd,
  placeTrain,
  hasTrainPath,
  type TrackKind,
  type TrackDefinition,
  type TrackPlacement,
  type TrainPlacement,
  type TrainStyle,
} from "./track-model.js";

const LEVEL_HEIGHT = 48;
const TERRAIN_MATERIALS: TerrainMaterial[] = [
  "grass",
  "water",
  "sand",
  "concrete",
  "asphalt",
  "mud",
];
const SCENERY_CATEGORIES = {
  Nature: [
    { kind: "tree", label: "Tree" },
    { kind: "bush", label: "Bush" },
    { kind: "pine", label: "Pine tree" },
    { kind: "rock", label: "Rock" },
    { kind: "logs", label: "Log pile" },
    { kind: "flowers", label: "Flowers" },
    { kind: "mushrooms", label: "Mushrooms" },
    { kind: "cactus", label: "Cactus" },
    { kind: "campfire", label: "Campfire" },
    { kind: "pumpkin", label: "Pumpkin" },
    { kind: "large-bush", label: "Large bush" },
    { kind: "carrots", label: "Carrots" },
    { kind: "melon", label: "Melon" },
    { kind: "bamboo", label: "Bamboo" },
    { kind: "purple-flowers", label: "Purple flowers" },
  ],
  Residential: [
    { kind: "house", label: "House" },
    { kind: "cottage", label: "Cottage" },
    { kind: "townhouse", label: "Townhouse" },
    { kind: "large-house", label: "Large house" },
    { kind: "family-house", label: "Family house" },
    { kind: "two-storey-house", label: "Two-storey house" },
    { kind: "apartment-block", label: "Apartment block" },
    { kind: "bungalow", label: "Bungalow" },
  ],
  Commercial: [
    { kind: "shop", label: "Shop row" },
    { kind: "office", label: "Office" },
    { kind: "shopfront", label: "Shopfront" },
    { kind: "office-block", label: "Office block" },
    { kind: "skyscraper", label: "Skyscraper" },
    { kind: "kiosk", label: "Kiosk" },
    { kind: "corner-shop", label: "Corner shop" },
    { kind: "retail-block", label: "Retail block" },
  ],
  Industrial: [
    { kind: "factory", label: "Factory" },
    { kind: "warehouse", label: "Warehouse" },
    { kind: "industrial-unit", label: "Industrial unit" },
    { kind: "works", label: "Works" },
    { kind: "tank", label: "Storage tank" },
    { kind: "factory-complex", label: "Factory complex" },
    { kind: "industrial-tower", label: "Industrial tower" },
    { kind: "cooling-tower", label: "Cooling tower" },
  ],
  Other: [
    { kind: "planter", label: "Planter" },
    { kind: "parasol", label: "Parasol" },
    { kind: "tent", label: "Tent" },
    { kind: "sign", label: "Sign" },
    { kind: "stump", label: "Tree stump" },
    { kind: "lighthouse", label: "Lighthouse" },
  ],
} satisfies Record<string, { kind: LandscapeAssetKind; label: string }[]>;
type SceneryCategory = keyof typeof SCENERY_CATEGORIES;
const SCENERY_CATEGORY_NAMES = Object.keys(SCENERY_CATEGORIES) as SceneryCategory[];
const LANDSCAPE_ASSETS = Object.values(SCENERY_CATEGORIES).flat();
const LANDSCAPE_ASSET_KINDS = LANDSCAPE_ASSETS.map(({ kind }) => kind);
const TRAIN_STYLES: { value: TrainStyle; label: string }[] = [
  { value: "classic", label: "Classic steam" },
  { value: "freight", label: "Freight diesel" },
  { value: "city", label: "City electric" },
  { value: "passenger", label: "Passenger train" },
  { value: "bullet", label: "Bullet train" },
  { value: "tram", label: "Modern tram" },
];
function asTerrain(row: TerrainCellRow): TerrainCellPlacement | undefined {
  if (!TERRAIN_MATERIALS.includes(row.material as TerrainMaterial)) return undefined;
  return {
    id: row.id,
    gridX: row.grid_x,
    gridY: row.grid_y,
    material: row.material as TerrainMaterial,
  };
}

function asAsset(row: LandscapeAssetRow): LandscapeAssetPlacement | undefined {
  if (!LANDSCAPE_ASSETS.some(({ kind }) => kind === row.kind)) return undefined;
  return {
    id: row.id,
    kind: row.kind as LandscapeAssetKind,
    x: row.x,
    y: row.y,
    rotation: row.rotation,
    ownerId: row.owner_id,
  };
}

type TrackGroup = TrackDefinition["group"];
const TRACK_GROUPS: TrackGroup[] = ["Straights", "Curves", "Junctions", "Levels"];
const canMirrorTrack = (definition: TrackDefinition): boolean =>
  definition.kind !== "turntable" && definition.paths.flat().some(({ y }) => Math.abs(y) > 0.01);

function TrackPreview({ definition }: { definition: TrackDefinition }) {
  const paths = definition.kind === "turntable" ? definition.paths.slice(0, 1) : definition.paths;
  return (
    <svg
      className="track-preview"
      data-testid="track-preview"
      data-track-kind={definition.kind}
      viewBox="-160 -125 320 250"
      role="img"
      aria-label={`${definition.label} preview`}
    >
      <g transform="rotate(-18) scale(1 -.85)">
        {definition.kind === "turntable" && (
          <circle cx="0" cy="0" r="72" fill="#a87542" stroke="#68472f" strokeWidth="6" />
        )}
        {paths.map((path, index) => {
          const points = path.map(({ x, y }) => `${x},${y}`).join(" ");
          return (
            <g key={index}>
              <polyline
                points={points}
                fill="none"
                stroke="#ae7039"
                strokeWidth="45"
                transform="translate(0 -7)"
              />
              <polyline points={points} fill="none" stroke="#efbe80" strokeWidth="42" />
              <polyline points={points} fill="none" stroke="#a56a39" strokeWidth="24" />
              <polyline points={points} fill="none" stroke="#f4ce98" strokeWidth="15" />
            </g>
          );
        })}
        {definition.connectors.map((connector, index) => (
          <circle
            key={index}
            cx={connector.x}
            cy={connector.y}
            r="9"
            fill={connector.gender === "male" ? "#c99053" : "#f7f9fa"}
            stroke="#68472f"
            strokeWidth="4"
          />
        ))}
      </g>
    </svg>
  );
}

export function Planner({ config }: { config?: LocalFirstDbConfigOverrides } = {}) {
  const db = useDb();
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const change = () => setHash(window.location.hash);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const inGallery = /^#gallery(\/|$)/.test(hash);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>();
  const [finish, setFinish] = useState<Finish>(() => {
    const value = localStorage.getItem("railwright.finish");
    return value === "night" || value === "country" ? value : "wood";
  });
  const [copied, setCopied] = useState(false);
  const { save: trackLocalSave, reportError, error } = useLocalJazzWrites();
  const railwayLayouts = useRailwayLayouts(
    trackLocalSave,
    reportError,
    confirmDeleteId !== undefined,
  );
  const {
    ownerId,
    layouts,
    activeLayoutId,
    activeLayout,
    setActiveLayoutId,
    members: memberRows,
    currentMember,
    presentMembers,
  } = railwayLayouts;
  const [selectedId, setSelectedId] = useState<string>();
  const [layoutManagerOpen, setLayoutManagerOpen] = useState(false);
  const [mode, setMode] = useState<"track" | "landscape">("track");
  const [viewMode, setViewMode] = useState<"plan" | "ride">("plan");
  const [planPartsOpen, setPlanPartsOpen] = useState(true);
  const [ridePartsOpen, setRidePartsOpen] = useState(false);
  const partsOpen = viewMode === "ride" ? ridePartsOpen : planPartsOpen;
  const setPartsOpen = viewMode === "ride" ? setRidePartsOpen : setPlanPartsOpen;
  const [trainFailure, setTrainFailure] = useState<"derailed">();
  const [landscapeTool, setLandscapeTool] = useState<LandscapeTool>({
    type: "terrain",
    material: "grass",
  });
  const [sceneryRotation, setSceneryRotation] = useState(0);
  const [sceneryCategory, setSceneryCategory] = useState<SceneryCategory>("Nature");
  const [trackGroup, setTrackGroup] = useState<TrackGroup>("Straights");
  const [placementMirrored, setPlacementMirrored] = useState(false);
  const [placementFlipped, setPlacementFlipped] = useState(false);
  const [inspectedAsset, setInspectedAsset] = useState<{
    assetId: string;
    x: number;
    y: number;
  }>();
  const [pendingTrainMotion, setPendingTrainMotion] = useState<{
    trainId: string;
    speed: number;
    direction: 1 | -1;
  }>();
  const derailedTrain = useRef<TrainPlacement | undefined>(undefined);
  const {
    ready: sceneReady,
    pieces: pieceRows,
    trains: trainRows,
    terrain: terrainRows,
    assets: assetRows,
  } = useRailwaySceneRows(activeLayoutId, reportError);
  useEffect(() => {
    setViewMode("plan");
    setTrainFailure(undefined);
    derailedTrain.current = undefined;
    setPendingTrainMotion(undefined);
  }, [activeLayoutId]);

  const pieces = useMemo(
    () =>
      pieceRows
        .map(trackPlacementFromRow)
        .filter((piece): piece is TrackPlacement => Boolean(piece)),
    [pieceRows],
  );
  const selected = pieces.find(({ id }) => id === selectedId);
  const trains = useMemo(() => trainRows.map(trainPlacementFromRow), [trainRows]);
  const myTrain = trains.find(({ ownerId: trainOwnerId }) => trainOwnerId === ownerId);
  const [livePathMissing, setLivePathMissing] = useState(false);
  const [weather, setWeather] = useState<Weather>("clear");
  const services = useMemo(() => readServices(activeLayout?.services), [activeLayout?.services]);
  const [pendingService, setPendingService] = useState<{layout: string; driver: Driver}>();
  const [cab, setCab] = useState<Driver>();
  const driver = viewMode === "ride" && !inGallery && myTrain && cab?.train.id === myTrain.id ? cab : undefined;
  useEffect(() => { if (!driver) setCab(undefined); }, [driver]);
  useEffect(() => {
    if (!pendingService) return;
    const {layout, driver: next} = pendingService;
    if (layout !== activeLayoutId || inGallery) {
      next.mute();
      setPendingService(undefined);
    } else if (myTrain?.id === next.train.id && myTrain.pieceId === next.train.pieceId && !myTrain.speed && !myTrain.derailed) {
      setCab(next);
      setViewMode("ride");
      setRidePartsOpen(false);
      setPendingService(undefined);
    }
  }, [pendingService, activeLayoutId, myTrain, inGallery]);
  const trainReady = myTrain && hasTrainPath(myTrain, pieces) && !livePathMissing;
  useEffect(() => {
    if (!trainReady) setViewMode("plan");
  }, [trainReady]);
  const optimisticMotion =
    pendingTrainMotion?.trainId === myTrain?.id ? pendingTrainMotion : undefined;
  const trainSpeed = optimisticMotion?.speed ?? myTrain?.speed ?? 0;
  const trainDirection = optimisticMotion?.direction ?? myTrain?.runningDirection ?? 1;
  const runningDirection = trainSpeed > 0 ? trainDirection : undefined;
  useEffect(() => {
    if (
      optimisticMotion &&
      myTrain?.speed === optimisticMotion.speed &&
      myTrain.runningDirection === optimisticMotion.direction
    ) {
      setPendingTrainMotion(undefined);
    }
  }, [myTrain?.runningDirection, myTrain?.speed, optimisticMotion]);
  const terrain = useMemo(
    () => terrainRows.map(asTerrain).filter((cell): cell is TerrainCellPlacement => Boolean(cell)),
    [terrainRows],
  );
  const assets = useMemo(
    () =>
      assetRows.map(asAsset).filter((asset): asset is LandscapeAssetPlacement => Boolean(asset)),
    [assetRows],
  );
  const inspectedAssetRow = assets.find(({ id }) => id === inspectedAsset?.assetId);
  const inspectedMember = memberRows.find(({ user_id }) => user_id === inspectedAssetRow?.ownerId);

  const selectLayout = (layoutId: string): void => {
    setActiveLayoutId(layoutId);
    setSelectedId(undefined);
  };

  const updateProfile = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!currentMember) return;
    const displayName = String(new FormData(event.currentTarget).get("displayName") ?? "").trim();
    if (!displayName || displayName === currentMember.display_name) return;
    railwayLayouts.updateProfile(displayName);
  };

  const deleteLayout = (layoutId: string): void => {
    const layout = layouts.find(({ id }) => id === layoutId);
    if (!layout || layout.owner_id !== ownerId || layouts.length === 1) return;
    if (confirmDeleteId !== layoutId) {
      setConfirmDeleteId(layoutId);
      return;
    }
    railwayLayouts.removeLayout(layoutId).then(() => setConfirmDeleteId(undefined));
  };

  const history = useRailwayHistory(
    db, activeLayoutId, activeLayout?.join_code, ownerId, sceneReady && !layoutManagerOpen && !inGallery,
    reportError, setSelectedId,
  );
  const mutateRailway = (mutations: RailwayMutation[], selectCreated = false): void => {
    history.run({ mutations }, selectCreated);
  };

  const addPiece = (kind: TrackKind): void => {
    if (!activeLayoutId || !activeLayout?.join_code || !ownerId) return;
    history.run(
      {
        mutations: [],
        placeTrack(pieces) {
          const snapped = placeAtOpenEnd(kind, pieces, selectedId);
          const definition = TRACK_CATALOGUE.find((candidate) => candidate.kind === kind)!;
          let placement =
            placementMirrored && canMirrorTrack(definition)
              ? mirrorTrackPlacement(snapped, [...pieces, snapped])
              : snapped;
          if (placementFlipped && definition.paths.flat().some(({ z }) => z > 0)) {
            placement = flipSlopePlacement(placement, [...pieces, placement]);
          }
          const { id: _id, ...newPlacement } = placement;
          return newPlacement;
        },
      },
      true,
    );
  };

  const updatePiece = (placement: TrackPlacement): void => {
    mutateRailway([{ type: "updateTrack", placement }]);
  };

  const transformSelected = (changes: Partial<TrackPlacement>): void => {
    if (selected) updatePiece({ ...selected, ...changes });
  };

  const mirrorSelected = (): void => {
    if (!selected) return;
    const mirrored = mirrorTrackPlacement(selected, pieces);
    setPlacementMirrored(Boolean(mirrored.mirrored));
    updatePiece(mirrored);
  };

  const flipSlopeSelected = (): void => {
    if (!selected) return;
    const flipped = flipSlopePlacement(selected, pieces);
    setPlacementFlipped(Boolean(flipped.flipped));
    updatePiece(flipped);
  };

  const deleteSelected = (): void => {
    if (!selectedId) return;
    mutateRailway([{ type: "removeTrack", id: selectedId }]);
    setSelectedId(undefined);
  };

  const placeMyTrain = (): void => {
    if (!activeLayoutId || !activeLayout?.join_code || !ownerId || !pieces.length) return;
    const rememberedPlacement = trainFailure ? derailedTrain.current : undefined;
    setTrainFailure(undefined);
    const piece = selected ?? pieces[0];
    const placement =
      rememberedPlacement && hasTrainPath(rememberedPlacement, pieces)
        ? rememberedPlacement
        : placeTrain(piece);
    derailedTrain.current = undefined;
    setPendingTrainMotion(undefined);
    if (myTrain) {
      const changes = {
        track_piece_id: placement.pieceId,
        path_index: placement.pathIndex,
        progress: Math.round(placement.progress * 1000),
        direction: encodeTrainDirection(
          placement.direction,
          myTrain.style ?? "classic",
          0,
          placement.runningDirection,
        ),
      };
      const updated = db.update(app.trains, myTrain.id, changes);
      trackLocalSave(updated);
    } else {
      const created = db.insert(app.trains, {
        layoutId: activeLayoutId,
        join_code: activeLayout.join_code,
        track_piece_id: placement.pieceId,
        path_index: placement.pathIndex,
        progress: Math.round(placement.progress * 1000),
        direction: encodeTrainDirection(placement.direction, "classic"),
        owner_id: ownerId,
      });
      trackLocalSave(created);
    }
  };

  const saveServices = activeLayout && activeLayout.owner_id === ownerId
    ? async (next: Service[]) => {
        if (next.length > 12 || new Set(next.map(s => s.id)).size !== next.length)
          throw new Error("Use up to 12 distinct services.");
        for (const service of next) {
          // A track edit can break an existing route. Allow owners to repair them one at a time.
          if (services.some(old => JSON.stringify(old) === JSON.stringify(service))) continue;
          const problem = validateService(service, pieces);
          if (problem) throw new Error(problem);
        }
        await db.update(app.layouts, activeLayout.id, { services: JSON.stringify(next) }).wait({tier:"local"});
      }
    : undefined;

  const startService = (service: Service) => {
    if (!activeLayout || !ownerId || pendingService) return;
    const next = serviceDriver(service, pieces, myTrain);
    const placement = next.train;
    const position = {
      track_piece_id: placement.pieceId, path_index: placement.pathIndex, progress: 500,
      direction: encodeTrainDirection(placement.direction, placement.style ?? "classic", 0, 1, false),
    };
    const write = myTrain ? db.update(app.trains, myTrain.id, position) :
      db.insert(app.trains, { ...position, layoutId: activeLayout.id, join_code: activeLayout.join_code, owner_id: ownerId });
    if (write.value) placement.id = write.value.id;
    setPendingTrainMotion(undefined);
    setTrainFailure(undefined);
    setPendingService({layout: activeLayout.id, driver: next});
    void write.wait({tier:"local"}).catch(reason => {
      next.mute();
      setPendingService(undefined);
      reportError(reason);
    });
  };

  const setTrainStyle = (style: TrainStyle): void => {
    if (myTrain) {
      trackLocalSave(
        db.update(app.trains, myTrain.id, {
          direction: encodeTrainDirection(
            myTrain.direction,
            style,
            myTrain.speed,
            myTrain.runningDirection,
            myTrain.derailed,
          ),
        }),
      );
    }
  };

  const checkpointTrain = (
    train: TrainPlacement,
    speed = trainSpeed,
    direction = trainDirection,
    derailed = myTrain?.derailed ?? false,
  ): void => {
    trackLocalSave(
      db.update(app.trains, train.id, {
        track_piece_id: train.pieceId,
        path_index: train.pathIndex,
        progress: Math.round(train.progress * 1000),
        direction: encodeTrainDirection(
          train.direction,
          myTrain?.style ?? train.style ?? "classic",
          speed,
          direction,
          derailed,
        ),
      }),
    );
  };

  const setTrainMotion = (speed: number, direction = trainDirection): void => {
    if (!myTrain) return;
    setTrainFailure(undefined);
    setPendingTrainMotion({ trainId: myTrain.id, speed, direction });
    trackLocalSave(
      db.update(app.trains, myTrain.id, {
        direction: encodeTrainDirection(
          myTrain.direction,
          myTrain.style ?? "classic",
          speed,
          direction,
        ),
      }),
    );
  };

  const chooseSelectedRoute = (route: number): void => {
    if (!selected) return;
    const placement = { ...selected, route };
    if (selected.kind !== "turntable" || !trainReady || myTrain?.pieceId !== selected.id) {
      updatePiece(placement);
      return;
    }
    // Publish the train path only after its turntable route is locally saved.
    history.run({ mutations: [{ type: "updateTrack", placement }] }, false, () => {
      const wrapped = Math.abs(route - (selected.route ?? 0)) === 3;
      checkpointTrain({
        ...myTrain,
        pathIndex: route,
        progress: wrapped ? 1 - myTrain.progress : myTrain.progress,
        direction: wrapped ? (myTrain.direction === 1 ? -1 : 1) : myTrain.direction,
      });
    });
  };

  const paintTerrain = (gridX: number, gridY: number, material: TerrainMaterial): void => {
    history.run({ mutations: [], paint: { gridX, gridY, material } });
  };

  const placeLandscapeAsset = (
    gridX: number,
    gridY: number,
    kind: LandscapeAssetKind,
    rotation: number,
  ): void => {
    if (!activeLayoutId || !activeLayout?.join_code || !ownerId) return;
    mutateRailway([{ type: "upsertAsset", gridX, gridY, kind, rotation }]);
  };

  const eraseLandscape = (gridX: number, gridY: number): void => {
    const assetsInCell = assets.filter(
      (row) => row.x === gridX * LANDSCAPE_GRID_SIZE && row.y === gridY * LANDSCAPE_GRID_SIZE,
    );
    history.run({
      mutations: assetsInCell.map(({ id }) => ({ type: "removeAsset", id })),
      paint: { gridX, gridY, material: "empty" },
    });
  };

  const inviteLink =
    activeLayout?.join_code && activeLayoutId
      ? `${window.location.origin}${window.location.pathname}#join=${encodeURIComponent(activeLayoutId)}:${encodeURIComponent(activeLayout.join_code)}`
      : "Preparing invite…";

  const copyInvite = (): void => {
    if (!activeLayout?.join_code) return;
    navigator.clipboard
      .writeText(inviteLink)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(reportError);
  };

  const selectedDefinition = selected
    ? TRACK_CATALOGUE.find(({ kind }) => kind === selected.kind)
    : undefined;
  const selectedIsSlope = Boolean(selectedDefinition?.paths.flat().some(({ z }) => z > 0));
  const selectedCanFlipSlope = Boolean(
    selected &&
    selectedIsSlope &&
    flipSlopePlacement(selected, pieces).flipped !== selected.flipped,
  );
  const selectedCanMirror = selectedDefinition ? canMirrorTrack(selectedDefinition) : false;
  const selectedLabel =
    selected && selectedDefinition
      ? selectedIsSlope && selected.flipped
        ? selectedDefinition.label.replace("Ascending", "Descending")
        : selectedDefinition.label
      : "Select a piece";
  const selectedRouteLabels = selectedDefinition?.routeLabels;

  if (inGallery) {
    return (
      <FinishContext.Provider value={finish}>
        <GalleryPage
          key={hash}
          layout={activeLayout}
          ownerId={ownerId}
          scene={{ pieces, terrain, assets, services }}
          ready={sceneReady}
          onFork={selectLayout}
          editionId={hash.slice("#gallery/".length)}
          scenery={LANDSCAPE_ASSET_KINDS}
          materials={TERRAIN_MATERIALS}
        />
      </FinishContext.Provider>
    );
  }
  return (
    <FinishContext.Provider value={finish}>
      <main data-finish={finish} className="planner" data-parts-open={partsOpen} data-testid="planner">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 42 42" width="38" aria-hidden="true">
                <path fill="currentColor" d="M5 10h15v3h-2v8h8v-6h-2v-3h9v3h-2v6q5 1 5 7H6V13H5Z" />
                <path fill="var(--pine)" d="M9 14h6v6H9z" />
                <circle cx="13" cy="31" r="4" fill="currentColor" />
                <circle cx="29" cy="31" r="4" fill="currentColor" />
              </svg>
            </span>
            <div>
              <h1>Railwright</h1>
              <p>Model railway studio</p>
            </div>
          </div>

          <LayoutNavigation
            layouts={layouts}
            activeLayoutId={activeLayoutId}
            ownerId={ownerId}
            onSelect={selectLayout}
            onShare={() => setPartsOpen(true)}
            onManage={() => setLayoutManagerOpen(true)}
            onCreate={(name) => {
              railwayLayouts.createLayout(name);
              setSelectedId(undefined);
            }}
          />
        </header>

        {layoutManagerOpen && (
          <LayoutManager
            layouts={layouts}
            activeLayoutId={activeLayoutId}
            ownerId={ownerId}
            onSelect={selectLayout}
            confirmDeleteId={confirmDeleteId}
            onClose={() => {
              setLayoutManagerOpen(false);
              setConfirmDeleteId(undefined);
            }}
            onRename={railwayLayouts.renameLayout}
            onDelete={deleteLayout}
          />
        )}

        <section className="workspace">
          <div className="canvas-region">
            <TrackCanvas
              key={activeLayoutId}
              deferScene={!activeLayoutId}
              onStart={
                sceneReady &&
                activeLayout?.join_code &&
                ownerId &&
                !pieces.length &&
                !assets.length &&
                !terrain.length
                  ? () => {
                      const mutations: RailwayMutation[] = buildStarterLoop().map((placement) => ({
                        type: "addTrack",
                        placement,
                      }));
                      mutations.push(
                        { type: "upsertAsset", kind: "house", gridX: 0, gridY: 0, rotation: 0 },
                        { type: "upsertAsset", kind: "pine", gridX: -1, gridY: 0, rotation: 0 },
                        { type: "upsertAsset", kind: "tree", gridX: 1, gridY: 0, rotation: 0 },
                      );
                      mutateRailway(mutations);
                    }
                  : undefined
              }
              pieces={pieces}
              trains={trains}
              myTrain={myTrain}
              weather={weather}
              driver={driver}
              runningDirection={runningDirection}
              trainSpeed={trainSpeed}
              trainFailure={trainFailure}
              terrain={terrain}
              assets={assets}
              mode={mode}
              viewMode={viewMode}
              landscapeTool={landscapeTool}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onMove={updatePiece}
              onTrainMove={pendingService ? () => {} : driver ? (train) => checkpointTrain(train, 0, 1, false) : checkpointTrain}
              onPathMissing={setLivePathMissing}
              onTrainFailure={(train) => {
                derailedTrain.current = train;
                checkpointTrain(train, 0, train.runningDirection ?? trainDirection, true);
                setTrainFailure("derailed");
                setViewMode("plan");
              }}
              onPaint={paintTerrain}
              onPlaceAsset={placeLandscapeAsset}
              onErase={eraseLandscape}
              onInspectAsset={(asset, position) =>
                setInspectedAsset(
                  asset ? { assetId: asset.id, x: position.x, y: position.y } : undefined,
                )
              }
            />

            {inspectedAsset && inspectedAssetRow && (
              <div
                className="asset-attribution"
                data-testid="asset-attribution"
                role="status"
                style={{ left: inspectedAsset.x, top: inspectedAsset.y }}
              >
                <span>Placed by </span>
                <strong>
                  {inspectedMember
                    ? memberName(inspectedMember)
                    : inspectedAssetRow.ownerId === activeLayout?.owner_id
                      ? "Layout owner"
                      : "Another builder"}
                </strong>
                <button
                  type="button"
                  aria-label="Close asset details"
                  onClick={() => setInspectedAsset(undefined)}
                >
                  ×
                </button>
              </div>
            )}

            <div className="mode-switch" aria-label="Planner mode">
              <button
                type="button"
                aria-label="Track mode"
                aria-pressed={mode === "track"}
                onClick={() => {
                  setMode("track");
                  setViewMode("plan");
                }}
              >
                Track
              </button>
              <button
                type="button"
                aria-label="Landscape mode"
                aria-pressed={mode === "landscape"}
                onClick={() => {
                  setMode("landscape");
                  setViewMode("plan");
                  setSelectedId(undefined);
                }}
              >
                Landscape
              </button>
              <UndoRedoControls {...history} />
            </div>

            <div className="train-toolbar" aria-label="Train controls">
              <button
                type="button"
                aria-label="Place train"
                disabled={!pieces.length}
                onClick={placeMyTrain}
              >
                {myTrain ? "Re-place train" : "Place train"}
              </button>
              <select
                aria-label="Train type"
                value={myTrain?.style ?? "classic"}
                disabled={!myTrain}
                onChange={(event) => setTrainStyle(event.currentTarget.value as TrainStyle)}
              >
                {TRAIN_STYLES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {viewMode === "ride" ? (
                <button type="button" aria-label="Plan view" onClick={() => setViewMode("plan")}>
                  Plan view
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Ride along"
                  disabled={!trainReady}
                  onClick={() => {
                    setRidePartsOpen(false);
                    setViewMode("ride");
                  }}
                >
                  Ride along
                </button>
              )}
              {viewMode === "plan" && trainReady && (
                <PlanTrainControls speed={trainSpeed} onSpeedChange={setTrainMotion} />
              )}
            </div>
            {activeLayout && sceneReady && viewMode === "plan" && (
              <div className="service-launch">
                <ServiceMenu key={activeLayout.id} scope={activeLayout.id} services={services}
                  pieces={pieces} save={saveServices} start={startService} />
              </div>
            )}
            {driver ? (
              <DriverCab driver={driver} scope={activeLayoutId!} weather={weather} setWeather={setWeather} pieces={pieces} exit={() => {
                if (hasTrainPath(driver.train, pieces)) checkpointTrain(driver.train, 0, 1, false);
                setCab(undefined);
              }} />
            ) : viewMode === "ride" && (
              <>
                <button className="driver-entry" onClick={() => {
                  if (!myTrain) return;
                  if (trainSpeed) { setTrainMotion(0); return; }
                  const next = new Driver(myTrain, pieces);
                  next.enable();
                  setCab(next);
                  setTrainFailure(undefined);
                  setRidePartsOpen(false);
                }}>{trainSpeed ? "Stop for cab" : "Driver mode"}</button>
                <div className="train-throttle">
                  <button
                    type="button"
                    className="train-turn-around"
                    aria-label="Turn around"
                    disabled={!trainReady}
                    onClick={() => setTrainMotion(trainSpeed, trainDirection === 1 ? -1 : 1)}
                  >
                    Turn around
                  </button>
                  <span className="train-throttle-title">Throttle</span>
                  <output>{trainSpeed} / 5</output>
                  <span className="train-throttle-control">
                    <input
                      type="range"
                      aria-label="Train throttle"
                      aria-valuetext={`Speed ${trainSpeed} of 5`}
                      min="0"
                      max="5"
                      step="1"
                      value={trainSpeed}
                      onChange={(event) => {
                        setTrainMotion(Number(event.currentTarget.value));
                      }}
                    />
                    <span className="train-throttle-ticks" aria-hidden="true">
                      {[5, 4, 3, 2, 1, 0].map((speed) => (
                        <span key={speed}>{speed}</span>
                      ))}
                    </span>
                  </span>
                </div>
              </>
            )}
            {myTrain && !trainReady && (
              <div className="train-failure" role="status">
                Train track missing. Restore it or {pieces.length ? "re-place your train" : "add track to re-place your train"}.
              </div>
            )}
            {trainReady && trainFailure === "derailed" && (
              <div className="train-failure" role="alert">
                💥 Train derailed! Lower the speed or re-place it to try again.
              </div>
            )}

            {mode === "track" ? (
              <div className="piece-toolbar" aria-label="Selected piece controls">
                {selected && (
                  <TrackOperations key={selected.id} piece={selected}
                    save={operations => history.run({ operations, mutations: [] }, false)} />
                )}
                <span data-testid="selected-piece-label">{selectedLabel}</span>
                {selected?.kind !== "turntable" && (
                  <button
                    type="button"
                    disabled={!selected}
                    onClick={() =>
                      transformSelected({ rotation: ((selected?.rotation ?? 0) + 45) % 360 })
                    }
                  >
                    Rotate 45°
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Mirror track piece"
                  aria-pressed={Boolean(selected?.mirrored)}
                  disabled={!selected || !selectedCanMirror}
                  onClick={mirrorSelected}
                >
                  Flip left/right
                </button>
                <button
                  type="button"
                  aria-label="Flip slope"
                  aria-pressed={Boolean(selected?.flipped)}
                  disabled={!selectedCanFlipSlope}
                  onClick={flipSlopeSelected}
                >
                  {selected?.flipped ? "Ascend" : "Descend"}
                </button>
                {selected?.kind === "turntable" ? (
                  <span className="route-controls">
                    <button
                      type="button"
                      aria-label="Rotate turntable anticlockwise"
                      disabled={Boolean(runningDirection)}
                      onClick={() => chooseSelectedRoute(((selected.route ?? 0) + 3) % 4)}
                    >
                      Anticlockwise
                    </button>
                    <button
                      type="button"
                      aria-label="Rotate turntable clockwise"
                      disabled={Boolean(runningDirection)}
                      onClick={() => chooseSelectedRoute(((selected.route ?? 0) + 1) % 4)}
                    >
                      Clockwise
                    </button>
                  </span>
                ) : selected && selectedRouteLabels ? (
                  <span className="route-controls">
                    {selectedRouteLabels.map((label, route) => (
                      <button
                        key={label}
                        type="button"
                        aria-label={
                          label === "Main"
                            ? "Choose main line"
                            : label === "Branch"
                              ? "Choose branch line"
                              : `Choose ${label.toLowerCase()} route`
                        }
                        aria-pressed={(selected.route ?? 0) === route}
                        onClick={() => chooseSelectedRoute(route)}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label="Swap connector polarity"
                      aria-pressed={Boolean(selected?.polaritySwapped)}
                      onClick={() =>
                        transformSelected({ polaritySwapped: !selected?.polaritySwapped })
                      }
                    >
                      Swap polarity
                    </button>
                  </span>
                ) : null}
                <button
                  type="button"
                  disabled={!selected}
                  onClick={() => transformSelected({ z: (selected?.z ?? 0) + LEVEL_HEIGHT })}
                >
                  Raise level
                </button>
                <button
                  type="button"
                  disabled={!selected || selected.z <= 0}
                  onClick={() =>
                    transformSelected({ z: Math.max(0, (selected?.z ?? 0) - LEVEL_HEIGHT) })
                  }
                >
                  Lower level
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={!selected}
                  onClick={deleteSelected}
                >
                  Remove
                </button>
              </div>
            ) : (
              <div className="piece-toolbar scenery-toolbar" aria-label="Scenery controls">
                <span>
                  {landscapeTool.type === "asset"
                    ? LANDSCAPE_ASSETS.find(({ kind }) => kind === landscapeTool.kind)?.label
                    : "Scenery angle"}
                </span>
                <button
                  type="button"
                  aria-label="Rotate scenery clockwise"
                  onClick={() => {
                    const rotation = (sceneryRotation + 45) % 360;
                    setSceneryRotation(rotation);
                    if (landscapeTool.type === "asset") {
                      setLandscapeTool({ ...landscapeTool, rotation });
                    }
                  }}
                >
                  Rotate 45°
                </button>
                <b data-testid="scenery-rotation">{sceneryRotation}°</b>
              </div>
            )}
          </div>

          <button
            type="button"
            className="parts-toggle"
            aria-controls="parts-box"
            aria-expanded={partsOpen}
            onClick={() => setPartsOpen(!partsOpen)}
          >
            {partsOpen ? "Hide parts" : "Show parts"}
          </button>
          <aside id="parts-box" className="parts-box">
            <label className="finish">
              Set
              <select
                aria-label="Railway set"
                value={finish}
                onChange={(event) => {
                  const value = event.target.value as Finish;
                  setFinish(value);
                  localStorage.setItem("railwright.finish", value);
                }}
              >
                {Object.entries(finishes).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <div className="parts-heading">
              <div>
                <p>Parts box</p>
                <h2>{mode === "track" ? "Track" : "Landscape"}</h2>
              </div>
              <span>
                {mode === "track"
                  ? `${TRACK_CATALOGUE.length} shapes`
                  : `${TERRAIN_MATERIALS.length + LANDSCAPE_ASSETS.length + 1} tools`}
              </span>
            </div>
            {mode === "track" ? (
              <>
                <p className="parts-intro">Choose a piece to snap it to the open end.</p>
                <div className="track-tabs" role="tablist" aria-label="Track categories">
                  {TRACK_GROUPS.map((group) => (
                    <button
                      type="button"
                      role="tab"
                      key={group}
                      data-testid="track-category"
                      aria-selected={trackGroup === group}
                      onClick={() => setTrackGroup(group)}
                    >
                      {group}
                    </button>
                  ))}
                </div>
                <section className="parts-group">
                  <h3>
                    {trackGroup} · {pieces.length} placed
                  </h3>
                  <div className="part-list">
                    {TRACK_CATALOGUE.filter((definition) => definition.group === trackGroup).map(
                      (definition) => (
                        <button
                          type="button"
                          className="part"
                          key={definition.kind}
                          aria-label={`Add ${definition.label} track`}
                          onClick={() => addPiece(definition.kind)}
                        >
                          <TrackPreview definition={definition} />
                          <span>
                            <strong>{definition.label}</strong>
                            <small>{definition.description}</small>
                          </span>
                          <b aria-hidden="true">+</b>
                        </button>
                      ),
                    )}
                  </div>
                </section>
              </>
            ) : (
              <>
                <p className="parts-intro">Choose a surface to paint or a model to place.</p>
                <section className="parts-group landscape-tools">
                  <h3>Ground</h3>
                  <div className="material-grid">
                    {TERRAIN_MATERIALS.map((material) => (
                      <button
                        type="button"
                        key={material}
                        data-testid="landscape-material"
                        className={`material ${material}`}
                        aria-pressed={
                          landscapeTool.type === "terrain" && landscapeTool.material === material
                        }
                        onClick={() => setLandscapeTool({ type: "terrain", material })}
                      >
                        <span aria-hidden="true" />
                        {material}
                      </button>
                    ))}
                  </div>
                </section>
                <section className="parts-group landscape-tools">
                  <div className="scenery-heading">
                    <h3>Scenery</h3>
                    {landscapeTool.type === "asset" && (
                      <SceneryModelPreview kind={landscapeTool.kind} />
                    )}
                  </div>
                  <div className="scenery-tabs" role="tablist" aria-label="Scenery categories">
                    {SCENERY_CATEGORY_NAMES.map((category) => (
                      <button
                        type="button"
                        role="tab"
                        key={category}
                        data-testid="scenery-category"
                        aria-selected={sceneryCategory === category}
                        onClick={() => setSceneryCategory(category)}
                      >
                        {category}
                      </button>
                    ))}
                  </div>
                  <div className="asset-list">
                    {SCENERY_CATEGORIES[sceneryCategory].map(({ kind, label }) => (
                      <button
                        type="button"
                        key={kind}
                        data-testid="landscape-asset"
                        aria-pressed={landscapeTool.type === "asset" && landscapeTool.kind === kind}
                        onClick={() =>
                          setLandscapeTool({ type: "asset", kind, rotation: sceneryRotation })
                        }
                      >
                        <img className="asset-thumbnail" src={picture(kind, finish)} alt="" />
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label="Erase landscape"
                      aria-pressed={landscapeTool.type === "erase"}
                      onClick={() => setLandscapeTool({ type: "erase" })}
                    >
                      <span className="asset-erase" aria-hidden="true">
                        ×
                      </span>
                      erase
                    </button>
                  </div>
                </section>
              </>
            )}
            <section id="sharing">
              <h2>Build together</h2>{" "}
              {currentMember && (
                <form className="profile-form" onSubmit={updateProfile}>
                  <label htmlFor="profile-name">Your name</label>
                  <div>
                    <input
                      key={`${currentMember.id}:${currentMember.display_name}`}
                      id="profile-name"
                      name="displayName"
                      aria-label="Your name"
                      defaultValue={memberName(currentMember)}
                      maxLength={40}
                    />
                    <button type="submit">Save</button>
                  </div>
                </form>
              )}
              <section className="people-here" aria-label="Who is here">
                <h3>Who’s here</h3>
                <div>
                  {presentMembers.map((member) => (
                    <span key={member.id}>
                      <i aria-hidden="true" />
                      {memberName(member)}
                      {member.user_id === ownerId ? " (you)" : ""}
                    </span>
                  ))}
                </div>
              </section>
              <div className="share-layout">
                <label htmlFor="layout-invite-link">Collaborate</label>
                <div>
                  <input
                    id="layout-invite-link"
                    aria-label="Layout invite link"
                    value={inviteLink}
                    readOnly
                  />
                  <button type="button" onClick={copyInvite} disabled={!activeLayout?.join_code}>
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                <small>Anyone with this link can join and edit this layout.</small>
                <a href="#gallery">Sign in or share a playable copy with AT Protocol →</a>
              </div>
            </section>
          </aside>
        </section>
        {history.pending && (
          <div
            className="save-error"
            role="status"
            style={{ top: "auto", bottom: 16, pointerEvents: "none" }}
          >
            Waiting for the server to confirm undo or redo. Manual edits are paused.
          </div>
        )}
        {Boolean(error) && (
          <div className="save-error" role="alert">
            {error instanceof Error && error.message === "Scenery occupies a tile crossed by rail"
              ? "Scenery blocks this track. Move the scenery or choose another spot."
              : error instanceof EditConflict
              ? error.message
              : "Couldn’t complete that change. Check your connection and try again."}
            <button type="button" onClick={() => reportError(null)}>
              Dismiss
            </button>
          </div>
        )}
        <RailwayWebMcp
          layoutId={activeLayout?.id}
          joinCode={activeLayout?.join_code ?? undefined}
          actorId={ownerId}
          sceneryKinds={LANDSCAPE_ASSET_KINDS}
          pieces={pieces}
          services={services}
          saveServices={saveServices}
          setOperations={async operations => {
            const task = history.run({ operations, mutations: [] });
            if (!task) throw new Error("The layout is not ready.");
            await task;
          }}
          onError={reportError}
        />
      </main>
    </FinishContext.Provider>
  );
}
