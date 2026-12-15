import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { JazzProvider, useAll, useDb, useJazzSession } from "jazz-tools/react";
import { app } from "../railway.js";
import type { LandscapeAssetKind } from "./TrackCanvas.js";
import {
  requestedJunctionConnection,
  requestedLayeredLoopPiecesPerSide,
  requestedSceneryKinds,
  respondToRailwayPrompt,
  validateRailwayAiPlan,
  type RailwayAiCatalogue,
  type RailwayAiScene,
} from "./browser-ai.js";
import {
  type LocalFirstDbConfig,
  type LocalFirstDbConfigOverrides,
  railwayDbConfig,
  railwayUserId,
  useLocalJazzWrites,
} from "./railway-jazz.js";
import { applyRailwayEdit, inspectRailway, type RailwayEditCommand } from "./railway-ai-actions.js";
import { TRACK_CATALOGUE } from "./track-model.js";

const TRACK_KINDS = TRACK_CATALOGUE.map(({ kind }) => kind);

type RailwayAiCollaboratorProps = {
  layoutId?: string;
  joinCode?: string;
  contributorName: string;
  sceneryKinds: LandscapeAssetKind[];
  config?: LocalFirstDbConfigOverrides;
  onPresenceChange?(agentId?: string): void;
};

const agentDisplayName = (contributorName: string): string =>
  `${contributorName.trim() || "Your"}’s Railway AI`;

function ThinkingIndicator({ working }: { working: boolean }) {
  return (
    <p className="ai-thinking" role="status" aria-label="Railway AI is thinking">
      {working ? "Preparing the local model" : "Thinking"}
      <span aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </p>
  );
}

function RailwayAiSession({
  layoutId,
  joinCode,
  displayName,
  sceneryKinds,
  onReady,
  onError,
}: {
  layoutId: string;
  joinCode: string;
  displayName: string;
  sceneryKinds: LandscapeAssetKind[];
  onReady(agentId: string): void;
  onError(error: unknown): void;
}) {
  const db = useDb();
  const agentId = railwayUserId(useJazzSession().user);
  const [accessReady, setAccessReady] = useState(false);
  const [joined, setJoined] = useState(false);
  const [memberId, setMemberId] = useState<string>();
  const displayNameRef = useRef(displayName);
  displayNameRef.current = displayName;
  const processing = useRef(new Set<string>());
  const catalogue = useMemo<RailwayAiCatalogue>(
    () => ({ trackKinds: TRACK_KINDS, sceneryKinds }),
    [sceneryKinds],
  );
  const fullLocal = { tier: "local-first" as const };
  const requests = useAll(
    joined && agentId ? app.aiRequests.where({ layoutId, agent_id: agentId }) : undefined,
    { tier: "remote" },
  );
  const accessRows = useAll(
    agentId ? app.layoutAccess.where({ layoutId, user_id: agentId }) : undefined,
    fullLocal,
  );
  const memberRows = useAll(
    agentId && accessReady ? app.layoutMembers.where({ layoutId, user_id: agentId }) : undefined,
    fullLocal,
  );

  useEffect(() => {
    if (!agentId || accessReady || accessRows.data === undefined) return;
    const currentAgentId = agentId;
    if (accessRows.data.length) {
      setAccessReady(true);
      return;
    }
    const timeout = window.setTimeout(() => {
      db.insert(app.layoutAccess, { layoutId, user_id: currentAgentId, join_code: joinCode })
        .wait({ tier: "global" })
        .then(() => setAccessReady(true), onError);
    }, 100);
    return () => window.clearTimeout(timeout);
  }, [accessReady, accessRows.data, agentId, db, joinCode, layoutId, onError]);

  useEffect(() => {
    if (!agentId || !accessReady || memberId || memberRows.data === undefined) return;
    const currentAgentId = agentId;
    const member = memberRows.data[0];
    if (member) {
      setMemberId(member.id);
      setJoined(true);
      onReady(currentAgentId);
      return;
    }
    const timeout = window.setTimeout(() => {
      const membership = db.insert(app.layoutMembers, {
        layoutId,
        user_id: currentAgentId,
        join_code: joinCode,
        display_name: displayNameRef.current,
        last_seen_at: Math.floor(Date.now() / 1000),
      });
      membership.wait({ tier: "global" }).then(() => {
        setMemberId(membership.value.id);
        setJoined(true);
        onReady(currentAgentId);
      }, onError);
    }, 100);
    return () => window.clearTimeout(timeout);
  }, [accessReady, agentId, db, joinCode, layoutId, memberId, memberRows.data, onError, onReady]);

  useEffect(() => {
    if (!agentId || !memberId) return;
    const updatePresence = (): void => {
      db.upsert(app.layoutMembers, memberId, {
        layoutId,
        user_id: agentId,
        join_code: joinCode,
        display_name: displayName,
        last_seen_at: Math.floor(Date.now() / 1000),
      })
        .wait({ tier: "global" })
        .catch(onError);
    };
    updatePresence();
    const interval = window.setInterval(updatePresence, 15_000);
    return () => window.clearInterval(interval);
  }, [agentId, db, displayName, joinCode, layoutId, memberId, onError]);

  useEffect(() => {
    if (!agentId) return;
    for (const request of requests.data ?? []) {
      if (request.status !== "queued" || processing.current.has(request.id)) continue;
      processing.current.add(request.id);
      db.update(app.aiRequests, request.id, { status: "working" })
        .wait({ tier: "local" })
        .then(async () => {
          const loopSideLength = requestedLayeredLoopPiecesPerSide(request.prompt);
          const junctionConnection = requestedJunctionConnection(request.prompt);
          let command: RailwayEditCommand;
          if (loopSideLength) {
            command = { kind: "layeredLoop", piecesPerSide: loopSideLength };
          } else if (junctionConnection) {
            command = { kind: "connectIsolatedStraightToLoop" };
          } else {
            const scene: RailwayAiScene = (await inspectRailway(db, layoutId, sceneryKinds)).scene;
            const value = await respondToRailwayPrompt(request.prompt, catalogue, scene);
            command = {
              kind: "plan",
              plan: validateRailwayAiPlan(
                value,
                catalogue,
                requestedSceneryKinds(request.prompt, catalogue),
                [],
                scene,
              ),
            };
          }
          return applyRailwayEdit({
            db,
            layoutId,
            joinCode,
            actorId: agentId,
            sceneryKinds,
            catalogue,
            command,
          });
        })
        .then(({ message }) =>
          db
            .update(app.aiRequests, request.id, {
              status: "completed",
              response: message,
            })
            .wait({ tier: "global" }),
        )
        .catch((error) =>
          db
            .update(app.aiRequests, request.id, {
              status: "failed",
              response: error instanceof Error ? error.message : String(error),
            })
            .wait({ tier: "global" })
            .catch(onError),
        )
        .finally(() => processing.current.delete(request.id));
    }
  }, [agentId, catalogue, db, joinCode, layoutId, onError, requests.data, sceneryKinds]);

  useEffect(() => {
    if (requests.error) onError(requests.error);
  }, [onError, requests.error]);

  return null;
}

