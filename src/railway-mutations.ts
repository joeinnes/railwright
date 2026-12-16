import { pendingTrackRemovals } from "./pending-track-removals.js";
import type { JazzClient } from "jazz-tools/react";
import { app, type TrackPieceRow } from "../railway.js";
import type { LandscapeAssetKind, LandscapeAssetPlacement } from "./TrackCanvas.js";
import { encodePieceOptions, trackPlacementFromRow } from "./railway-jazz.js";
import {
  getLandscapeCellId,
  getWorldPaths,
  LANDSCAPE_GRID_SIZE,
  trackOccupiesLandscapeCell,
  type TrackPlacement,
} from "./track-model.js";

type RailwayDb = JazzClient["db"];
type RailwayTransaction = ReturnType<RailwayDb["beginTransaction" | "beginSerializableTransaction"]>;

export type RailwayMutation =
  | { type: "addTrack"; placement: Omit<TrackPlacement, "id"> }
  | { type: "restoreTrack"; row: TrackPieceRow }
  | { type: "updateTrack"; placement: TrackPlacement }
  | { type: "removeTrack"; id: string }
  | {
      type: "upsertAsset";
      ownerId?: string;
      gridX: number;
      gridY: number;
      kind: LandscapeAssetKind;
      rotation: number;
    }
  | { type: "removeAsset"; id: string };

type CellState = {
  gridX: number;
  gridY: number;
  railCount: number;
  asset?: LandscapeAssetPlacement;
};

function occupiedTrackCells(piece: TrackPlacement): Array<{ gridX: number; gridY: number }> {
  const points = getWorldPaths(piece).flat();
  const halfCell = LANDSCAPE_GRID_SIZE / 2;
  const minGridX = Math.ceil(
    (Math.min(...points.map(({ x }) => x)) - halfCell) / LANDSCAPE_GRID_SIZE,
  );
  const maxGridX = Math.floor(
    (Math.max(...points.map(({ x }) => x)) + halfCell) / LANDSCAPE_GRID_SIZE,
  );
  const minGridY = Math.ceil(
    (Math.min(...points.map(({ y }) => y)) - halfCell) / LANDSCAPE_GRID_SIZE,
  );
  const maxGridY = Math.floor(
    (Math.max(...points.map(({ y }) => y)) + halfCell) / LANDSCAPE_GRID_SIZE,
  );
  const cells: Array<{ gridX: number; gridY: number }> = [];
  for (let gridX = minGridX; gridX <= maxGridX; gridX += 1) {
    for (let gridY = minGridY; gridY <= maxGridY; gridY += 1) {
      if (trackOccupiesLandscapeCell(piece, gridX, gridY)) cells.push({ gridX, gridY });
    }
  }
  return cells;
}

function sceneCells(
  pieces: TrackPlacement[],
  assets: LandscapeAssetPlacement[],
): Map<string, CellState> {
  const cells = new Map<string, CellState>();
  const cell = (gridX: number, gridY: number): CellState => {
    const key = `${gridX},${gridY}`;
    const existing = cells.get(key);
    if (existing) return existing;
    const created = { gridX, gridY, railCount: 0 };
    cells.set(key, created);
    return created;
  };
  for (const piece of pieces) {
    for (const { gridX, gridY } of occupiedTrackCells(piece)) cell(gridX, gridY).railCount += 1;
  }
  for (const asset of assets) {
    cell(
      Math.round(asset.x / LANDSCAPE_GRID_SIZE),
      Math.round(asset.y / LANDSCAPE_GRID_SIZE),
    ).asset = asset;
  }
  return cells;
}

