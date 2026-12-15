import type { JazzClient } from "jazz-tools/react";
import { expect, it, vi } from "vitest";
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
