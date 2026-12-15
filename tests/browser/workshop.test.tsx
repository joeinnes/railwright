import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { modelGeometry, finishes, type Finish } from "../../src/workshop.js";
import {
  buildStarterLoop,
  getOpenConnectors,
  trackOccupiesLandscapeCell,
} from "../../src/track-model.js";
describe("Railwright model sets", () => {
  it("leaves a clear village inside a closed starter circuit", () => {
    const loop = buildStarterLoop();
    expect(loop).toHaveLength(8);
    expect(loop.flatMap((piece) => getOpenConnectors(piece, loop))).toEqual([]);
    for (const x of [-1, 0, 1])
      expect(loop.some((piece) => trackOccupiesLandscapeCell(piece, x, 0))).toBe(false);
  });
  for (const finish of Object.keys(finishes) as Finish[]) {
    it("fits each " + finish + " vehicle between the couplings and seats it on the rails", () => {
      for (const style of ["classic", "freight", "passenger", "bullet", "city", "tram"] as const) {
        for (const part of ["engine", "coach"] as const) {
          const geometry = modelGeometry(`${style}-${part}`, finish);
          expect(geometry.boundingBox!.min.y).toBeCloseTo(0);
          expect(geometry.boundingBox!.getSize(new Vector3()).x).toBeLessThan(42);
          expect(geometry.attributes.position.count).toBe(geometry.attributes.color.count);
        }
      }
    });
  }
});
