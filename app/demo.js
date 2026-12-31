// A pretend Spotify with sample records, for looking at the app without an account: open it with ?demo.
const P = "#F6E3B4";
const ART = {
  rings: `<rect width="100" height="100" fill="#0E5A60"/>${[8, 15, 22, 36, 43, 50, 57, 64].map((r) => `<circle cx="62" cy="56" r="${r}" fill="none" stroke="${P}" stroke-width=".6" opacity=".7"/>`).join("")}<circle cx="62" cy="56" r="29" fill="none" stroke="#F29A2E" stroke-width="2.2"/><circle cx="62" cy="56" r="2.6" fill="${P}"/>`,
  kestrel: `<rect width="100" height="100" fill="#D9462B"/><path d="M-10 78L52 16h14L4 78zM18 92L80 30h14L32 92zM46 106L108 44h14L60 106z" fill="${P}"/><circle cx="22" cy="22" r="7" fill="#14100C"/>`,
  dots: `<rect width="100" height="100" fill="#F3DFB3"/>${[24, 50, 76].flatMap((y) => [24, 50, 76].map((x) => `<circle cx="${x}" cy="${y}" r="9.5" fill="${x === 76 && y === 50 ? "#E4412B" : "#1B2A6B"}"/>`)).join("")}`,
  ferry: `<rect width="100" height="100" fill="#2C4FA3"/><path d="M0 62h100M0 70h100M0 78h100M0 86h100" stroke="${P}" stroke-width="1.6"/><rect x="34" y="26" width="32" height="26" fill="${P}"/><rect x="44" y="12" width="7" height="14" fill="#F2B63C"/>`,
  bars: `<rect width="100" height="100" fill="#5B2350"/>${[30, 58, 44, 72, 36, 62].map((h, i) => `<rect x="${12 + i * 13}" y="${86 - h}" width="8" height="${h}" fill="${i === 3 ? "#F29A2E" : P}"/>`).join("")}`,
  sun: `<rect width="100" height="100" fill="#F2B63C"/><circle cx="50" cy="60" r="26" fill="#D9462B"/><path d="M0 62h100v38H0z" fill="#14100C"/>`,
};
const art = (name) => { if (!name) return { small: null, large: null }; const url = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 100 100">${ART[name]}</svg>`); return { small: url, large: url }; };
const ALBUMS = [["Harbour Static", "Odalie Finch", "rings"], ["Kestrel Road", "Halden Moor", "kestrel"], ["Paper Lanterns", "The Wren Circuit", "dots"], ["Salt Almanac", "Juno Varga", "ferry"], ["Copperplate", "Copper Thieves", "bars"], ["The Copper Year", "Marlo Teague", "sun"], ["Unmarked Sleeve", "Unknown Hands", null]]
  .map(([title, artist, a], i) => ({ kind: "album", id: `al${i}`, uri: `spotify:album:al${i}`, title, artist, art: art(a), count: 3, year: String(2016 + i) }));
const SONGS = [["Slow Voltage", 0, 252], ["Night Ferry", 3, 303], ["Copper Hours", 2, 178], ["Kestrel Road", 1, 227], ["North of Amber", 0, 271], ["Lowlight Arcade", 4, 206], ["A Copper Coin for the Ferryman Who Never Came Back Across the Estuary at Low Tide", 2, 731], ["Cold Copper Morning", 5, 194], ["Salt Almanac", 3, 284], ["Coppersmith", 1, 215], ["Pennies", 4, 189], ["Paper Lanterns", 2, 189], ["Old Copper Kettle", 3, 240], ["Copper Sky, Low Sun", 5, 262], ["Untitled Reel", 6, 154]]
  .map(([title, a, s], i) => ({ kind: "track", id: `t${i}`, uri: `spotify:track:t${i}`, title, artist: ALBUMS[a].artist, album: ALBUMS[a].title, art: ALBUMS[a].art, duration: s * 1000, playable: true, link: "https://open.spotify.com/" }));
const REELS = [["After Hours Wiring", "bars", 8], ["Sunday Slow Pour", "sun", 12], ["Copper and Dusk", "rings", 9], ["Long Drive, No Map", "kestrel", 15], ["Kitchen Radio", "dots", 11]]
  .map(([title, a, count], i) => ({ kind: "playlist", id: `p${i}`, uri: `spotify:playlist:p${i}`, title, owner: "You", art: art(a), count }));
const ARTISTS = ALBUMS.map((a, i) => ({ kind: "artist", id: `ar${i}`, uri: `spotify:artist:ar${i}`, title: a.artist, art: a.art }));

export function createDemo({ deviceName, firstVisit, idle }) {
  const saved = new Set(SONGS.slice(1, 13).map((s) => s.uri)), listeners = new Set();
  let patched = !firstVisit, list = SONGS.slice(0, 8), stamped = Date.now(), timer, sleepTimer;
  const here = { id: "here", name: deviceName, here: true };
  let state = { status: "ready", problem: null, track: SONGS[0], playing: false, position: 94000, duration: SONGS[0].duration, shuffle: false, repeat: "off", device: here, sleep: null, context: null };
  if (idle) state = { ...state, track: null, position: 0, duration: 0 };
  const change = (patch) => { state = { ...state, ...patch }; listeners.forEach((f) => f(state)); };
  const position = () => state.playing ? Math.min(state.duration, state.position + Date.now() - stamped) : state.position;
  const arm = () => { clearTimeout(timer); if (state.playing) timer = setTimeout(() => step(1), state.duration - position()); };
  const load = (track, playing = true) => { stamped = Date.now(); change({ track, playing, position: 0, duration: track.duration }); arm(); };
  const step = (by) => load(list[(list.findIndex((t) => t.uri === state.track?.uri) + by + list.length) % list.length]);
  const page = async (items) => ({ items, total: items.length, next: null });
  const of = (uri) => uri.includes("album") ? SONGS.filter((s) => s.album === ALBUMS.find((a) => a.uri === uri).title) : uri.includes("artist") ? SONGS.filter((s) => s.artist === ARTISTS.find((a) => a.uri === uri).title) : SONGS.slice(0, REELS.find((r) => r.uri === uri).count);
  const player = {
    get state() { return state; }, get position() { return position(); }, unlock() {}, stop() {},
    subscribe(f) { listeners.add(f); f(state); return () => listeners.delete(f); },
    async start() {},
    async play({ context, tracks, from } = {}) {
      if (context) list = of(context); else if (tracks) list = tracks.map((u) => SONGS.find((s) => s.uri === u)); else { stamped = Date.now(); change({ playing: true }); return arm(); }
      state.context = context || null; load(list.find((t) => t.uri === from) || list[0]);
    },
    async pause() { const at = position(); change({ playing: false, position: at }); arm(); },
    toggle: () => state.playing ? player.pause() : player.play(),
    async next() { step(1); }, async previous() { position() > 3000 ? player.seek(0) : step(-1); },
    async seek(ms) { stamped = Date.now(); change({ position: ms }); arm(); },
    async setShuffle(shuffle) { change({ shuffle }); }, async setRepeat(repeat) { change({ repeat }); },
    async queue() { const i = list.findIndex((t) => t.uri === state.track?.uri); return { now: state.track, next: [...list.slice(i + 1), ...list.slice(0, i)] }; },
    async addToQueue(uri) { const i = list.findIndex((t) => t.uri === state.track?.uri); list = [...list.slice(0, i + 1), SONGS.find((s) => s.uri === uri), ...list.slice(i + 1)]; },
    async devices() { return [here, { id: "s", name: "Living Room Speaker", type: "Speaker" }, { id: "c", name: "Studio Laptop", type: "Computer" }, { id: "t", name: "Den TV", type: "TV" }].map((d) => ({ ...d, active: d.id === state.device.id })); },
    async moveTo(d) { change({ device: { id: d.id, name: d.name, here: !!d.here }, status: d.here ? "ready" : "remote" }); },
    setSleep(v) { clearTimeout(sleepTimer); if (typeof v === "number" && v) sleepTimer = setTimeout(() => { change({ sleep: null }); player.pause(); }, v * 60000); change({ sleep: !v ? null : v === "track" ? { mode: "track" } : { mode: "time", endsAt: Date.now() + v * 60000 } }); },
  };
  const has = (q) => (x) => `${x.title} ${x.artist || ""}`.toLowerCase().includes(q.toLowerCase());
  return {
    demo: true, player,
    auth: { get signedIn() { return patched; } },
    open: async () => (patched ? "in" : "out"), signIn: async () => { patched = true; }, signOut() { patched = false; player.pause(); },
    library: {
      playlists: () => page(REELS), albums: () => page(ALBUMS), songs: () => page(SONGS.filter((s) => saved.has(s.uri))), recent: () => page(SONGS.slice(0, 7)),
      playlistTracks: (id) => page(of(`spotify:playlist:${id}`)), albumTracks: (a) => page(of(a.uri)),
      playlist: async (id) => REELS.find((r) => r.id === id), album: async (id) => ALBUMS.find((a) => a.id === id), artist: async (id) => ARTISTS.find((a) => a.id === id),
      artistAlbums: (id) => page([ALBUMS[+id.slice(2)]]), wander: async () => [...SONGS].sort(() => Math.random() - 0.5),
      search: async (q) => ({ tracks: SONGS.filter(has(q)).slice(0, 10), albums: ALBUMS.filter(has(q)), artists: ARTISTS.filter(has(q)), playlists: REELS.filter(has(q)) }),
      searchMore: async () => [],
      isSaved: async (uri) => saved.has(uri), setSaved: async (uri, on) => { on ? saved.add(uri) : saved.delete(uri); },
    },
  };
}
