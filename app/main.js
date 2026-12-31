import { createMusic } from "../music/index.js";
import { ApiError } from "../music/api.js";
import { SignedOutError } from "../music/auth.js";
import { html, icon, cover, clock, plural, timeScale, letterScale, letterAt, along, meters, tintOf } from "./kit.js";

const SPOTIFY_APP = "333157a23f5c43e2a2b11edad1386515"; // public identifier, not a secret
const params = new URLSearchParams(location.search);
const handheld = matchMedia("(pointer: coarse)").matches;
const HERE = handheld ? "This phone" : "This computer";
const music = globalThis.VESPER_DEMO || params.has("demo")
  ? (await import("./demo.js")).createDemo({ deviceName: "Vesper", firstVisit: params.get("demo") === "new", idle: params.has("idle") })
  : createMusic({ clientId: SPOTIFY_APP, deviceName: "Vesper" });
const { library, player } = music;

const $ = (selector, root = document) => root.querySelector(selector);
const app = $("#app"), layer = $("#layer");
const put = (node, markup) => { if (node) node.innerHTML = String(markup); };
const memory = {
  get: (key, fallback) => { try { return JSON.parse(localStorage.getItem(`vesper.${key}`)) ?? fallback; } catch { return fallback; } },
  set: (key, value) => { try { localStorage.setItem(`vesper.${key}`, JSON.stringify(value)); } catch {} },
};

// ---- what the app knows ----
let now = player.state, signedIn = false, trouble = null, drifting = false, seeking = null;
let pins = memory.get("pins", null), theme = memory.get("theme", "night");
if (!pins) { try { pins = JSON.parse(localStorage.getItem("pinnedPlaylists")) || []; } catch { pins = []; } } // carried over from Sundeck
const lists = new Map();   // name -> loaded page of items, kept while the app is open
const known = new Map();   // address -> album, reel or artist already seen, so its page opens at once
const kept = new Map();    // address -> true | false
const songs = new Map();   // address -> song currently on screen
let lastList = null;       // addresses of the last plain list that was played
const scan = { text: "", tab: "tracks", found: null, failed: null, done: new Set() };

const remember = (items) => { for (const item of items) (item.kind === "track" ? songs : known).set(item.uri, item); return items; };
const outputName = () => now.device?.here ? HERE : now.device?.name || (now.status === "failed" ? "No output" : now.status === "ready" ? HERE : "Warming up");
const outputIcon = () => (now.device && !now.device.here) || now.status === "failed" ? "speaker" : handheld ? "phone" : "computer";

// ---- messages ----
let toastTimer;
function toast(text) { const node = $("#toast"); node.textContent = text; node.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => node.classList.remove("on"), 3800); }
const PROBLEMS = {
  premium: "Playing here needs Spotify Premium.",
  browser: "This browser can't play Spotify. Pick another output.",
  blocked: "Spotify's player didn't start here. Pick another output, or reload to try again.",
};
function explain(error) {
  if (error instanceof SignedOutError) { signedIn = false; route(); return "Spotify signed you out. Patch in again."; }
  if (!navigator.onLine || error instanceof TypeError) return "Can't reach Spotify. Check your connection.";
  if (error instanceof ApiError) {
    if (error.reason === "NO_ACTIVE_DEVICE" || error.status === 404) return PROBLEMS[now.problem] || error.message;
    if (error.reason === "PREMIUM_REQUIRED") return PROBLEMS.premium;
    if (error.status === 429) return "Spotify is asking for a short break. Try again in a minute.";
    if (error.status === 403) return "Spotify didn't allow that.";
  }
  return "That didn't work. Try again.";
}
const attempt = async (work) => { try { return await work(); } catch (error) { console.error(error); toast(explain(error)); return undefined; } };

// ---- pieces ----
const lamp = (on = true) => html`<i class="lamp ${on ? "on" : ""}"></i>`;
const glass = (inner, part, extra = "") => html`<div class="glass ${extra}">${inner}<i class="needle" style="left:${along(part)}%"></i></div>`;
const unlit = (scale) => html`<div class="glass unlit">${scale}<i class="needle" style="left:${along(0)}%"></i></div>`;
const actions = (wide) => html`
  ${wide ? html`<button class="pill" data-do="outputs" aria-label="Outputs: ${outputName()}"><span class="amber">${icon(outputIcon(), 18)}</span><span class="cut" data-live="output">${outputName()}</span></button>` : html`<button class="tap" data-do="outputs" aria-label="Outputs: ${outputName()}">${icon("speaker")}</button>`}
  ${where().name !== "scan" && html`<a class="tap" href="#/scan" aria-label="Scan: search Spotify">${icon("search")}</a>`}
  <a class="tap" href="#/panel" aria-label="Panel: settings">${icon("panel")}</a>`;
