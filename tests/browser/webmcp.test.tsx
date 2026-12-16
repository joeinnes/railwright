import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { JazzClient } from "jazz-tools/react";
import { expect, it, vi } from "vitest";
import { app } from "../../railway.js";
import { App } from "../../src/App.js";

type Tool = {
  name: string;
  description: string;
  annotations?: { readOnlyHint?: boolean };
  execute(input: Record<string, unknown>, options: { signal: AbortSignal }): unknown;
};

type Registration = {
  tool: Tool;
  options?: { signal?: AbortSignal };
};

async function waitFor(check: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (check()) return;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  }
  throw new Error(`Timeout: ${message}`);
}

function typeInto(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(
    input,
    value,
  );
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function installModelContext(registrations: Registration[]): PropertyDescriptor | undefined {
  const original = Object.getOwnPropertyDescriptor(document, "modelContext");
  Object.defineProperty(document, "modelContext", {
    configurable: true,
    value: {
      registerTool: vi.fn(async (tool: Tool, options?: { signal?: AbortSignal }) => {
        registrations.push({ tool, options });
      }),
    },
  });
  return original;
}

function restoreModelContext(original: PropertyDescriptor | undefined): void {
  if (original) {
    Object.defineProperty(document, "modelContext", original);
  } else {
    delete (document as Document & { modelContext?: unknown }).modelContext;
  }
}

function activeRegistration(registrations: Registration[], name: string): Registration | undefined {
  for (let index = registrations.length - 1; index >= 0; index -= 1) {
    const registration = registrations[index];
    if (registration.tool.name === name && registration.options?.signal?.aborted === false) {
      return registration;
    }
  }
}

it("exposes the active railway to WebMCP", async () => {
  const registrations: Registration[] = [];
  const originalModelContext = installModelContext(registrations);
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root: Root | undefined = createRoot(container);

  try {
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
      () => activeRegistration(registrations, "inspect_railway") !== undefined,
      "WebMCP inspection tool",
    );
    await waitFor(
      () => activeRegistration(registrations, "edit_railway") !== undefined,
      "WebMCP editing tool",
    );

    let inspect = activeRegistration(registrations, "inspect_railway")!;
    let edit = activeRegistration(registrations, "edit_railway")!;
    expect(inspect.tool.annotations?.readOnlyHint).toBe(true);
    expect(edit.tool.annotations?.readOnlyHint).toBe(false);

    const signal = new AbortController().signal;
    let inspected: {
      scene: { tracks: unknown[]; scenery: unknown[] };
      trackKinds: string[];
      sceneryKinds: string[];
    };
    for (let attempt = 0; ; attempt += 1) {
      try {
        inspected = (await inspect.tool.execute({}, { signal })) as typeof inspected;
        break;
      } catch (error) {
        if (
          !(error instanceof Error) ||
          error.message !== "WebMCP railway context is no longer active" ||
          attempt === 4
        ) {
          throw error;
        }
        inspect = activeRegistration(registrations, "inspect_railway")!;
      }
    }
    expect(inspected.scene).toEqual({ tracks: [], scenery: [] });
    expect(inspected).toMatchObject({ services: [] });
    await expect(inspect.tool.execute({ layoutId: "foreign" }, { signal })).rejects.toThrow();
    await expect(edit.tool.execute({ kind: "setOperations", id: "foreign", signal: true }, { signal })).rejects.toThrow();
    expect(inspected.trackKinds).toContain("straight-short");
    expect(inspected.sceneryKinds).toContain("tree");

    edit = activeRegistration(registrations, "edit_railway")!;
    const result = (await edit.tool.execute(
      {
        kind: "plan",
        plan: {
          message: "Added a short straight and a tree.",
          tracks: ["straight-short"],
          scenery: ["tree"],
          actions: [],
        },
      },
      { signal },
    )) as { message: string; scene: { tracks: Array<{ kind: string }>; scenery: string[] } };
    expect(result.message).toBe("Added a short straight and a tree.");
    expect(result.scene.tracks).toHaveLength(1);
    expect(result.scene.tracks[0]).toMatchObject({ signal: false });
    expect(result.scene.tracks[0]).not.toHaveProperty("owner_id");
    expect(result.scene.scenery).toEqual(["tree"]);

    edit = activeRegistration(registrations, "edit_railway")!;
    const loop = (await edit.tool.execute(
      { kind: "layeredLoop", piecesPerSide: 4 },
      { signal },
    )) as { message: string; scene: { tracks: Array<{ kind: string }>; scenery: string[] } };
    expect(loop.message).toContain("closed layered loop");
    expect(loop.scene.tracks.length).toBeGreaterThan(1);

    edit = activeRegistration(registrations, "edit_railway")!;
    const connected = (await edit.tool.execute(
      { kind: "connectIsolatedStraightToLoop" },
      { signal },
    )) as { message: string; scene: { tracks: Array<{ kind: string }>; scenery: string[] } };
    expect(connected.message).toContain("using a junction");
    expect(connected.scene.tracks.some(({ kind }) => kind === "switch-straight")).toBe(true);

    edit = activeRegistration(registrations, "edit_railway")!;
    const tidied = (await edit.tool.execute({ kind: "tidyLayout" }, { signal })) as {
      message: string;
      scene: { tracks: Array<{ kind: string }>; scenery: string[] };
    };
    expect(tidied.message).toContain("Tidied exact duplicate track placements");
    expect(tidied.scene.scenery).toEqual(["tree"]);

    const client = (window as typeof window & { jazzClient: JazzClient }).jazzClient;
    const layoutId = container.querySelector<HTMLButtonElement>('[data-testid="layout-tab"]')!
      .dataset.layoutId!;
    expect(
      await client.db.all(app.trackPieces.where({ layoutId }), { tier: "remote" }),
    ).toHaveLength(connected.scene.tracks.length);
    expect(
      await client.db.all(app.landscapeAssets.where({ layoutId, kind: "tree" }), {
        tier: "remote",
      }),
    ).toHaveLength(1);

    await act(async () => root?.unmount());
    root = undefined;
    expect(registrations.every(({ options }) => options?.signal?.aborted)).toBe(true);
  } finally {
    if (root) await act(async () => root?.unmount());
    container.remove();
    restoreModelContext(originalModelContext);
    vi.restoreAllMocks();
  }
}, 60_000);

