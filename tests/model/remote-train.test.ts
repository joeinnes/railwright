import { expect, test } from "vitest";
import { RemoteTrainMotion } from "../../src/remote-train.js";
import { advanceTrain, placeTrain, type TrackPlacement } from "../../src/track-model.js";

const long: TrackPlacement = { id: "a", kind: "straight-long", x: 0, y: 0, z: 0, rotation: 0 };
const start = { ...placeTrain(long), speed: 0, progress: 0.25 };
const end = { ...start, progress: 0.5 };

test("plays parked checkpoints smoothly, ignores duplicate samples and never overshoots", () => {
  for (const fps of [30, 60, 120]) {
    const motion = new RemoteTrainMotion();
    expect(motion.frame(start, [long], 0, start)).toEqual(start);
    for (let i = 1; i <= fps; i++) {
      const pose = motion.frame({ ...end }, [long], 1 / fps, end);
      expect(pose.progress).toBeCloseTo(0.25 + 0.25 * Math.min(1, (2 * i) / fps), 8);
    }
    expect(motion.frame(end, [long], 10, end)).toEqual(end);
  }
});

test("retargets an early sample from the displayed position and can move backwards", () => {
  const motion = new RemoteTrainMotion();
  const reverse = { ...end, direction: -1 as const };
  motion.frame(reverse, [long], 0, reverse);
  const midway = motion.frame({ ...reverse, progress: 0.3 }, [long], 0.25, reverse);
  expect(midway.progress).toBeCloseTo(0.4);
  const next = { ...reverse, progress: 0.2 };
  expect(motion.frame(next, [long], 0, next)).toEqual(midway);
  expect(motion.frame(next, [long], 0.25, next).progress).toBeCloseTo(0.3);
  expect(motion.frame(next, [long], 1, next)).toEqual(next);
});

test("follows connected paths through multiple joints and reverse-facing track", () => {
  const pieces = Array.from({ length: 4 }, (_, i) => ({
    ...long,
    id: String(i),
    x: 54 * i,
    kind: "straight-mini" as const,
  }));
  const reversed = {
    ...long,
    id: "b",
    x: 162,
    rotation: 180,
    kind: "straight-short" as const,
    polaritySwapped: true,
  };
  const branch = { ...long, id: "switch", kind: "switch-straight" as const, x: 216, route: 1 };
  for (const rails of [pieces, [long, reversed], [long, branch]]) {
    const from = { ...placeTrain(rails[0]), progress: 0.9 };
    const to = advanceTrain(from, rails, 105);
    const motion = new RemoteTrainMotion();
    motion.frame(from, rails, 0, from);
    for (let i = 1; i <= 5; i++) {
      const actual = motion.frame(to, rails, 0.1, to);
      const expected = advanceTrain(from, rails, 21 * i);
      expect(actual.pieceId).toEqual(expected.pieceId);
      expect(actual.direction).toEqual(expected.direction);
      expect(actual.pathIndex).toEqual(expected.pathIndex);
      expect(actual.progress).toBeCloseTo(expected.progress, 7);
    }
  }
});

test("snaps disconnected placements and keeps Free Play's simulated pose", () => {
  const motion = new RemoteTrainMotion();
  motion.frame(start, [long], 0, start);
  const elsewhere = { ...long, id: "elsewhere", x: 500 };
  const parked = { ...end, pieceId: elsewhere.id };
  expect(motion.frame(parked, [long, elsewhere], 0.1, parked)).toEqual(parked);
  const moving = { ...start, speed: 3 };
  const live = { ...moving, progress: 0.75 };
  expect(motion.frame(moving, [long], 0.1, live)).toBe(live);
  expect(motion.frame({ ...start, derailed: true }, [long], 0.1, live)).toBe(live);
  expect(motion.frame(end, [long], 0.1, end)).toBe(end);
});

test("a removed source rail cancels interpolation immediately", () => {
  const motion = new RemoteTrainMotion();
  const next = { ...long, id: "next", x: 216 };
  const from = { ...start, progress: 0.8 };
  const to = { ...end, pieceId: next.id, progress: 0.2 };
  motion.frame(from, [long, next], 0, from);
  expect(motion.frame(to, [long, next], 0.1, to).pieceId).toBe(long.id);
  expect(motion.frame(to, [next], 0.1, to)).toEqual(to);
});

test("preserves a Free Play stop until the saved checkpoint arrives", () => {
  const motion = new RemoteTrainMotion();
  const live = { ...end, progress: 0.7 };
  motion.frame({ ...start, speed: 1 }, [long], 0, live);
  expect(motion.frame(start, [long], 0.05, live)).toEqual(live);
  expect(motion.frame(start, [long], 0.05, live)).toEqual(live);
  expect(motion.frame(live, [long], 0.05, live)).toEqual(live);
});
