import type { JazzClient } from "jazz-tools/react";
import { app } from "../railway.js";
import type { LandscapeAssetKind, LandscapeAssetPlacement } from "./TrackCanvas.js";
import {
  validateRailwayAiPlan,
  type RailwayAiCatalogue,
  type RailwayAiPlan,
  type RailwayAiScene,
} from "./browser-ai.js";
import { trackPlacementFromRow } from "./railway-jazz.js";
import {
  applyRailwayMutations,
  tidyRailwayLayout,
  type RailwayMutation,
} from "./railway-mutations.js";
import {
  buildLayeredLoopPlacements,
  connectIsolatedStraightToLoop,
  LANDSCAPE_GRID_SIZE,
  placeAtOpenEnd,
  trackOccupiesLandscapeCell,
  type TrackKind,
  type TrackPlacement,
} from "./track-model.js";
type RailwayDb = JazzClient["db"];

export type RailwayEditCommand =
  | { kind: "plan"; plan: RailwayAiPlan }
  | { kind: "layeredLoop"; piecesPerSide: number }
  | { kind: "connectIsolatedStraightToLoop" }
  | { kind: "tidyLayout" };

export type RailwayInspection = {
  scene: RailwayAiScene;
  pieces: TrackPlacement[];
  assets: LandscapeAssetPlacement[];
};

export type AppliedRailwayEdit = {
  message: string;
  scene: RailwayAiScene;
};

export async function inspectRailway(
  db: RailwayDb,
  layoutId: string,
  sceneryKinds: LandscapeAssetKind[],
): Promise<RailwayInspection> {
  const global = { tier: "remote" as const };
  const [pieceRows, assetRows] = await Promise.all([
    db.all(app.trackPieces.where({ layoutId }), global),
    db.all(app.landscapeAssets.where({ layoutId }), global),
  ]);
  const pieces = pieceRows
    .map(trackPlacementFromRow)
    .filter((piece): piece is TrackPlacement => Boolean(piece));
  const assets = assetRows
    .filter(({ kind }) => sceneryKinds.includes(kind as LandscapeAssetKind))
    .map((row) => ({
      id: row.id,
      kind: row.kind as LandscapeAssetKind,
      x: row.x,
      y: row.y,
      rotation: row.rotation,
      ownerId: row.owner_id,
    }));
  return {
    pieces,
    assets,
    scene: {
      tracks: pieces.map(({ id, kind, x, y, z, rotation, station, signal, route, flipped, mirrored, polaritySwapped }) => ({
        id,
        kind,
        x,
        y,
        z,
        rotation,
        station, signal, route, flipped, mirrored, polaritySwapped,
      })),
      scenery: assets.map(({ kind }) => kind),
    },
  };
}

