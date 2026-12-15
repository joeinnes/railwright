import { expect, test } from "vitest";
import { getTrainConflicts } from "../../src/train-conflicts";
import type { TrackPlacement, TrainPlacement } from "../../src/track-model";

const straight: TrackPlacement = {
  id: "track", kind: "straight-long", x: 0, y: 0, z: 0, rotation: 0,
};
const a: TrainPlacement = {
  id: "a", pieceId: straight.id, pathIndex: 0, progress: 0.5, direction: 1,
};
const b: TrainPlacement = { ...a, id: "b", direction: -1 };
const pair = [["a", "b"]];

test("reports every pair once in stable order without changing simulation state", () => {
  const trains = [{ ...b, speed: 0 }, { ...a, id: "c" }, a];
  const before = structuredClone(trains);
  expect(getTrainConflicts(trains, [straight])).toEqual([["a", "b"], ["a", "c"], ["b", "c"]]);
  expect(trains).toEqual(before);
});

test("opposing engines can be clear on the same track or overlap across a joint", () => {
  const end = { ...a, progress: 0.95 };
  const start = { ...b, progress: 0.05 };
  expect(getTrainConflicts([start, end], [straight])).toEqual([]);
  const next = { ...straight, id: "next", x: 216 };
  expect(getTrainConflicts([end, { ...start, pieceId: next.id }], [straight, next])).toEqual(pair);
});

test("a crossing stays blocked until the coach clears the other path", () => {
  const crossing = { ...straight, kind: "crossing" as const };
  const next = { ...straight, id: "next", x: 180 };
  const across = { ...b, pathIndex: 1 };
  const leaving = { ...a, pieceId: next.id, progress: 0 };
  // At x=72 the coach is at x=30, just clear of the perpendicular engine.
  expect(getTrainConflicts([leaving, across], [crossing, next])).toEqual([]);
  expect(getTrainConflicts([{ ...a, progress: 0.9 }, across], [crossing])).toEqual(pair);
  expect(getTrainConflicts([a, across], [crossing])).toEqual(pair);
});

test("a trailing coach follows the previous piece through a joint", () => {
  const next = { ...straight, id: "next", x: 216 };
  const other = { ...straight, id: "other", x: 70, rotation: 90 };
  const leaving = { ...a, pieceId: next.id, progress: 4 / 216 };
  const across = { ...b, pieceId: other.id };
  expect(getTrainConflicts([leaving, across], [straight, next, other])).toEqual(pair);
  expect(getTrainConflicts([leaving, across], [next, other])).toEqual([]);
});

test("a mirrored curve places the engine at its actual arc midpoint", () => {
  const curve = { ...straight, kind: "curve-large" as const, mirrored: true };
  // Midpoint of a 216 mm radius 45 degree arc, relative to the chord centre.
  const sagitta = 216 * (1 - Math.cos(Math.PI / 8));
  const other = {
    ...straight, id: "other", x: sagitta * Math.sin(Math.PI / 8),
    y: sagitta * Math.cos(Math.PI / 8) + 10, rotation: -22.5,
  };
  const train = { ...a, id: "b", pieceId: other.id };
  expect(getTrainConflicts([a, train], [curve, other])).toEqual(pair);
  expect(getTrainConflicts([a, train], [{ ...curve, mirrored: false }, other])).toEqual([]);
});

test("coach-to-coach overlap is detected even when both engines have cleared", () => {
  expect(getTrainConflicts([{ ...a, progress: 0.7 }, { ...b, progress: 0.3 }], [straight])).toEqual(pair);
});

test("parallel tracks use width along the local normal, including diagonal edge contact", () => {
  const first = { ...straight, rotation: 45 };
  const train = { ...a, id: "b", pieceId: "parallel" };
  function parallel(offset: number) {
    const d = offset / Math.SQRT2;
    return { ...first, id: train.pieceId, x: -d, y: d };
  }
  expect(getTrainConflicts([a, train], [first, parallel(20)])).toEqual([]);
  expect(getTrainConflicts([a, train], [first, parallel(19)])).toEqual(pair);
});

test("a bridge clears the lower train and ramp height follows progress and flip", () => {
  const lower = { ...straight, id: "lower", rotation: 90, x: 54 };
  const across = { ...b, pieceId: lower.id };
  const engine = { ...a, progress: 0.75 };
  const ramp = { ...straight, kind: "ascending" as const };
  expect(getTrainConflicts([engine, across], [{ ...straight, z: 48 }, lower])).toEqual([]);
  expect(getTrainConflicts([engine, across], [ramp, lower])).toEqual([]);
  expect(getTrainConflicts([engine, across], [{ ...ramp, flipped: true }, lower])).toEqual(pair);
});

test("derailed and unresolved placements do not create phantom conflicts at the origin", () => {
  for (const invalid of [{ derailed: true }, { pieceId: "gone" }, { pathIndex: 9 }, { progress: NaN }]) {
    expect(getTrainConflicts([a, { ...b, ...invalid }], [straight])).toEqual([]);
  }
});
