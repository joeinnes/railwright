import type { JazzClient } from "jazz-tools/react";
import { app, type Layout } from "../railway.js";
import type { LandscapeAssetPlacement, TerrainCellPlacement } from "./TrackCanvas.js";
import {
  getWorldPaths,
  getLandscapeCellId,
  LANDSCAPE_GRID_SIZE,
  TRACK_CATALOGUE,
  type TrackPlacement,
} from "./track-model.js";
import { applyRailwayMutations } from "./railway-mutations.js";

type Db = JazzClient["db"];
export type Scene = {
  pieces: TrackPlacement[];
  assets: LandscapeAssetPlacement[];
  terrain: TerrainCellPlacement[];
};
const globalWrite = { tier: "global" as const };

// Serialize only geometry. Never copy a Jazz row, invite, member or train into a publication.
export function encodeScene({ pieces, assets, terrain }: Scene) {
  return JSON.stringify({
    pieces: pieces.map(({ kind, x, y, z, rotation, flipped, mirrored, polaritySwapped, route, signal, station }) => [
      kind,
      x,
      y,
      z,
      rotation,
      !!flipped,
      !!mirrored,
      !!polaritySwapped,
      route ?? 0,
      !!signal,
      station ?? "",
    ]),
    assets: assets.map(({ kind, x, y, rotation }) => [kind, x, y, rotation]),
    terrain: terrain.map(({ gridX, gridY, material }) => [gridX, gridY, material]),
  });
}

export function decodeScene(text: string, scenery: string[], materials: string[]): Scene {
  const raw = JSON.parse(text);
  function valid(condition: boolean) {
    if (!condition) throw new Error("This edition contains unsupported pieces.");
  }
  const coordinate = (n: number) => Number.isFinite(n) && Math.abs(n) <= 1e7;
  valid(
    Array.isArray(raw.pieces) &&
      raw.pieces.length > 0 &&
      Array.isArray(raw.assets) &&
      Array.isArray(raw.terrain) &&
      raw.pieces.length + raw.assets.length + raw.terrain.length <= 10000,
  );
  return {
    pieces: raw.pieces.map((row: unknown[], i: number) => {
      const [kind, x, y, z, rotation, flipped, mirrored, polaritySwapped, route, signal = false, station = ""] =
        row as TrackPlacementTuple;
      const def = TRACK_CATALOGUE.find((d) => d.kind === kind);
      valid(
        !!def &&
          [x, y, z, rotation].every(coordinate) &&
          typeof signal === "boolean" && typeof station === "string" && station.length <= 32 &&
          z >= 0 &&
          Number.isInteger(route) &&
          route >= 0 &&
          route < def.paths.length &&
          [flipped, mirrored, polaritySwapped].every((v) => typeof v === "boolean"),
      );
      return {
        id: String(i),
        kind,
        x,
        y,
        z,
        rotation,
        flipped,
        mirrored,
        polaritySwapped,
        route,
        signal,
        station: station || undefined,
      };
    }),
    assets: raw.assets.map(
      ([kind, x, y, rotation]: [string, number, number, number], i: number) => {
        valid(
          scenery.includes(kind) &&
            [x, y, rotation].every(coordinate) &&
            !(x % LANDSCAPE_GRID_SIZE) &&
            !(y % LANDSCAPE_GRID_SIZE),
        );
        return { id: String(i), kind, x, y, rotation, ownerId: "" };
      },
    ),
    terrain: raw.terrain.map(([gridX, gridY, material]: [number, number, string], i: number) => {
      valid(
        materials.includes(material) &&
          [gridX, gridY].every((n) => Number.isInteger(n) && coordinate(n)),
      );
      return { id: String(i), gridX, gridY, material };
    }),
  };
}
type TrackPlacementTuple = [
  string,
  number,
  number,
  number,
  number,
  boolean,
  boolean,
  boolean,
  number,
  boolean?,
  string?,
];

// Keep the list light even when the published table is large.
function diagram(pieces: TrackPlacement[]) {
  const paths = pieces.slice(0, 400).flatMap(getWorldPaths);
  const points = paths.flat();
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const left = Math.min(...xs),
    top = Math.min(...ys);
  const w = Math.max(...xs) - left,
    h = Math.max(...ys) - top;
  const scale = Math.min(252 / Math.max(w, 1), 112 / Math.max(h, 1));
  return paths
    .map((path) =>
      path
        .filter((_, i) => i === path.length - 1 || i % Math.ceil(path.length / 6) === 0)
        .map(
          ({ x, y }, i) =>
            (i ? "L" : "M") +
            Math.round(144 + (x - left - w / 2) * scale) +
            " " +
            Math.round(74 + (y - top - h / 2) * scale),
        )
        .join(""),
    )
    .join("");
}

export async function publish(db: Db, layout: Layout, scene: Scene) {
  if (
    !scene.pieces.length ||
    scene.pieces.length + scene.assets.length + scene.terrain.length > 10000
  )
    throw new Error("Publish a layout with track and up to 10,000 objects.");
  const layoutId = layout.id;
  const tx = db.beginTransaction();
  tx.update(app.layouts, layoutId, { public: true });
  tx.upsert(app.gallery, layoutId, {
    layoutId,
    name: layout.name,
    published_at: Math.floor(Date.now() / 1000),
    diagram: diagram(scene.pieces),
    pieces: scene.pieces.length,
    scenery: scene.assets.length,
    forked_from: layout.forked_from,
  });
  tx.upsert(app.editions, layoutId, { layoutId, scene: encodeScene(scene) });
  await tx.commit().wait(globalWrite);
}

export async function fork(db: Db, actorId: string, source: string, name: string, scene: Scene) {
  const tx = db.beginTransaction();
  const joinCode = crypto.randomUUID();
  const { id: layoutId } = tx.insert(app.layouts, {
    name: "Copy of " + name,
    owner_id: actorId,
    join_code: joinCode,
    updated_at: Math.floor(Date.now() / 1000),
    forked_from: source,
    public: false,
  });
  for (const { gridX, gridY, material } of scene.terrain) {
    tx.upsert(app.terrainCells, getLandscapeCellId(layoutId, gridX, gridY), {
      layoutId,
      join_code: joinCode,
      grid_x: gridX,
      grid_y: gridY,
      material,
      owner_id: actorId,
    });
  }
  const result = await applyRailwayMutations({
    db,
    transaction: tx,
    layoutId,
    joinCode,
    actorId,
    pieces: [],
    assets: [],
    mutations: [
      ...scene.pieces.map((placement) => ({
        type: "addTrack" as const,
        placement,
      })),
      ...scene.assets.map(({ kind, x, y, rotation }) => ({
        type: "upsertAsset" as const,
        kind,
        gridX: x / LANDSCAPE_GRID_SIZE,
        gridY: y / LANDSCAPE_GRID_SIZE,
        rotation,
      })),
    ],
  });
  await result.committed!.wait(globalWrite);
  return layoutId;
}
