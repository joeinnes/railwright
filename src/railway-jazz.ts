import { useVisibleTrackRows } from "./pending-track-removals.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { type JazzClientConfig, type JazzUser } from "jazz-tools";
import { useAll, useDb, useJazzSession } from "jazz-tools/react";
import {
  app,
  type LandscapeAssetRow,
  type LayoutMemberRow,
  type TerrainCellRow,
  type TrackPieceRow,
  type TrainRow,
} from "../railway.js";
import {
  TRACK_CATALOGUE,
  type TrackKind,
  type TrackPlacement,
  type TrainPlacement,
  type TrainStyle,
} from "./track-model.js";

const PRESENCE_INTERVAL_MS = 15_000;
const PRESENCE_TIMEOUT_SECONDS = 45;
const MIRRORED_BIT = 2;
const POLARITY_SWAPPED_BIT = 4;
const ROUTE_HIGH_SHIFT = 3;
const presenceTimestamp = (): number => Math.floor(Date.now() / 1000);
let lastTimestamp = 0;
const nowTimestamp = (): number => {
  lastTimestamp = Math.max(Math.floor(Date.now() / 1000), lastTimestamp + 1);
  return lastTimestamp;
};

type LocalWrite = { wait(options: { tier: "local" }): Promise<unknown> };
type SaveWrite = (write: LocalWrite) => void;

export type LocalFirstDbConfig = JazzClientConfig;
export type LocalFirstDbConfigOverrides = Partial<JazzClientConfig>;

export function railwayDbConfig(overrides: LocalFirstDbConfigOverrides = {}): LocalFirstDbConfig {
  return {
    client: () => import("jazz-tools/local-first"),
    localFirst: "now",
    env: "wooden-train-track-v2",
    serverUrl: "/jazz",
    ...overrides,
    initial: "device",
  };
}

export const railwayUserId = (session: JazzUser | null | undefined): string | undefined =>
  session?.accountId ?? undefined;

export const encodePieceOptions = (placement: TrackPlacement): number =>
  ((placement.route ?? 0) & 1) |
  (((placement.route ?? 0) >> 1) << ROUTE_HIGH_SHIFT) |
  (placement.mirrored ? MIRRORED_BIT : 0) |
  (placement.polaritySwapped ? POLARITY_SWAPPED_BIT : 0);

export function trackPlacementFromRow(row: TrackPieceRow): TrackPlacement | undefined {
  if (!TRACK_CATALOGUE.some(({ kind }) => kind === row.kind)) return;
  return {
    id: row.id,
    kind: row.kind as TrackKind,
    x: row.x,
    y: row.y,
    z: row.z,
    rotation: row.rotation,
    signal: row.signal ?? false,
    station: row.station || undefined,
    flipped: row.flipped ?? false,
    mirrored: Boolean((row.route ?? 0) & MIRRORED_BIT),
    polaritySwapped: Boolean((row.route ?? 0) & POLARITY_SWAPPED_BIT),
    route: ((row.route ?? 0) & 1) | (((row.route ?? 0) >> ROUTE_HIGH_SHIFT) << 1),
  };
}

export function useLocalJazzWrites(): {
  save: SaveWrite;
  reportError(error?: unknown): void;
  error: unknown;
} {
  const [error, setError] = useState<unknown>();
  const reportError = useCallback((error?: unknown): void => {
    setError(error === null ? undefined : (error ?? new Error("Railway Jazz operation failed")));
  }, []);
  const save = useCallback(
    (write: LocalWrite): void => {
      write.wait({ tier: "local" }).catch(reportError);
    },
    [reportError],
  );
  return { save, reportError, error };
}

