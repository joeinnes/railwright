import { afterEach, describe, expect, it } from "vitest";
import "../../src/styles.css";

describe("planner styles", () => {
  let fixture: HTMLElement | undefined;

  afterEach(() => fixture?.remove());

  it("always reserves the Parts box scrollbar gutter", () => {
    fixture = document.createElement("aside");
    fixture.className = "parts-box";
    document.body.appendChild(fixture);

    expect(getComputedStyle(fixture).scrollbarGutter).toBe("stable");
  });

  it("anchors the train throttle to the lower-right of the scene", () => {
    fixture = document.createElement("div");
    fixture.className = "canvas-region";
    fixture.style.width = "1000px";
    fixture.style.height = "600px";
    const throttle = document.createElement("label");
    throttle.className = "train-throttle";
    fixture.appendChild(throttle);
    document.body.appendChild(fixture);

    const throttleStyle = getComputedStyle(throttle);
    const regionBounds = fixture.getBoundingClientRect();
    const throttleBounds = throttle.getBoundingClientRect();
    expect(throttleStyle.position).toBe("absolute");
    expect(regionBounds.right - throttleBounds.right).toBeCloseTo(parseFloat(throttleStyle.right));
    expect(regionBounds.bottom - throttleBounds.bottom).toBeCloseTo(
      parseFloat(throttleStyle.bottom),
    );
  });
});
