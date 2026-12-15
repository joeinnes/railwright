import type { JazzClient } from "jazz-tools/react";
import { expect, it, vi } from "vitest";
import { applyRailwayEdit } from "../../src/railway-ai-actions.js";

it("keeps generated scenery off tiles occupied by rail", async () => {
  const transaction = {
    insert: vi.fn(() => ({ id: "created-track" })),
    update: vi.fn(),
    delete: vi.fn(),
    upsert: vi.fn(),
    commit: vi.fn(async () => ({ wait: vi.fn(async () => {}) })),
    rollback: vi.fn(async () => {}),
  };
  const track = {
    id: "existing-track",
    layoutId: "layout",
    join_code: "join-code",
    kind: "straight-long",
    x: 0,
    y: -216,
    z: 0,
    rotation: 0,
    flipped: false,
    route: 0,
    owner_id: "actor",
  };
  const balancingTrack = {
    ...track,
    id: "balancing-track",
    kind: "straight-mini",
    y: 216,
  };
  const db = {
    all: vi
      .fn()
      .mockResolvedValueOnce([track, balancingTrack])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([track, balancingTrack])
      .mockResolvedValueOnce([]),
    beginTransaction: vi.fn(() => transaction),
  } as unknown as JazzClient["db"];

  await applyRailwayEdit({
    db,
    layoutId: "layout",
    joinCode: "join-code",
    actorId: "actor",
    sceneryKinds: ["tree"],
    catalogue: {
      trackKinds: ["straight-long", "straight-mini"],
      sceneryKinds: ["tree"],
    },
    command: {
      kind: "plan",
      plan: {
        message: "Added a tree.",
        tracks: [],
        scenery: ["tree"],
        actions: [],
      },
    },
  });

  const sceneryWrite = transaction.upsert.mock.calls.find((call) => call[2]?.kind === "tree");
  expect(sceneryWrite).toBeDefined();
  expect(sceneryWrite?.[2]).not.toMatchObject({ x: 0, y: -216 });
});

it("does not roll back an edit which committed before Global settlement failed", async () => {
  const settlementError = new Error("Global settlement failed");
  const rollback = vi.fn(async () => {});
  const transaction = {
    insert: vi.fn(() => ({ id: "created-track" })),
    update: vi.fn(),
    delete: vi.fn(),
    upsert: vi.fn(),
    commit: vi.fn(async () => ({
      wait: vi.fn(async () => {
        throw settlementError;
      }),
    })),
    rollback,
  };
  const db = {
    all: vi.fn(async () => []),
    beginTransaction: vi.fn(() => transaction),
  } as unknown as JazzClient["db"];

  await expect(
    applyRailwayEdit({
      db,
      layoutId: "layout",
      joinCode: "join-code",
      actorId: "actor",
      sceneryKinds: [],
      catalogue: { trackKinds: ["straight-short"], sceneryKinds: [] },
      command: {
        kind: "plan",
        plan: {
          message: "Added a straight.",
          tracks: ["straight-short"],
          scenery: [],
          actions: [],
        },
      },
    }),
  ).rejects.toBe(settlementError);
  expect(transaction.commit).toHaveBeenCalledOnce();
  expect(rollback).not.toHaveBeenCalled();
});
