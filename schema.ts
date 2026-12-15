import { schema as s } from "jazz-tools";

export const schema = s.defineSchema({
  layouts: s.table(
    {
      name: s.string(),
      owner_id: s.uuid(),
      join_code: s.string(),
      updated_at: s.int(),
    },
    {},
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