export async function applyRailwayMutations({
  db,
  layoutId,
  joinCode,
  actorId,
  pieces,
  assets,
  mutations,
  transaction: supplied,
  beforeCommit,
  hasTerrainWrite = false,
}: {
  hasTerrainWrite?: boolean;
  transaction?: RailwayTransaction;
  beforeCommit?: (createdTrackIds: string[]) => void;
  db: RailwayDb;
  layoutId: string;
  joinCode: string;
  actorId: string;
  pieces: TrackPlacement[];
  assets: LandscapeAssetPlacement[];
  mutations: RailwayMutation[];
}) {
  // A tidy or unchanged edit may have no writes. Jazz rejects empty commits.
  let tx: RailwayTransaction | undefined;
  const transaction = () => (tx ??= supplied ?? db.beginTransaction());
  const nextPieces = [...pieces];
  const nextAssets = [...assets];
  const createdTrackIds: string[] = [];
  try {
    for (const mutation of mutations) {
      if (mutation.type === "addTrack") {
        const placement = mutation.placement;
        const created = transaction().insert(app.trackPieces, {
          layoutId,
          join_code: joinCode,
          kind: placement.kind,
          x: placement.x,
          y: placement.y,
          z: Math.max(0, Math.round(placement.z)),
          rotation: Math.round(placement.rotation),
          flipped: placement.flipped ?? false,
          signal: placement.signal ?? null,
          station: placement.station ?? null,
          route: encodePieceOptions({ ...placement, id: "" }),
          owner_id: actorId,
        });
        createdTrackIds.push(created.id);
        nextPieces.push({ ...placement, id: created.id });
      } else if (mutation.type === "restoreTrack") {
        const { id, ...data } = mutation.row;
        const placement = trackPlacementFromRow(mutation.row);
        if (!placement || nextPieces.some((piece) => piece.id === id)) {
          throw new Error("Cannot restore this track");
        }
        transaction().restore(app.trackPieces, id, data);
        nextPieces.push(placement);
      } else if (mutation.type === "updateTrack") {
        const index = nextPieces.findIndex(({ id }) => id === mutation.placement.id);
        if (index < 0) throw new Error("Track no longer exists");
        const placement = mutation.placement;
        // Sending the whole stale placement can undo an independent edit to this piece.
        const previous = nextPieces[index];
        const changes: Partial<TrackPieceRow> = {};
        if (!!previous.signal !== !!placement.signal) changes.signal = placement.signal ?? false;
        if (previous.station !== placement.station) changes.station = placement.station ?? null;
        if (previous.kind !== placement.kind) changes.kind = placement.kind;
        if (previous.x !== placement.x) changes.x = placement.x;
        if (previous.y !== placement.y) changes.y = placement.y;
        if (previous.z !== placement.z) changes.z = Math.max(0, Math.round(placement.z));
        if (previous.rotation !== placement.rotation) changes.rotation = Math.round(placement.rotation);
        if (!!previous.flipped !== !!placement.flipped) changes.flipped = placement.flipped ?? false;
        const route = encodePieceOptions(placement);
        if (encodePieceOptions(previous) !== route) changes.route = route;
        if (Object.keys(changes).length) transaction().update(app.trackPieces, placement.id, changes);
        nextPieces[index] = placement;
      } else if (mutation.type === "removeTrack") {
        const index = nextPieces.findIndex(({ id }) => id === mutation.id);
        if (index < 0) throw new Error("Track no longer exists");
        nextPieces.splice(index, 1);
        transaction().delete(app.trackPieces, mutation.id);
      } else if (mutation.type === "upsertAsset") {
        const id = getLandscapeCellId(layoutId, mutation.gridX, mutation.gridY);
        const placement = {
          id,
          kind: mutation.kind,
          x: mutation.gridX * LANDSCAPE_GRID_SIZE,
          y: mutation.gridY * LANDSCAPE_GRID_SIZE,
          rotation: mutation.rotation,
          ownerId: mutation.ownerId ?? actorId,
        };
        const index = nextAssets.findIndex((asset) => asset.id === id);
        if (index < 0) nextAssets.push(placement);
        else nextAssets[index] = placement;
      } else {
        const index = nextAssets.findIndex(({ id }) => id === mutation.id);
        if (index < 0) throw new Error("Scenery no longer exists");
        nextAssets.splice(index, 1);
      }
    }

    if (
      nextAssets.some((asset) => {
        const gridX = Math.round(asset.x / LANDSCAPE_GRID_SIZE);
        const gridY = Math.round(asset.y / LANDSCAPE_GRID_SIZE);
        return nextPieces.some((piece) => trackOccupiesLandscapeCell(piece, gridX, gridY));
      })
    ) {
      throw new Error("Scenery occupies a tile crossed by rail");
    }

    const previousCells = sceneCells(pieces, assets);
    const nextCells = sceneCells(nextPieces, nextAssets);
    for (const key of new Set([...previousCells.keys(), ...nextCells.keys()])) {
      const previous = previousCells.get(key);
      const current = nextCells.get(key);
      // Unedited assets retain their object identity. Rail markers only store occupancy.
      if (
        previous?.asset === current?.asset &&
        Boolean(previous?.railCount) === Boolean(current?.railCount)
      ) continue;
      const next = current ?? {
        gridX: previous!.gridX,
        gridY: previous!.gridY,
        railCount: 0,
      };
      const id = getLandscapeCellId(layoutId, next.gridX, next.gridY);
      const asset = next.railCount === 0 ? next.asset : undefined;
      transaction().upsert(app.landscapeAssets, id, {
        layoutId,
        join_code: joinCode,
        kind: asset?.kind ?? (next.railCount > 0 ? "rail-occupied" : "empty"),
        x: next.gridX * LANDSCAPE_GRID_SIZE,
        y: next.gridY * LANDSCAPE_GRID_SIZE,
        rotation: asset?.rotation ?? 0,
        owner_id: asset?.ownerId ?? actorId,
      });
    }

    if (!tx && supplied && !hasTerrainWrite) await supplied.rollback();
    if (tx) beforeCommit?.(createdTrackIds);
    const committed = await (tx ?? (hasTerrainWrite ? supplied : undefined))?.commit();
    if (committed) {
      const removed = mutations.filter((m) => m.type === "removeTrack").map((m) => m.id);
      const restored = mutations.filter((m) => m.type === "restoreTrack").map((m) => m.row.id);
      if (removed.length || restored.length) {
        pendingTrackRemovals(db).track(removed, restored, committed.wait({ tier: "global" }));
      }
    }
    return { committed, pieces: nextPieces, assets: nextAssets, createdTrackIds };
  } catch (error) {
    try {
      await (tx ?? supplied)?.rollback();
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Railway mutation rollback failed");
    }
    throw error;
  }
}

