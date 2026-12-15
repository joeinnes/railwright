import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { App } from "../../src/App.js";

it("keeps native input undo and supports planner undo and redo shortcuts", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const count = () => host.querySelector("canvas")?.dataset.pieceCount;
  const shortcut = (target: EventTarget, key: string, shiftKey = false) =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        shiftKey,
        bubbles: true,
        cancelable: true,
      }),
    );
  try {
    await act(async () =>
      root.render(
        <App
          config={{
            driver: { type: "persistent", dbName: crypto.randomUUID() },
            env: crypto.randomUUID(),
          }}
        />,
      ),
    );
    const wait = async (condition: () => boolean) => {
      await vi.waitFor(
        async () => {
          await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
          expect(condition()).toBe(true);
        },
        { timeout: 12000 },
      );
    };
    await wait(() => !!host.querySelector(".empty-canvas button:enabled"));
    await act(async () => host.querySelector<HTMLButtonElement>(".part")!.click());
    await wait(() => count() === "1");
    expect(shortcut(host.querySelector("input")!, "z")).toBe(true);
    await wait(() => !shortcut(window, "z"));
    await wait(() => count() === "0");
    await wait(() => !shortcut(window, "Z", true));
    await wait(() => count() === "1");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