const heading = (title) => html`<header class="top"><div class="bar"><span class="brand">${lamp()}VESPER</span><span class="acts">${actions(title === "Tonight")}</span></div><h1>${title}</h1></header>`;
const isNow = (item) => now.track?.uri === item.uri;
const heart = (item) => html`<button class="tap heart ${kept.get(item.uri) ? "on" : ""}" data-do="keep" data-uri="${item.uri}" aria-pressed="${!!kept.get(item.uri)}" aria-label="Keep ${item.title}">${icon("heart")}</button>`;
const songRow = (item, i, { numbered, tools } = {}) => html`<li class="row ${isNow(item) ? "now" : ""} ${item.playable ? "" : "off"}" data-song="${item.uri}">
  <button class="hit" data-do="song" data-uri="${item.uri}" ${item.playable ? "" : "disabled"}>${numbered && html`<span class="n">${i + 1}</span>`}${cover(item)}
  <span class="words"><b>${item.title}</b><small>${item.artist}${item.album && item.album !== item.title && html` · ${item.album}`}</small></span>${lamp()}${!tools && html`<time>${clock(item.duration)}</time>`}</button>
  ${tools && html`<button class="tap" data-do="stackup" data-uri="${item.uri}" aria-label="Add ${item.title} to the Stack">${icon("stack")}</button>${heart(item)}`}</li>`;
const PAGES = { album: "record", playlist: "reel", artist: "artist" };
const link = (item) => `#/${PAGES[item.kind]}/${encodeURIComponent(item.id)}`;
const under = (item) => item.kind === "playlist" ? (item.count == null ? item.owner : plural(item.count, "song")) : item.kind === "artist" ? "Artist" : item.artist;
const tile = (item) => html`<a class="tile" href="${link(item)}">${cover(item, true)}<b>${item.title}</b><small>${under(item)}</small></a>`;
const itemRow = (item) => html`<li class="row"><a class="hit" href="${link(item)}">${cover(item)}<span class="words"><b>${item.title}</b><small>${under(item)}</small></span></a>
  ${item.kind === "playlist" && html`<button class="tap pin ${pins.includes(item.id) ? "on" : ""}" data-do="pin" data-id="${item.id}" aria-pressed="${pins.includes(item.id)}" aria-label="Pin ${item.title}">${icon("pin")}</button>`}</li>`;
const waiting = (n = 5) => html`<ul class="rows wait" aria-label="Loading">${Array.from({ length: n }, () => html`<li class="row"><span class="cover"></span><span class="words"><b></b><small></small></span></li>`)}</ul>`;
const more = (key) => lists.get(key)?.next && html`<button class="btn quiet more" data-do="more" data-key="${key}">More</button>`;
const quiet = (title, text, extra) => html`<div class="card note"><h2>${title}</h2><p>${text}</p>${extra}</div>`;
function signalCard(error) {
  const offline = !navigator.onLine || error instanceof TypeError;
  const refused = error instanceof ApiError && error.status === 403;
  return html`<div class="card signal">${unlit(letterScale())}<div class="spread mono"><span>SIGNAL</span><span>${offline ? "NO SIGNAL" : "NO ANSWER"}</span></div>
    <h2>${offline ? "Lost the signal" : refused ? "Spotify turned this account away" : "Spotify didn't answer"}</h2>
    <p>${offline ? "Vesper can't reach the internet just now. Your Shelf is still yours, and it will be back as soon as the signal is."
      : refused ? "The Spotify app behind Vesper only lets in accounts on its guest list. Add this account under User Management in the Spotify developer dashboard."
      : "You're online, but Spotify isn't picking up right now. Give it a moment, then try again."}</p>
    <button class="btn" data-do="retry">Retry</button></div>`;
}

// ---- loading ----
async function load(key, fetchPage) {
  if (!lists.has(key)) { const page = await fetchPage(); remember(page.items); lists.set(key, page); }
  return lists.get(key).items;
}
async function loadMore(key) {
  const page = lists.get(key); if (!page?.next || page.loading) return;
  page.loading = true;
  try { const following = await page.next(); remember(following.items); lists.set(key, { ...following, total: page.total, items: [...page.items, ...following.items] }); }
  finally { page.loading = false; }
}

