import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { app } from "../../railway.js";
import { useRailwayLayouts } from "../../src/railway-jazz.js";

const jazzMocks = vi.hoisted(() => {
  const pendingRead = new Promise<never>(() => {});
  const created = {
    value: {
      id: "first-layout",
      name: "First railway",
      owner_id: "00000000-0000-4000-8000-000000000001",
      join_code: "join-code",
      updated_at: 1,
    },
    wait: vi.fn(async () => undefined),
  };
  let localLayouts: Array<typeof created.value> = [];
  return {
    created,
    db: {
      all: vi.fn(() => pendingRead),
      insert: vi.fn((_table: unknown, _data: Record<string, unknown>) => {
        localLayouts = [created.value];
        return created;
      }),
    },
    emptyQuery: { data: [], error: undefined },
    localQuery: () => ({ data: localLayouts, error: undefined }),
    reportError: vi.fn(),
    reset: () => {
      localLayouts = [];
    },
  };
});

vi.mock("jazz-tools/react", () => ({
  useAll: (query: unknown) =>
    query === app.layouts ? jazzMocks.localQuery() : jazzMocks.emptyQuery,
  useDb: () => jazzMocks.db,
  useJazzSession: () => ({
    user: {
      accountId: "00000000-0000-4000-8000-000000000001",
      identity: { issuer: "test", subject: "contributor" },
    },
    claims: { sub: "contributor" },
  }),
}));

function LayoutBootstrapHarness({ save }: { save: Parameters<typeof useRailwayLayouts>[0] }) {
  const layouts = useRailwayLayouts(save, jazzMocks.reportError);
  return <output>{layouts.activeLayoutId ?? "no layout"}</output>;
}

async function waitForLayout(container: HTMLElement): Promise<void> {
  const deadline = Date.now() + 500;
  while (Date.now() < deadline) {
    if (container.textContent === "first-layout") return;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  throw new Error("The default layout was not created from the subscribed empty state");
}

beforeEach(() => {
  jazzMocks.reset();
  vi.clearAllMocks();
});

it("creates the default layout without waiting for a one-shot local read", async () => {
  let root: Root | undefined;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const save = vi.fn();

  try {
    root = createRoot(container);
    await act(async () => root?.render(<LayoutBootstrapHarness save={save} />));
    await waitForLayout(container);

    expect(
      jazzMocks.db.insert.mock.calls.filter(([, values]) => values.name === "First railway"),
    ).toHaveLength(1);
    expect(jazzMocks.db.insert.mock.calls[0]?.[1]).toMatchObject({ name: "First railway" });
    expect(save).toHaveBeenCalledWith(jazzMocks.created);
  } finally {
    if (root) await act(async () => root?.unmount());
    container.remove();
  }
});

it("reuses the default layout identity when bootstrap runs again", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const save = vi.fn();
  let root: Root | undefined;

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      root = createRoot(container);
      await act(async () => root?.render(<LayoutBootstrapHarness save={save} />));
      await waitForLayout(container);
      await act(async () => root?.unmount());
    }

    expect(
      jazzMocks.db.insert.mock.calls.filter(([, values]) => values.name === "First railway"),
    ).toHaveLength(1);
  } finally {
    if (root) await act(async () => root?.unmount());
    container.remove();
  }
});
