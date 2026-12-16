import { expect, test, vi } from "vitest";
import { Driver } from "../../src/driver.js";
import { placeTrain, type TrackPlacement } from "../../src/track-model.js";

const track: TrackPlacement = {
  id: "a",
  kind: "straight-long",
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
};
const pieces = [track];
const station = { id: "s", name: "Market", distance: 0 };
const red = { id: "r", aspect: "red" as const, distance: 95 };
const tick = (d: Driver, frames: number) => {
  for (let i = 0; i < frames; i++) d.step(pieces, 0.05);
};

test("approaches a red under power, stops short, holds and restarts on green", () => {
  const d = new Driver(placeTrain(track), pieces);
  const start = d.train.progress;
  d.throttle = 5;
  let braked = false;
  for (let i = 0; i < 100; i++) {
    const distance = red.distance - (d.train.progress - start) * 216;
    d.operations = { signal: { ...red, distance } };
    d.step(pieces, 0.05);
    braked ||= d.signalBrake;
    expect(distance).toBeGreaterThanOrEqual(7.99);
  }
  expect(braked).toBe(true);
  expect(d.signalHold).toBe(true);
  expect(d.speed).toBe(0);
  expect(d.throttle).toBe(0);
  expect((d.train.progress - start) * 216).toBeCloseTo(87, 1);
  d.throttle = 4;
  tick(d, 5);
  expect(d.speed).toBe(0);
  d.operations = { signal: { ...red, aspect: "green", distance: 8 } };
  tick(d, 1);
  expect(d.signalHold).toBe(false);
  d.throttle = 1;
  tick(d, 1);
  expect(d.speed).toBeGreaterThan(0);
});

test("a late red clamps travel, while amber permits movement", () => {
  const d = new Driver(placeTrain(track), pieces);
  d.speed = 180;
  const start = d.train.progress;
  d.operations = { signal: { ...red, distance: 9 } };
  tick(d, 1);
  expect((d.train.progress - start) * 216).toBeCloseTo(1);
  expect(d.signalHold).toBe(true);
  d.operations = { signal: { ...red, aspect: "amber", distance: 8 } };
  d.throttle = 1;
  tick(d, 1);
  expect(d.speed).toBeGreaterThan(0);
});

test.each([-18, 0, 18])(
  "boards once at %i mm, then serves a new lap",
  (distance) => {
    const d = new Driver(placeTrain(track), pieces);
    const whistle = vi.spyOn(d, "whistle");
    d.operations = { station: { ...station, distance } };
    tick(d, 59);
    expect(d.passengers).toBe(0);
    d.throttle = 5;
    tick(d, 1);
    expect(d.speed).toBe(0);
    expect(d.passengers).toBe(distance === 0 ? 8 : 6);
    const first = d.passengers;
    tick(d, 80);
    expect(d.passengers).toBe(first);
    expect(whistle).toHaveBeenCalledTimes(1);
    d.operations = { station: { ...station, distance: 500 } };
    tick(d, 1);
    d.operations = { station: { ...station, distance } };
    tick(d, 60);
    expect(d.passengers).toBe(2 * first);
    expect(whistle).toHaveBeenCalledTimes(2);
  },
);

test("no boarding while moving or stopped outside the platform", () => {
  const d = new Driver(placeTrain(track), pieces);
  d.operations = { station: { ...station, distance: 19 } };
  tick(d, 70);
  d.operations = { station };
  d.speed = 10;
  d.throttle = 1;
  tick(d, 70);
  expect(d.passengers).toBe(0);
  expect(d.dwell).toBe(0);
});

test("a red at a platform delays the departure whistle until clear", () => {
  const d = new Driver(placeTrain(track), pieces);
  const whistle = vi.spyOn(d, "whistle");
  d.operations = { station, signal: { ...red, distance: 8 } };
  tick(d, 80);
  expect(d.passengers).toBeGreaterThan(0);
  expect(whistle).not.toHaveBeenCalled();
  d.operations = { station };
  tick(d, 10);
  expect(whistle).toHaveBeenCalledTimes(1);
});