// ---- screens. Each returns what to show; `wait` shows while it loads. ----
const screens = {
  tonight: {
    tab: "tonight", wait: () => html`${heading("Tonight")}${driftCard()}${waiting()}`,
    async draw() {
      const [albums, recent] = await Promise.all([load("albums", library.albums), load("recent", library.recent)]);
      const lately = recent.filter((song, i) => recent.findIndex((other) => other.uri === song.uri) === i).slice(0, 8);
      return html`${heading("Tonight")}${driftCard()}
        <div class="spread head"><h2>Shelf</h2>${albums.length > 0 && html`<a class="textlink" href="#/shelf">See all</a>`}</div>
        ${albums.length ? html`<div class="rail">${albums.slice(0, 12).map(tile)}</div>` : html`<p class="hint">Albums you save on Spotify stand here.</p>`}
        ${lately.length > 0 && html`<h2 class="mono label">LATELY</h2><ul class="rows" data-list="recent">${lately.map((s, i) => songRow(s, i))}</ul>`}`;
    },
  },
  shelf: {
    tab: "shelf", wait: () => html`${heading("Shelf")}${waiting()}`,
    async draw() {
      const albums = await load("albums", library.albums);
      return html`${heading("Shelf")}${albums.length ? html`<div class="grid">${albums.map(tile)}</div>${more("albums")}` : quiet("An empty Shelf", "Save an album on Spotify and it will stand here.", html`<a class="btn" href="#/scan">Scan for music</a>`)}`;
    },
  },
  reels: {
    tab: "reels", wait: () => html`${heading("Reels")}${waiting()}`,
    async draw() {
      const reels = await load("reels", library.playlists);
      const pinned = pins.map((id) => reels.find((reel) => reel.id === id)).filter(Boolean);
      return html`${heading("Reels")}${reels.length ? html`${pinned.length > 0 && html`<h2 class="mono label">PINNED</h2><div class="grid pinned">${pinned.map(tile)}</div><h2 class="mono label">ALL REELS</h2>`}
        <ul class="rows">${reels.map(itemRow)}</ul>${more("reels")}` : quiet("No reels yet", "Playlists you make or follow on Spotify show up here.")}`;
    },
  },
  keepers: {
    tab: "keepers", wait: () => html`${heading("Keepers")}${waiting(8)}`,
    async draw() {
      const items = await load("keepers", library.songs);
      items.forEach((song) => { if (!kept.has(song.uri)) kept.set(song.uri, true); });
      const total = lists.get("keepers").total;
      return html`${heading("Keepers")}${items.length ? html`<div class="lead"><span class="mono">${total != null && plural(total, "song").toUpperCase()}</span>${playPair("keepers")}</div>
        <ul class="rows" data-list="keepers">${items.map((s, i) => songRow(s, i, { tools: true }))}</ul>${more("keepers")}` : quiet("Nothing kept yet", "Tap the heart on a song and it lands here, and in your Spotify library.")}`;
    },
  },
  scan: {
    tab: null, wait: () => scanPage(), async draw() { return scanPage(); },
    after() { const box = $("#scan-text"); if (box && !scan.text && !handheld) box.focus(); },
  },
  panel: { tab: null, wait: () => panelPage(), async draw() { return panelPage(); } },
  reel: collection("playlist", (id) => library.playlist(id), (item) => library.playlistTracks(item.id)),
  record: collection("album", (id) => library.album(id), (item) => library.albumTracks(item)),
  artist: {
    tab: null, wait: () => html`${backBar("ARTIST")}${waiting()}`,
    async draw(id) {
      const artist = known.get(`spotify:artist:${id}`) || remember([await library.artist(id)])[0];
      const albums = await load(`artist/${id}`, () => library.artistAlbums(id));
      return html`${backBar("ARTIST")}<div class="sleeve">${cover(artist, true)}<div><h1>${artist.title}</h1><div class="pair"><button class="btn" data-do="context" data-uri="${artist.uri}">${icon("play", 18)}Play</button></div></div></div>
        <h2 class="mono label">RECORDS</h2><div class="grid">${albums.map(tile)}</div>${more(`artist/${id}`)}`;
    },
  },
};
function collection(kind, find, tracksOf) {
  const word = kind === "album" ? "RECORD" : "REEL";
  return {
    tab: kind === "album" ? "shelf" : "reels", wait: () => html`${backBar(word)}${waiting(7)}`,
    async draw(id) {
      const item = known.get(`spotify:${kind}:${id}`) || remember([await find(id)])[0];
      const key = `${kind}/${id}`, tracks = await load(key, () => tracksOf(item));
      return html`${backBar(word)}<div class="sleeve">${cover(item, true)}<div><h1>${item.title}</h1><p>${kind === "album" ? html`${item.artist}${item.year && ` · ${item.year}`}` : html`${item.owner}${item.count != null && ` · ${plural(item.count, "song")}`}`}</p>${tracks.length > 0 && playPair(key, item.uri)}</div></div>
        ${tracks.length ? html`<ul class="rows" data-list="${key}" data-context="${item.uri}">${tracks.map((s, i) => songRow(s, i, { numbered: true }))}</ul>${more(key)}` : quiet("This one is blank", "There are no songs on it that Spotify will share.")}`;
    },
  };
}
const backBar = (label) => html`<header class="top slim"><div class="bar"><button class="tap" data-do="back" aria-label="Back">${icon("back", 24)}</button><span class="brand">${label}</span><span class="acts">${actions()}</span></div></header>`;
const playPair = (key, context) => html`<div class="pair"><button class="btn" data-do="playall" data-key="${key}" data-context="${context || ""}">${icon("play", 18)}Play</button><button class="btn quiet" data-do="driftall" data-key="${key}" data-context="${context || ""}">${icon("drift", 20)}Drift</button></div>`;
function driftCard() {
  return html`<section class="card drift" aria-label="Drift">${glass(letterScale(), letterAt(now.track?.artist) ?? 0.28, "letters")}
    <div class="spread"><div><div class="mono">${lamp(drifting)}<span data-live="drift">DRIFT · ${drifting ? "ON" : "OFF"}</span></div><b>Wander the whole Shelf</b></div>
    <button class="switch" role="switch" aria-checked="${drifting}" aria-label="Drift: shuffle everything you've kept" data-do="drift"><i>${icon("drift", 16)}</i></button></div></section>`;
}
const TABS = [["tracks", "Songs"], ["albums", "Albums"], ["artists", "Artists"], ["playlists", "Reels"]];
function scanResults() {
  if (scan.failed) return signalCard(scan.failed);
  if (!scan.text.trim()) return html`<p class="hint">Look for a song, an album, an artist or a reel.</p>`;
  if (!scan.found) return waiting(6);
  const items = scan.found[scan.tab], label = TABS.find(([id]) => id === scan.tab)[1];
  if (!items.length) return html`<p class="hint">No ${label.toLowerCase()} for “${scan.text.trim()}”.</p>`;
  return html`<h2 class="mono label">${label.toUpperCase()}</h2><ul class="rows" data-list="scan">${items.map((x, i) => x.kind === "track" ? songRow(x, i, { tools: true }) : itemRow(x))}</ul>
    ${items.length >= 10 && !scan.done.has(scan.tab) && html`<div class="spread first"><span>Showing the first ${items.length}</span><button class="btn quiet" data-do="scanmore">More</button></div>`}`;
}
const scanChips = () => TABS.map(([id, label]) => html`<button class="chip" data-do="tab" data-id="${id}" aria-pressed="${scan.tab === id}">${label}</button>`);
const scanPage = () => html`${heading("Scan")}<div class="card scanbox"><div class="glass"><label>${icon("search")}<input id="scan-text" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search Spotify" aria-label="Search Spotify" value="${scan.text}"></label>${letterScale(22)}<i class="needle" style="left:${along(letterAt(scan.text) ?? 0)}%"></i></div>
  <div class="chips">${scanChips()}</div></div><div id="results">${scanResults()}</div>`;

