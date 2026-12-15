import { act } from "react";
import type { JazzClient } from "jazz-tools/react";
import { createRoot, type Root } from "react-dom/client";
import { app } from "../../railway.js";
import { expect, it, vi } from "vitest";
import { App } from "../../src/App.js";

vi.mock("../../src/browser-ai.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/browser-ai.js")>()),
  respondToRailwayPrompt: async (
    prompt: string,
    _catalogue: unknown,
    scene?: {
      tracks: Array<{ id: string; kind: string }>;
      scenery: string[];
    },
  ) => {
    if (prompt.startsWith("Build an industrial")) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (prompt.startsWith("Extend") && scene?.tracks.length !== 31) {
      throw new Error("Railway AI did not receive the current layout");
    }
    if (prompt.startsWith("Replace")) {
      const medium = scene?.tracks.find(({ kind }) => kind === "straight-medium");
      const short = scene?.tracks.find(({ kind }) => kind === "straight-short");
      if (!medium || !short) throw new Error("Railway AI did not receive targetable track IDs");
      return {
        message: "Replaced the medium straight and removed the short straight.",
        tracks: [],
        scenery: [],
        actions: [
          { type: "replaceTrack", id: medium.id, kind: "straight-long" },
          { type: "removeTrack", id: short.id },
        ],
      };
    }
    return {
      message: `I built this plan: ${prompt}`,
      tracks: prompt.startsWith("Extend") ? ["straight-medium"] : ["straight-short", "curve-large"],
      scenery: prompt.startsWith("Extend") ? ["tree"] : ["factory", "house"],
      actions: [],
    };
  },
}));

