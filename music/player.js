// Playback. The page itself becomes a Spotify device through the Web Playback SDK. If that cannot start
// (no Premium, unsupported browser, blocked script) the same controls drive any other open Spotify app.
import { ApiError } from "./api.js";
import { toTrack } from "./library.js";

const REPEAT = ["off", "context", "track"];
export const IDLE = Object.freeze({
  status: "off",          // off | connecting | ready | remote | failed
  problem: null,          // premium | browser | blocked | null
  track: null, playing: false, position: 0, duration: 0, shuffle: false, repeat: "off",
  device: null, sleep: null, context: null, // context: address of the playlist, album or artist being played
});

export function createPlayer({ api, auth, name, loadSdk, now = Date.now, startTimeout = 12_000, pollEvery = 5_000 }) {
  let state = { ...IDLE }, stampedAt = now(), sdk = null, hereId = null, polling = null, starting = null;
  const listeners = new Set();
  const change = (patch) => { state = { ...state, ...patch }; for (const listener of listeners) listener(state); };

  const position = () => state.playing
    ? Math.min(state.duration || Infinity, state.position + now() - stampedAt) : state.position;

  function applyPlayback(next) {
    const ended = state.track && next.track?.uri !== state.track.uri;
    stampedAt = now();
    change(next);
    if (ended && state.sleep?.mode === "track" && next.playing) finishSleep();
  }

  function fromSdk(s) {
    if (!s) return; // playback moved to another device; the poll takes over
    stopPolling();
    applyPlayback({
      status: "ready", problem: null, device: { id: hereId, name, here: true },
      track: toTrack(s.track_window?.current_track), playing: !s.paused, position: s.position, duration: s.duration,
      shuffle: !!s.shuffle, repeat: REPEAT[s.repeat_mode] || "off", context: s.context?.uri || null,
    });
  }

  async function poll() {
    const s = await api.get("/me/player");
    if (!s?.device) { if (state.device && !state.device.here) applyPlayback({ playing: false, device: null }); return; }
    if (s.device.id === hereId && state.status === "ready" && state.track) return; // the SDK is more precise
    applyPlayback({
      status: hereId ? "ready" : "remote", device: { id: s.device.id, name: s.device.name, here: s.device.id === hereId },
      track: toTrack(s.item), playing: !!s.is_playing, position: s.progress_ms || 0, duration: s.item?.duration_ms || 0,
      shuffle: !!s.shuffle_state, repeat: s.repeat_state || "off", context: s.context?.uri || null,
    });
  }
  function startPolling() {
    polling ??= setInterval(() => { if (!globalThis.document?.hidden) poll().catch(() => {}); }, pollEvery);
    return poll().catch(() => {});
  }
  function stopPolling() { clearInterval(polling); polling = null; }

  async function start() {
    if (state.status === "ready") return;
    return starting ??= begin().finally(() => { starting = null; });
  }
  async function begin() {
    change({ status: "connecting", problem: null });
    const problem = await new Promise((settle) => {
      // Some browsers never answer connect() at all, so silence counts as "cannot play here".
      const timer = setTimeout(() => settle("blocked"), startTimeout);
      const done = (result) => { clearTimeout(timer); settle(result); };
      loadSdk().then((Spotify) => {
        sdk?.disconnect();
        sdk = new Spotify.Player({ name, volume: 0.85, getOAuthToken: (give) => auth.token().then(give, () => done("blocked")) });
        sdk.addListener("ready", ({ device_id }) => {
          hereId = device_id; done(null);
          if (state.status !== "connecting") change({ status: "ready", problem: null }); // late or repeated ready
        });
        sdk.addListener("not_ready", () => { hereId = null; change({ status: "connecting" }); });
        sdk.addListener("initialization_error", () => done("browser"));
        sdk.addListener("authentication_error", () => { auth.token({ force: true }).catch(() => {}); done("blocked"); });
        sdk.addListener("account_error", () => done("premium"));
        sdk.addListener("player_state_changed", (s) => { if (s) fromSdk(s); else startPolling(); });
        sdk.connect().then((ok) => { if (!ok) done("blocked"); }, () => done("blocked"));
      }, () => done("blocked"));
    });
    if (!problem) change({ status: "ready", problem: null });
    else change({ status: "failed", problem });
    // Show what is already playing somewhere, without interrupting it.
    await startPolling();
  }

  const target = () => (state.device && !state.device.here ? state.device.id : hereId);
  const here = () => sdk && hereId && state.track && state.device?.here;

  async function command(run) {
    const id = target();
    if (!id) throw new ApiError(404, "NO_ACTIVE_DEVICE", "Open Spotify on a phone or computer, then try again.");
    try { await run(id); }
    catch (error) {
      // A brand new device can take a moment to exist on Spotify's side: hand playback over and try once more.
      if (error.status !== 404 || id !== hereId) throw error;
      await api.put("/me/player", null, { device_ids: [id], play: false });
      await new Promise((done) => setTimeout(done, 400));
      await run(id);
    }
    if (id !== hereId) setTimeout(() => poll().catch(() => {}), 600);
  }

  const sleepTimer = { id: null };
  function finishSleep() { clearTimeout(sleepTimer.id); change({ sleep: null }); player.pause().catch(() => {}); }

  const player = {
    get state() { return state; },
    get position() { return position(); },
    subscribe(listener) { listeners.add(listener); listener(state); return () => listeners.delete(listener); },
    start,
    // Phones only allow sound that begins with a tap. Call this first inside every tap that starts music.
    unlock() { try { sdk?.activateElement?.(); } catch {} },

    // play({ context, from }) for a playlist, album or artist; play({ tracks, from }) for a list of songs.
    async play({ context, tracks, from } = {}) {
      player.unlock();
      const body = context
        ? { context_uri: context, ...(from && { offset: { uri: from } }) }
        : tracks ? listAround(tracks, from) : undefined;
      if (!body && here()) return sdk.resume();
      await command((device_id) => api.put("/me/player/play", { device_id }, body));
    },
    async pause() { if (here()) return sdk.pause(); await command((device_id) => api.put("/me/player/pause", { device_id })); },
    toggle() { return state.playing ? player.pause() : player.play(); },
    async next() { player.unlock(); if (here()) return sdk.nextTrack(); await command((device_id) => api.post("/me/player/next", { device_id })); },
    async previous() {
      player.unlock();
      if (position() > 3000) return player.seek(0);
      if (here()) return sdk.previousTrack();
      await command((device_id) => api.post("/me/player/previous", { device_id }));
    },
    async seek(ms) {
      const position_ms = Math.max(0, Math.min(Math.round(ms), state.duration || 0));
      stampedAt = now(); change({ position: position_ms });
      if (here()) return sdk.seek(position_ms);
      await command((device_id) => api.put("/me/player/seek", { position_ms, device_id }));
    },
    async setShuffle(on) {
      const before = state.shuffle; change({ shuffle: on });
      try { await command((device_id) => api.put("/me/player/shuffle", { state: on, device_id })); }
      catch (error) { change({ shuffle: before }); throw error; }
    },
    async setRepeat(mode) {
      const before = state.repeat; change({ repeat: mode });
      try { await command((device_id) => api.put("/me/player/repeat", { state: mode, device_id })); }
      catch (error) { change({ repeat: before }); throw error; }
    },
    async queue() {
      const json = await api.get("/me/player/queue");
      return { now: toTrack(json?.currently_playing), next: (json?.queue || []).map(toTrack).filter(Boolean) };
    },
    addToQueue: (uri) => command((device_id) => api.post("/me/player/queue", { uri, device_id })),
    async devices() {
      const json = await api.get("/me/player/devices");
      return (json?.devices || []).filter((d) => d.id && !d.is_restricted)
        .map((d) => ({ id: d.id, name: d.name, type: d.type, active: d.is_active, here: d.id === hereId }));
    },
    async moveTo(device) {
      if (device.here) player.unlock();
      await api.put("/me/player", null, { device_ids: [device.id], play: state.playing });
      setTimeout(() => startPolling(), 600);
    },
    // minutes, "track" for the end of this song, or null to cancel.
    setSleep(value) {
      clearTimeout(sleepTimer.id);
      if (!value) return change({ sleep: null });
      if (value === "track") return change({ sleep: { mode: "track" } });
      const endsAt = now() + value * 60_000;
      sleepTimer.id = setTimeout(finishSleep, value * 60_000);
      change({ sleep: { mode: "time", endsAt } });
    },
    stop() { stopPolling(); clearTimeout(sleepTimer.id); sdk?.disconnect(); sdk = null; hereId = null; stampedAt = now(); change({ ...IDLE }); },
  };
  return player;
}

// Spotify takes a limited list of songs, so send a window that starts just before the chosen one.
export function listAround(uris, from, most = 100) {
  const index = Math.max(0, uris.indexOf(from));
  const begin = Math.max(0, Math.min(index - 10, uris.length - most));
  return { uris: uris.slice(begin, begin + most), offset: { position: index - begin } };
}
