import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { TrackCanvas } from "../../src/TrackCanvas.js";

vi.mock("../../src/RailwayScene3D.js", async () => ({
  FinishContext: (await import("react")).createContext("wood"),
  RailwayScene3D: () => <div data-testid="scene" />,
}));
vi.mock("../../src/workshop.js", () => ({
  picture: vi.fn(() => "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="),
}));

it("defers both WebGL renderers until the first layout is selected", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const start = vi.fn();
  const render = (pending: boolean) =>
    root.render(
      <TrackCanvas
        key={pending ? undefined : "first-layout"}
        deferScene={pending}
        onStart={pending ? undefined : start}
        pieces={[]}
        trains={[]}
        trainSpeed={0}
        terrain={[]}
        assets={[]}
        mode="track"
        viewMode="plan"
        landscapeTool={{ type: "terrain", material: "grass" }}
        onTrainMove={vi.fn()}
        onTrainFailure={vi.fn()}
        onSelect={vi.fn()}
        onMove={vi.fn()}
        onPaint={vi.fn()}
        onPlaceAsset={vi.fn()}
        onErase={vi.fn()}
        onInspectAsset={vi.fn()}
      />,
    );

  try {
    await act(async () => render(true));
    expect(container.querySelector('[data-testid="scene"]')).toBeNull();
    expect(container.querySelector(".empty-canvas img")?.hasAttribute("src")).toBe(false);
    await act(async () => render(false));
    expect(container.querySelector('[data-testid="scene"]')).not.toBeNull();
    expect(container.querySelector(".empty-canvas img")?.hasAttribute("src")).toBe(true);
    await act(async () => container.querySelector<HTMLButtonElement>(".empty-canvas button")!.click());
    expect(start).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
  }
});
