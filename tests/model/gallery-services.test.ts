import { expect, it } from "vitest";
import { encodeScene, decodeScene, readServices } from "../../src/gallery.js";

const pieces = ["West", "East"].map((station, i) => ({
  id: "private-" + i,
  kind: "straight-long" as const,
  station,
  x: i * 216,
  y: 0,
  z: 0,
  rotation: 0,
}));
const scene = { pieces, terrain: [], assets: [] };
const local = {
  id: "private-service",
  name: "Local",
  direction: 1 as const,
  stops: pieces.map(({ id }, i) => ({ pieceId: id, seconds: i * 30 })),
};
const published = JSON.parse(encodeScene({ ...scene, services: [local] }));
const [service] = published.services;
const decode = (services: unknown) =>
  decodeScene(JSON.stringify({ ...published, services }), [], []);

it("loads pre-service editions with no timetable", () => {
  expect(decodeScene(encodeScene(scene), [], []).services).toBeUndefined();
  expect(
    decodeScene(
      JSON.stringify({
        pieces: [["straight-long", 0, 0, 0, 0, false, false, false, 0]],
        assets: [],
        terrain: [],
      }),
      [],
      [],
    ).pieces[0].station,
  ).toBeUndefined();
});

it("keeps a broken route editable privately but blocks publishing it", () => {
  const broken = { ...local, direction: -1 as const };
  expect(readServices(JSON.stringify([null, broken, broken]))).toEqual([broken]);
  expect(() => encodeScene({ ...scene, services: [broken] })).toThrow();
  for (const text of [undefined, null, "{}", "{", "null"]) expect(readServices(text)).toEqual([]);
});

it("rejects invalid public timetables, extra fields and non-canonical IDs", () => {
  const [first, last] = service.stops;
  for (const invalid of [
    null,
    {},
    [null],
    [service, service],
    [{ ...service, id: "secret" }],
    [{ ...service, direction: -1 }],
    [{ ...service, name: " ".repeat(5) }],
    [{ ...service, join_code: "secret" }],
    [{ ...service, stops: [first, { ...last, owner_id: "private" }] }],
    ...["01", "2", "private-1", "1.0", 1].map((pieceId) => [
      { ...service, stops: [first, { ...last, pieceId }] },
    ]),
    ...[0, 1.5, 3601, "30"].map((seconds) => [
      { ...service, stops: [first, { ...last, seconds }] },
    ]),
  ])
    expect(() => decode(invalid)).toThrow();
  expect(() =>
    encodeScene({ ...scene, services: [{ ...local, ...{ owner_id: "secret" } }] }),
  ).toThrow();
});

it("caps private lists and rejects oversized public lists", () => {
  const list = Array.from({ length: 13 }, (_, i) => ({ ...service, id: String(i) }));
  expect(readServices(JSON.stringify(list))).toHaveLength(12);
  expect(decode(list.slice(0, 12)).services).toHaveLength(12);
  expect(() => decode(list)).toThrow();
});
