import test from "node:test";
import assert from "node:assert/strict";
import { createAuth, SignedOutError } from "../music/auth.js";
import { createApi } from "../music/api.js";
import { createLibrary } from "../music/library.js";
import { createPlayer, listAround } from "../music/player.js";

const memory = (start = {}) => { const m = new Map(Object.entries(start)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const reply = (status, body, headers) => new Response(body == null ? null : JSON.stringify(body), { status, headers });
const session = (expiresAt) => ({ "music.session": JSON.stringify({ access: "old", refresh: "r1", expiresAt }) });
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const make = (storage, fetch) => createAuth({ clientId: "c", redirectUri: "https://x.test/", storage, session: memory(), fetch });
const liveAuth = { token: async () => "t" };

test("sign-in round trip checks state and stores the session", async () => {
  let sent; const auth = make(memory(), async (_, o) => { sent = o.body; return reply(200, { access_token: "a", refresh_token: "r", expires_in: 3600 }); });
  const url = new URL(await auth.signInUrl()); const state = url.searchParams.get("state");
  assert.equal(await auth.finishSignIn(`?code=k&state=${encodeURIComponent(state)}`), "ok");
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sent.get("code_verifier")))).toString("base64url");
  assert.equal(hash, url.searchParams.get("code_challenge"));
  assert.equal(await auth.token(), "a");
  await auth.signInUrl(); await assert.rejects(auth.finishSignIn("?code=k&state=wrong"), /expired/);
});
test("parallel calls share one refresh", async () => {
  let n = 0; const auth = make(memory(session(0)), async () => { n++; await settle(5); return reply(200, { access_token: "new", expires_in: 3600 }); });
  assert.deepEqual(await Promise.all([auth.token(), auth.token(), auth.token()]), ["new", "new", "new"]); assert.equal(n, 1); assert.ok(auth.signedIn);
});
test("an outage keeps the session, a rejected token ends it", async () => {
  let status = 503; const auth = make(memory(session(0)), async () => reply(status, {}));
  await assert.rejects(auth.token(), /unavailable/); assert.ok(auth.signedIn);
  status = 400; await assert.rejects(auth.token(), SignedOutError); assert.ok(!auth.signedIn);
});
test("api refreshes on 401 once and waits on 429", async () => {
  const answers = [reply(401, {}), reply(429, {}, { "Retry-After": "2" }), reply(200, { ok: 1 })], forced = [], slept = [];
  const api = createApi({ auth: { token: async ({ force }) => (forced.push(force), "t") }, fetch: async () => answers.shift(), sleep: async (ms) => slept.push(ms) });
  assert.deepEqual(await api.get("/me"), { ok: 1 }); assert.deepEqual(forced, [false, true, true]); assert.deepEqual(slept, [2000]);
});
test("library uses the current endpoints and field names", async () => {
  const calls = []; const api = createApi({ auth: liveAuth, fetch: async (u, o) => { calls.push(`${o.method} ${decodeURIComponent(u.split("/v1")[1])}`);
    return u.includes("contains") ? reply(200, [true]) : u.includes("/items") ? reply(200, { items: [{ item: { uri: "spotify:track:1", name: "One" } }, { item: null }], next: null }) : u.includes("playlists") ? reply(200, { items: [{ id: "p", uri: "spotify:playlist:p", name: "P", items: { total: 7 } }, null], next: null }) : reply(200); } });
  const library = createLibrary({ api });
  assert.equal((await library.playlists()).items[0].count, 7);
  assert.equal((await library.playlistTracks("p")).items.length, 1);
  assert.equal(await library.isSaved("spotify:track:1"), true); await library.setSaved("spotify:track:1", false);
  assert.deepEqual(calls.slice(1), ["GET /playlists/p/items?limit=50", "GET /me/library/contains?uris=spotify:track:1", "DELETE /me/library?uris=spotify:track:1"]);
});
test("a song deep in a long list still starts on that song", () => {
  const uris = Array.from({ length: 400 }, (_, i) => `u${i}`);
  for (const pick of ["u0", "u5", "u250", "u399"]) { const b = listAround(uris, pick); assert.equal(b.uris[b.offset.position], pick); assert.equal(b.uris.length, 100); }
});