async function waitFor(check: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (check()) return;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  }
  throw new Error(`Timeout: ${message}`);
}
async function waitForAsync(check: () => Promise<boolean>, message: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timeout: ${message}`);
}

function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    input instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("lets a contributor chat with their own Jazz AI collaborator", async () => {
  let root: Root | undefined;
  const container = document.createElement("div");
  document.body.appendChild(container);

  try {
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

    await waitFor(() => container.querySelector('[data-testid="planner"]') !== null, "planner");
    await waitFor(
      () => container.querySelector<HTMLInputElement>('[aria-label="Your name"]') !== null,
      "profile",
    );

    const profile = container.querySelector<HTMLInputElement>('[aria-label="Your name"]')!;
    await act(async () => {
      typeInto(profile, "Joe");
      profile
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await waitFor(
      () => container.querySelector<HTMLButtonElement>('[aria-label="Open Railway AI"]') !== null,
      "AI collaborator",
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Open Railway AI"]')?.click();
    });

    const input = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Message your Railway AI"]',
    )!;
    const layeredLoop =
      "build an interesting and complex loop with multiple layers, at least 10 pieces on each side";
    await act(async () => {
      typeInto(input, layeredLoop);
    });
    await waitFor(
      () =>
        container.querySelector<HTMLButtonElement>('.ai-chat form button[type="submit"]')
          ?.disabled === false,
      "AI membership",
    );
    await waitFor(
      () =>
        container
          .querySelector('[aria-label="Who is here"]')
          ?.textContent?.includes("Joe’s Railway AI") === true,
      "AI collaborator in live presence",
    );
    await act(async () => {
      typeInto(
        container.querySelector<HTMLTextAreaElement>('[aria-label="Message your Railway AI"]')!,
        layeredLoop,
      );
    });
    await act(async () => {
      container
        .querySelector<HTMLTextAreaElement>('[aria-label="Message your Railway AI"]')
        ?.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
    });
    await waitFor(
      () =>
        container
          .querySelector('[aria-label="Railway AI conversation"]')
          ?.textContent?.includes(layeredLoop) === true,
      "submitted AI request",
    );
    await waitFor(
      () =>
        container
          .querySelector('[aria-label="Railway AI conversation"]')
          ?.textContent?.includes("Built a closed layered loop") === true,
      "completed AI response",
    );
    const client = (window as typeof window & { jazzClient: JazzClient }).jazzClient;
    const layoutId = container.querySelector<HTMLButtonElement>('[data-testid="layout-tab"]')!
      .dataset.layoutId!;
    const settledPieces = await client.db.all(app.trackPieces.where({ layoutId }), {
      tier: "remote",
    });
    expect(settledPieces).toHaveLength(28);
    await waitFor(
      () => container.querySelector("canvas")?.dataset.pieceCount === "28",
      "closed loop",
    );
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Add Long straight track"]')?.click();
    });
    await waitFor(
      () => container.querySelector("canvas")?.dataset.pieceCount === "29",
      "isolated straight",
    );
    await waitForAsync(
      async () =>
        (await client.db.all(app.trackPieces.where({ layoutId }), { tier: "remote" })).length ===
        29,
      "isolated straight reaches Global",
    );

    const connectPrompt = "connect the straight to the loop using a junction";
    await act(async () => {
      typeInto(
        container.querySelector<HTMLTextAreaElement>('[aria-label="Message your Railway AI"]')!,
        connectPrompt,
      );
      container
        .querySelector<HTMLFormElement>(".ai-chat form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        container
          .querySelector('[aria-label="Railway AI conversation"]')
          ?.textContent?.includes("Connected the straight") === true,
      "completed junction response",
    );
    await waitFor(
      () =>
        container.querySelector("canvas")?.dataset.trackKinds?.includes("switch-straight") === true,
      "junction connection",
    );
    expect(container.querySelector("canvas")?.dataset.pieceCount).toBe("29");
    expect(
      container.querySelector('[aria-label="Railway AI conversation"]')?.textContent,
    ).toContain("Connected the straight to the loop using a junction.");

    const prompt = "Build an industrial area beside the railway";
    await act(async () => {
      typeInto(
        container.querySelector<HTMLTextAreaElement>('[aria-label="Message your Railway AI"]')!,
        prompt,
      );
      container
        .querySelector<HTMLFormElement>(".ai-chat form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        container.querySelector('[role="status"][aria-label="Railway AI is thinking"]') !== null,
      "animated thinking state",
    );
    await waitFor(
      () =>
        container.querySelector("canvas")?.dataset.pieceCount === "31" &&
        container.querySelector("canvas")?.dataset.assetCount === "2",
      "AI layout changes",
    );
    expect(container.querySelector("canvas")?.dataset.assetKinds).toBe("factory,house");
    expect(
      container.querySelector('[aria-label="Railway AI conversation"]')?.textContent,
    ).toContain("Joe’s Railway AI");

    const followUp = "Extend the existing railway into a wooded area";
    await act(async () => {
      typeInto(
        container.querySelector<HTMLTextAreaElement>('[aria-label="Message your Railway AI"]')!,
        followUp,
      );
      container
        .querySelector<HTMLFormElement>(".ai-chat form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        container.querySelector("canvas")?.dataset.pieceCount === "32" &&
        container.querySelector("canvas")?.dataset.assetCount === "3",
      "follow-up layout changes",
    );

    const rework = "Replace the medium straight with a long straight and remove the short straight";
    await act(async () => {
      typeInto(
        container.querySelector<HTMLTextAreaElement>('[aria-label="Message your Railway AI"]')!,
        rework,
      );
      container
        .querySelector<HTMLFormElement>(".ai-chat form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(
      () =>
        container.querySelector("canvas")?.dataset.pieceCount === "31" &&
        !container.querySelector("canvas")?.dataset.trackKinds?.includes("straight-short") &&
        !container.querySelector("canvas")?.dataset.trackKinds?.includes("straight-medium"),
      "AI track rework",
    );
    await waitFor(
      () =>
        container
          .querySelector('[aria-label="Railway AI conversation"]')
          ?.textContent?.includes(
            "Replaced the medium straight and removed the short straight.",
          ) === true,
      "completed AI rework response",
    );
    expect(
      container.querySelector('[aria-label="Railway AI conversation"]')?.textContent,
    ).toContain("Replaced the medium straight and removed the short straight.");
  } finally {
    if (root) await act(async () => root?.unmount());
    container.remove();
  }
}, 120_000);