const THEMES = [["day", "Day", "Paper panel, bright rooms"], ["dusk", "Dusk", "Warm brown, halfway down"], ["night", "Night", "Espresso panel, lit glass"], ["auto", "Auto", "Tinted from the album art"]];
const SLEEPS = [[0, "Off"], [15, "15 min"], [30, "30 min"], [60, "60 min"], ["track", "Song"]];
const REPEATS = [["off", "Off"], ["context", "All"], ["track", "One"]];
const segments = (name, options, value) => html`<div class="segments" role="group">${options.map(([id, label]) => html`<button data-do="${name}" data-id="${id}" aria-pressed="${id === value}">${label}</button>`)}</div>`;
const sleepValue = () => !now.sleep ? 0 : now.sleep.mode === "track" ? "track" : memory.get("sleep", 0);
const sleepText = () => !now.sleep ? "OFF" : now.sleep.mode === "track" ? "AFTER THIS SONG" : `STOPS IN ${Math.max(1, Math.ceil((now.sleep.endsAt - Date.now()) / 60000))} MIN`;
const panelPage = () => html`<header class="top"><div class="bar"><button class="tap" data-do="back" aria-label="Back">${icon("back", 24)}</button><span class="brand">${lamp()}VESPER</span><button class="pill" data-do="outputs"><span class="amber">${icon("speaker", 18)}</span>Outputs</button></div><h1>Panel</h1></header>
  <section class="card themebox"><div class="glass themes" role="group" aria-label="Theme">${THEMES.map(([id, label]) => html`<button data-do="theme" data-id="${id}" aria-pressed="${theme === id}">${label.toUpperCase()}</button>`)}<i class="needle" style="left:${12.5 + 25 * THEMES.findIndex(([id]) => id === theme)}%"></i></div><div class="mono">THEME · ${theme.toUpperCase()}</div><b>${THEMES.find(([id]) => id === theme)[2]}</b></section>
  <section class="card"><div class="spread mono"><h2>${lamp(!!now.sleep)}SLEEP TIMER</h2><span class="amber" data-live="sleep">${sleepText()}</span></div>${segments("sleep", SLEEPS, sleepValue())}</section>
  <section class="card"><div class="spread mono"><h2>${lamp(now.repeat !== "off")}REPEAT</h2><span class="amber">${{ off: "OFF", context: "THE WHOLE STACK", track: "THIS SONG" }[now.repeat]}</span></div>${segments("repeat", REPEATS, now.repeat)}</section>
  <section class="card"><div class="account"><span class="amber">${icon("plug")}</span><div><b>Your Spotify account</b><div class="mono">${lamp()}PATCHED IN</div></div></div><div class="spread"><p>Signs Vesper out. Nothing in your Spotify library changes.</p><button class="btn quiet hot" data-do="unplug">Pull the plug</button></div></section>`;

const patchIn = (warming) => html`<main class="patch"><div class="spread"><span class="brand">${lamp(warming)}VESPER</span><span class="mono">${warming ? "WARMING UP" : "STANDBY"}</span></div>
  <div class="card">${warming ? glass(letterScale(), 0.5, "sweep") : unlit(letterScale())}<div class="spread mono"><span>SIGNAL</span><span>${warming ? "WARMING UP…" : "NOT PATCHED IN"}</span></div></div>
  <div><h1>Vesper</h1><p>A warm front panel for your Spotify. Your Shelf, your Reels, one dial.</p></div>
  <div class="foot"><button class="btn big" data-do="patch" ${warming ? "disabled" : ""}>${warming ? "Waiting for Spotify…" : "Patch In with Spotify"}</button><small>Vesper plays through Spotify in your browser, so it needs a Spotify Premium account.</small></div></main>`;

