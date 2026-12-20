import { isAtprotoDid, getPdsEndpoint } from "@atcute/identity";
import { isHandle } from "@atcute/lexicons/syntax";
import {
  CompositeDidDocumentResolver,
  LocalActorResolver,
  PlcDidDocumentResolver,
  WebDidDocumentResolver,
  XrpcHandleResolver,
} from "@atcute/identity-resolver";
import {
  configureOAuth,
  createAuthorizationUrl,
  finalizeAuthorization,
  getStoredSession,
  OAuthUserAgent,
  signOut,
} from "@atcute/oauth-browser-client";
import { encodeScene, decodeScene, type Scene } from "./gallery.js";

export const collection = "hu.innes.railwright.layout";
const scope = "atproto repo:" + collection + "?action=create&action=delete";
const active = "railwright:at-account";
const docs = new CompositeDidDocumentResolver({
  methods: {
    plc: new PlcDidDocumentResolver(),
    web: new WebDidDocumentResolver(),
  },
});
const resolver = new LocalActorResolver({
  didDocumentResolver: docs,
  handleResolver: new XrpcHandleResolver({
    serviceUrl: "https://public.api.bsky.app",
  }),
});
let configured = false;
function configure() {
  if (configured) return;
  const redirect_uri = location.origin + "/";
  const client_id =
    location.hostname === "127.0.0.1"
      ? "http://localhost?" +
        new URLSearchParams({ redirect_uri, scope })
          .toString()
          .replaceAll("+", "%20")
      : location.origin + "/oauth-client-metadata.json";
  configureOAuth({
    metadata: { client_id, redirect_uri },
    identityResolver: resolver,
    storageName: "railwright-oauth",
  });
  configured = true;
}
export async function login(input: string) {
  configure();
  const identifier = input.trim().replace(/^@/, "").toLowerCase();
  if (!isHandle(identifier))
    throw Error("Enter your full handle, such as alice.bsky.social.");
  const url = await createAuthorizationUrl({
    target: { type: "account", identifier },
    scope,
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  location.assign(url);
}
export async function callback(params: URLSearchParams) {
  configure();
  const { session } = await finalizeAuthorization(params);
  localStorage.setItem(active, new OAuthUserAgent(session).sub);
}
export function restore() {
  configure();
  const did = localStorage.getItem(active);
  if (!isAtprotoDid(did)) return;
  const session = getStoredSession(did);
  if (session && new OAuthUserAgent(session).sub === did)
    return new OAuthUserAgent(session);
}
export async function logout(agent: OAuthUserAgent) {
  localStorage.removeItem(active);
  await signOut(agent.sub);
}
export type Account = OAuthUserAgent;
export function snapshot(name: string, scene: Scene) {
  const record = {
    $type: collection,
    name: name.slice(0, 120),
    scene: encodeScene(scene),
    createdAt: new Date().toISOString(),
  };
  if (
    !scene.pieces.length ||
    scene.pieces.length + scene.assets.length + scene.terrain.length > 10000 ||
    new TextEncoder().encode(JSON.stringify(record)).length > 950000
  )
    throw Error("Share a smaller layout with at least one track piece.");
  return record;
}
export function address(did: string, key: string) {
  if (
    !isAtprotoDid(did) ||
    !/^[-a-zA-Z0-9_:~.]{1,512}$/.test(key) ||
    key === "." ||
    key === ".."
  )
    throw Error("Invalid layout link.");
  return {
    uri: "at://" + did + "/" + collection + "/" + key,
    href:
      location.origin +
      "/#gallery/at/" +
      encodeURIComponent(did) +
      "/" +
      encodeURIComponent(key),
  };
}
async function write(
  agent: Account,
  method: "createRecord" | "deleteRecord",
  rkey: string,
  record?: ReturnType<typeof snapshot>,
) {
  if (localStorage.getItem(active) !== agent.sub) throw Error("Sign in again.");
  const result = await agent.handle("/xrpc/com.atproto.repo." + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo: agent.sub, collection, rkey, record }),
  });
  if (!result.ok)
    throw Error(
      "Your server could not save this change. Check your permissions and try again.",
    );
}
export async function share(agent: Account, name: string, scene: Scene) {
  const key = crypto.randomUUID();
  await write(agent, "createRecord", key, snapshot(name, scene));
  return address(agent.sub, key).href;
}
export async function remove(agent: Account, key: string) {
  address(agent.sub, key);
  await write(agent, "deleteRecord", key);
}
export async function mine(agent: Account, cursor?: string) {
  const query = new URLSearchParams({
    repo: agent.sub,
    collection,
    limit: "5",
    ...(cursor ? { cursor } : {}),
  });
  const result = await agent.handle(
    "/xrpc/com.atproto.repo.listRecords?" + query,
  );
  if (!result.ok) throw Error("Could not list shared layouts.");
  const { records, cursor: next } = await result.json();
  return {
    cursor: typeof next === "string" ? next : undefined,
    rows: (records as { uri: string; value: { name: string } }[]).flatMap(
      ({ uri, value }) => {
        const key = uri.split("/").at(-1)!;
        const link = address(agent.sub, key);
        return uri === link.uri && typeof value?.name === "string"
          ? [{ name: value.name, key, href: link.href }]
          : [];
      },
    ),
  };
}
export async function openShare(
  did: string,
  key: string,
  scenery: string[],
  materials: string[],
  signal: AbortSignal,
) {
  const { uri } = address(did, key);
  if (!isAtprotoDid(did)) throw Error();
  const doc = await docs.resolve(did, { signal });
  const pds = getPdsEndpoint(doc);
  if (doc.id !== did || !pds || new URL(pds).protocol !== "https:")
    throw Error();
  const url = new URL("/xrpc/com.atproto.repo.getRecord", pds);
  url.search = new URLSearchParams({
    repo: did,
    collection,
    rkey: key,
  }).toString();
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw Error();
  const data = await response.json();
  const record = data.value;
  if (
    data.uri !== uri ||
    record?.$type !== collection ||
    typeof record.name !== "string" ||
    record.name.length > 120 ||
    typeof record.scene !== "string" ||
    record.scene.length > 950000
  )
    throw Error();
  return {
    name: record.name,
    scene: decodeScene(record.scene, scenery, materials),
    uri,
  };
}
