import { useEffect, useRef } from "react";
import { useDb } from "jazz-tools/react";
import type { LandscapeAssetKind } from "./TrackCanvas.js";
import { type RailwayAiCatalogue, type RailwayAiPlan } from "./browser-ai.js";
import { applyRailwayEdit, inspectRailway, type RailwayEditCommand } from "./railway-ai-actions.js";
import { TRACK_CATALOGUE } from "./track-model.js";

const TRACK_KINDS = TRACK_CATALOGUE.map(({ kind }) => kind);
const ACTIVE_CONTEXT_ERROR = "WebMCP railway context is no longer active";

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function parseEditCommand(input: Record<string, unknown>): RailwayEditCommand {
  if (input.kind === "plan") {
    if (!hasOnlyKeys(input, ["kind", "plan"]) || !input.plan || typeof input.plan !== "object") {
      throw new Error("A plan command requires exactly one plan.");
    }
    const plan = input.plan as Record<string, unknown>;
    if (!hasOnlyKeys(plan, ["message", "tracks", "scenery", "actions"])) {
      throw new Error("The railway plan contains unsupported fields.");
    }
    return { kind: "plan", plan: plan as RailwayAiPlan };
  }
  if (input.kind === "layeredLoop") {
    if (!hasOnlyKeys(input, ["kind", "piecesPerSide"])) {
      throw new Error("A layered-loop command only accepts piecesPerSide.");
    }
    return { kind: "layeredLoop", piecesPerSide: input.piecesPerSide as number };
  }
  if (input.kind === "connectIsolatedStraightToLoop") {
    if (!hasOnlyKeys(input, ["kind"])) {
      throw new Error("The junction command does not accept additional fields.");
    }
    return { kind: "connectIsolatedStraightToLoop" };
  }
  if (input.kind === "tidyLayout") {
    if (!hasOnlyKeys(input, ["kind"])) {
      throw new Error("The tidy command does not accept additional fields.");
    }
    return { kind: "tidyLayout" };
  }
  throw new Error("Unknown railway edit command.");
}

export function RailwayWebMcp({
  layoutId,
  joinCode,
  actorId,
  sceneryKinds,
  onError,
}: {
  layoutId?: string;
  joinCode?: string;
  actorId?: string;
  sceneryKinds: LandscapeAssetKind[];
  onError(error: unknown): void;
}) {
  const db = useDb();
  const dbRef = useRef(db);
  dbRef.current = db;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    const activeDb = dbRef.current;
    const modelContext = document.modelContext;
    if (!modelContext || !layoutId || !joinCode || !actorId) return;
    const catalogue: RailwayAiCatalogue = { trackKinds: TRACK_KINDS, sceneryKinds };
    const registration = new AbortController();
    const assertActive = (invocation?: AbortSignal): void => {
      if (registration.signal.aborted || invocation?.aborted) {
        throw new Error(ACTIVE_CONTEXT_ERROR);
      }
    };
    const trackKindSchema = { type: "string", enum: catalogue.trackKinds };
    const sceneryKindSchema = { type: "string", enum: catalogue.sceneryKinds };
    const planSchema = {
      type: "object",
      additionalProperties: false,
      properties: {
        message: { type: "string", minLength: 1, maxLength: 500 },
        tracks: { type: "array", maxItems: 100, items: trackKindSchema },
        scenery: { type: "array", maxItems: 20, items: sceneryKindSchema },
        actions: {
          type: "array",
          maxItems: 100,
          items: {
            oneOf: [
              {
                type: "object",
                additionalProperties: false,
                properties: {
                  type: { const: "replaceTrack" },
                  id: { type: "string" },
                  kind: trackKindSchema,
                },
                required: ["type", "id", "kind"],
              },
              {
                type: "object",
                additionalProperties: false,
                properties: {
                  type: { const: "removeTrack" },
                  id: { type: "string" },
                },
                required: ["type", "id"],
              },
            ],
          },
        },
      },
      required: ["message", "tracks", "scenery", "actions"],
    };

    Promise.all([
      modelContext.registerTool(
        {
          name: "inspect_railway",
          title: "Inspect active railway",
          description:
            "Returns the active wooden railway scene and the allowed track and scenery catalogues. Call this before editing so track action IDs are current.",
          inputSchema: { type: "object", additionalProperties: false, properties: {} },
          annotations: { readOnlyHint: true },
          async execute(_input, { signal }) {
            assertActive(signal);
            const inspection = await inspectRailway(activeDb, layoutId, sceneryKinds);
            assertActive(signal);
            return {
              scene: inspection.scene,
              trackKinds: catalogue.trackKinds,
              sceneryKinds: catalogue.sceneryKinds,
            };
          },
        },
        { signal: registration.signal },
      ),
      modelContext.registerTool(
        {
          name: "edit_railway",
          title: "Edit active railway",
          description:
            "Atomically edits the active wooden railway. Use kind=plan to add track/scenery or replace/remove current track IDs, kind=layeredLoop for a raised closed loop, kind=connectIsolatedStraightToLoop to join an isolated straight to a closed loop with a junction, or kind=tidyLayout to remove exact duplicate tracks and move scenery clear of rail.",
          inputSchema: {
            oneOf: [
              {
                type: "object",
                additionalProperties: false,
                properties: { kind: { const: "plan" }, plan: planSchema },
                required: ["kind", "plan"],
              },
              {
                type: "object",
                additionalProperties: false,
                properties: {
                  kind: { const: "layeredLoop" },
                  piecesPerSide: { type: "integer", minimum: 4, maximum: 46 },
                },
                required: ["kind", "piecesPerSide"],
              },
              {
                type: "object",
                additionalProperties: false,
                properties: { kind: { const: "connectIsolatedStraightToLoop" } },
                required: ["kind"],
              },
              {
                type: "object",
                additionalProperties: false,
                properties: { kind: { const: "tidyLayout" } },
                required: ["kind"],
              },
            ],
          },
          annotations: { readOnlyHint: false },
          execute(input, { signal }) {
            assertActive(signal);
            const command = parseEditCommand(input);
            return applyRailwayEdit({
              db: activeDb,
              layoutId,
              joinCode,
              actorId,
              sceneryKinds,
              catalogue,
              command,
              assertActive: () => assertActive(signal),
            });
          },
        },
        { signal: registration.signal },
      ),
    ]).catch((error) => onErrorRef.current(error));

    return () => registration.abort();
  }, [actorId, joinCode, layoutId, sceneryKinds]);

  return null;
}
