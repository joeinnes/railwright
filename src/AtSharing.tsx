import { useState, useEffect } from "react";
import {
  login,
  logout,
  restore,
  share,
  mine,
  remove,
  openShare,
  type Account,
} from "./atproto.js";
import type { Scene } from "./gallery.js";

export function AtSharing({
  name,
  scene,
  failed,
}: {
  name?: string;
  scene: Scene;
  failed: boolean;
}) {
  const [account, setAccount] = useState<Account>();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof mine>>["rows"]>(
    [],
  );
  const [cursor, setCursor] = useState<string>();
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(
    failed ? "Sign-in did not finish. Please try again." : "",
  );
  const [link, setLink] = useState("");
  useEffect(() => {
    function refresh() {
      try {
        setAccount(restore());
      } catch {
        setNotice("Account storage is unavailable in this browser.");
      }
    }
    refresh();
    const sync = (event: StorageEvent) => {
      if (event.key === "railwright:at-account" || !event.key) {
        setRows([]);
        setLink("");
        refresh();
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    if (!account) return;
    let live = true;
    mine(account).then(
      (list) => {
        if (live) {
          setRows(list.rows);
          setCursor(list.cursor);
        }
      },
      () => {
        if (live) setNotice("Could not list shares. Try signing in again.");
      },
    );
    return () => {
      live = false;
    };
  }, [account, link]);
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      await job();
    } catch {
      setNotice(
        "Could not complete this request. Check your handle, layout size and account permissions, then retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="at-panel" aria-label="AT Protocol account">
      <small>AT PROTOCOL</small>
      {!account ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => login(handle));
          }}
        >
          <label>
            Account handle{" "}
            <input
              required
              value={handle}
              placeholder="alice.bsky.social"
              autoCapitalize="none"
              onChange={(e) => setHandle(e.target.value)}
            />
          </label>
          <button disabled={busy}>Sign in with AT Protocol</button>
          <p>
            Use your Bluesky or other AT Protocol account to share public
            layouts. Bluesky resolves your handle. Sign-in does not transfer
            your private layouts between devices.
          </p>
        </form>
      ) : (
        <>
          <div className="gallery-heading">
            <strong>Signed in · {account.sub}</strong>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  setAccount(undefined);
                  setLink("");
                  setRows([]);
                  await logout(account);
                })
              }
            >
              Sign out
            </button>
          </div>
          {name && scene.pieces.length > 0 ? (
            <>
              <p>
                Share <b>{name}</b> as a public snapshot in your repository,
                including scenery and timetables. Anyone can play or copy it.
                Edit invites and trains stay private.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => setLink(await share(account, name, scene)))
                }
              >
                Share publicly on AT Protocol
              </button>
            </>
          ) : (
            <p>Open a layout you own with track to share a snapshot.</p>
          )}
          {link && (
            <p role="status">
              <a href={link}>Play shared layout</a>{" "}
              <button
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(link);
                    setNotice("Link copied.");
                  })
                }
              >
                Copy link
              </button>{" "}
              <input
                readOnly
                aria-label="Public layout link"
                onFocus={(e) => e.target.select()}
                value={link}
              />
            </p>
          )}
          {(!!rows.length || cursor) && (
            <details>
              <summary>Your public snapshots</summary>
              {rows.map((row) => (
                <div key={row.key} className="gallery-heading">
                  <a href={row.href}>{row.name}</a>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Remove this snapshot from your repository? Copies may remain public.",
                        )
                      )
                        void run(async () => {
                          await remove(account, row.key);
                          setRows(rows.filter((item) => item.key !== row.key));
                          if (link === row.href) setLink("");
                        });
                    }}
                  >
                    Remove snapshot
                  </button>
                </div>
              ))}
              {cursor && (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const page = await mine(account, cursor);
                      setRows([...rows, ...page.rows]);
                      setCursor(page.cursor);
                    })
                  }
                >
                  More snapshots
                </button>
              )}
            </details>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

export function AtLayout({
  path,
  scenery,
  materials,
  children,
}: {
  path: string;
  scenery: string[];
  materials: string[];
  children: (edition: Awaited<ReturnType<typeof openShare>>) => React.ReactNode;
}) {
  const [value, setValue] = useState<Awaited<
    ReturnType<typeof openShare>
  > | null>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const parts = path.split("/");
      if (parts.length !== 3) throw Error();
      return openShare(
        decodeURIComponent(parts[1]),
        decodeURIComponent(parts[2]),
        scenery,
        materials,
        controller.signal,
      );
    }
    load().then(
      (v) => {
        if (!controller.signal.aborted) setValue(v);
      },
      () => {
        if (!controller.signal.aborted) setValue(null);
      },
    );
    return () => controller.abort();
  }, [path, scenery, materials]);
  return value === null ? (
    <p role="alert">
      This AT Protocol snapshot is invalid, unavailable or was removed.
    </p>
  ) : value ? (
    children(value)
  ) : (
    <p>Opening shared layout…</p>
  );
}
