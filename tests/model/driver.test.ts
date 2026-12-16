import { test, expect } from "vitest";
import { Driver, velocity } from "../../src/driver.js";
import {
  placeTrain,
  placeAtOpenEnd,
  driverRoute,
  buildStarterLoop,
  type TrackPlacement,
} from "../../src/track-model.js";
const base: TrackPlacement = {
  id: "a",
  kind: "straight-long",
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
};
test("momentum, coasting, grade, load and emergency braking", () => {
  const v = velocity(40, 5, 0, 0, 1, 0.1);
  expect(v).toBeCloseTo(45.2);
  expect(velocity(40, 5, 0, 0.2, 1, 0.1)).toBeLessThan(v);
  expect(velocity(40, 5, 0, 0, 1.5, 0.1)).toBeLessThan(v);
  expect(velocity(40, 0, 0, -0.2, 1, 0.1)).toBeGreaterThan(40);
  expect(velocity(40, 0, 0, 0, 1, 0.1)).toBe(39);
  expect(velocity(40, 0, 5, 0, 1, 0.1)).toBe(26);
  expect(velocity(1, 0, 5, 0, 1, 0.1)).toBe(0);
});
test("warns about the open end and stops there, then allows reversing", () => {
  const d = new Driver(placeTrain(base), [base]);
  expect(d.route).toMatchObject({ next: 0, ahead: 108 });
  d.throttle = 5;
  d.turn([base]);
  expect(d.reverse).toBe(false);
  for (let i = 0; i < 70; i++) d.step([base], 0.05);
  expect(d.speed).toBe(0);
  expect(d.train.progress).toBe(1);
  d.turn([base]);
  expect(d.route?.ahead).toBe(216);
});
test("a short curve changes the limit before the driver reaches it", () => {
  const bend = placeAtOpenEnd("curve-short", [base]);
  expect(driverRoute(placeTrain(base), [base, bend])).toMatchObject({
    limit: 5,
    next: 2,
    ahead: 108,
  });
});
test("measures actual speed before derailment", () => {
  const loop = buildStarterLoop();
  const d = new Driver(placeTrain(loop[0]), loop);
  expect(d.route?.limit).toBe(4);
  let failures = 0;
  d.throttle = 5;
  const tick = () => d.step(loop, 0.05, undefined, () => failures++);
  for (let i = 0; i < 30; i++) tick();
  expect(failures).toBe(0);
  for (let i = 0; i < 40; i++) tick();
  expect(failures).toBe(1);
});
