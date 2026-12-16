import { PersistedWriteRejectedError } from "jazz-tools";
import type { JazzClient } from "jazz-tools/react";
import {
  app,
  type TrackPieceRow,
  type LandscapeAssetRow,
  type TerrainCellRow,
} from "../railway.js";
import type { LandscapeAssetPlacement, LandscapeAssetKind } from "./TrackCanvas.js";
import { encodePieceOptions, trackPlacementFromRow } from "./railway-jazz.js";
import { applyRailwayMutations, type RailwayMutation } from "./railway-mutations.js";
import { getLandscapeCellId, LANDSCAPE_GRID_SIZE, type TrackPlacement } from "./track-model.js";

type Context = { db: JazzClient["db"]; layoutId: string; joinCode: string; actorId: string };
export type Edit = {
  operations?: { id: string; signal?: boolean; station?: string };
  placeTrack?: (pieces: TrackPlacement[]) => Omit<TrackPlacement, "id">;
  mutations: RailwayMutation[];
  paint?: { gridX: number; gridY: number; material: string };
};
type Expected = {
  tracks: Map<string, TrackPieceRow | undefined>;
  assets: Map<string, LandscapeAssetRow | undefined>;
  terrain?: TerrainCellRow;
};
type Entry = Edit & { expected: Expected };

export class EditConflict extends Error {
  constructor(message = "This edit conflicts with a newer change. The layout was left unchanged.") {
    super(message);
  }
}

function check<T extends object>(actual: T | undefined, expected: T | undefined) {
  if (actual === expected) return;
  if (
    !actual ||
    !expected ||
    Object.keys(expected).some((key) => actual[key as keyof T] !== expected[key as keyof T])
  )
    throw new EditConflict();
}

function asAsset(row: LandscapeAssetRow): LandscapeAssetPlacement {
  return {
    id: row.id,
    x: row.x,
    y: row.y,
    rotation: row.rotation,
    kind: row.kind as LandscapeAssetKind,
    ownerId: row.owner_id,
  };
}

// Only time out reads. After submission a timeout cannot cancel a Jazz write,
// so keep the history entry pending until the authority reports its outcome.
async function readForReplay<T>(rows: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      rows,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new EditConflict(
                "Couldn’t verify the layout. Nothing was submitted. Reconnect and try again.",
              ),
            ),
          8000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Build the opposite operation from the rows read in this transaction. Only the
