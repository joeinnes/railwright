import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { LayoutManager } from "../../src/LayoutManagement.js";

it("allows switching to shared layouts but protects shared and last remaining layouts", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const mine = { id: "a", owner_id: "me", name: "Garden", join_code: "first" };
  const shared = { id: "b", owner_id: "other", name: "Attic", join_code: "second" };
  const onSelect = vi.fn();
  const render = (layouts: typeof mine[]) =>
    root.render(
      <LayoutManager
        layouts={layouts}
        activeLayoutId={mine.id}
        ownerId="me"
        onSelect={onSelect}
        onRename={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );
  const button = (label: string) =>
    container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  try {
    await act(() => render([mine, shared]));
    expect(button("Delete Garden").disabled).toBe(false);
    expect(button("Delete Attic").disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('[aria-label="Rename Attic"]')!.disabled).toBe(true);
    container.querySelectorAll<HTMLButtonElement>(".layout-manager-switch")[1].click();
    expect(onSelect).toHaveBeenCalledWith(shared.id);

    await act(() => render([mine]));
    expect(button("Delete Garden").disabled).toBe(true);
  } finally {
    await act(() => root.unmount());
  }
});
