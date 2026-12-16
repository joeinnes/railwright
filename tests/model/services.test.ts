import { expect, test } from "vitest";
import { Driver } from "../../src/driver.js";
import { isService, ServiceRun, validateService, type Service } from "../../src/services.js";
import {
  buildStarterLoop, operationsAhead, placeAtOpenEnd, placeTrain, type TrackPlacement,
} from "../../src/track-model.js";

function station(id: string, x: number): TrackPlacement {
  return { id, station: id.toUpperCase(), x, y: 0, z: 0, rotation: 0, kind: "straight-long" };
}
const a = station("a", 0), b = station("b", 216), c = station("c", 432);
const line = [a, b, c];
const stop = (pieceId: string, seconds: number) => ({ pieceId, seconds });
const service: Service = {
  id: "0", name: "Express", direction: 1, stops: [stop("a", 0), stop("c", 10)],
};

test("rejects invalid unknown data without throwing and accepts inclusive bounds", () => {
  const max = { ...service, id: "x".repeat(64), name: "x".repeat(48),
    stops: Array.from({ length: 20 }, (_, i) => stop(i % 2 ? "a" : "c", i === 19 ? 3600 : i)) };
  expect(isService(max)).toBe(true);
  for (const invalid of [
    null, false, 0, [], {}, "service", { ...service, id: " " }, { ...service, name: "" },
    { ...max, id: max.id + "x" }, { ...max, name: max.name + "x" },
    { ...service, direction: 0 }, { ...service, direction: "1" },
    ...[null, {}, [], [null, null], Array(2), [stop("a", 0)], [...max.stops, stop("c", 3600)],
      [stop("a", 1), stop("c", 2)], [stop(" ", 0), stop("a", 1)],
      [stop("a", 0), stop("a", 1)], [stop("a", 0), stop("b", 3), stop("c", 2)],
      ...[0, -1, 1.2, Infinity, NaN, 3601, "2"].map((seconds) => [stop("a", 0), { pieceId: "c", seconds }]),
    ].map((stops) => ({ ...service, stops })),
  ]) {
    expect(isService(invalid)).toBe(false);
    expect(validateService(invalid, line)).toBeTruthy();
  }
});

test("requires named stations reachable in the chosen direction and allows express services", () => {
  expect(validateService(service, line)).toBeUndefined();
  expect(validateService(service, [a, c])).toBeTruthy();
  expect(validateService(service, [a, b, { ...c, station: " " }])).toBeTruthy();
  expect(validateService({ ...service, direction: -1 }, line)).toBeTruthy();
  expect(validateService({ ...service, direction: -1, stops: [stop("c", 0), stop("a", 8)] }, line))
    .toBeUndefined();
  expect(validateService({ ...service, stops: [stop("a", 0), stop("c", 8), stop("b", 12)] }, line))
    .toBeTruthy();
});

test("carries entry direction through a reversed piece and follows the selected switch", () => {
  const local = { ...service, stops: [stop("a", 0), stop("b", 5), stop("c", 10)] };
  expect(validateService(local, [a, { ...b, rotation: 180, polaritySwapped: true }, c])).toBeUndefined();
  const junction = { ...b, kind: "switch-straight" as const, route: 0 };
  const branch = { ...placeAtOpenEnd("straight-long", [junction], junction.id), station: "Branch" };
  const branchService = { ...service, stops: [stop("a", 0), stop(branch.id, 8)] };
  expect(validateService(branchService, [a, junction, c, branch])).toBeTruthy();
  expect(validateService(branchService, [a, { ...junction, route: 1 }, c, branch])).toBeUndefined();
});

test("loop services can repeat stops on later laps and unreachable stations terminate", () => {
  const loop = buildStarterLoop();
  loop[0].station = "A";
  loop[4].station = "B";
  const circuit = { ...service, stops: Array.from({ length: 20 }, (_, i) => stop(loop[i % 2 * 4].id, i * 25)) };
  expect(validateService(circuit, loop)).toBeUndefined();
  expect(validateService({ ...service, stops: [stop(loop[0].id, 0), stop("c", 20)] }, [...loop, c]))
    .toBeTruthy();
});

function fixture() {
  const driver = new Driver(placeTrain(a), line);
  const run = new ServiceRun(service, line);
  function frame(dt: number) {
    driver.operations = operationsAhead(driver.train, line, []);
    driver.step(line, dt);
    run.tick(dt, driver);
  }
  return { run, driver, frame };
}

test("scores only completed boarding, times arrival before dwell and ignores unlisted stops", () => {
  const { driver, run, frame } = fixture();
  frame(2);
  expect(run.index).toBe(0);
  frame(1);
  expect(run.results[0]).toEqual({ name: "A", arrival: 0, target: 0, errorMm: 0, points: 100 });
  frame(1);
  driver.train.pieceId = "b";
  frame(3);
  expect(run.index).toBe(1);
  frame(3);
  driver.train.pieceId = "c";
  frame(3);
  expect(run.results[1]).toEqual({ name: "C", arrival: 10, target: 10, errorMm: 0, points: 100 });
  expect(run.complete).toBe(true);
  expect(run.score).toBe(100);
  frame(1);
  expect(run.elapsed).toBe(13);
  expect(run.index).toBe(2);
});

test("timing, precision and hard braking each reduce points", () => {
  function points(arrival: number, error: number, brake: number) {
    const { driver, run, frame } = fixture();
    frame(3);
    driver.speed = 10;
    driver.brake = brake;
    frame(0.05);
    frame(0.95);
    frame(arrival - 4);
    driver.train = { ...driver.train, pieceId: "c", progress: 0.5 + error / 216 };
    frame(3);
    return run.results[1].points;
  }
  expect(points(10, 0, 2)).toBe(100);
  expect(points(14, 0, 2)).toBe(80);
  expect(points(6, 0, 2)).toBe(80);
  expect(points(10, 9, 2)).toBe(85);
  expect(points(10, 0, 5)).toBe(80);
});

test("missing a platform, reversing or starting an invalid run ends scoring", () => {
  for (const reverse of [false, true]) {
    const { driver, run, frame } = fixture();
    frame(3);
    if (reverse) driver.turn(line);
    else driver.train = { ...driver.train, pieceId: "c", progress: 0.6 };
    frame(0.05);
    expect(run.failure).toBeTruthy();
    expect(run.complete).toBe(false);
    frame(5);
    expect(run.index).toBe(1);
  }
  expect(new ServiceRun(service, [a]).failure).toBeTruthy();
});

test("a real drive boards at the origin, passes the unlisted station and stops at the destination", () => {
  const { driver, run, frame } = fixture();
  for (let i = 0; i < 60; i++) frame(0.05);
  driver.throttle = 3;
  for (let i = 0; i < 400 && !run.complete && !run.failure; i++) {
    const station = driver.operations.station;
    if (station?.id === "c" && station.distance <= 22) {
      driver.throttle = 0;
      driver.brake = 3;
    }
    frame(0.05);
  }
  expect(run.failure).toBeUndefined();
  expect(run.complete).toBe(true);
  expect(run.results.map((result) => result.name)).toEqual(["A", "C"]);
  expect(run.results[1].errorMm).toBeLessThan(5);
  expect(run.score).toBeGreaterThan(85);
});

test("a disappearing station during boarding cannot earn service credit", () => {
  const { driver, run, frame } = fixture();
  frame(1);
  driver.operations = {};
  driver.step(line, 2);
  run.tick(2, driver);
  expect(driver.passengers).toBe(0);
  expect(driver.dwell).toBe(0);
  expect(run.results).toEqual([]);
});