export function useRailwaySceneRows(
  layoutId: string | undefined,
  reportError: (error?: unknown) => void,
): {
  ready: boolean;
  pieces: TrackPieceRow[];
  trains: TrainRow[];
  terrain: TerrainCellRow[];
  assets: LandscapeAssetRow[];
} {
  const fullLocal = { tier: "local-first" as const };
  const pieces = useAll(layoutId ? app.trackPieces.where({ layoutId }) : undefined, fullLocal);
  const trains = useAll(layoutId ? app.trains.where({ layoutId }) : undefined, fullLocal);
  const terrain = useAll(layoutId ? app.terrainCells.where({ layoutId }) : undefined, fullLocal);
  const assets = useAll(layoutId ? app.landscapeAssets.where({ layoutId }) : undefined, fullLocal);

  useEffect(() => {
    const error = pieces.error ?? trains.error ?? terrain.error ?? assets.error;
    if (error) reportError(error);
  }, [assets.error, pieces.error, reportError, terrain.error, trains.error]);

  return {
    ready: Boolean(layoutId && pieces.data && assets.data && terrain.data && trains.data),
    pieces: useVisibleTrackRows(pieces.db, pieces.data) ?? [],
    trains: trains.data ?? [],
    terrain: terrain.data ?? [],
    assets: assets.data ?? [],
  };
}

type Invite = { layoutId: string; code: string };

