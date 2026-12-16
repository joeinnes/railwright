import { useLayoutEffect, useRef } from "react";
import { useDb } from "jazz-tools/react";
import type { LandscapeAssetKind } from "./TrackCanvas.js";
import { type RailwayAiCatalogue, type RailwayAiPlan } from "./browser-ai.js";
import { applyRailwayEdit, inspectRailway, type RailwayEditCommand } from "./railway-ai-actions.js";
import { TRACK_CATALOGUE } from "./track-model.js";

import {
  editOperations, hasOnlyKeys, operationSchemas, publicServices, type OperationProps,
} from "./webmcp-operations.js";

const TRACK_KINDS = TRACK_CATALOGUE.map(({ kind }) => kind);
const ACTIVE_CONTEXT_ERROR = "WebMCP railway context is no longer active";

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
  ...operations
}: OperationProps & {
  layoutId?: string;
  joinCode?: string;
  actorId?: string;
  sceneryKinds: LandscapeAssetKind[];
  onError(error: unknown): void;
}) {
  const db = useDb();
  const operationsRef = useRef(operations);
  useLayoutEffect(() => {
    operationsRef.current = operations;
  });
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useLayoutEffect(() => {
    const activeDb = db;
    const modelContext = document.modelContext;
    if (!modelContext || !layoutId || !joinCode || !actorId) return;
    const catalogue: RailwayAiCatalogue = { trackKinds: TRACK_KINDS, sceneryKinds };
    const registration = new AbortController();
    const assertActive = (invocation?: AbortSignal): void => {
      if (registration.signal.aborted || invocation?.aborted) {
        throw new Error(ACTIVE_CONTEXT_ERROR);
      }
    };
    // Jazz errors can include private row values. Only return controlled errors to tools.
    const storageFailure = (signal: AbortSignal): never => {
      assertActive(signal);
      throw new Error("Could not complete the railway request. Inspect the layout and check your input.");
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
            type: "object",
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
            "Returns the active wooden railway scene with track stations, signals, selected routes, service timetables and the allowed track and scenery catalogues. Call this before editing so track action IDs are current.",
          inputSchema: { type: "object", additionalProperties: false, properties: {} },
          annotations: { readOnlyHint: true },
          async execute(input, { signal }) {
            if (!hasOnlyKeys(input, [])) throw new Error("Inspection accepts no arguments.");
            assertActive(signal);
            const inspection = await inspectRailway(activeDb, layoutId, sceneryKinds)
              .catch(() => storageFailure(signal));
            assertActive(signal);
            return {
              scene: inspection.scene,
              services: publicServices(operationsRef.current.services ?? []),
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
            "Edits the active wooden railway. Use kind=plan to add track/scenery or replace/remove current track IDs, kind=layeredLoop for a raised closed loop, kind=connectIsolatedStraightToLoop to join an isolated straight to a closed loop with a junction, or kind=tidyLayout to remove exact duplicate tracks and move scenery clear of rail. Use setOperations for track stations and signals, saveService to create or update a timetable (12 maximum), or removeService to delete one by ID.",
          inputSchema: {
            type: "object",
            oneOf: [
              ...operationSchemas,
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
          async execute(input, { signal }) {
            assertActive(signal);
            if (input.kind === "setOperations" || input.kind === "saveService" || input.kind === "removeService") {
              const result = await editOperations(input, operationsRef.current);
              assertActive(signal);
              return result;
            }
            const command = parseEditCommand(input);
            const result = await applyRailwayEdit({
              db: activeDb,
              layoutId,
              joinCode,
              actorId,
              sceneryKinds,
              catalogue,
              command,
              assertActive: () => assertActive(signal),
            }).catch(() => storageFailure(signal));
            assertActive(signal);
            return result;
          },
        },
        { signal: registration.signal },
      ),
    ]).catch((error) => onErrorRef.current(error));

    return () => registration.abort();
  }, [db, actorId, joinCode, layoutId, sceneryKinds]);

  return null;
}