export async function applyRailwayEdit({
  db,
  layoutId,
  joinCode,
  actorId,
  sceneryKinds,
  catalogue,
  command,
  assertActive,
}: {
  db: RailwayDb;
  layoutId: string;
  joinCode: string;
  actorId: string;
  sceneryKinds: LandscapeAssetKind[];
  catalogue: RailwayAiCatalogue;
  command: RailwayEditCommand;
  assertActive?(): void;
}): Promise<AppliedRailwayEdit> {
  assertActive?.();
  const current = await inspectRailway(db, layoutId, sceneryKinds);
  assertActive?.();
  if (command.kind === "tidyLayout") {
    const result = await tidyRailwayLayout({
      db,
      layoutId,
      joinCode,
      actorId,
      pieces: current.pieces,
      assets: current.assets,
    });
    await result.committed?.wait({ tier: "global" });
    return {
      message: "Tidied exact duplicate track placements and moved scenery clear of rail.",
      scene: (await inspectRailway(db, layoutId, sceneryKinds)).scene,
    };
  }
  let plan: RailwayAiPlan;
  let connectedPieces: TrackPlacement[] | undefined;
  let loopPieces: TrackPlacement[] | undefined;

  if (command.kind === "plan") {
    plan = validateRailwayAiPlan(command.plan, catalogue, [], [], current.scene);
  } else if (command.kind === "layeredLoop") {
    if (
      !Number.isInteger(command.piecesPerSide) ||
      command.piecesPerSide < 4 ||
      command.piecesPerSide > 46
    ) {
      throw new Error("A layered loop requires between 4 and 46 pieces on each side.");
    }
    const offsetX = current.pieces.length ? Math.max(...current.pieces.map(({ x }) => x)) + 432 : 0;
    loopPieces = buildLayeredLoopPlacements(command.piecesPerSide).map((placement) => ({
      ...placement,
      x: placement.x + offsetX,
    }));
    plan = {
      message: `Built a closed layered loop with ${command.piecesPerSide} pieces on each side.`,
      tracks: [],
      scenery: [],
      actions: [],
    };
  } else {
    connectedPieces = connectIsolatedStraightToLoop(current.pieces);
    if (!connectedPieces) {
      throw new Error("I could not find an isolated straight and a closed loop to connect.");
    }
    plan = {
      message: "Connected the straight to the loop using a junction.",
      tracks: [],
      scenery: [],
      actions: [],
    };
  }

  assertActive?.();
  const nextPieces = [...current.pieces];
  const mutations: RailwayMutation[] = [];
  const addPlacement = (placement: TrackPlacement): void => {
    const { id: _id, ...newPlacement } = placement;
    mutations.push({ type: "addTrack", placement: newPlacement });
    nextPieces.push(placement);
  };

  if (loopPieces) {
    loopPieces.forEach(addPlacement);
  } else if (connectedPieces) {
    for (const placement of connectedPieces) {
      const previous = current.pieces.find(({ id }) => id === placement.id);
      if (
        previous &&
        (previous.kind !== placement.kind ||
          previous.x !== placement.x ||
          previous.y !== placement.y ||
          previous.z !== placement.z ||
          previous.rotation !== placement.rotation)
      ) {
        mutations.push({ type: "updateTrack", placement });
      }
    }
  } else {
    for (const action of plan.actions) {
      const index = nextPieces.findIndex(({ id }) => id === action.id);
      if (action.type === "removeTrack") {
        nextPieces.splice(index, 1);
        mutations.push({ type: "removeTrack", id: action.id });
      } else {
        const placement = { ...nextPieces[index], kind: action.kind as TrackKind };
        nextPieces[index] = placement;
        mutations.push({ type: "updateTrack", placement });
      }
    }
    for (const kind of plan.tracks) addPlacement(placeAtOpenEnd(kind as TrackKind, nextPieces));
  }

  const occupied = new Set(
    current.assets.map(
      ({ x, y }) => `${Math.round(x / LANDSCAPE_GRID_SIZE)},${Math.round(y / LANDSCAPE_GRID_SIZE)}`,
    ),
  );
  const centreX = nextPieces.length
    ? Math.round(
        nextPieces.reduce((sum, piece) => sum + piece.x, 0) /
          nextPieces.length /
          LANDSCAPE_GRID_SIZE,
      )
    : 0;
  const centreY = nextPieces.length
    ? Math.round(
        nextPieces.reduce((sum, piece) => sum + piece.y, 0) /
          nextPieces.length /
          LANDSCAPE_GRID_SIZE,
      )
    : 0;
  plan.scenery.forEach((kind, index) => {
    let gridX = centreX + Math.floor(index / 2) - Math.floor(plan.scenery.length / 4);
    const gridY = centreY + (index % 2 === 0 ? -2 : 2);
    while (
      occupied.has(`${gridX},${gridY}`) ||
      nextPieces.some((piece) => trackOccupiesLandscapeCell(piece, gridX, gridY))
    ) {
      gridX += 1;
    }
    occupied.add(`${gridX},${gridY}`);
    mutations.push({
      type: "upsertAsset",
      gridX,
      gridY,
      kind: kind as LandscapeAssetKind,
      rotation: (index % 4) * 90,
    });
  });

  const result = await applyRailwayMutations({
    db,
    layoutId,
    joinCode,
    actorId,
    pieces: current.pieces,
    assets: current.assets,
    mutations,
  });
  await result.committed?.wait({ tier: "global" });

  return {
    message: plan.message,
    scene: (await inspectRailway(db, layoutId, sceneryKinds)).scene,
  };
}
