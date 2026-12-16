import { act } from "react";
import { createRoot } from "react-dom/client";
import type { TrackPieceRow } from "../../railway.js";
import { useVisibleTrackRows } from "../../src/pending-track-removals.js";
import type { JazzClient } from "jazz-tools/react";
import { expect, it, vi } from "vitest";
import { getLandscapeCellId } from "../../src/track-model.js";
import { applyRailwayMutations, tidyRailwayLayout } from "../../src/railway-mutations.js";

it("rejects moving rail onto scenery", async () => {
  const transaction = {
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    upsert: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(async () => {}),
  };
  const db = {
    beginTransaction: vi.fn(() => transaction),
  } as unknown as JazzClient["db"];
  const piece = {
    id: "track",
    kind: "straight-long" as const,
    x: 0,
    y: 216,
    z: 0,
    rotation: 0,
  };

  await expect(
    applyRailwayMutations({
      db,
      layoutId: "layout",
      joinCode: "join-code",
      actorId: "actor",
      pieces: [piece],
      assets: [{ id: "tree", kind: "tree", x: 0, y: 0, rotation: 0, ownerId: "actor" }],
      mutations: [{ type: "updateTrack", placement: { ...piece, y: 0 } }],
    }),
  ).rejects.toThrow("Scenery occupies a tile crossed by rail");
  expect(transaction.rollback).toHaveBeenCalledOnce();
  expect(transaction.commit).not.toHaveBeenCalled();
});

it("tidies conflicting scenery and exact duplicate track placements", async () => {
  const transaction = {
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    upsert: vi.fn(),
    commit: vi.fn(async () => ({ wait: vi.fn(async () => {}) })),
    rollback: vi.fn(async () => {}),
  };
  const db = {
    beginTransaction: vi.fn(() => transaction),
  } as unknown as JazzClient["db"];
  const piece = {
    id: "track-a",
    kind: "straight-long" as const,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
  };

  const result = await tidyRailwayLayout({
    db,
    layoutId: "layout",
    joinCode: "join-code",
    actorId: "actor",
    pieces: [piece, { ...piece, id: "track-b" }],
    assets: [{ id: "tree", kind: "tree", x: 0, y: 0, rotation: 0, ownerId: "actor" }],
  });

  expect(result.pieces).toHaveLength(1);
  expect(result.assets).toHaveLength(1);
  expect(result.assets[0]?.x).not.toBe(0);
});

function sharedScene() {
  const transaction = {
    update: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
    commit: vi.fn(async () => ({ wait: vi.fn(async () => {}) })),
    rollback: vi.fn(),
  };
  const piece = {
    id: "switch",
    kind: "switch-straight" as const,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
  };
  const layoutId = "00000000-0000-4000-8000-000000000001";
  const tree = {
    id: getLandscapeCellId(layoutId, 0, 5),
    kind: "tree" as const,
    x: 0,
    y: 540,
    rotation: 0,
    ownerId: "alice",
  };
  const scene = {
    db: { beginTransaction: () => transaction } as unknown as JazzClient["db"],
    layoutId,
    joinCode: "join-code",
    actorId: "bob",
    pieces: [piece],
    assets: [tree],
  };
  return { scene, piece, tree, transaction };
}

it("keeps independent switch edits from the same starting snapshot", async () => {
  const { scene, piece, transaction } = sharedScene();
  const row = { ...piece, route: 0 };
  transaction.update.mockImplementation((_table, _id, patch) => Object.assign(row, patch));
  await Promise.all([
    applyRailwayMutations({
      ...scene,
      actorId: "alice",
      mutations: [{ type: "updateTrack", placement: { ...piece, x: 216 } }],
    }),
    applyRailwayMutations({
      ...scene,
      mutations: [{ type: "updateTrack", placement: { ...piece, route: 1 } }],
    }),
  ]);
  expect(row).toMatchObject({ x: 216, route: 1 });
  expect(transaction.update.mock.calls.map((call) => call[2])).toEqual([{ x: 216 }, { route: 1 }]);
});

