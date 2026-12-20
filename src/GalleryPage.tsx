import { DriverCab } from "./DriverCab.js";
import type { Driver } from "./driver.js";
import { serviceDriver, type Weather } from "./service-drive.js";
import { ServiceMenu } from "./ServiceMenu.js";
import { lazy, Suspense, useMemo, useState } from "react";
import { useAll, useDb } from "jazz-tools/react";
import { app, type Layout } from "../railway.js";
import { decodeScene, fork, publish, type Scene } from "./gallery.js";
import { TrackCanvas } from "./TrackCanvas.js";
import { placeTrain, type TrainPlacement } from "./track-model.js";
import { PlanTrainControls } from "./PlanTrainControls.js";
import "./gallery.css";

const AtSharing = lazy(() => import("./AtSharing.js").then(m => ({default:m.AtSharing})));
const AtLayout = lazy(() => import("./AtSharing.js").then(m => ({default:m.AtLayout})));

type Props = {
  layout?: Layout;
  ownerId?: string;
  scene: Scene;
  ready: boolean;
  onFork(id: string): void;
  editionId?: string;
  scenery: string[];
  materials: string[];
};
const remote = { tier: "remote" as const };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function GalleryPage({
  layout,
  ownerId,
  scene,
  ready,
  onFork,
  editionId,
  scenery,
  materials,
}: Props) {
  const db = useDb();
  const failed = editionId === "signin-error";
  if (failed) editionId = undefined;
  const id = editionId && uuid.test(editionId) ? editionId : undefined;
  const list = useAll(
    !editionId ? app.gallery.orderBy("published_at", "desc").limit(24) : undefined,
    remote,
  );
  const card = useAll(id ? app.gallery.where({ id }) : undefined, remote);
  const edition = useAll(id ? app.editions.where({ id }) : undefined, remote);
  const children = useAll(
    id ? app.gallery.where({ forked_from: id }).select("id").limit(101) : undefined,
    remote,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const current = card.data?.[0];
  const text = edition.data?.[0]?.scene;
  const played = useMemo(() => {
    if (!text) return;
    try {
      return decodeScene(text, scenery, materials);
    } catch {
      return undefined;
    }
  }, [text, scenery, materials]);
  async function run(job: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await job();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not save. Please retry.");
    } finally {
      setBusy(false);
    }
  }
  const canPublish = layout && layout.owner_id === ownerId;
  return (
    <main className="gallery-page">
      <div className="gallery-bar">
        <a href="#gallery">Railwright / Gallery</a>
        <a href="#planner">Back to planner</a>
      </div>
      <div className="gallery-content">
        {message && (
          <p className="gallery-message" role="status">
            {message}
          </p>
        )}
        {busy && <p role="status">Saving…</p>}
        {!editionId ? (
          <>
            <h1>Railway gallery</h1>
            <p>Take a train for a spin or fork a railway to make it your own.</p>
            <Suspense fallback={<p>Opening account…</p>}>
              <AtSharing failed={failed} name={ready && canPublish ? layout.name : undefined} scene={scene} />
            </Suspense>
            {canPublish && (layout.public || scene.pieces.length > 0) && (
              <section className="publish-panel">
                <div>
                  <small>{layout.public ? "PUBLIC EDITION" : "PRIVATE LAYOUT"}</small>
                  <h2>{layout.name}</h2>
                  <p>
                    {layout.public
                      ? "Update the public snapshot to share your latest changes. Unpublishing leaves existing forks intact."
                      : "Publish a playable snapshot for everyone. Your edit link and trains stay private."}
                  </p>
                </div>
                <div className="gallery-actions">
                  <button
                    disabled={busy || !ready || !scene.pieces.length}
                    onClick={() =>
                      run(async () => {
                        await publish(db, layout, scene);
                        setMessage("Published to the gallery.");
                      })
                    }
                  >
                    {layout.public ? "Update edition" : "Publish layout"}
                  </button>
                  {layout.public && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await db
                            .update(app.layouts, layout.id, { public: false })
                            .wait({ tier: "global" });
                          setMessage("Removed from the gallery.");
                        })
                      }
                    >
                      Unpublish
                    </button>
                  )}
                </div>
              </section>
            )}
            <h2>Recently published</h2>
            {list.error ? (
              <p role="alert">Couldn’t load the gallery. Check your connection.</p>
            ) : !list.data ? (
              <p>Loading railways…</p>
            ) : !list.data.length ? (
              <p>No public railways yet. Build a loop and publish it here.</p>
            ) : (
              <section className="gallery-grid">
                {list.data.map((row) => (
                  <a key={row.id} href={"#gallery/" + row.id}>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 288 148"
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d={row.diagram.slice(0, 64000)} stroke="#b78047" strokeWidth="10" />
                      <path d={row.diagram.slice(0, 64000)} stroke="#ffdfa6" strokeWidth="6" />
                      <path d={row.diagram.slice(0, 64000)} stroke="#765028" strokeWidth="1.5" />
                    </svg>
                    <div>
                      <small>
                        {new Date(row.published_at * 1000).toLocaleDateString()} · {row.pieces}{" "}
                        {row.pieces === 1 ? "piece" : "pieces"} · {row.scenery} props
                      </small>
                      <h3>{row.name}</h3>
                      <strong>Play or fork →</strong>
                    </div>
                  </a>
                ))}
              </section>
            )}
          </>
        ) : editionId.startsWith("at/") ? (
          <Suspense fallback={<p>Opening snapshot…</p>}>
            <AtLayout path={editionId} scenery={scenery} materials={materials}>
              {({ name, scene, uri }) => <>
                <div className="gallery-heading">
                  <div><h1>{name}</h1><small>{uri}</small></div>
                  <button disabled={!ownerId || busy} onClick={() => run(async () => {
                    onFork(await fork(db, ownerId!, undefined, name, scene));
                    window.location.hash = "planner";
                  })}>Fork layout</button>
                </div>
                <GuestRailway scene={scene} scope={uri} />
              </>}
            </AtLayout>
          </Suspense>
        ) : !id || card.error || edition.error ? (
          <p role="alert">This railway is unavailable.</p>
        ) : !card.data || !edition.data ? (
          <p>Loading railway…</p>
        ) : !current || !played || current.layoutId !== id || edition.data[0]?.layoutId !== id ? (
          <p>This railway is unavailable or no longer public.</p>
        ) : (
          <>
            <div className="gallery-heading">
              <div>
                <h1>{current.name}</h1>
                <p>
                  Guest play · Only you see your train.
                  {children.data &&
                    " · " +
                      (children.data.length > 100 ? "100+" : children.data.length) +
                      (children.data.length === 1 ? " public fork" : " public forks")}
                </p>
              </div>
              <button
                disabled={!ownerId || busy}
                onClick={() =>
                  run(async () => {
                    const copy = await fork(db, ownerId!, id, current.name, played);
                    onFork(copy);
                    window.location.hash = "planner";
                  })
                }
              >
                Fork layout
              </button>
            </div>
            <GuestRailway key={id + current.published_at} scene={played} scope={"gallery:" + id} />
          </>
        )}
      </div>
    </main>
  );
}

