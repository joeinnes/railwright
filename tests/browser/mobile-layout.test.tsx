import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { App } from "../../src/App.js";
import "../../src/styles.css";

it("reclaims phone space in ride view and restores the plan drawer", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!;
  const click = (selector: string) => act(async () => button(selector).click());
  const original = [innerWidth, innerHeight] as const;
  const waitFor = (check: () => void) =>
    vi.waitFor(async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
      check();
    }, { timeout: 15000 });
  try {
    await page.viewport(390, 844);
    await act(async () => root.render(
      <App config={{ driver: { type: "persistent", dbName: crypto.randomUUID() }, env: crypto.randomUUID() }} />,
    ));
    await waitFor(() => expect(button('[data-testid="layout-tab"]')).toBeTruthy());
    const drawer = host.querySelector<HTMLElement>(".parts-box")!;
    const scene = host.querySelector<HTMLElement>(".canvas-region")!;
    const toggle = button(".parts-toggle");
    await page.viewport(320, 568);
    expect(scene.offsetWidth).toBe(320);
    const shortHeight = scene.clientHeight;
    await click(".parts-toggle");
    expect(drawer.clientHeight).toBe(0);
    expect(scene.clientHeight).toBeGreaterThan(shortHeight);
    await click(".parts-toggle");
    expect(scene.clientHeight).toBe(shortHeight);
    await page.viewport(390, 844);
    const height = scene.clientHeight;
    expect(drawer.clientHeight).toBeGreaterThan(0);
    await click(".parts-toggle");
    expect(drawer.clientHeight).toBe(0);
    expect(scene.clientHeight).toBeGreaterThan(height);
    await click(".share-shortcut");
    await waitFor(() => expect(document.activeElement?.id).toBe("layout-invite-link"));
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    await click('[aria-label="Add Long straight track"]');
    await waitFor(() => expect(button('[aria-label="Place train"]').disabled).toBe(false));
    await click('[aria-label="Place train"]');
    await waitFor(() => expect(button('[aria-label="Ride along"]').disabled).toBe(false));
    await click('[aria-label="Ride along"]');
    expect(drawer.clientHeight).toBe(0);
    expect(toggle.offsetHeight).toBe(44);
    await page.viewport(844, 390);
    const width = scene.clientWidth;
    expect(toggle.offsetWidth).toBe(44);
    await click(".parts-toggle");
    expect(scene.clientWidth).toBeLessThan(width);
    expect(drawer.clientWidth).toBeGreaterThan(0);
    await click(".parts-toggle");
    await click('[aria-label="Plan view"]');
    expect(drawer.clientWidth).toBeGreaterThan(0);
    await page.viewport(1200, 800);
    expect(toggle.clientHeight).toBe(0);
    expect(drawer.clientWidth).toBeGreaterThan(0);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    await page.viewport(...original);
  }
});