// ---- the frame around every screen ----
const NAV = [["tonight", "Tonight", "moon"], ["shelf", "Shelf", "shelf"], ["reels", "Reels", "reels"], ["keepers", "Keepers", "heart"]];
function frame() {
  put(app, html`<main id="screen" tabindex="-1"></main><footer id="dock"><div id="mini"></div><nav aria-label="Vesper">${NAV.map(([id, label, i]) => html`<a href="#/${id}" data-tab="${id}"><span>${icon(i)}</span>${label}</a>`)}</nav></footer>`);
}
let drawing = 0, placed = "", scrolls = new Map();
const where = () => { const [name, id] = location.hash.replace(/^#\/?/, "").split("/"); return { name: name || "tonight", id: id && decodeURIComponent(id) }; };
async function route() {
  if (!signedIn) { put(app, patchIn(false)); put(layer, ""); return; }
  const { name, id } = where();
  if (name === "dial") { if (!$("#screen")) { frame(); show("tonight"); } return openDial(); }
  closeDial();
  if (!$("#screen")) frame();
  await show(screens[name] ? name : "tonight", id);
}
async function show(name, id, { keep } = {}) {
  const screen = screens[name], node = $("#screen"), turn = ++drawing, place = `${name}/${id || ""}`;
  if (placed && placed !== place) scrolls.set(placed, scrollY);
  document.querySelectorAll("#dock [data-tab]").forEach((a) => a.toggleAttribute("aria-current", a.dataset.tab === screen.tab));
  if (!keep) put(node, screen.wait());
  const fresh = placed !== place; placed = place;
  try {
    const page = await screen.draw(id);
    if (turn !== drawing) return;
    trouble = null; put(node, page); screen.after?.();
    if (fresh) scrollTo(0, scrolls.get(place) || 0);
    watchMore();
  } catch (error) {
    if (turn !== drawing) return;
    console.error(error);
    if (error instanceof SignedOutError) { signedIn = false; return route(); }
    trouble = error; put(node, html`${heading(name[0].toUpperCase() + name.slice(1))}${signalCard(error)}`);
  }
  paintMini();
}
const redraw = () => { const { name, id } = where(); if (screens[name]) return show(name, id, { keep: true }); };
const watcher = new IntersectionObserver((seen) => { for (const entry of seen) if (entry.isIntersecting) entry.target.click(); }, { rootMargin: "600px" });
const watchMore = () => { watcher.disconnect(); const button = $("#screen .more"); if (button) watcher.observe(button); };

// ---- mini player ----
function paintMini() {
  const track = now.track, node = $("#mini"); if (!node) return;
  node.hidden = !track; if (!track) return put(node, "");
  put(node, html`<a href="#/dial" aria-label="Open the Dial: ${track.title} by ${track.artist}">${cover(track)}<span class="words"><b>${track.title}</b><small>${now.device && !now.device.here ? `On ${now.device.name}` : track.artist}</small></span></a>
    <button class="round play" data-do="toggle" aria-label="${now.playing ? "Pause" : "Play"}">${icon(now.playing ? "pause" : "play", 20)}</button><button class="tap" data-do="next" aria-label="Next song">${icon("next")}</button><i class="run"></i>`);
  tick();
}

// ---- The Dial ----
let upNext = [], stackFor = null;
function openDial() {
  if (!$("#dial")) { put(layer, html`<section id="dial" role="dialog" aria-label="The Dial" tabindex="-1"></section>`); app.inert = true; document.documentElement.classList.add("held"); }
  paintDial(); $("#dial").focus({ preventScroll: true }); loadNext();
}
function closeDial() { if (!$("#dial")) return; put(layer, ""); app.inert = false; document.documentElement.classList.remove("held"); }
function paintDial() {
  const node = $("#dial"); if (!node) return;
  const track = now.track;
  node.classList.toggle("idle", !track);
  put(node, html`<div class="band"><header><button class="tap" data-do="closedial" aria-label="Back">${icon("down", 24)}</button><div><span class="brand">${lamp(!!track)}THE DIAL</span><small class="cut">${!track ? "Nothing playing" : now.device && !now.device.here ? html`<em>Playing on ${now.device.name}</em>` : track.album || track.title}</small></div>
      <button class="tap" data-do="menu" aria-label="More for this song" aria-expanded="false" ${track ? "" : "disabled"}>${icon("more", 24)}</button></header>
      <div class="record"><span class="vinyl ${now.playing ? "spin" : ""}"></span>${cover(track, true)}</div></div>
    <div class="desk"><div class="title"><div><h1 class="cut">${track ? track.title : "Nothing on the dial"}</h1><p class="cut">${track ? track.artist : "Pick from your Shelf, or let Drift choose."}</p></div>${track && html`<button class="round heart ${kept.get(track.uri) ? "on" : ""}" data-do="keep" data-uri="${track.uri}" aria-pressed="${!!kept.get(track.uri)}" aria-label="Keep this song">${icon("heart")}</button>`}</div>
      ${track ? html`<div class="readout"><div><span class="mono">ELAPSED</span><strong data-live="elapsed">0:00</strong></div><div class="vus ${now.playing ? "live" : ""}">${meters}</div></div>
        <div class="glass seek"><i class="filled"></i>${timeScale(now.duration)}<i class="needle"></i><input type="range" id="seek" min="0" max="${Math.floor(now.duration / 1000)}" step="1" aria-label="Seek"></div>` : html`<div class="readout"><div><span class="mono">ELAPSED</span><strong>-:--</strong></div><div class="vus">${meters}</div></div><div class="glass seek unlit">${timeScale(270000)}</div>`}
      <div class="spread mono times"><span data-live="left">–:––</span><button class="amber" data-do="outputs">${icon(outputIcon(), 14)}<span class="cut">${outputName().toUpperCase()}</span></button><span>${track ? clock(now.duration) : "–:––"}</span></div>
      ${track ? html`<div class="keys"><button class="round thin" data-do="shuffle" aria-pressed="${now.shuffle}" aria-label="Drift through this list">${icon("drift", 20)}</button><button class="round" data-do="previous" aria-label="Previous song">${icon("previous")}</button>
        <button class="knob" data-do="toggle" aria-label="${now.playing ? "Pause" : "Play"}"><span>${icon(now.playing ? "pause" : "play", 30)}</span></button><button class="round" data-do="next" aria-label="Next song">${icon("next")}</button>
        <button class="round thin" data-do="cycle" aria-pressed="${now.repeat !== "off"}" aria-label="Repeat: ${{ off: "off", context: "all", track: "one" }[now.repeat]}">${icon("repeat", 20)}${now.repeat === "track" && html`<sup>1</sup>`}</button></div><div id="nextup">${nextUp()}</div>`
        : html`<div class="keys" aria-hidden="true"><span class="round thin">${icon("drift", 20)}</span><span class="round">${icon("previous")}</span><span class="knob"><span>${icon("play", 30)}</span></span><span class="round">${icon("next")}</span><span class="round thin">${icon("repeat", 20)}</span></div><div class="pair wide"><a class="btn" href="#/shelf">${icon("shelf")}Pick from the Shelf</a><button class="btn quiet" data-do="drift">${icon("drift")}Drift</button></div>`}</div>`);
  tick();
}
const nextUp = () => html`<button class="nextup" data-do="stack">${upNext[0] ? cover(upNext[0]) : html`<span class="cover"></span>`}<span class="words"><span class="mono">STACK · NEXT</span><b>${upNext[0] ? `${upNext[0].title} — ${upNext[0].artist}` : "Nothing lined up"}</b></span>${icon("up")}</button>`;
async function loadNext() {
  const uri = now.track?.uri; if (!uri) return;
  try { const stack = await player.queue(); if (now.track?.uri !== uri) return; upNext = stack.next; stackFor = uri; put($("#nextup"), nextUp()); if ($("#sheet.stack")) openStack(); } catch {}
}

// ---- sheets ----
let sheetFrom = null;
function sheet(kind, title, tag, body) {
  if (!$("#sheet")) sheetFrom = document.activeElement;
  $("#sheet")?.remove(); $("#shade")?.remove();
  document.body.insertAdjacentHTML("beforeend", String(html`<div id="shade" data-do="closesheet"></div><section id="sheet" class="${kind}" role="dialog" aria-modal="true" aria-label="${title}"><div class="spread"><h2>${title}<span class="mono">${tag}</span></h2><button class="tap" data-do="closesheet" aria-label="Close">${icon("close")}</button></div>${body}</section>`));
  $("#sheet button").focus({ preventScroll: true });
}
function closeSheet() { $("#sheet")?.remove(); $("#shade")?.remove(); $("#menu")?.remove(); sheetFrom?.isConnected && sheetFrom.focus({ preventScroll: true }); sheetFrom = null; }
function openStack() {
  remember(upNext);
  sheet("stack", "Stack", "UP NEXT", upNext.length ? html`<ul class="rows">${upNext.map((s, i) => html`<li class="row"><button class="hit" data-do="jump" data-i="${i}"><span class="n">${i + 1}</span>${cover(s)}<span class="words"><b>${s.title}</b><small>${s.artist}</small></span><time>${clock(s.duration)}</time></button></li>`)}</ul>` : html`<p class="hint">Nothing lined up. Add songs from Scan or Keepers.</p>`);
}
let outputs = [];
async function openOutputs() {
  sheet("outputs", "Outputs", "WHERE IT PLAYS", waiting(3));
  const found = await attempt(() => player.devices());
  if (!$("#sheet.outputs")) return;
  outputs = found || [];
  const kind = { Smartphone: "phone", Computer: "computer", TV: "tv" };
  const problem = PROBLEMS[now.problem];
  sheet("outputs", "Outputs", "WHERE IT PLAYS", html`${problem && html`<p class="hint">${problem}</p>`}${outputs.length ? html`<ul class="rows">${outputs.map((d, i) => html`<li class="row ${d.active ? "now" : ""}"><button class="hit" data-do="output" data-i="${i}">${icon(d.here ? (handheld ? "phone" : "computer") : kind[d.type] || "speaker")}<span class="words"><b>${d.here ? HERE : d.name}</b><small>${d.here ? "Vesper in this browser" : d.type || "Speaker"}</small></span>${d.active && html`<span class="mono amber">${lamp()}SELECTED</span>`}</button></li>`)}</ul>` : html`<p class="hint">No outputs found. Open Spotify on a phone, computer or speaker and it will show up here.</p>`}
    <div class="pair wide">${outputs.some((d) => d.here && !d.active) && html`<button class="btn" data-do="output" data-i="${outputs.findIndex((d) => d.here)}">${icon(handheld ? "phone" : "computer")}Play here</button>`}<button class="btn quiet" data-do="outputs">Look again</button></div>`);
}

// ---- things a tap can do ----
async function ready() { if (now.status === "connecting" || now.status === "off") { player.unlock(); toast("Warming up…"); await player.start(); } }
async function playSong(uri, button) {
  const list = button.closest("[data-list]"), key = list?.dataset.list, context = list?.dataset.context;
  drifting = false; await ready();
  if (context) { lastList = null; return player.play({ context, from: uri }); }
  const items = key === "scan" ? scan.found.tracks : lists.get(key)?.items || [songs.get(uri)];
  lastList = [...new Set(items.filter((s) => s.playable).map((s) => s.uri))];
  return player.play({ tracks: lastList, from: uri });
}
async function playList(key, context, drift) {
  drifting = false; player.unlock(); await ready();
  if (context) { lastList = null; await player.play({ context }); if (now.shuffle !== drift) await player.setShuffle(drift); if (drift) await player.next(); return; }
  let items = drift && key === "keepers" ? await library.wander() : lists.get(key).items.filter((s) => s.playable);
  lastList = items.map((s) => s.uri); await player.play({ tracks: lastList });
}
async function setDrift(on) {
  player.unlock();
  if (!on) { drifting = false; redraw(); return player.pause(); }
  drifting = true; redraw();
  try {
    await ready();
    const found = await library.wander();
    if (found.length) { lastList = found.map((s) => s.uri); if (now.shuffle) await player.setShuffle(false); return await player.play({ tracks: lastList }); }
    const albums = await load("albums", library.albums);
    if (!albums.length) { drifting = false; redraw(); return toast("Nothing to drift through yet. Keep some songs first."); }
    lastList = null; await player.play({ context: albums[Math.floor(Math.random() * albums.length)].uri });
  } catch (error) { drifting = false; redraw(); throw error; }
}
async function jumpTo(i) {
  const song = upNext[i]; closeSheet(); if (!song) return;
  if (now.context && !now.shuffle) { try { return await player.play({ context: now.context, from: song.uri }); } catch (error) { if (error.status !== 404 && error.status !== 400) throw error; } } // a song added by hand isn't in the list
  if (!now.context && !now.shuffle && lastList?.includes(song.uri)) return player.play({ tracks: lastList, from: song.uri });
  return player.play({ tracks: upNext.slice(i).map((s) => s.uri) });
}
function paintKept(uri) { document.querySelectorAll(`.heart[data-uri="${CSS.escape(uri)}"]`).forEach((b) => { b.classList.toggle("on", !!kept.get(uri)); b.setAttribute("aria-pressed", !!kept.get(uri)); }); }
async function keep(uri) {
  const before = !!kept.get(uri); kept.set(uri, !before); paintKept(uri);
  try { await library.setSaved(uri, !before); lists.delete("keepers"); toast(before ? "Let go" : "Added to Keepers"); }
  catch (error) { kept.set(uri, before); paintKept(uri); throw error; }
}
const value = (id) => (/^\d+$/.test(id) ? Number(id) : id);
const deeds = {
  patch: async () => { put(app, patchIn(true)); try { await music.signIn(); if (music.demo) await enter(); } catch (error) { put(app, patchIn(false)); throw error; } },
  retry: () => { lists.clear(); scan.failed = null; if (where().name === "scan") return search(); return route(); },
  back: () => (history.length > 1 ? history.back() : (location.hash = "#/tonight")),
  closedial: () => { if (dialPushed) history.back(); else location.replace("#/tonight"); },
  toggle: async () => { player.unlock(); await ready(); return player.toggle(); }, next: () => player.next(), previous: () => player.previous(),
  shuffle: () => player.setShuffle(!now.shuffle), cycle: () => player.setRepeat({ off: "context", context: "track", track: "off" }[now.repeat]),
  song: (d, b) => { player.unlock(); return playSong(d.uri, b); }, context: async (d) => { drifting = false; player.unlock(); await ready(); return player.play({ context: d.uri }); },
  playall: (d) => playList(d.key, d.context, false), driftall: (d) => playList(d.key, d.context, true), drift: () => setDrift(!drifting),
  keep: (d) => keep(d.uri), stackup: async (d) => { await player.addToQueue(d.uri); toast("Added to the Stack"); loadNext(); },
  pin: (d) => { pins = pins.includes(d.id) ? pins.filter((x) => x !== d.id) : [d.id, ...pins]; memory.set("pins", pins); return redraw(); },
  more: async (d, b) => { b.disabled = true; try { await loadMore(d.key); } catch (error) { b.disabled = false; watcher.disconnect(); throw error; } return redraw(); },
  tab: (d) => { scan.tab = d.id; put($(".chips"), scanChips().join("")); put($("#results"), scanResults()); },
  scanmore: async (d, b) => {
    const { tab, text, found } = scan; b.disabled = true;
    try { const extra = remember(await library.searchMore(text, tab, found[tab].length)); if (scan.found !== found) return; if (extra.length < 10) scan.done.add(tab); found[tab] = [...found[tab], ...extra]; put($("#results"), scanResults()); }
    catch (error) { b.disabled = false; throw error; }
  },
  theme: (d) => { theme = d.id; memory.set("theme", theme); dress(); return redraw(); },
  sleep: (d) => { memory.set("sleep", value(d.id)); player.setSleep(value(d.id) || null); return redraw(); },
  repeat: async (d) => { await player.setRepeat(d.id); return redraw(); },
  unplug: () => { music.signOut(); signedIn = false; lists.clear(); known.clear(); kept.clear(); drifting = false; location.hash = "#/tonight"; return route(); },
  stack: async () => { openStack(); if (stackFor !== now.track?.uri) await loadNext(); }, jump: (d) => jumpTo(Number(d.i)), outputs: openOutputs, closesheet: closeSheet,
  output: async (d) => { const device = outputs[d.i]; if (device.here) player.unlock(); await player.moveTo(device); closeSheet(); },
  menu: (d, b) => {
    if ($("#menu")) return closeSheet();
    b.insertAdjacentHTML("afterend", String(html`<div id="menu"><button data-do="stackup" data-uri="${now.track.uri}">${icon("stack")}Add to Stack</button>${now.track.link && html`<a href="${now.track.link}" target="_blank" rel="noopener">${icon("out")}Open in Spotify</a>`}<button data-do="outputs">${icon("speaker")}Outputs</button></div>`));
    b.setAttribute("aria-expanded", "true");
  },
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-do]");
  if ($("#menu") && button?.dataset.do !== "menu") $("#menu").remove();
  if (button && !button.disabled) attempt(async () => deeds[button.dataset.do](button.dataset, button));
});
document.addEventListener("error", (event) => { if (event.target.matches?.(".cover img")) event.target.remove(); }, true);