// edited IDs enter history. Rail occupancy is derived afresh on every replay.
async function execute(context: Context, edit: Edit | Entry) {
  const { db, layoutId, joinCode, actorId } = context;
  const replay = "expected" in edit;
  if (replay && db.getSyncStatus().link.state === "offline") {
    throw new EditConflict("Undo and redo need a connection. Reconnect and try again.");
  }
  const tx = replay ? db.beginSerializableTransaction() : db.beginTransaction();
  const durability = replay ? { tier: "global" as const } : { tier: "local" as const };
  const read = replay ? { tier: "remote" as const } : { tier: "local-first" as const };
  const expected: Expected = { tracks: new Map(), assets: new Map() };
  const inverse: Entry = { mutations: [], expected };
  let delegated = false;
  try {
    const { paint, placeTrack } = edit;
    const needsScene = edit.operations || placeTrack || edit.mutations.length;
    const terrainId = paint && getLandscapeCellId(layoutId, paint.gridX, paint.gridY);
    const rows = Promise.all([
      needsScene ? tx.all(app.trackPieces.where({ layoutId }), read) : [],
      needsScene ? tx.all(app.landscapeAssets.where({ layoutId }), read) : [],
      terrainId ? tx.one(app.terrainCells.where({ id: terrainId }), read) : null,
    ]);
    const [tracks, cells, terrain] = await (replay ? readForReplay(rows) : rows);
    const byTrack = new Map(tracks.map((row) => [row.id, row]));
    const byCell = new Map(cells.map((row) => [row.id, row]));
    if ("expected" in edit) {
      for (const [id, row] of edit.expected.tracks) check(byTrack.get(id), row);
      for (const [id, row] of edit.expected.assets) check(byCell.get(id), row);
      if (edit.expected.terrain) check(terrain ?? undefined, edit.expected.terrain);
    }

    if (paint && terrainId && (terrain?.material ?? "empty") !== paint.material) {
      const { gridX, gridY, material } = paint;
      const data = {
        layoutId,
        join_code: joinCode,
        grid_x: gridX,
        grid_y: gridY,
        material,
        owner_id: terrain?.owner_id ?? actorId,
      };
      if (terrain) tx.update(app.terrainCells, terrainId, { material });
      else tx.upsert(app.terrainCells, terrainId, data);
      expected.terrain = { id: terrainId, ...data };
      inverse.paint = { gridX, gridY, material: terrain?.material ?? "empty" };
    }

    const pieces = tracks.map(trackPlacementFromRow).filter((p): p is TrackPlacement => !!p);
    const assets = cells
      .filter((row) => !["empty", "rail-occupied"].includes(row.kind))
      .map(asAsset);
    // Snap after earlier queued placements have committed, even between React renders.
    const mutations: RailwayMutation[] = placeTrack
      ? [{ type: "addTrack", placement: placeTrack(pieces) }]
      : edit.mutations.map(m => ({ ...m }));
    // Apply just the changed fields to the latest version, including queued edits.
    if (edit.operations) {
      const current = pieces.find(p => p.id === edit.operations!.id);
      if (!current) throw new EditConflict();
      mutations.push({ type: "updateTrack", placement: { ...current, ...edit.operations } });
    } else if (!replay) {
      for (const mutation of mutations) {
        if (mutation.type !== "updateTrack") continue;
        const current = byTrack.get(mutation.placement.id);
        if (current) mutation.placement = {
          ...mutation.placement, signal: !!current.signal, station: current.station || undefined,
        };
      }
    }
    const changes = mutations.filter((m) => {
      if (m.type === "updateTrack") {
        const row = byTrack.get(m.placement.id);
        if (!row) throw new EditConflict();
        const p = m.placement;
        return (
          row.x !== p.x ||
          row.y !== p.y ||
          row.z !== Math.max(0, Math.round(p.z)) ||
          row.rotation !== Math.round(p.rotation) ||
          row.kind !== p.kind ||
          !!row.signal !== !!p.signal ||
          (row.station || undefined) !== p.station ||
          (row.flipped ?? false) !== (p.flipped ?? false) ||
          (row.route ?? 0) !== encodePieceOptions(p)
        );
      }
      if (m.type === "upsertAsset") {
        const row = byCell.get(getLandscapeCellId(layoutId, m.gridX, m.gridY));
        return row?.kind !== m.kind || row.rotation !== m.rotation;
      }
      return true;
    });
    if (!changes.length && !inverse.paint) {
      await tx.rollback();
      return;
    }
    if (!changes.length) {
      const committed = tx.commit();
      delegated = true;
      await committed.wait(durability);
      return { inverse, createdTrackIds: [] };
    }
    delegated = true;
    const result = await applyRailwayMutations({
      ...context,
      transaction: tx,
      hasTerrainWrite: !!inverse.paint,
      pieces,
      assets,
      mutations: changes,
    });
    await result.committed?.wait(durability);
    let created = 0;
    for (const m of changes) {
      if (m.type === "upsertAsset" || m.type === "removeAsset") {
        const id = m.type === "removeAsset" ? m.id : getLandscapeCellId(layoutId, m.gridX, m.gridY);
        const previous = assets.find((a) => a.id === id);
        inverse.mutations.push(
          previous
            ? {
                type: "upsertAsset",
                kind: previous.kind,
                rotation: previous.rotation,
                gridX: previous.x / LANDSCAPE_GRID_SIZE,
                gridY: previous.y / LANDSCAPE_GRID_SIZE,
                ownerId: previous.ownerId,
              }
            : { type: "removeAsset", id },
        );
        const next = result.assets.find((a) => a.id === id);
        expected.assets.set(id, {
          id,
          layoutId,
          join_code: joinCode,
          kind: next?.kind ?? "empty",
          x: next?.x ?? previous!.x,
          y: next?.y ?? previous!.y,
          rotation: next?.rotation ?? 0,
          owner_id: next?.ownerId ?? actorId,
        });
        continue;
      }
      const id =
        m.type === "addTrack"
          ? result.createdTrackIds[created++]
          : m.type === "restoreTrack"
            ? m.row.id
            : m.type === "updateTrack"
              ? m.placement.id
              : m.id;
      const old = byTrack.get(id);
      const next = result.pieces.find((p) => p.id === id);
      if (!old) inverse.mutations.push({ type: "removeTrack", id });
      else if (!next) inverse.mutations.push({ type: "restoreTrack", row: old });
      else inverse.mutations.push({ type: "updateTrack", placement: trackPlacementFromRow(old)! });
      expected.tracks.set(
        id,
        m.type === "restoreTrack"
          ? m.row
          : next && {
              id,
              layoutId,
              join_code: joinCode,
              owner_id: old?.owner_id ?? actorId,
              x: next.x,
              y: next.y,
              z: Math.max(0, Math.round(next.z)),
              rotation: Math.round(next.rotation),
              kind: next.kind,
              flipped: next.flipped ?? false,
              signal: old && !!old.signal === !!next.signal ? old.signal : next.signal ?? null,
              station: next.station ?? null,
              route: encodePieceOptions(next),
            },
      );
    }
    return { inverse, createdTrackIds: result.createdTrackIds };
  } catch (error) {
    if (!delegated) await tx.rollback();
    if (
      replay &&
      error instanceof PersistedWriteRejectedError &&
      (error.code === "transaction_conflict" || error.code === "serialization_conflict")
    ) {
      throw new EditConflict();
    }
    throw error;
  }
}

export class RailwayHistory {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private replaying = false;
  private pending = Promise.resolve();
  constructor(private context: Context) {}
  get isReplaying() {
    return this.replaying;
  }
  get canUndo() {
    return !this.replaying && !!this.undoStack.length;
  }
  get canRedo() {
    return !this.replaying && !!this.redoStack.length;
  }

  // Serialize brush events and keyboard commands, including local persistence.
  run(action: Edit | "undo" | "redo") {
    // Refuse commands immediately instead of replaying stale clicks on reconnect.
    if (this.replaying) {
      return Promise.reject(
        new EditConflict(
          "This change wasn’t applied. Wait for undo or redo to finish, then try again.",
        ),
      );
    }
    const replay = typeof action === "string";
    if (replay) this.replaying = true;
    const task = this.pending.then(async () => {
      const source = action === "undo" ? this.undoStack : this.redoStack;
      const destination = action === "undo" ? this.redoStack : this.undoStack;
      const edit = typeof action === "string" ? source.at(-1) : action;
      if (!edit) return;
      const result = await execute(this.context, edit);
      if (!result) return;
      if (typeof action === "string") source.pop();
      else this.redoStack.length = 0;
      destination.push(result.inverse);
      if (destination.length > 100) destination.shift();
      return result.createdTrackIds[0];
    });
    const finish = () => {
      if (replay) this.replaying = false;
    };
    this.pending = task.then(finish, finish);
    return task;
  }
}
