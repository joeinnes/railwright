import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { JazzClient } from "jazz-tools/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../../railway.js";
import { App } from "../../src/App.js";
import { RailwayScene3D } from "../../src/RailwayScene3D.js";
import { TrackCanvas } from "../../src/TrackCanvas.js";
import type { TrackPlacement, TrainPlacement } from "../../src/track-model.js";

async function waitFor(check: () => boolean, message: string, timeout = 15_000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (check()) return;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  }
  throw new Error(`Timeout: ${message}`);
}

async function waitForImmediate(check: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 50;
  while (Date.now() < deadline) {
    if (check()) return;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  // A final React flush may itself span the deadline on software WebGL.
  if (!check()) throw new Error(`Immediate update missed: ${message}`);
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("wooden track planner", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  afterEach(async () => {
    if (root) await act(async () => root?.unmount());
    container?.remove();
    history.replaceState(null, "", location.pathname);
    vi.restoreAllMocks();
  });

  it("drives the optional cab, brakes to rest and returns to Free Play", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <App config={{ driver: { type: "persistent", dbName: crypto.randomUUID() }, env: crypto.randomUUID() }} />,
      );
    });

    const button = (selector: string) => container?.querySelector<HTMLButtonElement>(selector);
    const click = async (selector: string) => {
      await waitFor(() => button(selector)?.disabled === false, selector);
      await act(async () => button(selector)!.click());
    };
    const scene = () => container?.querySelector("canvas")?.dataset;
    await click(".empty-canvas button");
    await waitFor(() => Number(scene()?.pieceCount) > 0 && scene()?.assetCount === "3", "village");
    await click('[aria-label="Place train"]');
    await click('[aria-label="Ride along"]');
    await click(".driver-entry");
    expect(button('[aria-label="Speed limit"]')?.textContent).toBe("4");
    const power = container.querySelector<HTMLInputElement>('[aria-label="Power"]')!;
    await act(async () => typeInto(power, "3"));
    const speed = () => parseInt(container?.querySelector(".driver-dial output")?.textContent ?? "");
    await waitFor(() => speed() > 5, "momentum");
    expect(button(".driver-buttons button")?.disabled).toBe(true);
    await click(".emergency");
    await waitFor(() => speed() === 0, "full stop");
    await click(".driver-buttons button");
    expect(button(".driver-buttons button")?.textContent).toBe("Forward");
    await click(".driver-buttons button:last-child");
    expect(container.querySelector(".driver-cab")).toBeNull();
    await click('[aria-label="Plan view"]');
  });

  it("undoes and redoes the village loop as one manual edit", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <App config={{ driver: { type: "persistent", dbName: crypto.randomUUID() }, env: crypto.randomUUID() }} />,
      );
    });

    const button = (selector: string) => container?.querySelector<HTMLButtonElement>(selector);
    const click = async (selector: string) => {
      await waitFor(() => button(selector)?.disabled === false, selector);
      await act(async () => button(selector)!.click());
    };
    const scene = () => container?.querySelector("canvas")?.dataset;
    await click(".empty-canvas button");
    await waitFor(() => Number(scene()?.pieceCount) > 0 && scene()?.assetCount === "3", "village");
    const pieces = scene()!.pieceCount;
    await click('[aria-label="Undo"]');
    await waitFor(() => scene()?.pieceCount === "0" && scene()?.assetCount === "0", "empty table");
    await click('[aria-label="Redo"]');
    await waitFor(() => scene()?.pieceCount === pieces && scene()?.assetCount === "3", "restored village");
    await waitFor(() => button('[aria-label="Place train"]')?.disabled === false, "train placement");
    await waitFor(() => button('[aria-label="Redo"]')?.disabled === true, "redo saved");
  });

  it("keeps an invite pending until the server accepts membership", async () => {
    const inviteHash = `#join=${crypto.randomUUID()}:invite-code`;
    history.replaceState(null, "", `${location.pathname}${inviteHash}`);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        <App
          config={{
            driver: { type: "persistent", dbName: crypto.randomUUID() },
            env: crypto.randomUUID(),
          }}
        />,
      ),
    );
    await waitFor(() => container?.querySelector('[data-testid="planner"]') !== null, "planner");

    expect(location.hash).toBe(inviteHash);
  });

  it("opens a remote invite from a fresh local-first identity", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <App
          config={{
            driver: { type: "persistent", dbName: crypto.randomUUID() },
            env: crypto.randomUUID(),
          }}
        />,
      );
    });
    await waitFor(
      () => container?.querySelectorAll('[data-testid="layout-tab"]').length === 1,
      "owner layout",
    );
    const ownerLayout = container.querySelector<HTMLButtonElement>('[data-testid="layout-tab"]')!;
    const ownerLayoutId = ownerLayout.dataset.layoutId!;
    const inviteHash = new URL(
      container.querySelector<HTMLInputElement>('[aria-label="Layout invite link"]')!.value,
    ).hash;

    await act(async () => root?.unmount());
    root = undefined;
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    history.replaceState(null, "", `${location.pathname}${inviteHash}`);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <App
          config={{
            driver: { type: "persistent", dbName: crypto.randomUUID() },
            env: crypto.randomUUID(),
          }}
        />,
      );
    });

    await waitFor(
      () =>
        container?.querySelector(
          `[data-testid="layout-tab"][data-layout-id="${ownerLayoutId}"]`,
        ) !== null,
      "remote invited layout",
    );
    expect(location.hash).toBe("");
  }, 60_000);

  it("keeps an explicitly selected layout active across a rename", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <App
          config={{
            driver: { type: "persistent", dbName: crypto.randomUUID() },
            env: crypto.randomUUID(),
          }}
        />,
      );
    });
    await waitFor(
      () => container?.querySelectorAll('[data-testid="layout-tab"]').length === 1,
      "initial layout",
    );
    const nameInput = container.querySelector<HTMLInputElement>('[aria-label="New layout name"]')!;
    await act(async () => {
      typeInto(nameInput, "Garden loop");
      nameInput
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () => container?.querySelectorAll('[data-testid="layout-tab"]').length === 2,
      "second layout",
    );

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Manage layouts"]')?.click();
    });
    const renameInput = container.querySelector<HTMLInputElement>(
      '[aria-label="Rename Garden loop"]',
    )!;
    await act(async () => {
      typeInto(renameInput, "Garden station");
      renameInput
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]')].some(
          (button) => button.textContent?.includes("Garden station"),
        ),
      "renamed layout",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Close layout manager"]')?.click();
    });

    const gardenTab = [
      ...container.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]'),
    ].find((button) => button.textContent?.includes("Garden station"))!;
    const gardenLayoutId = gardenTab.dataset.layoutId!;
    expect(gardenTab.isConnected).toBe(true);

    await act(async () => gardenTab.click());
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Manage layouts"]')?.click();
    });
    const selectedRenameInput = container.querySelector<HTMLInputElement>(
      '[aria-label="Rename Garden station"]',
    )!;
    await act(async () => {
      typeInto(selectedRenameInput, "Garden terminus");
      selectedRenameInput
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]')].some(
          (button) => button.textContent?.includes("Garden terminus"),
        ),
      "selected layout rename",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Close layout manager"]')?.click();
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));

    expect(
      container.querySelector(`[data-testid="layout-tab"][data-layout-id="${gardenLayoutId}"]`)
        ?.classList,
    ).toContain("active");
  }, 60_000);

  it("creates, switches and independently populates Jazz-backed layouts", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root?.render(
        <App
          config={{
            driver: { type: "persistent", dbName: crypto.randomUUID() },
            env: crypto.randomUUID(),
          }}
        />,
      );
    });

    await waitFor(() => container?.querySelector('[data-testid="planner"]') !== null, "planner");
    await waitFor(
      () =>
        container?.querySelector("canvas")?.dataset.renderer === "three" &&
        container?.querySelector("canvas")?.dataset.sceneReady === "true",
      "ready 3D railway scene",
    );
    expect(container.querySelector('[data-testid="local-first-status"]')).toBeNull();
    await waitFor(
      () => container?.querySelectorAll('[data-testid="layout-tab"]').length === 1,
      "initial layout",
    );
    expect(
      [...container.querySelectorAll('[data-testid="track-category"]')].map((tab) =>
        tab.textContent?.trim(),
      ),
    ).toEqual(["Straights", "Curves", "Junctions", "Levels"]);
    expect(container.querySelectorAll('[data-testid="track-preview"]')).toHaveLength(6);
    expect(container.querySelectorAll(".part-shape")).toHaveLength(0);
    await waitFor(
      () => container?.querySelector<HTMLInputElement>('[aria-label="Your name"]') !== null,
      "multiplayer profile",
    );
    const profileName = container.querySelector<HTMLInputElement>('[aria-label="Your name"]')!;
    await act(async () => {
      typeInto(profileName, "Joe");
      profileName
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        container
          ?.querySelector('[aria-label="Who is here"]')
          ?.textContent?.includes("Joe (you)") === true,
      "named local member in live presence",
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));

    const jazzClient = (window as typeof window & { jazzClient: JazzClient }).jazzClient;
    const initialLayout = container.querySelector<HTMLButtonElement>('[data-testid="layout-tab"]')!;
    const initialLayoutId = initialLayout.dataset.layoutId!;
    const initialJoinCode = initialLayout.dataset.joinCode!;
    const ownerId = jazzClient.session!.user!;
    let externalPieceId = "";
    await act(async () => {
      externalPieceId = jazzClient.db.insert(app.trackPieces, {
        layoutId: initialLayoutId,
        join_code: initialJoinCode,
        kind: "straight-medium",
        x: 0,
        y: 0,
        z: 0,
        rotation: 0,
        flipped: false,
        route: 0,
        owner_id: ownerId,
      }).value.id;
    });
    await waitForImmediate(
      () => container?.querySelector("canvas")?.dataset.pieceCount === "1",
      "Jazz subscription reaches the planner without polling",
    );
    await act(async () => {
      jazzClient.db.delete(app.trackPieces, externalPieceId);
    });
    await waitForImmediate(
      () => container?.querySelector("canvas")?.dataset.pieceCount === "0",
      "Jazz deletion reaches the planner without polling",
    );

    const inviteHash = (): string =>
      new URL(
        container!.querySelector<HTMLInputElement>('[aria-label="Layout invite link"]')!.value,
      ).hash;
    expect(inviteHash()).toContain("#join=");
    const firstInviteHash = inviteHash();

    const nameInput = container.querySelector<HTMLInputElement>('[aria-label="New layout name"]')!;
    await act(async () => {
      typeInto(nameInput, "Garden loop");
      nameInput
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await waitFor(
      () => container?.querySelectorAll('[data-testid="layout-tab"]').length === 2,
      "second layout",
    );

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Manage layouts"]')?.click();
    });
    expect(container.querySelector('[data-testid="layout-manager"]')).not.toBeNull();
    const renameInput = container.querySelector<HTMLInputElement>(
      '[aria-label="Rename Garden loop"]',
    )!;
    await act(async () => {
      typeInto(renameInput, "Garden station");
      renameInput
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        [...container!.querySelectorAll('[data-testid="layout-tab"]')].some((button) =>
          button.textContent?.includes("Garden station"),
        ),
      "renamed layout",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Close layout manager"]')?.click();
    });

    const gardenTab = [
      ...container.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]'),
    ].find((button) => button.textContent?.includes("Garden station"))!;
    const gardenLayoutId = gardenTab.dataset.layoutId!;
    expect(gardenLayoutId).toMatch(/^[0-9a-f-]{36}$/i);
    await act(async () => gardenTab.click());
    expect(
      container.querySelector(`[data-testid="layout-tab"][data-layout-id="${gardenLayoutId}"]`)
        ?.classList,
    ).toContain("active");
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Add Long straight track"]')
        ?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.pieceCount === "1",
      "piece in new layout",
    );
    await waitFor(() => inviteHash() !== firstInviteHash, "second layout invite", 15_000);
    const gardenInviteHash = inviteHash();

    await act(async () => {
      const tabs = [
        ...(container?.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]') ?? []),
      ];
      tabs.find((button) => button.textContent?.includes("First railway"))?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.pieceCount === "0",
      "empty initial layout",
      15_000,
    );

    await act(async () => {
      window.location.hash = gardenInviteHash;
    });
    await waitFor(
      () =>
        [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]')]
          .find((button) => button.textContent?.includes("Garden station"))
          ?.classList.contains("active") === true,
      "join link selects shared layout",
    );
    expect(window.location.hash).toBe("");
    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]')]
        .find((button) => button.textContent?.includes("First railway"))
        ?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.pieceCount === "0",
      "return to initial layout",
    );

    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Add Long straight track"]')
        ?.click();
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
        .find((tab) => tab.textContent?.trim() === "Curves")
        ?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Add Large curve track"]')?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.pieceCount === "2",
      "fractional curve placement",
    );
    const precisionRows = JSON.parse(
      container.querySelector("canvas")!.dataset.piecePlacements!,
    ) as Array<{ id: string; kind: string; x: number; y: number }>;
    const preciseCurve = precisionRows.find(({ kind }) => kind === "curve-large")!;
    expect(preciseCurve.x).toBeCloseTo(184.3675323681, 8);
    expect(preciseCurve.y).toBeCloseTo(31.6324676319, 8);
    await act(async () => {
      for (const row of precisionRows) jazzClient.db.delete(app.trackPieces, row.id);
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.pieceCount === "0",
      "remove precision fixture",
    );

    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
        .find((tab) => tab.textContent?.trim() === "Levels")
        ?.click();
    });
    await waitFor(
      () =>
        [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
          .find((tab) => tab.textContent?.trim() === "Levels")
          ?.getAttribute("aria-selected") === "true",
      "levels tray",
    );
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Add Ascending track track"]')
        ?.click();
    });
    await waitFor(
      // The scene subscription can render before local acknowledgement selects the piece.
      () =>
        container?.querySelector("canvas")?.dataset.pieceCount === "1" &&
        container.querySelector('[data-testid="selected-piece-label"]')?.textContent === "Ascending track",
      "ascending track selected",
    );

    const flip = container.querySelector<HTMLButtonElement>('[aria-label="Flip slope"]')!;
    const lower = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      ({ textContent }) => textContent?.trim() === "Lower level",
    )!;
    expect(flip.disabled).toBe(true);
    expect(lower.disabled).toBe(true);
    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>("button")]
        .find(({ textContent }) => textContent?.trim() === "Raise level")
        ?.click();
    });
    await waitFor(() => !flip.disabled && !lower.disabled, "raised slope controls");
    await act(async () => flip.click());
    await waitFor(
      () =>
        container
          ?.querySelector<HTMLButtonElement>('[aria-label="Flip slope"]')
          ?.getAttribute("aria-pressed") === "true",
      "flipped slope",
    );
    expect(flip.textContent?.trim()).toBe("Ascend");
    expect(container.querySelector('[data-testid="selected-piece-label"]')?.textContent).toBe(
      "Descending track",
    );

    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Add Ascending track track"]')
        ?.click();
    });
    await waitFor(
      () =>
        container?.querySelector("canvas")?.dataset.pieceCount === "2" &&
        container
          ?.querySelector<HTMLButtonElement>('[aria-label="Flip slope"]')
          ?.getAttribute("aria-pressed") === "false",
      "floor-safe ascending track",
    );
    expect(container.querySelector('[data-testid="selected-piece-label"]')?.textContent).toBe(
      "Ascending track",
    );
    expect(container.querySelector<HTMLButtonElement>('[aria-label="Flip slope"]')?.disabled).toBe(
      true,
    );
    expect(container.querySelector("canvas")?.dataset.hitTesting).toBe("camera-aligned");

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Place train"]')?.click();
    });
    await waitFor(
      () =>
        container?.querySelector("canvas")?.dataset.trainCount === "1" &&
        container?.querySelector("canvas")?.dataset.modelsReady === "true",
      "train on layout",
    );
    expect(container.querySelector("canvas")?.dataset.trainFacing).toBe("forward");
    expect(container.querySelector("canvas")?.dataset.animationMode).toBe("interpolated");
    const trainType = container.querySelector<HTMLSelectElement>('[aria-label="Train type"]')!;
    expect([...trainType.options].map(({ text }) => text)).toEqual([
      "Classic steam",
      "Freight diesel",
      "City electric",
      "Passenger train",
      "Bullet train",
      "Modern tram",
    ]);
    expect(trainType.value).toBe("classic");
    const progressBeforeTrainSwap = container.querySelector("canvas")?.dataset.myTrainProgress;
    await act(async () => {
      trainType.value = "freight";
      trainType.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainStyle === "freight",
      "swapped train type",
    );
    expect(container.querySelector("canvas")?.dataset.myTrainProgress).toBe(
      progressBeforeTrainSwap,
    );
    for (const style of ["city", "passenger", "bullet", "tram"] as const) {
      await act(async () => {
        trainType.value = style;
        trainType.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await waitFor(
        () =>
          container?.querySelector("canvas")?.dataset.trainStyle === style &&
          container?.querySelector("canvas")?.dataset.modelsReady === "true",
        `${style} train models`,
      );
      expect(container.querySelector("canvas")?.dataset.myTrainProgress).toBe(
        progressBeforeTrainSwap,
      );
      if (style === "passenger") {
        expect(container.querySelector("canvas")?.dataset.trainModels).toBe(
          "passenger-engine,passenger-coach",
        );
      }
    }

    const initialProgress = container.querySelector("canvas")?.dataset.myTrainProgress;
    const initialVisualProgress =
      container.querySelector("canvas")?.dataset.visualTrainProgress ?? initialProgress;
    expect(container.querySelector('[aria-label="Run train backwards"]')).toBeNull();
    expect(container.querySelector('[aria-label="Start train"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Stop train"]')).toBeNull();
    expect(container.querySelector('[aria-label="Run train forwards"]')).toBeNull();
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Ride along"]')?.click();
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(container.querySelector("canvas")?.dataset.visualTrainProgress).toBe(
      initialVisualProgress,
    );
    const trainThrottle = container.querySelector<HTMLInputElement>(
      '[aria-label="Train throttle"]',
    )!;
    expect(trainThrottle.type).toBe("range");
    expect([trainThrottle.min, trainThrottle.max, trainThrottle.step, trainThrottle.value]).toEqual(
      ["0", "5", "1", "0"],
    );
    const turnAround = container.querySelector<HTMLButtonElement>('[aria-label="Turn around"]')!;
    expect(
      turnAround.compareDocumentPosition(trainThrottle) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await act(async () => {
      typeInto(trainThrottle, "3");
    });
    expect(container.querySelector("canvas")?.dataset.trainSpeed).toBe("3");
    await waitFor(
      () =>
        container?.querySelector("canvas")?.dataset.visualTrainProgress !== initialVisualProgress,
      "throttle starts train",
    );
    const visualProgress = container.querySelector("canvas")?.dataset.visualTrainProgress;
    expect(visualProgress).toBeDefined();
    expect(visualProgress).not.toBe(initialVisualProgress);
    expect(Number(container.querySelector("canvas")?.dataset.myTrainProgress)).toBeCloseTo(
      Number(initialProgress),
      2,
    );
    const runningDirection = container.querySelector("canvas")?.dataset.runningDirection;
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[aria-label="Turn around"]')!.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.runningDirection !== runningDirection,
      "train turns around",
    );
    expect(Number(container.querySelector("canvas")?.dataset.myTrainProgress)).toBeCloseTo(
      Number(initialProgress),
      1,
    );
    const progressBeforeViewSwitch = Number(
      container.querySelector("canvas")?.dataset.visualTrainProgress,
    );
    expect(container.querySelector('[aria-label="Train speed"]')).toBeNull();
    expect(container.querySelector('select[aria-label="Train speed"]')).toBeNull();
    await act(async () => {
      typeInto(container!.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')!, "5");
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainSpeed === "5",
      "maximum train speed",
    );
    const progressInRideView = container.querySelector("canvas")?.dataset.visualTrainProgress;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(container.querySelector("canvas")?.dataset.visualTrainProgress).not.toBe(
      progressInRideView,
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Plan view"]')?.click();
    });
    const planSpeed = container.querySelector<HTMLInputElement>('[aria-label="Train speed"]')!;
    expect(planSpeed.value).toBe("5");
    expect(container.querySelector('[aria-label="Train throttle"]')).toBeNull();
    await waitFor(
      () =>
        Number(container?.querySelector("canvas")?.dataset.visualTrainProgress) !==
        progressBeforeViewSwitch,
      "train keeps moving in plan view",
    );
    await act(async () => {
      trainType.value = "freight";
      trainType.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainStyle === "freight",
      "changed train type while running",
    );
    const planDirection = container.querySelector("canvas")?.dataset.runningDirection;
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[aria-label="Stop train"]')!.click();
    });
    expect(planSpeed.value).toBe("0");
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainSpeed === "0",
      "train stops in plan view",
    );
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.myTrainProgress !== initialProgress,
      "plan stop checkpoint",
    );
    expect(trainType.value).toBe("freight");
    const stopped = container.querySelector("canvas")?.dataset.visualTrainProgress;
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[aria-label="Start train"]')!.click();
    });
    expect(planSpeed.value).toBe("1");
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.visualTrainProgress !== stopped,
      "train restarts in plan view",
    );
    expect(container.querySelector("canvas")?.dataset.runningDirection).toBe(planDirection);
    await act(async () => {
      typeInto(planSpeed, "2");
    });
    expect(container.querySelector("canvas")?.dataset.trainSpeed).toBe("2");
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Ride along"]')?.click();
    });
    expect(container.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')?.value).toBe("2");
    await act(async () => {
      typeInto(container!.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')!, "0");
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.myTrainProgress !== initialProgress,
      "stopped train checkpoint",
    );

    expect(container.querySelector("canvas")?.dataset.view).toBe("ride");
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Plan view"]')?.click();
    });
    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
        .find((tab) => tab.textContent?.trim() === "Curves")
        ?.click();
    });
    const pieceCountBeforeCrash = Number(container.querySelector("canvas")?.dataset.pieceCount);
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Add Short curve track"]')?.click();
    });
    await waitFor(
      () =>
        Number(container?.querySelector("canvas")?.dataset.pieceCount) ===
        pieceCountBeforeCrash + 1 &&
        container?.querySelector('[data-testid="selected-piece-label"]')?.textContent === "Short curve",
      "short curve crash fixture",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Place train"]')?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.myTrainProgress === "0.5",
      "train on short curve",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Ride along"]')?.click();
    });
    await act(async () => {
      typeInto(container!.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')!, "2");
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    await act(async () => {
      typeInto(container!.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')!, "0");
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.myTrainProgress !== "0.5",
      "safe curve progress checkpoint",
    );
    await act(async () => {
      typeInto(container!.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')!, "5");
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainFailure === "derailed",
      "overspeed derailment",
    );
    const derailmentProgress = Number(
      container.querySelector("canvas")?.dataset.visualTrainProgress,
    );
    expect(derailmentProgress).not.toBeCloseTo(0.5);
    expect(container.querySelector("canvas")?.dataset.view).toBe("plan");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Train derailed");
    expect(container.querySelector("canvas")?.dataset.derailmentEffect).toBe("cartoon-burst");
    expect(container.querySelector('[aria-label="Train throttle"]')).toBeNull();
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Place train"]')?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainFailure === undefined,
      "derailed train replaced",
    );
    expect(Number(container.querySelector("canvas")?.dataset.myTrainProgress)).toBeCloseTo(
      derailmentProgress,
      2,
    );
    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]')]
        .find((button) => button.textContent?.includes("Garden station"))
        ?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainFailure === undefined,
      "derailment cleared on layout switch",
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="layout-tab"]')]
        .find((button) => button.textContent?.includes("First railway"))
        ?.click();
    });

    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
        .find((tab) => tab.textContent?.trim() === "Junctions")
        ?.click();
    });
    await waitFor(
      () =>
        [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
          .find((tab) => tab.textContent?.trim() === "Junctions")
          ?.getAttribute("aria-selected") === "true",
      "junction tray",
    );
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Add Straight switch track"]')
        ?.click();
    });
    await waitFor(
      () => container?.querySelector('[aria-label="Choose branch line"]') !== null,
      "switch route controls",
    );
    const mirror = container.querySelector<HTMLButtonElement>('[aria-label="Mirror track piece"]')!;
    const polarity = container.querySelector<HTMLButtonElement>(
      '[aria-label="Swap connector polarity"]',
    )!;
    expect(mirror.disabled).toBe(false);
    expect(polarity.disabled).toBe(false);
    await act(async () => mirror.click());
    await waitFor(() => mirror.getAttribute("aria-pressed") === "true", "mirrored switch branch");
    await act(async () => polarity.click());
    await waitFor(
      () => polarity.getAttribute("aria-pressed") === "true",
      "inverse switch polarity",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Choose branch line"]')?.click();
    });
    await waitFor(
      () =>
        container
          ?.querySelector<HTMLButtonElement>('[aria-label="Choose branch line"]')
          ?.getAttribute("aria-pressed") === "true",
      "branch route",
    );

    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
        .find((tab) => tab.textContent?.trim() === "Curves")
        ?.click();
    });
    const pieceCountBeforeCurves = Number(container.querySelector("canvas")?.dataset.pieceCount);
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Add Large curve track"]')?.click();
    });
    await waitFor(
      () =>
        Number(container?.querySelector("canvas")?.dataset.pieceCount) ===
          pieceCountBeforeCurves + 1 && mirror.getAttribute("aria-pressed") === "true",
      "first curve inherits flip",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Add Large curve track"]')?.click();
    });
    await waitFor(
      () =>
        Number(container?.querySelector("canvas")?.dataset.pieceCount) ===
          pieceCountBeforeCurves + 2 && mirror.getAttribute("aria-pressed") === "true",
      "next curve remembers flip",
    );
    await act(async () => {
      [...container!.querySelectorAll<HTMLButtonElement>('[data-testid="track-category"]')]
        .find((tab) => tab.textContent?.trim() === "Junctions")
        ?.click();
    });

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Add Turntable track"]')?.click();
    });
    await waitFor(
      () => container?.querySelector('[aria-label="Rotate turntable clockwise"]') !== null,
      "turntable rotation controls",
    );
    expect(
      [...container.querySelectorAll(".route-controls button")].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(["Anticlockwise", "Clockwise"]);
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Place train"]')?.click();
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.myTrainPathIndex === "0",
      "train placed on turntable",
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Ride along"]')?.click();
    });
    await act(async () => {
      typeInto(container!.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')!, "1");
    });
    await waitFor(
      () =>
        container?.querySelector<HTMLButtonElement>('[aria-label="Rotate turntable clockwise"]')
          ?.disabled === true &&
        container?.querySelector<HTMLButtonElement>('[aria-label="Rotate turntable anticlockwise"]')
          ?.disabled === true,
      "moving turntable controls",
    );
    await act(async () => {
      typeInto(container!.querySelector<HTMLInputElement>('[aria-label="Train throttle"]')!, "0");
    });
    await waitFor(
      () =>
        container?.querySelector<HTMLButtonElement>('[aria-label="Rotate turntable clockwise"]')
          ?.disabled === false,
      "stopped turntable train",
    );
    await act(async () =>
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Rotate turntable clockwise"]')
        ?.click(),
    );
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.myTrainPathIndex === "1",
      "train rotated clockwise with turntable",
    );
    await act(async () =>
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Rotate turntable anticlockwise"]')
        ?.click(),
    );
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.myTrainPathIndex === "0",
      "train rotated anticlockwise with turntable",
    );

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Landscape mode"]')?.click();
    });
    expect(container.querySelector("canvas")?.dataset.mode).toBe("landscape");
    expect(container.querySelector('[aria-label="Selected piece controls"]')).toBeNull();
    expect(container.querySelector('[aria-label="Scenery controls"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="landscape-material"]')).toHaveLength(6);
    const sceneryByCategory = {
      Nature: [
        "Tree",
        "Bush",
        "Pine tree",
        "Rock",
        "Log pile",
        "Flowers",
        "Mushrooms",
        "Cactus",
        "Campfire",
        "Pumpkin",
        "Large bush",
        "Carrots",
        "Melon",
        "Bamboo",
        "Purple flowers",
      ],
      Residential: [
        "House",
        "Cottage",
        "Townhouse",
        "Large house",
        "Family house",
        "Two-storey house",
        "Apartment block",
        "Bungalow",
      ],
      Commercial: [
        "Shop row",
        "Office",
        "Shopfront",
        "Office block",
        "Skyscraper",
        "Kiosk",
        "Corner shop",
        "Retail block",
      ],
      Industrial: [
        "Factory",
        "Warehouse",
        "Industrial unit",
        "Works",
        "Storage tank",
        "Factory complex",
        "Industrial tower",
        "Cooling tower",
      ],
      Other: ["Planter", "Parasol", "Tent", "Sign", "Tree stump", "Lighthouse"],
    };
    expect(
      [...container.querySelectorAll('[data-testid="scenery-category"]')].map((button) =>
        button.textContent?.trim(),
      ),
    ).toEqual(Object.keys(sceneryByCategory));
    for (const [category, labels] of Object.entries(sceneryByCategory)) {
      const categoryButton = [
        ...container.querySelectorAll<HTMLButtonElement>('[data-testid="scenery-category"]'),
      ].find((button) => button.textContent?.trim() === category)!;
      await act(async () => categoryButton.click());
      const assetButtons = [
        ...container.querySelectorAll<HTMLButtonElement>('[data-testid="landscape-asset"]'),
      ];
      expect(assetButtons.map((button) => button.textContent?.trim())).toEqual(labels);
      await waitFor(
        () =>
          assetButtons.every((button) => {
            const image = button.querySelector("img");
            return image?.complete && image.naturalWidth > 0;
          }),
        `${category} thumbnails`,
      );
    }

    const rotateScenery = container.querySelector<HTMLButtonElement>(
      '[aria-label="Rotate scenery clockwise"]',
    )!;
    await act(async () => rotateScenery.click());
    expect(container.querySelector('[data-testid="scenery-rotation"]')?.textContent).toBe("45°");

    const interactionCanvas = container.querySelector<HTMLCanvasElement>(
      "canvas.interaction-canvas",
    )!;
    interactionCanvas.setPointerCapture = () => {};
    interactionCanvas.releasePointerCapture = () => {};
    await act(async () => {
      interactionCanvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          clientX: 380,
          clientY: 330,
          pointerId: 99,
        }),
      );
    });
    await waitForImmediate(
      () => container?.querySelector("canvas")?.dataset.terrainCount === "1",
      "painted ground",
    );
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.terrainCount === "1",
      "painted ground",
    );
    const placedScenery = [
      ["Nature", "Cactus", "cactus"],
      ["Residential", "Cottage", "cottage"],
      ["Commercial", "Skyscraper", "skyscraper"],
      ["Industrial", "Storage tank", "tank"],
      ["Other", "Planter", "planter"],
      ["Other", "Lighthouse", "lighthouse"],
    ] as const;
    for (const [index, [category, label]] of placedScenery.entries()) {
      const categoryButton = [
        ...container.querySelectorAll<HTMLButtonElement>('[data-testid="scenery-category"]'),
      ].find((button) => button.textContent?.trim() === category)!;
      await act(async () => categoryButton.click());
      const assetButton = [
        ...container.querySelectorAll<HTMLButtonElement>('[data-testid="landscape-asset"]'),
      ].find((button) => button.textContent?.trim() === label)!;
      await act(async () => {
        assetButton.click();
      });
      await waitFor(
        () => assetButton.getAttribute("aria-pressed") === "true",
        `${label} scenery tool`,
      );
      await act(async () => {
        interactionCanvas.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            clientX: 500 + (index % 4) * 240,
            clientY: 330 + Math.floor(index / 4) * 240,
            pointerId: index + 1,
          }),
        );
      });
    }
    await waitFor(
      () =>
        container?.querySelector("canvas")?.dataset.assetCount === "6" &&
        container?.querySelector("canvas")?.dataset.assetKinds ===
          "cactus,cottage,lighthouse,planter,skyscraper,tank" &&
        container?.querySelector("canvas")?.dataset.modelsReady === "true",
      "scenery from every category in the 3D scene",
    );
    expect(container.querySelector("canvas")?.dataset.assetPalette).toBe("colour-tinted");
    expect(container.querySelector("canvas")?.dataset.assetScale).toBe("play-set");
    expect(container.querySelector("canvas")?.dataset.assetGrounding).toBe("tile-surface");
    expect(container.querySelector("canvas")?.dataset.skyscraperHeight).toBe("200");
    expect(container.querySelector("canvas")?.dataset.assetRotations).toBe("45");
    expect(container.querySelector("canvas")?.dataset.modelLoading).toBe("isolated");
    expect(container.querySelector("canvas")?.dataset.trackGrooves).toBe("recessed-contrast");
    expect(container.querySelector("canvas")?.dataset.trackElevationCue).toBe("edge-supports");
    expect(container.querySelector("canvas")?.dataset.sceneShadows).toBe("none");

    await act(async () => {
      interactionCanvas.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 500,
          clientY: 330,
        }),
      );
    });
    expect(container.querySelector('[data-testid="asset-attribution"]')?.textContent).toContain(
      "Placed by Joe",
    );

    const residentialButton = [
      ...container.querySelectorAll<HTMLButtonElement>('[data-testid="scenery-category"]'),
    ].find((button) => button.textContent?.trim() === "Residential")!;
    await act(async () => residentialButton.click());
    const houseButton = [
      ...container.querySelectorAll<HTMLButtonElement>('[data-testid="landscape-asset"]'),
    ].find((button) => button.textContent?.trim() === "House")!;
    await act(async () => houseButton.click());
    await waitFor(() => houseButton.getAttribute("aria-pressed") === "true", "house scenery tool");
    const planterIndex = placedScenery.findIndex(([, , kind]) => kind === "planter");
    await act(async () => {
      interactionCanvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          clientX: 500 + (planterIndex % 4) * 240,
          clientY: 330 + Math.floor(planterIndex / 4) * 240,
          pointerId: 98,
        }),
      );
    });
    await waitFor(
      () =>
        container?.querySelector("canvas")?.dataset.assetCount === "6" &&
        !(container?.querySelector("canvas")?.dataset.assetKinds ?? "").includes("planter"),
      "scenery replaces the occupied cell",
    );

    const erase = container.querySelector<HTMLButtonElement>('[aria-label="Erase landscape"]');
    expect(erase).not.toBeNull();
    await act(async () => erase?.click());
    await act(async () => {
      interactionCanvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          clientX: 500,
          clientY: 330,
          pointerId: 100,
        }),
      );
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.assetCount === "5",
      "erased scenery",
    );
    await act(async () => {
      interactionCanvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          clientX: 380,
          clientY: 330,
          pointerId: 101,
        }),
      );
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.terrainCount === "0",
      "erased ground",
    );

    const grassButton = [
      ...container.querySelectorAll<HTMLButtonElement>('[data-testid="landscape-material"]'),
    ].find((button) => button.textContent?.trim() === "grass")!;

    await act(async () => grassButton.click());
    await act(async () => {
      interactionCanvas.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          clientX: 380,
          clientY: 330,
          pointerId: 102,
        }),
      );
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.terrainCount === "1",
      "restored ground",
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(container.querySelector("canvas")?.dataset.terrainCount).toBe("1");

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Manage layouts"]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Delete Garden station"]')?.click();
    });
    await waitFor(
      () =>
        container?.querySelector<HTMLButtonElement>('[aria-label="Confirm delete Garden station"]')
          ?.disabled === false,
      "layout deletion confirmation",
    );
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[aria-label="Confirm delete Garden station"]')
        ?.click();
    });
    await waitFor(
      () => container?.querySelectorAll('[data-testid="layout-tab"]').length === 1,
      "deleted layout",
      30_000,
    );
    expect(
      container?.querySelector<HTMLButtonElement>('[aria-label="Delete First railway"]')?.disabled,
    ).toBe(true);
  }, 120_000);

  it("reopens a local database without creating another default layout", async () => {
    const config = {
      driver: { type: "persistent" as const, dbName: crypto.randomUUID() },
      env: crypto.randomUUID(),
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => root?.render(<App config={config} />));
    await waitFor(
      () => container?.querySelectorAll('[data-testid="layout-tab"]').length === 1,
      "first default layout",
    );

    await act(async () => root?.unmount());
    root = createRoot(container);
    await act(async () => root?.render(<App config={config} />));
    await waitFor(
      () => container?.querySelector('[data-testid="planner"]') !== null,
      "reopened planner",
    );
    await waitFor(
      () => container?.querySelector<HTMLInputElement>('[aria-label="Your name"]') !== null,
      "reopened membership",
    );

    expect(container.querySelectorAll('[data-testid="layout-tab"]')).toHaveLength(1);
    expect(container.querySelector<HTMLInputElement>('[aria-label="Your name"]')).not.toBeNull();
  });

  it("continues through a reverse-oriented turntable exit", async () => {
    const pieces: TrackPlacement[] = [
      {
        id: "turntable",
        kind: "turntable",
        x: 0,
        y: 0,
        z: 0,
        rotation: 0,
        route: 1,
      },
      {
        id: "exit",
        kind: "straight-long",
        x: 140,
        y: 140,
        z: 0,
        rotation: 225,
      },
    ];
    const train: TrainPlacement = {
      id: "train",
      pieceId: "turntable",
      pathIndex: 1,
      progress: 0.95,
      direction: 1,
    };
    let stoppedTrain: TrainPlacement | undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const scene = (runningDirection?: 1 | -1) => (
      <RailwayScene3D
        pieces={pieces}
        trains={[]}
        myTrain={train}
        runningDirection={runningDirection}
        onTrainMove={(movedTrain) => {
          stoppedTrain = movedTrain;
        }}
        terrain={[]}
        assets={[]}
        mode="track"
        view={{ originX: 0, originY: 0, zoom: 1 }}
        viewMode="plan"
      />
    );

    await act(async () => root?.render(scene()));
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.sceneReady === "true",
      "turntable scene",
    );
    await act(async () => root?.render(scene(1)));
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.visualTrainProgress !== undefined,
      "running train",
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 1_100)));
    await act(async () => root?.render(scene()));
    await waitFor(() => stoppedTrain !== undefined, "stopped train position");

    expect(stoppedTrain).toMatchObject({ pieceId: "exit", direction: -1 });
    expect(stoppedTrain!.progress).toBeLessThan(0.9);
  });

  it("keeps a turntable platform above painted terrain", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        <RailwayScene3D
          pieces={[
            {
              id: "turntable",
              kind: "turntable",
              x: 0,
              y: 0,
              z: 0,
              rotation: 0,
              route: 0,
            },
          ]}
          trains={[]}
          terrain={[{ id: "landscape", gridX: 0, gridY: 0, material: "grass" }]}
          assets={[]}
          onTrainMove={() => {}}
          mode="track"
          view={{ originX: 0, originY: 0, zoom: 1 }}
          viewMode="plan"
        />,
      ),
    );

    await waitFor(
      () => container?.querySelector("canvas")?.dataset.sceneReady === "true",
      "turntable over terrain scene",
    );

    expect(
      Number(container.querySelector("canvas")?.dataset.turntableTerrainClearance),
    ).toBeGreaterThan(0);
  });

  it("makes speed five dramatically faster than speed one", async () => {
    const track: TrackPlacement = {
      id: "track",
      kind: "straight-long",
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
    };
    const train: TrainPlacement = {
      id: "train",
      pieceId: track.id,
      pathIndex: 0,
      progress: 0.1,
      direction: 1,
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const scene = (trainSpeed: number, runningDirection?: 1 | -1) => (
      <RailwayScene3D
        pieces={[track]}
        trains={[train]}
        myTrain={train}
        runningDirection={runningDirection}
        trainSpeed={trainSpeed}
        onTrainMove={() => {}}
        terrain={[]}
        assets={[]}
        mode="track"
        view={{ originX: 0, originY: 0, zoom: 1 }}
        viewMode="plan"
      />
    );

    await act(async () => root?.render(scene(1)));
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.modelsReady === "true",
      "train models",
    );
    await act(async () => root?.render(scene(1, 1)));
    await waitFor(
      () =>
        Number.isFinite(Number(container?.querySelector("canvas")?.dataset.visualTrainProgress)),
      "slow train progress",
    );
    const slowStart = Number(container.querySelector("canvas")?.dataset.visualTrainProgress);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    const slowAdvance =
      Number(container.querySelector("canvas")?.dataset.visualTrainProgress) - slowStart;

    await act(async () => root?.render(scene(5, 1)));
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.trainSpeed === "5",
      "fast train speed",
    );
    const fastStart = Number(container.querySelector("canvas")?.dataset.visualTrainProgress);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    const fastAdvance =
      Number(container.querySelector("canvas")?.dataset.visualTrainProgress) - fastStart;

    expect(fastAdvance).toBeGreaterThan(slowAdvance * 8);
    expect(fastAdvance).toBeGreaterThan(0.25);
  });

  it("leaves ride view and lets the owner re-place a train after its track disappears", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root?.render(
      <App config={{ driver: { type: "persistent", dbName: crypto.randomUUID() }, env: crypto.randomUUID() }} />,
    ));
    const button = (name: string) => container?.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`);
    const click = async (name: string) => {
      await waitFor(() => button(name)?.disabled === false, name);
      await act(async () => button(name)!.click());
    };
    const scene = () => container?.querySelector("canvas")?.dataset;
    await waitFor(
      () => container?.querySelector<HTMLButtonElement>(".empty-canvas button")?.disabled === false,
      "layout ready",
    );
    await click("Add Long straight track");
    await click("Place train");
    await click("Ride along");
    await waitFor(() => scene()?.view === "ride", "ride camera");
    const [track] = JSON.parse(scene()!.piecePlacements!);
    const client = (window as typeof window & { jazzClient: JazzClient }).jazzClient;
    await act(async () => { client.db.delete(app.trackPieces, track.id); });
    await waitFor(() => scene()?.view === "plan" && scene()?.trainCount === "0" &&
      button("Ride along")?.disabled === true, "train suspended");
    expect(button("Place train")?.textContent).toBe("Re-place train");
    expect(container.textContent).toContain("Train track missing");
    await waitFor(
      () => container?.querySelector<HTMLButtonElement>(".empty-canvas button")?.disabled === false,
      "layout ready",
    );
    await click("Add Long straight track");
    await click("Place train");
    await waitFor(() => scene()?.trainCount === "1" && button("Ride along")?.disabled === false,
      "train back on new track");
    expect(container.textContent).not.toContain("Train track missing");
  });

  it("hides unresolved local and remote trains and recovers without saving a stop", async () => {
    const piece: TrackPlacement = { id: "p", kind: "crossing", x: 432, y: 0, z: 0, rotation: 0 };
    const train: TrainPlacement = { id: "t", pieceId: "p", pathIndex: 1, progress: 0.4, direction: 1 };
    const stop = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const scene = () => container?.querySelector("canvas")?.dataset;
    const render = async (pieces: TrackPlacement[]) => {
      await act(async () => root?.render(
        <RailwayScene3D
          pieces={pieces} trains={[train, { ...train, id: "remote" }]} myTrain={train}
          terrain={[]} assets={[]} mode="track" view={{ originX: 0, originY: 0, zoom: 1 }}
          viewMode="ride" runningDirection={1} trainSpeed={1} onTrainMove={stop}
        />,
      ));
    };
    for (const pieces of [[], [{ ...piece, kind: "straight-long" as const }]]) {
      await render([piece]);
      await waitFor(() => scene()?.view === "ride" && scene()?.visualTrainProgress !== undefined &&
        scene()?.remoteTrainProgress !== undefined, "both trains on crossing");
      await render(pieces);
      await waitFor(() => scene()?.view === "plan" && scene()?.trainCount === "0" &&
        scene()?.visualTrainProgress === undefined && scene()?.remoteTrainProgress === undefined,
        "unresolved trains hidden");
    }
    await render([piece]);
    await waitFor(() => scene()?.trainCount === "2" && scene()?.remoteTrainProgress !== undefined &&
      scene()?.visualTrainProgress !== undefined, "restored trains");
    expect(stop).not.toHaveBeenCalled();
  });

  it("suspends a running train if its live track disappears beyond the checkpoint", async () => {
    const first: TrackPlacement = { id: "a", kind: "straight-long", x: 0, y: 0, z: 0, rotation: 0 };
    const next = { ...first, id: "b", x: 216 };
    const train: TrainPlacement = { id: "t", pieceId: "a", pathIndex: 0, progress: 1, direction: 1 };
    const stop = vi.fn();
    const missing = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const progress = () => container?.querySelector("canvas")?.dataset.visualTrainProgress;
    const render = async (pieces: TrackPlacement[]) => {
      await act(async () => root?.render(
        <RailwayScene3D
          pieces={pieces} trains={[train]} myTrain={train} terrain={[]} assets={[]} mode="track"
          view={{ originX: 0, originY: 0, zoom: 1 }} viewMode="plan" runningDirection={1}
          trainSpeed={1} onTrainMove={stop} onPathMissing={missing}
        />,
      ));
    };
    await render([first, next]);
    await waitFor(() => Number(progress()) < 0.5, "crossed joint");
    await render([first]);
    await waitFor(() => missing.mock.lastCall?.[0] === true && progress() === undefined, "suspended");
    await render([first, next]);
    await waitFor(() => missing.mock.lastCall?.[0] === false && Number(progress()) < 0.5, "resumed");
    expect(stop).not.toHaveBeenCalled();
  });

  it("derails a collaborator train from its displayed position", async () => {
    const track: TrackPlacement = {
      id: "track",
      kind: "straight-long",
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
    };
    const movingTrain: TrainPlacement = {
      id: "remote-train",
      pieceId: track.id,
      pathIndex: 0,
      progress: 0.1,
      direction: 1,
      speed: 1,
      runningDirection: 1,
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const scene = (train: TrainPlacement) => (
      <RailwayScene3D
        pieces={[track]}
        trains={[train]}
        trainSpeed={0}
        terrain={[]}
        assets={[]}
        onTrainMove={() => {}}
        mode="track"
        view={{ originX: 0, originY: 0, zoom: 1 }}
        viewMode="plan"
      />
    );

    await act(async () => root?.render(scene(movingTrain)));
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.modelsReady === "true",
      "collaborator train models",
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 150)));
    const displayedProgress = Number(
      container.querySelector("canvas")?.dataset.remoteTrainProgress,
    );
    const derailment = { ...movingTrain, progress: 0.9, speed: 0, derailed: true };

    await act(async () => root?.render(scene(derailment)));
    await act(async () => root?.render(scene({ ...derailment })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(
      Math.abs(
        Number(container.querySelector("canvas")?.dataset.remoteTrainProgress) - displayedProgress,
      ),
    ).toBeLessThan(0.2);
  });

  it("captures the displayed train direction when it derails", async () => {
    const track: TrackPlacement = {
      id: "curve",
      kind: "curve-short",
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
    };
    const train: TrainPlacement = {
      id: "train",
      pieceId: track.id,
      pathIndex: 0,
      progress: 0.5,
      direction: 1,
      runningDirection: 1,
    };
    const onTrainFailure = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const scene = (runningDirection?: 1 | -1, trainSpeed = 0) => (
      <RailwayScene3D
        pieces={[track]}
        trains={[train]}
        myTrain={train}
        runningDirection={runningDirection}
        trainSpeed={trainSpeed}
        onTrainFailure={onTrainFailure}
        terrain={[]}
        assets={[]}
        onTrainMove={() => {}}
        mode="track"
        view={{ originX: 0, originY: 0, zoom: 1 }}
        viewMode="plan"
      />
    );

    await act(async () => root?.render(scene()));
    await act(async () => root?.render(scene(-1, 3)));
    await waitFor(() => onTrainFailure.mock.calls.length === 1, "train derailment");

    expect(onTrainFailure.mock.calls[0][0]).toMatchObject({
      direction: -1,
      runningDirection: -1,
    });
  });

  it("focuses once on a derailment, then releases pan and zoom", async () => {
    const track: TrackPlacement = {
      id: "track",
      kind: "straight-long",
      x: 0,
      y: 0,
      z: 60,
      rotation: 0,
    };
    const train: TrainPlacement = {
      id: "train",
      pieceId: track.id,
      pathIndex: 0,
      progress: 0.5,
      direction: 1,
    };
    container = document.createElement("div");
    container.className = "canvas-region";
    container.style.width = "900px";
    container.style.height = "700px";
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        <TrackCanvas
          pieces={[track]}
          trains={[train]}
          myTrain={train}
          trainSpeed={0}
          trainFailure="derailed"
          onTrainMove={() => {}}
          onTrainFailure={() => {}}
          terrain={[]}
          assets={[]}
          mode="track"
          viewMode="plan"
          landscapeTool={{ type: "terrain", material: "grass" }}
          onSelect={() => {}}
          onMove={() => {}}
          onPaint={() => {}}
          onPlaceAsset={() => {}}
          onErase={() => {}}
          onInspectAsset={() => {}}
        />,
      ),
    );
    const shell = container.querySelector<HTMLElement>(".canvas-shell")!;
    Object.assign(shell.style, { position: "relative", width: "100%", height: "100%" });
    for (const canvas of shell.querySelectorAll("canvas")) {
      Object.assign(canvas.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
      });
    }
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.modelsReady === "true",
      "derailed train models",
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 2_100)));

    expect
      .soft(Number(container.querySelector("canvas")?.dataset.derailmentFocusDistance))
      .toBeLessThan(0.05);
    expect
      .soft(Number(container.querySelector("canvas")?.dataset.trainFloorClearance))
      .toBeCloseTo(0);
    const focusedZoom = container.querySelector("canvas")?.dataset.planCameraZoom;
    const controls = [...container.querySelectorAll("canvas")].at(-1)!;

    await act(async () => {
      controls.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 10,
          clientY: 10,
          pointerId: 1,
        }),
      );
      controls.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: 130,
          clientY: 90,
          pointerId: 1,
        }),
      );
      controls.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
    });
    await waitFor(
      () => Number(container?.querySelector("canvas")?.dataset.derailmentFocusDistance) > 0.05,
      "derailment camera released for panning",
    );
    await act(async () => {
      controls.dispatchEvent(
        new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 }),
      );
    });
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.planCameraZoom !== focusedZoom,
      "derailment camera released for zooming",
    );
  });

  it("renders without deprecated Three.js timing APIs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () =>
      root?.render(
        <RailwayScene3D
          pieces={[]}
          trains={[]}
          terrain={[]}
          assets={[]}
          onTrainMove={() => {}}
          mode="track"
          view={{ originX: 0, originY: 0, zoom: 1 }}
          viewMode="plan"
        />,
      ),
    );
    await waitFor(
      () => container?.querySelector("canvas")?.dataset.sceneReady === "true",
      "Three.js scene",
    );

    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining("THREE.Clock: This module has been deprecated"),
    );
  });
});
