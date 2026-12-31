// Spotify sign-in (Authorization Code + PKCE). There is no server and no client secret:
// the browser proves it started the sign-in by revealing the "verifier" whose hash it sent earlier.
const AUTHORIZE = "https://accounts.spotify.com/authorize";
const TOKEN = "https://accounts.spotify.com/api/token";

export const SCOPES = [
  "streaming", "user-read-email", "user-read-private",
  "user-read-playback-state", "user-modify-playback-state", "user-read-recently-played",
  "playlist-read-private", "playlist-read-collaborative",
  "user-library-read", "user-library-modify",
];

export class SignedOutError extends Error {
  constructor(message = "Signed out") { super(message); this.name = "SignedOutError"; }
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n) => base64url(crypto.getRandomValues(new Uint8Array(n)));

export function createAuth({ clientId, redirectUri, storage, session, fetch, now = Date.now, storageKey = "music.session" }) {
  let refreshing = null;

  const read = () => { try { return JSON.parse(storage.getItem(storageKey)); } catch { return null; } };
  const save = (json, previous) => storage.setItem(storageKey, JSON.stringify({
    access: json.access_token,
    // Spotify may rotate the refresh token, or omit it when the old one is still good.
    refresh: json.refresh_token || previous?.refresh,
    expiresAt: now() + json.expires_in * 1000 - 60_000,
  }));
  const post = (fields) => fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, ...fields }),
  });

  async function refresh() {
    const current = read();
    if (!current?.refresh) throw new SignedOutError();
    const response = await post({ grant_type: "refresh_token", refresh_token: current.refresh });
    if (response.ok) { save(await response.json(), current); return read().access; }
    // Only a rejected token means "signed out". A Spotify outage must not lose the session.
    if (response.status === 400 || response.status === 401) {
      const latest = read();
      if (latest && latest.refresh !== current.refresh) return latest.access; // another tab refreshed first
      storage.removeItem(storageKey);
      throw new SignedOutError("Spotify ended this session");
    }
    throw new Error(`Spotify sign-in is unavailable (${response.status})`);
  }

  return {
    get signedIn() { return !!read()?.refresh; },

    async signInUrl() {
      const verifier = random(48), state = random(12);
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
      session.setItem("music.pkce", JSON.stringify({ verifier, state }));
      return `${AUTHORIZE}?${new URLSearchParams({
        client_id: clientId, response_type: "code", redirect_uri: redirectUri,
        code_challenge_method: "S256", code_challenge: base64url(hash), state, scope: SCOPES.join(" "),
      })}`;
    },

    // Call on page load. Returns "none", "ok" or "cancelled"; throws if the exchange fails.
    async finishSignIn(search) {
      const params = new URLSearchParams(search);
      if (params.has("error")) return "cancelled";
      const code = params.get("code");
      if (!code) return "none";
      let pending = null;
      try { pending = JSON.parse(session.getItem("music.pkce")); } catch {}
      session.removeItem("music.pkce");
      if (!pending || pending.state !== params.get("state")) throw new Error("This sign-in link has expired. Please connect again.");
      const response = await post({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: pending.verifier });
      if (!response.ok) throw new Error("Spotify did not accept the sign-in. Please connect again.");
      save(await response.json());
      return "ok";
    },

    // One refresh at a time: two parallel refreshes can invalidate each other's token.
    async token({ force = false } = {}) {
      const current = read();
      if (!current) throw new SignedOutError();
      if (!force && now() < current.expiresAt) return current.access;
      refreshing ??= refresh().finally(() => { refreshing = null; });
      return refreshing;
    },

    signOut() { storage.removeItem(storageKey); },
  };
}