function rig({ connect = true, fail, remote = null } = {}) {
  const calls = [], on = {}; let s = remote;
  const sdk = { activateElement: () => calls.push("unlock"), disconnect() {}, addListener: (e, f) => (on[e] = f),
    connect: async () => { if (connect) queueMicrotask(() => fail ? on[fail]({}) : on.ready({ device_id: "here" })); else return new Promise(() => {}); return true; } };
  for (const m of ["pause", "resume", "nextTrack", "previousTrack", "seek"]) sdk[m] = async (x) => { calls.push(x == null ? m : `${m} ${x}`); };
  let first404 = false;
  const api = createApi({ auth: liveAuth, fetch: async (u, o) => { const p = u.split("/v1")[1]; if (o.method === "GET") return s ? reply(200, s) : reply(204);
    calls.push(`${o.method} ${p}${o.body ? " " + o.body : ""}`); if (first404 && p.includes("/play")) { first404 = false; return reply(404, {}); } return reply(204); } });
  const player = createPlayer({ api, auth: liveAuth, name: "Test", loadSdk: async () => ({ Player: function () { return sdk; } }), startTimeout: 30, pollEvery: 1e6 });
  const song = (id, paused = false, position = 0) => on.player_state_changed({ track_window: { current_track: { uri: `spotify:track:${id}`, id, name: id } }, paused, position, duration: 200000, repeat_mode: 0 });
  return { player, calls, song, on, miss: () => { first404 = true; } };
}
test("plays a playlist here, then uses the local controls", async () => {
  const { player, calls, song } = rig(); await player.start(); assert.equal(player.state.status, "ready");
  await player.play({ context: "spotify:playlist:p" });
  assert.deepEqual(calls, ["unlock", 'PUT /me/player/play?device_id=here {"context_uri":"spotify:playlist:p"}']);
  song("a", false, 1000); assert.ok(player.state.playing); await player.toggle(); await player.seek(5000);
  assert.deepEqual(calls.slice(2), ["pause", "seek 5000"]); player.stop();
});
test("retries once when Spotify does not know the new device yet", async () => {
  const { player, calls, miss } = rig(); await player.start(); miss(); await player.play({ tracks: ["spotify:track:a"] });
  assert.equal(calls.filter((c) => c.includes("/player/play")).length, 2); player.stop();
});
test("says why it cannot play here, including when Spotify never answers", async () => {
  for (const [options, problem] of [[{ fail: "account_error" }, "premium"], [{ fail: "initialization_error" }, "browser"], [{ connect: false }, "blocked"]]) {
    const { player } = rig(options); await player.start(); assert.equal(player.state.status, "failed"); assert.equal(player.state.problem, problem);
    await assert.rejects(player.play({ context: "x" }), /Open Spotify/); player.stop();
  }
});
test("falls back to controlling another open Spotify app", async () => {
  const { player, calls } = rig({ fail: "initialization_error", remote: { device: { id: "phone", name: "Phone" }, item: { uri: "spotify:track:z", name: "Z", duration_ms: 9 }, is_playing: true } });
  await player.start(); assert.equal(player.state.status, "remote"); assert.equal(player.state.track.title, "Z");
  await player.pause(); assert.deepEqual(calls, ["PUT /me/player/pause?device_id=phone"]); player.stop();
});
test("sleep at end of track pauses when the song changes, not before", async () => {
  const { player, calls, song } = rig(); await player.start(); song("a"); player.setSleep("track"); song("a", false, 9000); assert.ok(!calls.includes("pause"));
  song("b"); assert.ok(calls.includes("pause")); assert.equal(player.state.sleep, null); player.stop();
});
