import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { app } from "../../railway.js";
import { useRailwayLayouts } from "../../src/railway-jazz.js";

const jazzMocks = vi.hoisted(() => {
  const pendingRead = new Promise<never>(() => {});
  const listeners = new Set<() => void>();
  const layout = {
    id: "layout-1",
    name: "First railway",
    owner_id: "00000000-0000-4000-8000-000000000001",
    join_code: "join-code",
    updated_at: 1,
  };
  let layoutsTable: unknown;
  let members: Array<Record<string, unknown>> = [];
  let remoteMembers: Array<Record<string, unknown>> = [];

  return {
    db: {
      all: vi.fn(() => pendingRead),
      insert: vi.fn((_table: unknown, values: Record<string, unknown>) => {
        const write = {
          value: { id: "member-1", ...values },
          wait: vi.fn(async () => undefined),
        };
        members = [write.value];
        queueMicrotask(() => listeners.forEach((listener) => listener()));
        return write;
      }),
      update: vi.fn(() => ({
        value: { id: "member-1" },
        wait: vi.fn(async () => undefined),
      })),
    },
    getLayoutsTable: () => layoutsTable,
    getMembers: () => members,
    getRemoteMembers: () => remoteMembers,
    layout,
    noQuery: { data: undefined, error: undefined },
    reportError: vi.fn(),
    reset(
      table: unknown,
      localRows: Array<Record<string, unknown>> = [],
      remoteRows: Array<Record<string, unknown>> = [],
    ) {
      layoutsTable = table;
      members = localRows;
      remoteMembers = remoteRows;
      listeners.clear();
      this.db.insert.mockClear();
      this.db.update.mockClear();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("jazz-tools/react", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useAll: (query?: unknown) => {
      const members = useSyncExternalStore(
        jazzMocks.subscribe,
        jazzMocks.getMembers,
        jazzMocks.getMembers,
      );
      if (!query) return jazzMocks.noQuery;
      if (query === jazzMocks.getLayoutsTable()) {
        return { data: [jazzMocks.layout], error: undefined };
      }
      const remoteMembers = jazzMocks.getRemoteMembers();
      return { data: remoteMembers.length ? remoteMembers : members, error: undefined };
    },
    useDb: () => jazzMocks.db,
    useJazzSession: () => ({
      user: {
        accountId: "00000000-0000-4000-8000-000000000001",
        identity: { issuer: "test", subject: "contributor" },
      },
      claims: { sub: "contributor" },
    }),
  };
});

it("shows an AI collaborator delivered by the remote subscription", async () => {
  let root: Root | undefined;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const now = Math.floor(Date.now() / 1000);
  const human = {
    id: "member-1",
    layoutId: "layout-1",
    user_id: "00000000-0000-4000-8000-000000000001",
    display_name: "Joe",
    last_seen_at: now,
  };
  const ai = {
    id: "member-2",
    layoutId: "layout-1",
    user_id: "00000000-0000-4000-8000-000000000002",
    display_name: "Joe’s Railway AI",
    last_seen_at: now,
  };
  jazzMocks.reset(app.layouts, [human], [human, ai]);

  try {
    root = createRoot(container);
    await act(async () => root?.render(<PresenceHarness />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));

    expect(container.textContent).toContain("Joe");
    expect(container.textContent).toContain("Joe’s Railway AI");
  } finally {
    if (root) await act(async () => root?.unmount());
    container.remove();
  }
});

function PresenceHarness(): ReactElement {
  const layouts = useRailwayLayouts(vi.fn(), jazzMocks.reportError);
  return (
    <output>{layouts.presentMembers.map(({ display_name }) => display_name).join(", ")}</output>
  );
}

it("shows the local contributor without waiting for a one-shot membership read", async () => {
  let root: Root | undefined;
  const container = document.createElement("div");
  document.body.appendChild(container);
  jazzMocks.reset(app.layouts);

  try {
    root = createRoot(container);
    await act(async () => root?.render(<PresenceHarness />));

    const deadline = Date.now() + 500;
    while (Date.now() < deadline && !container.textContent?.includes("Builder cont")) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    }

    expect(container.textContent).toContain("Builder cont");
    expect(jazzMocks.db.insert).toHaveBeenCalledTimes(1);
  } finally {
    if (root) await act(async () => root?.unmount());
    container.remove();
  }
});
