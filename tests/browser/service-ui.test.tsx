import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ServiceMenu } from "../../src/ServiceMenu.js";
import { ServiceTicket } from "../../src/ServiceTicket.js";
import type { Service, ServiceRun } from "../../src/services.js";
import type { TrackPlacement } from "../../src/track-model.js";

vi.mock("../../src/services.js", () => ({
  validateService: (s: Service) =>
    s.name.trim() && s.stops[1].seconds > 0 ? undefined : "Invalid service",
}));

const pieces: TrackPlacement[] = ["West", "East"].map((station, i) => ({
  id: station,
  station,
  kind: "straight-long",
  x: i * 216,
  y: 0,
  z: 0,
  rotation: 0,
}));
const service: Service = {
  id: "s",
  name: "Express",
  direction: 1,
  stops: [
    { pieceId: "West", seconds: 0 },
    { pieceId: "East", seconds: 30 },
  ],
};
const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
function setup() {
  document.body.append(host);
  root = createRoot(host);
}
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const find = (name: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => (b.ariaLabel ?? b.textContent?.trim()) === name,
  );
const click = (name: string) => act(async () => find(name)!.click());
it("creates a timetable, reorders stations, edits and confirms removal", async () => {
  setup();
  const save = vi.fn(async (_: Service[]) => {});
  const render = async (services: Service[]) =>
    act(async () =>
      root.render(
        <ServiceMenu
          pieces={pieces}
          services={services}
          save={save}
          start={vi.fn()}
          scope="owner"
        />,
      ),
    );
  await render([]);
  await click("Services");
  await click("New service");
  const name = document.querySelector<HTMLInputElement>(".service-menu input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(name, "Express");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Move stop 2 up");
  await click("Save service");
  expect(save.mock.calls[0][0][0].stops).toEqual([
    { pieceId: "East", seconds: 0 },
    { pieceId: "West", seconds: 30 },
  ]);
  await render([service]);
  await click("Edit Express");
  await click("Add stop");
  await click("Save service");
  expect(save.mock.calls[1][0][0].stops).toHaveLength(3);
  await click("Remove Express");
  await click("Confirm removal");
  expect(save).toHaveBeenLastCalledWith([]);
});
it("lets guests play without editing even with a save callback", async () => {
  setup();
  const start = vi.fn();
  await act(async () =>
    root.render(
      <ServiceMenu
        pieces={pieces}
        services={[service]}
        save={vi.fn()}
        start={start}
        scope="guest"
        guest
      />,
    ),
  );
  await click("Services");
  expect(find("New service")).toBeUndefined();
  expect(find("Edit Express")).toBeUndefined();
  expect(find("Remove Express")).toBeUndefined();
  await click("Start Express");
  expect(start).toHaveBeenCalledWith(service);
  expect(document.querySelector("dialog[open]")).toBeNull();
});
it("keeps the best completed score per definition and layout, including when storage fails", async () => {
  setup();
  const scope: string = crypto.randomUUID();
  const exit = vi.fn();
  const show = async (
    score: number,
    failure?: string,
    layout = scope,
    route = service,
  ) => {
    const run = {
      service: route,
      score,
      elapsed: 30,
      index: 1,
      complete: !failure,
      failure,
      results: [
        { name: "East", arrival: 30, target: 30, errorMm: 0, points: score },
      ],
    } as unknown as ServiceRun;
    await act(async () =>
      root.render(<ServiceTicket run={run} exit={exit} scope={layout} />),
    );
    return document.querySelector('[data-testid="service-best"]')!.textContent;
  };
  expect(await show(89)).toContain("89 / 100");
  expect(await show(40)).toContain("89 / 100");
  expect(await show(100, "Missed stop")).toContain("89 / 100");
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    "Missed stop",
  );
  expect(
    await show(12, undefined, scope, { ...service, direction: -1 }),
  ).toContain("12 / 100");
  expect(await show(20, undefined, scope + "2")).toContain("20 / 100");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw Error("blocked");
  });
  expect(await show(99)).toContain("Storage unavailable");
  await click("Exit service");
  expect(exit).toHaveBeenCalledOnce();
});
