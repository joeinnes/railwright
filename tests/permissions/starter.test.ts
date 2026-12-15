import { createPolicyTestApp } from "jazz-tools/testing";
import { expect, it } from "vitest";
import permissions from "../../jazz.permissions.json";
import { app } from "../../railway.js";
import { buildStarterLoop } from "../../src/track-model.js";

it("keeps a village loop intact when a non-member knows a piece ID", async () => {
  const db = await createPolicyTestApp(app, permissions, expect);
  try {
    const identity = (name: string) => ({
      issuer: "https://railwright.test",
      user_id: name,
      account_id: crypto.randomUUID(),
      claims: {},
      authMode: "external" as const,
    });
    const owner = identity("owner");
    const builder = db.as(owner);
    const stranger = db.as(identity("stranger"));
    const join_code = crypto.randomUUID();
    const owner_id = owner.account_id;
    const layout = await db.seed((tx) =>
      tx.insert(app.layouts, { name: "Village", owner_id, join_code, updated_at: 1 }),
    );
    const tx = builder.beginTransaction();
    const track = buildStarterLoop().map(({ kind, x, y, z, rotation }) =>
      tx.insert(app.trackPieces, {
        layoutId: layout.id,
        owner_id,
        join_code,
        kind,
        x,
        y,
        z,
        rotation,
      }),
    );
    await tx.commit().wait({ tier: "global" });
    const query = app.trackPieces.where({ layoutId: layout.id });
    const before = await builder.all(query, { tier: "remote" });
    expect(before).toHaveLength(8);
    await stranger.expectDenied((client) =>
      client.update(app.trackPieces, track[0].id, { x: 999 }),
    );
    expect(await stranger.all(query, { tier: "remote" })).toEqual([]);
    const after = await builder.all(query, { tier: "remote" });
    expect(after).toHaveLength(8);
    expect(after).toEqual(expect.arrayContaining(before));
  } finally {
    await db.shutdown();
  }
});