it("prevents a retained WebMCP callback from editing after its layout becomes stale", async () => {
  const registrations: Registration[] = [];
  const originalModelContext = installModelContext(registrations);
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root: Root | undefined = createRoot(container);

  try {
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
      () => activeRegistration(registrations, "edit_railway") !== undefined,
      "initial WebMCP editing tool",
    );

    const retained = activeRegistration(registrations, "edit_railway")!;
    const client = (window as typeof window & { jazzClient: JazzClient }).jazzClient;
    const originalLayoutId = container.querySelector<HTMLButtonElement>(
      '[data-testid="layout-tab"]',
    )!.dataset.layoutId!;
    const originalAll = client.db.all.bind(client.db);
    const releases: Array<() => void> = [];
    const allSpy = vi.spyOn(client.db, "all").mockImplementation(
      () =>
        new Promise((resolve) => {
          releases.push(() => resolve([]));
        }),
    );

    const tidy = Promise.resolve(retained.tool.execute(
      { kind: "tidyLayout" }, { signal: new AbortController().signal },
    ));
    const execution = Promise.resolve(
      retained.tool.execute(
        {
          kind: "plan",
          plan: {
            message: "Add one straight.",
            tracks: ["straight-short"],
            scenery: [],
            actions: [],
          },
        },
        { signal: new AbortController().signal },
      ),
    );
    await waitFor(() => releases.length === 4, "blocked fresh Global reads");

    const nameInput = container.querySelector<HTMLInputElement>('[aria-label="New layout name"]')!;
    await act(async () => {
      typeInto(nameInput, "Second railway");
      nameInput
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await waitFor(() => retained.options?.signal?.aborted === true, "old registration aborted");
    await waitFor(
      () => activeRegistration(registrations, "edit_railway") !== retained,
      "replacement WebMCP editing tool",
    );

    allSpy.mockRestore();
    releases.forEach((release) => release());
    await expect(tidy).rejects.toThrow("WebMCP railway context is no longer active");
    await expect(execution).rejects.toThrow("WebMCP railway context is no longer active");
    expect(
      await originalAll(app.trackPieces.where({ layoutId: originalLayoutId }), { tier: "remote" }),
    ).toHaveLength(0);
  } finally {
    vi.restoreAllMocks();
    if (root) await act(async () => root?.unmount());
    container.remove();
    restoreModelContext(originalModelContext);
  }
}, 60_000);
