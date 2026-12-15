import { expect, test } from "vitest";
import {
  advanceTrain, getRideCameraPose, getTrainPoint, getTrainPose, getTrainPoseAtOffset,
  placeTrain, trainSpeedMmPerSecond, type TrackPlacement,
} from "../../src/track-model";

const base: TrackPlacement = { id: "a", kind: "straight-long", x: 0, y: 0, z: 0, rotation: 0 };

test("throttle governs distance in mm, independent of straight length and frame rate", () => {
  expect([0, 1, 2, 3, 4, 5].map(trainSpeedMmPerSecond)).toEqual([0, 14.4, 28.8, 57.6, 115.2, 230.4]);
  for (const kind of ["straight-mini", "straight-short", "straight-medium", "straight-long"] as const) {
    const piece = { ...base, kind };
    const start = { ...placeTrain(piece), progress: 0.2 };
    for (const fps of [30, 60, 120]) {
      let train = start;
      for (let i = 0; i < fps / 2; i++) {
        train = advanceTrain(train, [piece], trainSpeedMmPerSecond(3) / fps);
      }
      expect(getTrainPoint(train, [piece])!.x - getTrainPoint(start, [piece])!.x).toBeCloseTo(28.8, 8);
    }
  }
});

test("carries distance through mixed lengths in either direction and stops at open ends", () => {
  const mini = { ...base, kind: "straight-mini" as const };
  const long = { ...base, id: "b", x: 135 };
  const pieces = [mini, long];
  const start = placeTrain(mini);
  const end = advanceTrain(start, pieces, 81);
  expect(end).toMatchObject({ pieceId: long.id, progress: 0.25, direction: 1 });
  expect(advanceTrain(end, pieces, -81)).toEqual(start);
  expect(advanceTrain({ ...end, direction: -1 }, pieces, 81)).toEqual({ ...start, direction: -1 });
  expect(advanceTrain(end, pieces, 500).progress).toBe(1);
  expect(advanceTrain(end, pieces, -500).progress).toBe(0);
});

test("follows a selected branch and measures curve length along the arc", () => {
  const junction = { ...base, id: "switch", kind: "switch-straight" as const, x: 216, route: 1 };
  const start = { ...placeTrain(base), progress: 1 };
  const train = advanceTrain(start, [base, junction], 40);
  expect(train).toMatchObject({ pieceId: "switch", pathIndex: 1 });
  expect(train.progress * 216 * Math.PI / 4).toBeCloseTo(40, 2);
});

test("counts elevation change as distance in both directions across a ramp joint", () => {
  const ramp = { ...base, kind: "ascending" as const };
  const high = { ...base, id: "high", x: 216, z: 48 };
  const pieces = [ramp, high];
  const distance = Math.hypot(216, 48) / 2 + 27;
  const end = advanceTrain(placeTrain(ramp), pieces, distance);
  expect(end.pieceId).toBe(high.id);
  expect(end.progress).toBeCloseTo(0.125, 9);
  expect(advanceTrain(end, pieces, -distance).progress).toBeCloseTo(0.5, 9);
});

test("missing pieces and paths have no position, coach or camera and recover unchanged", () => {
  const crossing = { ...base, kind: "crossing" as const };
  const train = Object.freeze({ ...placeTrain(crossing), pathIndex: 1 });
  for (const pieces of [[], [base]]) {
    expect(getTrainPoint(train, pieces)).toBeUndefined();
    expect(getTrainPose(train, pieces)).toBeUndefined();
    expect(getTrainPoseAtOffset(train, pieces, -42)).toBeUndefined();
    expect(getRideCameraPose(train, pieces)).toBeUndefined();
    expect(advanceTrain(train, pieces, 12)).toEqual(train);
  }
  expect(getTrainPose(train, [crossing])).toBeDefined();
  expect(getRideCameraPose(train, [crossing])).toBeDefined();
});

test("a reverse-oriented joint changes facing without losing distance", () => {
  const reversed = { ...base, id: "b", rotation: 180, x: 162, kind: "straight-short" as const, polaritySwapped: true };
  const pieces = [base, reversed];
  const start = placeTrain(base);
  const end = advanceTrain(start, pieces, 135);
  expect(end).toMatchObject({ pieceId: "b", direction: -1, progress: 0.75 });
  expect(advanceTrain(end, pieces, -135)).toEqual(start);
});

test("a single long advance carries distance past eight joints", () => {
  const pieces = Array.from({ length: 12 }, (_, i) => ({
    ...base, id: String(i), x: i * 54, kind: "straight-mini" as const,
  }));
  const end = advanceTrain(placeTrain(pieces[0]), pieces, 540);
  expect(end).toMatchObject({ pieceId: "10", progress: 0.5 });
});