export function RailwayAiCollaborator({
  layoutId,
  joinCode,
  contributorName,
  sceneryKinds,
  config = {},
  onPresenceChange,
}: RailwayAiCollaboratorProps) {
  const db = useDb();
  const contributorId = railwayUserId(useJazzSession().user);
  const { reportError, error } = useLocalJazzWrites();
  const [agentId, setAgentId] = useState<string>();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  useEffect(() => {
    setAgentId(undefined);
  }, [layoutId]);
  const configuredDbName =
    config.driver?.type === "persistent" && config.driver.dbName?.trim()
      ? config.driver.dbName
      : undefined;
  const localNamespace = configuredDbName ?? config.scope ?? "local";
  const authKey = `railwright-ai:${localNamespace}:${contributorId ?? "loading"}`;
  const displayName = agentDisplayName(contributorName);
  useEffect(() => {
    onPresenceChange?.(agentId);
    return () => onPresenceChange?.(undefined);
  }, [agentId, onPresenceChange]);
  const agentConfig = useMemo<LocalFirstDbConfig | undefined>(() => {
    if (!open && !agentId) return undefined;
    return railwayDbConfig({
      ...config,
      scope: authKey,
      driver:
        config.driver?.type === "memory"
          ? config.driver
          : {
              type: "persistent",
              dbName: `${localNamespace}-ai-${contributorId}`,
            },
    });
  }, [agentId, authKey, config, contributorId, localNamespace, open]);
  const requestQuery = useAll(
    layoutId && contributorId && agentId
      ? app.aiRequests.where({
          layoutId,
          requested_by: contributorId,
          agent_id: agentId,
        })
      : undefined,
  );
  const requests = [...(requestQuery.data ?? [])].sort(
    (left, right) => left.created_at - right.created_at,
  );

  const sendPrompt = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const message = prompt.trim();
    if (!layoutId || !joinCode || !contributorId || !agentId || !message) return;
    db.insert(app.aiRequests, {
      layoutId,
      join_code: joinCode,
      requested_by: contributorId,
      agent_id: agentId,
      prompt: message,
      status: "queued",
      created_at: Math.floor(Date.now() / 1000),
    })
      .wait({ tier: "global" })
      .catch(reportError);
    setPrompt("");
  };

  if (!layoutId || !joinCode || !contributorId) return null;

  return (
    <>
      <button
        type="button"
        className="ai-chat-launcher"
        aria-label="Open Railway AI"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        AI
      </button>
      {open && (
        <section className="ai-chat" aria-label="Railway AI conversation">
          <header>
            <div>
              <strong>{displayName}</strong>
              <small>{agentId ? "Local collaborator" : "Starting…"}</small>
            </div>
            <button type="button" aria-label="Close Railway AI" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>
          <div className="ai-chat-messages" role="log" aria-live="polite">
            {document.modelContext && (
              <p className="ai-chat-webmcp-note">
                You can use this chat for an experience that runs fully in your browser, or use
                WebMCP with your agent for improved results.
              </p>
            )}
            {!requests.length && <p>Ask me to help design this railway.</p>}
            {requests.map((request) => (
              <article key={request.id}>
                <div className="human-message">
                  <b>You</b>
                  <p>{request.prompt}</p>
                </div>
                <div className="agent-message">
                  <b>{displayName}</b>
                  {request.response ? (
                    <p>{request.response}</p>
                  ) : (
                    <ThinkingIndicator working={request.status === "working"} />
                  )}
                </div>
              </article>
            ))}
            {Boolean(error) && <p className="ai-chat-error">Railway AI lost its connection.</p>}
          </div>
          <form onSubmit={sendPrompt}>
            <textarea
              aria-label="Message your Railway AI"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || !event.shiftKey || event.nativeEvent.isComposing)
                  return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              placeholder="Build an industrial area…"
              rows={2}
            />
            <button type="submit" disabled={!agentId || !prompt.trim()}>
              Send
            </button>
          </form>
        </section>
      )}
      {agentConfig && (
        <JazzProvider config={agentConfig} loading={null}>
          <RailwayAiSession
            key={layoutId}
            layoutId={layoutId}
            joinCode={joinCode}
            displayName={displayName}
            sceneryKinds={sceneryKinds}
            onReady={setAgentId}
            onError={reportError}
          />
        </JazzProvider>
      )}
    </>
  );
}