// ---- scan ----
let scanTimer, scanTurn = 0;
async function search() {
  const text = scan.text.trim(), turn = ++scanTurn; scan.failed = null; scan.found = null; scan.done.clear(); put($("#results"), scanResults()); if (!text) return;
  try { const found = await library.search(text); if (turn !== scanTurn) return; Object.values(found).forEach(remember); scan.found = found; }
  catch (error) { if (turn !== scanTurn) return; if (error instanceof SignedOutError) return toast(explain(error)); scan.failed = error; }
  put($("#results"), scanResults());
}
document.addEventListener("input", (event) => {
  if (event.target.id === "seek") { seeking = event.target.value * 1000; tick(); }
  if (event.target.id === "scan-text") { scan.text = event.target.value; $(".scanbox .needle").style.left = `${along(letterAt(scan.text) ?? 0)}%`; clearTimeout(scanTimer); scanTimer = setTimeout(search, 350); }
});
document.addEventListener("change", (event) => { if (event.target.id === "seek") { const to = event.target.value * 1000; attempt(async () => { try { await player.seek(to); } finally { seeking = null; } }); } });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") { if ($("#sheet") || $("#menu")) closeSheet(); else if ($("#dial")) deeds.closedial(); }
  if (event.key === "Tab" && $("#sheet")) { const stops = [...$("#sheet").querySelectorAll("button, a")], edge = event.shiftKey ? stops[0] : stops.at(-1); if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? stops.at(-1) : stops[0]).focus(); } }
  if (event.key === " " && signedIn && now.track && !event.target.closest("button, a, input")) { event.preventDefault(); attempt(() => deeds.toggle()); }
});

