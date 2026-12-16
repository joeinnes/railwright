import { expect, test, vi } from "vitest";
import { editOperations, publicServices } from "../../src/webmcp-operations.js";
import type { TrackPlacement } from "../../src/track-model.js";
import type { Service } from "../../src/services.js";

const a: TrackPlacement = { id: "a", station: "A", kind: "straight-mini", x: 0, y: 0, z: 0, rotation: 0 };
const pieces = [a, { ...a, id: "b", station: "B", x: 135, kind: "straight-long" as const }];
const service = {
  name: "Local", direction: 1 as const,
  stops: [{ pieceId: "a", seconds: 0 }, { pieceId: "b", seconds: 60 }],
};

test("updates only requested operations on current tracks and supports station removal", async () => {
  const setOperations = vi.fn(async () => {});
  const edit = (fields: object) => editOperations({ kind: "setOperations", id: "a", ...fields }, { pieces, setOperations });
  for (const invalid of [{}, { signal: 1 }, { station: " " }, { station: "x".repeat(33) },
    { id: "foreign", signal: true }, { layoutId: "foreign", station: "Town" }]) {
    await expect(edit(invalid)).rejects.toThrow();
  }
  expect(setOperations).not.toHaveBeenCalled();
  await edit({ station: " Town ", signal: true });
  await edit({ signal: false });
  await edit({ station: "" });
  expect(setOperations.mock.calls).toStrictEqual([
    [{ id: "a", station: "Town", signal: true }], [{ id: "a", signal: false }], [{ id: "a", station: undefined }],
  ]);
});

test("creates, updates and removes a service while preserving other services", async () => {
  const first = { ...service, id: "first" };
  let services: Service[] = [first];
  const saveServices = async (next: Service[]) => { services = next; };
  const edit = (input: Record<string, unknown>) => editOperations(input, { pieces, services, saveServices });
  const { id } = await edit({ kind: "saveService", service });
  expect(services).toEqual([first, { ...service, id }]);
  await edit({ kind: "saveService", service: { ...service, id, name: "Express" } });
  expect(services[1].name).toBe("Express");
  await edit({ kind: "removeService", id });
  expect(services).toEqual([first]);
});

test("rejects invalid timetables, foreign IDs, excess services and unsupported fields before writing", async () => {
  const saveServices = vi.fn(async () => {});
  const edit = (input: Record<string, unknown>, services: Service[] = []) =>
    editOperations(input, { pieces, services, saveServices });
  for (const changes of [{ id: "foreign" }, { direction: -1 }, { publish: true },
    { stops: [{ pieceId: "a", seconds: 0, extra: true }, service.stops[1]] },
    { stops: [service.stops[0], { pieceId: "b", seconds: 0 }] }]) {
    await expect(edit({ kind: "saveService", service: { ...service, ...changes } })).rejects.toThrow();
  }
  await expect(edit({ kind: "removeService", id: "foreign" })).rejects.toThrow();
  await expect(edit({ kind: "saveService", service },
    Array.from({ length: 12 }, (_, i) => ({ ...service, id: String(i) })))).rejects.toThrow(/12/);
  expect(saveServices).not.toHaveBeenCalled();
});

test("exposes only timetable fields and hides storage errors", async () => {
  const row = { ...service, id: "s", joinCode: "secret", stops: service.stops.map(stop => ({ ...stop, owner: "secret" })) };
  expect(publicServices([row])).toEqual([{ ...service, id: "s" }]);
  await expect(editOperations({ kind: "removeService", id: "s" }, {
    pieces, services: [row], saveServices: async () => { throw new Error("secret"); },
  })).rejects.toThrow("Could not save changes to the active railway.");
});
