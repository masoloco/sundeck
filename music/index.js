// The whole music side of the app behind one call. It never touches the page, so any interface can sit on top.
import { createAuth } from "./auth.js";
import { createApi } from "./api.js";
import { createLibrary } from "./library.js";
import { createPlayer } from "./player.js";

function loadSdk() {
  if (window.Spotify?.Player) return Promise.resolve(window.Spotify);
  return new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve(window.Spotify);
    const script = document.createElement("script");
    script.src = "https://sdk.scdn.co/spotify-player.js";
    script.onerror = () => { script.remove(); reject(new Error("The Spotify player did not load")); };
    document.head.append(script);
  });
}

export function createMusic({ clientId, deviceName, redirectUri = location.origin + location.pathname }) {
  const web = (...args) => fetch(...args);
  const auth = createAuth({ clientId, redirectUri, storage: localStorage, session: sessionStorage, fetch: web });
  const api = createApi({ auth, fetch: web });
  const library = createLibrary({ api });
  const player = createPlayer({ api, auth, name: deviceName, loadSdk });
  return {
    auth, library, player,
    // Call once on load. Returns "in", "out" or "cancelled".
    async open() {
      let result;
      try { result = await auth.finishSignIn(location.search); }
      finally { if (/[?&](code|error)=/.test(location.search)) history.replaceState(null, "", redirectUri); }
      return result === "cancelled" ? "cancelled" : auth.signedIn ? "in" : "out";
    },
    async signIn() { location.assign(await auth.signInUrl()); },
    signOut() { player.stop(); auth.signOut(); },
  };
}