it("writes only the painted tile once, leaving another builder’s tree and rail markers alone", async () => {
  const { scene, transaction } = sharedScene();
  await applyRailwayMutations({
    ...scene,
    mutations: [{ type: "upsertAsset", gridX: 1, gridY: 5, kind: "tree", rotation: 90 }],
  });
  expect(transaction.upsert).toHaveBeenCalledOnce();
  expect(transaction.upsert.mock.calls[0].slice(1)).toEqual([
    getLandscapeCellId(scene.layoutId, 1, 5),
    expect.objectContaining({ kind: "tree", rotation: 90, owner_id: "bob" }),
  ]);
});

it("keeps shared rail markers until the last rail leaves and clears erased scenery", async () => {
  const { scene, piece, tree, transaction } = sharedScene();
  await applyRailwayMutations({
    ...scene,
    pieces: [piece, { ...piece, id: "second" }],
    mutations: [
      { type: "removeTrack", id: "second" },
      { type: "removeAsset", id: tree.id },
    ],
  });
  expect(transaction.upsert).toHaveBeenCalledOnce();
  expect(transaction.upsert.mock.calls[0].slice(1)).toEqual([
    tree.id,
    expect.objectContaining({ kind: "empty" }),
  ]);

  transaction.upsert.mockClear();
  await applyRailwayMutations({
    ...scene,
    mutations: [{ type: "removeTrack", id: piece.id }],
  });
  expect(transaction.upsert).toHaveBeenCalledWith(
    expect.anything(),
    getLandscapeCellId(scene.layoutId, 0, 0),
    expect.objectContaining({ kind: "empty" }),
  );
  expect(transaction.upsert.mock.calls.every(([, id]) => id !== tree.id)).toBe(true);
});

it("leaves Jazz untouched when a layout is already tidy", async () => {
  const beginTransaction = vi.fn();
  const result = await tidyRailwayLayout({
    db: { beginTransaction } as unknown as JazzClient["db"],
    layoutId: "layout",
    joinCode: "join-code",
    actorId: "editor",
    pieces: [{ id: "track", kind: "straight-long", x: 0, y: 0, z: 0, rotation: 0 }],
    assets: [],
  });
  expect(beginTransaction).not.toHaveBeenCalled();
  expect(result.committed).toBeUndefined();
});

it("keeps a pending removal through stale snapshots and releases it on rejection or confirmation", async () => {
  const { scene, piece, transaction } = sharedScene();
  const container = document.createElement("div");
  const root = createRoot(container);
  const row: TrackPieceRow = {
    ...piece, layoutId: scene.layoutId, join_code: scene.joinCode,
    owner_id: scene.actorId, flipped: false, route: 0, signal: null, station: null,
  };
  const other = { ...row, id: "other" };
  function View({ rows }: { rows: TrackPieceRow[] }) {
    return <>{useVisibleTrackRows(scene.db, rows)?.map(({ id }) => id).join(",")}</>;
  }
  const render = (rows: TrackPieceRow[]) => act(() => root.render(<View rows={rows} />));
  async function remove() {
    let confirm!: () => void;
    let reject!: (error: Error) => void;
    const pending = new Promise<void>((resolve, fail) => {
      confirm = resolve;
      reject = fail;
    });
    const wait = vi.fn(() => pending);
    transaction.commit.mockResolvedValueOnce({ wait });
    await act(async () => {
      await applyRailwayMutations({ ...scene, mutations: [{ type: "removeTrack", id: piece.id }] });
    });
    expect(wait).toHaveBeenCalledWith({ tier: "global" });
    return { confirm, reject };
  }
  try {
    await render([row]);
    const first = await remove();
    await render([]);
    await render([row, other]);
    expect(container.textContent).toBe("other");
    await act(async () => first.reject(new Error("denied")));
    expect(container.textContent).toBe("switch,other");

    const second = await remove();
    await render([other]);
    await act(async () => second.confirm());
    expect(container.textContent).toBe("other");
    await render([row, other]);
    expect(container.textContent).toBe("switch,other");
  } finally {
    await act(() => root.unmount());
  }
});
