# Railwright

<img align="right" width="235" alt="The Railwright wooden set and track picker on mobile" src="docs/mobile.jpg" />

A local-first wooden railway planner built with Jazz and React.

It supports shared layouts, snapping and reversible slopes, selectable switch routes, independent user-owned trains, a ride-along camera, an unbounded planning grid, painted terrain and placeable scenery.

Use Node 24 and npm. The app uses the published Jazz SDK. No Jazz checkout is required.

```sh
npm install
npm run dev
```

Choose **Build village loop** on an empty board or add individual pieces from the parts box. Place a train, choose its style and select **Ride along**. The set selector changes the local appearance of the same railway. The models and thumbnails are built in Three.js from the designs in [workshop.ts](src/workshop.ts).

## Driver mode

In a planner layout, place a train and choose **Ride along → Driver mode**. If the train is moving, use **Stop for cab** first. The village loop is a good first run. Set power to 3, listen for joints and try braking to a stop. The loop's boards read 4. At 5 you have time to brake before the train exceeds the limit.

- The dial shows actual speed. Its numbered marks match the boards. Short curves allow 2, large and climbing curves allow 4. The cab looks up to 720 mm along the selected route for a tighter limit or open end. Brake warnings are advisory.
- Move the throttle to zero to coast. Applying the brake cuts power. Emergency applies full braking. Stop and close the throttle before reversing. Grades affect speed and freight accelerates more slowly than a tram.
- Lamp switches on a headlight. Whistle, rail joints and engine sounds use local Web Audio. Mute silences them. Exit cab parks the train and returns to the original ride controls.
- Cab controls stay local. Other players see movement interpolated along the rails between saved positions, up to half a second behind the latest update. Large jumps and disconnected moves snap to the received position. Gallery visitors can drive published services directly. Their trains stay local.

## Signals and stations

Select a track piece in plan view. **+ Signal** toggles a two-way signal. **+ Station** lets you name a platform. Both follow the midpoint of the selected route through the piece. Use the same controls to remove or rename them. Check for nearby scenery and intersecting track when placing platforms. Published gallery editions and forks include station names and signals.

Try three connected long straights. Put a station on the first, a signal on the second and a friend's train on the third. Place your train at the station, then choose **Ride along → Driver mode**.

- Stop within 18 mm of a station for three simulation seconds to board six passengers. Within 3 mm, eight board. The departure whistle waits for a red hold to clear. Passenger totals last for the cab session.
- Red means another engine or coach centre occupies the next block. Amber means the following block is occupied. Green means both are clear. Driver Mode brakes automatically for red and holds up to 8 mm short. Reapply power after the signal clears. Free Play remains manual.
- Signals use the selected route and locally visible train positions. Network delays, simultaneous departures and crossing paths can still cause collisions. There is no central reservation system.

## Scheduled services

Name at least two stations, set the switches and choose **Services → New service** on a layout you own. Pick a direction and enter cumulative arrival times in seconds. The first stop starts at zero. Allow three seconds for boarding at each station. Each layout holds up to 12 services with 2–20 stops each. Repair disconnected routes before publishing.

Start a service to move your train to the first platform. Wait for boarding, then drive to the next stop. Stop within 18 mm of the marker and wait for the passenger count to rise. The ticket averages points across stops for timing (50), precision (30) and smooth braking (20). Arrival time is measured when boarding begins. Missing a platform or leaving the route ends the run. Personal bests stay in this browser and are specific to the timetable and layout.

Choose clear skies, rain or mist in the cab. Mute silences the ambience too. Classic engines emit steam in plan view. Publishing includes the timetable, and forks get independent copies.

## WebMCP

In a browser with WebMCP support, an external assistant can call `inspect_railway` to read the active scene, track IDs, stations, signals and services. Railwright runs without an embedded model or chat panel. Prior chat records are preserved.

Use `edit_railway` with `kind: "plan"` to build track. Use the current track IDs in commands like these, one call per object.

```jsonl
{"kind":"setOperations","id":"track-a","station":"Oak Street"}
{"kind":"setOperations","id":"track-b","station":"Park","signal":true}
{"kind":"saveService","service":{"name":"Morning Express","direction":1,"stops":[{"pieceId":"track-a","seconds":0},{"pieceId":"track-b","seconds":8}]}}
```

Only the owner can save or remove services. Include the service ID to update a timetable or use `removeService` with its ID to delete it.

## Playing and editing

After placing a train, use **Start**, **Stop** and **Speed** in plan view. **Ride along** shares the same speed setting. On phones the parts drawer closes when you first ride. Use **Show parts** or **Hide parts** to change it independently in each view. Find the lighthouse under **Landscape → Other**.

Throttle 3 keeps the original long-straight speed of 57.6 mm/s (8% of 216 mm in 0.3 seconds). Levels 1–5 travel at 14.4, 28.8, 57.6, 115.2 and 230.4 mm/s along the 3D track path in either direction. Remaining distance carries across joints. Saved progress stays a fraction of the current path, stored in thousandths.

If a train’s track or selected path disappears, the train is hidden and the ride ends. Restore the track to see it again, or select a piece and choose **Re-place train** to move the same train there.

Use **Undo** (Ctrl/⌘ Z) and **Redo** (Ctrl/⌘ Shift Z) for manual track, scenery and terrain edits. The village loop counts as one edit and each painted cell counts separately. The history holds up to 100 edits and resets when you switch layouts or reload. Train motion and AI edits are outside this history.

Undo and redo require a connection. Railwright checks the affected records and asks the server to validate the transaction. A conflict leaves the history entry in place. If the server does not respond within eight seconds before submission, the request stops without writing.

