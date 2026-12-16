import { schema as s } from "jazz-tools";

export const schema = s.defineSchema({
  layouts: s.table(
    {
      name: s.string(),
      owner_id: s.uuid(),
      join_code: s.string(),
      updated_at: s.int(),
      public: s.boolean().optional(),
      forked_from: s.uuid().optional(),
      services: s.string().optional(),
    },
    {},
  ),
  // A public projection keeps edit credentials, presence and prompts private.
  gallery: s.table(
    {
      layoutId: s.uuid(),
      name: s.string(),
      forked_from: s.uuid().optional(),
      published_at: s.int(),
      pieces: s.int(),
      scenery: s.int(),
      diagram: s.string(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  editions: s.table(
    {
      layoutId: s.uuid(),
      scene: s.string(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  layoutAccess: s.table(
    {
      layoutId: s.uuid(),
      user_id: s.uuid(),
      join_code: s.string(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  layoutMembers: s.table(
    {
      layoutId: s.uuid(),
      user_id: s.uuid(),
      join_code: s.string(),
      display_name: s.string().optional(),
      last_seen_at: s.int().optional(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  aiRequests: s.table(
    {
      layoutId: s.uuid(),
      join_code: s.string(),
      requested_by: s.uuid(),
      agent_id: s.uuid(),
      prompt: s.string(),
      response: s.string().optional(),
      status: s.string(),
      created_at: s.int(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  trackPieces: s.table(
    {
      layoutId: s.uuid(),
      join_code: s.string(),
      kind: s.string(),
      x: s.float(),
      y: s.float(),
      z: s.int(),
      rotation: s.int(),
      flipped: s.boolean().optional(),
      route: s.int().optional(),
      signal: s.boolean().optional(),
      station: s.string().optional(),
      owner_id: s.uuid(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  trains: s.table(
    {
      layoutId: s.uuid(),
      join_code: s.string(),
      track_piece_id: s.string(),
      path_index: s.int(),
      progress: s.int(),
      direction: s.int(),
      owner_id: s.uuid(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  terrainCells: s.table(
    {
      layoutId: s.uuid(),
      join_code: s.string(),
      grid_x: s.int(),
      grid_y: s.int(),
      material: s.string(),
      owner_id: s.uuid(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
  landscapeAssets: s.table(
    {
      layoutId: s.uuid(),
      join_code: s.string(),
      kind: s.string(),
      x: s.int(),
      y: s.int(),
      rotation: s.int(),
      owner_id: s.uuid(),
    },
    { layout: s.rel("layouts", "layoutId") },
  ),
});

const { definePermissions, session, allOf, anyOf, allowedTo, exists, gte } = schema;
const mine = { owner_id: session.user };
const self = { user_id: session.user };
export const permissions = definePermissions({
  layouts: {
    read: (row) => anyOf(mine, exists.layoutAccess({ layoutId: row.id, user_id: session.user })),
    insert: mine,
    update: mine,
    delete: mine,
  },
  gallery: {
    read: (r) => exists.layouts({ id: r.layoutId, public: true }),
    insert: (r) => exists.layouts({ id: r.layoutId, owner_id: session.user }),
    updateIf: (r) => exists.layouts({ id: r.layoutId, owner_id: session.user }),
    updateTo: (_, old) => ({ layoutId: old.layoutId }),
    delete: (r) => exists.layouts({ id: r.layoutId, owner_id: session.user }),
  },
  editions: {
    read: (r) => exists.layouts({ id: r.layoutId, public: true }),
    insert: (r) => exists.layouts({ id: r.layoutId, owner_id: session.user }),
    updateIf: (r) => exists.layouts({ id: r.layoutId, owner_id: session.user }),
    updateTo: (_, old) => ({ layoutId: old.layoutId }),
    delete: (r) => exists.layouts({ id: r.layoutId, owner_id: session.user }),
  },
  layoutAccess: {
    read: self,
    insert: (r) => allOf(self, r.layout.where({ join_code: r.join_code })),
    delete: self,
  },
  layoutMembers: {
    read: (r) => allowedTo.read(r.layout),
    insert: (r) => allOf(self, r.layout.where({ join_code: r.join_code })),
    updateIf: self,
    updateTo: (_, old) => ({ user_id: session.user, layoutId: old.layoutId }),
    delete: self,
  },
  aiRequests: {
    read: (r) => allowedTo.read(r.layout),
    insert: (r) =>
      allOf({ requested_by: session.user }, r.layout.where({ join_code: r.join_code })),
    updateIf: { agent_id: session.user },
    updateTo: (_, old) => ({
      agent_id: session.user,
      layoutId: old.layoutId,
      requested_by: old.requested_by,
      prompt: old.prompt,
      created_at: old.created_at,
    }),
    delete: { requested_by: session.user },
  },
  trackPieces: {
    read: (r) => allowedTo.read(r.layout),
    insert: (r) => allOf(mine, r.layout.where({ join_code: r.join_code }), { z: gte(0) }),
    updateIf: (r) => allowedTo.read(r.layout),
    updateTo: (r) => allOf(allowedTo.read(r.layout), { z: gte(0) }),
    delete: (r) => allowedTo.read(r.layout),
  },
  terrainCells: {
    read: (r) => allowedTo.read(r.layout),
    insert: (r) => allOf(mine, r.layout.where({ join_code: r.join_code })),
    update: (r) => allowedTo.read(r.layout),
    delete: (r) => allowedTo.read(r.layout),
  },
  landscapeAssets: {
    read: (r) => allowedTo.read(r.layout),
    insert: (r) => allOf(mine, r.layout.where({ join_code: r.join_code })),
    update: (r) => allowedTo.read(r.layout),
    delete: (r) => allowedTo.read(r.layout),
  },
  trains: {
    read: (r) => allowedTo.read(r.layout),
    insert: (r) => allOf(mine, r.layout.where({ join_code: r.join_code })),
    updateIf: mine,
    updateTo: (r, old) =>
      allOf(mine, { layoutId: old.layoutId }, r.layout.where({ join_code: r.join_code })),
    delete: mine,
  },
});