function GuestRailway({ scene, scope }: { scene: Scene; scope: string }) {
  const [driver,setDriver] = useState<Driver>();
  const [weather,setWeather] = useState<Weather>("clear");
  const [train, setTrain] = useState(() => placeTrain(scene.pieces[0]));
  const [speed, setSpeed] = useState(0);
  const [ride, setRide] = useState(false);
  const [derailed, setDerailed] = useState(false);
  const noop = () => {};
  function place(id?: string) {
    const target = scene.pieces.find((p) => p.id === id);
    if (!target) return;
    setSpeed(0);
    setDerailed(false);
    setTrain(placeTrain(target));
  }
  function stop(t: TrainPlacement) {
    setTrain({ ...t });
    setSpeed(0);
  }
  return (
    <>
      {!driver && !!scene.services?.length && <section className="guest-services">
        <h2>Scheduled services</h2>
        {scene.services.map(service => <p key={service.id}><b>{service.name}</b> · {service.stops.map(stop => scene.pieces[Number(stop.pieceId)]?.station).join(" → ")}</p>)}
        <ServiceMenu guest scope={scope} pieces={scene.pieces} services={scene.services} start={service => {
          const cab = serviceDriver(service, scene.pieces);
          setSpeed(0);
          setTrain(cab.train);
          setDriver(cab);
          setDerailed(false);
          setRide(true);
        }} />
      </section>}
      {!driver && <>
      <div className="gallery-actions">
        <PlanTrainControls speed={speed} onSpeedChange={setSpeed} />
        <button onClick={() => setRide(!ride)}>{ride ? "Plan view" : "Ride along"}</button>
        <button onClick={() => place(scene.pieces[0].id)}>Reset train</button>
      </div>
      <p role="status">
        {derailed
          ? "Train derailed. Reset or choose another piece."
          : ride
            ? "Ride along with your own train."
            : "Select track to move your train. Drag the ground to pan."}
      </p>
      </>}
      <section className={"canvas-region guest-scene" + (driver ? " guest-driving" : "")}>
        {driver && <DriverCab driver={driver} scope={scope} pieces={scene.pieces} weather={weather}
          setWeather={setWeather} exit={() => {
            setDriver(undefined);
            stop(driver.train);
            setRide(false);
          }} />}
        <TrackCanvas
          {...scene}
          driver={driver}
          weather={weather}
          playOnly
          trains={[train]}
          myTrain={train}
          trainSpeed={speed}
          runningDirection={speed ? 1 : undefined}
          mode="track"
          viewMode={ride ? "ride" : "plan"}
          trainFailure={derailed ? "derailed" : undefined}
          landscapeTool={{ type: "erase" }}
          onTrainMove={stop}
          onTrainFailure={(t) => {
            stop(t);
            setDerailed(true);
            setRide(false);
          }}
          onSelect={place}
          onMove={noop}
          onErase={noop}
          onPaint={noop}
          onPlaceAsset={noop}
          onInspectAsset={noop}
        />
      </section>
    </>
  );
}