// ---- keeping the picture in step with the music ----
function tick() {
  const at = seeking ?? player.position, part = now.duration ? at / now.duration : 0;
  const run = $("#mini .run"); if (run) run.style.width = `${part * 100}%`;
  const node = $("#dial"); if (!node || !now.track) return;
  const set = (name, text) => { const spot = $(`[data-live=${name}]`, node); if (spot && spot.textContent !== text) spot.textContent = text; };
  set("elapsed", clock(at)); set("left", `−${clock(now.duration - Math.floor(at / 1000) * 1000)}`);
  $(".seek .needle", node).style.left = $(".seek .filled", node).style.width = `${along(part)}%`;
  const range = $("#seek"); if (seeking == null) range.value = at / 1000; range.setAttribute("aria-valuetext", `${clock(at)} of ${clock(now.duration)}`);
}
setInterval(() => { if (!document.hidden && now.playing) tick(); const s = $("[data-live=sleep]"); if (s) s.textContent = sleepText(); }, 250);

async function dress() {
  const tint = await tintOf(now.track?.art.small), root = document.documentElement;
  root.dataset.theme = theme;
  root.style.setProperty("--hue", tint?.hue ?? 30); root.style.setProperty("--sat", `${tint?.sat ?? 14}%`);
  requestAnimationFrame(() => { $("meta[name=theme-color]").content = getComputedStyle(document.body).backgroundColor; });
}
let shape = "", lastTrack = null;
player.subscribe((state) => {
  now = state;
  const next = JSON.stringify([state.track?.uri, state.playing, state.shuffle, state.repeat, state.status, state.device, state.duration, state.problem]);
  if (next === shape) return tick(); // only the position moved
  shape = next;
  if (!signedIn) return;
  const uri = state.track?.uri || null;
  document.title = state.track ? `${state.track.title} · ${state.track.artist}` : "Vesper";
  document.querySelectorAll("[data-live=output]").forEach((n) => { n.textContent = outputName(); });
  document.querySelectorAll("[data-song]").forEach((row) => row.classList.toggle("now", row.dataset.song === uri));
  paintMini(); paintDial();
  if (uri !== lastTrack) {
    lastTrack = uri; dress();
    const needle = $(".drift .needle"); if (needle) needle.style.left = `${along(letterAt(state.track?.artist) ?? 0.28)}%`;
    if ($("#dial")) loadNext();
    if (state.track?.id && !kept.has(uri)) library.isSaved(uri).then((is) => { kept.set(uri, is); paintKept(uri); }, () => {});
  }
});

let dialPushed = false;
addEventListener("hashchange", (event) => { closeSheet(); dialPushed = where().name === "dial" && !event.oldURL.endsWith("#/dial"); route(); });
addEventListener("online", () => { if (trouble) deeds.retry(); });
addEventListener("offline", () => toast("Lost the signal."));

async function enter() {
  signedIn = true; shape = ""; frame(); route();
  await player.start();
  now = player.state; paintMini(); paintDial(); dress();
}
dress();
put(app, patchIn(false));
try {
  const result = await music.open();
  if (result === "cancelled") toast("Spotify sign-in was cancelled.");
  if (result === "in") await enter();
} catch (error) { console.error(error); toast(error.message); if (music.auth.signedIn) await enter(); }
