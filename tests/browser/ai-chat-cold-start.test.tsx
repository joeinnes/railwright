import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RailwayAiCollaborator } from "../../src/RailwayAi.js";

const jazzMocks = vi.hoisted(() => {
  const pendingRemoteRead = new Promise<never>(() => {});
  let nextId = 0;
  const waitOptions: Array<{ tier: string }> = [];
  const contributorWaitOptions: Array<{ tier: string }> = [];
  const write = (values: Record<string, unknown> = {}) => ({
    value: { id: `row-${(nextId += 1)}`, ...values },
    wait: vi.fn(async (options: { tier: string }) => {
      waitOptions.push(options);
    }),
  });

  return {
    contributorDb: {
      insert: vi.fn((_table: unknown, values: Record<string, unknown>) => ({
        value: { id: `row-${(nextId += 1)}`, ...values },
        wait: vi.fn(async (options: { tier: string }) => {
          contributorWaitOptions.push(options);
        }),
      })),
    },
    agentDb: {
      all: vi.fn(() => pendingRemoteRead),
      insert: vi.fn((_table: unknown, values: Record<string, unknown>) => write(values)),
      upsert: vi.fn(() => write()),
      update: vi.fn(() => write()),
    },
    emptyQuery: { data: [], error: undefined },
    reportError: vi.fn(),
    save: vi.fn(),
    contributorWaitOptions,
    waitOptions,
  };
});

vi.mock("jazz-tools/react", async () => {
  const { createContext, createElement, useContext } = await import("react");
  const JazzContext = createContext({ db: jazzMocks.contributorDb, userId: "contributor" });

  return {
    JazzProvider: ({ children }: { children: ReactNode }) =>
      createElement(
        JazzContext.Provider,
        { value: { db: jazzMocks.agentDb, userId: "agent" } },
        children,
      ),
    useAll: () => jazzMocks.emptyQuery,
    useDb: () => useContext(JazzContext).db,
    useJazzSession: () => {
      const user = useContext(JazzContext).userId;
      return {
        user: { accountId: user, identity: { issuer: "test", subject: user } },
        claims: { sub: user },
      };
    },
  };
});

vi.mock("../../src/railway-jazz.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/railway-jazz.js")>()),
  useLocalJazzWrites: () => ({
    save: jazzMocks.save,
    reportError: jazzMocks.reportError,
    error: undefined,
  }),
}));

async function waitFor(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 500;
  while (Date.now() < deadline) {
    if (check()) return;
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }
  throw new Error("Railway AI did not become ready from local state");
}

function typeInto(input: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLTextAreaElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("starts the AI collaborator without waiting for one-shot membership reads", async () => {
  let root: Root | undefined;
  const container = document.createElement("div");
  document.body.appendChild(container);

  try {
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <RailwayAiCollaborator
          layoutId="layout-1"
          joinCode="join-1"
          contributorName="Joe"
          sceneryKinds={["tree"]}
        />,
      );
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Open Railway AI"]')?.click();
    });
    const input = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Message your Railway AI"]',
    )!;
    await act(async () => {
      typeInto(input, "Add one tree");
    });

    await waitFor(
      () =>
        container.querySelector<HTMLButtonElement>('.ai-chat form button[type="submit"]')
          ?.disabled === false,
    );
    expect(jazzMocks.agentDb.insert).toHaveBeenCalledTimes(2);
    expect(jazzMocks.waitOptions[0]).toEqual({ tier: "global" });
    await act(async () => {
      input
        .closest("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(jazzMocks.contributorWaitOptions).toEqual([{ tier: "global" }]);
  } finally {
    if (root) await act(async () => root?.unmount());
    container.remove();
  }
});
