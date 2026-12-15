import { expect, it } from "vitest";
import {
  assertBrowserAiWebGpuLimits,
  railwayResponseSchema,
  requestedJunctionConnection,
  requestedSceneryKinds,
  validateRailwayAiPlan,
  type RailwayAiCatalogue,
  type RailwayAiScene,
} from "../../src/browser-ai.js";

it("recognises a request to connect a straight to a loop using a junction", () => {
  expect(requestedJunctionConnection("connect the straight to the loop using a junction")).toBe(
    true,
  );
  expect(requestedJunctionConnection("add a straight and a junction")).toBe(false);
});

it("explains an insufficient WebGPU storage-buffer limit before loading the model", () => {
  expect(() => assertBrowserAiWebGpuLimits(9)).toThrow(
    "The in-browser Railway AI needs a WebGPU device with at least 10 storage buffers per shader stage; this browser provides 9. Use WebMCP with your agent instead.",
  );
  expect(() => assertBrowserAiWebGpuLimits(10)).not.toThrow();
});

it("builds an XGrammar-compatible action schema for an empty railway", () => {
  const schema = JSON.parse(
    railwayResponseSchema(
      { trackKinds: ["straight-short"], sceneryKinds: ["tree"] },
      { tracks: [], scenery: [] },
    ),
  ) as {
    properties: {
      actions: { items: { properties: { id: unknown } } };
    };
  };
  expect(schema.properties.actions.items.properties.id).toEqual({ type: "string" });
  expect(JSON.stringify(schema)).not.toContain("oneOf");
});

it("validates track replacements and removals against the current layout", () => {
  const catalogue: RailwayAiCatalogue = {
    trackKinds: ["straight-short", "straight-long", "curve-large"],
    sceneryKinds: [],
  };
  const scene: RailwayAiScene = {
    tracks: [
      { id: "short", kind: "straight-short", x: 0, y: 0, z: 0, rotation: 0 },
      { id: "curve", kind: "curve-large", x: 108, y: 0, z: 0, rotation: 0 },
    ],
    scenery: [],
  };
  const plan = {
    message: "Reworked the existing railway.",
    tracks: [],
    scenery: [],
    actions: [
      { type: "replaceTrack", id: "short", kind: "straight-long" },
      { type: "removeTrack", id: "curve" },
    ],
  };

  expect(validateRailwayAiPlan(plan, catalogue, [], [], scene)).toEqual(plan);
  expect(() =>
    validateRailwayAiPlan(
      { ...plan, actions: [{ type: "removeTrack", id: "missing" }] },
      catalogue,
      [],
      [],
      scene,
    ),
  ).toThrow("Railway AI returned an invalid plan.");
});

it("rejects a plan which underfills scenery quantities requested by the contributor", () => {
  const catalogue: RailwayAiCatalogue = {
    trackKinds: ["straight-short"],
    sceneryKinds: ["factory", "warehouse", "house", "tree", "bush"],
  };
  const required = requestedSceneryKinds(
    "Build a factory and warehouse, then add three houses and two bushes",
    catalogue,
  );

  expect(required).toEqual(["factory", "warehouse", "house", "house", "house", "bush", "bush"]);
  expect(() =>
    validateRailwayAiPlan(
      {
        message: "Built the requested industrial and residential areas.",
        tracks: ["straight-short"],
        scenery: ["factory", "warehouse", "house", "bush"],
        actions: [],
      },
      catalogue,
      required,
    ),
  ).toThrow("Railway AI returned an invalid plan.");
});

it("rejects specialised track which the contributor did not request", () => {
  const catalogue: RailwayAiCatalogue = {
    trackKinds: ["straight-short", "crossing", "turntable"],
    sceneryKinds: [],
  };

  expect(() =>
    validateRailwayAiPlan(
      {
        message: "Built a compact siding.",
        tracks: ["crossing", "turntable"],
        scenery: [],
        actions: [],
      },
      catalogue,
      [],
      ["crossing", "turntable"],
    ),
  ).toThrow("Railway AI returned an invalid plan.");
});

it("accepts at most 100 track pieces and 20 scenery assets per request", () => {
  const catalogue: RailwayAiCatalogue = {
    trackKinds: ["straight-short"],
    sceneryKinds: ["house"],
  };
  const plan = {
    message: "Built the requested railway and neighbourhood.",
    tracks: Array.from({ length: 100 }, () => "straight-short"),
    scenery: requestedSceneryKinds("Add 20 houses", catalogue),
    actions: [],
  };

  expect(plan.scenery).toHaveLength(20);
  expect(validateRailwayAiPlan(plan, catalogue)).toEqual(plan);
  expect(() =>
    validateRailwayAiPlan({ ...plan, tracks: [...plan.tracks, "straight-short"] }, catalogue),
  ).toThrow("Railway AI returned an invalid plan.");
  expect(() =>
    validateRailwayAiPlan({ ...plan, scenery: [...plan.scenery, "house"] }, catalogue),
  ).toThrow("Railway AI returned an invalid plan.");
});