function readInvite(): Invite | undefined {
  const match = window.location.hash.match(/^#join=([^:]+):(.+)$/);
  return match
    ? { layoutId: decodeURIComponent(match[1]), code: decodeURIComponent(match[2]) }
    : undefined;
}

export const memberName = (member: LayoutMemberRow): string =>
  member.display_name?.trim() || "Builder";

export function useRailwayLayouts(
  save: SaveWrite,
  reportError: (error?: unknown) => void,
  suspendPresence = false,
) {
  const db = useDb();
  const session = useJazzSession().user;
  const ownerId = railwayUserId(session);
  const displaySubject =
    typeof session?.claims?.sub === "string" ? session.claims.sub : session?.identity.subject;
  const [activeLayoutId, setActiveLayoutId] = useState<string>();
  const [presenceNow, setPresenceNow] = useState(presenceTimestamp);
  const [invite, setInvite] = useState(readInvite);
  const [inviteMembershipAccepted, setInviteMembershipAccepted] = useState(false);
  const [layoutsBootstrapped, setLayoutsBootstrapped] = useState(false);
  const joiningInvite = useRef(false);
  const membershipsBeingCreated = useRef(new Set<string>());
  const pendingLayoutId = useRef<string | undefined>(undefined);

  const ownedInviteQuery = useAll(
    invite && ownerId
      ? app.layouts.where({ id: invite.layoutId, owner_id: ownerId, join_code: invite.code })
      : undefined,
    { tier: "local-first" },
  );
  const inviteIsOwnedLocally = (ownedInviteQuery.data?.length ?? 0) > 0;
  const joiningRemoteInvite = Boolean(invite && !inviteIsOwnedLocally);
  const inviteAccessQuery = useAll(
    invite && ownerId && inviteMembershipAccepted && joiningRemoteInvite
      ? app.layoutAccess.where({ layoutId: invite.layoutId, user_id: ownerId })
      : undefined,
    { tier: "remote" },
  );
  const inviteMembershipReady = inviteIsOwnedLocally || (inviteAccessQuery.data?.length ?? 0) > 0;
  const layoutsQuery = useAll(
    ownerId && (!invite || inviteMembershipReady) ? app.layouts : undefined,
    { tier: joiningRemoteInvite ? "remote" : "local-first" },
  );
  const membersQuery = useAll(
    activeLayoutId ? app.layoutMembers.where({ layoutId: activeLayoutId }) : undefined,
    { tier: "local-first" },
  );
  const layouts = layoutsQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const activeLayout = layouts.find(({ id }) => id === activeLayoutId);
  const currentMember = members.find(({ user_id }) => user_id === ownerId);
  const presentMembers = Array.from(
    new Map(
      members
        .filter(({ last_seen_at }) => (last_seen_at ?? 0) >= presenceNow - PRESENCE_TIMEOUT_SECONDS)
        .map((member) => [member.user_id, member]),
    ).values(),
  );

  useEffect(() => {
    const followJoinLink = (): void => {
      setInviteMembershipAccepted(false);
      setInvite(readInvite());
    };
    window.addEventListener("hashchange", followJoinLink);
    return () => window.removeEventListener("hashchange", followJoinLink);
  }, []);

  useEffect(() => {
    if (layoutsQuery.error) reportError(layoutsQuery.error);
    if (membersQuery.error) reportError(membersQuery.error);
  }, [layoutsQuery.error, membersQuery.error, reportError]);

  useEffect(() => {
    if (
      !invite ||
      !ownerId ||
      ownedInviteQuery.data === undefined ||
      inviteIsOwnedLocally ||
      joiningInvite.current
    )
      return;
    joiningInvite.current = true;
    const access = db.insert(app.layoutAccess, {
      layoutId: invite.layoutId,
      user_id: ownerId,
      join_code: invite.code,
    });
    access.wait({ tier: "global" }).then(
      () => setInviteMembershipAccepted(true),
      (error) => {
        joiningInvite.current = false;
        reportError(error);
      },
    );
  }, [db, invite, inviteIsOwnedLocally, ownedInviteQuery.data, ownerId, reportError]);

  useEffect(() => {
    if (!invite || !inviteMembershipReady) return;
    if (!layouts.some(({ id }) => id === invite.layoutId)) return;
    pendingLayoutId.current = invite.layoutId;
    setActiveLayoutId(invite.layoutId);
    setInvite(undefined);
    setInviteMembershipAccepted(false);
    joiningInvite.current = false;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [invite, inviteMembershipReady, layouts]);

  useEffect(() => {
    if (!activeLayout?.join_code || !ownerId || membersQuery.data === undefined) return;
    if (currentMember) {
      membershipsBeingCreated.current.delete(activeLayout.id);
      return;
    }
    const createMembership = (): void => {
      if (membershipsBeingCreated.current.has(activeLayout.id)) return;
      membershipsBeingCreated.current.add(activeLayout.id);
      if (pendingLayoutId.current === activeLayout.id) pendingLayoutId.current = undefined;
      save(
        db.insert(app.layoutMembers, {
          layoutId: activeLayout.id,
          user_id: ownerId,
          join_code: activeLayout.join_code,
          display_name: `Builder ${(displaySubject ?? "local").slice(0, 4)}`,
          last_seen_at: presenceTimestamp(),
        }),
      );
    };
    if (pendingLayoutId.current === activeLayout.id) {
      createMembership();
      return;
    }
    const timeout = window.setTimeout(createMembership, 100);
    return () => window.clearTimeout(timeout);
  }, [
    activeLayout?.id,
    activeLayout?.join_code,
    currentMember?.id,
    db,
    membersQuery.data,
    ownerId,
    save,
    displaySubject,
  ]);

  useEffect(() => {
    if (!currentMember || suspendPresence) return;
    const announcePresence = (): void => {
      const now = presenceTimestamp();
      setPresenceNow(now);
      db.update(app.layoutMembers, currentMember.id, { last_seen_at: now })
        .wait({ tier: "local" })
        .catch(reportError);
    };
    announcePresence();
    const interval = window.setInterval(announcePresence, PRESENCE_INTERVAL_MS);
    window.addEventListener("focus", announcePresence);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", announcePresence);
    };
  }, [currentMember?.id, db, reportError, suspendPresence]);

  useEffect(() => {
    const subscribedLayouts = layoutsQuery.data;
    if (!ownerId || invite || layoutsBootstrapped || subscribedLayouts === undefined) return;
    if (subscribedLayouts.length) {
      setLayoutsBootstrapped(true);
      setActiveLayoutId((current) => current ?? subscribedLayouts[0].id);
      return;
    }
    const timeout = window.setTimeout(() => {
      setLayoutsBootstrapped(true);
      const created = db.insert(app.layouts, {
        name: "First railway",
        owner_id: ownerId,
        join_code: crypto.randomUUID(),
        updated_at: nowTimestamp(),
      });
      pendingLayoutId.current = created.value.id;
      setActiveLayoutId(created.value.id);
      save(created);
    }, 100);
    return () => window.clearTimeout(timeout);
  }, [db, invite, layoutsBootstrapped, layoutsQuery.data, ownerId, save]);

  const createLayout = (name: string): void => {
    if (!ownerId) return;
    const created = db.insert(app.layouts, {
      name,
      owner_id: ownerId,
      join_code: crypto.randomUUID(),
      updated_at: nowTimestamp(),
    });
    pendingLayoutId.current = created.value.id;
    setActiveLayoutId(created.value.id);
    save(created);
  };

  const renameLayout = (layoutId: string, name: string): void => {
    const layout = layouts.find(({ id }) => id === layoutId);
    if (!layout || layout.name === name || layout.owner_id !== ownerId) return;
    save(db.update(app.layouts, layoutId, { name, updated_at: nowTimestamp() }));
  };

  const removeLayout = async (layoutId: string): Promise<void> => {
    const layout = layouts.find(({ id }) => id === layoutId);
    if (!layout || layout.owner_id !== ownerId || layouts.length === 1) return;
    try {
      await db.delete(app.layouts, layoutId).wait({ tier: "global" });
      if (activeLayoutId === layoutId) {
        setActiveLayoutId(layouts.find(({ id }) => id !== layoutId)?.id);
      }
    } catch (error) {
      reportError(error);
    }
  };

  const updateProfile = (displayName: string): void => {
    if (!currentMember || displayName === currentMember.display_name) return;
    save(
      db.update(app.layoutMembers, currentMember.id, {
        display_name: displayName,
        last_seen_at: presenceTimestamp(),
      }),
    );
  };

  return {
    ownerId,
    layouts,
    activeLayoutId,
    activeLayout,
    setActiveLayoutId,
    members,
    currentMember,
    presentMembers,
    createLayout,
    renameLayout,
    removeLayout,
    updateProfile,
  };
}

const TRAIN_STYLE_CODE: Record<TrainStyle, number> = {
  classic: 1,
  freight: 2,
  city: 3,
  passenger: 4,
  bullet: 5,
  tram: 6,
};
const TRAIN_STYLE_BY_CODE: Record<number, TrainStyle> = {
  1: "classic",
  2: "freight",
  3: "city",
  4: "passenger",
  5: "bullet",
  6: "tram",
};
const TRAIN_MOTION_REVERSE_FLAG = 100;
const TRAIN_DERAILED_FLAG = 1000;

export function encodeTrainDirection(
  direction: 1 | -1,
  style: TrainStyle,
  speed = 0,
  runningDirection: 1 | -1 = 1,
  derailed = false,
): number {
  return (
    direction *
    (TRAIN_STYLE_CODE[style] +
      Math.max(0, Math.min(5, speed)) * 10 +
      (runningDirection === -1 ? TRAIN_MOTION_REVERSE_FLAG : 0) +
      (derailed ? TRAIN_DERAILED_FLAG : 0))
  );
}

export function trainPlacementFromRow(row: TrainRow): TrainPlacement {
  const value = Math.abs(row.direction);
  return {
    id: row.id,
    pieceId: row.track_piece_id,
    pathIndex: row.path_index,
    progress: row.progress / 1000,
    direction: row.direction < 0 ? -1 : 1,
    speed: Math.floor((value % 100) / 10),
    runningDirection: Math.floor(value / TRAIN_MOTION_REVERSE_FLAG) % 10 === 1 ? -1 : 1,
    derailed: Math.floor(value / TRAIN_DERAILED_FLAG) % 10 === 1,
    style: TRAIN_STYLE_BY_CODE[value % 10] ?? "classic",
    ownerId: row.owner_id,
  };
}
