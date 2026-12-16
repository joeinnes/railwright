import { expect, test } from "vitest";
import {
  buildStarterLoop, operationsAhead, placeAtOpenEnd, signalAspect,
  type TrackPlacement, type TrainPlacement,
} from "../../src/track-model.js";

function straight(id: string, x: number): TrackPlacement {
  return { id, x, y: 0, z: 0, rotation: 0, kind: "straight-long", signal: true };
}
function engine(pieceId: string, progress = 0.5, direction: 1 | -1 = 1): TrainPlacement {
  return { id: "other", pieceId, pathIndex: 0, progress, direction };
}
const a = straight("a", 0);
const b = { ...straight("b", 216), station: "Market" };
const c = straight("c", 432);
const line = [a, b, c];

test("red takes priority, amber protects the second block, and the third is clear", () => {
  const aspect = (...others: TrainPlacement[]) => signalAspect(a, 1, line, others);
  expect(aspect()).toBe("green");
  expect(aspect(engine("a", 0.25))).toBe("green");
  expect(aspect(engine("a", 0.5))).toBe("red");
  expect(aspect(engine("b", 0.4, -1))).toBe("red");
  expect(aspect(engine("b", 0.55))).toBe("red"); // coach behind the signal
  expect(aspect(engine("b", 0.5, -1))).toBe("amber");
  expect(aspect(engine("b", 0.8))).toBe("amber");
  expect(aspect(engine("c", 0.9))).toBe("green");
  expect(aspect(engine("b", 0.8), { ...engine("b", 0.2), id: "third" })).toBe("red");
});

test("a coach can foul the last block across a joint in reverse", () => {
  const short = { ...straight("short", 135), kind: "straight-mini" as const };
  const pieces = [a, short];
  expect(signalAspect(short, -1, pieces, [engine("a", 0.99, -1)])).toBe("red");
  expect(signalAspect(short, 1, pieces, [engine("a", 0.99, -1)])).toBe("red");
  expect(signalAspect(short, 1, pieces, [engine("a", 0.9, -1)])).toBe("green");
});

test("reports independent next markers in both directions, excluding own and unresolved trains", () => {
  const train = { ...engine("a", 0.25), id: "me" };
  const others = [train, { ...engine("a", 0.8), id: "me" }, { ...engine("b", 0.1), derailed: true },
    engine("gone"), { ...engine("a", 0.9), pathIndex: 4 }];
  expect(operationsAhead(train, line, others)).toEqual({
    signal: { id: "a", distance: 54, aspect: "green" },
    station: { id: "b", name: "Market", distance: 270 },
  });
  expect(operationsAhead({ ...train, pieceId: "c", direction: -1 }, line, [engine("a", 0.9)])).toEqual({
    signal: { id: "b", distance: 162, aspect: "red" },
    station: { id: "b", name: "Market", distance: 162 },
  });
  expect(operationsAhead(engine("c", 0.9), line, [])).toEqual({});
  expect(operationsAhead(engine("missing"), line, [])).toEqual({});
});

test("keeps a passed station for exactly 18 mm without retaining a passed signal", () => {
  for (const direction of [1, -1] as const) {
    const at = (mm: number) => operationsAhead(engine("b", 0.5 + direction * mm / 216, direction), line, []);
    expect(at(0).station?.distance).toBe(0);
    expect(at(18).station?.distance).toBeCloseTo(-18);
    expect(at(18).signal?.distance).toBeCloseTo(198);
    expect(at(18.01).station).toBeUndefined();
  }
});

test("switch selection controls both marker visibility and occupancy", () => {
  const junction = { ...b, kind: "switch-straight" as const, route: 1 };
  const branch = { ...placeAtOpenEnd("straight-long", [junction], junction.id), station: "Branch" };
  const pieces = [a, junction, branch, c];
  expect(operationsAhead(engine("a", 0.75), pieces, []).station?.distance)
    .toBeCloseTo(54 + 216 * Math.PI / 8, 2);
  expect(signalAspect(a, 1, pieces, [engine("b", 0.25)])).toBe("green");
  expect(signalAspect(a, 1, pieces, [{ ...engine("b", 0.25), pathIndex: 1 }])).toBe("red");
  expect(operationsAhead(engine("b", 0.25), pieces, []).station).toBeUndefined();
  expect(operationsAhead({ ...engine("b", 0.75), pathIndex: 1 }, pieces, []).station?.name).toBe("Branch");
});

test("uses 3D length on grades and ignores disconnected markers", () => {
  const ramp = { ...a, kind: "ascending" as const, signal: false };
  expect(operationsAhead(engine("a"), [ramp, b], [])).toEqual({});
  const high = { ...b, z: 48 };
  expect(operationsAhead(engine("a"), [ramp, high], []).station?.distance)
    .toBeCloseTo(Math.hypot(108, 24) + 108);
});

test("loops terminate, including a single signal behind the train on its current path", () => {
  const loop = buildStarterLoop();
  const train = engine(loop[0].id, 0.75);
  expect(operationsAhead(train, [...loop, { ...b, y: 10000 }], [])).toEqual({});
  loop[0].signal = true;
  const ops = operationsAhead(train, loop, [{ ...engine(loop[0].id, 0.2), id: "parked" }]);
  expect(ops.signal?.distance).toBeCloseTo(7.75 * 216 * Math.PI / 4, 1);
  expect(ops.signal?.aspect).toBe("red");
});

test("tracks a reversed exit beyond the speed warning horizon without mutating placements", () => {
  const pieces = Array.from({ length: 8 }, (_, i) => ({
    ...straight(String(i), (i - 4) * 216), signal: false,
  }));
  const last = { ...pieces.pop()!, rotation: 180, polaritySwapped: true, signal: true, station: "End" };
  const route = [...pieces, last];
  const before = structuredClone(route);
  const train = { ...engine("0"), id: "driver" };
  expect(operationsAhead(train, route, [engine(last.id, 0.2)])).toEqual({
    signal: { id: last.id, distance: 1512, aspect: "red" },
    station: { id: last.id, name: "End", distance: 1512 },
  });
  expect(route).toEqual(before);
});

test("directed blocks wrap past the end of the piece list on a loop", () => {
  const loop = buildStarterLoop();
  loop[7].signal = loop[1].signal = loop[3].signal = true;
  expect(signalAspect(loop[7], 1, loop, [engine(loop[0].id)])).toBe("red");
  expect(signalAspect(loop[7], 1, loop, [engine(loop[2].id)])).toBe("amber");
  expect(signalAspect(loop[7], 1, loop, [engine(loop[4].id)])).toBe("green");
});