Ordinary manual edits work offline. While undo or redo is waiting for confirmation, manual edits are paused. Any new clicks during that wait are refused and won’t run later. If the connection drops after submission, reconnect and wait for the outcome before editing again.

## AT Protocol sign-in and sharing

Open **Gallery**, enter your full handle and choose **Sign in with AT Protocol**. Bluesky’s public API resolves the handle. Your provider handles authorization. Railwright requests permission to create and delete only [Railwright layout records](./lexicons/hu.innes.railwright.layout.json). The OAuth client manages the session in browser storage. Sign out on shared devices.

Choose **Share publicly on AT Protocol** on a layout you own, then copy the playable link. Each share creates a new snapshot in your personal data server. Links use the account DID and record key so a handle change does not break them. Visitors can drive without signing in or fork a private copy. **Your public snapshots** lists your repository records and lets you remove them. Copies and cached records can outlive deletion.

Snapshots include the name, tracks, scenery, terrain and services. Trains, edit invites and membership stay out of the record. The limit is 10,000 objects and 950,000 bytes of serialized record data. AT Protocol publication and the Jazz gallery are independent. Sign-in gives access to your published snapshots across devices. Private editing, invites and the existing gallery continue to use Jazz device accounts.

For local OAuth use `http://127.0.0.1:5173/`. Production serves [client metadata](./public/oauth-client-metadata.json) from the root of railwright.innes.hu. For another host, change its URLs before building. Run `npx tsx tests/atproto.mjs` for the two-browser flow with simulated identity, OAuth and repository endpoints.

## Gallery

Open **Gallery** or go to `#gallery` to browse the 24 most recently published or updated editions. To share a playable snapshot, select a layout you own and use **Publish layout**. The public page URL (`#gallery/<id>`) is safe to share. The separate **Share** invite grants editing access. Choose **Update edition** to publish later edits, or **Unpublish** to remove public access. Existing copies survive.

Guest trains run locally. **Fork layout** creates a private, editable layout with a fresh invite and a copy of the track, scenery and terrain. Existing layouts stay private on upgrade. The layout’s `public` flag gates reads of the gallery card and edition. Source rows containing edit credentials, membership, trains and AI conversations retain their original permissions. A publication supports up to 10,000 objects and its diagram samples the first 400 pieces.

Forks are materialized Jazz layouts. In tests with jazz-tools 2.0.0-beta.10, branch writes returned a branch selector type mismatch. The fork operation therefore costs one copy of the scene and does not depend on continuing access to the source. The typed client exposes no aggregate branch count. On an edition page, a single indexed query on `gallery.forked_from` selects up to 101 IDs and displays direct public forks up to 100, then **100+**. It excludes private and unpublished forks and indirect descendants. This is a popularity hint, not an audited total. The result size is bounded, but server work depends on visibility checks.

## Cloudflare

`npm run build` generates Jazz bindings and permissions, checks TypeScript and builds the client. Run `npx wrangler dev` after building to exercise the Worker locally, or `npm run deploy` with Wrangler authenticated to publish it. The Worker serves the client and handles Jazz requests under `/jazz`. The two SQLite-backed Durable Objects keep the backend and core in the same deployment. Vite development uses local SQLite in `.jazz`, separate from Worker data.

## Tests

```sh
npx playwright install chromium
npm test
```

## Collaboration

Every layout, track piece, train, terrain cell and scenery asset is stored in Jazz. Camera position, active tools and selection are intentionally local UI state. Layout invite links contain a random join code; the permission policy validates that code before creating membership. Members may edit shared track and scenery, while only a train's owner may move or remove it.

Each browser starts with a device account. Open the same invite in a second browser to collaborate. Keep invite links private since anyone with the link can edit that layout.

## Jazz architecture

Railwright uses Jazz for storage, permissions and sync.

- [`schema.ts`](./schema.ts) defines the shared rows and relations.
- The permissions in [`schema.ts`](./schema.ts) define who may read and change them.
- [`src/railway-jazz.ts`](./src/railway-jazz.ts) contains subscriptions, invite and presence workflows, and the small row codecs needed by the railway model.
- [`src/Planner.tsx`](./src/Planner.tsx) issues domain-specific writes and owns only local interface state such as the camera, current tool and selection.

The rendered railway comes directly from Jazz `useAll` subscriptions. Writes go directly to the Jazz database and wait only for local acknowledgement so errors can be shown. There is no separate optimistic copy to reconcile with Jazz.

## Track catalogue

The track parts box is limited to plain rail geometry currently listed by BRIO: mini, short, medium and long straights; short, large and ascending curves; straight and curved switches; railway crossing; and ascending track. The planner also includes a turntable, junctions and converters. The placeable train is a simulation control, not a catalogue part.

Sources checked 14 August 2026:

- [BRIO train tracks](https://www.brio.us/en-US/products/railway-toys/train-tracks)
- [BRIO Special Track Pack 33772](https://www.brio.us/en-US/products/railway-toys/train-tracks/special-track-pack-63377200)
- [BRIO Ascending Curves Track Pack 33995](https://www.brio.us/en-US/products/railway-toys/train-sets/ascending-curves-track-pack-63399500)
- [IKEA LILLABO rail](https://www.ikea.com/gb/en/p/lillabo-rail-30363725/)

BRIO does not publish a complete geometry specification on those catalogue pages. The planner therefore uses the common 54/108/144/216 mm straight progression, 108/216 mm curve radii, 45° curve increments and 48 mm level height as editable model constants — not manufacturing claims.