export function tidyRailwayLayout({
  db,
  layoutId,
  joinCode,
  actorId,
  pieces,
  assets,
}: {
  db: RailwayDb;
  layoutId: string;
  joinCode: string;
  actorId: string;
  pieces: TrackPlacement[];
  assets: LandscapeAssetPlacement[];
}) {
  const mutations: RailwayMutation[] = [];
  const seenPlacements = new Set<string>();
  const uniquePieces = pieces.filter((piece) => {
    const key = [
      piece.kind,
      piece.x,
      piece.y,
      piece.z,
      piece.rotation,
      piece.flipped ?? false,
      piece.mirrored ?? false,
      piece.polaritySwapped ?? false,
      piece.route ?? 0,
      !!piece.signal,
      piece.station ?? "",
    ].join(":");
    if (!seenPlacements.has(key)) {
      seenPlacements.add(key);
      return true;
    }
    mutations.push({ type: "removeTrack", id: piece.id });
    return false;
  });
  const occupiedAssetCells = new Set(
    assets.map(
      (asset) =>
        `${Math.round(asset.x / LANDSCAPE_GRID_SIZE)},${Math.round(asset.y / LANDSCAPE_GRID_SIZE)}`,
    ),
  );

  for (const asset of assets) {
    const gridY = Math.round(asset.y / LANDSCAPE_GRID_SIZE);
    let gridX = Math.round(asset.x / LANDSCAPE_GRID_SIZE);
    const originalCell = `${gridX},${gridY}`;
    if (!uniquePieces.some((piece) => trackOccupiesLandscapeCell(piece, gridX, gridY))) continue;
    occupiedAssetCells.delete(originalCell);
    do {
      gridX += 1;
    } while (
      occupiedAssetCells.has(`${gridX},${gridY}`) ||
      uniquePieces.some((piece) => trackOccupiesLandscapeCell(piece, gridX, gridY))
    );
    occupiedAssetCells.add(`${gridX},${gridY}`);
    mutations.push(
      { type: "removeAsset", id: asset.id },
      { type: "upsertAsset", gridX, gridY, kind: asset.kind, rotation: asset.rotation },
    );
  }

  return applyRailwayMutations({
    db,
    layoutId,
    joinCode,
    actorId,
    pieces,
    assets,
    mutations,
  });
}
